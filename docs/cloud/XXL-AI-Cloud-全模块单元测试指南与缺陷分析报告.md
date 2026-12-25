# XXL-AI-Cloud 全模块单元测试指南与缺陷分析报告

- **分支 / 基线**：`docs/xxl-ai-desk-requirements`（`XXL-AI Cloud v2.1.1-SNAPSHOT`，源码基准 `71aa7ab8`）
- **整理日期**：`2026-12-25`
- **关联蓝图**：[XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md) · [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md) · [详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md) · [详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)
- **桌面端对标**：[XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](../desk/XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)
- **实施原则**：生产代码严格零改动（`xxl-ai-api/src/main`、`pom.xml`、`xxl-ai-api/pom.xml` 零修改）+ 纯离线 JUnit 5 / Mockito / Standalone MockMvc + 零新增 `pom.xml` 依赖 + `@ExpectedDefect` 锁定正确行为
- **当前实测进度（Phase 1 完成）**：**13 个测试类全部通过 —— 65 passed | 5 expected defect（共 70 用例，`Failures: 0, Errors: 0, Skipped: 0`，总耗时 `20.854s`）**（新增 12 个测试类 + 复用既有 `LlmModelFactoryTest`；本分支保持生产代码零改动，不修改既有待办清单与设计文档）。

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
| `ChatToolTest` | `harness/loop/ChatTool` · `INV-03` · `U1-W01` · `U1-W02` | 编排阈值常量、`start()` 不做全量恢复、`submit()` **锁定 `ARCH-C04`**、`cancelTask` 无本地上下文 DB 兜底、`checkCancelled` 跨节点感知、幂等 ACK 跳过、`U1-W01` 全链路快照与事件序、`estimateTokens` / `describeFailure` | 8 | 7 | 1 |
| `LlmModelFactoryTest` | `harness/model/LlmModelFactory` | 既有基线：配置指纹稳定与变更敏感（Phase 2 扩写分段超时/缓存断言） | 3 | 3 | 0 |
| `SessionToolTest` | `harness/session/SessionTool` · `SessionMetrics` · `SessionContext` | 非法 JSON 回退与负数归零、`turns/window/breakdown` 写入、`applySessionModelEvent` 绝不按 `lastEventId` 跳过模型统计、`tool/watermark` 幂等推进、`finishSession` 不覆盖已终止态、`ensureSession` 跳过 `running` 与轻量列重建 | 6 | 6 | 0 |
| `SessionStatusEnumsTest` | `business/session/constant/*` | 会话 5 态（无 `waiting-confirm`）、消息 6 态、事件类型 5 类、事件状态 4 态、角色常量 | 1 | 1 | 0 |
| `ChatServiceImplTest` | `business/chat/service/impl/ChatServiceImpl` · `INV-02` | `load` 校验、`send` 解耦入队与提交失败回填、`resume`/`stop` 校验与透传、**锁定 `ARCH-C05`**（`send` 跨访客校验缺失） | 5 | 4 | 1 |
| `ChatSessionControllerTest` | `ChatSessionController` · `ChatController` · `VisitorController` · `VisitorServiceImpl` · `U1-W01` | `detail` 防缓存头、`msgList`/`msgEvents` 按需加载、CRUD 透传、`ChatController` SSE 禁用缓冲头、访客 UUID 签发与注册、**锁定 `ARCH-C05`**（6 个公开接口缺失 `visitorId`） | 6 | 5 | 1 |
| `ChatSessionAdaptorTest` | `business/chat/model/adaptor/ChatSessionAdaptor` | 空值容错、会话/消息（`endedAt=null`）/事件字段映射与附件解析 | 2 | 2 | 0 |
| `SessionServiceImplTest` | `SessionServiceImpl` · `SessionController` | `create` 默认窗口、`rename` 长度校验、`openRound` 自动标题与双占位、管理端批量删除顺序与跨空间拦截、`conversation` 不查事件表、`deleteMsg` 级联助手回复、**锁定 `DEFECT-C02`**、`fail`/`purgeByAgentIds`、`SessionController` 空间校验拦截 | 8 | 7 | 1 |
| **合计（Phase 1）** | **13 个测试类（12 新增 + 1 既有）** | — | **70** | **65** | **5** |

---

## 三、架构与实现核实记录

1. **`INV-05` 前端 `Step[]` 复用链路实测核实**：
   - C 端由 `xxl-ai-ui/src/modules/business/chat/pages/index.vue` 引用 `turnSteps.ts` 构建 `Step[]` 后传入 `MessageTimeline.vue`；`MessageTimeline.vue` 自身直接复用 `stepView` 与 `useToolView` 渲染。
   - 管理端 `SessionTrace.vue` 直接复用 `turnSteps.ts`（`buildMessageSteps`）与 `stepView.ts`。
   - 全仓 `xxl-ai-ui/src/` 下已确认**零 `MessagePart` 残留**。
2. **注记**：`target/surefire-reports/` 若保留历史分支残留 XML，统计口径严格以本次 Maven 实跑输出（`Tests run: 70, Failures: 0, Errors: 0, Skipped: 0`）为准。

---

## 四、缺陷总台账（Phase 1 已锁定项）

| 缺陷编号 | 级别 | 类型 | 锚点（文件与方法） | 缺陷现象与风险 | 锁定测试 | 状态 |
|---|---|---|---|---|---|---|
| **ARCH-C04** | **P0 稳定** | 既有偏差 | `ChatSseMessageQueueTool#processIfFinished` · `ChatTool#submit` | ① 使用 JVM 当前时间减去 MySQL `NOW()` 写入的 UTC `add_time`（差 8h）导致新消息瞬间误杀超时；② `submit()` 入队 `addTask` 前未预先 `markAlive(msgId)` 存在排队竞态窗口 | `ChatSseMessageQueueToolTest` · `ChatToolTest` | `@ExpectedDefect` 锁定（上游已提 Issue `#25` / PR `#26`） |
| **ARCH-C05** | **P0 安全** | 既有偏差（**单测扩面**） | `ChatSessionController`（6 接口）· **`ChatServiceImpl#send`** | ① 公开端 `detail/msgList/msgEvents/rename/delete/msgDelete` 缺少 `uuid + visitorId` 归属参数校验；② **单测补充确认**：`ChatServiceImpl#send` 同样未校验请求传入的 `visitorId` 与目标 `session.visitorId` 一致，跨访客可向他人会话投递消息 | `ChatSessionControllerTest` · `ChatServiceImplTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **DEFECT-C02** | **P1 安全** | **Phase 1 新发现** | `SessionServiceImpl#deleteMsg` | `deleteMsg(sessionId, ids)` 未校验传入的 `ids` 是否归属于目标 `sessionId`，直接将原始 `removeList` 传给 `sessionEventMapper.deleteByMessageIds(removeList)`，攻击者可构造他人消息 ID 越权删除其他会话的执行事件 | `SessionServiceImplTest` | `@ExpectedDefect` 锁定（待提 PR） |

---

## 五、Phase 2 ~ Phase 6 待推进队列

- **Phase 2（对齐 `详设-02` 后端）**：`harness/{model, content, tool, runtime}`、`ChatFileServiceImpl`、`WorkspaceFileResourceConfig`、`ResourcePermissionEnum`、`ChatFinishReasonEnum` 6 态真值表、`U2-W01 ~ U2-W04` 与锁定 `ARCH-C07`。
- **Phase 3（对齐 `详设-03` 后端）**：`space` / `supplier` / `agent` / `framework` + 全量 `@XxlSso` 权限反射矩阵，锁定 `ARCH-C01`（5 项）、`ARCH-C02`、`ARCH-C03`、`DEFECT-C01`。
- **Phase 4（对齐 `详设-04` 后端 + `xxl-ai-sample`）**：`SkillArchiveParser`、`SkillSyncTool`、`McpClientTool`、`RagTraceAdvisor`、`MemoryArchiveTool`、`SampleMcpTool`，锁定 `ARCH-C01`（2 项）、`ARCH-C06`。
- **Phase 5（对齐 `详设-01/05` 前端纯逻辑/Store/Chat 状态机）**：精确固定 `vitest@5.1.2` + `jsdom@29.1.1` + `@vue/test-utils@2.6.0`。
- **Phase 6（对齐 `详设-01/05` 前端核心 Vue SFC 组件）**：`MarkdownView`、`MessageTimeline`、`SessionTrace`、`SessionObservationPanel`、`WorkspaceFilePanel` 等。
