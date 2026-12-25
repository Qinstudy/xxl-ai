# XXL-AI-Cloud 全模块单元测试指南与缺陷分析报告

- **分支 / 基线**：`docs/xxl-ai-desk-requirements`（`XXL-AI Cloud v2.1.1-SNAPSHOT`，源码基准 `71aa7ab8`）
- **整理日期**：`2026-12-25`
- **关联蓝图**：[XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md) · [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md) · [详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md) · [详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)
- **桌面端对标**：[XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](../desk/XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)
- **实施原则**：生产代码严格零改动（`xxl-ai-api/src/main`、`pom.xml`、`xxl-ai-api/pom.xml` 零修改）+ 纯离线 JUnit 5 / Mockito / Standalone MockMvc + 零新增 `pom.xml` 依赖 + `@ExpectedDefect` 锁定正确行为
- **当前实测进度（Phase 1–2 完成）**：**26 个测试类全部通过 —— 117 passed | 8 expected defect（共 125 用例，`Failures: 0, Errors: 0, Skipped: 0`，总耗时 `01:17 min`）**（Phase 1 已提交 `a6cdea53`：`70` 用例；Phase 2 新增 `13` 个测试类并扩写 `LlmModelFactoryTest` / `ChatToolTest`：净增 `55` 用例；本分支保持生产代码零改动，不修改既有待办清单与设计文档）。

---

## 一、背景、基础设施与快速命令

### 1.1 已落地测试基础设施（Phase 1）

```text
xxl-ai-api/src/test/java/com/xxl/ai/api/
├── testsupport/
│   ├── ExpectedDefect.java              # 预期缺陷锁定注解（对标 Vitest it.fails()）
│   ├── ExpectedDefectExtension.java     # 仅放行 AssertionError；未失败时主动报错提醒升级回归用例
│   ├── I18nTestSupport.java             # Mockito.mockStatic(I18nUtil.class) 统一离线桩
│   └── TestReflectSupport.java          # ReflectionTestUtils 封装（@Resource/@Value 注入、私有调用、常量读取）
├── architecture/
│   └── CloudArchitectureInvariantTest.java   # 架构不变式静态扫描与反射守卫（INV-01/04/05/07/10）
└── business/
    ├── harness/
    │   ├── loop/
    │   │   ├── ChatAliveToolTest.java
    │   │   ├── ChatEventCodecTest.java
    │   │   ├── ChatTaskQueueToolTest.java
    │   │   ├── ChatSseMessageQueueToolTest.java
    │   │   └── ChatToolTest.java
    │   ├── model/
    │   │   └── LlmModelFactoryTest.java      # 既有基线单测
    │   └── session/
    │       └── SessionToolTest.java
    ├── chat/
    │   ├── controller/ChatSessionControllerTest.java
    │   ├── model/adaptor/ChatSessionAdaptorTest.java
    │   └── service/impl/ChatServiceImplTest.java
    └── session/
        ├── constant/SessionStatusEnumsTest.java
        └── service/impl/SessionServiceImplTest.java
```

### 1.2 统一执行命令（Windows PowerShell 5.1）

> PowerShell 5.1 下 Maven `-D` 属性必须加双引号。两个历史集成测试（`LoginControllerTest`、`RedisCacheUtilTest`）依赖运行中服务与 Redis，默认排除，不做改动。

```powershell
# 运行 xxl-ai-api 全部离线单元测试
mvn -pl xxl-ai-api test "-Dmaven.test.skip=false" "-Dtest=!LoginControllerTest,!RedisCacheUtilTest"
```

### 1.3 `@ExpectedDefect` 缺陷锁定范式

```java
@Test
@ExpectedDefect(value = "ARCH-C04",
        reason = "ChatSseMessageQueueTool#processIfFinished 使用 JVM 时钟减 MySQL NOW() 写入的 UTC add_time，导致差 8h 瞬间误杀超时")
void processIfFinishedShouldNotTimeoutWhenAddTimeIsUtcButStartedAtIsFresh() {
    // 严格断言修复后应满足的正确行为
    assertFalse(finished);
}
```

- 缺陷仍存在 → 命中目标 `AssertionError`，`ExpectedDefectExtension` 放行并打印 `[EXPECTED-DEFECT] <ID>: ...` 日志；
- 抛出非断言异常（如 `NullPointerException` / Mock 错配）→ 原样抛出，杜绝假绿；
- 缺陷已修复（不再抛 `AssertionError`）→ `afterTestExecution` 主动报错提醒移除 `@ExpectedDefect`，无缝升级为永久回归测试。

---

## 二、Phase 1 测试矩阵（对齐 `详设-01` 后端）

| 测试类 | 对应源码 / 不变式 / 推演用例 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `CloudArchitectureInvariantTest` | `INV-01 / 04 / 05 / 07 / 10` · `SessionMetrics` | `harness` 零 Controller、`business` 零直连底层 SDK/无运行时子包、`ContentTool` 无 `SessionEventMapper`、前端零 `MessagePart` 且复用 `turnSteps`/`stepView`/`useToolView`、RedisSearch `db 0`、`XxlRoleEnum` 菜单纯枚举、前后端 SSE 10 事件 1:1、`SessionMetrics` 精确 10 字段不含 `reasoningTokens` | 8 | 8 | 0 |
| `ChatAliveToolTest` | `harness/loop/ChatAliveTool` | 心跳阈值常量、`markAlive` 900s TTL、`touchAlive` 60s 节流、`isAlive` Redis 异常按活跃防误杀、`clearAlive` 清理与异常容错 | 6 | 6 | 0 |
| `ChatEventCodecTest` | `harness/loop/ChatEventCodec` · `ChatEventEnum` | 10 种 SSE 事件枚举、`buildRequestTrace`、`modelLlmData` 损坏 JSON 兜底、`modelResponse` blocks 顺序、`tool/thinking/notice` 负载字段契约 | 5 | 5 | 0 |
| `ChatTaskQueueToolTest` | `harness/loop/ChatTaskQueueTool` · `INV-08` · `U1-W03` | 队列阈值常量、`initGroup` `BUSYGROUP` cause 链幂等、`addTask` 仅含 4 基础字段（禁附件/Base64）、`ackTask`、`reclaimTasks` 跳过有心跳长任务并仅认领失联记录 | 5 | 5 | 0 |
| `ChatSseMessageQueueToolTest` | `harness/loop/ChatSseMessageQueueTool` · `U1-W02` · `U1-W03` | 读取阈值常量、半 TTL(300s) 节流与终态清心跳、线程中断标志恢复与失败静默跳过、带 `lastEventId` 续传、已终态直返、真失联超时收尾 vs 有心跳不误杀、**锁定 `ARCH-C04`** | 7 | 6 | 1 |
| `ChatToolTest` | `harness/loop/ChatTool` · `INV-03` · `U1-W01/W02` · `U2-W01/W02` | 编排阈值常量、`start()` 不做全量恢复、`submit()` **锁定 `ARCH-C04`**、`cancelTask` 无本地上下文 DB 兜底、`checkCancelled` 跨节点感知、幂等 ACK 跳过、`U1-W01` 全链路快照与事件序、`U2-W01` **锁定 `ARCH-C07`**、`U2-W02` `truncated` 零重试与 5 次失败重试、`estimateTokens` / `describeFailure` | 11 | 9 | 2 |
| `LlmModelFactoryTest` | `harness/model/LlmModelFactory` | 既有指纹用例 + 分段超时常量（1m/5m/10m）、`{session}` 占位替换与缓存复用/隔离、指纹变化重建、`streamUsage=true`、Embedding 每次新建 | 6 | 6 | 0 |
| `SessionToolTest` | `harness/session/SessionTool` · `SessionMetrics` · `SessionContext` | 非法 JSON 回退与负数归零、`turns/window/breakdown` 写入、`applySessionModelEvent` 绝不按 `lastEventId` 跳过模型统计、`tool/watermark` 幂等推进、`finishSession` 不覆盖已终止态、`ensureSession` 跳过 `running` 与轻量列重建 | 6 | 6 | 0 |
| `SessionStatusEnumsTest` | `business/session/constant/*` | 会话 5 态（无 `waiting-confirm`）、消息 6 态、事件类型 5 类、事件状态 4 态、角色常量 | 1 | 1 | 0 |
| `ChatServiceImplTest` | `business/chat/service/impl/ChatServiceImpl` · `INV-02` | `load` 校验、`send` 解耦入队与提交失败回填、`resume`/`stop` 校验与透传、**锁定 `ARCH-C05`**（`send` 跨访客校验缺失） | 5 | 4 | 1 |
| `ChatSessionControllerTest` | `ChatSessionController` · `ChatController` · `VisitorController` · `VisitorServiceImpl` · `U1-W01` | `detail` 防缓存头、`msgList`/`msgEvents` 按需加载、CRUD 透传、`ChatController` SSE 禁用缓冲头、访客 UUID 签发与注册、**锁定 `ARCH-C05`**（6 个公开接口缺失 `visitorId`） | 6 | 5 | 1 |
| `ChatSessionAdaptorTest` | `business/chat/model/adaptor/ChatSessionAdaptor` | 空值容错、会话/消息（`endedAt=null`）/事件字段映射与附件解析 | 2 | 2 | 0 |
| `SessionServiceImplTest` | `SessionServiceImpl` · `SessionController` | `create` 默认窗口、`rename` 长度校验、`openRound` 自动标题与双占位、管理端批量删除顺序与跨空间拦截、`conversation` 不查事件表、`deleteMsg` 级联助手回复、**锁定 `DEFECT-C02`**、`fail`/`purgeByAgentIds`、`SessionController` 空间校验拦截 | 8 | 7 | 1 |
| **合计（Phase 1）** | **13 个测试类（12 新增 + 1 既有）** | — | **70** | **65** | **5** |

---

## 三、Phase 2 测试矩阵（对齐 `详设-02` 后端：Harness 核心组件、模型流与工作区沙箱）

| 测试类 | 对应源码 / 不变式 / 推演用例 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `ChatFinishReasonEnumTest` | `harness/model/ChatFinishReasonEnum` | 6 态真值表（`failure`/`terminal`）、`of(null)` 映射、`isFailure` 覆盖 `FILTERED` 与原始 `error`/`FAILED` | 2 | 2 | 0 |
| `ModelRequestAdvisorTest` | `harness/model/ModelRequestAdvisor` · `INV-08` | 顺序 `LOWEST_PRECEDENCE - 1`、`system/user/assistant([toolCall])/tool` 文本快照、过滤图片 Base64、不篡改请求、空参容错 | 3 | 3 | 0 |
| `LlmChatToolTest` | `harness/model/LlmChatTool` · `U2-W02` · `INV-06` | `buildMessages` 角色与助手去图、`computeReasoningDelta`、`buildUsage` 扣缓存读写、流尾异常忽略、已出正文断流 `truncated`、无正文/前置输出后 `FILTERED` 抛异常回调 `onStepError`、尾随 usage-only 归并 | 6 | 6 | 0 |
| `SupplierApiToolTest` | `harness/model/SupplierApiTool` | 本地回环 `HttpServer`：`/models` 200 携 Bearer 跳 `{session}`、401/403 不回退、404 回退 `/chat/completions`、不可达端口、`listModels` 过滤与异常、**锁定 `DEFECT-C04`** | 6 | 5 | 1 |
| `AttachmentContentToolTest` | `harness/content/AttachmentContentTool` · `U2-W03` | 10MB 阈值、多模态内联 `Media` 不附路径块、非多模态/非图片/超 10MB/缺失/越界/软链逃逸回退、正文手写路径不自动识别 | 4 | 4 | 0 |
| `ContentToolTest` | `harness/content/ContentTool` · `INV-04` | `loadHistory` 升序/跳 `running`/空助手补说明/助手去图/去重复末尾提问、记忆合并与异常降级、权限 `0/1/2` 与 `xxl-ai-desk-file://` 前缀、RAG 跨空间跳过与单库异常降级 | 3 | 3 | 0 |
| `ToolAssemblyToolTest` | `ToolAssemblyTool` · `BuiltinToolCatalog` | 内置工具目录精确 4 项 `Read/Write/Edit/Bash`、`source` 归属标记、无技能不注册空绑定 | 2 | 2 | 0 |
| `ToolTraceCallbackTest` | `harness/tool/ToolTraceCallback` | `4000/200_000` 阈值、`running -> success/error`、MCP `服务 · 工具` label、JSON 详情与超长截断 | 4 | 4 | 0 |
| `RuntimePathToolTest` | `harness/runtime/RuntimePathTool` | 空间与工作区路径拼装、`sanitizeVisitorId` 净化/兜底 `anonymous`/64 字符截断 | 2 | 2 | 0 |
| `RuntimeToolFactoryTest` | `RuntimeToolFactory` · `FileTerminalTools` · `SkillShellTracker` · `ResourcePermissionEnum` · `U2-W03` | 权限 `0/1/2` 装配矩阵（`0` 仅 `Read`，`1/2` 4 工具）、`FileTerminalTools` 透传、`SkillShellTracker` 幂等强杀与拒绝重启、`evictAgent` 仅删目标 Agent | 5 | 5 | 0 |
| `ChatFileKindEnumTest` | `business/chat/constant/ChatFileKindEnum` | 大小写无关分类、10 种图片 MIME 与非图片拒绝、**锁定 `DEFECT-C03`** | 3 | 2 | 1 |
| `ChatFileServiceImplTest` | `ChatFileServiceImpl` · `ChatFileController` · `INV-08` | 20MB/10/500/`tmp` 常量、相对路径与同名去重、越界与缺失拦截、目录优先排序、递归删目录与禁删根、Controller 空白 `uuid/visitorId` 拦截 | 5 | 5 | 0 |
| `WorkspaceFileResourceConfigTest` | `WorkspaceFileResourceConfig` · `U2-W04` · `INV-09` | 映射优先级 `LOWEST_PRECEDENCE - 2` 与 `noStore`、HTML/SVG `CSP: sandbox`、全响应 `nosniff`/`ACAO:*`、非原生文本强降级 `text/plain`、`../../etc/passwd` 拦截转 404 | 4 | 4 | 0 |
| **Phase 2 净增** | **13 新增测试类 + 2 类扩写（`LlmModelFactoryTest` +3 / `ChatToolTest` +3）** | — | **55** | **52** | **3** |
| **累计（Phase 1–2）** | **26 个测试类** | — | **125** | **117** | **8** |

---

## 四、架构与实现核实记录

1. **`INV-05` 前端 `Step[]` 复用链路实测核实**：
   - C 端由 `xxl-ai-ui/src/modules/business/chat/pages/index.vue` 引用 `turnSteps.ts` 构建 `Step[]` 后传入 `MessageTimeline.vue`；`MessageTimeline.vue` 自身直接复用 `stepView` 与 `useToolView` 渲染。
   - 管理端 `SessionTrace.vue` 直接复用 `turnSteps.ts`（`buildMessageSteps`）与 `stepView.ts`。
   - 全仓 `xxl-ai-ui/src/` 下已确认**零 `MessagePart` 残留**。
2. **Phase 2 底层实现观察（未单独计入 `@ExpectedDefect`）**：
   - **`LlmChatTool#stream` 与 Reactor `Flux.toIterable()` 预取**：默认 `batchSize=256`，当流在极短同步窗口内紧跟正文发射 `error` 信号时，Reactor `BlockingIterable` 会提前抛出异常而丢弃缓冲队列中的前序块（可能导致 `completed` 尾异常忽略与 `truncated` 收敛未被触发）；单测改用 `Sinks.many()` + `CountDownLatch` 在消费回调释放后异步发异常验证逻辑分支。
   - **`LlmChatTool#stream` 单块命中 `FILTERED`**：`isFailure(...)` 位于 `cycle.step().start(onModelStep)` 之前，若首块即同时带正文和 `FILTERED`，`StepState#fail` 因 `active == false` 不会回调 `onStepError`（但仍会正常抛异常交上层重试）。
3. **注记**：统计口径严格以本次 Maven 实跑输出（`task-675`：`Tests run: 125, Failures: 0, Errors: 0, Skipped: 0`）为准，不含 `target/surefire-reports/` 历史分支残留 XML。

---

## 五、缺陷总台账（Phase 1–2 已锁定项，共 8 条断言 / 6 个唯一编号）

| 缺陷编号 | 级别 | 类型 | 锚点（文件与方法） | 缺陷现象与风险 | 锁定测试 | 状态 |
|---|---|---|---|---|---|---|
| **ARCH-C04** | **P0 稳定** | 既有偏差 | `ChatSseMessageQueueTool#processIfFinished` · `ChatTool#submit` | ① 使用 JVM 当前时间减去 MySQL `NOW()` 写入的 UTC `add_time`（差 8h）导致新消息瞬间误杀超时；② `submit()` 入队 `addTask` 前未预先 `markAlive(msgId)` 存在排队竞态窗口 | `ChatSseMessageQueueToolTest` · `ChatToolTest` | `@ExpectedDefect` 锁定（上游已提 Issue `#25` / PR `#26`） |
| **ARCH-C05** | **P0 安全** | 既有偏差（**单测扩面**） | `ChatSessionController`（6 接口）· **`ChatServiceImpl#send`** | ① 公开端 `detail/msgList/msgEvents/rename/delete/msgDelete` 缺少 `uuid + visitorId` 归属参数校验；② **单测补充确认**：`ChatServiceImpl#send` 同样未校验请求传入的 `visitorId` 与目标 `session.visitorId` 一致，跨访客可向他人会话投递消息 | `ChatSessionControllerTest` · `ChatServiceImplTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C07** | **P1 观测** | 既有偏差（**根因证实**） | `RagTraceAdvisor` · `ChatTool#handleTask` | 洋葱链中 `RagTraceAdvisor#before` 先于 `ModelRequestAdvisor#adviseStream` 触发 `onToolCall` 开启 Step 1 并冻结了 `requestTrace=null`；随后 `ModelRequestAdvisor` 写入的 `Req1` 延迟落到 Step 2，导致 `step=1` 缺失 `llm_data.request` 且后续步骤错位 | `ChatToolTest`（`U2-W01`） | `@ExpectedDefect` 锁定（待提 PR） |
| **DEFECT-C02** | **P1 安全** | **Phase 1 新发现** | `SessionServiceImpl#deleteMsg` | `deleteMsg(sessionId, ids)` 未校验传入的 `ids` 是否归属于目标 `sessionId`，直接将原始 `removeList` 传给 `sessionEventMapper.deleteByMessageIds(removeList)`，攻击者可构造他人消息 ID 越权删除其他会话的执行事件 | `SessionServiceImplTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **DEFECT-C03** | **P2 一致性** | **Phase 2 新发现** | `ChatFileKindEnum#uploadable` | 类注释明确规定「视频 / 音频不进入会话附件范围」，但 `uploadable()` 实现为 `return this != OTHER;`，实际错误放行了 `AUDIO` 与 `VIDEO` | `ChatFileKindEnumTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **DEFECT-C04** | **P2 健壮性** | **Phase 2 新发现** | `SupplierApiTool#normalize` | `normalize(baseUrl)` 仅执行 `trim()` 未去除尾部 `/`，当用户填入如 `https://host/v1/` 时会拼出 `https://host/v1//models` 双斜杠路径，部分严格网关会返回 404 | `SupplierApiToolTest` | `@ExpectedDefect` 锁定（待提 PR） |

---

## 六、Phase 3 ~ Phase 6 待推进队列

- **Phase 3（对齐 `详设-03` 后端）**：`space` / `supplier` / `agent` / `framework` + 全量 `@XxlSso` 权限反射矩阵，锁定 `ARCH-C01`（5 项）、`ARCH-C02`、`ARCH-C03`、`DEFECT-C01`。
- **Phase 4（对齐 `详设-04` 后端 + `xxl-ai-sample`）**：`SkillArchiveParser`、`SkillSyncTool`、`McpClientTool`、`RagTraceAdvisor`、`MemoryArchiveTool`、`SampleMcpTool`，锁定 `ARCH-C01`（2 项）、`ARCH-C06`。
- **Phase 5（对齐 `详设-01/05` 前端纯逻辑/Store/Chat 状态机）**：精确固定 `vitest@5.1.2` + `jsdom@29.1.1` + `@vue/test-utils@2.6.0`。
- **Phase 6（对齐 `详设-01/05` 前端核心 Vue SFC 组件）**：`MarkdownView`、`MessageTimeline`、`SessionTrace`、`SessionObservationPanel`、`WorkspaceFilePanel` 等。
