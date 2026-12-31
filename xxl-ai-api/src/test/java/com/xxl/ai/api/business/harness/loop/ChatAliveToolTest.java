package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.RedisOperations;
import org.springframework.data.redis.core.SessionCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.List;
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
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatAliveTool 任务租约单元测试（获取 / owner 续期与节流 / owner 释放 / 异常防误杀）
 *
 * @author xxl-ai 2026-12-27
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

    /* 校验任务租约阈值常量（对齐上游 9a9d47e5） */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(30 * 60 * 1000L, ChatAliveTool.STALE_GENERATION_MILLIS);
        assertEquals(15 * 60 * 1000L, (Long) TestReflectSupport.staticField(ChatAliveTool.class, "LEASE_TTL_MILLIS"));
        assertEquals(60_000L, (Long) TestReflectSupport.staticField(ChatAliveTool.class, "RENEW_INTERVAL_MILLIS"));
    }

    /* acquire 写入 15min TTL 租约并按 msgId:owner 登记节流时间戳 */
    @Test
    void acquireWritesLeaseWithOwnerAnd15MinTtl() {
        chatAliveTool.acquire(10L, "worker-a");

        verify(valueOperations).set(eq("xxl:ai:chat:lease:10"), eq("worker-a"), eq(Duration.ofMillis(900_000L)));
        Map<String, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertTrue(renewAt.containsKey("10:worker-a"));
    }

    /* renew 在 60s 内按 owner 节流不写 Redis；超 60s 后仅在 owner 匹配时续期；不同 owner 互相隔离 */
    @Test
    @SuppressWarnings("unchecked")
    void renewThrottlesPerOwnerAndRenewsWhenOwnerMatches() {
        RedisOperations<String, String> ops = mock(RedisOperations.class);
        ValueOperations<String, String> txValOps = mock(ValueOperations.class);
        when(ops.opsForValue()).thenReturn(txValOps);
        when(txValOps.get("xxl:ai:chat:lease:11")).thenReturn("worker-a");
        when(ops.exec()).thenReturn(List.of(Boolean.TRUE));
        when(stringRedisTemplate.execute(any(SessionCallback.class))).thenAnswer(inv -> {
            SessionCallback<Boolean> cb = inv.getArgument(0);
            return cb.execute(ops);
        });

        chatAliveTool.acquire(11L, "worker-a");
        chatAliveTool.renew(11L, "worker-a");
        verify(stringRedisTemplate, never()).execute(any(SessionCallback.class));

        // 另一 owner 不受 worker-a 节流记录影响
        Map<String, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        renewAt.put("11:worker-a", System.currentTimeMillis() - 61_000L);

        chatAliveTool.renew(11L, "worker-a");
        verify(stringRedisTemplate, times(1)).execute(any(SessionCallback.class));
        verify(ops).watch("xxl:ai:chat:lease:11");
        verify(ops).multi();
        verify(ops).expire("xxl:ai:chat:lease:11", Duration.ofMillis(900_000L));
        verify(ops).exec();
    }

    /* release 仅在 owner 匹配时删除租约；owner 不匹配时不误删接管者租约 */
    @Test
    @SuppressWarnings("unchecked")
    void releaseDeletesOnlyWhenOwnerMatches() {
        RedisOperations<String, String> ops = mock(RedisOperations.class);
        ValueOperations<String, String> txValOps = mock(ValueOperations.class);
        when(ops.opsForValue()).thenReturn(txValOps);
        when(ops.exec()).thenReturn(List.of(1L));
        when(stringRedisTemplate.execute(any(SessionCallback.class))).thenAnswer(inv -> {
            SessionCallback<Boolean> cb = inv.getArgument(0);
            return cb.execute(ops);
        });

        // owner 不匹配：unwatch，不删除
        chatAliveTool.acquire(15L, "worker-old");
        when(txValOps.get("xxl:ai:chat:lease:15")).thenReturn("worker-new");
        chatAliveTool.release(15L, "worker-old");
        verify(ops).unwatch();
        verify(ops, never()).delete("xxl:ai:chat:lease:15");
        Map<String, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertNull(renewAt.get("15:worker-old"));

        // owner 匹配：正常删除
        chatAliveTool.acquire(16L, "worker-cur");
        when(txValOps.get("xxl:ai:chat:lease:16")).thenReturn("worker-cur");
        chatAliveTool.release(16L, "worker-cur");
        verify(ops).delete("xxl:ai:chat:lease:16");

        doThrow(new RuntimeException("redis err")).when(stringRedisTemplate).execute(any(SessionCallback.class));
        assertDoesNotThrow(() -> chatAliveTool.release(17L, "worker-cur"));
    }

    /* isAlive 正常透传，Redis 异常按活跃兜底避免误杀长任务 */
    @Test
    void isAliveReturnsTrueOnRedisException() {
        when(stringRedisTemplate.hasKey("xxl:ai:chat:lease:12")).thenReturn(Boolean.TRUE);
        assertTrue(chatAliveTool.isAlive(12L));

        when(stringRedisTemplate.hasKey("xxl:ai:chat:lease:13")).thenReturn(Boolean.FALSE);
        assertFalse(chatAliveTool.isAlive(13L));

        when(stringRedisTemplate.hasKey("xxl:ai:chat:lease:14")).thenThrow(new RuntimeException("redis down"));
        assertTrue(chatAliveTool.isAlive(14L));
    }

    /* acquire 写 Redis 失败时不阻断主流程且不写入 renewAt */
    @Test
    void acquireFailureDoesNotBlockOrRecordRenewAt() {
        doThrow(new RuntimeException("timeout")).when(valueOperations).set(anyString(), anyString(), any(Duration.class));
        assertDoesNotThrow(() -> chatAliveTool.acquire(18L, "worker-a"));
        Map<String, Long> renewAt = TestReflectSupport.getField(chatAliveTool, "renewAt");
        assertFalse(renewAt.containsKey("18:worker-a"));
    }

}
