package com.xxl.ai.api.business.chat.service.impl;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.service.ChatFileService;
import com.xxl.ai.api.business.harness.loop.ChatTool;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatServiceImpl 单元测试（INV-02 解耦、提交失败兜底、ARCH-C05）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatServiceImplTest {

    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SessionService sessionService;
    @Mock
    private ChatTool chatTool;
    @Mock
    private ChatFileService chatFileService;

    private ChatServiceImpl chatService;

    @BeforeEach
    void setUp() {
        chatService = new ChatServiceImpl();
        TestReflectSupport.setField(chatService, "agentMapper", agentMapper);
        TestReflectSupport.setField(chatService, "sessionService", sessionService);
        TestReflectSupport.setField(chatService, "chatTool", chatTool);
        TestReflectSupport.setField(chatService, "chatFileService", chatFileService);
    }

    /* load 覆盖空白 uuid / 不存在 / 未发布 / 已发布四分支 */
    @Test
    void loadValidatesUuidExistenceAndPublishStatus() {
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            assertFalse(chatService.load("  ").isSuccess());

            when(agentMapper.loadByUuid("missing")).thenReturn(null);
            assertFalse(chatService.load("missing").isSuccess());

            Agent draft = agent(6L, 0);
            when(agentMapper.loadByUuid("draft")).thenReturn(draft);
            assertFalse(chatService.load("draft").isSuccess());

            Agent published = agent(7L, 1);
            when(agentMapper.loadByUuid("pub")).thenReturn(published);
            Response<Agent> resp = chatService.load("pub");
            assertTrue(resp.isSuccess());
            assertEquals(7L, resp.getData().getId());
        }
    }

    /* INV-02：send 只校验落库并调 chatTool.submit 投递任务，立即返回 monitor SseEmitter */
    @Test
    void inv02_sendEnqueuesAndReturnsMonitorEmitter() {
        Agent published = agent(6L, 1);
        Session session = session(1L, 6L, "visitor-A");
        SseEmitter expected = mock(SseEmitter.class);

        when(agentMapper.loadByUuid("uuid-1")).thenReturn(published);
        when(sessionService.require(6L, 1L)).thenReturn(session);
        when(chatFileService.normalize(published, "visitor-A", null)).thenReturn(List.of());
        when(sessionService.openRound(session, "hello", List.of())).thenReturn(22L);
        when(chatTool.monitor(22L, null)).thenReturn(expected);

        SseEmitter actual = chatService.send("uuid-1", "visitor-A", 1L, "hello", null);

        assertSame(expected, actual);
        verify(chatTool).submit(22L, 6L, 1L, "hello");
    }

    /* send 空输入直接返回 submitError；submit 异常回填 sessionService.fail */
    @Test
    void sendHandlesEmptyInputAndSubmitFailure() {
        SseEmitter errEmitter = mock(SseEmitter.class);
        when(chatTool.submitError(anyString())).thenReturn(errEmitter);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            assertSame(errEmitter, chatService.send("uuid-1", "v1", 1L, "  ", List.of()));
            verify(sessionService, never()).openRound(any(), any(), any());

            Agent published = agent(6L, 1);
            Session session = session(1L, 6L, "v1");
            when(agentMapper.loadByUuid("uuid-1")).thenReturn(published);
            when(sessionService.require(6L, 1L)).thenReturn(session);
            when(chatFileService.normalize(published, "v1", null)).thenReturn(List.of());
            when(sessionService.openRound(session, "boom", List.of())).thenReturn(33L);
            org.mockito.Mockito.doThrow(new RuntimeException("redis down"))
                    .when(chatTool).submit(33L, 6L, 1L, "boom");

            assertSame(errEmitter, chatService.send("uuid-1", "v1", 1L, "boom", null));
            verify(sessionService).fail(33L, 1L);
        }
    }

    /* ARCH-C05：ChatServiceImpl#send 未校验请求传入 visitorId 与目标会话 visitorId 归属一致 */
    @Test
    @ExpectedDefect(value = "ARCH-C05",
            reason = "ChatServiceImpl#send 未校验请求 visitorId 与 session.visitorId 归属一致，跨访客可向他人会话投递消息")
    void sendShouldRejectMismatchedVisitorId() {
        Agent published = agent(6L, 1);
        Session session = session(1L, 6L, "visitor-A");
        when(agentMapper.loadByUuid("uuid-1")).thenReturn(published);
        when(sessionService.require(6L, 1L)).thenReturn(session);
        lenient().when(chatFileService.normalize(any(), anyString(), any())).thenReturn(List.of());
        lenient().when(sessionService.openRound(any(), anyString(), any())).thenReturn(44L);
        lenient().when(chatTool.monitor(anyLong(), any())).thenReturn(mock(SseEmitter.class));
        lenient().when(chatTool.submitError(anyString())).thenReturn(mock(SseEmitter.class));

        chatService.send("uuid-1", "visitor-B", 1L, "intrude", null);

        verify(sessionService, never()).openRound(any(), eq("intrude"), any());
        verify(chatTool, never()).submit(anyLong(), anyLong(), anyLong(), eq("intrude"));
    }

    /* resume 与 stop 参数校验与透传 */
    @Test
    void resumeAndStopValidateIdsAndDelegate() {
        SseEmitter errEmitter = mock(SseEmitter.class);
        SseEmitter okEmitter = mock(SseEmitter.class);
        when(chatTool.submitError(anyString())).thenReturn(errEmitter);
        when(chatTool.monitor(10L, "1-0")).thenReturn(okEmitter);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            assertSame(errEmitter, chatService.resume(0L, "1-0"));
            assertSame(okEmitter, chatService.resume(10L, "1-0"));
            assertFalse(chatService.stop(0L).isSuccess());
            assertTrue(chatService.stop(5L).isSuccess());
            verify(chatTool).cancelTask(5L);
        }
    }

    private static Agent agent(long id, int publishStatus) {
        Agent agent = new Agent();
        agent.setId(id);
        agent.setPublishStatus(publishStatus);
        return agent;
    }

    private static Session session(long id, long agentId, String visitorId) {
        Session session = new Session();
        session.setId(id);
        session.setAgentId(agentId);
        session.setVisitorId(visitorId);
        return session;
    }

}
