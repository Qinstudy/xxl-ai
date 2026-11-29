package com.xxl.ai.api.sample.legacy;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.service.annotation.GetExchange;
import org.springframework.web.service.annotation.HttpExchange;
import org.springframework.web.service.annotation.PostExchange;

import java.math.BigDecimal;
import java.util.List;

/**
 * 老 ERP 系统声明式 HTTP 客户端（基于 Spring 内置 @HttpExchange，隔离 JDK 8 存量系统）
 *
 * @author xxl-ai 2026-11-29
 */
@HttpExchange
public interface LegacyErpClient {

    /**
     * 登录获取 24 小时有效期凭证
     */
    @PostExchange("/legacy/erp/v1/login")
    LegacyEnvelope<LoginResp> login(@RequestBody LoginReq req);

    /**
     * 按订单号查询老系统订单（返回结构含大量内部冗余字段与数字状态码）
     */
    @GetExchange("/legacy/erp/v1/orders/{orderNo}")
    LegacyEnvelope<LegacyOrderResp> getOrder(@PathVariable String orderNo);

    /**
     * 按订单主键查询最新物流轨迹
     */
    @GetExchange("/legacy/erp/v1/logistics")
    LegacyEnvelope<LegacyLogisticsResp> getLogistics(@RequestParam Long orderId);

    /**
     * 分页查询近期订单摘要
     */
    @GetExchange("/legacy/erp/v1/orders")
    LegacyEnvelope<List<LegacyOrderResp>> listOrders(@RequestParam int pageSize);

    /**
     * 老系统登录入参
     */
    record LoginReq(String username, String password) {
    }

    /**
     * 老系统登录出参
     */
    record LoginResp(String token, long expiresInSeconds) {
    }

    /**
     * 老系统统一响应信封（用于捕获 HTTP 200 但业务码过期的暗坑）
     */
    record LegacyEnvelope<T>(int code, String message, T data) {
    }

    /**
     * 老系统订单响应（故意包含多个冗余噪声字段，展示适配层字段裁剪效果）
     */
    record LegacyOrderResp(
            Long id,
            String orderNo,
            int statusCode,
            BigDecimal amount,
            String ownerAccount,
            String warehouseCode,
            String internalAuditFlag,
            String rawExtraPadding
    ) {
    }

    /**
     * 老系统物流轨迹响应
     */
    record LegacyLogisticsResp(Long orderId, String carrier, String trackingNo, String latestDesc) {
    }

    /**
     * 老系统凭证失效或未授权异常
     */
    class LegacyUnauthorizedException extends RuntimeException {

        public LegacyUnauthorizedException(String message) {
            super(message);
        }
    }

}
