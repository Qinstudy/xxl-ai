package com.xxl.ai.api.business.harness.model;

import com.google.gson.Gson;
import com.xxl.ai.api.business.harness.loop.TraceCollector;
import com.xxl.ai.api.business.harness.tool.ObservableToolCallback;
import com.xxl.ai.api.business.harness.tool.ToolCallListener;
import com.xxl.ai.api.business.harness.tool.ToolTraceCallback;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.tool.core.StringTool;
import jakarta.annotation.Resource;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.advisor.api.Advisor;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.metadata.ChatResponseMetadata;
import org.springframework.ai.chat.metadata.FinishReasonCategory;
import org.springframework.ai.chat.metadata.Usage;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.ChatOptions;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.ai.support.ToolCallbacks;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.ToolCallbackProvider;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * LLM 对话工具（harness，spring-ai）
 *
 * 只负责「按给定模型与消息执行一次流式对话」：接收已装配好的系统指令、历史消息、工具与 Advisor，
 * 经 ChatClient 流式对话，增量通过回调输出（传输层由调用方决定：SSE / Redis Stream）。
 * 不含 Agent 装配、上下文构建、会话校验等业务编排（一律由上层业务 Service 负责）。
 *
 * @author xxl-ai 2026-09-12
 */
@Component
public class LlmChatTool {

    /** 思考过程元数据键（spring-ai OpenAI 推理模型 reason_content） */
    private static final String KEY_REASONING = "reasoningContent";

    private static final Gson GSON = new Gson();

    @Resource
    private LlmModelFactory llmModelFactory;

    /**
     * 流式对话（兼容原有简化签名）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         Consumer<String> onThinking,
                         Consumer<String> onContent) {
        return chat(runtime, systemPrompt, roleList, contentList, content,
                tools, advisorObjects, sessionId, null, onThinking, onContent, null, null, null, null);
    }

    /**
     * 流式对话（上游 1.8.1 签名，支持 ToolCallListener）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         Consumer<String> onThinking,
                         Consumer<String> onContent,
                         ToolCallListener onToolCall) {
        return chat(runtime, systemPrompt, roleList, contentList, content,
                tools, advisorObjects, sessionId, null, onThinking, onContent, onToolCall, null, null, null);
    }

    /**
     * 流式对话（兼容无 ChatOptions 签名）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         Consumer<String> onThinking,
                         Consumer<String> onContent,
                         TraceCollector traceCollector,
                         Consumer<String> onUsageEvent) {
        return chat(runtime, systemPrompt, roleList, contentList, content,
                tools, advisorObjects, sessionId, null, onThinking, onContent, null, traceCollector, onUsageEvent, null);
    }

    /**
     * 流式对话（带推理超参数 Options、全链路可观测 TraceCollector 与 Usage 回调）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         ChatOptions chatOptions,
                         Consumer<String> onThinking,
                         Consumer<String> onContent,
                         TraceCollector traceCollector,
                         Consumer<String> onUsageEvent) {
        return chat(runtime, systemPrompt, roleList, contentList, content, tools, advisorObjects,
                sessionId, chatOptions, onThinking, onContent, null, traceCollector, onUsageEvent, null);
    }

    /**
     * 流式对话（支持取消信号，无独立 ToolCallListener）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         ChatOptions chatOptions,
                         Consumer<String> onThinking,
                         Consumer<String> onContent,
                         TraceCollector traceCollector,
                         Consumer<String> onUsageEvent,
                         BooleanSupplier cancelled) {
        return chat(runtime, systemPrompt, roleList, contentList, content, tools, advisorObjects,
                sessionId, chatOptions, onThinking, onContent, null, traceCollector, onUsageEvent, cancelled);
    }

    /**
     * 流式对话（全量融合入口：推理超参数 + ToolCallListener + TraceCollector + 取消信号）
     */
    public ChatText chat(SupplierRuntime runtime,
                         String systemPrompt,
                         List<String> roleList,
                         List<String> contentList,
                         String content,
                         Object[] tools,
                         List<Object> advisorObjects,
                         String sessionId,
                         ChatOptions chatOptions,
                         Consumer<String> onThinking,
                         Consumer<String> onContent,
                         ToolCallListener onToolCall,
                         TraceCollector traceCollector,
                         Consumer<String> onUsageEvent,
                         BooleanSupplier cancelled) {

        // 创建 ChatClient（spring-ai）
        ChatClient chatClient = llmModelFactory.chatClient(runtime, sessionId);

        // 消息装配：系统指令 + 历史（角色与内容平行列表）+ 当前用户消息
        ChatClient.ChatClientRequestSpec spec = chatClient.prompt()
                .messages(buildMessages(systemPrompt, roleList, contentList, content));

        // 动态注入推理超参数（[FEAT-006]）：温度 / 核采样 / 最大Token 等
        if (chatOptions != null) {
            if (chatOptions instanceof OpenAiChatOptions openAiChatOptions) {
                // 确保模型代码与当前运行时供应商模型严格一致，防止被 Spring AI 默认的 gpt-5-mini 篡改
                spec = spec.options(openAiChatOptions.mutate().model(runtime.getModelName()));
            } else {
                spec = spec.options(chatOptions.mutate());
            }
        }

        // 附加工具（ToolCallback / ToolCallbackProvider / @Tool 对象）：
        // 若调用方传入 ToolCallListener 且工具尚未被 ObservableToolCallback/ToolTraceCallback 包装，则自动包装
        if (tools != null && tools.length > 0) {
            if (onToolCall != null) {
                List<ToolCallback> traced = new ArrayList<>();
                for (Object tool : tools) {
                    addTracedCallbacks(traced, tool, onToolCall);
                }
                if (!traced.isEmpty()) {
                    spec = spec.toolCallbacks(traced);
                }
            } else {
                spec = spec.tools(tools);
            }
        }

        // 附加对话 Advisor
        if (advisorObjects != null && !advisorObjects.isEmpty()) {
            List<Advisor> advisorList = new ArrayList<>();
            for (Object advisor : advisorObjects) {
                if (advisor instanceof Advisor item) {
                    advisorList.add(item);
                }
            }
            if (!advisorList.isEmpty()) {
                spec = spec.advisors(advisorList);
            }
        }

        // 流式对话并经回调输出：思考过程增量 / 回复内容增量 / Token Usage 采集
        return stream(spec, onThinking, onContent, traceCollector, onUsageEvent, cancelled);
    }

    /**
     * 工具归一化：已是可观测回调则直接复用防二次套壳，其余按需包装为 ToolTraceCallback
     */
    private static void addTracedCallbacks(List<ToolCallback> traced, Object tool, ToolCallListener listener) {
        if (tool instanceof ObservableToolCallback || tool instanceof ToolTraceCallback) {
            traced.add((ToolCallback) tool);
        } else if (tool instanceof ToolCallback callback) {
            traced.add(new ToolTraceCallback(callback, listener));
        } else if (tool instanceof ToolCallbackProvider provider) {
            for (ToolCallback callback : provider.getToolCallbacks()) {
                traced.add(new ToolTraceCallback(callback, listener));
            }
        } else {
            for (ToolCallback callback : ToolCallbacks.from(tool)) {
                traced.add(new ToolTraceCallback(callback, listener));
            }
        }
    }

    /**
     * 消息装配：系统指令 + 历史（角色与内容平行列表）+ 当前用户消息
     */
    private List<Message> buildMessages(String systemPrompt, List<String> roleList, List<String> contentList, String content) {
        List<Message> messages = new ArrayList<>();
        if (StringTool.isNotBlank(systemPrompt)) {
            messages.add(new SystemMessage(systemPrompt));
        }
        if (roleList != null && contentList != null) {
            int size = Math.min(roleList.size(), contentList.size());
            for (int i = 0; i < size; i++) {
                String role = roleList.get(i);
                String text = StringTool.isBlank(contentList.get(i)) ? "" : contentList.get(i);
                if ("user".equals(role)) {
                    messages.add(new UserMessage(text));
                } else if ("assistant".equals(role)) {
                    // 推理模型上下文仅注入回复内容，思考过程不进入上下文
                    messages.add(new AssistantMessage(text));
                }
            }
        }
        messages.add(new UserMessage(content));
        return messages;
    }

    /**
     * 流式对话并经回调输出：思考过程增量 / 回复内容增量 / Token 消耗与轮次统计
     *
     * 同步消费流式响应：回调抛出（如会话终止）或取消信号触发时由循环直接中断。
     * 增量仅判空、不判空白——模型会单独下发换行（如 "\n"），用 isNotBlank 会吞掉换行。
     */
    private ChatText stream(ChatClient.ChatClientRequestSpec spec,
                            Consumer<String> onThinking,
                            Consumer<String> onContent,
                            TraceCollector traceCollector,
                            Consumer<String> onUsageEvent,
                            BooleanSupplier cancelled) {

        TraceCollector.TraceSpan llmSpan = traceCollector != null
                ? traceCollector.startSpan("llm", "LLM 流式推理与生成")
                : null;
        if (traceCollector != null) {
            traceCollector.addLog("INFO", "llm", "发起模型流式推理请求");
        }

        Flux<ChatResponse> chatResponses = spec.stream().chatResponse();
        StringBuilder fullText = new StringBuilder();
        StringBuilder thinkText = new StringBuilder();
        String prevReasoning = "";

        // 实测 TraceCollector 多轮实时累加去重
        boolean usageRecorded = false;
        int lastPromptTokens = -1;
        int lastCompletionTokens = -1;
        int lastTotalTokens = -1;

        // 上游 turn_usage / turn_steps / truncated 按 finishReason 边界结算
        Usage pendingUsage = null;
        int promptTokens = 0;
        int completionTokens = 0;
        long cacheReadTokens = 0;
        long cacheWriteTokens = 0;
        int steps = 0;
        boolean truncated = false;

        try {
            checkCancelled(cancelled);
            for (ChatResponse chatResponse : chatResponses.toIterable()) {
                checkCancelled(cancelled);
                if (chatResponse == null) {
                    continue;
                }

                // 1、取用量元数据：同时喂给 TraceCollector 实时推送与上游 pendingUsage 轮次结算
                ChatResponseMetadata metadata = chatResponse.getMetadata();
                if (metadata != null && metadata.getUsage() != null) {
                    Usage frameUsage = metadata.getUsage();
                    pendingUsage = frameUsage;
                    if (traceCollector != null) {
                        int prompt = frameUsage.getPromptTokens() != null ? frameUsage.getPromptTokens() : 0;
                        int completion = frameUsage.getCompletionTokens() != null ? frameUsage.getCompletionTokens() : 0;
                        int total = frameUsage.getTotalTokens() != null ? frameUsage.getTotalTokens() : (prompt + completion);
                        if ((prompt > 0 || completion > 0 || total > 0)
                                && (prompt != lastPromptTokens || completion != lastCompletionTokens || total != lastTotalTokens)) {
                            lastPromptTokens = prompt;
                            lastCompletionTokens = completion;
                            lastTotalTokens = total;
                            usageRecorded = true;
                            traceCollector.addTokenUsage(prompt, completion, total);
                            traceCollector.addLog("INFO", "llm",
                                    "模型推理轮次统计：输入 " + prompt + " tokens，输出 " + completion + " tokens，合计 " + total + " tokens");
                            if (onUsageEvent != null) {
                                onUsageEvent.accept(traceCollector.toUsageJson());
                            }
                        }
                    }
                }

                // 2、获取生成结果
                Generation generation = chatResponse.getResult();
                String finishReason = generation == null || generation.getMetadata() == null
                        ? null : generation.getMetadata().getFinishReason();
                if (generation == null || generation.getOutput() == null) {
                    if (StringTool.isNotBlank(finishReason)) {
                        steps++;
                        if (pendingUsage != null) {
                            promptTokens += nullSafe(pendingUsage.getPromptTokens());
                            completionTokens += nullSafe(pendingUsage.getCompletionTokens());
                            cacheReadTokens += nullSafe(pendingUsage.getCacheReadInputTokens());
                            cacheWriteTokens += nullSafe(pendingUsage.getCacheWriteInputTokens());
                            pendingUsage = null;
                        }
                    }
                    continue;
                }
                Message output = generation.getOutput();
                Object reasoningObj = output.getMetadata().get(KEY_REASONING);
                String reasoning = reasoningObj instanceof String value ? value : null;

                // 3、思考过程增量输出
                String delta = computeReasoningDelta(prevReasoning, reasoning);
                if (StringTool.isNotEmpty(delta)) {
                    if (traceCollector != null) {
                        traceCollector.markFirstToken();
                    }
                    prevReasoning = reasoning;
                    thinkText.append(delta);
                    if (onThinking != null) {
                        onThinking.accept(delta);
                    }
                }

                // 4、回复内容增量输出
                String chunk = output.getText();
                if (StringTool.isNotEmpty(chunk)) {
                    if (traceCollector != null) {
                        traceCollector.markFirstToken();
                    }
                    fullText.append(chunk);
                    if (onContent != null) {
                        onContent.accept(chunk);
                    }
                }

                // 5、响应结束边界：结算用量、步数与截断标记
                if (StringTool.isNotBlank(finishReason)) {
                    steps++;
                    if (generation.getMetadata().getFinishReasonCategory() == FinishReasonCategory.TRUNCATED) {
                        truncated = true;
                    }
                    if (pendingUsage != null) {
                        promptTokens += nullSafe(pendingUsage.getPromptTokens());
                        completionTokens += nullSafe(pendingUsage.getCompletionTokens());
                        cacheReadTokens += nullSafe(pendingUsage.getCacheReadInputTokens());
                        cacheWriteTokens += nullSafe(pendingUsage.getCacheWriteInputTokens());
                        pendingUsage = null;
                    }
                }
            }

            // 兜底：未上报 finishReason 的供应商，按有内容记 1 步
            if (steps == 0 && (fullText.length() > 0 || thinkText.length() > 0)) {
                steps = 1;
            }
            // 未结算的尾部用量
            if (pendingUsage != null) {
                promptTokens += nullSafe(pendingUsage.getPromptTokens());
                completionTokens += nullSafe(pendingUsage.getCompletionTokens());
                cacheReadTokens += nullSafe(pendingUsage.getCacheReadInputTokens());
                cacheWriteTokens += nullSafe(pendingUsage.getCacheWriteInputTokens());
            }

            if (traceCollector != null) {
                traceCollector.incrementRoundIfNoUsage(usageRecorded);
                int rounds = traceCollector.getTokenUsage().getRounds();
                int totalTokens = traceCollector.getTokenUsage().getTotalTokens();
                traceCollector.finishSpanIfRunning(llmSpan, "SUCCESS",
                        "推理 " + rounds + " 轮，Token " + totalTokens + "，生成字符 " + fullText.length());
            }

            String usage = buildUsage(promptTokens, completionTokens, cacheReadTokens, cacheWriteTokens);
            return new ChatText(fullText.toString(), thinkText.toString(), truncated, usage, steps);
        } catch (Throwable e) {
            if (traceCollector != null) {
                boolean cancelledFlag = isCancelled(cancelled) || e instanceof CancellationException;
                traceCollector.finishSpanIfRunning(llmSpan, "ERROR",
                        cancelledFlag ? "流式推理已取消或超时中断" : e.getMessage());
            }
            throw e;
        }
    }

    /**
     * 检查取消或线程中断状态：触发时抛出 CancellationException 终止上游流消费
     */
    private void checkCancelled(BooleanSupplier cancelled) {
        if (isCancelled(cancelled)) {
            throw new CancellationException("对话生成已取消或超时");
        }
    }

    private boolean isCancelled(BooleanSupplier cancelled) {
        return (cancelled != null && cancelled.getAsBoolean()) || Thread.currentThread().isInterrupted();
    }

    /**
     * 用量整数读取：空值按 0
     */
    private static int nullSafe(Integer value) {
        return value == null ? 0 : value;
    }

    /**
     * 用量长整数读取：空值按 0
     */
    private static long nullSafe(Long value) {
        return value == null ? 0 : value;
    }

    /**
     * 本轮用量汇总为 JSON（无用量返回 null）
     */
    private static String buildUsage(int promptTokens, int completionTokens, long cacheReadTokens, long cacheWriteTokens) {
        int totalTokens = promptTokens + completionTokens;
        if (totalTokens <= 0) {
            return null;
        }
        Map<String, Object> usage = new LinkedHashMap<>();
        usage.put("input", promptTokens);
        usage.put("output", completionTokens);
        usage.put("totalTokens", totalTokens);
        usage.put("cacheRead", cacheReadTokens);
        usage.put("cacheWrite", cacheWriteTokens);
        return GSON.toJson(usage);
    }

    /**
     * 推理内容增量计算：与上轮累积内容比较，取首现差异子串；无变化返回 null
     */
    private String computeReasoningDelta(String prevReasoning, String reasoning) {
        if (StringTool.isBlank(reasoning) || reasoning.equals(prevReasoning)) {
            return null;
        }
        if (reasoning.startsWith(prevReasoning)) {
            return reasoning.substring(prevReasoning.length());
        }
        return reasoning;
    }

    /**
     * LLM 对话结果（内容 + 思考过程 + 用量/步数/截断标记）
     */
    public static class ChatText {

        private String content;         /* 回复内容 */
        private String thinking;        /* 思考过程（推理模型，可为空） */
        private boolean truncated;      /* 是否因输出长度上限被截断 */
        private String usage;           /* 本轮 Token 用量（JSON，可空） */
        private int steps;              /* 本轮模型响应次数 */

        public ChatText(String content, String thinking) {
            this(content, thinking, false, null, 0);
        }

        public ChatText(String content, String thinking, boolean truncated, String usage, int steps) {
            this.content = content;
            this.thinking = thinking;
            this.truncated = truncated;
            this.usage = usage;
            this.steps = steps;
        }

        public String getContent() {
            return content;
        }

        public String getThinking() {
            return thinking;
        }

        public boolean isTruncated() {
            return truncated;
        }

        public String getUsage() {
            return usage;
        }

        public int getSteps() {
            return steps;
        }

    }

}
