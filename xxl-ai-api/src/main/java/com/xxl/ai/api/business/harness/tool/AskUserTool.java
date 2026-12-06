package com.xxl.ai.api.business.harness.tool;

import com.xxl.ai.api.business.harness.loop.TraceCollector;
import com.xxl.tool.core.StringTool;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.function.FunctionToolCallback;
import org.springframework.ai.tool.metadata.ToolMetadata;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

/**
 * 对话级意图澄清与选参工具（harness，[FEAT-016] HITL P0）
 *
 * 作用：
 *  1、当用户需求模糊或缺少关键查询/执行参数时，模型主动调用 {@code ask_user} 向用户发起 1~5 个结构化选择题；
 *  2、通过 Spring AI 2.x {@code ToolMetadata.returnDirect(true)} 直接跳出工具循环并释放 Worker 消费线程，绝不阻塞等待；
 *  3、结构化问题卡经旁路回调推流（EVENT_INTERACTION）并写入 {@code ext_json.interaction}，返回值输出可读中文 Markdown 提问清单供历史回放。
 *
 * @author xxl-ai 2026-12-01
 */
public final class AskUserTool {

    private static final Logger logger = LoggerFactory.getLogger(AskUserTool.class);

    /** 工具名称（禁止与外部 MCP 工具名冲突） */
    public static final String TOOL_NAME = "ask_user";
    /** 交互载荷类型：意图澄清 */
    public static final String TYPE_ASK_USER = "ask_user";
    /** 交互初始状态：待用户回答 */
    public static final String STATUS_PENDING = "PENDING";
    /** 单次追问最大题目数 */
    public static final int MAX_QUESTIONS = 5;
    /** 单题最大候选选项数 */
    public static final int MAX_OPTIONS = 8;

    /** 工具描述：约束模型仅在必要时单独调用，避免与其它工具同轮并发冲掉 returnDirect */
    private static final String TOOL_DESCRIPTION = "Ask the user 1 to 5 concise clarification questions with candidate options when key parameters or preferences are missing. "
            + "IMPORTANT: Call ask_user ALONE in its own turn and do NOT call other tools in the same round, because this tool returns directly to wait for the user's answer.";

    /** 工具入参 JSON Schema */
    private static final String INPUT_SCHEMA = """
            {
              "type": "object",
              "properties": {
                "questions": {
                  "type": "array",
                  "description": "1 to 5 structured clarification questions for the user",
                  "minItems": 1,
                  "maxItems": 5,
                  "items": {
                    "type": "object",
                    "properties": {
                      "questionId": { "type": "string", "description": "Short question identifier such as q1" },
                      "question": { "type": "string", "description": "Clear question text in the user's language" },
                      "options": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "2 to 8 candidate choices"
                      },
                      "multiSelect": { "type": "boolean", "description": "Whether multiple choices are allowed" },
                      "allowOther": { "type": "boolean", "description": "Whether free-text supplement is allowed" }
                    },
                    "required": ["question", "options"]
                  }
                }
              },
              "required": ["questions"]
            }
            """;

    private AskUserTool() {
    }

    /**
     * 构建 ask_user ToolCallback 实例（每次对话请求独立绑定旁路回调）
     *
     * @param onInteraction 旁路回调（写入 TraceCollector 并向结果流推送 EVENT_INTERACTION，可空）
     * @return 标准 Spring AI ToolCallback（returnDirect = true）
     */
    public static ToolCallback buildCallback(Consumer<TraceCollector.InteractionPayload> onInteraction) {
        return FunctionToolCallback.<Map<String, Object>, String>builder(TOOL_NAME,
                        arguments -> handleCall(arguments, onInteraction))
                .description(TOOL_DESCRIPTION)
                .inputType(Map.class)
                .inputSchema(INPUT_SCHEMA)
                .toolMetadata(ToolMetadata.builder().returnDirect(true).build())
                // 显式透传纯文本返回值，避免 DefaultToolCallResultConverter 对 String 做二次 JSON 转义导致 \\n 与双引号污染气泡正文
                .toolCallResultConverter((result, returnType) -> result == null ? "" : String.valueOf(result))
                .build();
    }

    /**
     * 执行 ask_user：解析清洗入参 → 触发旁路事件回调 → 返回可读中文 Markdown 提问清单
     */
    static String handleCall(Map<String, Object> arguments, Consumer<TraceCollector.InteractionPayload> onInteraction) {
        TraceCollector.InteractionPayload payload = parsePayload(arguments);
        if (onInteraction != null) {
            try {
                onInteraction.accept(payload);
            } catch (Exception e) {
                logger.warn("ask_user 旁路交互回调推送失败, err={}", e.getMessage());
            }
        }
        return formatMarkdown(payload);
    }

    /**
     * 解析并归一化模型传入的结构化问题列表（空或非法入参兜底生成默认澄清题）
     */
    static TraceCollector.InteractionPayload parsePayload(Map<String, Object> arguments) {
        List<TraceCollector.InteractionQuestion> normalized = new ArrayList<>();
        Object rawQuestions = arguments == null ? null : arguments.get("questions");

        if (rawQuestions instanceof List<?> list) {
            int seq = 1;
            for (Object item : list) {
                if (normalized.size() >= MAX_QUESTIONS) {
                    break;
                }
                if (!(item instanceof Map<?, ?> map)) {
                    continue;
                }
                String questionText = stringVal(map.get("question"));
                if (StringTool.isBlank(questionText)) {
                    continue;
                }
                String qId = stringVal(map.get("questionId"));
                if (StringTool.isBlank(qId)) {
                    qId = "q" + seq;
                }
                TraceCollector.InteractionQuestion question = new TraceCollector.InteractionQuestion();
                question.setQuestionId(qId);
                question.setQuestion(questionText);
                question.setOptions(parseOptions(map.get("options")));
                question.setMultiSelect(parseBoolean(map.get("multiSelect"), false));
                question.setAllowOther(parseBoolean(map.get("allowOther"), true));
                normalized.add(question);
                seq++;
            }
        }

        // 兜底：防止模型传入空数组或畸形参数导致卡片空白
        if (normalized.isEmpty()) {
            TraceCollector.InteractionQuestion fallback = new TraceCollector.InteractionQuestion();
            fallback.setQuestionId("q1");
            fallback.setQuestion("请补充确认您的具体需求或偏好条件：");
            fallback.setOptions(List.of("按默认通用方式处理", "我想补充详细说明"));
            fallback.setMultiSelect(false);
            fallback.setAllowOther(true);
            normalized.add(fallback);
        }

        TraceCollector.InteractionPayload payload = new TraceCollector.InteractionPayload();
        payload.setType(TYPE_ASK_USER);
        payload.setStatus(STATUS_PENDING);
        payload.setQuestions(normalized);
        return payload;
    }

    /**
     * 将结构化追问渲染为人类可读的中文 Markdown 提问摘要（用于助手正文落库与历史上下文回放）
     */
    static String formatMarkdown(TraceCollector.InteractionPayload payload) {
        StringBuilder sb = new StringBuilder();
        sb.append("为了更准确地为您处理，请先确认以下信息：\n");
        List<TraceCollector.InteractionQuestion> questions = payload.getQuestions();
        if (questions == null) {
            return sb.toString();
        }
        for (int i = 0; i < questions.size(); i++) {
            TraceCollector.InteractionQuestion q = questions.get(i);
            String modeTip = q.isMultiSelect() ? "（多选）" : "（单选）";
            sb.append('\n').append(i + 1).append(". **").append(q.getQuestion()).append("**").append(modeTip);
            List<String> opts = q.getOptions();
            if (opts != null && !opts.isEmpty()) {
                for (String opt : opts) {
                    sb.append("\n   - ").append(opt);
                }
                if (q.isAllowOther()) {
                    sb.append("\n   - *可直接在卡片下方补充其他说明*");
                }
            } else {
                sb.append("\n   - *请在下方输入您的补充说明*");
            }
        }
        return sb.toString();
    }

    /**
     * 解析候选选项列表（支持数组或逗号分隔字符串，去重并限制最多 8 项）
     */
    private static List<String> parseOptions(Object rawOptions) {
        Set<String> unique = new LinkedHashSet<>();
        if (rawOptions instanceof List<?> list) {
            for (Object item : list) {
                if (unique.size() >= MAX_OPTIONS) {
                    break;
                }
                String text = stringVal(item);
                if (StringTool.isNotBlank(text)) {
                    unique.add(text);
                }
            }
        } else if (rawOptions instanceof String str && StringTool.isNotBlank(str)) {
            String[] parts = str.split("[,，\\n]+");
            for (String part : parts) {
                if (unique.size() >= MAX_OPTIONS) {
                    break;
                }
                String trimmed = part == null ? "" : part.trim();
                if (StringTool.isNotBlank(trimmed)) {
                    unique.add(trimmed);
                }
            }
        }
        return new ArrayList<>(unique);
    }

    private static String stringVal(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static boolean parseBoolean(Object value, boolean defaultValue) {
        if (value == null) {
            return defaultValue;
        }
        if (value instanceof Boolean b) {
            return b;
        }
        String text = String.valueOf(value).trim().toLowerCase();
        if ("true".equals(text) || "1".equals(text)) {
            return true;
        }
        if ("false".equals(text) || "0".equals(text)) {
            return false;
        }
        return defaultValue;
    }

}
