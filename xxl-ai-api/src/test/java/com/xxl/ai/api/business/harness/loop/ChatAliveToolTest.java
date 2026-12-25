package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatAliveTool 活动心跳单元测试（TTL / 节流 / 异常防误杀 / 清理）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatAliveToolTest {

    @Mock
    private StringRedisTemplate stringRedisTemplate;
    @Mock
    private ValueOperations<String, String> valueOperations;

    private ChatAliveTool chatAliveTool;

    @BeforeEach
    void setUp() {
        chatAliveTool = new ChatAliveTool();
        TestReflectSupport.setField(chatAliveTool, "stringRedisTemplate", stringRedisTemplate);
        lenient().when(stringRedisTemplate.opsForValue()).thenReturn(valueOperations);
    }

    /* 校验详设-01 §6 活动心跳阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(30 * 60 * 1000L, ChatAliveTool.STALE_GENERATION_MILLIS);
        assertEquals(900L, (Long) TestReflectSupport.staticField(ChatAliveTool.class, "ALIVE_TTL_SECONDS"));
        assertEquals(60_000L, (Long) TestReflectSupport.staticField(ChatAliveTool.class, "RENEW_INTERVAL_MILLIS"));
    }

    /* markAlive 写入 15min TTL 心跳并登记节流时间戳 */
    @Test
    void markAliveWritesRedisWith15MinTtl() {
        chatAliveTool.markAlive(10L);

        verify(valueOperations).set(eq("xxl:ai:chat:alive:10"), eq("1"), eq(Duration.ofSeconds(900)));
        Map<Long, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertTrue(renewAt.containsKey(10L));
    }

    /* touchAlive 在 60s 内节流不重复写 Redis，超过 60s 后再次续期 */
    @Test
    void touchAliveThrottlesWithin60SecondsAndRenewsAfterward() {
        chatAliveTool.markAlive(11L);
        chatAliveTool.touchAlive(11L);
        verify(valueOperations, times(1)).set(eq("xxl:ai:chat:alive:11"), eq("1"), eq(Duration.ofSeconds(900)));

        // 手动回拨上次续期时刻至 61s 前，模拟超过节流窗口
        Map<Long, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        renewAt.put(11L, System.currentTimeMillis() - 61_000L);

        chatAliveTool.touchAlive(11L);
        verify(valueOperations, times(2)).set(eq("xxl:ai:chat:alive:11"), eq("1"), eq(Duration.ofSeconds(900)));
    }

    /* isAlive 正常透传，Redis 异常按活跃兜底避免误杀长任务 */
    @Test
    void isAliveReturnsTrueOnRedisException() {
        when(stringRedisTemplate.hasKey("xxl:ai:chat:alive:12")).thenReturn(Boolean.TRUE);
        assertTrue(chatAliveTool.isAlive(12L));

        when(stringRedisTemplate.hasKey("xxl:ai:chat:alive:13")).thenReturn(Boolean.FALSE);
        assertFalse(chatAliveTool.isAlive(13L));

        when(stringRedisTemplate.hasKey("xxl:ai:chat:alive:14")).thenThrow(new RuntimeException("redis down"));
        assertTrue(chatAliveTool.isAlive(14L));
    }

    /* clearAlive 删除 Redis 键并清理节流表，Redis 异常不向外抛 */
    @Test
    void clearAliveRemovesKeyAndSwallowsException() {
        chatAliveTool.markAlive(15L);
        chatAliveTool.clearAlive(15L);
        verify(stringRedisTemplate).delete("xxl:ai:chat:alive:15");
        Map<Long, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertNull(renewAt.get(15L));

        doThrow(new RuntimeException("redis err")).when(stringRedisTemplate).delete(anyString());
        assertDoesNotThrow(() -> chatAliveTool.clearAlive(16L));
    }

    /* markAlive 写 Redis 失败时不阻断主流程且不写入 renewAt */
    @Test
    void markAliveFailureDoesNotBlockOrRecordRenewAt() {
        doThrow(new RuntimeException("timeout")).when(valueOperations).set(anyString(), anyString(), any(Duration.class));
        assertDoesNotThrow(() -> chatAliveTool.markAlive(17L));
        Map<Long, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertFalse(renewAt.containsKey(17L));
    }

}
