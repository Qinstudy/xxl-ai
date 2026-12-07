package com.xxl.ai.api.business.chat;

import com.xxl.ai.api.business.agent.mapper.AgentMapper;
import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.controller.ChatFileController;
import com.xxl.ai.api.business.chat.service.ChatFileService;
import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.chat.service.impl.ChatServiceImpl;
import com.xxl.ai.api.business.harness.loop.ChatStreamTool;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.framework.util.VisitorSecurityTool;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/**
 * ChatService 公开端防越权（resume/stop 强制非空 visitorId 与归属校验）单元测试（[SEC-001]）
 *
 * @author xxl-ai 2026-11-12
 */
@ExtendWith(MockitoExtension.class)
public class ChatServiceSecurityTest {

    @Mock
    private AgentMapper agentMapper;
    @Mock
    private SessionService sessionService;
    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private ChatStreamTool chatStreamTool;
    @Mock
    private ChatService chatServiceMock;
    @Mock
    private ChatFileService chatFileService;

    @InjectMocks
    private ChatServiceImpl chatService;

    private Session ownedSession;
    private SessionMessage ownedMsg;

    @BeforeEach
    void setUp() {
        ownedSession = new Session();
        ownedSession.setId(55L);
        ownedSession.setVisitorId("owner-visitor");

        ownedMsg = new SessionMessage();
        ownedMsg.setId(88L);
        ownedMsg.setSessionId(55L);
    }

    @Test
    void testStopRejectsBlankOrMismatchedVisitorId() {
        Response<String> blankResp = chatService.stop(55L, "");
        assertFalse(blankResp.isSuccess());
        assertEquals("访客标识不能为空", blankResp.getMsg());
        verify(chatStreamTool, never()).cancel(anyLong());

        when(sessionMapper.load(55L)).thenReturn(ownedSession);
        Response<String> hijackResp = chatService.stop(55L, "attacker-visitor");
        assertFalse(hijackResp.isSuccess());
        assertEquals("无权操作该会话", hijackResp.getMsg());
        verify(chatStreamTool, never()).cancel(anyLong());

        Response<String> okResp = chatService.stop(55L, "owner-visitor");
        assertTrue(okResp.isSuccess());
        verify(chatStreamTool, times(1)).cancel(55L);
    }

    @Test
    void testResumeRejectsBlankOrMismatchedVisitorId() {
        SseEmitter errorEmitter = new SseEmitter();
        when(chatStreamTool.error(anyString())).thenReturn(errorEmitter);

        SseEmitter blankEmitter = chatService.resume(88L, "  ", null);
        assertSame(errorEmitter, blankEmitter);
        verify(chatStreamTool, never()).open(anyLong(), any());

        when(sessionMessageMapper.load(88L)).thenReturn(ownedMsg);
        when(sessionMapper.load(55L)).thenReturn(ownedSession);
        SseEmitter hijackEmitter = chatService.resume(88L, "attacker-visitor", null);
        assertSame(errorEmitter, hijackEmitter);
        verify(chatStreamTool, never()).open(anyLong(), any());

        SseEmitter okEmitter = new SseEmitter();
        when(chatStreamTool.open(88L, "1-0")).thenReturn(okEmitter);
        assertSame(okEmitter, chatService.resume(88L, "owner-visitor", "1-0"));
    }

    @Test
    void testChatFileControllerRejectsMissingOrForgedVisitorToken() {
        VisitorSecurityTool securityTool = new VisitorSecurityTool();
        ReflectionTestUtils.setField(securityTool, "configuredSecret", "unit-test-visitor-secret");
        securityTool.init();

        ChatFileController controller = new ChatFileController();
        ReflectionTestUtils.setField(controller, "chatService", chatServiceMock);
        ReflectionTestUtils.setField(controller, "chatFileService", chatFileService);
        ReflectionTestUtils.setField(controller, "visitorSecurityTool", securityTool);

        MockMultipartFile file = new MockMultipartFile("file", "note.txt", "text/plain", "hello".getBytes());

        // 1. 缺失令牌拒绝
        MockHttpServletRequest noTokenReq = new MockHttpServletRequest();
        assertFalse(controller.upload(noTokenReq, "agent-uuid", "owner-visitor", file).isSuccess());
        assertFalse(controller.list(noTokenReq, "agent-uuid", "owner-visitor", "").isSuccess());
        assertFalse(controller.delete(noTokenReq, "agent-uuid", "owner-visitor", "tmp/note.txt").isSuccess());
        verifyNoInteractions(chatFileService);

        // 2. 他人签名令牌越权访问 owner-visitor 拒绝
        MockHttpServletRequest forgedReq = new MockHttpServletRequest();
        forgedReq.addHeader(VisitorSecurityTool.HEADER_VISITOR_TOKEN, securityTool.sign("attacker-visitor"));
        assertFalse(controller.upload(forgedReq, "agent-uuid", "owner-visitor", file).isSuccess());
        assertFalse(controller.list(forgedReq, "agent-uuid", "owner-visitor", "").isSuccess());
        assertFalse(controller.delete(forgedReq, "agent-uuid", "owner-visitor", "tmp/note.txt").isSuccess());
        verifyNoInteractions(chatFileService);

        // 3. 合法访客令牌放行至 service 层
        Agent mockAgent = new Agent();
        mockAgent.setId(7L);
        when(chatServiceMock.requireReadyAgent("agent-uuid")).thenReturn(mockAgent);
        MockHttpServletRequest validReq = new MockHttpServletRequest();
        validReq.addHeader(VisitorSecurityTool.HEADER_VISITOR_TOKEN, securityTool.sign("owner-visitor"));
        assertTrue(controller.list(validReq, "agent-uuid", "owner-visitor", "").isSuccess());
        verify(chatFileService, times(1)).list(mockAgent, "owner-visitor", "");
    }
}
