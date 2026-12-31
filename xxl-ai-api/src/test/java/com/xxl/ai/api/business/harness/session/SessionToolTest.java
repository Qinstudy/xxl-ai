package com.xxl.ai.api.business.harness.session;

import com.xxl.ai.api.business.session.constant.SessionEventTypeEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionEventMapper;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionEvent;
import com.xxl.ai.api.business.session.model.vo.SessionContext;
import com.xxl.ai.api.business.session.model.vo.SessionMetrics;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * SessionTool 指标增量投影、条件终态迁移与重建单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SessionToolTest {

    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SessionEventMapper sessionEventMapper;

    private SessionTool sessionTool;

    @BeforeEach
    void setUp() {
        sessionTool = new SessionTool();
        TestReflectSupport.setField(sessionTool, "sessionMapper", sessionMapper);
        TestReflectSupport.setField(sessionTool, "sessionMessageMapper", sessionMessageMapper);
        TestReflectSupport.setField(sessionTool, "sessionEventMapper", sessionEventMapper);
    }

    /* SessionMetrics / SessionContext 解析非法 JSON 回退空值，负数归零 */
    @Test
    void metricsAndContextNormalizeNegativeAndInvalidJson() {
        SessionMetrics empty = SessionMetrics.parse("{broken");
        assertEquals(0, empty.getTurns());
        assertEquals(0, empty.getSteps());

        SessionMetrics parsed = SessionMetrics.parse(
                "{\"turns\":-1,\"steps\":2,\"modelMs\":-5,\"toolMs\":30,\"inputTokens\":-2,\"outputTokens\":10,\"totalTokens\":10,\"lastEventId\":-9}");
        assertEquals(0, parsed.getTurns());
        assertEquals(2, parsed.getSteps());
        assertEquals(0, parsed.getModelMs());
        assertEquals(30, parsed.getToolMs());
        assertEquals(0, parsed.getInputTokens());
        assertEquals(10, parsed.getOutputTokens());
        assertEquals(0, parsed.getLastEventId());

        SessionContext ctx = SessionContext.parse(
                "{\"used\":-10,\"window\":-1,\"breakdown\":{\"systemTokens\":-3,\"toolTokens\":5,\"messageTokens\":-2}}");
        assertEquals(0, ctx.getUsed());
        assertEquals(0, ctx.getWindow());
        assertEquals(0, ctx.getBreakdown().getSystemTokens());
        assertEquals(5, ctx.getBreakdown().getToolTokens());
        assertEquals(0, ctx.getBreakdown().getMessageTokens());
    }

    /* applySessionTurnCount / applySessionContextWindow / applySessionContextBreakdown */
    @Test
    void applyTurnCountWindowAndBreakdown() {
        Session session = new Session();
        session.setId(1L);
        session.setMetricsJson(SessionMetrics.empty().toJson());
        SessionContext initCtx = SessionContext.empty();
        initCtx.setWindow(128000);
        session.setContextJson(initCtx.toJson());
        when(sessionMapper.load(1L)).thenReturn(session);
        when(sessionMessageMapper.countUserBySessionId(1L)).thenReturn(3);

        sessionTool.applySessionTurnCount(1L);
        // 相同窗口值直接跳过写库
        sessionTool.applySessionContextWindow(1L, 128000);
        sessionTool.applySessionContextWindow(1L, 0);
        sessionTool.applySessionContextBreakdown(1L, 100, 300, 200);

        ArgumentCaptor<String> metricsCaptor = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> ctxCaptor = ArgumentCaptor.forClass(String.class);
        verify(sessionMapper, org.mockito.Mockito.times(2))
                .updateMetrics(eq(1L), metricsCaptor.capture(), ctxCaptor.capture());

        assertEquals(3, SessionMetrics.parse(metricsCaptor.getAllValues().get(0)).getTurns());
        SessionContext savedCtx = SessionContext.parse(ctxCaptor.getAllValues().get(1));
        assertEquals(600, savedCtx.getUsed());
        assertNotNull(savedCtx.getBreakdown());
        assertEquals(100, savedCtx.getBreakdown().getSystemTokens());
        assertEquals(300, savedCtx.getBreakdown().getToolTokens());
        assertEquals(200, savedCtx.getBreakdown().getMessageTokens());
    }

    /* 关键不变量：模型事件 ID 小于已先结束的工具事件 lastEventId 时，绝不能跳过模型统计 */
    @Test
    void applySessionModelEventNeverSkipsByLastEventId() {
        SessionMetrics init = SessionMetrics.empty();
        init.setSteps(1);
        init.setModelMs(50L);
        init.setLastEventId(20L);
        Session session = new Session();
        session.setId(1L);
        session.setMetricsJson(init.toJson());
        session.setContextJson(SessionContext.empty().toJson());
        when(sessionMapper.load(1L)).thenReturn(session);

        sessionTool.applySessionModelEvent(1L, 15L,
                "{\"input\":10,\"cacheRead\":2,\"cacheWrite\":1,\"output\":5,\"totalTokens\":18}", 120L);

        ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
        verify(sessionMapper).updateMetrics(eq(1L), captor.capture(), anyString());
        SessionMetrics updated = SessionMetrics.parse(captor.getValue());
        assertEquals(2, updated.getSteps());
        assertEquals(170L, updated.getModelMs());
        assertEquals(10L, updated.getInputTokens());
        assertEquals(2L, updated.getCacheReadTokens());
        assertEquals(1L, updated.getCacheWriteTokens());
        assertEquals(5L, updated.getOutputTokens());
        assertEquals(18L, updated.getTotalTokens());
        assertEquals(20L, updated.getLastEventId());
    }

    /* applySessionToolEvent 与 applySessionWatermark 严格按 lastEventId 幂等推进 */
    @Test
    void applyToolEventAndWatermarkRespectLastEventId() {
        SessionMetrics init = SessionMetrics.empty();
        init.setLastEventId(10L);
        Session session = new Session();
        session.setId(1L);
        session.setMetricsJson(init.toJson());
        session.setContextJson(SessionContext.empty().toJson());
        when(sessionMapper.load(1L)).thenReturn(session);

        sessionTool.applySessionToolEvent(1L, 10L, 50L);
        sessionTool.applySessionWatermark(1L, 9L);
        verify(sessionMapper, never()).updateMetrics(anyLong(), anyString(), anyString());

        sessionTool.applySessionToolEvent(1L, 12L, 80L);
        ArgumentCaptor<String> captor = ArgumentCaptor.forClass(String.class);
        verify(sessionMapper).updateMetrics(eq(1L), captor.capture(), anyString());
        SessionMetrics updated = SessionMetrics.parse(captor.getValue());
        assertEquals(80L, updated.getToolMs());
        assertEquals(12L, updated.getLastEventId());
    }

    /* finishSession 条件迁移：有 running 消息保持 running；已 aborted 时迟到 COMPLETED 不得覆盖 */
    @Test
    void finishSessionPreventsOverwritingTerminalState() {
        Session aborted = new Session();
        aborted.setId(1L);
        aborted.setStatus(SessionStatusEnum.ABORTED.getCode());
        when(sessionMapper.load(1L)).thenReturn(aborted);
        when(sessionMessageMapper.countBySessionIdAndStatus(1L, SessionMessageStatusEnum.RUNNING.getCode()))
                .thenReturn(0);

        sessionTool.finishSession(1L, SessionStatusEnum.COMPLETED);
        verify(sessionMapper, never()).updateStatus(anyLong(), anyString());

        Session running = new Session();
        running.setId(2L);
        running.setStatus(SessionStatusEnum.RUNNING.getCode());
        when(sessionMapper.load(2L)).thenReturn(running);
        when(sessionMessageMapper.countBySessionIdAndStatus(2L, SessionMessageStatusEnum.RUNNING.getCode()))
                .thenReturn(1);
        sessionTool.finishSession(2L, SessionStatusEnum.COMPLETED);
        verify(sessionMapper).updateStatus(2L, SessionStatusEnum.RUNNING.getCode());
    }

    /* ensureSession 与 rebuildSession：running 不重建；水位漂移时仅读轻量列全量重建并保留上下文窗口 */
    @Test
    void ensureSessionSkipsWhenRunningAndRebuildsOnDrift() {
        Session session = new Session();
        session.setId(1L);
        SessionMetrics stale = SessionMetrics.empty();
        stale.setLastEventId(5L);
        session.setMetricsJson(stale.toJson());
        SessionContext ctx = SessionContext.empty();
        ctx.setWindow(200000);
        ctx.setUsed(800);
        SessionContext.Breakdown bd = new SessionContext.Breakdown();
        bd.setSystemTokens(100);
        bd.setToolTokens(300);
        ctx.setBreakdown(bd);
        session.setContextJson(ctx.toJson());

        when(sessionMapper.load(1L)).thenReturn(session);
        // 有 running 消息时不重建
        when(sessionMessageMapper.countBySessionIdAndStatus(1L, SessionMessageStatusEnum.RUNNING.getCode()))
                .thenReturn(1);
        sessionTool.ensureSession(1L);
        verify(sessionEventMapper, never()).listMetricsBySessionId(anyLong());

        // 无 running 且水位不一致时触发轻量重建
        when(sessionMessageMapper.countBySessionIdAndStatus(1L, SessionMessageStatusEnum.RUNNING.getCode()))
                .thenReturn(0);
        when(sessionEventMapper.maxIdBySessionId(1L)).thenReturn(12L);
        when(sessionMessageMapper.countUserBySessionId(1L)).thenReturn(2);
        when(sessionEventMapper.countBySessionIdAndType(1L, SessionEventTypeEnum.MODEL.getCode())).thenReturn(1);

        SessionEvent modelEv = new SessionEvent();
        modelEv.setId(11L);
        modelEv.setEventType(SessionEventTypeEnum.MODEL.getCode());
        modelEv.setDurationMs(200L);
        modelEv.setTokenData("{\"input\":10,\"output\":5,\"totalTokens\":15}");
        SessionEvent toolEv = new SessionEvent();
        toolEv.setId(12L);
        toolEv.setEventType(SessionEventTypeEnum.TOOL.getCode());
        toolEv.setDurationMs(40L);
        when(sessionEventMapper.listMetricsBySessionId(1L)).thenReturn(List.of(modelEv, toolEv));

        sessionTool.ensureSession(1L);

        ArgumentCaptor<String> mCap = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> cCap = ArgumentCaptor.forClass(String.class);
        verify(sessionMapper).updateMetrics(eq(1L), mCap.capture(), cCap.capture());

        SessionMetrics rebuilt = SessionMetrics.parse(mCap.getValue());
        assertEquals(2, rebuilt.getTurns());
        assertEquals(1, rebuilt.getSteps());
        assertEquals(200L, rebuilt.getModelMs());
        assertEquals(40L, rebuilt.getToolMs());
        assertEquals(15L, rebuilt.getTotalTokens());
        assertEquals(12L, rebuilt.getLastEventId());

        SessionContext rebuiltCtx = SessionContext.parse(cCap.getValue());
        assertEquals(200000, rebuiltCtx.getWindow());
        assertEquals(800, rebuiltCtx.getUsed());
        assertEquals(400, rebuiltCtx.getBreakdown().getMessageTokens());
    }

}
