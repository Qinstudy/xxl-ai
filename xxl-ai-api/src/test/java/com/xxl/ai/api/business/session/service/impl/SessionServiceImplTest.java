package com.xxl.ai.api.business.session.service.impl;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.harness.session.SessionTool;
import com.xxl.ai.api.business.session.constant.SessionConstant;
import com.xxl.ai.api.business.session.constant.SessionEventStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.controller.SessionController;
import com.xxl.ai.api.business.session.mapper.SessionEventMapper;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.dto.SessionAttachmentDTO;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.session.model.vo.SessionContext;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.business.session.service.VisitorService;
import com.xxl.ai.api.business.space.model.SpaceContext;
import com.xxl.ai.api.business.space.service.SpaceService;
import com.xxl.ai.api.business.supplier.constant.SupplierModelConstant;
import com.xxl.ai.api.business.supplier.mapper.SupplierModelMapper;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * SessionServiceImpl 与 SessionController 单元测试（级联删除、按需加载、DEFECT-C02）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class SessionServiceImplTest {

    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SupplierModelMapper supplierModelMapper;
    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SessionEventMapper sessionEventMapper;
    @Mock
    private VisitorService visitorService;
    @Mock
    private SessionTool sessionTool;

    private SessionServiceImpl sessionService;

    @BeforeEach
    void setUp() {
        sessionService = new SessionServiceImpl();
        TestReflectSupport.setField(sessionService, "agentMapper", agentMapper);
        TestReflectSupport.setField(sessionService, "supplierModelMapper", supplierModelMapper);
        TestReflectSupport.setField(sessionService, "sessionMapper", sessionMapper);
        TestReflectSupport.setField(sessionService, "sessionMessageMapper", sessionMessageMapper);
        TestReflectSupport.setField(sessionService, "sessionEventMapper", sessionEventMapper);
        TestReflectSupport.setField(sessionService, "visitorService", visitorService);
        TestReflectSupport.setField(sessionService, "sessionTool", sessionTool);
    }

    /* create：拒绝不存在/未发布 Agent；模型缺失时 context_window 回退 1_000_000 */
    @Test
    void createValidatesAgentAndDefaultsContextWindow() {
        when(agentMapper.loadByUuid("missing")).thenReturn(null);
        assertFalse(sessionService.create("missing", "v1", null).isSuccess());

        Agent draft = agent(6L, 1L, 0);
        when(agentMapper.loadByUuid("draft")).thenReturn(draft);
        assertFalse(sessionService.create("draft", "v1", null).isSuccess());

        Agent pub = agent(6L, 1L, 1);
        pub.setModelId(99L);
        when(agentMapper.loadByUuid("pub")).thenReturn(pub);
        when(supplierModelMapper.load(99L)).thenReturn(null);

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            Response<Session> resp = sessionService.create("pub", "v1", "  ");
            assertTrue(resp.isSuccess());
            assertEquals("session_default_title", resp.getData().getTitle());
            assertEquals(SessionStatusEnum.IDLE.getCode(), resp.getData().getStatus());
            assertEquals(SupplierModelConstant.CONTEXT_WINDOW_DEFAULT,
                    SessionContext.parse(resp.getData().getContextJson()).getWindow());
            verify(visitorService).register("v1");
            verify(sessionMapper).insert(resp.getData());
        }
    }

    /* rename 校验空串 / 超 50 字符 / 不存在 */
    @Test
    void renameValidatesTitleLengthAndExistence() {
        assertFalse(sessionService.rename(1L, " ").isSuccess());
        assertFalse(sessionService.rename(1L, "a".repeat(51)).isSuccess());

        when(sessionMapper.load(1L)).thenReturn(null);
        assertFalse(sessionService.rename(1L, "valid").isSuccess());

        when(sessionMapper.load(2L)).thenReturn(session(2L, 6L, "新对话"));
        assertTrue(sessionService.rename(2L, "  新标题  ").isSuccess());
        verify(sessionMapper).updateTitle(2L, "新标题");
    }

    /* openRound 自动截断超长首条标题，仅有附件时取首附件名，并写 user+assistant 双占位 */
    @Test
    void openRoundGeneratesTitleAndInsertsUserAndAssistant() {
        Session s = session(1L, 6L, "新对话");
        when(sessionMessageMapper.countBySessionId(1L)).thenReturn(0);
        org.mockito.Mockito.doAnswer(inv -> {
            SessionMessage m = inv.getArgument(0);
            m.setId(SessionConstant.ROLE_USER.equals(m.getRole()) ? 10L : 11L);
            return 1;
        }).when(sessionMessageMapper).insert(any(SessionMessage.class));

        long assistantId = sessionService.openRound(s, "x".repeat(60), null);
        assertEquals(11L, assistantId);
        verify(sessionMapper).updateTitle(1L, "x".repeat(47) + "...");
        verify(sessionMapper).updateStatus(1L, SessionStatusEnum.RUNNING.getCode());
        verify(sessionTool).applySessionTurnCount(1L);

        SessionAttachmentDTO att = new SessionAttachmentDTO();
        att.setName("report.pdf");
        att.setPath("tmp/report.pdf");
        sessionService.openRound(s, "  ", List.of(att));
        verify(sessionMapper).updateTitle(1L, "report.pdf");
    }

    /* 管理端批量删除：拦截跨空间（listIdsBySpaceAndIds 返回空），合法时按批 事件 -> 消息 -> 会话 顺序级联删 */
    @Test
    void deleteBySpaceRejectsCrossSpaceAndCascadesInOrder() {
        assertFalse(sessionService.delete(1L, List.of()).isSuccess());

        when(sessionMapper.listIdsBySpaceAndIds(1L, List.of(2L))).thenReturn(List.of());
        assertFalse(sessionService.delete(1L, List.of(2L)).isSuccess());
        verify(sessionEventMapper, never()).deleteBySessionId(anyLong(), eq(1000));

        when(sessionMapper.listIdsBySpaceAndIds(1L, List.of(1L))).thenReturn(List.of(1L));
        assertTrue(sessionService.delete(1L, List.of(1L)).isSuccess());
        InOrder order = inOrder(sessionEventMapper, sessionMessageMapper, sessionMapper);
        order.verify(sessionEventMapper).deleteBySessionId(1L, 1000);
        order.verify(sessionMessageMapper).deleteBySessionId(1L, 1000);
        order.verify(sessionMapper).delete(1L);
    }

    /* conversation 首屏不查事件表；管理端 pageMsgList / messageEvents 校验空间与 agentId */
    @Test
    void conversationAndAdminAccessValidation() {
        when(sessionMessageMapper.listBySessionId(1L)).thenReturn(List.of());
        assertTrue(sessionService.conversation(1L).isSuccess());
        verify(sessionTool).ensureSession(1L);
        verifyNoInteractions(sessionEventMapper);

        Session s = session(1L, 6L, "t");
        when(sessionMapper.load(1L)).thenReturn(s);
        when(agentMapper.load(6L)).thenReturn(agent(6L, 2L, 1));
        assertFalse(sessionService.pageMsgList(1L, 0L, 1L, 0, 10).isSuccess());
        assertFalse(sessionService.messageEvents(1L, 0L, 1L, 10L).isSuccess());
    }

    /* deleteMsg 删除用户提问时连带删除其后的助手回复并重建指标 */
    @Test
    @SuppressWarnings("unchecked")
    void deleteMsgCascadesAssistantReplyOfUserMessage() {
        when(sessionMapper.load(1L)).thenReturn(session(1L, 6L, "t"));
        SessionMessage user = new SessionMessage();
        user.setId(10L);
        user.setRole(SessionConstant.ROLE_USER);
        user.setParentMessageId(0L);
        SessionMessage assistant = new SessionMessage();
        assistant.setId(11L);
        assistant.setRole(SessionConstant.ROLE_ASSISTANT);
        assistant.setParentMessageId(10L);
        when(sessionMessageMapper.listBySessionId(1L)).thenReturn(List.of(user, assistant));

        assertTrue(sessionService.deleteMsg(1L, List.of(10L)).isSuccess());
        ArgumentCaptor<List<Long>> idsCaptor = ArgumentCaptor.forClass(List.class);
        verify(sessionEventMapper).deleteByMessageIds(idsCaptor.capture());
        assertTrue(idsCaptor.getValue().containsAll(List.of(10L, 11L)));
        verify(sessionMessageMapper).deleteByIds(eq(1L), anyList());
        verify(sessionTool).rebuildSession(1L);
    }

    /* DEFECT-C02：deleteMsg 未过滤归属于目标 sessionId 的消息 ID，导致其他会话的事件被误删 */
    @Test
    @ExpectedDefect(value = "DEFECT-C02",
            reason = "SessionServiceImpl#deleteMsg 未校验传入 ids 是否归属于目标 sessionId，直接调用 sessionEventMapper.deleteByMessageIds(removeList) 导致跨会话事件越权误删")
    @SuppressWarnings("unchecked")
    void deleteMsgShouldNotDeleteEventsBelongingToOtherSessions() {
        when(sessionMapper.load(1L)).thenReturn(session(1L, 6L, "t"));
        SessionMessage ownMsg = new SessionMessage();
        ownMsg.setId(10L);
        ownMsg.setRole(SessionConstant.ROLE_USER);
        when(sessionMessageMapper.listBySessionId(1L)).thenReturn(List.of(ownMsg));

        // 传入不属于 sessionId=1 的消息 ID=999
        sessionService.deleteMsg(1L, List.of(999L));

        ArgumentCaptor<List<Long>> idsCaptor = ArgumentCaptor.forClass(List.class);
        verify(sessionEventMapper).deleteByMessageIds(idsCaptor.capture());
        assertFalse(idsCaptor.getValue().contains(999L), "不应删除其他会话消息 999 的事件记录");
    }

    /* fail 回填失败态；purgeByAgentIds 跳过非法 ID；SessionController 校验空间失败即拦截 */
    @Test
    void failPurgeAndControllerSpaceCheck() {
        when(sessionTool.appendErrorEvent(eq(1L), eq(2L), eq(0), anyString())).thenReturn(88L);
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            sessionService.fail(2L, 1L);
        }
        verify(sessionTool).finishEventsByMessageIds(List.of(2L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionTool).applySessionWatermark(1L, 88L);
        verify(sessionMessageMapper).updateAssistant(eq(2L), eq(""), anyString(),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any());
        verify(sessionTool).finishSession(1L, SessionStatusEnum.FAILED);

        when(sessionMapper.listIdsByAgentId(6L)).thenReturn(List.of(101L));
        sessionService.purgeByAgentIds(List.of(0L, 6L));
        InOrder purgeOrder = inOrder(sessionEventMapper, sessionMessageMapper, sessionMapper);
        purgeOrder.verify(sessionEventMapper).deleteBySessionId(101L, 1000);
        purgeOrder.verify(sessionMessageMapper).deleteBySessionId(101L, 1000);
        purgeOrder.verify(sessionMapper).delete(101L);

        // SessionController 空间校验拦截
        SessionController controller = new SessionController();
        SessionService svcMock = mock(SessionService.class);
        SpaceService spaceMock = mock(SpaceService.class);
        TestReflectSupport.setField(controller, "sessionService", svcMock);
        TestReflectSupport.setField(controller, "spaceService", spaceMock);

        when(spaceMock.checkSpace(any(), eq(1))).thenReturn(Response.ofFail("no space"));
        assertFalse(controller.pageList(null, 1, 0, 0, 10, null, null).isSuccess());
        assertFalse(controller.msgList(null, 1, 0, 1, 0, 10).isSuccess());
        assertFalse(controller.msgEvents(null, 1, 0, 1, 2).isSuccess());
        assertFalse(controller.delete(null, 1, List.of(1L)).isSuccess());
        verifyNoInteractions(svcMock);

        SpaceContext sc = new SpaceContext();
        sc.setSpaceId(1L);
        when(spaceMock.checkSpace(any(), eq(1))).thenReturn(Response.ofSuccess(sc));
        when(svcMock.delete(1L, List.of(1L))).thenReturn(Response.ofSuccess());
        assertTrue(controller.delete(null, 1, List.of(1L)).isSuccess());
    }

    private static Agent agent(long id, long spaceId, int publishStatus) {
        Agent agent = new Agent();
        agent.setId(id);
        agent.setSpaceId(spaceId);
        agent.setPublishStatus(publishStatus);
        return agent;
    }

    private static Session session(long id, long agentId, String title) {
        Session session = new Session();
        session.setId(id);
        session.setAgentId(agentId);
        session.setTitle(title);
        return session;
    }

}
