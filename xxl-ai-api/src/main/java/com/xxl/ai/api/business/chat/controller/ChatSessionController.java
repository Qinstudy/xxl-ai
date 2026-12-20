package com.xxl.ai.api.business.chat.controller;

import com.xxl.ai.api.business.chat.model.adaptor.ChatSessionAdaptor;
import com.xxl.ai.api.business.chat.model.dto.ChatSessionDTO;
import com.xxl.ai.api.business.chat.model.dto.ChatSessionEventDTO;
import com.xxl.ai.api.business.chat.model.dto.ChatSessionMessageDTO;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionEvent;
import com.xxl.ai.api.business.session.model.vo.SessionConversation;
import com.xxl.ai.api.business.session.service.SessionService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.framework.util.VisitorSecurityTool;
import com.xxl.sso.core.annotation.XxlSso;
import com.xxl.tool.core.StringTool;
import com.xxl.tool.response.Response;
import jakarta.annotation.Resource;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 对话会话公开访问 Controller（C端）：免管理端登录态，按访问 URL（UUID）直接访问
 *
 * 承载公开对话页的会话元数据操作（创建/列表/改名/删除、消息列表）；会话数据与校验经 session 模块的
 * SessionService，会话流式对话（发送/续传）由 ChatController 承载。
 * [SEC-001]：全量接口强校验访客归属与 VisitorToken 防篡改签名，杜绝 IDOR 水平越权。
 *
 * @author xxl-ai 2026-09-05
 */
@RestController
@RequestMapping("/chat/session")
public class ChatSessionController {

    @Resource
    private SessionService sessionService;
    @Resource
    private VisitorSecurityTool visitorSecurityTool;

    /**
     * 创建对话（公开，强校验 VisitorToken 并滚动刷新签名）
     */
    @RequestMapping("/create")
    @XxlSso(login = false)
    public Response<ChatSessionDTO> create(HttpServletRequest request,
                                           HttpServletResponse response,
                                           @RequestParam("uuid") String uuid,
                                           @RequestParam("visitorId") String visitorId,
                                           String title) {
        Response<String> check = visitorSecurityTool.validateAndRefreshToken(request, response, visitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        Response<Session> sessionResp = sessionService.create(uuid, visitorId, title);
        if (!sessionResp.isSuccess()) {
            return Response.ofFail(sessionResp.getMsg());
        }
        return Response.ofSuccess(ChatSessionAdaptor.adapt(sessionResp.getData()));
    }

    /**
     * 对话列表（公开，按访客隔离，强校验 VisitorToken 并滚动刷新签名）
     */
    @RequestMapping("/list")
    @XxlSso(login = false)
    public Response<List<ChatSessionDTO>> list(HttpServletRequest request,
                                               HttpServletResponse response,
                                               @RequestParam("uuid") String uuid,
                                               @RequestParam("visitorId") String visitorId) {
        Response<String> check = visitorSecurityTool.validateAndRefreshToken(request, response, visitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        Response<List<Session>> listResp = sessionService.list(uuid, visitorId);
        if (!listResp.isSuccess()) {
            return Response.ofFail(listResp.getMsg());
        }
        return Response.ofSuccess(ChatSessionAdaptor.adaptSessions(listResp.getData()));
    }

    /**
     * 修改对话标题（公开，强校验访客与会话归属）
     */
    @RequestMapping("/rename")
    @XxlSso(login = false)
    public Response<String> rename(HttpServletRequest request,
                                   @RequestParam("sessionId") long sessionId,
                                   @RequestParam(value = "visitorId", required = false) String visitorId,
                                   @RequestParam("title") String title) {
        Response<String> check = visitorSecurityTool.validateVisitor(request, visitorId);
        if (!check.isSuccess()) {
            return check;
        }
        return sessionService.rename(sessionId, visitorId, title);
    }

    /**
     * 删除对话（公开，强校验访客与会话归属）
     */
    @RequestMapping("/delete")
    @XxlSso(login = false)
    public Response<String> delete(HttpServletRequest request,
                                   @RequestParam("sessionId") long sessionId,
                                   @RequestParam(value = "visitorId", required = false) String visitorId) {
        Response<String> check = visitorSecurityTool.validateVisitor(request, visitorId);
        if (!check.isSuccess()) {
            return check;
        }
        return sessionService.delete(sessionId, visitorId);
    }

    /**
     * 会话详情（公开观测，强校验访客令牌与归属）：返回指标与上下文快照
     */
    @RequestMapping("/detail")
    @XxlSso(login = false)
    public Response<ChatSessionDTO> detail(HttpServletRequest request,
                                           HttpServletResponse response,
                                           @RequestParam("sessionId") long sessionId,
                                           @RequestParam(value = "visitorId", required = false) String visitorId) {
        String effectiveVisitorId = resolveVisitorId(request, visitorId);
        Response<String> check = visitorSecurityTool.validateVisitor(request, effectiveVisitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        // 会话观测按 3s 轮询：禁用浏览器 / 代理缓存，保证每次读取最新快照
        response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        response.setHeader("Pragma", "no-cache");
        try {
            sessionService.requireVisitorSession(sessionId, effectiveVisitorId);
        } catch (IllegalArgumentException e) {
            return Response.ofFail(e.getMessage());
        }
        sessionService.ensureMetrics(sessionId);
        Session session = sessionService.load(sessionId);
        if (session == null) {
            return Response.ofFail(I18nUtil.getString("chat_error_session_missing"));
        }
        return Response.ofSuccess(ChatSessionAdaptor.adapt(session));
    }

    /**
     * 消息列表（公开，强校验访客与会话归属）
     */
    @RequestMapping("/msgList")
    @XxlSso(login = false)
    public Response<List<ChatSessionMessageDTO>> msgList(HttpServletRequest request,
                                                         @RequestParam("sessionId") long sessionId,
                                                         @RequestParam(value = "visitorId", required = false) String visitorId) {
        String effectiveVisitorId = resolveVisitorId(request, visitorId);
        Response<String> check = visitorSecurityTool.validateVisitor(request, effectiveVisitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        try {
            sessionService.requireVisitorSession(sessionId, effectiveVisitorId);
        } catch (IllegalArgumentException e) {
            return Response.ofFail(e.getMessage());
        }
        Response<SessionConversation> resp = sessionService.conversation(sessionId);
        if (!resp.isSuccess()) {
            return Response.ofFail(resp.getMsg());
        }
        return Response.ofSuccess(ChatSessionAdaptor.adaptConversation(resp.getData()));
    }

    /**
     * 解析访客标识（优先请求参数，缺失时回退 X-Visitor-Id 请求头）
     */
    private String resolveVisitorId(HttpServletRequest request, String visitorId) {
        return StringTool.isNotBlank(visitorId) ? visitorId.trim() : request.getHeader(VisitorSecurityTool.HEADER_VISITOR_ID);
    }

    /**
     * 单条消息的执行事件（公开，展开会话过程时按需加载，强校验访客与会话归属）
     */
    @RequestMapping("/msgEvents")
    @XxlSso(login = false)
    public Response<List<ChatSessionEventDTO>> msgEvents(HttpServletRequest request,
                                                         @RequestParam("sessionId") long sessionId,
                                                         @RequestParam("messageId") long messageId,
                                                         @RequestParam(value = "visitorId", required = false) String visitorId) {
        String effectiveVisitorId = resolveVisitorId(request, visitorId);
        Response<String> check = visitorSecurityTool.validateVisitor(request, effectiveVisitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        try {
            sessionService.requireVisitorSession(sessionId, effectiveVisitorId);
        } catch (IllegalArgumentException e) {
            return Response.ofFail(e.getMessage());
        }
        Response<List<SessionEvent>> response = sessionService.messageEvents(sessionId, messageId);
        if (!response.isSuccess()) {
            return Response.ofFail(response.getMsg());
        }
        return Response.ofSuccess(ChatSessionAdaptor.adaptEvents(response.getData()));
    }

    /**
     * 删除消息（公开，强校验访客与会话归属）：删除用户提问时附带删除其后的助手回复
     */
    @RequestMapping("/msgDelete")
    @XxlSso(login = false)
    public Response<String> msgDelete(HttpServletRequest request,
                                      @RequestParam("sessionId") long sessionId,
                                      @RequestParam(value = "visitorId", required = false) String visitorId,
                                      @RequestBody List<Long> ids) {
        String effectiveVisitorId = (visitorId != null && !visitorId.isBlank())
                ? visitorId
                : request.getHeader(VisitorSecurityTool.HEADER_VISITOR_ID);
        Response<String> check = visitorSecurityTool.validateVisitor(request, effectiveVisitorId);
        if (!check.isSuccess()) {
            return check;
        }
        return sessionService.deleteMsg(sessionId, effectiveVisitorId, ids);
    }

}
