package com.xxl.ai.api.business.chat.controller;

import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.session.mapper.VisitorMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionEvent;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.session.model.vo.SessionConversation;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.business.session.service.impl.VisitorServiceImpl;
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
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ChatSessionController / ChatController / VisitorController 公开端契约与 ARCH-C05 单元测试
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatSessionControllerTest {

    @Mock
    private SessionService sessionService;
    @Mock
    private ChatService chatService;
    @Mock
    private VisitorMapper visitorMapper;

    private ChatSessionController chatSessionController;
    private ChatController chatController;
    private VisitorController visitorController;
    private VisitorServiceImpl visitorService;
    private MockMvc sessionMockMvc;
    private MockMvc chatMockMvc;

    @BeforeEach
    void setUp() {
        chatSessionController = new ChatSessionController();
        TestReflectSupport.setField(chatSessionController, "sessionService", sessionService);
        sessionMockMvc = MockMvcBuilders.standaloneSetup(chatSessionController).build();

        chatController = new ChatController();
        TestReflectSupport.setField(chatController, "chatService", chatService);
        chatMockMvc = MockMvcBuilders.standaloneSetup(chatController).build();

        visitorService = new VisitorServiceImpl();
        TestReflectSupport.setField(visitorService, "visitorMapper", visitorMapper);
        visitorController = new VisitorController();
        TestReflectSupport.setField(visitorController, "visitorService", visitorService);
    }

    /* detail 设置防缓存响应头并先调 ensureMetrics；缺失会话返回 fail */
    @Test
    void detailSetsNoCacheHeadersAndEnsuresMetrics() throws Exception {
        Session session = new Session();
        session.setId(1L);
        session.setTitle("测试会话");
        when(sessionService.load(1L)).thenReturn(session);

        sessionMockMvc.perform(get("/chat/session/detail").param("sessionId", "1"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store, no-cache, must-revalidate"))
                .andExpect(header().string("Pragma", "no-cache"))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.title").value("测试会话"));
        verify(sessionService).ensureMetrics(1L);

        when(sessionService.load(2L)).thenReturn(null);
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            sessionMockMvc.perform(get("/chat/session/detail").param("sessionId", "2"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(500));
        }
    }

    /* U1-W01：首屏 msgList 仅返回消息正文，事件展开时才调 msgEvents */
    @Test
    void msgListAndMsgEventsSupportLazyLoading() throws Exception {
        SessionMessage m1 = new SessionMessage();
        m1.setId(1L);
        m1.setContent("hi");
        when(sessionService.conversation(1L)).thenReturn(Response.ofSuccess(new SessionConversation(List.of(m1))));
        SessionEvent ev = new SessionEvent();
        ev.setId(10L);
        ev.setEventType("model");
        when(sessionService.messageEvents(1L, 2L)).thenReturn(Response.ofSuccess(List.of(ev)));

        sessionMockMvc.perform(get("/chat/session/msgList").param("sessionId", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data[0].content").value("hi"));
        verify(sessionService, never()).messageEvents(anyLong(), anyLong());

        sessionMockMvc.perform(get("/chat/session/msgEvents").param("sessionId", "1").param("messageId", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data[0].eventType").value("model"));
    }

    /* ChatSessionController create / list / rename / delete / msgDelete 透传 */
    @Test
    void publicSessionCrudDelegatesToSessionService() throws Exception {
        Session s = new Session();
        s.setId(5L);
        when(sessionService.create("u1", "v1", "t")).thenReturn(Response.ofSuccess(s));
        when(sessionService.list("u1", "v1")).thenReturn(Response.ofSuccess(List.of(s)));
        when(sessionService.rename(5L, "nt")).thenReturn(Response.ofSuccess());
        when(sessionService.delete(5L)).thenReturn(Response.ofSuccess());
        when(sessionService.deleteMsg(5L, List.of(1L))).thenReturn(Response.ofSuccess());

        sessionMockMvc.perform(post("/chat/session/create").param("uuid", "u1").param("visitorId", "v1").param("title", "t"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.id").value(5));
        sessionMockMvc.perform(get("/chat/session/list").param("uuid", "u1").param("visitorId", "v1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data[0].id").value(5));
        sessionMockMvc.perform(post("/chat/session/rename").param("sessionId", "5").param("title", "nt"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
        sessionMockMvc.perform(post("/chat/session/delete").param("sessionId", "5"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
        sessionMockMvc.perform(post("/chat/session/msgDelete").param("sessionId", "5")
                        .contentType(MediaType.APPLICATION_JSON).content("[1]"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
    }

    /* ChatController send / resume 必须设置 SSE 禁用代理缓冲头 */
    @Test
    void chatControllerSetsSseNoBufferingHeaders() throws Exception {
        when(chatService.send(anyString(), anyString(), anyLong(), anyString(), any()))
                .thenReturn(new SseEmitter(1000L));
        when(chatService.resume(anyLong(), any())).thenReturn(new SseEmitter(1000L));

        chatMockMvc.perform(post("/chat/send")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"uuid\":\"u1\",\"visitorId\":\"v1\",\"sessionId\":1,\"content\":\"hi\"}"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-cache"))
                .andExpect(header().string("X-Accel-Buffering", "no"));

        chatMockMvc.perform(get("/chat/resume").param("msgId", "2").param("lastEventId", "1-0"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-cache"))
                .andExpect(header().string("X-Accel-Buffering", "no"));
    }

    /* VisitorController / VisitorServiceImpl：签发 32 位 UUID 并忽略空白 register */
    @Test
    void visitorCreateAndRegister() {
        Response<String> resp = visitorController.create();
        assertTrue(resp.isSuccess());
        assertNotNull(resp.getData());
        assertEquals(32, resp.getData().length());
        verify(visitorMapper).insertIgnore(resp.getData());

        visitorService.register("  ");
        verify(visitorMapper, never()).insertIgnore("  ");
        visitorService.register("existing-v");
        verify(visitorMapper).insertIgnore("existing-v");
    }

    /* ARCH-C05：公开端 6 个会话读写接口必须强制声明并校验 visitorId 归属 */
    @Test
    @ExpectedDefect(value = "ARCH-C05",
            reason = "ChatSessionController 公开端 detail/msgList/msgEvents/rename/delete/msgDelete 缺少 uuid + visitorId 归属参数与校验")
    void publicSessionEndpointsShouldRequireVisitorIdParameter() {
        List<String> targetMethods = List.of("detail", "msgList", "msgEvents", "rename", "delete", "msgDelete");
        List<String> missingVisitorId = Arrays.stream(ChatSessionController.class.getDeclaredMethods())
                .filter(m -> targetMethods.contains(m.getName()))
                .filter(this::lacksVisitorIdParam)
                .map(Method::getName)
                .toList();

        assertTrue(missingVisitorId.isEmpty(), "以下公开端接口缺少 visitorId 归属校验参数: " + missingVisitorId);
    }

    private boolean lacksVisitorIdParam(Method method) {
        for (Parameter param : method.getParameters()) {
            RequestParam rp = param.getAnnotation(RequestParam.class);
            if ("visitorId".equals(param.getName()) || (rp != null && "visitorId".equals(rp.value()))) {
                return false;
            }
        }
        return true;
    }

}
