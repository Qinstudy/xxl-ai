package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.business.harness.session.SessionEventTool;
import com.xxl.ai.api.business.harness.session.SessionResultTool;
import com.xxl.ai.api.business.harness.session.SessionStateTool;
import com.xxl.ai.api.business.session.constant.SessionEventStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * ChatStreamTool 生成超时判定（应用层 startedAt 优先，避免 DB 时区错位）单元测试
 *
 * @author xxl-ai 2026-12-07
 */
@ExtendWith(MockitoExtension.class)
public class ChatStreamToolStaleTest {

    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SessionResultTool sessionResultTool;
    @Mock
    private SessionEventTool sessionEventTool;
    @Mock
    private SessionStateTool sessionStateTool;

    @InjectMocks
    private ChatStreamTool chatStreamTool;

    @Test
    void testSettleStalePrefersStartedAtOverUtcAddTime() {
        long now = System.currentTimeMillis();
        SessionMessage msg = new SessionMessage();
        msg.setId(101L);
        msg.setSessionId(49L);
        msg.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        msg.setContent("");
        msg.setStartedAt(new Date(now));
        msg.setAddTime(new Date(now - 8L * 3600 * 1000));
        when(sessionMessageMapper.load(101L)).thenReturn(msg);

        Boolean settled = ReflectionTestUtils.invokeMethod(chatStreamTool, "settleStale", 101L);
        assertEquals(Boolean.FALSE, settled);
        verifyNoInteractions(sessionResultTool, sessionEventTool, sessionStateTool);
    }

    @Test
    void testSettleStaleSettlesWhenStartedAtExceedsThreshold() {
        long now = System.currentTimeMillis();
        SessionMessage msg = new SessionMessage();
        msg.setId(102L);
        msg.setSessionId(50L);
        msg.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        msg.setContent("partial");
        msg.setStartedAt(new Date(now - 35L * 60 * 1000));
        msg.setAddTime(new Date(now));
        when(sessionMessageMapper.load(102L)).thenReturn(msg);
        when(sessionResultTool.failedNotice("生成超时")).thenReturn("本条回复生成失败：生成超时");
        when(sessionEventTool.appendError(50L, 102L, 0, "本条回复生成失败：生成超时")).thenReturn(9001L);

        Boolean settled = ReflectionTestUtils.invokeMethod(chatStreamTool, "settleStale", 102L);
        assertEquals(Boolean.TRUE, settled);
        verify(sessionEventTool).finishByMessageIds(List.of(102L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionEventTool).appendError(50L, 102L, 0, "本条回复生成失败：生成超时");
        verify(sessionStateTool).applyWatermark(50L, 9001L);
        verify(sessionResultTool).save(eq(102L), eq("partial"), eq("本条回复生成失败：生成超时"),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionStateTool).settle(50L, SessionStatusEnum.FAILED);
    }

    @Test
    void testSettleStaleFallsBackToAddTimeWhenStartedAtNull() {
        long now = System.currentTimeMillis();
        SessionMessage msg = new SessionMessage();
        msg.setId(103L);
        msg.setSessionId(51L);
        msg.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        msg.setContent("");
        msg.setStartedAt(null);
        msg.setAddTime(new Date(now - 35L * 60 * 1000));
        when(sessionMessageMapper.load(103L)).thenReturn(msg);
        when(sessionResultTool.failedNotice("生成超时")).thenReturn("本条回复生成失败：生成超时");
        when(sessionEventTool.appendError(51L, 103L, 0, "本条回复生成失败：生成超时")).thenReturn(9002L);

        Boolean settled = ReflectionTestUtils.invokeMethod(chatStreamTool, "settleStale", 103L);
        assertEquals(Boolean.TRUE, settled);
        verify(sessionEventTool).finishByMessageIds(List.of(103L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionResultTool).save(eq(103L), eq(""), eq("本条回复生成失败：生成超时"),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionStateTool).settle(51L, SessionStatusEnum.FAILED);
    }

    @Test
    void testSettleStaleIgnoresNonRunningMessage() {
        long now = System.currentTimeMillis();
        SessionMessage msg = new SessionMessage();
        msg.setId(104L);
        msg.setSessionId(52L);
        msg.setStatus(SessionMessageStatusEnum.COMPLETED.getCode());
        msg.setStartedAt(new Date(now - 2L * 3600 * 1000));
        msg.setAddTime(new Date(now - 2L * 3600 * 1000));
        when(sessionMessageMapper.load(104L)).thenReturn(msg);

        Boolean settled = ReflectionTestUtils.invokeMethod(chatStreamTool, "settleStale", 104L);
        assertEquals(Boolean.FALSE, settled);
        verifyNoInteractions(sessionResultTool, sessionEventTool, sessionStateTool);
    }

}
