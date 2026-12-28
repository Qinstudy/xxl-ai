package com.xxl.ai.api.business.harness.loop;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.xxl.ai.api.business.harness.model.ModelStepListener;
import com.xxl.ai.api.business.harness.tool.ToolCallEvent;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * ChatEventCodec 与 ChatEventEnum 单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class ChatEventCodecTest {

    /* ChatEventEnum 精确包含 10 种 SSE 事件及约定 code */
    @Test
    void chatEventEnumContainsExactTenCodes() {
        Set<String> codes = Arrays.stream(ChatEventEnum.values())
                .map(ChatEventEnum::getCode)
                .collect(Collectors.toSet());
        assertEquals(Set.of(
                "stream", "thinking", "message", "notice", "tool",
                "retry", "session", "ping", "done", "error"
        ), codes);
    }

    /* buildRequestTrace 序列化 supplier/model/contextWindow 与消息列表，并跳过 null 项 */
    @Test
    void buildRequestTraceSkipsNullMessages() {
        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setSupplierId(2L);
        runtime.setModelName("glm-5.3-flash");
        runtime.setContextWindow(128000);

        List<ModelStepListener.ModelRequestMessage> messages = Arrays.asList(
                new ModelStepListener.ModelRequestMessage("system", "sys"),
                null,
                new ModelStepListener.ModelRequestMessage(null, null)
        );

        String trace = ChatEventCodec.buildRequestTrace(runtime, messages);
        JsonObject root = JsonParser.parseString(trace).getAsJsonObject();
        assertEquals(2L, root.get("providerId").getAsLong());
        assertEquals("glm-5.3-flash", root.get("modelId").getAsString());
        assertEquals(128000, root.get("contextWindow").getAsInt());

        JsonObject req = JsonParser.parseString(root.get("request").getAsString()).getAsJsonObject();
        JsonArray arr = req.getAsJsonArray("messages");
        assertEquals(2, arr.size());
        assertEquals("system", arr.get(0).getAsJsonObject().get("role").getAsString());
        assertEquals("", arr.get(1).getAsJsonObject().get("role").getAsString());
        assertEquals("", arr.get(1).getAsJsonObject().get("content").getAsString());
    }

    /* modelLlmData 在请求快照非法 JSON 时兜底保留 reasoning 与 response */
    @Test
    void modelLlmDataFallsBackGracefullyOnBadRequestTrace() {
        JsonObject merged = JsonParser.parseString(
                ChatEventCodec.modelLlmData("{bad-json", "think", "final", null, "COMPLETED")
        ).getAsJsonObject();
        assertEquals("think", merged.get("reasoning").getAsString());
        JsonObject resp = JsonParser.parseString(merged.get("response").getAsString()).getAsJsonObject();
        assertEquals("assistant", resp.get("role").getAsString());
        assertEquals("COMPLETED", resp.get("finishReason").getAsString());

        JsonObject withTrace = JsonParser.parseString(
                ChatEventCodec.modelLlmData("{\"providerId\":9}", null, null, null, null)
        ).getAsJsonObject();
        assertEquals(9, withTrace.get("providerId").getAsInt());
        assertEquals("", withTrace.get("reasoning").getAsString());
        JsonObject emptyResp = JsonParser.parseString(withTrace.get("response").getAsString()).getAsJsonObject();
        assertEquals(0, emptyResp.getAsJsonArray("content").size());
    }

    /* modelResponse 按 thinking -> text -> toolCall 顺序组装 blocks 并附带 finishReason */
    @Test
    void modelResponseOrdersBlocksAndIncludesFinishReason() {
        String json = ChatEventCodec.modelResponse(
                "先分析",
                "最终结论",
                List.of(new ModelStepListener.ModelToolCall("tc_1", "Read", "{\"path\":\"a.txt\"}")),
                "COMPLETED"
        );
        JsonObject root = JsonParser.parseString(json).getAsJsonObject();
        assertEquals("assistant", root.get("role").getAsString());
        assertEquals("COMPLETED", root.get("finishReason").getAsString());

        JsonArray content = root.getAsJsonArray("content");
        assertEquals(3, content.size());
        assertEquals("thinking", content.get(0).getAsJsonObject().get("type").getAsString());
        assertEquals("text", content.get(1).getAsJsonObject().get("type").getAsString());
        assertEquals("toolCall", content.get(2).getAsJsonObject().get("type").getAsString());
        assertEquals("tc_1", content.get(2).getAsJsonObject().get("id").getAsString());
        assertEquals("Read", content.get(2).getAsJsonObject().get("name").getAsString());

        // 空 finishReason 不输出字段
        JsonObject empty = JsonParser.parseString(ChatEventCodec.modelResponse("", "", null, "  ")).getAsJsonObject();
        assertEquals(0, empty.getAsJsonArray("content").size());
        assertFalse(empty.has("finishReason"));
    }

    /* toolEventData / thinkingData / noticeData 字段契约与 null 归一 */
    @Test
    void eventPayloadHelpersPreserveFieldsAndNormalizeNulls() {
        ToolCallEvent event = new ToolCallEvent(
                "rag-1", "KnowledgeRetrieval", ToolCallEvent.STATUS_SUCCESS,
                ToolCallEvent.SOURCE_RAG, "知识库", "{\"query\":\"hi\"}",
                "命中1段", "[]", 42L
        );
        JsonObject toolJson = JsonParser.parseString(ChatEventCodec.toolEventData(2, event)).getAsJsonObject();
        assertEquals(2, toolJson.get("stepNo").getAsInt());
        assertEquals("rag", toolJson.get("source").getAsString());
        assertEquals("rag-1", toolJson.get("id").getAsString());
        assertTrue(toolJson.has("durationMs"));

        JsonObject thinkingJson = JsonParser.parseString(ChatEventCodec.thinkingData(10L, 1, null)).getAsJsonObject();
        assertEquals(10L, thinkingJson.get("eventId").getAsLong());
        assertEquals(1, thinkingJson.get("stepNo").getAsInt());
        assertEquals("", thinkingJson.get("delta").getAsString());

        JsonObject noticeJson = JsonParser.parseString(ChatEventCodec.noticeData(11L, 0, null)).getAsJsonObject();
        assertEquals(11L, noticeJson.get("eventId").getAsLong());
        assertEquals(0, noticeJson.get("stepNo").getAsInt());
        assertEquals("", noticeJson.get("text").getAsString());
    }

}
