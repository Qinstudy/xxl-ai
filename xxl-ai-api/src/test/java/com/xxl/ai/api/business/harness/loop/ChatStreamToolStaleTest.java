package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.business.harness.session.SessionTool;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.business.session.constant.SessionEventStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * ChatTool 生成超时判定（应用层 startedAt 优先，避免 DB 时区错位）单元测试
 *
 * @author xxl-ai 2026-12-07
 */
@ExtendWith(MockitoExtension.class)
public class ChatStreamToolStaleTest {

    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SessionTool sessionTool;

    @InjectMocks
    private ChatTool chatTool;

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

        Boolean settled = ReflectionTestUtils.invokeMethod(chatTool, "timeoutProcess", 101L);
        assertEquals(Boolean.FALSE, settled);
        verifyNoInteractions(sessionTool);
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
        when(sessionTool.appendErrorEvent(eq(50L), eq(102L), eq(0), any(String.class))).thenReturn(9001L);

        Boolean settled;
        try (MockedStatic<I18nUtil> i18n = mockStatic(I18nUtil.class)) {
            i18n.when(() -> I18nUtil.getString(any())).thenReturn("生成超时");
            settled = ReflectionTestUtils.invokeMethod(chatTool, "timeoutProcess", 102L);
        }
        assertEquals(Boolean.TRUE, settled);
        verify(sessionTool).finishEventsByMessageIds(List.of(102L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionTool).appendErrorEvent(eq(50L), eq(102L), eq(0), any(String.class));
        verify(sessionTool).applySessionWatermark(50L, 9001L);
        verify(sessionTool).saveMessage(eq(102L), eq("partial"), any(String.class),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionTool).finishSession(50L, SessionStatusEnum.FAILED);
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
        when(sessionTool.appendErrorEvent(eq(51L), eq(103L), eq(0), any(String.class))).thenReturn(9002L);

        Boolean settled;
        try (MockedStatic<I18nUtil> i18n = mockStatic(I18nUtil.class)) {
            i18n.when(() -> I18nUtil.getString(any())).thenReturn("生成超时");
            settled = ReflectionTestUtils.invokeMethod(chatTool, "timeoutProcess", 103L);
        }
        assertEquals(Boolean.TRUE, settled);
        verify(sessionTool).finishEventsByMessageIds(List.of(103L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionTool).saveMessage(eq(103L), eq(""), any(String.class),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionTool).finishSession(51L, SessionStatusEnum.FAILED);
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

        Boolean settled = ReflectionTestUtils.invokeMethod(chatTool, "timeoutProcess", 104L);
        assertEquals(Boolean.FALSE, settled);
        verifyNoInteractions(sessionTool);
    }

}
