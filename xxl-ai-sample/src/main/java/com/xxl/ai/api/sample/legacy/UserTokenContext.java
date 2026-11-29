package com.xxl.ai.api.sample.legacy;

import org.springframework.util.StringUtils;

/**
 * 员工个人 24 小时老系统凭证上下文（模式 B 线程级透传持有器）
 *
 * @author xxl-ai 2026-11-29
 */
public final class UserTokenContext {

    private static final ThreadLocal<String> TOKEN_HOLDER = new ThreadLocal<>();   /* 当前请求绑定的个人令牌 */

    private UserTokenContext() {
    }

    /**
     * 写入当前请求线程的员工个人令牌
     */
    public static void set(String token) {
        if (StringUtils.hasText(token)) {
            TOKEN_HOLDER.set(token.trim());
        } else {
            TOKEN_HOLDER.remove();
        }
    }

    /**
     * 获取当前请求线程持有的员工个人令牌
     */
    public static String get() {
        return TOKEN_HOLDER.get();
    }

    /**
     * 判断当前请求是否携带员工个人令牌
     */
    public static boolean hasToken() {
        return StringUtils.hasText(TOKEN_HOLDER.get());
    }

    /**
     * 清理上下文，防止 Tomcat 线程池复用引发跨员工串号
     */
    public static void clear() {
        TOKEN_HOLDER.remove();
    }

}
