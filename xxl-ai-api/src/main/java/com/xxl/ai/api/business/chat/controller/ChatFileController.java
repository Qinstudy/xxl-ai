package com.xxl.ai.api.business.chat.controller;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.model.dto.ChatFileEntryDTO;
import com.xxl.ai.api.business.chat.service.ChatFileService;
import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.session.model.dto.SessionAttachmentDTO;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.framework.util.VisitorSecurityTool;
import com.xxl.sso.core.annotation.XxlSso;
import com.xxl.tool.core.StringTool;
import com.xxl.tool.response.Response;
import jakarta.annotation.Resource;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/**
 * 公开会话文件 Controller（C端）：上传 / 文件树 / 删除
 *
 * 与公开对话一致，按 Agent 访问 UUID + 访客标识隔离；所有文件操作限定在 Agent×访客工作区。
 * 文件内容查看由 WorkspaceFileResourceConfig 挂载 /chat/file/{uuid}/{visitorId}/{path} 输出。
 *
 * @author xxl-ai 2026-12-06
 */
@RestController
@RequestMapping("/chat/file")
public class ChatFileController {

    @Resource
    private ChatService chatService;
    @Resource
    private ChatFileService chatFileService;
    @Resource
    private VisitorSecurityTool visitorSecurityTool;

    /**
     * 上传文件到工作区 tmp 目录（[SEC-001] 强校验访客令牌）
     */
    @RequestMapping("/upload")
    @XxlSso(login = false)
    public Response<SessionAttachmentDTO> upload(HttpServletRequest request,
                                                 @RequestParam("uuid") String uuid,
                                                 @RequestParam("visitorId") String visitorId,
                                                 @RequestParam("file") MultipartFile file) {
        Response<String> check = visitorSecurityTool.validateVisitor(request, visitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        try {
            return Response.ofSuccess(chatFileService.upload(requireAgent(uuid, visitorId), visitorId, file));
        } catch (Exception e) {
            return Response.ofFail(e.getMessage());
        }
    }

    /**
     * 文件树：列出目录直接子项（[SEC-001] 强校验访客令牌）
     */
    @RequestMapping("/list")
    @XxlSso(login = false)
    public Response<List<ChatFileEntryDTO>> list(HttpServletRequest request,
                                                 @RequestParam("uuid") String uuid,
                                                 @RequestParam("visitorId") String visitorId,
                                                 @RequestParam(value = "path", required = false, defaultValue = "") String path) {
        Response<String> check = visitorSecurityTool.validateVisitor(request, visitorId);
        if (!check.isSuccess()) {
            return Response.ofFail(check.getMsg());
        }
        try {
            return Response.ofSuccess(chatFileService.list(requireAgent(uuid, visitorId), visitorId, path));
        } catch (Exception e) {
            return Response.ofFail(e.getMessage());
        }
    }

    /**
     * 删除待发送附件：仅允许 tmp 目录（[SEC-001] 强校验访客令牌）
     */
    @RequestMapping("/delete")
    @XxlSso(login = false)
    public Response<String> delete(HttpServletRequest request,
                                   @RequestParam("uuid") String uuid,
                                   @RequestParam("visitorId") String visitorId,
                                   @RequestParam("path") String path) {
        Response<String> check = visitorSecurityTool.validateVisitor(request, visitorId);
        if (!check.isSuccess()) {
            return check;
        }
        try {
            chatFileService.delete(requireAgent(uuid, visitorId), visitorId, path);
            return Response.ofSuccess();
        } catch (Exception e) {
            return Response.ofFail(e.getMessage());
        }
    }

    /**
     * 解析可用 Agent：非空访客标识 + 已发布 Agent
     */
    private Agent requireAgent(String uuid, String visitorId) {
        if (StringTool.isBlank(uuid)) {
            throw new IllegalArgumentException(I18nUtil.getString("chat_error_agent_invalid_addr"));
        }
        if (StringTool.isBlank(visitorId)) {
            throw new IllegalArgumentException(I18nUtil.getString("chat_file_error_visitor_invalid"));
        }
        return chatService.requireReadyAgent(uuid);
    }

}
