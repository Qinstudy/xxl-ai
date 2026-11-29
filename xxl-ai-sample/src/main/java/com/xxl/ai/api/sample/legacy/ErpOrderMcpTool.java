package com.xxl.ai.api.sample.legacy;

import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.ResourceAccessException;

import java.math.BigDecimal;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.List;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * 面向大模型重塑后的老 ERP 只读 MCP 工具（多接口聚合 + 字段裁剪 + 编码翻中文 + 异常自愈）
 *
 * @author xxl-ai 2026-11-29
 */
@Component
public class ErpOrderMcpTool {

    /** 列表查询分页保护上限 */
    public static final int MAX_PAGE_SIZE = 20;

    private final LegacyErpClient erpClient;              /* 老 ERP 声明式客户端 */
    private final LegacySystemTokenManager tokenManager;  /* 服务凭证管理器（用于假 200 重试） */

    public ErpOrderMcpTool(@Qualifier("legacyErpClient") LegacyErpClient erpClient,
                           LegacySystemTokenManager tokenManager) {
        this.erpClient = erpClient;
        this.tokenManager = tokenManager;
    }

    /**
     * 聚合查询老 ERP 订单状态与物流轨迹（剔除内部冗余字段并翻译状态编码）
     */
    @McpTool(name = "query_order_progress", description = "按订单号查询老 ERP 订单状态与最新物流摘要（只读）")
    public String queryOrderProgress(@McpToolParam(description = "12位订单号，例如 ORD202611001") String orderNo) {
        String normalized = orderNo == null ? "" : orderNo.trim().toUpperCase();
        if (!normalized.matches("^ORD\\d{9}$")) {
            return "单号格式不正确，请核对是否为 ORD 开头后跟 9 位数字（共 12 位），例如 ORD202611001。";
        }
        try {
            LegacyErpClient.LegacyOrderResp order = invokeLegacy(() -> erpClient.getOrder(normalized));
            LegacyErpClient.LegacyLogisticsResp logistics = invokeLegacy(() -> erpClient.getLogistics(order.id()));
            return String.format("订单：%s | 状态：%s | 金额：%s元 | 物流：%s %s（%s）",
                    order.orderNo(),
                    translateStatus(order.statusCode()),
                    formatAmount(order.amount()),
                    logistics.carrier(),
                    logistics.trackingNo(),
                    logistics.latestDesc());
        } catch (LegacyErpClient.LegacyUnauthorizedException e) {
            return "您在老 ERP 系统的登录凭证（24小时有效期）已过期，请重新登录后再查。";
        } catch (ResourceAccessException e) {
            if (isTimeout(e)) {
                return "老 ERP 系统响应超时（超过 8 秒保护阈值），请稍后重试或联系管理员排查慢接口。";
            }
            return "老 ERP 系统暂时不可达：" + e.getMessage();
        } catch (Exception e) {
            return "查询老 ERP 失败：" + e.getMessage();
        }
    }

    /**
     * 只读分页查看近期老 ERP 订单摘要（分页上限封顶 20 条，防大报文撑爆上下文）
     */
    @McpTool(name = "list_erp_orders", description = "分页查询老 ERP 近期订单摘要列表（只读，最多返回20条）")
    public String listErpOrders(@McpToolParam(description = "每页条数，建议 5~20") Integer pageSize) {
        int safeSize = Math.max(1, Math.min(pageSize == null ? 10 : pageSize, MAX_PAGE_SIZE));
        try {
            List<LegacyErpClient.LegacyOrderResp> orders = invokeLegacy(() -> erpClient.listOrders(safeSize));
            if (orders.isEmpty()) {
                return "当前权限范围内暂无近期老 ERP 订单。";
            }
            return orders.stream()
                    .map(o -> String.format("- %s | %s | %s元",
                            o.orderNo(), translateStatus(o.statusCode()), formatAmount(o.amount())))
                    .collect(Collectors.joining("\n"));
        } catch (LegacyErpClient.LegacyUnauthorizedException e) {
            return "您在老 ERP 系统的登录凭证（24小时有效期）已过期，请重新登录后再查。";
        } catch (ResourceAccessException e) {
            if (isTimeout(e)) {
                return "老 ERP 系统响应超时（超过 8 秒保护阈值），请稍后重试或联系管理员排查慢接口。";
            }
            return "老 ERP 系统暂时不可达：" + e.getMessage();
        } catch (Exception e) {
            return "获取老 ERP 订单列表失败：" + e.getMessage();
        }
    }

    /**
     * 统一执行老系统接口并拦截 HTTP 200 下的 40101 假过期码
     */
    private <T> T invokeLegacy(Supplier<LegacyErpClient.LegacyEnvelope<T>> call) {
        boolean personalMode = UserTokenContext.hasToken();
        String usedServiceToken = personalMode ? null : tokenManager.getValidToken();
        LegacyErpClient.LegacyEnvelope<T> resp = call.get();
        if (resp != null && resp.code() == LegacySystemTokenManager.LEGACY_TOKEN_EXPIRED_CODE) {
            if (personalMode) {
                throw new LegacyErpClient.LegacyUnauthorizedException("员工个人老系统登录凭证已过期");
            }
            // 模式 A：捕获假 200 业务过期码，锁内判重刷新后重试 1 次
            tokenManager.refreshToken(usedServiceToken);
            resp = call.get();
            if (resp != null && resp.code() == LegacySystemTokenManager.LEGACY_TOKEN_EXPIRED_CODE) {
                throw new LegacyErpClient.LegacyUnauthorizedException("服务专用凭证刷新后仍无效");
            }
        }
        if (resp == null || resp.code() != 0 || resp.data() == null) {
            String msg = (resp != null && StringUtils.hasText(resp.message())) ? resp.message() : "老 ERP 未返回有效数据";
            throw new IllegalStateException(msg);
        }
        return resp.data();
    }

    /**
     * 格式化订单金额，防止老系统脏数据空金额触发空指针
     */
    private String formatAmount(BigDecimal amount) {
        return amount == null ? "-" : amount.toPlainString();
    }

    /**
     * 将老系统数字状态码翻成业务中文状态，杜绝大模型自行猜测
     */
    private String translateStatus(int statusCode) {
        return switch (statusCode) {
            case 1 -> "待付款";
            case 2 -> "待发货";
            case 3 -> "已发货";
            case 4 -> "已签收";
            case 5 -> "已退款";
            default -> "未知状态(" + statusCode + ")";
        };
    }

    private boolean isTimeout(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof HttpTimeoutException || t instanceof SocketTimeoutException) {
                return true;
            }
        }
        return false;
    }

}
