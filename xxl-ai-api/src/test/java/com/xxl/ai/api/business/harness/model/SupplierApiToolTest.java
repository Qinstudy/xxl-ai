package com.xxl.ai.api.business.harness.model;

import com.sun.net.httpserver.HttpServer;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * SupplierApiTool 连通探测与远程模型拉取单元测试（JDK 本地回环 HttpServer + DEFECT-C04）
 *
 * @author xxl-ai 2026-12-25
 */
class SupplierApiToolTest {

    private HttpServer server;
    private int port;
    private SupplierApiTool apiTool;

    @BeforeEach
    void setUp() throws IOException {
        apiTool = new SupplierApiTool();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        port = server.getAddress().getPort();
    }

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    /* /models 200 直接连通，携带 Bearer 与静态 Header，跳过 {session} 占位头 */
    @Test
    void testConnectModels200SendsAuthAndSkipsSessionPlaceholder() {
        AtomicReference<String> auth = new AtomicReference<>();
        AtomicReference<String> custom = new AtomicReference<>();
        AtomicReference<String> sessionHeader = new AtomicReference<>();
        server.createContext("/models", ex -> {
            auth.set(ex.getRequestHeaders().getFirst("Authorization"));
            custom.set(ex.getRequestHeaders().getFirst("X-Custom"));
            sessionHeader.set(ex.getRequestHeaders().getFirst("X-Session"));
            writeJson(ex, 200, "{\"data\":[]}");
        });
        server.start();

        SupplierApiTool.ConnectResult res = apiTool.testConnect(
                "http://127.0.0.1:" + port, "sk-fake",
                Map.of("X-Custom", "v", "X-Session", "{session}"));
        assertTrue(res.isConnectable());
        assertEquals(200, res.getHttpCode());
        assertEquals("Bearer sk-fake", auth.get());
        assertEquals("v", custom.get());
        assertNull(sessionHeader.get());
    }

    /* /models 401/403 直接判认证失败，不回退 /chat/completions */
    @Test
    void testConnectAuthFailDoesNotFallbackToChatCompletions() {
        AtomicInteger chatCalls = new AtomicInteger();
        server.createContext("/models", ex -> writeJson(ex, 401, "{}"));
        server.createContext("/chat/completions", ex -> {
            chatCalls.incrementAndGet();
            writeJson(ex, 200, "{}");
        });
        server.start();

        SupplierApiTool.ConnectResult res = apiTool.testConnect("http://127.0.0.1:" + port, "bad", null);
        assertFalse(res.isConnectable());
        assertEquals(401, res.getHttpCode());
        assertEquals(0, chatCalls.get());
    }

    /* /models 404 回退 /chat/completions（覆盖 200 / 403 / 500） */
    @Test
    void testConnectFallbackToChatCompletionsBranches() {
        AtomicInteger chatStatus = new AtomicInteger(200);
        server.createContext("/models", ex -> writeJson(ex, 404, "{}"));
        server.createContext("/chat/completions", ex -> writeJson(ex, chatStatus.get(), "{}"));
        server.start();

        SupplierApiTool.ConnectResult ok = apiTool.testConnect("http://127.0.0.1:" + port, "k", null);
        assertTrue(ok.isConnectable());
        assertEquals(200, ok.getHttpCode());

        chatStatus.set(403);
        SupplierApiTool.ConnectResult authFail = apiTool.testConnect("http://127.0.0.1:" + port, "k", null);
        assertFalse(authFail.isConnectable());
        assertEquals(403, authFail.getHttpCode());

        chatStatus.set(500);
        SupplierApiTool.ConnectResult err = apiTool.testConnect("http://127.0.0.1:" + port, "k", null);
        assertFalse(err.isConnectable());
        assertEquals(500, err.getHttpCode());
    }

    /* 不可达端口返回 connectable=false、httpCode=0 */
    @Test
    void testConnectUnreachablePortReturnsZeroHttpCode() throws IOException {
        int deadPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            deadPort = socket.getLocalPort();
        }
        SupplierApiTool.ConnectResult res = apiTool.testConnect("http://127.0.0.1:" + deadPort, "k", null);
        assertFalse(res.isConnectable());
        assertEquals(0, res.getHttpCode());
    }

    /* listModels 解析 data[].id 并过滤空项/非对象；异常或非 200 返回 null */
    @Test
    void listModelsParsesValidIdsAndHandlesErrors() {
        AtomicInteger status = new AtomicInteger(200);
        AtomicReference<String> body = new AtomicReference<>(
                "{\"data\":[{\"id\":\"glm-5\"},null,{\"id\":\"  \"},\"str\",{\"id\":\"embedding-3\"}]}");
        server.createContext("/models", ex -> writeJson(ex, status.get(), body.get()));
        server.start();

        List<String> models = apiTool.listModels("http://127.0.0.1:" + port, "k", null);
        assertNotNull(models);
        assertEquals(List.of("glm-5", "embedding-3"), models);

        body.set("{bad-json");
        assertNull(apiTool.listModels("http://127.0.0.1:" + port, "k", null));

        status.set(500);
        assertNull(apiTool.listModels("http://127.0.0.1:" + port, "k", null));
    }

    /* DEFECT-C04：baseUrl 带尾斜杠时 normalize 未去除，导致拼出 //models 双斜杠路径 */
    @Test
    @ExpectedDefect(value = "DEFECT-C04",
            reason = "SupplierApiTool#normalize 未去除 baseUrl 尾部斜杠，导致带尾斜杠地址拼出 //models 双斜杠路径")
    void testConnectShouldStripTrailingSlashFromBaseUrl() {
        AtomicReference<String> rawPath = new AtomicReference<>();
        server.createContext("/", ex -> {
            rawPath.set(ex.getRequestURI().getRawPath());
            writeJson(ex, 200, "{\"data\":[]}");
        });
        server.start();

        apiTool.testConnect("http://127.0.0.1:" + port + "/v1/", "sk-fake", null);
        assertEquals("/v1/models", rawPath.get());
    }

    private static void writeJson(com.sun.net.httpserver.HttpExchange ex, int code, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(code, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

}
