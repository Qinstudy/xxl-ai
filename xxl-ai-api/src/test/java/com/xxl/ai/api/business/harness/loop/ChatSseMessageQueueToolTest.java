package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.business.harness.session.SessionTool;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.data.redis.connection.stream.StreamOffset;
import org.springframework.data.redis.connection.stream.StreamReadOptions;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StreamOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.util.ReflectionTestUtils;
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
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatSseMessageQueueTool 超时判定委托、结果流续期与 SSE 续传单元测试（ARCH-C04 已于上游 9a9d47e5 修复）
 *
 * @author xxl-ai 2026-12-27
 */
public class ChatSseMessageQueueToolTest {

    private ChatSseMessageQueueTool queueTool;
    private StringRedisTemplate stringRedisTemplate;
    private StreamOperations<String, Object, Object> streamOperations;
    private SessionMessageMapper sessionMessageMapper;
    private SessionMapper sessionMapper;
    private ChatAliveTool chatAliveTool;
    private SessionTool sessionTool;
    private SseEmitter emitter;
    private AtomicBoolean cancelled;
    private MockedStatic<I18nUtil> i18n;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        i18n = mockStatic(I18nUtil.class);
        i18n.when(() -> I18nUtil.getString(anyString())).thenReturn("notice");
        queueTool = new ChatSseMessageQueueTool();
        stringRedisTemplate = mock(StringRedisTemplate.class);
        streamOperations = mock(StreamOperations.class);
        sessionMessageMapper = mock(SessionMessageMapper.class);
        sessionMapper = mock(SessionMapper.class);
        chatAliveTool = mock(ChatAliveTool.class);
        sessionTool = mock(SessionTool.class);
        ReflectionTestUtils.setField(queueTool, "stringRedisTemplate", stringRedisTemplate);
        ReflectionTestUtils.setField(queueTool, "sessionMessageMapper", sessionMessageMapper);
        ReflectionTestUtils.setField(queueTool, "sessionMapper", sessionMapper);
        ReflectionTestUtils.setField(queueTool, "chatAliveTool", chatAliveTool);
        ReflectionTestUtils.setField(queueTool, "sessionTool", sessionTool);
        ReflectionTestUtils.setField(queueTool, "streamTimeout", 180_000L);
        ReflectionTestUtils.setField(queueTool, "resultTtlSeconds", 600L);
        ReflectionTestUtils.setField(queueTool, "sseMax", 64);
        lenient().when(stringRedisTemplate.opsForStream()).thenReturn(streamOperations);
        emitter = mock(SseEmitter.class);
        cancelled = new AtomicBoolean(false);
    }

    @AfterEach
    void tearDown() {
        i18n.close();
    }

    @Test
    void aliveLeaseSkipsTimeoutCheck() {
        SessionMessage msg = runningMessage(1L);
        when(sessionMessageMapper.load(1L)).thenReturn(msg);
        when(chatAliveTool.isAlive(1L)).thenReturn(true);

        assertFalse(queueTool.processIfFinished(emitter, 1L, cancelled));
        verify(sessionTool, never()).isStale(anyLong(), anyLong());
        verify(sessionTool, never()).timeoutIfStale(eq(msg), anyLong(), anyString());
    }

    @Test
    void freshMessageSkipsTimeoutSettlement() {
        SessionMessage msg = runningMessage(2L);
        when(sessionMessageMapper.load(2L)).thenReturn(msg);
        when(chatAliveTool.isAlive(2L)).thenReturn(false);
        when(sessionTool.isStale(eq(2L), eq(1800L))).thenReturn(false);

        assertFalse(queueTool.processIfFinished(emitter, 2L, cancelled));
        verify(sessionTool, never()).timeoutIfStale(eq(msg), eq(1800L), anyString());
    }

    @Test
    void staleMessageWithoutLeaseTriggersSettlement() {
        SessionMessage msg = runningMessage(3L);
        when(sessionMessageMapper.load(3L)).thenReturn(msg);
        when(chatAliveTool.isAlive(3L)).thenReturn(false);
        when(sessionTool.isStale(eq(3L), eq(1800L))).thenReturn(true);
        when(sessionTool.timeoutIfStale(eq(msg), eq(1800L), anyString())).thenReturn(true);

        assertTrue(queueTool.processIfFinished(emitter, 3L, cancelled));
        verify(sessionTool).timeoutIfStale(eq(msg), eq(1800L), anyString());
    }

    @Test
    void settlementLoseRaceKeepsConnectionOpen() {
        SessionMessage msg = runningMessage(4L);
        when(sessionMessageMapper.load(4L)).thenReturn(msg);
        when(chatAliveTool.isAlive(4L)).thenReturn(false);
        when(sessionTool.isStale(eq(4L), eq(1800L))).thenReturn(true);
        when(sessionTool.timeoutIfStale(eq(msg), eq(1800L), anyString())).thenReturn(false);

        assertFalse(queueTool.processIfFinished(emitter, 4L, cancelled));
    }

    @Test
    void terminalMessageSkipsTimeoutCheck() {
        SessionMessage msg = runningMessage(5L);
        msg.setStatus(SessionMessageStatusEnum.SUCCESS.getCode());
        when(sessionMessageMapper.load(5L)).thenReturn(msg);

        assertTrue(queueTool.processIfFinished(emitter, 5L, cancelled));
        verify(chatAliveTool, never()).isAlive(5L);
    }

    /* 校验详设-01 §6 结果流读取阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(5000L, (Long) TestReflectSupport.staticField(ChatSseMessageQueueTool.class, "READ_BLOCK_MILLIS"));
        assertEquals(50L, (Long) TestReflectSupport.staticField(ChatSseMessageQueueTool.class, "READ_BATCH_SIZE"));
    }

    /* 非终态写入按半 TTL(300s) 节流续期；终态(done/error)重设 TTL 并清理本地续期缓存 */
    @Test
    void writeMessageThrottlesExpireOnNonTerminalAndClearsOnTerminal() {
        queueTool.writeMessage(10L, ChatEventEnum.MESSAGE.getCode(), "hi");
        queueTool.writeMessage(10L, ChatEventEnum.MESSAGE.getCode(), "!");
        verify(stringRedisTemplate, times(1)).expire("xxl:ai:chat:result:10", Duration.ofSeconds(600));

        queueTool.writeMessage(10L, ChatEventEnum.DONE.getCode(), "");
        verify(stringRedisTemplate, times(2)).expire("xxl:ai:chat:result:10", Duration.ofSeconds(600));
        Map<Long, Long> expireAt = TestReflectSupport.getField(queueTool, "resultExpireAt");
        assertFalse(expireAt.containsKey(10L));
    }

    /* 写入前临时清除线程中断标志，完成后恢复；写入中因中断异常则静默跳过 */
    @Test
    void writeMessagePreservesInterruptFlagAndSwallowsInterruptedWriteFailure() {
        try {
            Thread.currentThread().interrupt();
            queueTool.writeMessage(20L, ChatEventEnum.MESSAGE.getCode(), "ok");
            assertTrue(Thread.currentThread().isInterrupted(), "返回后必须恢复线程中断标志");
            verify(streamOperations, times(1)).add(any(MapRecord.class));

            when(streamOperations.add(any(MapRecord.class))).thenThrow(new RuntimeException("interrupted"));
            assertDoesNotThrow(() -> queueTool.writeMessage(20L, ChatEventEnum.MESSAGE.getCode(), "skip"));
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
        SessionMessage runningMsg = runningMessage(2L);
        runningMsg.setSessionId(1L);
        Session session = new Session();
        session.setId(1L);
        session.setStatus(SessionStatusEnum.RUNNING.getCode());
        when(sessionMessageMapper.load(2L)).thenReturn(runningMsg);
        when(sessionMapper.load(1L)).thenReturn(session);
        when(chatAliveTool.isAlive(2L)).thenReturn(true);

        MapRecord<String, Object, Object> doneRec = StreamRecords
                .mapBacked(Map.<Object, Object>of("type", "done", "data", ""))
                .withStreamKey("xxl:ai:chat:result:2")
                .withId(RecordId.of("1735100001001-0"));
        when(streamOperations.read(any(StreamReadOptions.class), any(StreamOffset.class)))
                .thenReturn(List.of(doneRec));

        TestReflectSupport.invoke(queueTool, "monitorMessage", emitter, 2L, "1735100001000-0");

        ArgumentCaptor<StreamOffset<String>> offsetCaptor = ArgumentCaptor.forClass(StreamOffset.class);
        verify(streamOperations).read(any(StreamReadOptions.class), offsetCaptor.capture());
        assertEquals("xxl:ai:chat:result:2", offsetCaptor.getValue().getKey());
        assertEquals(ReadOffset.from("1735100001000-0"), offsetCaptor.getValue().getOffset());
    }

    private static SessionMessage runningMessage(long id) {
        SessionMessage msg = new SessionMessage();
        msg.setId(id);
        msg.setSessionId(100L);
        msg.setRole("assistant");
        msg.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        msg.setContent("");
        msg.setAddTime(new Date());
        return msg;
    }

}
