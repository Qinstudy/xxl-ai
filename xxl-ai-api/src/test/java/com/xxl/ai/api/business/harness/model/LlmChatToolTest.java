package com.xxl.ai.api.business.harness.model;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.xxl.ai.api.business.harness.content.ContentTool;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.metadata.ChatGenerationMetadata;
import org.springframework.ai.chat.metadata.ChatResponseMetadata;
import org.springframework.ai.chat.metadata.FinishReasonCategory;
import org.springframework.ai.chat.metadata.Usage;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.content.Media;
import org.springframework.util.MimeTypeUtils;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Sinks;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * LlmChatTool 流式响应、截断/重试分类与工具轮次分界单元测试（U2-W02 / INV-06）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class LlmChatToolTest {

    @Mock
    private LlmModelFactory llmModelFactory;

    private LlmChatTool llmChatTool;

    @BeforeEach
    void setUp() {
        llmChatTool = new LlmChatTool();
        TestReflectSupport.setField(llmChatTool, "llmModelFactory", llmModelFactory);
    }

    /* buildMessages：系统指令 + 历史(跳过空role/assistant去图) + 当前多模态用户消息 */
    @Test
    void buildMessagesAssemblesRolesAndStripsAssistantImages() {
        Media img = Media.builder().mimeType(MimeTypeUtils.IMAGE_PNG).data("png".getBytes()).build();
        List<ContentTool.HistoryMessage> history = List.of(
                new ContentTool.HistoryMessage("", "skip", List.of()),
                new ContentTool.HistoryMessage("user", "u1", List.of(img)),
                new ContentTool.HistoryMessage("assistant", "a1", List.of(img))
        );
        LlmChatTool.ChatRequest req = new LlmChatTool.ChatRequest(
                new SupplierRuntime(), "s1", "sys", history, "cur", List.of(img), null, null);

        List<Message> messages = TestReflectSupport.invoke(llmChatTool, "buildMessages", req);
        assertEquals(4, messages.size());
        assertEquals("sys", messages.get(0).getText());
        assertEquals(1, ((UserMessage) messages.get(1)).getMedia().size());
        assertTrue(messages.get(2) instanceof AssistantMessage);
        assertEquals(1, ((UserMessage) messages.get(3)).getMedia().size());

        LlmChatTool.ChatRequest plain = LlmChatTool.ChatRequest.plain(new SupplierRuntime(), "s2", "sys2", "hi");
        assertTrue(plain.history().isEmpty());
        assertNull(plain.tools());
    }

    /* computeReasoningDelta 与 buildUsage（扣除缓存读写计算未缓存 input） */
    @Test
    void computeReasoningDeltaAndBuildUsage() {
        assertNull(TestReflectSupport.invoke(llmChatTool, "computeReasoningDelta", "abc", ""));
        assertNull(TestReflectSupport.invoke(llmChatTool, "computeReasoningDelta", "abc", "abc"));
        assertEquals("def", TestReflectSupport.invoke(llmChatTool, "computeReasoningDelta", "abc", "abcdef"));
        assertEquals("xyz", TestReflectSupport.invoke(llmChatTool, "computeReasoningDelta", "abc", "xyz"));

        assertNull(TestReflectSupport.invoke(llmChatTool, "buildUsage", 0, 0, 0L, 0L));
        String json = TestReflectSupport.invoke(llmChatTool, "buildUsage", 100, 20, 30L, 10L);
        JsonObject usage = JsonParser.parseString(json).getAsJsonObject();
        assertEquals(60, usage.get("input").getAsInt());
        assertEquals(20, usage.get("output").getAsInt());
        assertEquals(120, usage.get("totalTokens").getAsInt());
        assertEquals(30, usage.get("cacheRead").getAsInt());
        assertEquals(10, usage.get("cacheWrite").getAsInt());
    }

    /* U2-W02 分支 1：收到 COMPLETED 后流尾抛异常 → 忽略尾异常，按正常完成返回 */
    @Test
    void u2_w02_ignoresTailExceptionAfterCompletedFinishReason() {
        CountDownLatch consumed = new CountDownLatch(1);
        ChatClient.ChatClientRequestSpec spec = mockSpec(chunkThenErrorAfterConsumed(
                chunk("完整回复", null, "stop", FinishReasonCategory.COMPLETED, null),
                new RuntimeException("tail reset"),
                consumed));
        LlmChatTool.ChatCallbacks cb = new LlmChatTool.ChatCallbacks(
                null, text -> consumed.countDown(), null, null);
        LlmChatTool.ChatText result = TestReflectSupport.invoke(
                llmChatTool, "stream", "s1", spec, cb, new AtomicBoolean(false));

        assertEquals("完整回复", result.content());
        assertFalse(result.truncated());
        assertEquals(1, result.steps());
    }

    /* U2-W02 / INV-06 分支 2：已输出正文但无结束原因断流 → 直接按 truncated 收敛，不抛异常 */
    @Test
    void u2_w02_inv06_partialContentDisconnectConvergesAsTruncated() {
        CountDownLatch consumed = new CountDownLatch(1);
        ChatClient.ChatClientRequestSpec spec = mockSpec(chunkThenErrorAfterConsumed(
                chunk("半截回复", null, null, null, null),
                new RuntimeException("connection dropped"),
                consumed));
        LlmChatTool.ChatCallbacks cb = new LlmChatTool.ChatCallbacks(
                null, text -> consumed.countDown(), null, null);
        LlmChatTool.ChatText result = TestReflectSupport.invoke(
                llmChatTool, "stream", "s1", spec, cb, new AtomicBoolean(false));

        assertEquals("半截回复", result.content());
        assertTrue(result.truncated());
    }

    /* U2-W02 分支 3：无正文中断或 FILTERED / 原始 error → 回调 onStepError 并抛异常交上层重试 */
    @Test
    void u2_w02_emptyDisconnectAndFailureFinishReasonThrowAndNotifyStepError() {
        List<ModelStepListener.ModelStep> errors = new ArrayList<>();
        ModelStepListener listener = new ModelStepListener() {
            @Override
            public void onStepStart() {
            }

            @Override
            public void onStepEnd(ModelStep step) {
            }

            @Override
            public void onStepError(ModelStep step) {
                errors.add(step);
            }
        };
        CountDownLatch consumed = new CountDownLatch(1);
        LlmChatTool.ChatCallbacks cb = new LlmChatTool.ChatCallbacks(
                delta -> consumed.countDown(), null, null, listener);

        // 已有思考无正文后断流
        ChatClient.ChatClientRequestSpec spec1 = mockSpec(chunkThenErrorAfterConsumed(
                chunk(null, "思考中", null, null, null),
                new RuntimeException("network reset"),
                consumed));
        assertThrows(RuntimeException.class, () -> TestReflectSupport.invoke(
                llmChatTool, "stream", "s1", spec1, cb, new AtomicBoolean(false)));
        assertEquals(1, errors.size());

        // 明确 FILTERED 失败结束原因（已有前置输出后命中 content_filter 仍必须抛异常并回调 onStepError）
        ChatClient.ChatClientRequestSpec spec2 = mockSpec(Flux.just(
                chunk("前置输出", null, null, null, null),
                chunk("被拦截内容", null, "content_filter", FinishReasonCategory.FILTERED, null)
        ));
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            assertThrows(IllegalStateException.class, () -> TestReflectSupport.invoke(
                    llmChatTool, "stream", "s1", spec2, cb, new AtomicBoolean(false)));
        }
        assertEquals(2, errors.size());
    }

    /* 工具轮次分界与尾随 usage-only 块归并 */
    @Test
    void toolRoundBoundaryAndTrailingUsageOnlyChunkAreSettled() {
        List<ModelStepListener.ModelStep> ended = new ArrayList<>();
        ModelStepListener listener = new ModelStepListener() {
            @Override
            public void onStepStart() {
            }

            @Override
            public void onStepEnd(ModelStep step) {
                ended.add(step);
            }
        };
        LlmChatTool.ChatCallbacks cb = new LlmChatTool.ChatCallbacks(null, null, null, listener);
        Usage usage = mock(Usage.class);
        when(usage.getPromptTokens()).thenReturn(50);
        when(usage.getCompletionTokens()).thenReturn(10);
        when(usage.getCacheReadInputTokens()).thenReturn(0L);
        when(usage.getCacheWriteInputTokens()).thenReturn(0L);

        ChatClient.ChatClientRequestSpec spec = mockSpec(Flux.just(
                chunk("最终答复", null, "stop", FinishReasonCategory.COMPLETED, null),
                usageOnly(usage)
        ));
        LlmChatTool.ChatText result = TestReflectSupport.invoke(
                llmChatTool, "stream", "s1", spec, cb, new AtomicBoolean(false));

        assertEquals(1, ended.size());
        assertNotNull(ended.get(0).usage());
        assertNotNull(result.usage());
        JsonObject total = JsonParser.parseString(result.usage()).getAsJsonObject();
        assertEquals(60, total.get("totalTokens").getAsInt());
    }

    private ChatClient.ChatClientRequestSpec mockSpec(Flux<ChatResponse> flux) {
        ChatClient.ChatClientRequestSpec spec = mock(ChatClient.ChatClientRequestSpec.class);
        ChatClient.StreamResponseSpec streamSpec = mock(ChatClient.StreamResponseSpec.class);
        when(spec.stream()).thenReturn(streamSpec);
        when(streamSpec.chatResponse()).thenReturn(flux);
        return spec;
    }

    private ChatResponse chunk(String text, String reasoning, String finishReason,
                               FinishReasonCategory category, Usage usage) {
        Map<String, Object> meta = reasoning == null ? Map.of() : Map.of("reasoningContent", reasoning);
        AssistantMessage msg = AssistantMessage.builder().content(text == null ? "" : text).properties(meta).build();
        ChatGenerationMetadata.Builder gMeta = ChatGenerationMetadata.builder();
        if (finishReason != null) {
            gMeta.finishReason(finishReason);
        }
        if (category != null) {
            gMeta.finishReasonCategory(category);
        }
        Generation gen = new Generation(msg, gMeta.build());
        ChatResponseMetadata.Builder rMeta = ChatResponseMetadata.builder();
        if (usage != null) {
            rMeta.usage(usage);
        }
        return ChatResponse.builder().generations(List.of(gen)).metadata(rMeta.build()).build();
    }

    private ChatResponse usageOnly(Usage usage) {
        ChatResponseMetadata rMeta = ChatResponseMetadata.builder().usage(usage).build();
        return ChatResponse.builder().generations(List.of()).metadata(rMeta).build();
    }

    /* 先发射首块，待消费回调释放 latch 后再异步发射异常，规避 Reactor toIterable 预取时提前抛出异常 */
    private Flux<ChatResponse> chunkThenErrorAfterConsumed(ChatResponse first,
                                                           RuntimeException error,
                                                           CountDownLatch consumed) {
        Sinks.Many<ChatResponse> sink = Sinks.many().unicast().onBackpressureBuffer();
        sink.tryEmitNext(first);
        Thread emitter = new Thread(() -> {
            try {
                consumed.await(2, TimeUnit.SECONDS);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            sink.tryEmitError(error);
        }, "test-flux-error-emitter");
        emitter.setDaemon(true);
        emitter.start();
        return sink.asFlux();
    }

}
