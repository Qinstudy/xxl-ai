package com.xxl.ai.api.sample.legacy;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * MCP 入口两段鉴权与员工个人凭证透传过滤器（仅拦截 /sample/mcp 端点）
 *
 * @author xxl-ai 2026-11-29
 */
@Component
public class McpAuthHeaderFilter extends OncePerRequestFilter {

    /** 平台调用适配层时的固定服务密钥请求头 */
    public static final String HEADER_MCP_API_KEY = "X-Mcp-Api-Key";
    /** 模式 B 透传的员工个人老系统 24 小时凭证请求头 */
    public static final String HEADER_USER_LEGACY_TOKEN = "X-User-Legacy-Token";

    private final String expectedMcpKey;                  /* 适配层服务密钥（留空表示本地免密联调） */

    public McpAuthHeaderFilter(@Value("${xxl-ai.legacy-erp.mcp-api-key:}") String expectedMcpKey) {
        this.expectedMcpKey = expectedMcpKey;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return uri == null || (!"/sample/mcp".equals(uri) && !uri.startsWith("/sample/mcp/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        // 第一段：若已配置 MCP 密钥，拦截未授权外部直连
        if (StringUtils.hasText(expectedMcpKey)
                && !expectedMcpKey.equals(request.getHeader(HEADER_MCP_API_KEY))) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"Illegal MCP Caller\"}");
            return;
        }
        // 第二段：提取员工个人 24h 凭证写入线程上下文，finally 强制清理防线程池复用串号
        try {
            UserTokenContext.set(request.getHeader(HEADER_USER_LEGACY_TOKEN));
            chain.doFilter(request, response);
        } finally {
            UserTokenContext.clear();
        }
    }

}
