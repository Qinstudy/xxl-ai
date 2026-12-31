# XXL-AI-Cloud 全模块单元测试指南与缺陷分析报告

- **分支 / 基线**：`docs/xxl-ai-desk-requirements`（已合并上游 `master` `baf77ce3` / `XXL-AI Cloud v2.1.2-SNAPSHOT`）
- **整理 / 更新日期**：`2026-12-25`（最近更新：`2026-12-28`）
- **关联蓝图**：[XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-单元测试大纲.md) · [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md) · [详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md) · [详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)
- **桌面端对标**：[XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](../desk/XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)
- **实施原则**：生产代码严格零额外改动（仅接纳上游合并的 `src/` 与 `pom.xml`）+ 纯离线 JUnit 5 / Mockito / Standalone MockMvc + 零新增 Maven 依赖 + 前端精确版本 Vitest（`vitest@5.1.2` / `jsdom@29.1.1` / `@vue/test-utils@2.6.0`）+ `@ExpectedDefect` / `@SampleExpectedDefect` / `it.fails()` 锁定正确行为
- **当前实测进度（Phase 1–6 全量闭环 + 上游 `baf77ce3` 同步）**：**63 个测试类/文件全部通过 —— 245 passed | 57 expected defect/fail（共 302 用例，`Failures: 0, Errors: 0, Skipped: 0`）**，共锁定 **38 个唯一未修缺陷编号**（`ARCH-C01..03, 05..07` 6 项 + `DEFECT-C01..22, 24..33` 32 项；原 `ARCH-C04` 已于上游 `9a9d47e5` 修复、`DEFECT-C23` 已随上游 `baf77ce3` 删除死代码 `validate.ts#isEmpty` 关闭）：
  - `xxl-ai-api`：**45 个测试类**（含上游新增 `SessionToolTimeoutTest` 与 `EmbeddingBatchingStrategyTest`），**222 用例**（184 passed | 38 expected defect）；
  - `xxl-ai-sample`：**2 个测试类**，**5 用例**（3 passed | 2 expected defect）；
  - `xxl-ai-ui`：**16 个测试文件**，**75 用例**（58 passed | 17 expected fail；`type-check:test`、`type-check`、`vite build` 全部退出码 `0`）。

---

## 一、背景、基础设施与快速命令

### 1.1 已落地测试基础设施

#### 后端 `xxl-ai-api`

```text
xxl-ai-api/src/test/java/com/xxl/ai/api/
├── testsupport/
│   ├── ExpectedDefect.java              # 预期缺陷锁定注解（对标 Vitest it.fails()）
│   ├── ExpectedDefectExtension.java     # 仅放行 AssertionError；未失败时主动报错提醒升级回归用例
│   ├── I18nTestSupport.java             # Mockito.mockStatic(I18nUtil.class) 统一离线桩
│   └── TestReflectSupport.java          # ReflectionTestUtils 封装（@Resource/@Value 注入、私有调用、静态字段读写）
├── architecture/
│   └── CloudArchitectureInvariantTest.java   # 架构不变式静态扫描与反射守卫（INV-01/04/05/07/10）
├── business/
│   ├── agent/AgentServiceAndControllerTest.java
│   ├── chat/{config,constant,controller,model/adaptor,service/impl}/*Test.java
│   ├── harness/{content,loop,mcp,memory,model,rag,runtime,session,skill,tool}/*Test.java  # 含上游新增 SessionToolTimeoutTest / EmbeddingBatchingStrategyTest
│   ├── knowledge/KnowledgeServiceAndControllerTest.java
│   ├── session/{constant,service/impl}/*Test.java
│   ├── skill/service/impl/{SkillArchiveParserTest,SkillServiceAndFileTest}.java
│   ├── space/SpaceServiceAndControllerTest.java
│   ├── supplier/{SupplierEnumsAndAdaptorTest,SupplierServiceAndControllerTest}.java
│   └── tool/BuiltinToolServiceAndControllerTest.java
└── framework/
    ├── constant/enums/FrameworkEnumsTest.java
    ├── controller/ControllerPermissionMatrixTest.java
    ├── service/impl/FrameworkServicesTest.java
    ├── util/FrameworkUtilsTest.java
    └── web/FrameworkWebComponentsTest.java
```

#### 示例服务 `xxl-ai-sample`（独立模块、无 `xxl-ai-api` 依赖）

```text
xxl-ai-sample/src/test/java/com/xxl/ai/api/sample/
├── testsupport/
│   ├── SampleExpectedDefect.java            # 镜像 @ExpectedDefect（零外部依赖）
│   └── SampleExpectedDefectExtension.java   # 仅放行 AssertionError，修复后报错提醒升级回归测试
├── controller/IndexControllerTest.java
└── mcp/SampleMcpToolTest.java
```

#### 前端 `xxl-ai-ui`（精确版本 Vitest 基建）

- 精确固定 `devDependencies`（`package.json` 与本地 `package-lock.json` 根 `packages[""]` 均无 `^`/`~`/`*`）：
  - `"vitest": "5.1.2"`
  - `"jsdom": "29.1.1"`
  - `"@vue/test-utils": "2.6.0"`
- 新增 `scripts`：`"test": "vitest run"`、`"test:watch": "vitest"`、`"type-check:test": "tsc --noEmit -p tsconfig.test.json"`。

```text
xxl-ai-ui/
├── vitest.config.ts                     # 独立 Vitest 配置（@ -> ./src，~ -> ./，默认 node，按需 // @vitest-environment jsdom）
├── tsconfig.test.json                   # 独立测试 TS 配置（与 tsconfig.json / tsconfig.node.json 隔离）
└── tests/
    ├── setup.ts                         # jsdom 下按需补齐 matchMedia / CSS.escape / ResizeObserver
    ├── helpers/uiFixtures.ts            # Pinia/i18n 初始化、SSE 流模拟与 Element Plus 轻量桩
    ├── directive/directives.test.ts
    ├── i18n/i18n.test.ts
    ├── layout/SpaceSelectAndPagination.test.ts
    ├── store/stores.test.ts
    ├── utils/{coreUtils,markdownAndCodeBlock,requestAuthAndCache}.test.ts
    └── modules/business/
        ├── supplier/supplierModel.test.ts
        └── chat/
            ├── {stepAndTurnSteps,chatApiAndUtils,chatComposables}.test.ts
            └── components/{MarkdownAndWidgets,MessageTimeline,SessionTrace,ToolPanels,ConversationRail}.test.ts
```

### 1.2 统一执行命令（Windows PowerShell 5.1）

> PowerShell 5.1 下 Maven `-D` 属性必须加双引号。两个历史集成测试（`LoginControllerTest`、`RedisCacheUtilTest`）依赖运行中服务与 Redis，默认排除，不做改动。

```powershell
# 后端：运行 xxl-ai-api 全部离线单元测试（45 类，222 用例）
mvn -pl xxl-ai-api test "-Dmaven.test.skip=false" "-Dtest=!LoginControllerTest,!RedisCacheUtilTest"

# 示例服务：运行 xxl-ai-sample 全部离线单元测试（2 类，5 用例）
mvn -pl xxl-ai-sample test "-Dmaven.test.skip=false"

# 前端：运行 xxl-ai-ui 全部单测、测试类型检查、源码类型检查与生产构建
cd xxl-ai-ui
npm test                  # 16 文件，75 用例
npm run type-check:test   # 校验 tests/ 与 vitest.config.ts 类型
npm run type-check        # 校验 src/ vue-tsc 类型
npm run build             # 完整类型检查 + Vite 构建
```

### 1.3 `@ExpectedDefect` / `it.fails()` 缺陷锁定范式

```java
@Test
@ExpectedDefect(value = "ARCH-C04",
        reason = "ChatSseMessageQueueTool#processIfFinished 使用 JVM 时钟减 MySQL NOW() 写入的 UTC add_time，导致差 8h 瞬间误杀超时")
void processIfFinishedShouldNotTimeoutWhenAddTimeIsUtcButStartedAtIsFresh() {
    // 严格断言修复后应满足的正确行为
    assertFalse(finished);
}
```

- 缺陷仍存在 → 命中目标 `AssertionError`，`ExpectedDefectExtension` / `SampleExpectedDefectExtension` 放行并打印 `[EXPECTED-DEFECT] <ID>: ...` 日志；
- 抛出非断言异常（如 `NullPointerException` / `StackOverflowError` / `ArithmeticException`）→ 锁定崩溃缺陷时统一用 `assertDoesNotThrow(...)` 转为断言失败，否则原样抛出，杜绝假绿；
- 缺陷已修复（不再抛 `AssertionError`）→ 自动报错提醒移除注解 / 改为普通 `it()`，无缝升级为永久回归测试。

---

## 二、Phase 1 测试矩阵（对齐 `详设-01` 后端）

| 测试类 | 对应源码 / 不变式 / 推演用例 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `CloudArchitectureInvariantTest` | `INV-01 / 04 / 05 / 07 / 10` · `SessionMetrics` | `harness` 零 Controller、`business` 零直连底层 SDK/无运行时子包、`ContentTool` 无 `SessionEventMapper`、前端零 `MessagePart` 且复用 `turnSteps`/`stepView`/`useToolView`、RedisSearch `db 0`、`XxlRoleEnum` 菜单纯枚举、前后端 SSE 10 事件 1:1、`SessionMetrics` 精确 10 字段不含 `reasoningTokens` | 8 | 8 | 0 |
| `ChatAliveToolTest` | `harness/loop/ChatAliveTool` | 任务租约阈值常量、`acquire` 15min TTL、`renew` 按 owner 60s 节流与 WATCH/MULTI/EXEC 续期、`release` 仅匹配 owner 删除、`isAlive` Redis 异常按活跃防误杀、`acquire` 异常容错（对齐 `9a9d47e5`） | 6 | 6 | 0 |
| `ChatEventCodecTest` | `harness/loop/ChatEventCodec` · `ChatEventEnum` | 10 种 SSE 事件枚举、`buildRequestTrace`、`modelLlmData` 5 参数签名与损坏 JSON 兜底、`modelResponse` blocks 顺序、`tool/thinking/notice` 负载字段契约 | 5 | 5 | 0 |
| `ChatTaskQueueToolTest` | `harness/loop/ChatTaskQueueTool` · `INV-08` · `U1-W03` | 队列阈值常量、`initGroup` `BUSYGROUP` cause 链幂等、`addTask` 仅含 4 基础字段（禁附件/Base64）、`ackTask`、`reclaimTasks` 跳过有租约长任务并仅认领失联记录 | 5 | 5 | 0 |
| `ChatSseMessageQueueToolTest` | `harness/loop/ChatSseMessageQueueTool` · `U1-W02` · `U1-W03` | 合并保留上游 5 条超时委托用例 + 本分支 4 条非重叠用例（常量/半 TTL 续期/中断恢复/续传）；**`ARCH-C04` 已于上游 `9a9d47e5` 修复** | 9 | 9 | 0 |
| `SessionToolTimeoutTest` | `harness/session/SessionTool` | 上游 `9a9d47e5` 新增：DB `NOW()` 超时条件更新与 `timeoutIfStale` 唯一收尾权抢占 | 3 | 3 | 0 |
| `ChatToolTest` | `harness/loop/ChatTool` · `INV-03` · `U1-W01/W02` · `U2-W01/W02` | 编排阈值常量、`start()` 不做全量恢复、`submit()` 仅入队（`ARCH-C04` 已于 `9a9d47e5` 修复）、`cancelTask` 无本地上下文 DB 兜底、`checkCancelled` 跨节点感知、幂等 ACK 跳过、`U1-W01` 全链路快照与事件序、`U2-W01` **锁定 `ARCH-C07`**、`U2-W02` `truncated` 零重试与 5 次失败重试、`estimateTokens` / `describeFailure` | 11 | 10 | 1 |
| `LlmModelFactoryTest` | `harness/model/LlmModelFactory` | 既有指纹用例 + 分段超时常量（1m/5m/10m）、`{session}` 占位替换与缓存复用/隔离、指纹变化重建、`streamUsage=true`、Embedding 每次新建 | 6 | 6 | 0 |
| `SessionToolTest` | `harness/session/SessionTool` · `SessionMetrics` · `SessionContext` | 非法 JSON 回退与负数归零、`turns/window/breakdown` 写入、`applySessionModelEvent` 绝不按 `lastEventId` 跳过模型统计、`tool/watermark` 幂等推进、`finishSession` 不覆盖已终止态、`ensureSession` 跳过 `running` 与轻量列重建 | 6 | 6 | 0 |
| `SessionStatusEnumsTest` | `business/session/constant/*` | 会话 5 态（无 `waiting-confirm`）、消息 6 态、事件类型 5 类、事件状态 4 态、角色常量 | 1 | 1 | 0 |
| `ChatServiceImplTest` | `business/chat/service/impl/ChatServiceImpl` · `INV-02` | `load` 校验、`send` 解耦入队与提交失败回填、`resume`/`stop` 校验与透传、**锁定 `ARCH-C05`**（`send` 跨访客校验缺失） | 5 | 4 | 1 |
| `ChatSessionControllerTest` | `ChatSessionController` · `ChatController` · `VisitorController` · `VisitorServiceImpl` · `U1-W01` | `detail` 防缓存头、`msgList`/`msgEvents` 按需加载、CRUD 透传、`ChatController` SSE 禁用缓冲头、访客 UUID 签发与注册、**锁定 `ARCH-C05`**（6 个公开接口缺失 `visitorId`） | 6 | 5 | 1 |
| `ChatSessionAdaptorTest` | `business/chat/model/adaptor/ChatSessionAdaptor` | 空值容错、会话/消息（`endedAt=null`）/事件字段映射与附件解析 | 2 | 2 | 0 |
| `SessionServiceImplTest` | `SessionServiceImpl` · `SessionController` | `create` 默认窗口、`rename` 长度校验、`openRound` 自动标题与双占位、管理端批量删除顺序与跨空间拦截、`conversation` 不查事件表、`deleteMsg` 级联助手回复、**锁定 `DEFECT-C02`**、`fail`/`purgeByAgentIds`、`SessionController` 空间校验拦截 | 8 | 7 | 1 |
| **合计（Phase 1）** | **14 个测试类（含上游新增 `SessionToolTimeoutTest`）** | — | **75** | **72** | **3** |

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
| **Phase 1–2 小计** | **27 个测试类** | — | **130** | **124** | **6** |

---

## 四、Phase 3 测试矩阵（对齐规划中 `详设-03` 后端：多租户空间、供应商治理与 Framework 安全矩阵）

| 测试类 | 对应源码 / 不变式 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `SpaceServiceAndControllerTest` | `SpaceAdaptor` · `SpaceServiceImpl` · `SpaceController` | 双向映射与日期格式化、编码正则与唯一性、末位空间/授权/5 类资产删前保护、`checkSpace`（`requestAttr` 无需静态 mock）、`listByUser`、`saveUserSpaces`、7 端点 MockMvc | 6 | 6 | 0 |
| `SupplierEnumsAndAdaptorTest` | `SupplierModelConstant` · `ModelTypeEnum` · `ModelTagEnum` · `SupplierAdaptor` · `SupplierModelAdaptor` | 默认 `1_000_000`、`0/1/2` 顺序、标签适用性与固定顺序归一、空安全、**锁定 `ARCH-C03`** | 6 | 5 | 1 |
| `SupplierServiceAndControllerTest` | `SupplierServiceImpl` · `SupplierModelServiceImpl` · `SupplierController` · `SupplierModelController` | `headers` JSON 校验、有模型禁删、`loadRuntime`、`testConnect`/`loadRemoteModels`、模型增删改与导入去重、**锁定 `ARCH-C01`（×3）/`ARCH-C03`/`DEFECT-C08`** | 9 | 4 | 5 |
| `AgentServiceAndControllerTest` | `PublishStatusEnum` · `AgentAdaptor` · `AgentServiceImpl` · `AgentController` | ID 过滤/`toolTypes` 去重/权限归一、`validateModel` 5 分支、级联清理、`publish` 幂等 UUID 与 `unpublish` 保留、**锁定 `ARCH-C01`（×2）** | 5 | 3 | 2 |
| `FrameworkUtilsTest` | `IdListUtil` · `I18nUtil` · `Ip2regionUtil` | 保序解析长 ID、多语言切换与回退（`@AfterEach` 重置静态字段）、代理头降级与真实 `ip2region_v4.xdb` 公网解析、**锁定 `DEFECT-C10`** | 4 | 3 | 1 |
| `FrameworkEnumsTest` | `XxlRoleEnum` · 其余 9 个平台 `IEnum` | `ADMIN`(20) / `USER`(15) 菜单树隔离、`match` 与全部平台枚举有效性 | 2 | 2 | 0 |
| `FrameworkWebComponentsTest` | `WebHandlerExceptionResolver` · `XxlLogAspect` · `XxlLogQueueHelper` · `XxlSsoConfig` · `RedisLoginStore` | HTTP 200 JSON 异常封装、`@XxlLog` 记录与无注解跳过、异步队列消费与停线程、SSO 配置与 Redis 登录态 CRUD/TTL/过期、**锁定 `DEFECT-C09`** | 5 | 4 | 1 |
| `FrameworkServicesTest` | `ConfigServiceImpl` · `UserServiceImpl` · `LogServiceImpl` · `RoleServiceImpl` | 配置校验与缓存命中、用户加解密/默认空间/自删拦截/改密/资料更新、日志与角色过滤、**锁定 `DEFECT-C01`/`DEFECT-C05`/`DEFECT-C06`/`DEFECT-C07`** | 7 | 3 | 4 |
| `ControllerPermissionMatrixTest` | 全量 26 个 `@RestController` · `Dict/Role/IndexController` | 反射扫描确认 26 个 Controller：4 个公开端全标 `login=false`、权限码均在 `XxlRoleEnum` 注册、基础端点 MockMvc、**锁定 `ARCH-C02`（×3：`ConfigController`/`LogController`/`FileController`）** | 5 | 2 | 3 |
| **合计（Phase 3）** | **9 个测试类** | — | **49** | **32** | **17** |

---

## 五、Phase 4 测试矩阵（对齐规划中 `详设-04` 后端：MCP / SKILL / RAG / 长期记忆 / 内置工具 + `xxl-ai-sample`）

| 测试类 | 所属模块 / 源码 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `SkillArchiveParserTest` | `xxl-ai-api` · `SkillArchiveParser` | 单根/多根 ZIP、跳过 `__MACOSX`/`._`、`SafeConstructor` 阻断 SnakeYAML 标签、路径穿越/二进制/非 UTF-8/5MB/1000 条/50MB 炸弹拦截、明细截断 10 条、**锁定 `DEFECT-C18`** | 7 | 6 | 1 |
| `SkillHarnessTest` | `xxl-ai-api` · `SkillPathTool` · `SkillSyncTool` · `SkillToolFactory` | 5 路径契约、`SYNC_INTERVAL_SECONDS=300L`、指纹幂等跳过、`syncAll` 重物化、`evict`、真实 YAML frontmatter 构建 `SkillsTool` | 3 | 3 | 0 |
| `SkillServiceAndFileTest` | `xxl-ai-api` · `SkillServiceImpl` · `SkillFileServiceImpl` · `SkillController` | `UPLOAD_MAX_SIZE=20MB`、播种 3 锁定节点、同名冲突、文件树清空 `content`、禁改 `locked`、成环检测、BFS 删子孙、**锁定 `ARCH-C01`/`DEFECT-C16`** | 4 | 2 | 2 |
| `McpHarnessAndServiceTest` | `xxl-ai-api` · `McpClientTool` · `McpToolFactory` · `McpServiceImpl` · `McpController` | HTTP/stdio 传输构造、`mockStatic(McpClient)` 覆盖 30s/15s 超时/缓存/调用/关闭、`slugify` 与 `__` 命名、`REMOTE/LOCAL` 校验、**锁定 `DEFECT-C11`/`DEFECT-C12`/`DEFECT-C17`/`ARCH-C01`（×2）** | 8 | 3 | 5 |
| `EmbeddingBatchingStrategyTest` | `xxl-ai-api` · `EmbeddingBatchingStrategy` | 上游 `464ff139` 新增：嵌入批量上限配置 `xxl-ai.rag.embedding.max-batch-size` 分批策略 | 3 | 3 | 0 |
| `RagHarnessTest` | `xxl-ai-api` · `DocumentParseTool` · `KnowledgePathTool` · `RagTool` · `RedisRagTool` · `MilvusRagTool` · `RagTraceAdvisor` | 实跑 Tika（2M 上限）、分片/检索/缓存、`RedisRagTool` `count` 校验清理、`MilvusRagTool` 默认维度 1024、`RagTraceAdvisor` 4000/200_000 截断与事件、**锁定 `ARCH-C06`** | 6 | 5 | 1 |
| `KnowledgeServiceAndControllerTest` | `xxl-ai-api` · `KnowledgeBase/DocServiceImpl` · `KnowledgeDocController` | 枚举、`500/50/5` 默认值、换模型驱逐缓存、上传/下载/向量化成败、**锁定 `ARCH-C01`（×3）/`DEFECT-C13`** | 6 | 2 | 4 |
| `MemoryHarnessAndServiceTest` | `xxl-ai-api` · `MemoryTool` · `MemoryArchiveTool` · `MemoryServiceImpl` · `MemoryController` | 记忆合并与 `ChatCallbacks.NONE` 生成截断、`TICK_MILLIS=60_000`/`LOCK_KEY` 互斥抢锁与水位推进、单访客异常隔离、**锁定 `DEFECT-C14`/`ARCH-C01`** | 5 | 3 | 2 |
| `BuiltinToolServiceAndControllerTest` | `xxl-ai-api` · `BuiltinToolServiceImpl` · `BuiltinToolController` | 精确返回 4 项 `fileTerminal` 工具（`Read` 只读，`Write/Edit/Bash` 可写） | 1 | 1 | 0 |
| `IndexControllerTest` | `xxl-ai-sample` · `IndexController` | 根路径返回 `"Welcome to XXL-AI Sample!"` | 1 | 1 | 0 |
| `SampleMcpToolTest` | `xxl-ai-sample` · `SampleMcpTool` | `get_current_time` 格式、紧凑四则运算/括号/负号/除保留 6 位/非法字符、**锁定 `DEFECT-C15`（×2：空格与除零）** | 4 | 2 | 2 |
| **合计（Phase 4）** | **11 个测试类（`xxl-ai-api` 9 + `xxl-ai-sample` 2）** | — | **48** | **31** | **17** |
| **后端累计（Phase 1–4）** | **`xxl-ai-api` 45 类 + `xxl-ai-sample` 2 类 = 47 类** | — | **227** | **187** | **40** |

---

## 六、Phase 5 测试矩阵（对齐 `详设-01/05` 前端纯逻辑、i18n、指令、Store 与 Chat 状态机）

| 测试文件 | 对应前端文件 | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `tests/utils/coreUtils.test.ts` | `validate.ts` · `fileTypes.ts` · `common.ts` · `menu.ts` | URL/外链/数组校验（`isEmpty`/`DEFECT-C23` 已随上游 `baf77ce3` 删除死代码关闭）、文件分类与体积、`parseTime`/`tansParams`/`getNormalPath`/`blobValidate`、菜单过滤/提升/激活路径/搜索项与路由路径解析、**锁定 `DEFECT-C21`/`DEFECT-C22`** | 6 | 4 | 2 |
| `tests/utils/markdownAndCodeBlock.test.ts` | `markdown.ts` · `codeBlock.ts` · `clipboard.ts` | GFM/KaTeX/折叠/XSS/iframe 白名单、经 `renderMarkdown` 间接验证转义与别名归一（`baf77ce3` 收口内部函数）、`xxl-ai-desk-file://` 逐段编码禁 `%2F`、音视频与 HLS、复制委托与回退、**锁定 `DEFECT-C24`（×2）/`DEFECT-C25`/`DEFECT-C26`** | 11 | 7 | 4 |
| `tests/utils/requestAuthAndCache.test.ts` | `auth.ts` · `cache.ts` · `request.ts` · `modal.ts` · `download.ts` | `Admin-Token`/`xxl-sso-login-token`/`xxl-space-id` 注入、1s 防重复 POST、`blob` 透传、301 单弹窗防抖、异常映射与下载委托 | 6 | 6 | 0 |
| `tests/i18n/i18n.test.ts` | `i18n/index.ts` · `zh.json` · `en.json` | 12 顶层模块顺序与 574 叶子键 100% 对称、占位符一致且全非空（`components.upload.suffix` 已随 `baf77ce3` 移除）、插值与回退、**锁定 `DEFECT-C27`** | 3 | 2 | 1 |
| `tests/directive/directives.test.ts` | `hasPermi.ts` · `hasRole.ts` · `copyText.ts` | 权限/角色保留移除与非法参数抛错、点击复制/`:callback`/卸载清理 | 3 | 3 | 0 |
| `tests/store/stores.test.ts` | `user` · `space` · `routes` · `tagsView` · `app` · `settings` | 登录态/通配权限、空间回退与持久化、菜单树适配 `Layout`/`ParentView`/`InnerLink`/404、标签 `affix`/缓存、侧栏与主题/配置同步、**锁定 `DEFECT-C20`** | 7 | 6 | 1 |
| `tests/modules/business/supplier/supplierModel.test.ts` | `supplier/types/supplierModel.ts` | 默认窗口 `1_000_000`、`isChatModelType`、标签适用性与固定顺序归一 | 1 | 1 | 0 |
| `tests/modules/business/chat/stepAndTurnSteps.test.ts` | `step.ts` · `stepView.ts` · `streamEvent.ts` · `useToolView.ts` · `turnSteps.ts` | 13 种 `StepKind`（8 工具 vs 5 非工具）、10 SSE 事件、`ragSearch` 前置、工具降级正文与跨步骤 upsert、`retry` 清正文、**锁定 `DEFECT-C28`** | 4 | 3 | 1 |
| `tests/modules/business/chat/chatApiAndUtils.test.ts` | `chat/api/index.ts` · `utils/{file,format,time}.ts` | `workspaceFileUrl` 逐段编码禁 `%2F`、`deleteMsg` 数组体、`fetch` SSE 流返回/报错、下载失败提示与 Safari 时间解析 | 4 | 4 | 0 |
| `tests/modules/business/chat/chatComposables.test.ts` | 9 个 Chat Composables | SSE 拆包与退避续传、`timeout` 不停后端、5s 兜底对账与后台状态刷新、队列隔离、草稿缓存、附件校验去重、标题重命名、主题与秒级时钟（真实组件挂载零警告）、**锁定 `DEFECT-C19`** | 10 | 9 | 1 |
| **合计（Phase 5）** | **10 个测试文件** | — | **55** | **45** | **10** |

---

## 七、Phase 6 测试矩阵（对齐 `详设-01/05` 前端核心 Vue SFC 组件，`jsdom`）

| 测试文件 | 覆盖 SFC（12 个核心 + `WorkspaceFileNode`） | 核心验证点 | 总用例 | 普通通过 | 预期缺陷 |
|---|---|---|---:|---:|---:|
| `tests/modules/business/chat/components/MarkdownAndWidgets.test.ts` | `MarkdownView` · `ChatFileCard` · `ThinkingTicker` · `TraceText` | 文件卡片/XSS/`ElImageViewer`/媒体降级/HLS；徽标与移除不冒泡下载；空白压缩/尾 120 字截断/`prefers-reduced-motion`；复制按钮 1200ms 还原与失败提示、**锁定 `DEFECT-C33`** | 5 | 4 | 1 |
| `tests/modules/business/chat/components/MessageTimeline.test.ts` | `MessageTimeline` | 完成态默认折叠、按需 `loadEvents`、思考/工具单槽位互斥展开（`v-show`）、`emptyReply`、`truncated` 不加 `is-error`、`pending` 跑马灯与耗时 | 2 | 2 | 0 |
| `tests/modules/business/chat/components/SessionTrace.test.ts` | `SessionTrace` | 空态、默认选中末条、助手懒加载占位与缓存、正文/预览切换、**锁定 `DEFECT-C30`（×2：翻页未清 `expandedKeys`、`null` 渲染为 `0`）** | 3 | 1 | 2 |
| `tests/modules/business/chat/components/ToolPanels.test.ts` | `SessionObservationPanel` · `WorkspaceFileViewer` · `WorkspaceFilePanel` · `WorkspaceFileNode` | TPS/缓存命中/上下文分项与 3s 轮询启停；版本化媒体/`truncated`/office 降级；`>10MB` `Range` 预览、预览白名单、右键 Teleport 复制相对路径、**锁定 `DEFECT-C31`/`DEFECT-C32`** | 5 | 3 | 2 |
| `tests/modules/business/chat/components/ConversationRail.test.ts` | `ConversationRail` | `<2` 轮隐藏、`>=2` 轮渲染、超 48 轮分桶聚合、键盘导航 `ArrowDown`/`End`/`Home` | 1 | 1 | 0 |
| `tests/layout/SpaceSelectAndPagination.test.ts` | `SpaceSelect` · `Pagination/index` | 无空间占位、当前空间禁用、切换写 Store 并 `location.reload`；分页透传、`hidden` 与 `autoScroll`、**锁定 `DEFECT-C29`（×2）** | 4 | 2 | 2 |
| **合计（Phase 6）** | **6 个测试文件（13 个 SFC）** | — | **20** | **13** | **7** |
| **前端累计（Phase 5–6）** | **`xxl-ai-ui` 16 个测试文件** | `npm test` / `type-check:test` / `type-check` / `build` 全部退出码 `0` | **75** | **58** | **17** |

---

## 八、架构与实现核实记录

1. **`INV-05` 前端 `Step[]` 复用链路实测核实**：C 端由 `chat/pages/index.vue` 经 `turnSteps.ts` 构建 `Step[]` 传入 `MessageTimeline.vue`（复用 `stepView`/`useToolView`）；管理端 `SessionTrace.vue` 直接复用 `turnSteps.ts` 与 `stepView.ts`；全仓 `xxl-ai-ui/src/` 下零 `MessagePart` 残留。
2. **Phase 2 底层实现观察**：
   - `LlmChatTool#stream` 与 Reactor `Flux.toIterable()` 默认 `batchSize=256` 预取，同步极短窗口内紧跟正文发射 `error` 可能提前抛出而丢弃前序块。
   - `LlmChatTool#stream` 单块命中 `FILTERED` 时 `isFailure` 位于 `step.start` 之前，首块带正文+`FILTERED` 不会回调 `onStepError`（仍正常抛异常交上层重试）。
3. **Phase 3–6 低危边界核实记录（未单独设预期缺陷）**：
   - **`SpaceServiceImpl#saveUserSpaces`**：未对 `spaceIds` 去重且无 `@Transactional`，重复 ID 触发唯一索引冲突时前面 `deleteByUserId` 已提交可能清空授权；**`AgentServiceImpl#deleteByIds`** 已于上游 `76f3612a` 修正注释并调整为先清理运行时与级联数据再删 Agent 主记录。
   - **`XxlRoleEnum`**：`getResources` 返回内部可变 `ArrayList`（Javadoc 称不可变视图）；`getResourcesAll()` 未去重（35 项含 15 项重复）。
   - **`UserController#add/update`**：标注 `@XxlLog`，`XxlLogAspect` 会将未脱敏入参 `UserDTO`（含明文密码）写入 `xxl_ai_log`；`updateProfile` 在校验 DB 前先写 `XxlSsoHelper.loginUpdate`。
   - **`MemoryTool#normalizeMarkdown`**：正则规则可能误拆 `URL#anchor`、`C#` 及 `"中文-英文"` 等正常文本。
   - **`xxl-ai-ui/src/router/index.ts`**：第 108 行白名单先放行 `/login`，导致第 114 行已登录跳转首页成为死代码；`path.startsWith('/chat')` 可能误放行 `/chat-xxx`。
   - **`xxl-ai-ui/package-lock.json`**：已通过 `npm install --save-dev --save-exact` 精确固化 `vitest: '5.1.2'`、`jsdom: '29.1.1'`、`@vue/test-utils: '2.6.0'`（该文件被仓库 `.gitignore:17` 忽略，故不出现在 `git status` 中）。
   - **i18n 对称性**：`zh.json` 与 `en.json` 12 个顶层模块顺序、574 个拍平叶子键及全部插值占位符 100% 一致且全部非空（`baf77ce3` 已移除原 `components.upload.suffix`）。

---

## 九、缺陷总台账（原 40 个编号：已修复/关闭 2 项，剩余 38 个未修编号 / 57 条锁定断言）

### 9.1 既有架构偏差（`ARCH-C01..ARCH-C07`，共 7 项）

| 缺陷编号 | 级别 | 涉及 Phase | 锚点（文件与方法） | 缺陷现象与风险 | 锁定测试 | 状态 |
|---|---|---|---|---|---|---|
| **ARCH-C01** | **P0 安全** | Phase 3 / 4 | `agent` / `supplier` / `supplier/model` / `mcp` / `skill` / `knowledge` / `memory` / `McpToolFactory`（全仓 9 组跨空间 IDOR） | Controller 仅校 header `xxl-space-id`，未复核目标记录 `space_id`（`knowledge/base/delete` 与 `knowledge/doc/delete` 循环跳过后仍删原始 `ids`；`McpToolFactory` 漏检 `mcp.spaceId`） | `AgentServiceAndControllerTest` · `SupplierServiceAndControllerTest` · `SkillServiceAndFileTest` · `McpHarnessAndServiceTest` · `KnowledgeServiceAndControllerTest` · `MemoryHarnessAndServiceTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C02** | **P0 安全** | Phase 3 | `ConfigController`（6 方法）· `LogController`（7 方法）· `FileController#upload` | 管理端系统配置与日志接口仅标裸 `@XxlSso`，缺失 `permission="system:config"` / `"system:log"`；`FileController#upload` 完全漏标 `@XxlSso` | `ControllerPermissionMatrixTest`（×3） | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C03** | **P0 安全** | Phase 3 | `SupplierAdaptor#adapt2dto` · `SupplierServiceImpl#load` / `listBySpace` | 列表、详情及下拉接口原样透出明文 `apiKey`，叠加 `ARCH-C01` 可跨空间窃取全平台密钥 | `SupplierEnumsAndAdaptorTest` · `SupplierServiceAndControllerTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C04** | **P0 稳定** | Phase 1 | `ChatSseMessageQueueTool#processIfFinished` · `ChatTool#submit` | ① JVM 时间减 MySQL UTC `add_time`（差 8h）致新消息瞬间误杀超时；② `submit()` 入队前未预标活存在竞态窗口 | `ChatSseMessageQueueToolTest` · `SessionToolTimeoutTest` · `ChatToolTest` | **已修复**（上游 `9a9d47e5` 以 DB `NOW()` 比较 + `timeoutIfStale` 条件抢占 + `ChatAliveTool` owner 任务租约重构根治；已移除 `@ExpectedDefect`） |
| **ARCH-C05** | **P0 安全** | Phase 1 | `ChatSessionController`（6 接口）· `ChatServiceImpl#send` | 公开端会话读/改/删及发消息缺少 `uuid + visitorId` 归属校验，凭递增 `sessionId` 可越权读写或投递他人会话 | `ChatSessionControllerTest` · `ChatServiceImplTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C06** | **P1 性能** | Phase 4 | `RagTraceAdvisor#before` · `getOrder` | `getOrder()` 透传 `0`（晚于 `ToolCallAdvisor`）且无单轮去重，多步工具循环内相同 `query` 重复检索 K+1 次 | `RagHarnessTest` | `@ExpectedDefect` 锁定（待提 PR） |
| **ARCH-C07** | **P1 观测** | Phase 1 / 2 | `RagTraceAdvisor` · `ModelRequestAdvisor` · `ChatTool#handleTask` | 洋葱链中 `RagTraceAdvisor#before` 先开 Step 1 并冻结 `requestTrace=null`，导致 `step=1` 缺失 `llm_data.request` 且后续错位 | `ChatToolTest`（`U2-W01`） | `@ExpectedDefect` 锁定（待提 PR） |

### 9.2 单测发现与锁定缺陷（`DEFECT-C01..DEFECT-C33`，共 33 项）

| 缺陷编号 | 级别 | 发现 Phase | 锚点（文件与方法） | 缺陷现象与风险 | 锁定测试 |
|---|---|---|---|---|---|
| **DEFECT-C01** | **P1 一致** | Phase 3（待办 #8） | `ConfigServiceImpl#update/delete` | 改/删配置未驱逐 30s 本地 `configCache`，立即读取仍命中旧值 | `FrameworkServicesTest` |
| **DEFECT-C02** | **P1 安全** | Phase 1 | `SessionServiceImpl#deleteMsg` | 未校验 `ids` 归属目标 `sessionId`，可直接越权删除他会话事件 | `SessionServiceImplTest` |
| **DEFECT-C03** | **P2 一致** | Phase 2 | `ChatFileKindEnum#uploadable` | 注释禁音视频作附件，但实现 `this != OTHER` 错误放行 `AUDIO`/`VIDEO` | `ChatFileKindEnumTest` |
| **DEFECT-C04** | **P2 健壮** | Phase 2 | `SupplierApiTool#normalize` | 未去尾 `/` 导致拼出 `//models` 双斜杠路径 | `SupplierApiToolTest` |
| **DEFECT-C05** | **P1 崩溃** | Phase 3 | `UserServiceImpl#updatePwd` | 校验空密码漏写 `return`，传 `null` 直接 `NullPointerException` | `FrameworkServicesTest` |
| **DEFECT-C06** | **P0 安全** | Phase 3 | `UserServiceImpl#update` | 仅比对入参 `dto.username`，伪造 `username` 可绕过自改保护禁用/降权自身 | `FrameworkServicesTest` |
| **DEFECT-C07** | **P1 安全** | Phase 3 | `UserServiceImpl#loadProfile` | 使用 `UserAdaptor.adapt2dto(user, true)` 向前端返回 SHA-256 密码哈希 | `FrameworkServicesTest` |
| **DEFECT-C08** | **P2 一致** | Phase 3 | `SupplierModelServiceImpl#importRemote` | 批内插入后未更新 `existSet`，`["gpt-4", " gpt-4 "]` 重复入库 | `SupplierServiceAndControllerTest` |
| **DEFECT-C09** | **P2 观测** | Phase 3 | `XxlLogAspect#around` | 异常分支未赋值 `endTime`，日志写入约 `-1.7e12ms` 巨大负耗时 | `FrameworkWebComponentsTest` |
| **DEFECT-C10** | **P2 缺陷** | Phase 3 | `Ip2regionUtil#getIp` | 多级代理 `X-Forwarded-For` 未按逗号拆首跳，归属地查询恒 `null` | `FrameworkUtilsTest` |
| **DEFECT-C11** | **P0 崩溃** | Phase 4 | `McpClientTool#parseStringMap/parseHeadersString` | 非 JSON 对象字符串 `headers` 互递归导致 `StackOverflowError` | `McpHarnessAndServiceTest` |
| **DEFECT-C12** | **P1 稳定** | Phase 4 | `McpClientTool#listTools` | 瞬时异常后仍将空列表写入 `toolsCache`，导致工具永久不可用 | `McpHarnessAndServiceTest` |
| **DEFECT-C13** | **P1 数据** | Phase 4 | `KnowledgeDocServiceImpl#update` | 仅改文档名不改正文时未拷回原 `status`/`chunkCount`，向量化状态被清零 | `KnowledgeServiceAndControllerTest` |
| **DEFECT-C14** | **P1 并发** | Phase 4 | `MemoryArchiveTool#tick` | 锁释放直接 `delete(LOCK_KEY)` 无 Lua CAS，超 60s 后可能误删他节点锁 | `MemoryHarnessAndServiceTest` |
| **DEFECT-C15** | **P1 缺陷** | Phase 4 | `SampleMcpTool.ExprParser` / `calculator` | ① `expr`/`term` 未 `skipSpaces` 致 `"1 + 2"` 报错；② 除零抛未捕获 `ArithmeticException` | `SampleMcpToolTest`（×2） |
| **DEFECT-C16** | **P1 崩溃** | Phase 4 | `SkillFileServiceImpl#rename/move/saveContent` | Controller 允许空 body，Service 未判 `dto == null` 抛 NPE | `SkillServiceAndFileTest` |
| **DEFECT-C17** | **P1 功能** | Phase 4 | `McpServiceImpl#normalizeConfig` | `config` 非空但缺 `url` 时未回填 `dto.url`，运行期报配置不完整 | `McpHarnessAndServiceTest` |
| **DEFECT-C18** | **P2 边界** | Phase 4 | `SkillArchiveParser#locateSkillRoots` | 未过滤 `entry.isDirectory()`，同名 `SKILL.md/` 目录遮蔽真实技能 | `SkillArchiveParserTest` |
| **DEFECT-C19** | **P1 状态** | Phase 5 | `useChatStream.ts:242-251` | SSE 空行派发后未把 `eventName` 复位为 `'message'`，后续缺省事件误分发 | `chatComposables.test.ts` |
| **DEFECT-C20** | **P1 挂起** | Phase 5 | `store/modules/tagsView.ts:296-322` | `delRightTags` / `delLeftTags` 目标不存在时 Promise 永不 settle | `stores.test.ts` |
| **DEFECT-C21** | **P2 规范** | Phase 5 | `utils/fileTypes.ts:34-36` | `UPLOAD_ACCEPT` 剥离了前导 `.`，不符合 HTML `<input accept>` 规范 | `coreUtils.test.ts` |
| **DEFECT-C22** | **P2 缺陷** | Phase 5 | `utils/common.ts:125` | `getNormalPath` 仅替换首处 `//`，`'//a//b/'` 返回 `'/a//b'` | `coreUtils.test.ts` |
| **DEFECT-C23** | **P2 边界** | Phase 5 | `utils/validate.ts:46` | `isEmpty` 使用松散相等 `value == ''`，`0`/`false`/`[]` 误判为空 | **已关闭**（上游 `baf77ce3` 升级 UI 死代码清理已移除 `validate.ts#isEmpty`） |
| **DEFECT-C24** | **P1 交互** | Phase 5 | `utils/codeBlock.ts:123, 179-184` | ① 点击 `.code-copy` 内 `<svg>` 被 `HTMLElement` 过滤忽略；② 流式重渲染旧定时器先删 `copyFeedback` 致新按钮永久卡 `.copied` | `markdownAndCodeBlock.test.ts`（×2） |
| **DEFECT-C25** | **P2 泄漏** | Phase 5 | `utils/clipboard.ts:11-33` | `fallbackCopy` 无 `try/catch/finally`，`execCommand` 抛错时 reject 且残留 `textarea` | `markdownAndCodeBlock.test.ts` |
| **DEFECT-C26** | **P2 缺陷** | Phase 5 | `utils/markdown.ts:213` | `mediaInfoOf` 路径非媒体后缀（如 `.do`）短路跳过 query 中的 `filename=demo.mp4` | `markdownAndCodeBlock.test.ts` |
| **DEFECT-C27** | **P2 安全** | Phase 5 | `i18n/index.ts:29` | `setLang` 用 `value in bundles` 而非 `Object.hasOwn`，放行原型链键 `'toString'` | `i18n.test.ts` |
| **DEFECT-C28** | **P2 状态** | Phase 5 | `chat/utils/turnSteps.ts:299-304` | `applyThinking` / `appendNotice` 收到显式新 `stepNo=2` 时误挂入 step 1 | `stepAndTurnSteps.test.ts` |
| **DEFECT-C29** | **P1 分页** | Phase 6 | `components/Pagination/index.vue:108-115` | ① 越界回退第 1 页时 `pagination` payload 的 `page` 仍为旧页码；② 判越界公式 `page*limit > total` off-by-one | `SpaceSelectAndPagination.test.ts`（×2） |
| **DEFECT-C30** | **P1 渲染** | Phase 6 | `SessionTrace.vue:184-195, 246-251` | ① 同会话翻页未同步清理 `expandedKeys`；② `numericEntries` 将 `null` 误渲染为 `0` | `SessionTrace.test.ts`（×2） |
| **DEFECT-C31** | **P2 竞态** | Phase 6 | `SessionObservationPanel.vue:142-189` | 旧会话请求飞行中切换 `sessionId`，`polling` 锁吞掉新会话首查 | `ToolPanels.test.ts` |
| **DEFECT-C32** | **P2 竞态** | Phase 6 | `WorkspaceFilePanel.vue:199-214` | `selectFile` 缺过期路径校验，慢文件 A 的迟到响应覆盖快文件 B | `ToolPanels.test.ts` |
| **DEFECT-C33** | **P2 泄漏** | Phase 6 | `ThinkingTicker.vue:75-89` | `onMounted` 的 `nextTick` 执行前卸载无守卫，仍启动永不停止的 `rAF` | `MarkdownAndWidgets.test.ts` |

### 9.3 P0 级缺陷深度剖析（全量 7 项，重点展开 Phase 3–4 的 5 项）

> **原 7 个 P0 总览（现剩余未修 6 项）**：`ARCH-C01`（全仓 9 组跨空间 IDOR）、`ARCH-C02`（管理端权限注解缺失与上传缺口）、`ARCH-C03`（供应商明文 `apiKey` 泄漏）、~~`ARCH-C04`~~（Phase 1：MySQL UTC vs JVM 时区差 8h 超时误杀及入队竞态，**已于上游 `9a9d47e5` 修复关闭**）、`ARCH-C05`（Phase 1：C 端公开会话接口缺少 `visitorId` 归属校验）、`DEFECT-C06`（`UserServiceImpl#update` 自改保护绕过）、`DEFECT-C11`（`McpClientTool` 解析畸形 `headers`/`env` 互递归 `StackOverflowError`）。
>
> **排期说明**：Phase 3–4 命中的 5 个 P0 中，前 4 项均属安全防线缺陷，第 5 项（`DEFECT-C11`）仅在手工填入畸形非 JSON 对象 `headers`/`env` 时触发、日常场景偏低频；按当前排期，这 5 项统一暂留至安全加固批（Batch 2）集中处理，优先推进第十一节 Batch 1 的核心主链路功能缺陷。

#### 1. `ARCH-C01`：全仓 9 组跨空间 IDOR 水平越权（P0 安全，Phase 3 / 4）

- **9 组失守点明细**：
  1. **Agent**（`AgentController.java#L54-L154`）：`load` 完全无 `spaceId` 校验；`delete`/`update`/`publish`/`unpublish` 仅校验请求头 `xxl-space-id`，未将 `spaceId` 传入 Service 核验目标 Agent 归属。
  2. **Supplier**（`SupplierController.java#L57-L106`）：`load` 无空间校验；`delete`/`update` 未向 Service 传入 `spaceId`。
  3. **SupplierModel**（`SupplierModelController.java#L41-L135`）：6 个接口（`pageList`/`insert`/`delete`/`update`/`listBySupplier`/`importRemote`）均未校验 `supplierId` 或模型所属供应商归属当前空间。
  4. **MCP 管理**（`McpController.java#L72-L97`）：`delete`/`update` 未向 Service 传递 `spaceId`。
  5. **SKILL 管理**（`SkillController.java#L85-L110`）：`delete`/`update` 未向 Service 传递 `spaceId`。
  6. **KnowledgeBase 删库**（`KnowledgeBaseServiceImpl.java#L92-L112`）：循环内遇到 `knowledgeBase.getSpaceId() != spaceId` 仅 `continue` 跳过向量与文件清理，循环结束后却直接调用 `knowledgeBaseMapper.deleteByIds(ids)` 将未过滤的原始 `ids`（含他空间记录）整批删除。
  7. **KnowledgeDoc 删文档**（`KnowledgeDocServiceImpl.java#L112-L137`）：与删库同款问题——校验通过才清理向量与文件，最后直接 `knowledgeDocMapper.deleteByIds(ids)` 删掉他空间文档记录。
  8. **KnowledgeDoc 分页**（`KnowledgeDocController.java#L47-L61`）：`pageList` 未校验入参 `baseId` 所属空间，传任意 `baseId` 即可读取他空间文档列表。
  9. **Memory 删除 & MCP 运行时**：`MemoryController.java#L71-L81` 的 `delete` 未传 `spaceId`；`McpToolFactory.java#L60-L71` 的 `buildTools(Agent)` 仅过滤 `mcp.getStatus() == 1`，漏检 `mcp.getSpaceId() != agent.getSpaceId()`。
- **本质原因**：多租户隔离仅停留在 Controller 层调用 `spaceService.checkSpace(request, spaceId)` 校验“用户是否有权访问请求头声明的空间”，未将 `spaceId` 贯穿为 Service 数据归属核验与 Mapper SQL 的 `AND space_id = #{spaceId}` 约束；批量删除中“循环校验”与“最终 SQL 删除”相互脱节。
- **修复思路**：
  1. 全链路收口签名：所有按 `id`/`ids`/`supplierId`/`baseId` 读、写、删、发布的 Controller 统一透传 `spaceResp.getData().getSpaceId()` 至 Service，并补全 `agent/load`、`supplier/load` 的 `checkSpace`。
  2. Service 归属核验 + 批量过滤：单条操作先查库核验 `entity.getSpaceId() == spaceId`（子表模型/文档核验父资源归属）；批量删除仅删过滤后的 `validIds`（或任一越权即整批拒绝），绝不对原始 `ids` 落库。
  3. SQL 纵深防御：业务 `*Mapper.xml` 的 `update`/`deleteByIds`/`load` 统一追加 `AND space_id = #{spaceId}`。
  4. 运行时防线：`McpToolFactory#buildTools` 增加 `if (mcp.getSpaceId() != agent.getSpaceId()) { continue; }`，与 `RagTool` 对齐。

#### 2. `ARCH-C02`：管理端系统接口垂直越权与文件上传鉴权缺口（P0 安全，Phase 3）

- **具体锚点与现象**：
  - `ConfigController.java` 全 6 个方法（`pageList`/`load`/`loadByKey`/`insert`/`delete`/`update`）仅标注裸 `@XxlSso`；
  - `LogController.java` 全 7 个方法（`index`/`pageList`/`load`/`insert`/`delete`/`update`/`export`）仅标注裸 `@XxlSso`；
  - `FileController.java#L40` 的 `upload` 完全漏标 `@XxlSso`，且上传白名单包含 `.html`/`.htm` 并落盘至免 SSO 的 `/profile/**` 静态目录。
- **本质原因**：核查 `XxlSsoNativeInterceptor#preHandle` 字节码确认，缺省注解或裸 `@XxlSso` 虽默认 `needLogin=true`，但 `permission` 为空、不执行任何 RBAC 权限校验。尽管 `XxlRoleEnum` 仅给 `ADMIN` 分配了 `system:config` / `system:log` 菜单权限，前端隐藏入口但后端放行，导致任意普通 `USER` 登录账号可垂直越权读写删全站系统配置、导出/删除全站操作日志；`FileController#upload` 缺显式权限声明且允许 `.html/.htm` 直出，易形成同源存储型 XSS。
- **修复思路**：
  1. `ConfigController` 全 6 个方法补齐 `@XxlSso(permission = "system:config")`（未登录读取验证码/语言已走独立 `IndexController#loadBaseConfig`，无冲突）；
  2. `LogController` 全 7 个方法补齐 `@XxlSso(permission = "system:log")`；
  3. `FileController#upload` 显式补齐 `@XxlSso`（按实际调用方确认是否附加权限码），并从 `DEFAULT_ALLOWED_EXTENSION` 移除 `html`/`htm`，或为 `/profile/**` 补齐 `Content-Security-Policy: sandbox` 与 `X-Content-Type-Options: nosniff`。

#### 3. `ARCH-C03`：供应商明文 `apiKey` 全链路泄漏（P0 安全，Phase 3）

- **具体锚点与现象**：`SupplierAdaptor#adapt2dto`（`SupplierAdaptor.java#L38-L55`）直接将 `supplier.getApiKey()` 原样写入 `SupplierDTO`；`SupplierServiceImpl#load` / `listBySpace`（`SupplierServiceImpl.java#L65-L70`）直接返回数据库实体 `Supplier`，将明文 `apiKey` 及可能含鉴权令牌的 `headers` 一并下发前端（下拉接口仅标裸 `@XxlSso`）。叠加 `ARCH-C01` 可跨空间窃取全平台模型密钥。
- **本质原因**：持久化实体与对外视图 DTO 未隔离；同时 `SupplierMapper.xml#L52-L62` 的 `update` 语句无条件覆盖 `api_key = #{apiKey}`，隐式依赖前端回填原明文提交，倒逼后端接口向浏览器下发明文密钥。
- **修复思路**：
  1. **出站脱敏/裁剪**：`SupplierAdaptor#adapt2dto` 对 `apiKey` 统一脱敏（如 `sk-****abcd`）并可补充 `hasApiKey` 只读标记；`SupplierController#load` 改返回脱敏 `SupplierDTO`；`listBySpace` 改返回不含 `apiKey`/`headers` 的轻量下拉项。
  2. **入站留空不覆盖**：`SupplierServiceImpl#update` 在入参 `apiKey` 为空或为脱敏占位符时保留库内原值（配合 `SupplierMapper.xml` 条件更新 `<if test="apiKey != null and apiKey != ''">api_key = #{apiKey},</if>`），仅明确输入新密钥时覆盖。
  3. **内部调用保持直读**：`SupplierServiceImpl#loadRuntime` 内部仍直读数据库明文供 `LlmModelFactory` / `SupplierApiTool` 使用。

#### 4. `DEFECT-C06`：`UserServiceImpl#update` 绕过自改保护（P0 安全，Phase 3）

- **具体锚点与现象**：`UserServiceImpl.java#L148-L152` 禁止修改当前登录账号时采用 `if (loginUserName.equals(user.getUsername()))`，其中 `user` 直接由客户端请求体 `UserDTO` 转换而来；攻击者提交自身 `id` 但篡改或留空 `dto.username` 即可绕过防线修改自身状态、角色与空间授权。
- **本质原因**：将不可信的客户端入参字段 `dto.username` 作为权限/防自改判定依据，未按更新主键 `id` 回查数据库真实记录。
- **修复思路**：入口先查库 `User existUser = userMapper.load(user.getId());`（不存在直接返回失败），改为比对 `loginUserName.equals(existUser.getUsername())`，并将待更新实体的 `username` 锁回 `existUser.getUsername()` 防止顺带改名。

#### 5. `DEFECT-C11`：`McpClientTool` 解析异常 `headers`/`env` 互递归 `StackOverflowError`（P0 崩溃，Phase 4）

- **具体锚点与现象**：`McpClientTool.java#L335-L384` 中，`parseStringMap(JsonElement)` 遇到 `element.isJsonPrimitive()` 时调用 `parseHeadersString(element.getAsString())`，而后者经 Gson 解析后又无条件递归调回 `parseStringMap(el)`。当 `config.headers` 或 `env` 为任意非 JSON 对象原始值字符串（如 `"abc"`、`123`、`true` 或 `"\"hello\""`）时无限互调直至爆栈抛出 `StackOverflowError`；由于是 `Error` 而非 `Exception`，直接穿透 `parseConfig` 中的 `catch (Exception)` 打断请求或 Worker 线程。（注：真实业务中手动配置此类畸形 JSON 原始值的场景偏低频。）
- **本质原因**：为兼容“JSON 对象”与“字符串化 JSON 对象”两种写法，误用无深度上限与类型收口的互递归，未将“解包一层字符串”与“遍历 `JsonObject`”拆为单向调用。
- **修复思路**：抽取单层辅助方法 `extractStringMap(JsonObject obj)` 负责遍历键值；`parseStringMap` 仅分派 `isJsonObject()` → `extractStringMap` 或字符串 primitive → `parseHeadersString`；`parseHeadersString` 解析得到 `el` 后**仅当 `el != null && el.isJsonObject()` 时调用 `extractStringMap`**，彻底断开回到 `parseStringMap` 的环，栈深度恒为 `O(1)`。

### 9.4 P1 / P2 核心功能缺陷分档清单（Phase 1–6 全量 33 项）

> 原 40 个总缺陷中，`ARCH-C04`（P0）已于上游 `9a9d47e5` 修复、`DEFECT-C23`（P2）已随 `baf77ce3` 死代码删除关闭；当前剩余未修 **38 个唯一编号**（6 项 P0 + 32 项 P1/P2，三档 `11 + 9 + 12 = 32`）。

#### 第一档：直接影响核心主链路功能（11 项，建议 Batch 1 优先修复）

| 编号 | 级别 / 阶段 | 核心功能域 | 源码锚点 | 用户可见故障与根因 | 简明修复方案 |
|---|---|---|---|---|---|
| **DEFECT-C12** | P1 / Phase 4 | MCP 工具调用 | `McpClientTool.java#L69-L91` | 首次 `tools/list` 遇瞬时超时/重启后，`catch` 之外仍将空列表写入无 TTL 的 `toolsCache`，导致绑定该 MCP 的 Agent **永久找不到任何工具** | 详见 10.2：`toolsCache.put` 移入 `try` 成功分支 + `update` 调 `evict`（进阶对齐桌面端 5min 失败冷却） |
| **DEFECT-C17** | P1 / Phase 4 | MCP 配置保存 | `McpServiceImpl.java#L223-L241` | 远程 MCP 同时填 `url` 与非空 `config`（如仅含 `headers`）时，校验放行但 `normalizeConfig` 未把 `url` 回填进 `configObj`，运行期报“配置不完整” | `configObj != null` 且远程类型缺失 `url` 时，补写 `url`（及 `transport`）进 `configObj` 后序列化落库 |
| **DEFECT-C13** | P1 / Phase 4 | 知识库文档维护 | `KnowledgeDocServiceImpl.java#L143-L165` · `KnowledgeDocMapper.xml#L70-L77` | 对已向量化文档**仅修改文档名**时，`!contentChanged` 分支未拷回原 `status`/`chunkCount`，SQL 直接将其覆盖清零为 `0（未处理）` | `!contentChanged` 分支显式回填 `existDoc.getStatus()` 与 `existDoc.getChunkCount()` |
| **ARCH-C06** | P1 / Phase 4 | Agent + RAG + 工具循环 | `RagTraceAdvisor.java#L96-L99` | `getOrder()` 透传 `0` 位于 `ToolCallAdvisor` 内层且无去重，单轮调 `K` 次工具即重复向量检索 `K+1` 次，浪费 Embedding 成本并堆叠重复卡片 | 详见 10.1（推荐方案 2：对齐桌面端改为轮前显式检索 1 次） |
| **ARCH-C07** | P1 / Phase 1–2 | RAG 对话观测 | `RagTraceAdvisor.java#L54-L64` · `ChatTool.java#L469-L488` · `ModelRequestAdvisor.java#L38-L49` | 绑知识库时 `RagTraceAdvisor#before` 先开 Step 1 并冻结 `requestTrace=null`，导致 `step=1` 的 `llm_data.request` 恒缺失且后续错位 | 详见 10.1（推荐方案 2：检索与模型步骤解耦，天然根治） |
| **DEFECT-C04** | P2 / Phase 2 | 供应商对接 / 拉取模型 | `SupplierApiTool.java#L224-L226` | `normalize` 只 `trim()` 未去尾 `/`，填写 `https://api.openai.com/v1/` 会拼出 `//models`，在严格网关下直接 404 | `normalize` 改为 `baseUrl.trim().replaceAll("/+$", "")` |
| **DEFECT-C29** | P1 / Phase 6 | 后台全站列表分页 | `Pagination/index.vue#L108-L116` | ① 越界公式 `currentPage * val > total` 多算一页（off-by-one）；② 重置 `currentPage.value = 1` 后立刻用未同步旧页码发 `pagination` 事件，致页码显示第 1 页却拉旧页返回空表 | 公式改为 `(currentPage.value - 1) * val >= props.total`；先算局部变量 `nextPage` 再统一 `emit('pagination', { page: nextPage, limit: val })` |
| **DEFECT-C24** | P1 / Phase 5 | 对话代码块复制按钮 | `codeBlock.ts#L45-L58, L123-L127` | ① 点中按钮内 `<svg>` 图标被 `!(target instanceof HTMLElement)` 忽略毫无反应；② 流式重渲染旧定时器先删 `copyFeedback`，致新按钮永久卡“已复制” | ① 改为 `!(target instanceof Element)`；② 仅在对应按钮仍连接或 `expiry` 精确匹配时删除并还原样式 |
| **DEFECT-C19** | P1 / Phase 5 | C 端 SSE 流式接收 | `useChatStream.ts#L242-L253` | 空行派发具名事件（如 `thinking`/`tool`/`ping`）后未将 `eventName` 复位为 `'message'`，后续无 `event:` 行的默认正文帧被错路由 | 空行派发结束后补一行 `eventName = 'message'` |
| **DEFECT-C28** | P2 / Phase 5 | C 端多步思考/提示展示 | `turnSteps.ts#L298-L307` | `applyThinking` / `appendNotice` 收到显式新 `stepNo=2` 时因上一步无工具调用（`!hasRoundTool(last)`）误并入 Step 1，时间线错位 | 显式传入 `stepNo > 0` 且未命中已有步骤时，直接 `createStep(turn, stepNo)` |
| **DEFECT-C15** | P1 / Phase 4 | 示例 MCP（`xxl-ai-sample`） | `SampleMcpTool.java#L41-L108` | 官方联调 `calculator` 工具：① `"1 + 2"` 带空格表达式必报错“非法字符”；② 除零抛未捕获 `ArithmeticException` | `expr()`/`term()` 循环前补 `skipSpaces()`；外层捕获 `ArithmeticException` 返回友好提示 |

#### 第二档：特定场景下影响功能 / 并发 / 数据一致性（9 项，建议 Batch 3 按需修复）

| 编号 | 级别 / 阶段 | 模块 / 锚点 | 问题与触发场景 | 简明修复思路 |
|---|---|---|---|---|
| **DEFECT-C01** | P1 / Phase 3 | `ConfigServiceImpl#update/delete` | 改/删系统配置未驱逐 30s 本地 `configCache`，30 秒内读取命中旧值（同待办 #8） | 写入/删除成功后驱逐对应 key（多节点可配合广播） |
| **DEFECT-C05** | P1 / Phase 3 | `UserServiceImpl#updatePwd` | 校验空旧密码/新密码漏写 `return`，传 `null` 直接 NPE | 两个校验分支补 `return` |
| **DEFECT-C14** | P1 / Phase 4 | `MemoryArchiveTool#tick` | 集群部署单次归档超 60s 锁 TTL 时直接 `delete(LOCK_KEY)` 误删他节点锁 | 锁值写入唯一 token，释放改用 Lua CAS 脚本原子删 |
| **DEFECT-C16** | P1 / Phase 4 | `SkillFileServiceImpl` | `rename`/`move`/`saveContent` 未判 `dto == null`（Controller 允许空 body），直接 NPE | 入口补空值校验并返回失败提示 |
| **DEFECT-C21** | P2 / Phase 5 | `utils/fileTypes.ts#L34-L36` | `UPLOAD_ACCEPT` 剥离了前导 `.`，不符合 HTML `<input accept>` 规范，文件弹窗无法过滤 | 保留前导点：`Array.from(UPLOAD_EXTENSION_SET).join(',')` |
| **DEFECT-C30** | P1 / Phase 6 | `SessionTrace.vue#L184-L195, L246-L251` | 同会话翻页未清 `expandedKeys` 残留脏展开态；`null` 指标渲染为 `0` 误导排查 | 翻页监听清空 `expandedKeys`；`null`/`undefined` 过滤或渲染 `—` |
| **DEFECT-C31** | P2 / Phase 6 | `SessionObservationPanel.vue#L142-L189` | 旧会话轮询飞行中切换 `sessionId`，`polling` 锁吞掉新会话首查 | 改为带请求序号或 `sessionId` 令牌校验的取消与重拉 |
| **DEFECT-C32** | P2 / Phase 6 | `WorkspaceFilePanel.vue#L199-L214` | 快速点击慢文件 A → 快文件 B，迟到响应 A 覆盖 B 正文预览 | 响应回填前核验当前选中路径仍等于请求路径 |
| **DEFECT-C10** | P2 / Phase 3 | `Ip2regionUtil#getIp` | 多级代理 `X-Forwarded-For` 未按 `,` 取首跳，线上 IP 归属地恒 `null` | 按逗号切分取首个非 `unknown` IP |

#### 第三档：非核心边缘瑕疵与偏安全项（13 项，可暂缓或随安全批处理）

- **偏安全项（3 项，建议并入 Batch 2 安全加固批）**：`DEFECT-C02`（`SessionServiceImpl#deleteMsg` 未校 `ids` 归属目标 `sessionId`）、`DEFECT-C07`（`UserServiceImpl#loadProfile` 返回 SHA-256 密码哈希）、`DEFECT-C27`（`i18n/index.ts#L29` `setLang` 用 `value in bundles` 放行原型链键 `'toString'`）。
- **边缘 / 口径项（10 项，可暂缓）**：
  - 后端 4 项：`DEFECT-C03`（`ChatFileKindEnum#uploadable` 注释禁音视频但代码放行，与前端口径待统一）、`DEFECT-C08`（远程模型批内含空格重复名未去重）、`DEFECT-C09`（`XxlLogAspect` 异常分支未赋 `endTime` 致负耗时）、`DEFECT-C18`（ZIP 内同名 `SKILL.md/` 目录遮蔽真实技能）。
  - 前端 5 项未修（+ 1 项已关闭）：`DEFECT-C20`（`tagsView.ts` 关闭左/右侧标签目标不存在时 Promise 永不 settle）、`DEFECT-C22`（`getNormalPath` 仅替换首处 `//`）、~~`DEFECT-C23`~~（已随上游 `baf77ce3` 删除死代码关闭）、`DEFECT-C25`（`clipboard.ts` `fallbackCopy` 异常残留 `textarea`）、`DEFECT-C26`（`markdown.ts` `.do?filename=demo.mp4` 路径短路跳过 query）、`DEFECT-C33`（`ThinkingTicker.vue` 极速卸载泄漏 `rAF`）。

---

## 十、双端架构对照专题（云端 `xxl-ai-api` vs 桌面端 `xxl-ai-desk`）

### 10.1 专题一：RAG 设计实现对比与云端 RAG 修复方案

#### 两大关键事实澄清

1. **两端均未将 RAG 注册为大模型工具（非 Agentic RAG）**：桌面端 `registry.ts`（`fileTerminal` / `browser` / `skill` / `interaction` + MCP）与云端 `ToolAssemblyTool`（`Read/Write/Edit/Bash` + Skill + MCP）均未把知识库检索暴露为 `ToolCallback` / Function Calling 工具。前端会话与观测页出现的检索卡片（云端 `KnowledgeRetrieval` / 桌面端 `search_knowledge`）只是**在展示层借用了 `source=rag` 的只读工具事件外壳**，大模型本身无权决定是否检索或改写 query。
2. **两端当前均无相似度阈值过滤（仅按 `topK` 硬取）**：云端 `KnowledgeBase.java#L17-L20` 仅含 `chunkSize`/`chunkOverlap`/`topK`（默认 5），`RagTool.java#L291-L293` 构建 `SearchRequest` 未设 `similarityThreshold`（Spring AI 默认 `0.0` 全放行）；桌面端 `retrievalService.ts#L82-L105` 同样无阈值，按余弦相似度降序取每库 `topK` 条后再按总字符上限 `KNOWLEDGE_CONTEXT_MAX_CHARS` 裁剪。

#### 6 维设计与实现对比表

| 对比维度 | 桌面端 `xxl-ai-desk`（`2026-11 ~ 12` 重构） | 云端 `xxl-ai-api`（`2026-09` 早期实现） |
|---|---|---|
| **1. 检索触发时机** | 进入模型循环前，主进程显式调用 1 次 `retrieveTurnKnowledge`（`harness/main/loop/turn.ts#L459-L463`），整轮无论调多少次工具**绝对只查 1 次** | 挂载在 Spring AI `ChatClient` 的 Advisor 责任链（`RagTool.java#L285-L299` 用 `RagTraceAdvisor` 包装 `QuestionAnswerAdvisor`），每次过链都会拦截触发 |
| **2. 向量存储与引擎** | 零中间件：SQLite `BLOB` 存 `Float32Array`（`knowledge/main/schema.ts#L34-L44`），JS 内存全库计算余弦相似度（`retrievalService.ts#L50-L108`） | 企业级向量库：Redis Stack（RediSearch db 0）或 Milvus，经 Spring AI `VectorStore` 抽象并按库 LRU 缓存 5 分钟 |
| **3. 多知识库协作** | 统一一次调度：同嵌入模型跨多库复用 1 次 query 向量（`vectorCache`），召回后**全局按相似度重排**，并按总字符上限 `KNOWLEDGE_CONTEXT_MAX_CHARS` 裁剪 | 逐库独立挂载（`ContentTool.java#L204-L234`）：绑 `N` 个库即挂 `N` 个 `QuestionAnswerAdvisor`，各自算 Embedding、各自改写 Prompt，无跨库重排与总字数预算 |
| **4. 注入 Prompt 方式** | 附带 `[1] 库名 / 文档名` 来源头传给 Worker，在 `harness/worker/loop/index.ts#L294-L297` **仅首轮（`first === true`）拼到本轮 User Message 前**，不污染 System Prompt | 由 Spring AI `QuestionAnswerAdvisor` 默认模板在拦截期改写 `ChatClientRequest` 的用户消息内容 |
| **5. 工具循环重复检索（`ARCH-C06`）** | **天然免疫**（轮前查完即止） | **踩坑**：`RagTraceAdvisor#getOrder()`（`#L96-L99`）透传 `0`，位于 `ToolCallAdvisor` 内层，工具循环 `K` 次会重复检索 `K+1` 次 |
| **6. 请求快照绑定（`ARCH-C07`）** | **天然免疫**：检索事件独立落 `stepNo: 1`（`turn.ts#L140-L152`），模型请求快照在 Worker `streamFn`（`loop/index.ts#L106-L119`）抓取，此时已包含 `knowledgeContext` | **踩坑**：`RagTraceAdvisor#before` 先发 `ToolCallEvent(RUNNING)`，触发 `ChatTool#onToolCall` 提前 `onStepStart()` 并把 `StepBuffer.requestTrace` 冻结为 `null`，晚于 `ModelRequestAdvisor` 写入 |

#### 执行时序根因对照

- **桌面端链路（检索与模型步骤完全解耦）**：`主进程 retrieveTurnKnowledge（查 1 次，落 stepNo=1 只读工具事件）` → `拼入本轮 user text` → `Worker streamFn（抓到含 RAG 的完整 requestTrace）` → `LLM / 工具多步循环（不再查库）`。
- **云端链路（Spring AI Advisor 洋葱链耦合）**：`ToolCallAdvisor（外层循环）` → `RagTraceAdvisor#before（order=0）先发 RUNNING → ChatTool 提前开 Step 1 冻结 requestTrace=null` → `ModelRequestAdvisor#adviseStream（order=LOWEST_PRECEDENCE-1）抓到含 RAG 请求但 Step 1 已锁定 null` → 工具回调后下一轮再次穿过 `RagTraceAdvisor#before` 重复查库。

#### 云端 RAG 后续修复双方案

- **方案 1（最小改动，保留 Spring AI Advisor）**：
  1. 将 `RagTraceAdvisor#getOrder()` 调至 `ToolCallAdvisor` 外层，并在 Advisor 内按「本轮助手 `messageId` + `query`」做轮次级结果缓存去重（解决 `ARCH-C06`）；
  2. 在 `ChatTool#onToolCall` 中对 `ToolCallEvent.SOURCE_RAG` 不提前锁死 `requestTrace`，或在 `onModelRequest` 中补写当前 `StepBuffer.requestTrace`（解决 `ARCH-C07`）。
- **方案 2（推荐，对齐桌面端彻底根治）**：
  1. 在 `ChatTool#llmChat` 调用 `llmChatTool.chat()` 之前显式执行 1 次多库 `ragTool.search(...)`：同嵌入模型复用 1 次 query 向量、单库失败降级发 `notice`、多库结果全局按相似度重排并受总字符上限约束、显式写 1 条 `stepNo=1` 的 `SOURCE_RAG` 只读工具事件；
  2. 将带来源标注的命中片段直接拼入本轮用户提问，从 `ChatClient` 链路移除 `QuestionAnswerAdvisor` 耦合——一次性彻底根治 `ARCH-C06` 与 `ARCH-C07`；
  3. **可选增强**：结合业务需要为知识库实体增加可选 `similarityThreshold`（默认 `0.0` 保持兼容），降低无关提问误注入噪音片段的概率。

### 10.2 专题二：MCP 工具缓存污染剖析（`DEFECT-C12`）与桌面端冷却演进对照

- **云端 `McpClientTool#listTools`（`2026-09-06`，`McpClientTool.java#L69-L91`）4 层原因剖析**：
  1. **直接原因**：`toolsCache.put(mcp.getId(), new CachedTools(fp, tools))` 被放在 `try/catch` 之外，导致“远端确实无工具”与“本次超时/网络抖动异常”被一视同仁地写入空列表。
  2. **放大器 1（无 TTL）**：对照同仓库 `RagTool.java#L75` 的 5 分钟过期 `CacheTool.newLRUCache`，`toolsCache` 是裸 `ConcurrentHashMap`，**永不过期**。
  3. **放大器 2（更新不清缓存、异常不断连）**：`McpServiceImpl.java#L85-L112` 仅 `deleteByIds` 调用 `mcpClient.evict(id)`，`update` 未调用；只要指纹不变，空列表会一直锁死到重启 `xxl-ai-api`，且失败后 `clientCache` 中的坏连接也未销毁。
  4. **设计定性**：并非有意设计的“防雪崩负缓存”，而是早期实现遗留的异常吞咽与缓存污染缺陷。
- **桌面端演进印证（`2026-11-29`，`xxl-ai-desk/src/modules/plugin/mcp/worker/client.ts#L42-L67, L251-L295`）**：许雪里后续在桌面端显式拆分了两张表——**成功缓存 `connections`** 与 **失败冷却表 `failures`（`FAILURE_COOLDOWN = 5 分钟`）**。`listTools` 异常时立即 `closeClient(client)` 销毁坏连接，绝不写入 `connections`，而是写入 5 分钟冷却记录；冷却期内快速失败防阻塞，到期自动删除冷却记录重新拉取。
- **云端修复建议**：
  - **短期最小修复**：将 `toolsCache.put(...)` 移入 `try` 成功分支，并在 `McpServiceImpl#update` 成功后补调 `mcpClient.evict(id)`。
  - **进阶对齐桌面端**：增加 5 分钟失败冷却表（`failures`），`listTools` 异常时关闭并移除 `clientCache` 坏连接、写入冷却；连通测试成功时主动清除冷却。

---

## 十一、6-Phase 全部闭环结论与可执行修复路线图

XXL-AI-Cloud（已合并上游 `master` `baf77ce3` / `v2.1.2-SNAPSHOT`）单元测试大纲规划的 **全部 6 个 Phase 已 100% 落地并通过离线门禁验收**（63 个测试类/文件、302 用例：245 passed | 57 expected defect/fail，0 失败 0 错误 0 跳过；生产代码零额外改动）。结合当前优先级，建议按以下三批纯净分支（基于 `upstream/master`）逐批提交 PR，每批合入后同步移除对应 `@ExpectedDefect` / `@SampleExpectedDefect` / `it.fails()` 升级为永久回归测试：

1. **Batch 1（核心主链路功能止血与云端 RAG 修复，优先推进）**：
   - 第一档 11 项：`DEFECT-C12`、`DEFECT-C17`、`DEFECT-C13`、`DEFECT-C04`、`DEFECT-C29`、`DEFECT-C24`、`DEFECT-C19`、`DEFECT-C28`、`DEFECT-C15`，以及云端 RAG `ARCH-C06` / `ARCH-C07`（推荐按 10.1 方案 2 对齐桌面端轮前显式检索一次根治）；
   - （注：原 `ARCH-C04` 已于上游 `9a9d47e5` 以 DB `NOW()` + `timeoutIfStale` + owner 租约重构修复并关闭。）
2. **Batch 2（安全防线统一加固，当前暂留）**：
   - P0 安全项：`ARCH-C01`（全仓 9 组跨空间 IDOR）、`ARCH-C02`（`Config`/`Log`/`File` 权限注解）、`ARCH-C03`（`apiKey` 脱敏与留空保留）、`ARCH-C05`（C 端 `visitorId` 归属）、`DEFECT-C06`（`UserServiceImpl#update` 自改保护）；
   - 低频崩溃边界：`DEFECT-C11`（MCP `headers`/`env` 互递归爆栈）；
   - 3 项 P1/P2 安全项：`DEFECT-C02`、`DEFECT-C07`、`DEFECT-C27`。
3. **Batch 3（特定场景、并发与体验完善）**：
   - 第二档 9 项：`DEFECT-C01`、`DEFECT-C05`、`DEFECT-C14`、`DEFECT-C16`、`DEFECT-C21`、`DEFECT-C30`、`DEFECT-C31`、`DEFECT-C32`、`DEFECT-C10`；
   - 第三档剩余 9 项边缘瑕疵：`DEFECT-C03`、`DEFECT-C08`、`DEFECT-C09`、`DEFECT-C18`、`DEFECT-C20`、`DEFECT-C22`、`DEFECT-C25`、`DEFECT-C26`、`DEFECT-C33`（`DEFECT-C23` 已随上游 `baf77ce3` 删除死代码关闭）；
   - 第八节记录的低危核实项。
