package com.xxl.ai.api.sample.legacy;

import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 模拟存量老 ERP 后端服务（用于本地闭环联调：24h 登录互踢 + 假 200 过期码 + 行级数据权限 + 冗余字段）
 *
 * @author xxl-ai 2026-11-29
 */
@RestController
@RequestMapping("/legacy/erp/v1")
public class MockLegacyErpController {

    private static final String PERSONAL_TOKEN_ZHANGSAN = "emp-zhangsan-24h";
    private static final String PERSONAL_TOKEN_EXPIRED = "emp-expired-24h";

    private static final List<LegacyErpClient.LegacyOrderResp> MOCK_ORDERS = List.of(
            new LegacyErpClient.LegacyOrderResp(
                    1001L, "ORD202611001", 3, new BigDecimal("3299.00"), "zhangsan",
                    "WH-EAST-01", "ERP_PASS_2026",
                    "LEGACY_PADDING_FIELD_FOR_TOKEN_TEST_01_ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            ),
            new LegacyErpClient.LegacyOrderResp(
                    1002L, "ORD202611002", 2, new BigDecimal("1580.00"), "lisi",
                    "WH-SOUTH-02", "ERP_PASS_2026",
                    "LEGACY_PADDING_FIELD_FOR_TOKEN_TEST_02_ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            )
    );

    private static final Map<Long, LegacyErpClient.LegacyLogisticsResp> MOCK_LOGISTICS = Map.of(
            1001L, new LegacyErpClient.LegacyLogisticsResp(1001L, "顺丰速运", "SF1029384756", "已到达上海虹桥转运中心，预计明日派送"),
            1002L, new LegacyErpClient.LegacyLogisticsResp(1002L, "中通快递", "ZT9988776655", "华南仓已完成打包等待揽收")
    );

    private final AtomicInteger tokenSeq = new AtomicInteger(0);
    private volatile String activeServiceToken;           /* 服务账号当前有效凭证（重新登录立即作废旧卡） */

    /**
     * 模拟老系统登录（只允许专用只读服务账号，新卡顶掉旧卡）
     */
    @PostMapping("/login")
    public ResponseEntity<LegacyErpClient.LegacyEnvelope<LegacyErpClient.LoginResp>> login(
            @RequestBody LegacyErpClient.LoginReq req) {
        if (req == null || !"erp_reader".equals(req.username()) || !"ErpRead#2026".equals(req.password())) {
            return ResponseEntity.status(401)
                    .body(new LegacyErpClient.LegacyEnvelope<>(40100, "账号或密码错误", null));
        }
        String nextToken = "erp-svc-token-" + tokenSeq.incrementAndGet();
        activeServiceToken = nextToken;
        return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(
                0, "ok", new LegacyErpClient.LoginResp(nextToken, 86400)));
    }

    /**
     * 模拟按单号查订单
     */
    @GetMapping("/orders/{orderNo}")
    public ResponseEntity<LegacyErpClient.LegacyEnvelope<LegacyErpClient.LegacyOrderResp>> getOrder(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @PathVariable String orderNo) {
        AuthResult auth = checkAuth(authHeader);
        if (!auth.ok()) {
            return auth.errorResponse();
        }
        LegacyErpClient.LegacyOrderResp found = MOCK_ORDERS.stream()
                .filter(o -> o.orderNo().equalsIgnoreCase(orderNo))
                .filter(o -> auth.ownerFilter() == null || auth.ownerFilter().equals(o.ownerAccount()))
                .findFirst().orElse(null);
        if (found == null) {
            return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(40401, "未找到该订单或无权查看: " + orderNo, null));
        }
        return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(0, "ok", found));
    }

    /**
     * 模拟查物流轨迹
     */
    @GetMapping("/logistics")
    public ResponseEntity<LegacyErpClient.LegacyEnvelope<LegacyErpClient.LegacyLogisticsResp>> getLogistics(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @RequestParam Long orderId) {
        AuthResult auth = checkAuth(authHeader);
        if (!auth.ok()) {
            return auth.errorResponse();
        }
        LegacyErpClient.LegacyLogisticsResp resp = MOCK_LOGISTICS.get(orderId);
        if (resp == null) {
            return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(40402, "暂无物流记录", null));
        }
        return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(0, "ok", resp));
    }

    /**
     * 模拟分页查订单
     */
    @GetMapping("/orders")
    public ResponseEntity<LegacyErpClient.LegacyEnvelope<List<LegacyErpClient.LegacyOrderResp>>> listOrders(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader,
            @RequestParam(defaultValue = "10") int pageSize) {
        AuthResult auth = checkAuth(authHeader);
        if (!auth.ok()) {
            return auth.errorResponse();
        }
        List<LegacyErpClient.LegacyOrderResp> list = MOCK_ORDERS.stream()
                .filter(o -> auth.ownerFilter() == null || auth.ownerFilter().equals(o.ownerAccount()))
                .limit(Math.max(1, pageSize))
                .toList();
        return ResponseEntity.ok(new LegacyErpClient.LegacyEnvelope<>(0, "ok", list));
    }

    private AuthResult checkAuth(String authHeader) {
        if (!StringUtils.hasText(authHeader) || !authHeader.startsWith("Bearer ")) {
            return AuthResult.unauthorized("缺少老系统凭证");
        }
        String token = authHeader.substring("Bearer ".length()).trim();
        if (PERSONAL_TOKEN_EXPIRED.equals(token)) {
            return AuthResult.expired200("员工 24 小时凭证已过期");
        }
        if (PERSONAL_TOKEN_ZHANGSAN.equals(token)) {
            return AuthResult.success("zhangsan");
        }
        if (StringUtils.hasText(activeServiceToken) && activeServiceToken.equals(token)) {
            return AuthResult.success(null);
        }
        return AuthResult.unauthorized("服务凭证已失效或被新登录踢出");
    }

    private record AuthResult(boolean ok, String ownerFilter, int httpStatus, int bizCode, String message) {
        static AuthResult success(String ownerFilter) {
            return new AuthResult(true, ownerFilter, 200, 0, "ok");
        }

        static AuthResult expired200(String message) {
            return new AuthResult(false, null, 200, LegacySystemTokenManager.LEGACY_TOKEN_EXPIRED_CODE, message);
        }

        static AuthResult unauthorized(String message) {
            return new AuthResult(false, null, 401, 40100, message);
        }

        <T> ResponseEntity<LegacyErpClient.LegacyEnvelope<T>> errorResponse() {
            return ResponseEntity.status(httpStatus)
                    .body(new LegacyErpClient.LegacyEnvelope<>(bizCode, message, null));
        }
    }

}
