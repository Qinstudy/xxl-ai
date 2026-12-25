package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.business.harness.session.SessionTool;
import com.xxl.ai.api.business.session.constant.SessionEventStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StreamOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.Duration;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatSseMessageQueueTool 结果流、SSE 续传与超时判定单元测试（U1-W02/W03 + ARCH-C04）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatSseMessageQueueToolTest {

    @Mock
    private StringRedisTemplate stringRedisTemplate;
    @Mock
    private StreamOperations<String, Object, Object> streamOperations;
    @Mock
    private ChatAliveTool chatAliveTool;
    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SessionTool sessionTool;

    private ChatSseMessageQueueTool sseQueueTool;

    @BeforeEach
    void setUp() {
        sseQueueTool = new ChatSseMessageQueueTool();
        TestReflectSupport.setField(sseQueueTool, "stringRedisTemplate", stringRedisTemplate);
        TestReflectSupport.setField(sseQueueTool, "chatAliveTool", chatAliveTool);
        TestReflectSupport.setField(sseQueueTool, "sessionMapper", sessionMapper);
        TestReflectSupport.setField(sseQueueTool, "sessionMessageMapper", sessionMessageMapper);
        TestReflectSupport.setField(sseQueueTool, "sessionTool", sessionTool);
        TestReflectSupport.setField(sseQueueTool, "streamTimeout", 180_000L);
        TestReflectSupport.setField(sseQueueTool, "resultTtlSeconds", 600L);
        TestReflectSupport.setField(sseQueueTool, "sseMax", 64);
        lenient().when(stringRedisTemplate.opsForStream()).thenReturn(streamOperations);
    }

    /* 校验详设-01 §6 结果流读取阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(5000L, (Long) TestReflectSupport.staticField(ChatSseMessageQueueTool.class, "READ_BLOCK_MILLIS"));
        assertEquals(50L, (Long) TestReflectSupport.staticField(ChatSseMessageQueueTool.class, "READ_BATCH_SIZE"));
    }

    /* 非终态写入按半 TTL(300s) 节流续期并触发心跳；终态(done/error)重设 TTL 并清心跳 */
    @Test
    void writeMessageThrottlesExpireOnNonTerminalAndClearsOnTerminal() {
        sseQueueTool.writeMessage(10L, ChatEventEnum.MESSAGE.getCode(), "hi");
        sseQueueTool.writeMessage(10L, ChatEventEnum.MESSAGE.getCode(), "!");
        verify(stringRedisTemplate, times(1)).expire("xxl:ai:chat:result:10", Duration.ofSeconds(600));
        verify(chatAliveTool, times(2)).touchAlive(10L);

        sseQueueTool.writeMessage(10L, ChatEventEnum.DONE.getCode(), "");
        verify(stringRedisTemplate, times(2)).expire("xxl:ai:chat:result:10", Duration.ofSeconds(600));
        verify(chatAliveTool, times(1)).clearAlive(10L);
        Map<Long, Long> expireAt = TestReflectSupport.getField(sseQueueTool, "resultExpireAt");
        assertFalse(expireAt.containsKey(10L));
    }

    /* 写入前临时清除线程中断标志，完成后恢复；写入中因中断异常则静默跳过 */
    @Test
    void writeMessagePreservesInterruptFlagAndSwallowsInterruptedWriteFailure() {
        try {
            Thread.currentThread().interrupt();
            sseQueueTool.writeMessage(20L, ChatEventEnum.MESSAGE.getCode(), "ok");
            assertTrue(Thread.currentThread().isInterrupted(), "返回后必须恢复线程中断标志");
            verify(streamOperations, times(1)).add(any(MapRecord.class));

            when(streamOperations.add(any(MapRecord.class))).thenThrow(new RuntimeException("interrupted"));
            assertDoesNotThrow(() -> sseQueueTool.writeMessage(20L, ChatEventEnum.MESSAGE.getCode(), "skip"));
            assertTrue(Thread.currentThread().isInterrupted());
        } finally {
            // 清理当前测试线程中断状态，避免污染后续用例
            Thread.interrupted();
        }
    }

    /* U1-W02：带 lastEventId 断线续传从指定 Stream ID 续读并在 done 时收敛 */
    @Test
    @SuppressWarnings("unchecked")
    void monitorMessageResumesFromLastEventIdAndStopsOnDone() {
        SessionMessage runningMsg = message(2L, 1L, SessionMessageStatusEnum.RUNNING.getCode(), new Date(), new Date());
        Session session = session(1L, SessionStatusEnum.RUNNING.getCode());
        when(sessionMessageMapper.load(2L)).thenReturn(runningMsg);
        when(sessionMapper.load(1L)).thenReturn(session);

        MapRecord<String, Object, Object> doneRec = StreamRecords
                .mapBacked(Map.<Object, Object>of("type", "done", "data", ""))
                .withStreamKey("xxl:ai:chat:result:2")
                .withId(RecordId.of("1735100001001-0"));
        when(streamOperations.read(any(StreamReadOptions.class), any(StreamOffset.class)))
                .thenReturn(List.of(doneRec));

        SseEmitter emitter = mock(SseEmitter.class);
        TestReflectSupport.invoke(sseQueueTool, "monitorMessage", emitter, 2L, "1735100001000-0");

        ArgumentCaptor<StreamOffset<String>> offsetCaptor = ArgumentCaptor.forClass(StreamOffset.class);
        verify(streamOperations).read(any(StreamReadOptions.class), offsetCaptor.capture());
        assertEquals("xxl:ai:chat:result:2", offsetCaptor.getValue().getKey());
        assertEquals(ReadOffset.from("1735100001000-0"), offsetCaptor.getValue().getOffset());
    }

    /* DB 消息已非 running 时直接补发 session + done 并返回 true */
    @Test
    void processIfFinishedReturnsTrueWhenMessageAlreadyTerminal() {
        SessionMessage doneMsg = message(3L, 1L, SessionMessageStatusEnum.SUCCESS.getCode(), new Date(), new Date());
        when(sessionMessageMapper.load(3L)).thenReturn(doneMsg);
        when(sessionMapper.load(1L)).thenReturn(session(1L, SessionStatusEnum.COMPLETED.getCode()));

        Boolean finished = TestReflectSupport.invoke(sseQueueTool, "processIfFinished",
                mock(SseEmitter.class), 3L, new AtomicBoolean(false));
        assertTrue(finished);
        verify(sessionTool, never()).appendErrorEvent(anyLong(), anyLong(), eq(0), anyString());
    }

    /* U1-W03：真失联（超 30min 且无心跳）执行 timeoutProcess 收尾；有心跳长任务不误杀 */
    @Test
    void processIfFinishedTimesOutOnlyWhenStaleAndNotAlive() {
        Date oldTime = new Date(System.currentTimeMillis() - ChatAliveTool.STALE_GENERATION_MILLIS - 5_000L);
        SessionMessage msg = message(4L, 1L, SessionMessageStatusEnum.RUNNING.getCode(), oldTime, oldTime);
        when(sessionMessageMapper.load(4L)).thenReturn(msg);
        when(sessionMapper.load(1L)).thenReturn(session(1L, SessionStatusEnum.RUNNING.getCode()));

        // 有活动心跳：不误杀
        when(chatAliveTool.isAlive(4L)).thenReturn(true);
        Boolean aliveFinished = TestReflectSupport.invoke(sseQueueTool, "processIfFinished",
                mock(SseEmitter.class), 4L, new AtomicBoolean(false));
        assertFalse(aliveFinished);
        verify(sessionTool, never()).appendErrorEvent(anyLong(), anyLong(), eq(0), anyString());

        // 无活动心跳：执行超时收尾
        when(chatAliveTool.isAlive(4L)).thenReturn(false);
        when(sessionTool.appendErrorEvent(eq(1L), eq(4L), eq(0), anyString())).thenReturn(99L);
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            Boolean staleFinished = TestReflectSupport.invoke(sseQueueTool, "processIfFinished",
                    mock(SseEmitter.class), 4L, new AtomicBoolean(false));
            assertTrue(staleFinished);
        }
        verify(sessionTool).finishEventsByMessageIds(List.of(4L), SessionEventStatusEnum.ABORTED.getCode());
        verify(sessionTool).applySessionWatermark(1L, 99L);
        verify(sessionTool).saveMessage(eq(4L), eq(""), anyString(), eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionTool).finishSession(1L, SessionStatusEnum.FAILED);
    }

    /* ARCH-C04：MySQL UTC add_time 比 JVM 早 8h，但 started_at 为当前时刻时不应误判超时 */
    @Test
    @ExpectedDefect(value = "ARCH-C04",
            reason = "ChatSseMessageQueueTool#processIfFinished 使用 JVM 时钟减 MySQL NOW() 写入的 UTC add_time，导致差 8h 瞬间误杀超时")
    void processIfFinishedShouldNotTimeoutWhenAddTimeIsUtcButStartedAtIsFresh() {
        long now = System.currentTimeMillis();
        Date utcAddTime = new Date(now - 8 * 3600 * 1000L);
        Date freshStartedAt = new Date(now - 2_000L);
        SessionMessage msg = message(26L, 1L, SessionMessageStatusEnum.RUNNING.getCode(), utcAddTime, freshStartedAt);
        when(sessionMessageMapper.load(26L)).thenReturn(msg);
        when(chatAliveTool.isAlive(26L)).thenReturn(false);
        lenient().when(sessionMapper.load(1L)).thenReturn(session(1L, SessionStatusEnum.RUNNING.getCode()));

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            Boolean finished = TestReflectSupport.invoke(sseQueueTool, "processIfFinished",
                    mock(SseEmitter.class), 26L, new AtomicBoolean(false));
            assertFalse(finished, "started_at 仅过去 2s，不应因 UTC add_time 差 8h 而误判超时");
            verify(sessionTool, never()).appendErrorEvent(anyLong(), eq(26L), eq(0), anyString());
        }
    }

    private static SessionMessage message(long id, long sessionId, String status, Date addTime, Date startedAt) {
        SessionMessage msg = new SessionMessage();
        msg.setId(id);
        msg.setSessionId(sessionId);
        msg.setStatus(status);
        msg.setContent("");
        msg.setAddTime(addTime);
        msg.setStartedAt(startedAt);
        return msg;
    }

    private static Session session(long id, String status) {
        Session s = new Session();
        s.setId(id);
        s.setStatus(status);
        return s;
    }

}
