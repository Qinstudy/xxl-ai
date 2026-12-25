package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.testsupport.TestReflectSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.RedisStreamCommands;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.PendingMessage;
import org.springframework.data.redis.connection.stream.PendingMessages;
import org.springframework.data.redis.connection.stream.ReadOffset;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StreamOperations;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ChatTaskQueueTool 任务队列与失联回收单元测试（INV-08 / U1-W03）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatTaskQueueToolTest {

    @Mock
    private StringRedisTemplate stringRedisTemplate;
    @Mock
    private StreamOperations<String, Object, Object> streamOperations;
    @Mock
    private ChatAliveTool chatAliveTool;

    private ChatTaskQueueTool taskQueueTool;

    @BeforeEach
    void setUp() {
        taskQueueTool = new ChatTaskQueueTool();
        TestReflectSupport.setField(taskQueueTool, "stringRedisTemplate", stringRedisTemplate);
        TestReflectSupport.setField(taskQueueTool, "chatAliveTool", chatAliveTool);
        lenient().when(stringRedisTemplate.opsForStream()).thenReturn(streamOperations);
    }

    /* 校验详设-01 §6 任务队列关键阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(5000L, (Long) TestReflectSupport.staticField(ChatTaskQueueTool.class, "TASK_STREAM_MAXLEN"));
        assertEquals(5000L, (Long) TestReflectSupport.staticField(ChatTaskQueueTool.class, "READ_BLOCK_MILLIS"));
        assertEquals(60_000L, (Long) TestReflectSupport.staticField(ChatTaskQueueTool.class, "RECLAIM_INTERVAL_MILLIS"));
        assertEquals(Duration.ofMinutes(31), TestReflectSupport.staticField(ChatTaskQueueTool.class, "RECLAIM_IDLE"));
    }

    /* initGroup 幂等：遇到 BUSYGROUP（含嵌套 cause 链）不抛异常 */
    @Test
    void initGroupIgnoresBusyGroupInCauseChain() {
        RuntimeException nested = new RuntimeException("wrapper",
                new IllegalStateException("BUSYGROUP Consumer Group name already exists"));
        when(streamOperations.createGroup("xxl:ai:chat:tasks", ReadOffset.from("0"), "default-group"))
                .thenThrow(nested);

        assertDoesNotThrow(() -> taskQueueTool.initGroup());
        verify(streamOperations).createGroup("xxl:ai:chat:tasks", ReadOffset.from("0"), "default-group");
    }

    /* INV-08：addTask 载荷仅含 4 个基础字段，不含附件路径与图片 Base64 */
    @Test
    @SuppressWarnings("unchecked")
    void addTaskOnlyIncludesFourCoreFieldsWithoutAttachments() {
        taskQueueTool.addTask(2L, 6L, 1L, "你好");

        ArgumentCaptor<MapRecord<String, Object, Object>> recordCaptor = ArgumentCaptor.forClass(MapRecord.class);
        ArgumentCaptor<RedisStreamCommands.XAddOptions> optsCaptor =
                ArgumentCaptor.forClass(RedisStreamCommands.XAddOptions.class);
        verify(streamOperations).add(recordCaptor.capture(), optsCaptor.capture());

        MapRecord<String, Object, Object> record = recordCaptor.getValue();
        assertEquals("xxl:ai:chat:tasks", record.getStream());
        assertEquals(Set.of("msgId", "agentId", "sessionId", "content"), record.getValue().keySet());
        assertEquals("2", record.getValue().get("msgId"));
        assertEquals("6", record.getValue().get("agentId"));
        assertEquals("1", record.getValue().get("sessionId"));
        assertEquals("你好", record.getValue().get("content"));
    }

    /* ackTask 确认指定记录 ID */
    @Test
    void ackTaskAcknowledgesRecordId() {
        RecordId id = RecordId.of("1735100000000-0");
        taskQueueTool.ackTask(id);
        verify(streamOperations).acknowledge("xxl:ai:chat:tasks", "default-group", id);
    }

    /* U1-W03：reclaimTasks 仅认领空闲 >=31min 且无活动心跳的失联任务，跳过有心跳长任务 */
    @Test
    void reclaimTasksSkipsAliveLongRunningTaskAndClaimsStaleOne() {
        RecordId aliveId = RecordId.of("1-0");
        RecordId staleId = RecordId.of("2-0");
        PendingMessage pmAlive = mock(PendingMessage.class);
        PendingMessage pmStale = mock(PendingMessage.class);
        when(pmAlive.getId()).thenReturn(aliveId);
        when(pmStale.getId()).thenReturn(staleId);

        PendingMessages pending = new PendingMessages("default-group", List.of(pmAlive, pmStale));
        Duration minIdle = Duration.ofMinutes(31);
        when(streamOperations.pending(eq("xxl:ai:chat:tasks"), eq("default-group"),
                any(Range.class), anyLong(), eq(minIdle))).thenReturn(pending);

        MapRecord<String, Object, Object> aliveRec = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "101"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(aliveId);
        MapRecord<String, Object, Object> staleRec = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "102"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(staleId);

        when(streamOperations.range("xxl:ai:chat:tasks", Range.closed("1-0", "1-0"))).thenReturn(List.of(aliveRec));
        when(streamOperations.range("xxl:ai:chat:tasks", Range.closed("2-0", "2-0"))).thenReturn(List.of(staleRec));
        when(chatAliveTool.isAlive(101L)).thenReturn(true);
        when(chatAliveTool.isAlive(102L)).thenReturn(false);
        when(streamOperations.claim("xxl:ai:chat:tasks", "default-group", "worker-1", minIdle, staleId))
                .thenReturn(List.of(staleRec));

        List<MapRecord<String, Object, Object>> claimed =
                TestReflectSupport.invoke(taskQueueTool, "reclaimTasks", "worker-1", minIdle);

        assertEquals(1, claimed.size());
        assertEquals(staleId, claimed.get(0).getId());
        verify(streamOperations).claim("xxl:ai:chat:tasks", "default-group", "worker-1", minIdle, staleId);
    }

}
