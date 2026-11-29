package com.xxl.ai.api.sample.legacy;

import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * 老系统服务专用凭证管理器（模式 A：23 小时预刷缓存 + 加锁二次判重防单点互踢）
 *
 * @author xxl-ai 2026-11-29
 */
public class LegacySystemTokenManager {

    /** 老系统 24 小时过期，提前在 23 小时失效重登 */
    public static final Duration CACHE_TTL = Duration.ofHours(23);
    /** 常见老系统假 HTTP 200 业务过期码 */
    public static final int LEGACY_TOKEN_EXPIRED_CODE = 40101;

    private final Supplier<String> loginSupplier;         /* 真实登录取卡回调 */
    private final Clock clock;                            /* 时钟（便于单测时间快进） */
    private final Duration cacheTtl;                      /* 缓存预刷有效期 */
    private final ReentrantLock refreshLock = new ReentrantLock(); /* 单机并发刷卡互斥锁 */

    private volatile TokenEntry cachedEntry;              /* 当前生效凭证快照 */

    public LegacySystemTokenManager(Supplier<String> loginSupplier) {
        this(loginSupplier, Clock.systemUTC(), CACHE_TTL);
    }

    public LegacySystemTokenManager(Supplier<String> loginSupplier, Clock clock, Duration cacheTtl) {
        this.loginSupplier = Objects.requireNonNull(loginSupplier, "loginSupplier must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.cacheTtl = Objects.requireNonNull(cacheTtl, "cacheTtl must not be null");
    }

    /**
     * 获取当前有效凭证；若不存在或已过 23 小时预刷窗则加锁登录换新
     */
    public String getValidToken() {
        TokenEntry entry = cachedEntry;
        if (entry != null && !entry.isExpired(clock.instant())) {
            return entry.token();
        }
        return refreshToken(entry != null ? entry.token() : null);
    }

    /**
     * 返回当前缓存中的凭证原文（不触发登录，仅作判重比对用）
     */
    public String currentToken() {
        TokenEntry entry = cachedEntry;
        return entry != null ? entry.token() : null;
    }

    /**
     * 刷新凭证：锁内比对 failedToken，避免并发重登触发老系统单点互踢
     *
     * @param failedToken 本次调用失败的旧凭证（若其他线程已换新，则直接复用新凭证）
     */
    public String refreshToken(String failedToken) {
        refreshLock.lock();
        try {
            TokenEntry current = cachedEntry;
            Instant now = clock.instant();
            // 二次判重：若缓存有效且已不是刚失效的旧凭证，说明并发线程已刷出新卡，直接复用
            if (current != null && !current.isExpired(now)
                    && StringUtils.hasText(failedToken) && !current.token().equals(failedToken)) {
                return current.token();
            }
            String freshToken = loginSupplier.get();
            if (!StringUtils.hasText(freshToken)) {
                throw new IllegalStateException("老 ERP 登录未返回有效凭证");
            }
            // 多实例部署可替换成 Redis 缓存 + 分布式锁；单机实例使用内存快照即可
            cachedEntry = new TokenEntry(freshToken.trim(), now.plus(cacheTtl));
            return cachedEntry.token();
        } finally {
            refreshLock.unlock();
        }
    }

    private record TokenEntry(String token, Instant expireAt) {
        boolean isExpired(Instant now) {
            return !now.isBefore(expireAt);
        }
    }

}
