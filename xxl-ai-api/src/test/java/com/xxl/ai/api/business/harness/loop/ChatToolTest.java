package com.xxl.ai.api.business.harness.loop;

import com.xxl.ai.api.business.agent.model.entity.Agent;
import com.xxl.ai.api.business.chat.service.ChatService;
import com.xxl.ai.api.business.harness.content.AttachmentContentTool;
import com.xxl.ai.api.business.harness.content.ContentTool;
import com.xxl.ai.api.business.harness.model.LlmChatTool;
import com.xxl.ai.api.business.harness.runtime.RuntimePathTool;
import com.xxl.ai.api.business.harness.runtime.RuntimeToolFactory;
import com.xxl.ai.api.business.harness.runtime.SkillShellTracker;
import com.xxl.ai.api.business.harness.session.SessionTool;
import com.xxl.ai.api.business.harness.tool.ToolAssemblyTool;
import com.xxl.ai.api.business.harness.tool.ToolCallEvent;
import com.xxl.ai.api.business.session.constant.SessionEventStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionMessageStatusEnum;
import com.xxl.ai.api.business.session.constant.SessionStatusEnum;
import com.xxl.ai.api.business.session.mapper.SessionMapper;
import com.xxl.ai.api.business.session.mapper.SessionMessageMapper;
import com.xxl.ai.api.business.session.model.entity.Session;
import com.xxl.ai.api.business.session.model.entity.SessionMessage;
import com.xxl.ai.api.business.supplier.enums.ModelTypeEnum;
import com.xxl.ai.api.business.supplier.model.SupplierRuntime;
import com.xxl.ai.api.business.supplier.service.SupplierService;
import com.xxl.ai.api.framework.util.I18nUtil;
import com.xxl.ai.api.testsupport.ExpectedDefect;
import com.xxl.ai.api.testsupport.I18nTestSupport;
import com.xxl.ai.api.testsupport.TestReflectSupport;
import com.xxl.tool.response.Response;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.RecordId;
import org.springframework.data.redis.connection.stream.StreamRecords;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * ChatTool 编排、生命周期与取消/全链路快照单元测试（INV-03 / U1-W01 / U1-W02；ARCH-C04 已于上游 9a9d47e5 修复）
 *
 * @author xxl-ai 2026-12-25
 */
@ExtendWith(MockitoExtension.class)
class ChatToolTest {

    @Mock
    private ChatTaskQueueTool chatTaskQueueTool;
    @Mock
    private ChatSseMessageQueueTool chatSseMessageQueueTool;
    @Mock
    private ChatAliveTool chatAliveTool;
    @Mock
    private ChatService chatService;
    @Mock
    private SessionMapper sessionMapper;
    @Mock
    private SessionMessageMapper sessionMessageMapper;
    @Mock
    private SupplierService supplierService;
    @Mock
    private LlmChatTool llmChatTool;
    @Mock
    private ContentTool contentTool;
    @Mock
    private ToolAssemblyTool toolAssemblyTool;
    @Mock
    private RuntimeToolFactory runtimeToolFactory;
    @Mock
    private RuntimePathTool runtimePathTool;
    @Mock
    private SessionTool sessionTool;

    private ChatTool chatTool;

    @BeforeEach
    void setUp() {
        chatTool = new ChatTool();
        TestReflectSupport.setField(chatTool, "chatTaskQueueTool", chatTaskQueueTool);
        TestReflectSupport.setField(chatTool, "chatSseMessageQueueTool", chatSseMessageQueueTool);
        TestReflectSupport.setField(chatTool, "chatAliveTool", chatAliveTool);
        TestReflectSupport.setField(chatTool, "chatService", chatService);
        TestReflectSupport.setField(chatTool, "sessionMapper", sessionMapper);
        TestReflectSupport.setField(chatTool, "sessionMessageMapper", sessionMessageMapper);
        TestReflectSupport.setField(chatTool, "supplierService", supplierService);
        TestReflectSupport.setField(chatTool, "llmChatTool", llmChatTool);
        TestReflectSupport.setField(chatTool, "contentTool", contentTool);
        TestReflectSupport.setField(chatTool, "toolAssemblyTool", toolAssemblyTool);
        TestReflectSupport.setField(chatTool, "runtimeToolFactory", runtimeToolFactory);
        TestReflectSupport.setField(chatTool, "runtimePathTool", runtimePathTool);
        TestReflectSupport.setField(chatTool, "sessionTool", sessionTool);
        TestReflectSupport.setField(chatTool, "workerCount", 0);
        // 上游 9a9d47e5 起 saveMessage/updateMessageStatus 返回受影响行数 int，须默认返回 1 才继续收尾
        lenient().when(sessionTool.saveMessage(anyLong(), any(), any(), anyString(), any())).thenReturn(1);
        lenient().when(sessionTool.updateMessageStatus(anyLong(), anyString(), any())).thenReturn(1);
    }

    /* 校验详设-01 §6 与详设-02 §5 编排阈值常量 */
    @Test
    void constantsMatchDetailSpec() {
        assertEquals(3000L, (Long) TestReflectSupport.staticField(ChatTool.class, "SNAPSHOT_INTERVAL_MILLIS"));
        assertEquals(5, (Integer) TestReflectSupport.staticField(ChatTool.class, "MAX_CONSECUTIVE_FAILURES"));
        assertEquals(3000L, (Long) TestReflectSupport.staticField(ChatTool.class, "RETRY_DELAY_MILLIS"));
        assertEquals(5000L, (Long) TestReflectSupport.staticField(ChatTool.class, "CANCEL_CHECK_MILLIS"));
        assertEquals(300, (Integer) TestReflectSupport.staticField(ChatTool.class, "TOOL_DEFINITION_TOKENS_ESTIMATE"));
    }

    /* INV-03：启动阶段绝不做全量 running 消息恢复，避免误杀集群兄弟节点在途长任务 */
    @Test
    void inv03_startDoesNotPerformBulkRunningRecovery() {
        try {
            chatTool.start();
            verify(chatSseMessageQueueTool).startup();
            verify(chatTaskQueueTool).initGroup();
            verifyNoInteractions(sessionMessageMapper, sessionTool);
        } finally {
            chatTool.stop();
        }
    }

    /* 上游 9a9d47e5 重构后：submit 仅入队，租约改由 worker handleTask 获取，超时由 DB NOW() 判定（ARCH-C04 已修复） */
    @Test
    void submitEnqueuesTaskWithoutAcquiringWorkerLease() {
        chatTool.submit(26L, 6L, 1L, "hello");

        verify(chatTaskQueueTool).addTask(26L, 6L, 1L, "hello");
        verifyNoInteractions(chatAliveTool);
    }

    /* U1-W02：cancelTask 在无本地 RunContext 时走 DB 置 aborted 并补发 session/done */
    @Test
    void cancelTaskWithoutLocalContextMarksDbAbortedAndEmitsDone() {
        SessionMessage running = new SessionMessage();
        running.setId(2L);
        running.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        SessionMessage done = new SessionMessage();
        done.setId(1L);
        done.setStatus(SessionMessageStatusEnum.COMPLETED.getCode());
        when(sessionMessageMapper.listBySessionId(1L)).thenReturn(List.of(done, running));
        when(chatSseMessageQueueTool.sessionData(1L)).thenReturn("{\"sessionId\":1,\"status\":\"aborted\"}");

        boolean hadLocal = chatTool.cancelTask(1L);

        assertFalse(hadLocal);
        verify(sessionTool).updateMessageStatus(eq(2L), eq(SessionMessageStatusEnum.ABORTED.getCode()), any(Date.class));
        verify(sessionTool).finishSession(1L, SessionStatusEnum.ABORTED);
        verify(chatSseMessageQueueTool).writeMessage(2L, ChatEventEnum.SESSION.getCode(),
                "{\"sessionId\":1,\"status\":\"aborted\"}");
        verify(chatSseMessageQueueTool).writeMessage(2L, ChatEventEnum.DONE.getCode(), "");
    }

    /* U1-W02：checkCancelled 在 DB 状态非 running 时终止本地运行上下文 */
    @Test
    void checkCancelledTerminatesLocalContextWhenDbNoLongerRunning() throws Exception {
        Class<?> rcClass = Class.forName(ChatTool.class.getName() + "$RunContext");
        var ctor = rcClass.getDeclaredConstructor(long.class, Thread.class, AtomicReference.class,
                AtomicBoolean.class, AtomicReference.class);
        ctor.setAccessible(true);

        SkillShellTracker tracker = mock(SkillShellTracker.class);
        AtomicBoolean cancelled = new AtomicBoolean(false);
        Thread targetThread = new Thread(() -> {
            try {
                Thread.sleep(5_000L);
            } catch (InterruptedException ignored) {
                // 预期被中断
            }
        });
        targetThread.start();
        Object ctx = ctor.newInstance(2L, targetThread, new AtomicReference<>(tracker),
                cancelled, new AtomicReference<>());
        Map<Long, Object> runContexts = TestReflectSupport.getField(chatTool, "runContexts");
        runContexts.put(1L, ctx);

        // DB 仍为 running：不中断
        SessionMessage runningMsg = new SessionMessage();
        runningMsg.setStatus(SessionMessageStatusEnum.RUNNING.getCode());
        when(sessionMessageMapper.load(2L)).thenReturn(runningMsg);
        TestReflectSupport.invoke(chatTool, "checkCancelled");
        assertFalse(cancelled.get());

        // DB 已变 aborted：立即中断并回收 shell
        SessionMessage abortedMsg = new SessionMessage();
        abortedMsg.setStatus(SessionMessageStatusEnum.ABORTED.getCode());
        when(sessionMessageMapper.load(2L)).thenReturn(abortedMsg);
        TestReflectSupport.invoke(chatTool, "checkCancelled");
        assertTrue(cancelled.get());
        verify(tracker).cancel();
        targetThread.join(1000L);
    }

    /* handleTask 幂等：bootstrap(msgId<=0) 或 DB 非 running 消息直接 ACK 跳过 */
    @Test
    void handleTaskAcksAndSkipsInvalidOrNonRunningTask() {
        MapRecord<String, Object, Object> bootstrap = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "0"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("1-0"));
        TestReflectSupport.invoke(chatTool, "handleTask", bootstrap);
        verify(chatTaskQueueTool).ackTask(RecordId.of("1-0"));

        MapRecord<String, Object, Object> stale = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "99", "agentId", "6", "sessionId", "1", "content", "hi"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("2-0"));
        SessionMessage done = new SessionMessage();
        done.setStatus(SessionMessageStatusEnum.SUCCESS.getCode());
        when(sessionMessageMapper.load(99L)).thenReturn(done);
        TestReflectSupport.invoke(chatTool, "handleTask", stale);
        verify(chatTaskQueueTool).ackTask(RecordId.of("2-0"));
        verifyNoInteractions(llmChatTool);
    }

    /* U1-W01：多模态 + RAG + Read 工具 + 思考 + 最终正文全链路快照与结果流事件序 */
    @Test
    void u1_w01_handleTaskFullChainSnapshotsAndResultStreamOrder() throws Exception {
        prepareLlmDependencies(2L, 6L, 1L);
        List<String> emittedTypes = new ArrayList<>();
        doAnswer(inv -> {
            emittedTypes.add(inv.getArgument(1));
            return null;
        }).when(chatSseMessageQueueTool).writeMessage(eq(2L), anyString(), anyString());
        when(chatSseMessageQueueTool.sessionData(1L)).thenReturn("{\"sessionId\":1,\"status\":\"completed\"}");

        when(llmChatTool.chat(any(), any())).thenAnswer(inv -> {
            LlmChatTool.ChatCallbacks cb = inv.getArgument(1);
            ToolCallEvent ragStart = new ToolCallEvent("rag-1", "KnowledgeRetrieval",
                    ToolCallEvent.STATUS_RUNNING, ToolCallEvent.SOURCE_RAG, "E2E知识库", "{}", null, null, 0L);
            ToolCallEvent ragEnd = new ToolCallEvent("rag-1", "KnowledgeRetrieval",
                    ToolCallEvent.STATUS_SUCCESS, ToolCallEvent.SOURCE_RAG, "E2E知识库", "{}", "命中1段", "[]", 48L);
            ToolCallEvent readStart = new ToolCallEvent("tc_1", "Read",
                    ToolCallEvent.STATUS_RUNNING, ToolCallEvent.SOURCE_BUILTIN, "Read", "{}", null, null, 0L);
            ToolCallEvent readEnd = new ToolCallEvent("tc_1", "Read",
                    ToolCallEvent.STATUS_SUCCESS, ToolCallEvent.SOURCE_BUILTIN, "Read", "{}", "port=8080", null, 12L);

            // 步骤 1：RAG -> 思考 -> Read 工具
            cb.onToolCall().onToolCall(ragStart);
            cb.onToolCall().onToolCall(ragEnd);
            cb.onThinking().accept("先读取 demo.txt...");
            cb.onToolCall().onToolCall(readStart);
            cb.onToolCall().onToolCall(readEnd);
            cb.onModelStep().onStepEnd(new com.xxl.ai.api.business.harness.model.ModelStepListener.ModelStep(
                    "先读取 demo.txt...", "中间过程正文", List.of(), "TOOL_CALL", "{}", 100L));

            // 步骤 2：最终正文
            cb.onModelStep().onStepStart();
            cb.onContent().accept("截图显示服务未启动，demo.txt 中端口为 8080。");
            cb.onModelStep().onStepEnd(new com.xxl.ai.api.business.harness.model.ModelStepListener.ModelStep(
                    "", "截图显示服务未启动，demo.txt 中端口为 8080。", List.of(), "COMPLETED", "{}", 80L));
            return new LlmChatTool.ChatText("截图显示服务未启动，demo.txt 中端口为 8080。", "先读取 demo.txt...", false, "{}", 2);
        });

        MapRecord<String, Object, Object> task = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "2", "agentId", "6", "sessionId", "1", "content", "分析截图"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("10-0"));

        TestReflectSupport.invoke(chatTool, "handleTask", task);

        verify(chatAliveTool).acquire(eq(2L), anyString());
        verify(chatAliveTool).release(eq(2L), anyString());
        assertEquals(List.of("tool", "tool", "thinking", "tool", "tool", "message", "session", "done"), emittedTypes);
        // 最终消息正文仅取最后一个模型步骤正文，不含步骤 1 中间过程正文
        verify(sessionTool).saveMessage(eq(2L), eq("截图显示服务未启动，demo.txt 中端口为 8080。"),
                eq(null), eq(SessionMessageStatusEnum.SUCCESS.getCode()), any(Date.class));
        verify(sessionTool).finishSession(1L, SessionStatusEnum.COMPLETED);
        verify(chatTaskQueueTool).ackTask(RecordId.of("10-0"));
    }

    /* U2-W01 / ARCH-C07：RagTraceAdvisor 先于 ModelRequestAdvisor 打开 Step 1 导致 step=1 冻结空 requestTrace */
    @Test
    @ExpectedDefect(value = "ARCH-C07",
            reason = "RagTraceAdvisor 先于 ModelRequestAdvisor 触发 onToolCall 打开 Step 1，冻结了空 requestTrace；随后 ModelRequestAdvisor 写入的 Req1 延迟落到 Step 2，导致 step=1 缺失 llm_data.request 且后续步骤错位")
    void u2_w01_step1ShouldCaptureModelRequestTraceWhenRagOpensStepFirst() throws Exception {
        prepareLlmDependencies(2L, 6L, 1L);
        when(chatSseMessageQueueTool.sessionData(1L)).thenReturn("{\"sessionId\":1,\"status\":\"completed\"}");
        when(llmChatTool.chat(any(), any())).thenAnswer(inv -> {
            LlmChatTool.ChatCallbacks cb = inv.getArgument(1);
            ToolCallEvent ragStart = new ToolCallEvent("rag-1", "KnowledgeRetrieval",
                    ToolCallEvent.STATUS_RUNNING, ToolCallEvent.SOURCE_RAG, "KB", "{}", null, null, 0L);
            ToolCallEvent ragEnd = new ToolCallEvent("rag-1", "KnowledgeRetrieval",
                    ToolCallEvent.STATUS_SUCCESS, ToolCallEvent.SOURCE_RAG, "KB", "{}", "hit", "[]", 20L);
            // 真实洋葱链顺序：RagTraceAdvisor#before 先触发 onToolCall 开启 Step 1，随后 ModelRequestAdvisor 才回调 onModelRequest
            cb.onToolCall().onToolCall(ragStart);
            cb.onToolCall().onToolCall(ragEnd);
            cb.onModelStep().onModelRequest(List.of(
                    new com.xxl.ai.api.business.harness.model.ModelStepListener.ModelRequestMessage("user", "req1")));
            cb.onContent().accept("ok");
            cb.onModelStep().onStepEnd(new com.xxl.ai.api.business.harness.model.ModelStepListener.ModelStep(
                    "", "ok", List.of(), "COMPLETED", "{}", 50L));
            return new LlmChatTool.ChatText("ok", "", false, "{}", 1);
        });

        MapRecord<String, Object, Object> task = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "2", "agentId", "6", "sessionId", "1", "content", "hi"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("11-0"));
        TestReflectSupport.invoke(chatTool, "handleTask", task);

        ArgumentCaptor<String> llmDataCaptor = ArgumentCaptor.forClass(String.class);
        verify(sessionTool).finishModelEvent(eq(10L), llmDataCaptor.capture(), any(), anyLong(), anyString());
        assertTrue(llmDataCaptor.getValue().contains("\"request\""),
                "step=1 的 llm_data 必须包含 request 快照，实际=" + llmDataCaptor.getValue());
    }

    /* U2-W02：truncated 收敛（0 次重试、写 notice、消息置 TRUNCATED、会话置 COMPLETED） */
    @Test
    void u2_w02_handleTaskSavesTruncatedMessageWithoutRetry() throws Exception {
        prepareLlmDependencies(2L, 6L, 1L);
        when(chatSseMessageQueueTool.sessionData(1L)).thenReturn("{\"sessionId\":1,\"status\":\"completed\"}");
        when(sessionTool.appendNoticeEvent(eq(1L), eq(2L), anyInt(), anyString())).thenReturn(77L);
        when(llmChatTool.chat(any(), any())).thenAnswer(inv -> {
            LlmChatTool.ChatCallbacks cb = inv.getArgument(1);
            cb.onModelStep().onStepStart();
            cb.onContent().accept("半截输出");
            cb.onModelStep().onStepEnd(new com.xxl.ai.api.business.harness.model.ModelStepListener.ModelStep(
                    "", "半截输出", List.of(), null, null, 30L));
            return new LlmChatTool.ChatText("半截输出", "", true, null, 1);
        });

        MapRecord<String, Object, Object> task = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "2", "agentId", "6", "sessionId", "1", "content", "hi"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("12-0"));
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            TestReflectSupport.invoke(chatTool, "handleTask", task);
        }

        verify(llmChatTool, org.mockito.Mockito.times(1)).chat(any(), any());
        verify(sessionTool).appendNoticeEvent(eq(1L), eq(2L), eq(1), eq("chat_truncated_notice"));
        verify(sessionTool).saveMessage(eq(2L), eq("半截输出"), eq("chat_truncated_notice"),
                eq(SessionMessageStatusEnum.TRUNCATED.getCode()), any(Date.class));
        verify(sessionTool).finishSession(1L, SessionStatusEnum.COMPLETED);
    }

    /* U2-W02：连续失败 5 次写 4 次 retry 事件 + 1 次 error 事件，消息置 ERROR、会话置 FAILED */
    @Test
    void u2_w02_handleTaskRetriesFiveTimesThenFails() throws Exception {
        prepareLlmDependencies(2L, 6L, 1L);
        when(chatSseMessageQueueTool.sessionData(1L)).thenReturn("{\"sessionId\":1,\"status\":\"failed\"}");
        when(sessionTool.appendRetryEvent(eq(1L), eq(2L), anyInt(), anyString())).thenReturn(50L);
        when(sessionTool.appendErrorEvent(eq(1L), eq(2L), anyInt(), anyString())).thenReturn(60L);
        when(llmChatTool.chat(any(), any())).thenThrow(new IllegalStateException("502 Bad Gateway"));

        MapRecord<String, Object, Object> task = StreamRecords
                .mapBacked(Map.<Object, Object>of("msgId", "2", "agentId", "6", "sessionId", "1", "content", "hi"))
                .withStreamKey("xxl:ai:chat:tasks")
                .withId(RecordId.of("13-0"));
        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            TestReflectSupport.invoke(chatTool, "handleTask", task);
        }

        verify(llmChatTool, org.mockito.Mockito.times(5)).chat(any(), any());
        verify(sessionTool, org.mockito.Mockito.times(4)).appendRetryEvent(eq(1L), eq(2L), anyInt(), anyString());
        ArgumentCaptor<String> errCap = ArgumentCaptor.forClass(String.class);
        verify(sessionTool).appendErrorEvent(eq(1L), eq(2L), anyInt(), errCap.capture());
        assertTrue(errCap.getValue().startsWith("final[5]:") && errCap.getValue().contains("502 Bad Gateway"),
                "实际错误文案=" + errCap.getValue());
        verify(sessionTool).saveMessage(eq(2L), eq(""), eq(errCap.getValue()),
                eq(SessionMessageStatusEnum.ERROR.getCode()), any(Date.class));
        verify(sessionTool).finishSession(1L, SessionStatusEnum.FAILED);
        verify(chatTaskQueueTool).ackTask(RecordId.of("13-0"));
    }

    /* estimateTokens 与 describeFailure 纯计算分支校验 */
    @Test
    void estimateTokensAndDescribeFailureBehaveAsExpected() {
        assertEquals(0, (Integer) TestReflectSupport.invoke(chatTool, "estimateTokens", (Object) null));
        assertEquals(0, (Integer) TestReflectSupport.invoke(chatTool, "estimateTokens", ""));
        // 2 个中文(2) + 4 个英文(1) = 3
        assertEquals(3, (Integer) TestReflectSupport.invoke(chatTool, "estimateTokens", "你好abcd"));

        Agent agent = new Agent();
        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setSupplierName("Zhipu");
        runtime.setModelName("glm-5");

        try (MockedStatic<I18nUtil> ignored = I18nTestSupport.mockEcho()) {
            String apiKeyMsg = TestReflectSupport.invoke(chatTool, "describeFailure",
                    agent, runtime, new RuntimeException("Invalid API key provided"));
            assertEquals("apikey-missing[Zhipu/glm-5]", apiKeyMsg);

            String callFailMsg = TestReflectSupport.invoke(chatTool, "describeFailure",
                    agent, runtime, new RuntimeException("Stream failed", new java.io.IOException("reset by peer")));
            assertTrue(callFailMsg.contains("glm-5/Zhipu"));
            assertTrue(callFailMsg.contains("reset by peer"));
        }
    }

    private void prepareLlmDependencies(long msgId, long agentId, long sessionId) {
        SessionMessage assistant = new SessionMessage();
        assistant.setId(msgId);
        assistant.setSessionId(sessionId);
        assistant.setParentMessageId(1L);
        assistant.setStatus(SessionMessageStatusEnum.RUNNING.getCode());

        SessionMessage user = new SessionMessage();
        user.setId(1L);
        user.setContent("分析截图");

        Session session = new Session();
        session.setId(sessionId);
        session.setVisitorId("v1");

        Agent agent = new Agent();
        agent.setId(agentId);
        agent.setSpaceId(1L);
        agent.setModelSupplierId(2L);
        agent.setModelId(3L);

        SupplierRuntime runtime = new SupplierRuntime();
        runtime.setSupplierId(2L);
        runtime.setModelName("glm-5.3-flash");
        runtime.setModelType(ModelTypeEnum.CHAT.getCode());
        runtime.setContextWindow(128000);

        when(sessionMessageMapper.load(msgId)).thenReturn(assistant);
        when(sessionMessageMapper.load(1L)).thenReturn(user);
        when(sessionMapper.load(sessionId)).thenReturn(session);
        when(chatService.requireReadyAgentById(agentId)).thenReturn(agent);
        when(supplierService.loadRuntime(1L, 2L, 3L)).thenReturn(Response.ofSuccess(runtime));
        when(runtimePathTool.workspace(1L, agentId, "v1")).thenReturn(Path.of("ws"));
        when(contentTool.buildUserPrompt(anyString(), any(), any(), eq(false)))
                .thenReturn(new AttachmentContentTool.AttachmentPrompt("分析截图", List.of()));
        when(contentTool.loadHistory(sessionId, msgId, Path.of("ws"), false))
                .thenReturn(new ContentTool.History(List.of()));
        when(contentTool.buildSystemPrompt(agent, session)).thenReturn("sys");
        when(runtimeToolFactory.newShellTracker(agent, "v1")).thenReturn(mock(SkillShellTracker.class));
        when(toolAssemblyTool.build(eq(agent), any(), eq("v1"))).thenReturn(List.of());
        when(contentTool.buildRagAdvisors(eq(agent), any())).thenReturn(new ContentTool.Advisors(List.of(), List.of()));
        lenient().when(sessionTool.startModelEvent(anyLong(), anyLong(), anyInt(), anyString())).thenReturn(10L);
        lenient().when(sessionTool.startToolEvent(anyLong(), anyLong(), anyInt(), any())).thenReturn(20L);
    }

}
