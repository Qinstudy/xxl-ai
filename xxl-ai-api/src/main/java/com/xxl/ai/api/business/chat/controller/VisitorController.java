package com.xxl.ai.api.business.chat.controller;

import com.xxl.ai.api.business.session.service.VisitorService;
import com.xxl.ai.api.framework.util.VisitorSecurityTool;
import com.xxl.sso.core.annotation.XxlSso;
import com.xxl.tool.response.Response;
import jakarta.annotation.Resource;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 访客 Controller（C端公开）：服务端签发访客标识并同步下发 HMAC 防篡改签名令牌，前端获取后持久化并随请求携带
 *
 * @author xxl-ai 2026-11-29
 */
@RestController
@RequestMapping("/chat/visitor")
public class VisitorController {

    @Resource
    private VisitorService visitorService;
    @Resource
    private VisitorSecurityTool visitorSecurityTool;

    /**
     * 签发访客标识（公开）：生成访客UUID登记落库，并在响应头下发 X-Visitor-Id / X-Visitor-Token
     */
    @RequestMapping("/create")
    @XxlSso(login = false)
    public Response<String> create(HttpServletResponse response) {
        String visitorId = visitorService.create();
        visitorSecurityTool.issueIdentity(response, visitorId);
        return Response.ofSuccess(visitorId);
    }

}
