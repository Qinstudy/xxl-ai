package com.xxl.ai.api.business.chat.config;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.service.ChatFileService;
import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.Ordered;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.handler.SimpleUrlHandlerMapping;
import org.springframework.web.servlet.resource.ResourceHttpRequestHandler;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * WorkspaceFileResourceConfig 静态托管安全响应头、MIME 降级与路径穿越拦截单元测试（U2-W04 / INV-09）
 *
 * @author xxl-ai 2026-12-25
 */
class WorkspaceFileResourceConfigTest {

    @TempDir
    Path tempDir;

    private ChatService chatService;
    private ChatFileService chatFileService;
    private WorkspaceFileResourceConfig config;

    @BeforeEach
    void setUp() {
        RuntimePathTool pathTool = new RuntimePathTool();
        TestReflectSupport.setField(pathTool, "runtimeRoot", tempDir.toString());
        chatService = mock(ChatService.class);
        chatFileService = mock(ChatFileService.class);
        config = new WorkspaceFileResourceConfig(pathTool, chatService, chatFileService);
    }

    /* handler 与 mapping 优先级、noStore 缓存策略验证 */
    @Test
    void mappingOrderAndNoStoreCacheControl() {
        ResourceHttpRequestHandler handler = config.workspaceFileRequestHandler();
        assertEquals(CacheControl.noStore().getHeaderValue(), handler.getCacheControl().getHeaderValue());
        assertEquals(false, handler.isUseLastModified());

        SimpleUrlHandlerMapping mapping = config.workspaceFileHandlerMapping(handler);
        assertEquals(Ordered.LOWEST_PRECEDENCE - 2, mapping.getOrder());
        assertTrue(mapping.getUrlMap().containsKey("/chat/file/**"));
    }

    /* U2-W04 / INV-09：HTML/SVG 输出 CSP: sandbox，全文件输出 nosniff 与 ACAO:* */
    @Test
    void u2_w04_inv09_headerInterceptorEnforcesSandboxCspAndNosniff() throws Exception {
        Class<?> cls = Class.forName(WorkspaceFileResourceConfig.class.getName() + "$WorkspaceFileHeaderInterceptor");
        Constructor<?> ctor = cls.getDeclaredConstructor();
        ctor.setAccessible(true);
        HandlerInterceptor interceptor = (HandlerInterceptor) ctor.newInstance();

        // HTML 与 SVG 必须附加 sandbox CSP
        for (String uri : new String[]{"/chat/file/u1/v1/demo.html", "/chat/file/u1/v1/icon.SVG"}) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", uri);
            MockHttpServletResponse resp = new MockHttpServletResponse();
            assertTrue(interceptor.preHandle(req, resp, new Object()));
            assertEquals("nosniff", resp.getHeader("X-Content-Type-Options"));
            assertEquals("*", resp.getHeader("Access-Control-Allow-Origin"));
            assertEquals("sandbox allow-scripts allow-forms allow-popups", resp.getHeader("Content-Security-Policy"));
        }

        // 普通脚本文件不加 CSP，但仍带 nosniff 与 ACAO:*
        MockHttpServletRequest pyReq = new MockHttpServletRequest("GET", "/chat/file/u1/v1/report.py");
        MockHttpServletResponse pyResp = new MockHttpServletResponse();
        interceptor.preHandle(pyReq, pyResp, new Object());
        assertEquals("nosniff", pyResp.getHeader("X-Content-Type-Options"));
        assertEquals("*", pyResp.getHeader("Access-Control-Allow-Origin"));
        assertNull(pyResp.getHeader("Content-Security-Policy"));
    }

    /* U2-W04 / INV-09：非 NATIVE_EXTENSIONS 文本强降级 text/plain;charset=UTF-8 */
    @Test
    void u2_w04_inv09_nonNativeTextFilesDowngradeToTextPlain() throws IOException {
        ResourceHttpRequestHandler handler = config.workspaceFileRequestHandler();
        MockHttpServletRequest req = new MockHttpServletRequest();
        MediaType expectedPlain = new MediaType("text", "plain", StandardCharsets.UTF_8);

        for (String name : new String[]{"report.py", "notes.md", "Main.java"}) {
            Path f = Files.writeString(tempDir.resolve(name), "content");
            MediaType mt = TestReflectSupport.invoke(handler, "getMediaType", req, new FileSystemResource(f));
            assertEquals(expectedPlain, mt, name + " 应降级为 text/plain;charset=UTF-8");
        }

        for (String name : new String[]{"demo.html", "app.js", "data.json"}) {
            Path f = Files.writeString(tempDir.resolve(name), "content");
            MediaType mt = TestReflectSupport.invoke(handler, "getMediaType", req, new FileSystemResource(f));
            assertNotEquals(expectedPlain, mt, name + " 属原生扩展名，不应强改为 text/plain");
        }
    }

    /* U2-W04：WorkspaceFileResolver 委托 ChatFileService#resolve，越界与缺失段返回 null（转 404） */
    @Test
    void u2_w04_resolverValidatesPathAndBlocksTraversal() throws Exception {
        Class<?> cls = Class.forName(WorkspaceFileResourceConfig.class.getName() + "$WorkspaceFileResolver");
        Constructor<?> ctor = cls.getDeclaredConstructor(ChatService.class, ChatFileService.class);
        ctor.setAccessible(true);
        Object resolver = ctor.newInstance(chatService, chatFileService);

        Agent agent = new Agent();
        agent.setId(6L);
        Path demo = Files.writeString(tempDir.resolve("demo.html"), "<h1>ok</h1>");
        when(chatService.requireReadyAgent("u1")).thenReturn(agent);
        when(chatFileService.resolve(agent, "v1", "demo.html")).thenReturn(demo);
        when(chatFileService.resolve(agent, "v1", "../../etc/passwd"))
                .thenThrow(new IllegalArgumentException("outside workspace"));

        Resource valid = TestReflectSupport.invoke(resolver, "getResource", "/u1/v1/demo.html", null);
        assertNotNull(valid);
        assertEquals(demo.toFile(), valid.getFile());

        assertNull(TestReflectSupport.invoke(resolver, "getResource", "u1/v1/../../etc/passwd", null));
        assertNull(TestReflectSupport.invoke(resolver, "getResource", "u1/v1", null));
        assertNull(TestReflectSupport.invoke(resolver, "getResource", "u1/v1/", null));
    }

}
