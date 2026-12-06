package com.xxl.ai.api.business.harness.tool;

import com.google.gson.Gson;
import com.xxl.ai.api.business.harness.loop.TraceCollector;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.ai.tool.ToolCallback;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

/**
 * AskUserTool（[FEAT-016] HITL P0）单元测试
 *
 * @author xxl-ai 2026-12-01
 */
public class AskUserToolTest {

    private static final Gson GSON = new Gson();

    @Test
    @DisplayName("1. 验证 returnDirect=true 元数据、旁路 JSON 载荷与纯文本 Markdown 返回值")
    public void testBuildCallbackAndReturnDirectMarkdown() {
        AtomicReference<TraceCollector.InteractionPayload> captured = new AtomicReference<>();
        ToolCallback callback = AskUserTool.buildCallback(captured::set);

        Assertions.assertEquals(AskUserTool.TOOL_NAME, callback.getToolDefinition().name());
        Assertions.assertTrue(callback.getToolMetadata().returnDirect(), "ask_user 必须设置 returnDirect=true 以跳出工具循环");

        Map<String, Object> q1 = new LinkedHashMap<>();
        q1.put("questionId", "time_range");
        q1.put("question", "请问要查询哪个时间范围的订单？");
        q1.put("options", List.of("最近7天", "最近30天", "本季度"));
        q1.put("multiSelect", false);
        q1.put("allowOther", true);

        Map<String, Object> q2 = new LinkedHashMap<>();
        q2.put("question", "需要包含哪些统计维度？");
        q2.put("options", "销售额, 订单量，退单率");
        q2.put("multiSelect", true);

        String result = callback.call(GSON.toJson(Map.of("questions", List.of(q1, q2))));

        // 验证旁路结构化交互载荷
        TraceCollector.InteractionPayload payload = captured.get();
        Assertions.assertNotNull(payload);
        Assertions.assertEquals("ask_user", payload.getType());
        Assertions.assertEquals("PENDING", payload.getStatus());
        Assertions.assertEquals(2, payload.getQuestions().size());
        Assertions.assertEquals("time_range", payload.getQuestions().get(0).getQuestionId());
        Assertions.assertEquals("q2", payload.getQuestions().get(1).getQuestionId());
        Assertions.assertEquals(List.of("销售额", "订单量", "退单率"), payload.getQuestions().get(1).getOptions());
        Assertions.assertTrue(payload.getQuestions().get(1).isMultiSelect());

        // 验证返回值未被 DefaultToolCallResultConverter 二次 JSON 转义
        Assertions.assertFalse(result.startsWith("\""), "返回值不应被包裹多余双引号");
        Assertions.assertFalse(result.contains("\\n"), "返回值不应包含未解码的 \\n 转义符");
        Assertions.assertTrue(result.contains("请问要查询哪个时间范围的订单？"));
        Assertions.assertTrue(result.contains("- 最近7天"));
        Assertions.assertTrue(result.contains("（多选）"));
    }

    @Test
    @DisplayName("2. 验证题目数(5)与选项数(8)上限截断及空入参兜底")
    public void testTruncationAndFallback() {
        List<Map<String, Object>> manyQuestions = new ArrayList<>();
        for (int i = 1; i <= 7; i++) {
            List<String> opts = new ArrayList<>();
            for (int j = 1; j <= 10; j++) {
                opts.add("选项" + j);
            }
            manyQuestions.add(Map.of("question", "问题" + i, "options", opts));
        }

        TraceCollector.InteractionPayload payload = AskUserTool.parsePayload(Map.of("questions", manyQuestions));
        Assertions.assertEquals(AskUserTool.MAX_QUESTIONS, payload.getQuestions().size());
        Assertions.assertEquals(AskUserTool.MAX_OPTIONS, payload.getQuestions().get(0).getOptions().size());

        // 空/畸形入参应兜底生成 1 条可用追问而非抛异常
        TraceCollector.InteractionPayload fallback = AskUserTool.parsePayload(Map.of());
        Assertions.assertEquals(1, fallback.getQuestions().size());
        Assertions.assertEquals("q1", fallback.getQuestions().get(0).getQuestionId());
        Assertions.assertFalse(fallback.getQuestions().get(0).getOptions().isEmpty());

        // 验证 TraceCollector 仅在写入 interaction 后才序列化 interaction 字段
        TraceCollector collector = new TraceCollector(200L, 10L, 1L, "worker-0");
        Assertions.assertFalse(collector.toExtJson().contains("\"interaction\""), "未设置 interaction 时不应冗余序列化");
        collector.setInteraction(fallback);
        String extJson = collector.toExtJson();
        Assertions.assertTrue(extJson.contains("\"interaction\""), "设置 interaction 后 extJson 应包含 interaction 字段");
        Assertions.assertTrue(extJson.contains("PENDING"));
    }

}
