package com.xxl.ai.api.business.harness.tool;

import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.Test;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.definition.ToolDefinition;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * ToolTraceCallback 追踪事件、MCP 展示名、JSON 详情与截断单元测试
 *
 * @author xxl-ai 2026-12-25
 */
class ToolTraceCallbackTest {

    @Test
    void constantsMatchDetailSpec() {
        assertEquals(4000, (Integer) TestReflectSupport.staticField(ToolTraceCallback.class, "MAX_TEXT_LENGTH"));
        assertEquals(200_000, (Integer) TestReflectSupport.staticField(ToolTraceCallback.class, "MAX_DETAILS_LENGTH"));
    }

    @Test
    void callEmitsRunningAndSuccessWithLabelDetailsAndClip() {
        ToolCallback delegate = mock(ToolCallback.class);
        ToolDefinition def = mock(ToolDefinition.class);
        when(delegate.getToolDefinition()).thenReturn(def);
        when(def.name()).thenReturn("sample__calculator");
        when(delegate.call("{\"expr\":\"1+1\"}")).thenReturn("{\"result\":2}");

        List<ToolCallEvent> events = new ArrayList<>();
        ToolTraceCallback callback = new ToolTraceCallback(delegate, ToolCallEvent.SOURCE_MCP, events::add);
        assertEquals("{\"result\":2}", callback.call("{\"expr\":\"1+1\"}"));

        assertEquals(2, events.size());
        assertEquals(ToolCallEvent.STATUS_RUNNING, events.get(0).status());
        assertEquals("sample · calculator", events.get(0).label());
        assertEquals(ToolCallEvent.STATUS_SUCCESS, events.get(1).status());
        assertEquals("{\"result\":2}", events.get(1).details());
        assertEquals(events.get(0).id(), events.get(1).id());
    }

    @Test
    void callEmitsErrorAndRethrowsOnFailure() {
        ToolCallback delegate = mock(ToolCallback.class);
        ToolDefinition def = mock(ToolDefinition.class);
        when(delegate.getToolDefinition()).thenReturn(def);
        when(def.name()).thenReturn("Read");
        when(delegate.call("in")).thenThrow(new IllegalStateException("denied"));

        List<ToolCallEvent> events = new ArrayList<>();
        ToolTraceCallback callback = new ToolTraceCallback(delegate, ToolCallEvent.SOURCE_BUILTIN, events::add);
        assertThrows(IllegalStateException.class, () -> callback.call("in"));

        assertEquals(2, events.size());
        assertNull(events.get(0).label());
        assertEquals(ToolCallEvent.STATUS_ERROR, events.get(1).status());
        assertEquals("denied", events.get(1).result());
        assertNull(events.get(1).details());
    }

    @Test
    void clipAndDetailsOfBoundaryCases() {
        String longText = "a".repeat(4005);
        String clipped = TestReflectSupport.invoke(
                new ToolTraceCallback(mock(ToolCallback.class), "builtin", e -> {}), "clip", longText);
        assertEquals(4001, clipped.length());
        assertTrue(clipped.endsWith("…"));

        String plain = TestReflectSupport.invoke(
                new ToolTraceCallback(mock(ToolCallback.class), "builtin", e -> {}), "detailsOf", "plain text");
        assertNull(plain);

        String hugeJson = "{\"x\":\"" + "a".repeat(200_005) + "\"}";
        String hugeDetails = TestReflectSupport.invoke(
                new ToolTraceCallback(mock(ToolCallback.class), "builtin", e -> {}), "detailsOf", hugeJson);
        assertNull(hugeDetails);
    }

}
