package com.xxl.ai.api.sample.legacy;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 老 ERP MCP 防腐适配层离线单元测试（全内存与 JDK HttpServer，无外部数据库与模型依赖）
 *
 * @author xxl-ai 2026-11-29
 */
class LegacyErpMcpAdapterTest {

    private HttpServer mockErpServer;

    @AfterEach
    void tearDown() {
        UserTokenContext.clear();
        if (mockErpServer != null) {
            mockErpServer.stop(0);
        }
    }

    /**
     * 场景 1：模式 A 23 小时缓存命中、到期换新，以及 8 线程并发触发刷新时仅登录 1 次（防互踢）
     */
    @Test
    void modeATokenCachePreRefreshAndSingleFlightRefresh() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-11-29T00:00:00Z"));
        AtomicInteger loginCount = new AtomicInteger(0);
        LegacySystemTokenManager tokenManager = new LegacySystemTokenManager(
                () -> "svc-token-" + loginCount.incrementAndGet(),
                clock,
                Duration.ofHours(23)
        );

        String first = tokenManager.getValidToken();
        assertEquals("svc-token-1", first);
        assertEquals("svc-token-1", tokenManager.getValidToken());
        assertEquals(1, loginCount.get());

        // 未到 23 小时（22h59m）：继续命中旧卡
        clock.plus(Duration.ofHours(22).plusMinutes(59));
        assertEquals("svc-token-1", tokenManager.getValidToken());
        assertEquals(1, loginCount.get());

        // 达到 23 小时边界：自动触发预刷换新
        clock.plus(Duration.ofMinutes(1));
        String second = tokenManager.getValidToken();
        assertEquals("svc-token-2", second);
        assertEquals(2, loginCount.get());

        // 8 线程并发拿同一个失败旧卡 "svc-token-2" 强刷，锁内二次判重保证只调用 1 次登录
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch startGate = new CountDownLatch(1);
        List<Callable<String>> tasks = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            tasks.add(() -> {
                startGate.await();
                return tokenManager.refreshToken("svc-token-2");
            });
        }
        List<Future<String>> futures = new ArrayList<>();
        for (Callable<String> task : tasks) {
            futures.add(pool.submit(task));
        }
        startGate.countDown();
        for (Future<String> future : futures) {
            assertEquals("svc-token-3", future.get());
        }
        pool.shutdownNow();
        assertEquals(3, loginCount.get());
    }

    /**
     * 场景 2：捕获老系统 HTTP 200 假过期码 (code=40101) 自动强刷重试，聚合订单与物流并裁剪冗余字段
     */
    @Test
    void fake200ExpiredCodeAutoRefreshAndAggregateStripFields() throws Exception {
        AtomicInteger loginCalls = new AtomicInteger(0);
        AtomicInteger orderCalls = new AtomicInteger(0);
        mockErpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockErpServer.createContext("/legacy/erp/v1/orders/ORD202611001", exchange -> {
            String auth = exchange.getRequestHeaders().getFirst("Authorization");
            int seq = orderCalls.incrementAndGet();
            if ("Bearer svc-token-1".equals(auth) && seq == 1) {
                // 第一次返回 HTTP 200 但业务码为 40101（老系统常见假 200 过期暗坑）
                writeJson(exchange, 200, "{\"code\":40101,\"message\":\"token expired\",\"data\":null}");
                return;
            }
            if ("Bearer svc-token-2".equals(auth)) {
                writeJson(exchange, 200, """
                        {"code":0,"message":"ok","data":{
                          "id":1001,"orderNo":"ORD202611001","statusCode":3,"amount":3299.00,
                          "ownerAccount":"zhangsan","warehouseCode":"WH-EAST-01",
                          "internalAuditFlag":"ERP_PASS_2026","rawExtraPadding":"SECRET_NOISE_999"
                        }}""");
                return;
            }
            writeJson(exchange, 401, "{\"code\":40100,\"message\":\"unauthorized\",\"data\":null}");
        });
        mockErpServer.createContext("/legacy/erp/v1/logistics", exchange -> {
            String auth = exchange.getRequestHeaders().getFirst("Authorization");
            if (!"Bearer svc-token-2".equals(auth)) {
                writeJson(exchange, 401, "{\"code\":40100,\"message\":\"unauthorized\",\"data\":null}");
                return;
            }
            writeJson(exchange, 200, """
                    {"code":0,"message":"ok","data":{
                      "orderId":1001,"carrier":"顺丰速运","trackingNo":"SF1029384756","latestDesc":"已到达上海虹桥"
                    }}""");
        });
        mockErpServer.start();

        String baseUrl = "http://127.0.0.1:" + mockErpServer.getAddress().getPort();
        LegacySystemTokenManager tokenManager = new LegacySystemTokenManager(
                () -> "svc-token-" + loginCalls.incrementAndGet(),
                Clock.systemUTC(),
                Duration.ofHours(23)
        );
        LegacyErpClient client = LegacyClientConfig.createErpClient(
                baseUrl, tokenManager, Duration.ofSeconds(2), Duration.ofSeconds(2));
        ErpOrderMcpTool tool = new ErpOrderMcpTool(client, tokenManager);

        String summary = tool.queryOrderProgress("ORD202611001");
        assertTrue(summary.contains("ORD202611001"));
        assertTrue(summary.contains("已发货"));
        assertTrue(summary.contains("3299"));
        assertTrue(summary.contains("顺丰速运 SF1029384756"));
        // 冗余字段必须已被适配层裁剪，不能泄给大模型
        assertFalse(summary.contains("SECRET_NOISE_999"));
        assertFalse(summary.contains("WH-EAST-01"));
        assertFalse(summary.contains("svc-token"));
        assertEquals(2, loginCalls.get());
        assertEquals(2, orderCalls.get());
    }

    /**
     * 场景 3：两段鉴权拦截非法调用方、异常路径清理 ThreadLocal 防串号，且模式 B 过期绝不降级回模式 A
     */
    @Test
    void mcpFilterRejectsInvalidKeyClearsContextAndModeBNeverFallsBackToModeA() throws Exception {
        McpAuthHeaderFilter filter = new McpAuthHeaderFilter("secret-mcp-key");

        // 1) 错误 X-Mcp-Api-Key 直接 401 拒绝
        MockHttpServletRequest badReq = new MockHttpServletRequest("POST", "/sample/mcp");
        badReq.addHeader(McpAuthHeaderFilter.HEADER_MCP_API_KEY, "wrong-key");
        MockHttpServletResponse badResp = new MockHttpServletResponse();
        filter.doFilter(badReq, badResp, new MockFilterChain());
        assertEquals(401, badResp.getStatus());

        // 2) 合法 Key + 个人 Token 透传，即便下游抛异常 finally 也必须清理 ThreadLocal
        MockHttpServletRequest goodReq = new MockHttpServletRequest("POST", "/sample/mcp");
        goodReq.addHeader(McpAuthHeaderFilter.HEADER_MCP_API_KEY, "secret-mcp-key");
        goodReq.addHeader(McpAuthHeaderFilter.HEADER_USER_LEGACY_TOKEN, "emp-zhangsan-24h");
        MockHttpServletResponse goodResp = new MockHttpServletResponse();
        AtomicReference<String> seenInFilter = new AtomicReference<>();
        assertThrows(ServletException.class, () -> filter.doFilter(goodReq, goodResp, (req, res) -> {
            seenInFilter.set(UserTokenContext.get());
            throw new ServletException("mock downstream error");
        }));
        assertEquals("emp-zhangsan-24h", seenInFilter.get());
        assertNull(UserTokenContext.get(), "ThreadLocal 必须在 finally 中清理，禁止串号给下一个员工");

        // 3) 模式 B 员工个人令牌返回 40101 过期码时，提示重登且绝不触发模式 A 公共账号登录
        AtomicInteger serviceLoginCalls = new AtomicInteger(0);
        AtomicReference<String> observedBearer = new AtomicReference<>();
        mockErpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockErpServer.createContext("/legacy/erp/v1/orders/ORD202611001", exchange -> {
            observedBearer.set(exchange.getRequestHeaders().getFirst("Authorization"));
            writeJson(exchange, 200, "{\"code\":40101,\"message\":\"personal token expired\",\"data\":null}");
        });
        mockErpServer.start();

        String baseUrl = "http://127.0.0.1:" + mockErpServer.getAddress().getPort();
        LegacySystemTokenManager tokenManager = new LegacySystemTokenManager(
                () -> {
                    serviceLoginCalls.incrementAndGet();
                    return "svc-should-not-use";
                },
                Clock.systemUTC(),
                Duration.ofHours(23)
        );
        LegacyErpClient client = LegacyClientConfig.createErpClient(
                baseUrl, tokenManager, Duration.ofSeconds(2), Duration.ofSeconds(2));
        ErpOrderMcpTool tool = new ErpOrderMcpTool(client, tokenManager);

        UserTokenContext.set("emp-expired-24h");
        String reply = tool.queryOrderProgress("ORD202611001");
        assertEquals("Bearer emp-expired-24h", observedBearer.get());
        assertTrue(reply.contains("24小时有效期") || reply.contains("已过期"));
        assertEquals(0, serviceLoginCalls.get(), "模式 B 失效绝不能越权降级使用模式 A 公共账号");
    }

    /**
     * 场景 4：非法单号自愈拦截、分页上限封顶 20 条与老系统慢接口短超时熔断降级
     */
    @Test
    void inputGuardPaginationCapAndShortReadTimeoutDegrade() throws Exception {
        AtomicInteger slowCalls = new AtomicInteger(0);
        AtomicInteger capturedPageSize = new AtomicInteger(0);
        mockErpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockErpServer.createContext("/legacy/erp/v1/orders/ORD202611999", exchange -> {
            slowCalls.incrementAndGet();
            try {
                Thread.sleep(800);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            writeJson(exchange, 200, "{\"code\":0,\"message\":\"ok\",\"data\":null}");
        });
        mockErpServer.createContext("/legacy/erp/v1/orders", exchange -> {
            String query = exchange.getRequestURI().getQuery();
            if (query != null && query.contains("pageSize=")) {
                capturedPageSize.set(Integer.parseInt(query.replaceAll(".*pageSize=(\\d+).*", "$1")));
            }
            writeJson(exchange, 200, """
                    {"code":0,"message":"ok","data":[
                      {"id":1001,"orderNo":"ORD202611001","statusCode":3,"amount":3299.00,
                       "ownerAccount":"zhangsan","warehouseCode":"WH-01","internalAuditFlag":"OK","rawExtraPadding":"NOISE"}
                    ]}""");
        });
        mockErpServer.start();

        String baseUrl = "http://127.0.0.1:" + mockErpServer.getAddress().getPort();
        LegacySystemTokenManager tokenManager = new LegacySystemTokenManager(
                () -> "svc-token-1", Clock.systemUTC(), Duration.ofHours(23));
        // 单测使用 300ms 读取短超时验证快速断开，防止慢 SQL 拖死 MCP 连接锁
        LegacyErpClient client = LegacyClientConfig.createErpClient(
                baseUrl, tokenManager, Duration.ofSeconds(1), Duration.ofMillis(300));
        ErpOrderMcpTool tool = new ErpOrderMcpTool(client, tokenManager);

        // 1) 非法单号直接返回纠错引导，零 HTTP 请求
        String badOrderReply = tool.queryOrderProgress("12345");
        assertTrue(badOrderReply.contains("ORD"));
        assertEquals(0, slowCalls.get());

        // 2) 分页入参 500 被硬截断成 MAX_PAGE_SIZE (20)
        String listReply = tool.listErpOrders(500);
        assertEquals(ErpOrderMcpTool.MAX_PAGE_SIZE, capturedPageSize.get());
        assertTrue(listReply.contains("ORD202611001"));
        assertTrue(listReply.contains("已发货"));

        // 3) 慢接口超过短读超时返回降级提示
        String timeoutReply = tool.queryOrderProgress("ORD202611999");
        assertTrue(timeoutReply.contains("超时"));
        assertEquals(1, slowCalls.get());
    }

    private static void writeJson(HttpExchange exchange, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json;charset=UTF-8");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static final class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void plus(Duration duration) {
            this.current = this.current.plus(duration);
        }

        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return current;
        }
    }

}
