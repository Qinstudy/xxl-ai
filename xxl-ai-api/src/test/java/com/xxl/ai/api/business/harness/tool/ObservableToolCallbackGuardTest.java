package com.xxl.ai.api.business.harness.tool;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.xxl.ai.api.business.harness.loop.TraceCollector;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.function.FunctionToolCallback;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * ObservableToolCallback + ToolApprovalGuard 物理直拒联动单元测试（[FEAT-016] HITL P0.5）
 *
 * @author xxl-ai 2026-12-01
 */
public class ObservableToolCallbackGuardTest {

    private static final Gson GSON = new Gson();

    @Test
    @DisplayName("1. 命中 P0.5 高危阻断时底层 delegate 零执行，并落盘 BLOCKED 状态与 security 审计日志")
    public void testBlockedCallNeverInvokesDelegate() {
        AtomicInteger invokeCount = new AtomicInteger(0);
        ToolCallback delegate = FunctionToolCallback.<Map<String, Object>, String>builder("mysql__query", args -> {
                    invokeCount.incrementAndGet();
                    return "executed";
                })
                .description("Execute SQL query")
                .inputType(Map.class)
                .build();

        TraceCollector traceCollector = new TraceCollector(101L, 12L, 3L, "worker-0");
        ToolApprovalGuard guard = new ToolApprovalGuard(true, "READ_ONLY", "");
        List<String> emittedEvents = new ArrayList<>();

        ToolCallback[] wrapped = ObservableToolCallback.wrapAll(
                List.of(new ObservableToolCallback.TaggedTool("MCP", delegate)),
                traceCollector,
                emittedEvents::add,
                guard,
                ToolApprovalGuard.AccessMode.PUBLIC_ANON
        );
        Assertions.assertEquals(1, wrapped.length);

        String blockedResult = wrapped[0].call("{\"sql\":\"DELETE FROM demo_order WHERE id = 1\"}");

        Assertions.assertEquals(0, invokeCount.get(), "被物理阻断时底层工具绝不能执行");
        Assertions.assertTrue(blockedResult.startsWith(ToolApprovalGuard.DENIED_PREFIX));
        Assertions.assertEquals(1, traceCollector.getToolTraces().size());
        Assertions.assertEquals("BLOCKED", traceCollector.getToolTraces().get(0).getStatus());
        Assertions.assertTrue(traceCollector.getToolTraces().get(0).getErrorMsg().contains("SQL_WRITE_BLOCKED"));

        // 结束 Run 时 BLOCKED 状态不得被 completeRun 覆写
        traceCollector.completeRun("COMPLETED", null);
        Assertions.assertEquals("BLOCKED", traceCollector.getToolTraces().get(0).getStatus());
        Assertions.assertTrue(traceCollector.getSpans().stream().anyMatch(s -> "BLOCKED".equals(s.getStatus())));
        Assertions.assertTrue(traceCollector.getLogs().stream()
                .anyMatch(l -> "WARN".equals(l.getLevel()) && "security".equals(l.getStage())));

        // 验证末尾推送的 SSE tool 帧状态为 BLOCKED
        Assertions.assertEquals(2, emittedEvents.size());
        JsonObject lastEvent = GSON.fromJson(emittedEvents.get(1), JsonObject.class);
        Assertions.assertEquals("BLOCKED", lastEvent.get("status").getAsString());
    }

    @Test
    @DisplayName("2. 合法只读查询正常放行透传并记录 SUCCESS")
    public void testAllowedReadCallExecutesNormally() {
        AtomicInteger invokeCount = new AtomicInteger(0);
        ToolCallback delegate = FunctionToolCallback.<Map<String, Object>, String>builder("mysql__query", args -> {
                    invokeCount.incrementAndGet();
                    return "[{\"count\":42}]";
                })
                .description("Execute SQL query")
                .inputType(Map.class)
                .build();

        TraceCollector traceCollector = new TraceCollector(102L, 12L, 3L, "worker-0");
        ToolApprovalGuard guard = new ToolApprovalGuard(true, "READ_ONLY", "");

        ToolCallback[] wrapped = ObservableToolCallback.wrapAll(
                List.of(new ObservableToolCallback.TaggedTool("MCP", delegate)),
                traceCollector,
                null,
                guard,
                ToolApprovalGuard.AccessMode.PUBLIC_ANON
        );

        String okResult = wrapped[0].call("{\"sql\":\"SELECT COUNT(*) AS count FROM demo_order WHERE action = 'delete'\"}");

        Assertions.assertEquals(1, invokeCount.get());
        Assertions.assertTrue(okResult.contains("42"));
        Assertions.assertEquals("SUCCESS", traceCollector.getToolTraces().get(0).getStatus());
    }

}
