# XXL-AI-Cloud（2.1.1-SNAPSHOT）全模块单元测试大纲

> **文档定位**：云端全模块单元测试蓝图与用例规格大纲——严格承接已落地的需求、架构与 `详设-01 / 详设-02`，并对齐规划中的 `详设-03 ~ 05` 及 E2E 缺陷台账。**本大纲阶段零源码与零测试代码改动**；后续按 Phase 落地测试代码并实跑后，另建 `docs/XXL-AI-Cloud-单元测试指南与缺陷分析报告.md` 沉淀真实测试统计、覆盖矩阵与新发现缺陷。
> **分析基准**：`XXL-AI Cloud v2.1.1-SNAPSHOT`（源码基准 `71aa7ab8`；设计文档基准提交 `dae774d2`；当前分支 `docs/xxl-ai-desk-requirements`）。
> **关联文档（单向引用，不反向修改）**：
> - 上位需求：[XXL-AI-Cloud需求分析文档.md](./XXL-AI-Cloud需求分析文档.md)
> - 架构总纲：[XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md)
> - 已落地详设：[详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md) · [详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)
> - E2E 与缺陷台账：[XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端测试大纲.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端测试大纲.md) · [XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md) · [XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)
> - 桌面端参考范式：[XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](../desk/XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)

### 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 文档提交 | 源码基准 |
|---|---|---|---|---|---|
| `v1.0` | `2026-12-25` | 新增 | 初版落地：对齐云端需求/架构/详设-01~02 与 E2E 台账，建立 6-Phase 详设域测试蓝图、10 条架构不变式守卫矩阵、7 个详设实操推演具名用例与 `ARCH-C01..C07` / `DEFECT-C01+` 缺陷锁定体系 | 本次新增 | `v2.1.1-SNAPSHOT (71aa7ab8)` |
| `v1.1` | `2026-12-25 15:55` | 迁位 | 镜像归拢至 `docs/cloud/` 目录（详设迁入 `docs/cloud/detail/`），同步修正跨目录相对链接 | 本次同步 | `v2.1.1-SNAPSHOT (71aa7ab8)` |

---

## 一、测试目标、核心原则与 Desk 对标对照

### 1.1 八项核心纪律

1. **前后端全覆盖，先后端后前端**：覆盖 `xxl-ai-api`、`xxl-ai-sample` 与 `xxl-ai-ui` 核心链路与模块，按 5 篇详设域组织为 6 个 Phase 逐期推进。
2. **生产代码严格零改动（对齐 Desk）**：`xxl-ai-api/src/main`、`xxl-ai-sample/src/main`、`xxl-ai-ui/src` 均不做任何源码修改；后端 `@Resource` / `@Value` 及私有方法统一通过 Mockito 与 `ReflectionTestUtils` 注入和调用。
3. **后端纯离线单测、零新增 `pom.xml` 依赖**：仅使用既有 `spring-boot-starter-test`（JUnit 5 + Mockito + `MockMvcBuilders.standaloneSetup` + Java 反射/源码扫描），不引入 H2/ArchUnit 等新依赖，不连运行中的 MySQL/Redis，毫秒级执行。
4. **不改根 `pom.xml` 与历史集成测试**：保留根 `pom.xml` 默认 `<maven.test.skip>true</maven.test.skip>` 以及 `LoginControllerTest`（直连 `localhost:8080`）、`RedisCacheUtilTest`（`@SpringBootTest` 连 `localhost:6379`）原貌，通过统一命令排除运行并纳入既有纯单测 `LlmModelFactoryTest`。
5. **双端缺陷锁定机制（不就地修源码）**：后端通过 `src/test` 内零依赖自定义注解 `@ExpectedDefect("ARCH-Cxx" | "DEFECT-Cxx")` 锁定正确行为，前端沿用 Vitest 原生 `it.fails()`；缺陷存在时绿灯，一旦修复则自动红灯提醒升级为普通回归测试。真实修复另开基于 `upstream/master` 的纯净分支提 Issue/PR。
6. **前端 1:1 复刻 Desk 测试基建**：在 `xxl-ai-ui/package.json` 精确固定 `vitest@5.1.2`、`jsdom@29.1.1`、`@vue/test-utils@2.6.0`（同步 `package-lock.json`），独立配置 `vitest.config.ts` / `tsconfig.test.json` / `tests/`；聚焦高逻辑密度模块与核心 SFC 组件，不机械堆砌低逻辑纯 CRUD 表单模板页。
7. **详设域驱动 6-Phase 编排**：直接吃透已落地的 `详设-01`、`详设-02`，后续 Phase 3–6 的源码摸底与单测成果反向支撑待拆解的 `详设-03`、`详设-04`、`详设-05`。
8. **大纲与报告双文档分离**：本文件为前置蓝图与规格大纲；实际编码落地并跑出实测数据后，另建 `docs/XXL-AI-Cloud-单元测试指南与缺陷分析报告.md` 记录实跑汇总、覆盖率矩阵与新发现缺陷。

### 1.2 云端 vs 桌面端单元测试体系对照

| 维度 | 桌面端（XXL-AI-Desk） | 云端（XXL-AI-Cloud） | 关键设计差异与依据 |
|---|---|---|---|
| **运行与技术栈** | Electron 45 + Node 24 + TS + Pi + Vue 3 | Spring Boot `4.2.1` + Spring AI `2.1.1` + MyBatis + XXL-SSO `2.5.0` + Vue 3 / Element Plus | 云端需覆盖 Java 后端与 TS 前端双端测试栈 |
| **存储层策略** | `better-sqlite3` 为生产依赖，L2 实跑内存 SQLite | MySQL 8 + Redis 8（RedisSearch 强绑 `db 0`） | 后端不做 H2 仿真，坚持纯离线 Mockito 单测；真实 SQL/UTC/RedisSearch 留给 E2E |
| **测试分层** | L1 纯逻辑/Worker → L2 内存 SQLite → L3 Renderer/SFC | 后端：架构守卫 + 纯逻辑/状态机 + Standalone MockMvc + 注解矩阵；前端：纯逻辑/Store/Composable + 核心 SFC | 以可离线验证的状态机、边界阈值、安全契约与架构不变式为最高优先级 |
| **缺陷锁定机制** | Vitest 原生 `it.fails()`（`DEFECT-Hxx`） | 后端自定义 `@ExpectedDefect` + 前端 `it.fails()`（复用 `ARCH-C01..C07` + 新增 `DEFECT-C01+`） | 统一保持主构建绿灯，且与既有云端架构文档编号体系完全打通 |
| **安全验收重点** | 路径沙箱、`shellPolicy` 写意图、HITL 审批 | 跨空间 IDOR、垂直越权、`apiKey` 明文、C 端 `visitorId` 缺失、`/chat/file/**` `CSP: sandbox`、ZIP 安全 | 贴合云端多租户与免登录公开端威胁模型 |
| **目录落位** | `xxl-ai-desk/tests/` | `xxl-ai-api/src/test/java/com/xxl/ai/api/`、`xxl-ai-sample/src/test/java/...`、`xxl-ai-ui/tests/` | 遵守各自语言标准布局与 `.agents/skills/xxl-ai/SKILL.md` 规范 |

### 1.3 需求七大功能域 × 架构 5 篇详设 × 6-Phase 全景承接矩阵

| 需求功能域（权重） | 对应架构详设 | 详设状态 | 承接 Phase | 核心验收侧重 |
|---|---|---|---|---|
| **1. 分布式对话运行时与 SSE 续传（P0）** | [详设-01](./detail/详设-01-统一会话模型与分布式流式运行时.md) | ✅ 已落地 | **Phase 1**（后端）+ **Phase 5**（前端续传/对账） | 队列/结果流/心跳/5s 取消/30-31min 回收、指标投影、`ARCH-C04/C05` |
| **2. Spring AI Harness 十组件与沙箱安全（P0）** | [详设-02](./detail/详设-02-Harness十组件运行时与沙箱安全.md) | ✅ 已落地 | **Phase 2** | 三段超时、`ChatFinishReasonEnum`、5 次重试 vs `truncated`、工作区沙箱、`CSP: sandbox`、`ARCH-C07` |
| **3. 多租户空间、鉴权与一键公开端（P0）** | `详设-03-多租户空间与公开端安全体系.md` | ⏳ 待拆解 | **Phase 3**（+ Phase 1 公开会话） | `@XxlSso` 全量权限审计、跨空间 IDOR、垂直越权、`ARCH-C01/C02/C05` |
| **4. 扩展中心与能力编排（P0）** | `详设-04-扩展能力(MCP-SKILL-RAG-记忆).md` | ⏳ 待拆解 | **Phase 4** | `SkillArchiveParser` ZIP 安全、300s 物化、`RagTraceAdvisor`、60s 归档锁、`SampleMcpTool`、`ARCH-C06` |
| **5. 核心对话工作区、工具面板与双端观测（P1）** | [详设-01](./detail/详设-01-统一会话模型与分布式流式运行时.md) + `详设-05` | 部分落地 | **Phase 5**（逻辑）+ **Phase 6**（SFC） | 13 种 `StepKind`、`ragSearch` 前置、`markdown.ts` 逐段编码、懒加载、`SessionTrace` 展开态 |
| **6. 供应商模型治理与单包容器部署（P1）** | `详设-03` + `详设-05` | ⏳ 待拆解 | **Phase 3**（后端）+ **Phase 5**（前端模型类型） | 模型类型/标签归一、`context_window` 默认值、`apiKey` 脱敏（`ARCH-C03`） |
| **7. 系统管理与审计治理（P2）** | `详设-03` + `详设-05` | ⏳ 待拆解 | **Phase 3**（后端）+ **Phase 5**（i18n/指令/Store） | `ConfigServiceImpl` 30s 缓存失效（`DEFECT-C01`）、`XxlRoleEnum` 纯枚举菜单、zh/en 键完整 |

---

## 二、双端测试基础设施与缺陷锁定范式

### 2.1 后端 `xxl-ai-api` + `xxl-ai-sample` 基础设施

#### 目标测试目录结构

```text
xxl-ai-api/src/test/java/com/xxl/ai/api/
├── testsupport/
│   ├── ExpectedDefect.java              # 自定义注解 + JUnit 5 Extension（对标 Vitest it.fails()）
│   ├── I18nTestSupport.java             # Mockito.mockStatic(I18nUtil.class) 统一夹具，防无 Spring NPE
│   └── TestReflectSupport.java          # ReflectionTestUtils 封装（@Resource/@Value 注入、私有方法调用）
├── architecture/
│   └── CloudArchitectureInvariantTest.java  # 守卫架构 §5.1 全部 10 条不变式（纯反射 + 源码扫描）
├── business/
│   ├── harness/{loop,session,model,content,tool,runtime,skill,mcp,rag,memory}/...Test.java
│   ├── chat/...Test.java
│   ├── session/...Test.java
│   ├── space/...Test.java
│   ├── supplier/...Test.java
│   ├── agent/...Test.java
│   ├── skill/...Test.java
│   ├── mcp/...Test.java
│   ├── knowledge/...Test.java
│   ├── memory/...Test.java
│   └── tool/...Test.java
└── framework/
    ├── util/...Test.java
    ├── constant/...Test.java
    ├── web/...Test.java
    ├── service/...Test.java
    └── controller/...Test.java          # 全量 @XxlSso 权限矩阵 + Standalone MockMvc

xxl-ai-sample/src/test/java/com/xxl/ai/api/sample/
└── mcp/SampleMcpToolTest.java           # Phase 4 覆盖 get_current_time / calculator
```

#### 依赖隔离与 Mock 边界清单

| 外部依赖 / 框架能力 | 隔离与桩化方式 | 说明 |
|---|---|---|
| `I18nUtil` 静态工具 | `I18nTestSupport`（`Mockito.mockStatic(I18nUtil.class)`） | 避免无 Spring 上下文时 `I18nUtil.single == null` 触发 NPE，按 key 原样或预设文本返回 |
| `@Resource` / `@Value` 字段 | `@ExtendWith(MockitoExtension.class)` + `TestReflectSupport` | 零改生产类构造函数与可见性，直接注入 Mock 与阈值配置 |
| `StringRedisTemplate` / `StreamOperations` | Mockito Mock + `ArgumentCaptor` | 捕获 `XADD` / `EXPIRE` / `SETNX` / `XCLAIM` 键名、载荷与 TTL |
| Controller / 静态文件拦截器 | `MockMvcBuilders.standaloneSetup(...)` | 验证路由参数绑定、响应状态码、JSON 体与安全响应头 |
| 磁盘目录（工作区 / 技能 / 知识库） | JUnit 5 `@TempDir Path` | 隔离所有文件系统读写、软链逃逸与 ZIP 解压用例，测试完自动清理 |

#### 历史集成测试隔离与统一运行命令（Windows PowerShell 5.1）

> **注意**：PowerShell 5.1 下 Maven `-D` 属性必须加双引号，否则会将 `.test.skip=false` 误解析为生命周期阶段。不改动根 `pom.xml` 及 2 个历史集成测试（`LoginControllerTest`、`RedisCacheUtilTest`）。

```powershell
# 运行 xxl-ai-api 全部离线单元测试（含既有 LlmModelFactoryTest 与全部新建单测）
mvn -pl xxl-ai-api test "-Dmaven.test.skip=false" "-Dtest=!LoginControllerTest,!RedisCacheUtilTest"

# Phase 4 起同时运行 xxl-ai-sample 单元测试
mvn -pl xxl-ai-sample test "-Dmaven.test.skip=false"
```

### 2.2 前端 `xxl-ai-ui` 基础设施

#### 精确版本新增依赖与脚本（遵循 `AGENTS.md` 精确版本规范）

- 新增 `devDependencies`（同步更新 `package-lock.json` 根 `packages[""]`）：
  - `"vitest": "5.1.2"`
  - `"jsdom": "29.1.1"`
  - `"@vue/test-utils": "2.6.0"`
- 新增 `scripts`：
  - `"test": "vitest run"`
  - `"test:watch": "vitest"`
  - `"type-check:test": "tsc --noEmit -p tsconfig.test.json"`

#### 目标配置与测试目录结构

```text
xxl-ai-ui/
├── vitest.config.ts                     # 镜像 vite.config.ts 别名（@ -> ./src, ~ -> ./），加载 @vitejs/plugin-vue，默认 node
├── tsconfig.test.json                   # 独立测试 TS 配置（与 tsconfig.json / tsconfig.node.json 隔离）
└── tests/
    ├── setup.ts                         # 全局静默桩、localStorage/sessionStorage/matchMedia 基础初始化
    ├── helpers/
    │   └── uiFixtures.ts                # i18n 加载、Pinia 初始化、轻量 Element Plus 桩与 ReadableStream SSE 模拟
    ├── utils/...test.ts
    ├── i18n/...test.ts
    ├── directive/...test.ts
    ├── store/...test.ts
    └── modules/
        ├── business/supplier/...test.ts
        └── business/chat/...test.ts     # 按需在 SFC 组件测试文件顶部标注 // @vitest-environment jsdom
```

#### 统一运行命令

```powershell
cd xxl-ai-ui
npm test                  # 运行全部前端单测（vitest run）
npm run type-check:test   # 严格校验 tests/ 与 vitest.config.ts 类型
npm run type-check        # 既有源码 vue-tsc 检查
npm run build             # 完整类型检查 + Vite 构建
```

### 2.3 双端缺陷锁定机制与升级闭环

#### 后端 `@ExpectedDefect`（JUnit 5 Extension 契约，零外部依赖）

```java
/*
 * 对标 Vitest it.fails()：
 *   - 捕获目标业务断言失败（AssertionError）时标记测试通过，保持离线单测绿灯；
 *   - 若未抛出预期断言失败（说明缺陷已被修复），立即抛出 AssertionError 报错提醒升级为普通 @Test；
 *   - 若抛出非断言类异常（如 NullPointerException / Setup 错配），仍按真实失败暴露，杜绝假绿。
 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@ExtendWith(ExpectedDefectExtension.class)
public @interface ExpectedDefect {
    String value();   /* 缺陷编号，如 "ARCH-C04" / "DEFECT-C01" */
    String reason();  /* 预期失败原因与源码锚点简述 */
}
```

#### 前端 `it.fails()`（Vitest 原生）

```ts
/*
 * DEFECT-Cxx：src/xxx.ts#L行号
 * 实际缺陷：简述根因与当前错误行为。
 */
it.fails('期望的正确行为描述（DEFECT-Cxx）', () => {
  expect(actualResult).toBe(expectedCorrectBehavior)
})
```

> **升级闭环规则**：每项缺陷标记均必须断言**修复后应满足的正确行为**，且在首次落盘时核实其失败原因严格命中目标断言而非 Mock 漏配。后续在基于 `upstream/master` 的纯净 PR 分支合入修复后，将 `@ExpectedDefect` 移除或将 `it.fails()` 改为 `it()`，即可无缝升级为永久回归测试。

---

## 三、十大架构不变式自动化守卫矩阵（`CloudArchitectureInvariantTest`）

严格映射 [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md) §5.1 全部 10 条不变式，**零引入 ArchUnit 等新依赖**，通过纯 Java 反射、源码文件扫描与行为断言共同守卫：

| 编号 | 架构不变式摘要 | 守卫方式与关键断言 | 落地测试类 / Phase |
|---|---|---|---|
| **INV-01** | `business / harness` 单向边界 | 源码扫描：`business/harness` 下零 `@RestController`、零新增独立业务 CRUD；`business/{module}`（排除 `harness`）零直连 `org.springframework.ai.*` / `io.milvus.*` / `io.modelcontextprotocol.*` 且无 `client/rag/tool/stream` 子包 | `CloudArchitectureInvariantTest`（Phase 1） |
| **INV-02** | HTTP 请求与模型生成彻底解耦 | 行为断言：`ChatController#send` / `ChatServiceImpl#send` 只调用 `ChatTool#submit` 投递任务并立即返回 `SseEmitter`，不在请求线程直接调 `LlmChatTool#chat` | `ChatServiceImplTest` + `CloudArchitectureInvariantTest`（Phase 1） |
| **INV-03** | 无启动全量恢复 | 行为断言：`ChatTool#start()` 仅启动 SSE 线程池、初始化消费组、拉起 worker 与 `cancelWatcher`，绝不调用 `sessionMessageMapper` 或 `sessionTool` 批量重置 `running` 消息 | `ChatToolTest`（Phase 1） |
| **INV-04** | 历史上下文只读 Message 正文 | 行为 + 静态断言：`ContentTool#loadHistory` 仅依赖 `SessionMessageMapper`，不注入也不查询 `SessionEventMapper` | `ContentToolTest` + `CloudArchitectureInvariantTest`（Phase 1–2） |
| **INV-05** | 前后端统一 `Step[]` 模型（无 `MessagePart`） | 源码扫描：扫描 `xxl-ai-ui/src/` 下零 `MessagePart` 定义；`MessageTimeline.vue` 与 `SessionTrace.vue` 均引用 `turnSteps` 与 `stepView` | `CloudArchitectureInvariantTest`（Phase 1）+ 前端 `turnSteps.test.ts`（Phase 5） |
| **INV-06** | 已出正文断流按 `truncated` 收敛 | 行为断言：`LlmChatTool` / `ChatTool` 在已产生正文且未收到 `finishReason` 时断开流，结果必须标记 `truncated=true` 且重试次数为 `0` | `LlmChatToolTest` + `ChatToolTest`（Phase 2） |
| **INV-07** | RedisSearch 强绑定 `db 0` | 静态校验：读取 `application.properties` 确认当 `xxl-ai.rag.store=redis` 时 `spring.data.redis.database=0` | `CloudArchitectureInvariantTest`（Phase 1） |
| **INV-08** | 附件相对路径与动态多模态（禁入队列/快照） | 行为断言：`ChatTaskQueueTool#addTask` 投递字段仅含 `{msgId, agentId, sessionId, content}`（无附件路径与 Base64）；`ModelRequestAdvisor` 仅录纯文本不含 `Media` Base64；`ChatFileServiceImpl` 写入相对路径（禁服务器绝对路径） | `ChatTaskQueueToolTest`（Phase 1）+ `ModelRequestAdvisorTest` / `ChatFileServiceImplTest`（Phase 2） |
| **INV-09** | 静态文件托管沙箱响应头 | MockMvc/拦截器断言：`/chat/file/**` 经 `ChatFileService#resolve` 校验，必出 `X-Content-Type-Options: nosniff`、`Cache-Control: no-store`、`Access-Control-Allow-Origin: *`；HTML/SVG 必出 `CSP: sandbox`；非 `NATIVE_EXTENSIONS` 文本必降级 `text/plain` | `WorkspaceFileResourceConfigTest`（Phase 2） |
| **INV-10** | 菜单资源纯枚举驱动与跨端 SSE 契约一致 | 反射 + 源码解析：`XxlRoleEnum` 角色菜单树无空编码/重名且 `USER` 不含管理员专属菜单；解析前端 `streamEvent.ts` 的 `CHAT_STREAM_EVENT` 键集合，断言与后端 `ChatEventEnum` 10 事件 1:1 严格一致 | `CloudArchitectureInvariantTest`（Phase 1）+ `XxlRoleEnumTest`（Phase 3） |

---

## 四、缺陷编号统一规范与已知偏差四维映射表

- **主编号规则**：
  - 既有 7 项架构偏差直接复用 [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md) §5.2 的 **`ARCH-C01` ~ `ARCH-C07`** 作为 `@ExpectedDefect` 主键；
  - [待办清单](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) `#8`（`ConfigServiceImpl` 更新/删除未驱逐 30s 本地 LRU 缓存）编为 **`DEFECT-C01`**；
  - 后续单测实施期间新发现的微观缺陷从 **`DEFECT-C02`** 起按发现顺序递增。
- **范围说明**：待办 `#9`（记忆提炼 LLM 丢失精确暗号后缀）与 `#10`（本地复用 Redis 遗留旧消费组）属 LLM 语义质量与本地环境状态，不适合离线单测锁定，归入 E2E/人工复盘。

| 缺陷编号 | 严重度 | 对应待办 | 所属详设 | 落位 Phase & 目标测试类 | `@ExpectedDefect` 断言的正确行为 | 源码锚点与上游状态 |
|---|---|---|---|---|---|---|
| **ARCH-C01** | **P0 安全** | [待办 #1](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | `详设-03`（`agent`/`supplier`）· `详设-04`（`mcp`/`skill`） | Phase 3：`AgentServiceImplTest`、`SupplierServiceImplTest`；Phase 4：`McpServiceImplTest`、`SkillServiceImplTest` | 携 `spaceId=1` 操作 `spaceId=2` 的 7 项接口（`agent/{load,publish,delete}`、`supplier/{load,delete}`、`mcp/delete`、`skill/delete`）应拒绝并返回无权/未找到 | 源码按主键读写/删除未复核 `record.getSpaceId() == spaceId`；待提 PR |
| **ARCH-C02** | **P0 安全** | [待办 #2](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | `详设-03` | Phase 3：`ControllerPermissionMatrixTest` | `ConfigController` 与 `LogController` 全方法 `@XxlSso` 必须声明 `permission="system:config"` / `"system:log"` | 仅标 `@XxlSso` 无 `permission`；待提 PR |
| **ARCH-C03** | **P0 安全** | [待办 #3](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | `详设-03` | Phase 3：`SupplierAdaptorTest`、`SupplierServiceImplTest` | `load` 与 `pageList` 返回的 `SupplierDTO.apiKey` 必须脱敏掩码（不得暴露明文密钥） | `SupplierAdaptor#adapt2dto` / `SupplierServiceImpl#load` 明文透出；待提 PR |
| **ARCH-C04** | **P0 稳定** | [待办 #4](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | [详设-01](./detail/详设-01-统一会话模型与分布式流式运行时.md) | Phase 1：`ChatSseMessageQueueToolTest`、`ChatToolTest` | MySQL UTC `add_time` 比 JVM 早 8h 且 `started_at` 为当前时刻时，`processIfFinished` 不得误判超时；`ChatTool#submit` 入队前应预先 `markAlive(msgId)`（失败回滚 `clearAlive`） | `ChatSseMessageQueueTool:399-402` · `ChatTool:214`（上游已提 Issue `#25` / PR `#26`，当前分析分支保持零改动继续锁定） |
| **ARCH-C05** | **P0 安全** | [待办 #5](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | [详设-01](./detail/详设-01-统一会话模型与分布式流式运行时.md) | Phase 1：`ChatSessionControllerTest` | 访客 B 凭 `sessionId` 调用 `/chat/session/{detail,msgList,msgEvents,rename,delete,msgDelete}` 时应校验 `uuid + visitorId` 归属并拒绝越权 | `ChatSessionController:69-135`；待提 PR |
| **ARCH-C06** | **P1 性能** | [待办 #6](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | `详设-04`（[详设-02](./detail/详设-02-Harness十组件运行时与沙箱安全.md) 引用） | Phase 4：`RagTraceAdvisorTest` | 同一助手轮次多步工具循环内相同 `query` 应缓存复用，只触发 1 次向量检索与 `rag` 事件 | `RagTraceAdvisor` 每次工具回调均重跑 `delegate`；待提 PR |
| **ARCH-C07** | **P1 观测** | [待办 #7](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | [详设-01](./detail/详设-01-统一会话模型与分布式流式运行时.md) · [详设-02](./detail/详设-02-Harness十组件运行时与沙箱安全.md) | Phase 2：`ModelRequestAdvisorTest`、`LlmChatToolTest` | 轮次 `step=1` 回调 `onModelRequest` 后落库的 `llm_data.request` 必须非空（与 `step>=2` 一致） | `StepBuffer` 开步与 `onModelRequest` 时序偏差；待提 PR |
| **DEFECT-C01** | **P1 一致性** | [待办 #8](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) | `详设-03` | Phase 3：`ConfigServiceImplTest` | `update()` / `delete()` 成功后立即查询同 key 应返回最新值或空（不得命中陈旧 30s 本地 LRU 缓存） | `ConfigServiceImpl` 未主动驱逐 `configCache`；待提 PR |

---

## 五、6-Phase 详设域对齐实施蓝图与测试用例规格

### Phase 1｜统一会话模型与分布式流式运行时（对齐 `详设-01` 后端）

- **承接文档**：[详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md)（全部章节）。
- **覆盖类清单**：`testsupport/{ExpectedDefect, I18nTestSupport, TestReflectSupport}`、`CloudArchitectureInvariantTest`、`harness/loop`（6 类：`ChatTool`、`ChatTaskQueueTool`、`ChatSseMessageQueueTool`、`ChatAliveTool`、`ChatEventCodec`、`ChatEventEnum`）、`harness/session/SessionTool`、`business/chat/{ChatController, ChatSessionController, VisitorController, ChatServiceImpl, ChatSessionAdaptor}`、`business/session/{SessionController, SessionServiceImpl, VisitorServiceImpl, SessionMetrics, SessionContext, SessionStatusEnum, SessionMessageStatusEnum, SessionEventTypeEnum, SessionEventStatusEnum}`。

#### 核心测试类规格

| 测试类 | 核心覆盖点与不变量 |
|---|---|
| `ChatTaskQueueToolTest` | `initGroup` 捕获 `BUSYGROUP` 幂等收敛；`addTask` 载荷仅含 4 字段（不含附件路径与 Base64）且 `maxLen(5000).approximate()`；`reclaimTasks` 仅 `XCLAIM` 空闲 `>=31min` 且 `!isAlive` 的记录，跳过有心跳长任务 |
| `ChatSseMessageQueueToolTest` | `writeMessage` 终态重设 TTL `600s` + 清续期 Map + `clearAlive`，非终态按半 TTL（`300s`）节流续期并续期心跳；写入前临时清中断标记、写后恢复防 Lettuce 异常；`monitorMessage` 首帧发 `stream`+`session`、空轮询发 `ping`；**锁定 `ARCH-C04`**（UTC `add_time` 差 8h） |
| `ChatAliveToolTest` | `markAlive` TTL `900s`；`renewAlive`/`touchAlive` 按 `60_000ms` 节流；`clearAlive` 删除；Redis 查询异常按活跃处理防误杀 |
| `ChatEventCodecTest` & `ChatEventEnumTest` | 10 种 SSE 事件枚举完整；`buildRequestTrace` / `modelLlmData` / `modelResponse` / `toolEventData` / `thinkingData` / `noticeData` JSON 结构与字段契约 |
| `ChatToolTest` | `start()` 不做全量恢复（`INV-03`）；`submit()` 入队前预标活（**锁定 `ARCH-C04`**）；`cancelTask` 本地中断 vs 排队/跨节点 DB 兜底补发 `session/done`；`checkCancelled` 5s 感知；5 次连续失败重试上限与间隔 |
| `SessionToolTest` | **`SessionMetrics` 精确 10 字段（不含 `reasoningTokens`）且 `nonNegative()` 防负**；`applySessionModelEvent` **绝不按 `lastEventId` 跳过模型统计**；`finishSession` / `updateAssistant` 条件迁移不覆盖 `aborted`；`ensureSession` 水位校验与 `rebuildSession` 轻量列重建 |
| `ChatServiceImplTest` / `ChatSessionControllerTest` / `SessionServiceImplTest` | `send` 只投递队列不直调模型（`INV-02`）；`SessionController` 管理端按 `id` 正序分页、按需 `msgEvents`、单条/批量事务级联删（事件 → 消息 → 会话）；**锁定 `ARCH-C05`**（跨访客 `visitorId` 缺失） |

#### `详设-01` 实操推演具名用例

- **`U1-W01`（多模态 + RAG + 工具全链路快照，对应 `详设-01 §7.1`）**：模拟 `openRound` → `XADD xxl:ai:chat:tasks`（无附件路径/Base64）→ 结果流 `stream → session(running) → tool(rag) → thinking → tool(Read) → message → session(completed) → done` 完整序列与字段；断言首屏 `msgList` 不调用 `SessionEventMapper`。
- **`U1-W02`（断线续传与跨节点 `cancelTask` 5s 终止，对应 `详设-01 §7.2`）**：验证带 `lastEventId` 调用 `monitorMessage` 从 `ReadOffset.from(lastEventId)` 精准续读；验证无本地 `RunContext` 时 `cancelTask` 直接 DB 置 `aborted` 并补发 `session/done`，且执行节点 `checkCancelled` 命中后不覆盖终态。
- **`U1-W03`（30/31min 失联回收与 UTC 异源时钟误杀，对应 `详设-01 §7.3`）**：验证真失联（超 `30min` 且 `!isAlive`）触发 `timeoutProcess` 写 `error`/`failed`，`31min` 后 `reclaimTasks` 认领；同时用 `@ExpectedDefect("ARCH-C04")` 锁定 MySQL UTC `add_time` 比 JVM 早 8h + 未预置心跳时新消息被瞬间误杀的缺陷。

#### `详设-01 §6` 关键阈值常量核对清单

`stream.timeout=180000ms` · `stream.ttl=600s` · `worker.count=4` / `sse.max=64` · `history.limit=50` · `TASK_STREAM_MAXLEN=5000` · `READ_BLOCK_MILLIS=5000ms` / `READ_BATCH_SIZE=50` · `STALE_GENERATION_MILLIS=30min` · `RECLAIM_IDLE=31min` / `RECLAIM_INTERVAL_MILLIS=60_000ms` · `ALIVE_TTL_SECONDS=900s` / `RENEW_INTERVAL_MILLIS=60_000ms` · `SNAPSHOT_INTERVAL_MILLIS=3000ms` · `CANCEL_CHECK_MILLIS=5000ms` · `TOOL_DEFINITION_TOKENS_ESTIMATE=300`。

---

### Phase 2｜Harness 核心组件、模型流与工作区沙箱安全（对齐 `详设-02` 后端）

- **承接文档**：[详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)（重点核心运行与沙箱层；扩展 4 组件下沉至 Phase 4）。
- **覆盖类清单**：`harness/model`（6 类：`LlmModelFactory` 复用既有 `LlmModelFactoryTest` 并补充超时/缓存/限额断言、`LlmChatTool`、`ModelRequestAdvisor`、`ModelStepListener`、`ChatFinishReasonEnum`、`SupplierApiTool`）、`harness/content`（`ContentTool`、`AttachmentContentTool`）、`harness/tool`（`ToolAssemblyTool`、`BuiltinToolCatalog`、`ToolBinding`、`ToolCallEvent`、`ToolCallListener`、`ToolTraceCallback`）、`harness/runtime`（`RuntimePathTool`、`RuntimeToolFactory`、`FileTerminalTools`、`SkillShellTracker`）、`business/chat/{ChatFileController, ChatFileServiceImpl, WorkspaceFileResourceConfig, ChatFileKindEnum}`、`business/agent/enums/ResourcePermissionEnum`。

#### 核心测试类规格

| 测试类 | 核心覆盖点与不变量 |
|---|---|
| `LlmModelFactoryTest`（扩写） | 保留既有 3 个指纹用例；补齐 `CONNECT_TIMEOUT=1m`、`READ_IDLE_TIMEOUT=5m`、`REQUEST_CALL_TIMEOUT=10m`、`maxRetries=0`、`streamUsage=true`、`SESSION_PLACEHOLDER={session}` 替换、`CACHE_MAX=1000` / `CACHE_EXPIRE=5min` |
| `ChatFinishReasonEnumTest` | 完整覆盖 6 态真值表（见下方） |
| `LlmChatToolTest` & `ModelRequestAdvisorTest` | 工具开始触发轮次分界（耗时不混入 `modelMs`）；无正文中断同步回调 `onStepError`；`ModelRequestAdvisor` 顺序为 `Ordered.LOWEST_PRECEDENCE - 1` 且过滤图片 Base64（`INV-08`）；**锁定 `ARCH-C07`**（`step=1` `llm_data.request` 缺失） |
| `ContentToolTest` & `AttachmentContentToolTest` | `loadHistory` 仅读消息正文、限 `50` 条、助手消息不带图片（`INV-04`）；`tool_types` 非空时注入权限提示，存在任意工具时注入 `xxl-ai-desk-file://` 前缀；`AttachmentContentTool` 仅识别 `attachments_json`（忽略正文中手写相对路径） |
| `RuntimePathToolTest` & `RuntimeToolFactoryTest` & `FileTerminalToolsTest` & `SkillShellTrackerTest` | `sanitizeVisitorId` 非法字符转 `_`、空/`.`/`..` 归 `anonymous`、限长 `64`；`ResourcePermissionEnum` 0/1/2 装配；`Bash` 默认 `120000ms` / 最大 `600000ms`；`SkillShellTracker#cancel()` 回收在途进程 |
| `ToolAssemblyToolTest` & `ToolTraceCallbackTest` & `BuiltinToolCatalogTest` | `source`（`builtin`/`mcp`/`rag`）写入规范、`BuiltinToolCatalog` 仅收录 `fileTerminal` |
| `ChatFileServiceImplTest` & `WorkspaceFileResourceConfigTest` & `ChatFileKindEnumTest` | `MAX_UPLOAD_BYTES=20MB`、`MAX_ATTACHMENTS=10`、`MAX_LIST_SIZE=500`、上传目录 `tmp/`、`attachments_json` 仅存相对路径；`imageMimeOf` 判定；`SimpleUrlHandlerMapping` 优先级 `LOWEST_PRECEDENCE - 2` 与全套安全响应头（`INV-09`） |

#### `ChatFinishReasonEnum` 6 态真值表（全覆盖断言）

| 枚举项 | `failure` | `terminal` | 断言行为 |
|---|---|---|---|
| `COMPLETED` | `false` | `true` | 终止边界，忽略后续流尾异常，按 `success` 收敛 |
| `TRUNCATED` | `false` | `true` | 终止边界，忽略后续流尾异常，按 `truncated` 收敛 |
| `TOOL_CALL` | `false` | `false` | 正常中间结束，开启下一轮模型请求 |
| `FILTERED` | `true` | `false` | 明确失败，转异常进入 5 次连续重试 |
| `OTHER` / `UNSPECIFIED` | `false` | `false` | 放过并视情况判定终止 |

#### `详设-02` 实操推演具名用例

- **`U2-W01`（`ChatClient` 两步工具循环含 `ARCH-C06/C07` 现场，对应 `详设-02 §6.1`）**：模拟 Step 1 `Write` 工具调用 + Step 2 终态 `COMPLETED`，核验工具回调触发轮次分界与 `modelMs` 计算，并以 `@ExpectedDefect("ARCH-C07")` 锁定 `step=1` 请求快照为空。
- **`U2-W02`（5 次连续失败重试 vs 已出正文断流 `truncated` vs 尾异常忽略，对应 `详设-02 §6.2`）**：验证 3 条分支：① 无正文异常重试满 5 次（间隔 `3000ms`）写 `error`/`failed`；② 已出正文无 `finishReason` 断流收敛为 `truncated` 且重试 `0` 次（`INV-06`）；③ 已收到 `COMPLETED` 后抛 `IOException` 忽略并按 `success` 收敛。
- **`U2-W03`（`ResourcePermissionEnum` 装配对比与 `AttachmentContentTool` 4 组判定，对应 `详设-02 §6.3`）**：验证 `0`（仅 `Read`，`shellTools=null`）、`1`（`Read/Write/Edit/Bash`）、`2`（归一为 `1`）；验证多模态 + 工作区内真实图片 `<=10MB` 直传 `Media` 且不附路径块，以及非多模态 / `12MB` 超限 / `@TempDir` 软链逃逸（`toRealPath()` 校验）/ `.xlsx` 非图片全部回退为相对路径文本块。
- **`U2-W04`（`/chat/file/{uuid}/{visitorId}/...` 安全响应头实录，对应 `详设-02 §6.4`）**：验证 `demo.html` 附加 `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups` + `nosniff` + `no-store` + `ACAO:*`；`report.py` 强制降级 `text/plain;charset=UTF-8`；`../../etc/passwd` 被 `ChatFileService#resolve` 拒绝且不暴露宿主文件。

#### `详设-02 §5` 关键阈值常量核对清单（非扩展 4 组件部分）

`CONNECT_TIMEOUT=1m` / `READ_IDLE_TIMEOUT=5m` / `REQUEST_CALL_TIMEOUT=10m` · `maxRetries=0` · `CACHE_MAX=1000` / `CACHE_EXPIRE=5min` · `MAX_CONSECUTIVE_FAILURES=5` / `RETRY_DELAY_MILLIS=3000ms` · `Bash` 默认 `120000ms` / 最大 `600000ms` · `MAX_UPLOAD_BYTES=20MB` / `MAX_ATTACHMENTS=10` / `MAX_LIST_SIZE=500` · `MAX_INLINE_IMAGE_BYTES=10MB`（其余 `RagTraceAdvisor`/`McpClientTool`/`SkillSyncTool`/`MemoryArchiveTool` 阈值见 Phase 4）。

---

### Phase 3｜多租户空间、供应商治理与 Framework 安全矩阵（对齐规划中 `详设-03` 后端）

> 本期源码摸底与单测结果将直接反哺待拆解的 `详设-03-多租户空间与公开端安全体系.md`。

- **覆盖真实源码类**：
  - `business/space`：`SpaceController`、`SpaceServiceImpl`、`SpaceAdaptor`
  - `business/supplier`：`SupplierController`、`SupplierModelController`、`SupplierServiceImpl`、`SupplierModelServiceImpl`、`SupplierAdaptor`、`SupplierModelAdaptor`、`SupplierModelConstant`、`ModelTagEnum`、`ModelTypeEnum`
  - `business/agent`：`AgentController`、`AgentServiceImpl`、`AgentAdaptor`、`PublishStatusEnum`
  - `framework/util`：`IdListUtil`、`I18nUtil`、`Ip2regionUtil`
  - `framework/constant/enums`：`XxlRoleEnum`（及其他平台状态枚举）
  - `framework/web`：`WebHandlerExceptionResolver`、`XxlLogAspect`、`XxlSsoConfig`
  - `framework/service/impl`：`ConfigServiceImpl`、`UserServiceImpl`、`LogServiceImpl`、`RoleServiceImpl`
  - `framework/controller`：`system/{ConfigController, LogController, UserController, RoleController, DictController}`、`base/{LoginController, FileController, DashboardController, IndexController}`

- **重点测试规格**：
  1. **`ControllerPermissionMatrixTest`（全量 `@XxlSso` 反射审计矩阵）**：扫描 `xxl-ai-api` 全部 `@RestController` 方法，断言公开端 `/chat/**` 显式标 `login=false`、管理端接口显式标非空 `permission`、系统管理接口限定管理员权限；**锁定 `ARCH-C02`**（`ConfigController`、`LogController` 缺失 `permission="system:config"` / `"system:log"`）。
  2. **跨空间 IDOR 安全矩阵（锁定 `ARCH-C01` 之 Agent/Supplier 5 项）**：`AgentServiceImplTest` 覆盖 `load / publish / delete` 跨空间访问；`SupplierServiceImplTest` 覆盖 `load / delete` 跨空间访问（`spaceId=1` 操作 `spaceId=2` 记录）。
  3. **供应商 `apiKey` 与模型治理**：`SupplierAdaptorTest` / `SupplierServiceImplTest` **锁定 `ARCH-C03`**（`load` / `pageList` 明文暴露 `apiKey`）；`ModelTypeEnumTest`（`0/1/2` 顺序与 `isChat`）、`ModelTagEnumTest`（`normalize/parse/format/isMultimodal/isApplicable` 切换类型剔除不适用标签）、`SupplierModelConstantTest`（默认 `context_window=1_000_000`）。
  4. **平台配置缓存与工具**：`ConfigServiceImplTest` **锁定 `DEFECT-C01`**（`update/delete` 未驱逐 30s 本地 LRU 缓存）；`IdListUtilTest`（空串、空格、非法项、去重保序）；`XxlRoleEnumTest`（`ADMIN/USER` 菜单树完整性，`INV-10`）；`WebHandlerExceptionResolverTest`（异常响应统一封装）。

---

### Phase 4｜扩展能力 MCP / SKILL / RAG / 长期记忆 / 内置工具 + `xxl-ai-sample`（对齐规划中 `详设-04` 后端）

> 本期源码摸底与单测结果将直接反哺待拆解的 `详设-04-扩展能力(MCP-SKILL-RAG-记忆).md`。

- **覆盖真实源码类**：
  - `harness/skill`：`SkillPathTool`、`SkillSyncTool`、`SkillToolFactory`
  - `business/skill`：`SkillArchiveParser`、`SkillServiceImpl`、`SkillFileServiceImpl`、`SkillController`、`SkillFileController`
  - `harness/mcp`：`McpClientTool`、`McpToolFactory`
  - `business/mcp`：`McpServiceImpl`、`McpController`、`McpRuntimeController`、`McpTypeEnum`
  - `harness/rag`：`RagTool`、`RedisRagTool`、`MilvusRagTool`、`RagTraceAdvisor`、`DocumentParseTool`、`KnowledgePathTool`
  - `business/knowledge`：`KnowledgeBaseServiceImpl`、`KnowledgeDocServiceImpl`、`DocFileTypeEnum`、`DocStatusEnum`
  - `harness/memory`：`MemoryTool`、`MemoryArchiveTool`
  - `business/memory`：`MemoryServiceImpl`、`MemoryController`
  - `business/tool`：`BuiltinToolController`、`BuiltinToolServiceImpl`
  - `xxl-ai-sample`：`SampleMcpTool`（`get_current_time`、`calculator`）

- **重点测试规格**：
  1. **`SkillArchiveParserTest`（ZIP 安全全矩阵，纯计算零 Spring）**：合法单根/多根 ZIP（排除祖先根）；拒绝超 `20MB`、条目 `>1000`、单文件 `>5MB`、解压文本总量 `>50MB`、二进制文件、非 UTF-8 编码、ZIP 路径穿越（`../`）；SnakeYAML `SafeConstructor` 防反序列化漏洞；`name` 正则/长度、`description` 截断 `500`、`version` 默认 `1.0`；包内同名冲突整包失败。
  2. **`SkillSyncToolTest` & `SkillServiceImplTest`**：`SYNC_INTERVAL_SECONDS=300s` 与 `.fingerprint` 变更触发物化、未变更跳过；**锁定 `ARCH-C01`** 之 `skill/delete` 跨空间 IDOR。
  3. **`McpClientToolTest` & `McpToolFactoryTest` & `McpServiceImplTest`**：HTTP（建连 `10s`/探测请求 `30s`/初始化 `15s`）与 stdio（请求 `60s`/初始化 `15s`）配置解析与 `__` 工具命名转换；**锁定 `ARCH-C01`** 之 `mcp/delete` 跨空间 IDOR。
  4. **`RagTraceAdvisorTest` & `RagToolTest` & `DocumentParseToolTest`**：`MAX_TEXT_LENGTH=4000` / `MAX_DETAILS_LENGTH=200_000` 截断、`CACHE_MAX=1000` / `5min`、`DEFAULT_TOP_K=5`、`source=rag` 事件写入；**锁定 `ARCH-C06`**（同轮多步工具循环重复检索 `2x–5x`）；Apache Tika 文档解析异常与空文档处理。
  5. **`MemoryArchiveToolTest` & `MemoryToolTest` & `MemoryServiceImplTest`**：`TICK_MILLIS=60_000ms`、Redis `SETNX` 锁 `xxl:ai:memory:archive:lock`（TTL `60s`，抢锁失败直接跳过）、`last_msg_id` 增量水位线、`DEFAULT_MAX_LEN=2000` 截断、使用 `ChatCallbacks.NONE`。
  6. **`SampleMcpToolTest`（`xxl-ai-sample`）**：覆盖 `get_current_time` 返回格式与 `calculator` 加减乘除/除零/非法表达式（验证是否对空格或异常输入敏感）。

---

### Phase 5｜前端基建、纯逻辑、Store 与 Chat 状态机（对齐 `详设-01` 前端 `Step[]` + `详设-05`）

- **覆盖真实前端文件**：
  - 基建：`xxl-ai-ui/vitest.config.ts`、`tsconfig.test.json`、`tests/setup.ts`、`tests/helpers/uiFixtures.ts`
  - `src/utils/`：`markdown.ts`、`request.ts`、`auth.ts`、`validate.ts`、`fileTypes.ts`、`menu.ts`、`clipboard.ts`、`codeBlock.ts`、`common.ts`
  - `src/i18n/`：`index.ts`、`locales/zh.json`、`locales/en.json`
  - `src/directive/modules/`：`hasPermi.ts`、`hasRole.ts`、`copyText.ts`
  - `src/store/modules/`：`user.ts`、`space.ts`、`routes.ts`、`tagsView.ts`、`app.ts`、`settings.ts`
  - `src/modules/business/supplier/types/supplierModel.ts`
  - `src/modules/business/chat/`：`api/index.ts`、`config/{stepView, streamEvent}.ts`、`utils/{turnSteps, file, format, time}.ts`、`composables/{useChatStream, useMessageQueue, useSessionReconcile, useSessionStatusRefresh, useChatDraft, useChatAttachments, useSessionTitle, useToolView}.ts`

- **重点测试规格**：
  1. **`turnSteps.test.ts` & `stepView.test.ts` & `streamEvent.test.ts`**：完整校验 13 种 `StepKind` 映射与注册表；`buildMessageSteps` 与实时流 4 函数（`applyThinking / appendContent / applyTool / appendNotice`）产出一致 `Step[]`；`ragSearch` 同步骤稳定前置且不触发新开步骤；工具发生前正文降级为过程；`CHAT_STREAM_EVENT` 10 事件与后端 `ChatEventEnum` 1:1 对齐（`INV-05`、`INV-10`）。
  2. **`markdown.test.ts` & `chatApi.test.ts`**：固定前缀 `xxl-ai-desk-file://` 替换为 `/chat/file/{uuid}/{visitorId}/{path}`，覆盖 `image`/`link` 及原始 HTML `src/href/poster/srcset`；验证**逐段 `encodeURIComponent`**（禁止出现 `%2F`）；DOMPurify XSS 消毒（`<script>`、`onerror`、`javascript:`）；`.md-file-card` 预览与下载双入口。
  3. **`useChatStream.test.ts` & `useSessionReconcile.test.ts` & `useMessageQueue.test.ts`**：SSE `ReadableStream` 模拟拆包与断流；退避 `min(500ms * attempt, 3s)` 携 `msgId + lastEventId` 无限续传；`timeout` 不调 `/chat/stop`；5s 兜底对账发现非 `running` 即断流回读；运行中再发送入队、终态后自动出队。
  4. **`request.test.ts` & `auth.test.ts` & `i18n.test.ts` & `supplierModel.test.ts` & Store/指令**：Cookie 键 `Admin-Token` 与请求头 `xxl-sso-login-token`、`xxl-space-id` 注入；`zh.json` 与 `en.json` 键集合对称性校验与缺失键回退；`isModelTagApplicable` / `normalizeModelTags`；`adaptMenusToRoutes` 与 `hasPermi`/`hasRole`/`copyText`。

---

### Phase 6｜前端核心 Vue SFC 组件（对齐 `详设-01` + `详设-05`，`// @vitest-environment jsdom`）

> Phase 5–6 摸底与测试结论共同反哺待拆解的 `详设-05-前端工作区-管理端与单包容器部署.md`。**不机械堆砌低逻辑 CRUD 表单模板页。**

- **覆盖核心 SFC 组件**：
  - `chat/components/MarkdownView.vue`：文件卡片点击、外链安全、KaTeX/代码块渲染与 XSS 拦截。
  - `chat/components/MessageTimeline.vue`：思考/工具单槽位折叠展开、完成后过程默认折叠、`retry` 警告色 / `error` 红色 / `notice` 普通文字、`emptyReply` 空正文占位。
  - `chat/components/SessionTrace.vue`：消息 → 步骤 → 事件三层树；未加载助手节点挂载加载占位子节点；展开按 `messageId` 异步拉取事件并缓存；树重建后按 `expandedKeys` 恢复展开态并关闭展开动画。
  - `chat/components/ChatFileCard.vue`、`ThinkingTicker.vue`（尾部 120 字跑马灯）、`TraceText.vue`（悬停复制按钮切换）。
  - `chat/components/toolPanel/SessionObservationPanel.vue`：TPS = `outputTokens / (modelMs / 1000)`、缓存命中率、上下文三项拆解（`systemTokens / toolTokens / messageTokens`）与 3s 轮询启停。
  - `chat/components/toolPanel/WorkspaceFilePanel.vue` & `WorkspaceFileViewer.vue`：3s 静默刷新（切离 Tab/卸载即停）、`fetch` + `Range` 前 10MB 预览、不可预览类型降级下载提示、右键复制工作区相对路径。
  - `chat/components/ConversationRail.vue`：轮次导航与点击定位。
  - `layout/components/Navbar/SpaceSelect.vue` & `components/Pagination/index.vue`：空间切换写头/回调、分页回退与边界。

---

## 六、单测与 E2E / 人工验收的职责边界声明

| 验证维度 | 纯离线单元测试（本大纲） | E2E / 人工专项验收（另见 E2E 大纲） |
|---|---|---|
| 状态机、分支组合、异常兜底、阈值边界、重试收敛 | ✅ 主场（毫秒级、可注入故障、全分支覆盖） | 仅验证代表性端到端路径 |
| 架构不变式、`@XxlSso` 权限注解审计、ZIP 安全边界、XSS 消毒 | ✅ 主场（静态扫描 + 反射 + jsdom 全矩阵） | 辅以运行时渗透探针 |
| 真实 MySQL 8 SQL/索引、事务级联与 UTC 时区现场 | ❌ 不连真实 DB | ✅ 主场（`xxl_ai_e2e` 实跑） |
| 真实 Redis Stream / RedisSearch（`db 0`）/ Milvus 向量召回 | ❌ Mock Redis 客户端 | ✅ 主场（实测索引与召回） |
| 多节点集群跨节点 5s 终止感知、31min `reclaimTasks` 回收 | 仅单节点逻辑分支覆盖 | ⚠️ 需双实例 E2E 专项补签 |
| Nginx `X-Accel-Buffering: no` 透传、真实大模型输出质量、移动端真机触控 | ❌ 离线不可测 | ⚠️ 需预发/人工补签 |

---

## 七、每期验收门禁与实施后文档衔接

每个 Phase 完成提交前，统一核对以下 5 项硬门禁：

1. **后端门禁**：`mvn -pl xxl-ai-api test "-Dmaven.test.skip=false" "-Dtest=!LoginControllerTest,!RedisCacheUtilTest"` 全绿（Phase 4 起同步执行 `mvn -pl xxl-ai-sample test "-Dmaven.test.skip=false"`），且 `@ExpectedDefect` 均严格因目标业务断言命中而非环境/Mock 错配。
2. **前端门禁（Phase 5 起）**：`npm test`、`npm run type-check:test`、`npm run type-check`、`npm run build` 全部退出码 `0`。
3. **零污染核对**：`git diff -- xxl-ai-api/src/main xxl-ai-sample/src/main xxl-ai-ui/src pom.xml xxl-ai-api/pom.xml xxl-ai-sample/pom.xml` 严格为空（仅允许 Phase 5 修改 `xxl-ai-ui/package.json` 与 `xxl-ai-ui/package-lock.json`）。
4. **文档沉淀衔接**：Phase 1 启动时新建 `docs/XXL-AI-Cloud-单元测试指南与缺陷分析报告.md`；每期结束后同步更新其中的测试文件矩阵、通过/预期失败统计及 `ARCH-Cxx` / `DEFECT-Cxx` 总台账；**不修改既有待办清单与 4 篇设计文档**（待办合入或设计文档回填需用户另行确认）。
5. **敏感信息零泄露**：测试夹具与日志严禁出现真实 API Key、数据库/Redis 密码或生产 Token，全部使用占位假值。
