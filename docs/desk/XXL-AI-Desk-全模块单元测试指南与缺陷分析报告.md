# XXL-AI-Desk 全模块单元测试指南与缺陷分析报告

- **分支 / 基线**：`docs/xxl-ai-desk-requirements`（`2.1.1-SNAPSHOT`）
- **整理 / 更新日期**：2026-12-24（最近更新：`2026-12-25 14:40`）
- **关联测试大纲**：[XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md)
- **实施原则**：零侵入生产代码（`xxl-ai-desk/src/` 零改动）+ 精确版本依赖（`vitest@5.1.2`、`jsdom@29.1.1`、`@vue/test-utils@2.6.0`）+ 独立测试根（`xxl-ai-desk/tests/`）+ 已知/新发现缺陷以 `it.fails()` 锁定正确行为
- **实测结果**：**65 个测试文件全部通过 —— 269 passed | 71 expected fail（共 340 用例）**（Phase 1：`77 passed | 18 expected fail`；Phase 2：`29 passed | 9 expected fail`；Phase 3：`24 passed | 7 expected fail`；Phase 4：`28 passed | 7 expected fail`；Phase 5：`27 passed | 10 expected fail`；Phase 6：`25 passed | 7 expected fail`；Phase 7：`34 passed | 7 expected fail`；Phase 8：`25 passed | 6 expected fail`；本分支保持 `xxl-ai-desk/src/` 零改动；`DEFECT-H06a/b`、`DEFECT-H08a/b` 对应修复已通过 PR `#17` 拆至基于 `master` 的 `fix/desk-harness-edit-history`；`DEFECT-H14`、`DEFECT-H15`、`DEFECT-H16` 已提交上游 Issue `#21`（关联 PR `#18`，基于 `master` 的 `fix/desk-harness-turn-history`）；`DEFECT-B01` 已提交上游 Issue `#19` 并通过 PR `#20` 拆至基于 `master` 的 `fix/desk-bot-apply-replan`），`type-check:test` 与既有构建链零回归。

> [!NOTE]
> 本文档为独立分析沉淀，**未修改**现有 `docs/XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md`。下文 `DEFECT-H01` ~ `DEFECT-H11` 经用户复核后，再决定是否合入主待办清单或单开修复分支。

## 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 基准/提交 |
|---|---|---|---|---|
| `v1.0` | `2026-12-23 14:05` | 新增 | Phase 1 落地：搭建 `vitest@5.1.2` 基础设施与 Harness 16 个单测套件（`77 passed \| 18 expected fail`），建立缺陷台账 | `6cf3f0f2` |
| `v1.1` | `2026-12-23 16:33` | 增补 | Phase 2：补齐 Harness 7 个异步编排套件（`+29 passed \| +9 expected fail`）并同步上游 PR `#18` 缺陷台账 | `369f56e0` |
| `v1.2` | `2026-12-24 09:06` | 增补 | Phase 3：补齐 `common/main/db` 与 `chat` 全分层 6 个套件（真实 `:memory:` SQLite，`+24 passed \| +7 expected fail`） | `d1972e86` |
| `v1.3` | `2026-12-24 10:25` | 增补 | Phase 4：补齐 `schedule` / `knowledge` / `bot` 7 个套件（`+28 passed \| +7 expected fail`）；`10:36` 同步 `DEFECT-B01` 上游 Issue `#19` / PR `#20` 状态 | `cfa813ec` · `7fb810cb` |
| `v1.4` | `2026-12-24 11:22` | 增补 | Phase 5：补齐 `plugin/*` / `settings` / `appCenter/*` / `toolPanel/*` / `platform` 9 个套件（`+27 passed \| +10 expected fail`） | `d1702865` |
| `v1.5` | `2026-12-24 13:34` | 增补 | Phase 6：补齐浏览器工具、Shell、社区下载与渲染层纯工具 8 个套件（`+25 passed \| +7 expected fail`） | `99710266` |
| `v1.6` | `2026-12-24 14:12` | 增补 | Phase 7：引入 `jsdom@29.1.1` + `@vue/test-utils@2.6.0`，补齐 UI DOM 与 Vue SFC 6 个套件（`+34 passed \| +7 expected fail`） | `314f6fd4` |
| `v1.7` | `2026-12-24 14:27` | 增补 | Phase 8：补齐终端、调度器、运行环境、笔记命令与工具面板 Store 6 个套件（累计 65 文件 / 340 用例：`269 passed \| 71 expected fail`） | `bf31537f` |
| `v1.8` | `2026-12-25 14:40` | 重命名与同步 | 文件名由 `XXL-AI-Desk-Harness单元测试指南与缺陷分析报告.md` 规范重命名为 `XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md`，补齐文档变更履历并关联全场景测试大纲 | 本次修订（基准 `v2.1.1-SNAPSHOT`） |

---

## 一、背景、选型与快速命令

### 1.1 测试基础设施结构

```text
xxl-ai-desk/
├── vitest.config.ts                # 独立 Vitest 配置（alias 镜像 electron.vite.config.ts，加载 @vitejs/plugin-vue，默认 node 环境；DOM/Vue 用例按文件启用 // @vitest-environment jsdom）
├── tsconfig.test.json              # 独立测试 TS 配置（与原 tsconfig.node / tsconfig.web 隔离）
└── tests/
    ├── setup.ts                    # 全局钩子：静默 Mock electron-log/main + 注册 harness i18n 词条
    ├── helpers/
    │   ├── tempDir.ts              # 隔离临时目录夹具（createTempDir + cleanup）
    │   ├── harnessFixtures.ts      # ToolContext / ProviderConfig / 严格类型 HarnessDeps 桩
    │   ├── sqlite.ts               # 隔离 DB 目录与 chat DTO / TurnMessageInput 夹具工厂
    │   └── rendererFixtures.ts     # 注册全量渲染层 i18n 词条 + 轻量 Element Plus / 图标桩
    └── modules/
        ├── common/
        │   ├── main/
        │   │   ├── db/db.test.ts       # better-sqlite3 初始化、PRAGMA、不兼容/损坏备份重建
        │   │   └── utils/
        │   │       ├── pathGuard.test.ts
        │   │       └── watcherCacheAndBranding.test.ts
        │   └── renderer/
        │       ├── commonRendererUtils.test.ts
        │       └── components/markdownAndClipboard.test.ts
        ├── chat/
        │   ├── shared/metricsAndStep.test.ts
        │   ├── main/
        │   │   ├── sessionService.test.ts
        │   │   └── metricsAndEventService.test.ts
        │   └── renderer/
        │       ├── turnStepsAndStepView.test.ts
        │       ├── messageMappingStreamAndQueue.test.ts
        │       └── components/
        │           ├── interactionAndChatWidgets.test.ts
        │           └── chatSearchAndUiStore.test.ts
        └── harness/
            ├── shared/
            │   ├── messageStatus.test.ts
            │   ├── session.test.ts
            │   └── content/historyAndSerialize.test.ts
            ├── main/
            │   ├── content/prompt.test.ts
            │   ├── loop/turn.test.ts
            │   ├── model/target.test.ts
            │   ├── runtime/host.test.ts
            │   └── session/
            │       ├── statusAndInteraction.test.ts
            │       └── summaryAndMemoryMain.test.ts
            └── worker/
                ├── content/token.test.ts
                ├── loop/loopAndMessage.test.ts
                ├── model/buildAndInvoke.test.ts
                ├── runtime/sandbox.test.ts
                ├── session/
                │   ├── runtime.test.ts
                │   └── summaryAndMemoryWorker.test.ts
                ├── tool/
                │   ├── shellPolicy.test.ts
                │   ├── toolkitAndRegistry.test.ts
                │   ├── fsTools.test.ts
                │   ├── askUserTool.test.ts
                │   └── browserToolsAndShell.test.ts
                ├── skill/skillTool.test.ts
            └── mcp/
                ├── namingAndConvert.test.ts
                └── runtimeAndMainBridge.test.ts
        ├── schedule/
        │   ├── shared/ruleAndValidate.test.ts
        │   ├── main/
        │   │   ├── scheduleRuntime.test.ts
        │   │   └── schedulerAndTaskJob.test.ts
        │   └── renderer/scheduleUtilsAndShortcutInput.test.ts
        ├── plugin/
        │   ├── agent/main/agentService.test.ts
        │   ├── project/main/projectAndMemory.test.ts
        │   ├── mcp/
        │   │   ├── main/
        │   │   │   ├── mcpServiceAndClient.test.ts
        │   │   │   └── communityAndGithubDownload.test.ts
        │   │   └── renderer/mcpSnippetAndRuleShape.test.ts
        │   ├── skill/main/skillImportAndInstall.test.ts
        │   └── knowledge/main/
        │       ├── chunkAndEmbedding.test.ts
        │       └── knowledgeServices.test.ts
        ├── settings/provider/main/providerAndSettings.test.ts
        ├── appCenter/apps/
        │   ├── bot/
        │   │   ├── shared/contractsAndPrompt.test.ts
        │   │   ├── main/
        │   │   │   ├── botServicesAndTasks.test.ts
        │   │   │   ├── botTurnAndSupervisor.test.ts
        │   │   │   └── botDelegationMemoryAndStore.test.ts
        │   │   └── renderer/botComponents.test.ts
        │   ├── translate/main/appCenterAndTranslate.test.ts
        │   ├── note/
        │   │   ├── main/noteService.test.ts
        │   │   └── renderer/
        │   │       ├── noteRendererUtils.test.ts
        │   │       └── markdownCommandsAndCache.test.ts
        │   └── toolbox/renderer/toolboxUtils.test.ts
        ├── toolPanel/
        │   ├── file/main/fileGitObsAndBrowser.test.ts
        │   ├── terminal/main/terminalService.test.ts
        │   ├── toolPanel/renderer/toolPanelAndBrowserStores.test.ts
        │   └── browser/renderer/browserScripts.test.ts
        ├── platform/main/
        │   ├── platformServices.test.ts
        │   └── envOpenWithAndDiscover.test.ts
        └── renderer/shell/shellAndCommonComponents.test.ts
```

### 1.2 核心设计决策

| 决策项 | 选定方案 | 理由 |
|---|---|---|
| 测试框架 | 仅引入精确版 `vitest@5.1.2` | 原生兼容当前 `vite@8.4.4` 与 Node 24；安装时使用 `--ignore-scripts` 避免重触发 Electron / 原生依赖重建 |
| 目录落位 | 独立 `xxl-ai-desk/tests/` 镜像 `src/modules/` | 不破坏 `.agents/skills/xxl-ai-desk/SKILL.md` 的两级模块目录规范，不侵入原 `tsconfig` |
| DOM 测试包 | Phase 7 引入精确版 `jsdom@29.1.1` + `@vue/test-utils@2.6.0`（按文件 `// @vitest-environment jsdom`） | 实测 `happy-dom@21.0.4` 存在 `Node.prototype.nodeName` 返回空串与 `NodeIterator` 跳过提升后子节点两处底层缺陷，导致 `DOMPurify 3.5.1` 消毒失真；改用 `jsdom@29.1.1`（兼容 Node 24、官方支持 DOMPurify、消除 KaTeX quirks-mode 警告），且默认仍维持 `node` 环境不拖慢既有 53 个后端套件 |
| 缺陷处理 | 零改生产代码 + `it.fails()` 断言正确行为 | 保证 `npm test` 退出码恒为 `0`，同时在后续修复某缺陷时由 Vitest 自动提醒将其转为普通 `it()` 回归用例 |

### 1.3 常用命令

```powershell
cd xxl-ai-desk
npm test                  # 运行全部单测（vitest run）
npm run test:watch        # 监听模式
npm run type-check:test   # 仅检查 tests/ 与 vitest.config.ts 的严格类型
npm run type-check        # 既有 node + web 类型检查
npm run build             # 完整类型检查 + 三进程构建
```

---

## 二、XXL-AI-Desk 单元测试编写范式（供后续扩写复用）

### 2.1 三层测试金字塔

1. **L1 · 纯逻辑 / Worker / 工具层（当前 Phase 1 已落地）**
   - 对象：`shared/*`、`worker/{content,model,runtime,tool,skill,mcp}`、`main/{content,model}`。
   - 特点：无 DB、无 Electron 窗口；用 `tempDir`、`setInteractionSender`、`configureHarness` 即可毫秒级跑完。
2. **L2 · 主进程服务 + 真实内存 SQLite（Phase 2 衔接 `chat` / `bot` / `knowledge` / `schedule`）**
   - 已实测确认：本机 Node `v24.11.1` 可直接加载 `better-sqlite3` 并执行 `auto_vacuum = INCREMENTAL`、`VACUUM`、`journal_mode = WAL` 与 Drizzle DDL。
   - 建议做法：在 `tests/helpers/sqlite.ts` 提供 `createMemoryDb()`，复用各域 `ddl.ts` 在 `:memory:` 建库。
3. **L3 · Renderer 状态机与组件（按需引入 DOM 依赖）**
   - 优先单测纯函数（如 `chat/renderer/utils/turnSteps.ts`、`config/stepView.ts`、`store/messageMapping.ts`），最后再考虑引入 `happy-dom` + `@vue/test-utils`。

### 2.2 依赖隔离与 Mock 边界清单

| 依赖 | 隔离方式 | 落位 / 示例 |
|---|---|---|
| `electron-log/main` | 全局静默 Mock（`debug/info/warn/error/log` 为 `vi.fn()`） | `tests/setup.ts` |
| `harness.*` i18n 词条 | 直接导入 `@modules/harness/worker/i18n` 注册词典 | `tests/setup.ts` |
| `HarnessDeps` 数据/存储/事件端口 | `createFakeHarnessDeps()` + `configureHarness(deps)` | `tests/helpers/harnessFixtures.ts` |
| `os.tmpdir()`（避免临时测试路径被沙箱误判为系统临时目录） | `vi.hoisted` + `vi.mock('os', async (importOriginal) => ...)` 将 `tmpdir()` 指向隔离的 `fakeSysTmp` | `sandbox.test.ts` |
| `@modules/plugin/mcp/worker` 外部连接 | `vi.hoisted` + `vi.mock('@modules/plugin/mcp/worker', ...)` 桩化 `getMcpConnection / callMcpTool / loadPiMcp` | `namingAndConvert.test.ts` |
| `node:fs` 临时工作区 | `createTempDir()` 创建、`afterEach` 中 `cleanup()` | `tests/helpers/tempDir.ts` |

### 2.3 全局单例状态清理规范

`harness` 内多处模块维护进程级单例 `Map / Set`，编写测试时必须在 `beforeEach / afterEach` 中成对清理，防止串扰：

- `sandbox.ts`：`clearSessionPermissions(sessionId)`（推荐每个用例自增 `sessionId`）
- `hitl.ts`：`cancelAllInteractions()` + `setInteractionSender(null)`
- `interaction.ts`：`setInteractionAutoResolver(null)` + `clearInteractions()`
- `status.ts`：测试注册监听器后显式调用返回的 `off()`

### 2.4 用 `it.fails()` 锁定缺陷与修复升级流程

```ts
/*
 * DEFECT-Hxx：src/modules/xxx.ts#L行号
 * 实际缺陷：简述根因与当前错误行为。
 */
it.fails('期望的正确行为描述（DEFECT-Hxx）', () => {
  expect(actualResult).toBe(expectedCorrectBehavior)
})
```

> [!TIP]
> 确保 `it.fails()` 失败原因**严格是目标业务断言失败**（而非 import / setup / 参数拼错）。当后续修复该缺陷后，Vitest 会自动报 `Error: Expect test to fail`，此时将 `it.fails` 改为 `it` 即可无缝升级为永久回归测试。

---

## 三、`harness` Phase 1 架构导读与测试矩阵

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/common/main/utils/pathGuard.test.ts` | `common/main/utils/pathGuard.ts` | `canonicalize` 解析符号链接与未创建祖先；`isWithinRoot` 防兄弟前缀与 `..` 穿越 | 5 | 2 |
| `tests/modules/harness/shared/messageStatus.test.ts` | `harness/shared/messageStatus.ts` | 状态优先级 `aborted > error/errorMessage > length > 可见片段 > error`；纯 thinking 不算成功 | 4 | 0 |
| `tests/modules/harness/shared/session.test.ts` | `harness/shared/session.ts` | 枚举边界归一；`schedule / bot` 强制 `autonomous` | 5 | 0 |
| `tests/modules/harness/shared/content/historyAndSerialize.test.ts` | `shared/content/history.ts` + `main/content/serialize.ts` | 剥离 `thinking`、`requestTrace`、悬空 `toolCall` 与裁剪后孤立 `toolResult`；窗口 50 条 / 120k 字符（忽略图片 base64） | 9 | 3 |
| `tests/modules/harness/main/content/prompt.test.ts` | `harness/main/content/prompt.ts` | 9 段固定顺序渲染；无工具省略权限/工具约束/文件交付/交互段落 | 4 | 0 |
| `tests/modules/harness/main/model/target.test.ts` | `harness/main/model/target.ts` | 严格模式禁静默回退；宽松模式按会话 → 默认 → 首个 `chat` 回退 | 5 | 0 |
| `tests/modules/harness/main/session/statusAndInteraction.test.ts` | `main/session/status.ts` + `main/runtime/{interaction,interactionPolicy}.ts` + `worker/runtime/hitl.ts` | 状态写库与订阅统一出口；无人值守主进程结算；双端 `requestId` 配对防悬挂 | 10 | 1 |
| `tests/modules/harness/worker/content/token.test.ts` | `harness/worker/content/token.ts` | CJK 1 token/字、非 CJK 4 字符/token；`messageTokens` 钳位 ≥ 0 | 2 | 0 |
| `tests/modules/harness/worker/model/buildAndInvoke.test.ts` | `harness/worker/model/{build,invoke}.ts` | 跨应用唯一 Pi 模型适配：`normalizeBaseUrl`、`USER_AGENT`、`{session}`、标签映射、本地免 Key | 5 | 1 |
| `tests/modules/harness/worker/runtime/sandbox.test.ts` | `harness/worker/runtime/sandbox.ts` | 全局读；`read-only` 优先于信任域；敏感路径硬拦截；多目标合并去重一次审批 | 6 | 2 |
| `tests/modules/harness/worker/tool/shellPolicy.test.ts` | `harness/worker/tool/shellPolicy.ts` | 危险命令规则拦截；仅识别写入用途静态路径（忽略读取/heredoc/URL/变量） | 3 | 5 |
| `tests/modules/harness/worker/tool/toolkitAndRegistry.test.ts` | `harness/worker/tool/{toolkit,registry,assemble}.ts` | 注册表统一开关/权限过滤、`raceAbort` 终止竞速与 `clipToolResult` 截断 | 4 | 0 |
| `tests/modules/harness/worker/tool/fsTools.test.ts` | `harness/worker/tool/{fsRead,fsWrite}.ts` | 行号切片读取、图片 base64 内联、自动建父目录、精确字面量文本编辑 | 4 | 3 |
| `tests/modules/harness/worker/tool/askUserTool.test.ts` | `harness/worker/tool/interaction.ts` | 1~10 题、2~20 去重选项、`1/N` 推进、`declined` 停止、`autonomous` 续推 | 3 | 1 |
| `tests/modules/harness/worker/skill/skillTool.test.ts` | `harness/worker/skill/tool.ts` | 无技能不装配；`name/id` 忽略大小写匹配；防目录穿越/软链/二进制读取 | 3 | 0 |
| `tests/modules/harness/worker/mcp/namingAndConvert.test.ts` | `harness/worker/mcp/{naming,convert}.ts` | `mcp_{server}_{tool}` ≤64 字符防冲突；单服务故障隔离；图片 details 压缩 | 5 | 0 |
| **Phase 1 小计** | **16 个测试套件** | **共 95 个用例** | **77** | **18** |

### 3.2 Phase 2 测试矩阵（异步编排与状态机层）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/harness/worker/session/runtime.test.ts` | `harness/worker/session/runtime.ts` | 指纹复用/重建；`activeAgents` 与缓存解耦；`abortedSessions` 覆盖冷启动竞态 | 4 | 1 |
| `tests/modules/harness/worker/loop/loopAndMessage.test.ts` | `harness/worker/loop/{index,message}.ts` | 5 次连续重试；`length` 清零计数续写；终止标记优先级；图片仅随首轮发送 | 7 | 2 |
| `tests/modules/harness/worker/session/summaryAndMemoryWorker.test.ts` | `worker/session/summary.ts` + `worker/memory/generate.ts` | 6 维摘要与 4 维记忆提示词；低温度 `0.2`；严格截断 2000 字符 | 2 | 0 |
| `tests/modules/harness/worker/mcp/runtimeAndMainBridge.test.ts` | `worker/mcp/runtime.ts` + `main/{skill,mcp}/index.ts` | 2000ms 装配预算不阻塞首字（`late` Promise）；技能过滤保序；MCP 桥接超时与语言 | 4 | 0 |
| `tests/modules/harness/main/runtime/host.test.ts` | `harness/main/runtime/host.ts` | 懒启动/重拉；单轮互斥与延后 `evict`；异常退出结算；`disposeRuntime` 优雅关闭 | 4 | 2 |
| `tests/modules/harness/main/session/summaryAndMemoryMain.test.ts` | `main/session/summary.ts` + `main/memory/trigger.ts` | 压缩三阈值与并发去重；5 分钟保鲜期与多会话转录过滤；失败保留旧值 | 3 | 1 |
| `tests/modules/harness/main/loop/turn.test.ts` | `harness/main/loop/turn.ts` | RAG 预检索附着 `stepNo=1`；3s 草稿落库；多模态附件与指纹；丢弃清理 | 5 | 3 |
| **Phase 2 小计** | **7 个测试套件** | **共 38 个用例** | **29** | **9** |

### 3.3 Phase 3 测试矩阵（`common/main/db` + `chat` 全分层 + 真实内存 SQLite）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/common/main/db/db.test.ts` | `common/main/db/index.ts` | `INCREMENTAL` / `WAL` 初始化与种子；缺列/旧必填列/损坏库自动备份重建；扩展列兼容不重建 | 4 | 0 |
| `tests/modules/chat/shared/metricsAndStep.test.ts` | `chat/shared/{metrics,step}.ts` | 指标与上下文 JSON 往返归一/非法归零；`resolveToolStepKind` 全工具与浏览器三工具映射 | 6 | 0 |
| `tests/modules/chat/main/sessionService.test.ts` | `chat/main/sessionService.ts` | 真实 SQLite CRUD、轮次快照生命周期、分页钳位、多模态历史重建、级联删除与附件校验、联调 `runTurn` | 5 | 3 |
| `tests/modules/chat/main/metricsAndEventService.test.ts` | `chat/main/{metricsService,eventService}.ts` | 增量指标投影与 sink 推送；水位/轮次失配自动重建；仅清理 `llm_data.request` 保留响应与工具结果 | 2 | 1 |
| `tests/modules/chat/renderer/turnStepsAndStepView.test.ts` | `chat/renderer/{utils/turnSteps,config/stepView,utils/format}.ts` | `buildMessageSteps` 聚合、过滤脱敏思考、稳定排序、兜底步骤；`STEP_VIEWS` 全覆盖与摘要截断 | 4 | 1 |
| `tests/modules/chat/renderer/messageMappingStreamAndQueue.test.ts` | `chat/renderer/{store/{messageMapping,stream,queue},composables/useRecentSessions}.ts` | 按需加载、`retry` 不合并、80ms 流式节流与多会话隔离、FIFO 队列删空键、最近会话 LRU 上限 10 | 3 | 2 |
| **Phase 3 小计** | **6 个测试套件** | **共 31 个用例** | **24** | **7** |

### 3.4 Phase 4 测试矩阵（业务域：`schedule` / `plugin/knowledge` / `appCenter/apps/bot`）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/schedule/shared/ruleAndValidate.test.ts` | `schedule/shared/{rule,validate}.ts` | Quartz 7 段表达式解析/归一/`L` 末尾；`croner` 日周交集；最小 60s 间隔与字段校验 | 4 | 0 |
| `tests/modules/schedule/main/scheduleRuntime.test.ts` | `schedule/main/{scheduledTaskService,runLog,runner,inspection}.ts` | 自然排序、部分唯一索引幂等、并发与阻塞策略（`skip`/`force`）、单链巡检超时先 `abort` 后强制结算 | 4 | 1 |
| `tests/modules/plugin/knowledge/main/chunkAndEmbedding.test.ts` | `plugin/knowledge/main/{chunk,embedding,documentParse}.ts` | 段落优先分片与 overlap；16 条分批/乱序重排/异常；Float32 与余弦边界；txt/md 清洗 | 5 | 1 |
| `tests/modules/plugin/knowledge/main/knowledgeServices.test.ts` | `plugin/knowledge/main/{knowledgeBaseService,knowledgeDocService,retrievalService}.ts` | 参数变化清旧向量、`topK` 保留向量；上传故障隔离与磁盘级联；多库缓存复用与降级 | 3 | 0 |
| `tests/modules/appCenter/apps/bot/shared/contractsAndPrompt.test.ts` | `bot/shared/contracts.ts` + `bot/main/prompt.ts` | 事件过滤/上限 50；仅查绑定项目会话（上限 20）；`toChatMessages` 隔离同步消息 | 4 | 0 |
| `tests/modules/appCenter/apps/bot/main/botServicesAndTasks.test.ts` | `bot/main/{botService,messageService,projectSession,taskService}.ts` | 单行懒创建、历史隔离、会话复用与 12k 截断、任务全生命周期与命令 | 4 | 3 |
| `tests/modules/appCenter/apps/bot/main/botTurnAndSupervisor.test.ts` | `bot/main/{decision,turn,supervisor}.ts` + `bot/worker/loop/chat.ts` | JSON 决策、5 轮工具循环、`inspectTask` 状态机、阻塞单次提示、流式与 `abortChat` | 4 | 2 |
| **Phase 4 小计** | **7 个测试套件** | **共 35 个用例** | **28** | **7** |

### 3.5 Phase 5 测试矩阵（插件 / 设置 / 应用 / 工具面板 / 平台全覆盖）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/plugin/agent/main/agentService.test.ts` | `plugin/agent/main/{agentService,seed}.ts` | 3 个预设种子幂等、名称/长度/唯一校验、更新回落与过滤已删 `kbIds`、引用计数与内置保护 | 3 | 0 |
| `tests/modules/plugin/project/main/projectAndMemory.test.ts` | `plugin/{project,memory}/main/{project,memory}Service.ts` | 项目 1:1 绑定、`defaultWorkspace` 识别、记忆 8k 截断/空删/游标保留/实时项目名与孤儿清理 | 2 | 1 |
| `tests/modules/plugin/mcp/main/mcpServiceAndClient.test.ts` | `plugin/mcp/{main/service,worker/client}.ts` | 密钥加密落库、`health` 随配置重置、指纹缓存/并发 `inflight` 去重/5m 冷却/stderr 压缩/`testMcpServer` | 2 | 1 |
| `tests/modules/plugin/skill/main/skillImportAndInstall.test.ts` | `plugin/skill/main/{import,service,install,github/*}.ts` | YAML 解析、目录/Zip 安全校验（Zip Slip/盘符/软链）、UTF-8 分页、双向对账、30m 归档缓存与安装上限 | 4 | 2 |
| `tests/modules/settings/provider/main/providerAndSettings.test.ts` | `settings/{provider,settings}/main/*` + `common/{shared,main/utils}/*` | 密钥 base64、种子与目标解析、远程拉模型双格式/超时、备份恢复、设置钳位与快捷键、多模态附件内联 | 4 | 1 |
| `tests/modules/appCenter/apps/translate/main/appCenterAndTranslate.test.ts` | `appCenter/appCenter/main/appService.ts` + `apps/translate/{main,worker}/*` | 应用安装启用/卸载保配置/订阅、翻译设置与提示词、流式开关、`done` 尾段补齐/自动重试/中止 | 3 | 1 |
| `tests/modules/appCenter/apps/note/main/noteService.test.ts` | `appCenter/apps/note/main/{notePath,noteService}.ts` | 自定义可写目录、增删改移复制、隐藏点文件与 `resource`、图片落盘与校验 | 2 | 2 |
| `tests/modules/toolPanel/file/main/fileGitObsAndBrowser.test.ts` | `toolPanel/{file,git,observation,browser}/*` | 文件沙箱/二进制/上传去重、真实 Git 仓库全操作与重命名配对/监听引用计数、观测摘要、URL 归一 | 4 | 1 |
| `tests/modules/platform/main/platformServices.test.ts` | `platform/main/*` + `common/main/utils/localFileRoots.ts` | 特权协议 `400/403/200/206/416`、另存为沙箱、Atom Feed 解析/跳过云版与 Pre-release/域名白名单 | 3 | 1 |
| **Phase 5 小计** | **9 个测试套件** | **共 37 个用例** | **27** | **10** |

### 3.6 Phase 6 测试矩阵（浏览器/Shell/Watcher/社区/渲染层纯工具与 Bot Store）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/harness/worker/tool/browserToolsAndShell.test.ts` | `harness/worker/tool/{browser/*,shell}.ts` + `toolPanel/browser/main/*` | 浏览器三工具全动作、动作桥配对/超时/取消、CDP 上传 attach-detach、`bash` 执行与 HITL 审批拦截 | 3 | 2 |
| `tests/modules/common/main/utils/watcherCacheAndBranding.test.ts` | `common/main/utils/{directoryWatcher,ttlCache}.ts` + `brandingService.ts` | 目录监听引用计数与 50ms 去抖、TTL 过期/FIFO 淘汰、品牌资源 SVG 差异校验与替换删旧 | 3 | 0 |
| `tests/modules/plugin/mcp/main/communityAndGithubDownload.test.ts` | `mcpSoAdapter.ts` + `skillsShAdapter.ts` + `githubDownload.ts` | 社区 HTML/JSON 解析与重试、tar.gz `strip:1` 解压、跳过 `.git`/symlink、拦截穿越/404/超限/取消 | 3 | 1 |
| `tests/modules/appCenter/apps/bot/main/botDelegationMemoryAndStore.test.ts` | `bot/main/{delegation,memoryService}.ts` + `bot/renderer/store.ts` | 委派收尾回调、记忆阈值门控与并发去重、Pinia 队列/后台汇总隔离/`tasksSeq` 乱序丢弃 | 3 | 0 |
| `tests/modules/common/renderer/commonRendererUtils.test.ts` | `common/renderer/{config/layout,utils/*}.ts` + `toolPanelStorage` | `desk-file` URL 编码、尺寸上限、IPC 错误剥离、快捷键精确匹配、防抖持久化剔除终端标签 | 4 | 1 |
| `tests/modules/plugin/mcp/renderer/mcpSnippetAndRuleShape.test.ts` | `mcpSnippet.ts` + `ruleShape.ts` + `gitChangeTree.ts` | 安装片段评分与解析、定时频率识别、Git 多级变更树排序/计数/折叠拍平 | 3 | 1 |
| `tests/modules/appCenter/apps/note/renderer/noteRendererUtils.test.ts` | `note/renderer/utils/{outline,tree,path}.ts` | ATX 标题大纲清洗与树构建、笔记树递归过滤、跨平台相对路径 | 2 | 1 |
| `tests/modules/appCenter/apps/toolbox/renderer/toolboxUtils.test.ts` | `toolbox/renderer/utils/{diff,encoding,json,text,timestamp}.ts` | LCS 行级 diff、4 类编解码、JSON 校验定位与转义、文本 6 操作与统计、时间戳互转 | 4 | 1 |
| **Phase 6 小计** | **8 个测试套件** | **共 32 个用例** | **25** | **7** |

### 3.7 Phase 7 测试矩阵（UI DOM 与 Vue SFC 组件层）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/common/renderer/components/markdownAndClipboard.test.ts` | `MarkdownBlock/{sanitize,useMarkdown,useCodeBlock,useMermaid,index.vue}` + `useContentLink` + `clipboard` | 安全消毒矩阵、表格/外链/折叠代码块/媒体播放器/文件卡片/LRU 缓存、剪贴板降级、链接委托、Mermaid 缓存与异常清理 | 8 | 4 |
| `tests/modules/toolPanel/browser/renderer/browserScripts.test.ts` | `toolPanel/browser/renderer/utils/browserScripts.ts` | 注入脚本在真实 DOM 执行：Shadow DOM 读取/探针、稳定 ref 快照、点击/定位/悬停/拖拽/滚动、表单填写、对话框拦截 | 5 | 2 |
| `tests/modules/chat/renderer/components/interactionAndChatWidgets.test.ts` | `FileCard` + `interaction/*` + `ContextUsage` + `TokenUsage` + `ThinkingTicker` + `useToolView` | 徽章与下载失败提示、命令/写入审批、单多选与 `__other__` 冲突规避、用量分级、跑马灯截断与资源释放 | 8 | 0 |
| `tests/modules/chat/renderer/components/chatSearchAndUiStore.test.ts` | `ChatSearchBox.vue` + `chat/renderer/store/ui.ts` + `sessionScopedStorage.ts` | `Ctrl+F` 激活门控、120ms 防抖检索、循环切换与高亮清理；UI 切片防抖合并、附件过滤、滚动钳位与失效清理 | 3 | 0 |
| `tests/modules/appCenter/apps/bot/renderer/botComponents.test.ts` | `BotTaskDock.vue` + `BotTaskCard.vue` + `BotMessageItem.vue` | 多任务排序与 5s 闪退/5600ms 兜底/重跑取消退场/卸载清理、规划/推进/汇总/失败态、消息角色过滤与操作事件 | 4 | 0 |
| `tests/renderer/shell/shellAndCommonComponents.test.ts` | `shell/config/nav.ts` + `layout.ts` + `persistedWidth.ts` + `useQuickAction.ts` + `DeskEmpty` + `PageHeading` | 板块归属与 `apps` 子应用防误高亮、侧栏宽度防抖与折叠、8 项快捷动作、公共组件插槽与属性 | 6 | 0 |
| **Phase 7 小计** | **6 个测试套件** | **共 41 个用例** | **34** | **7** |

### 3.8 Phase 8 测试矩阵（终端 / 调度器 / 平台环境 / 社区编排 / 笔记命令 / 工具面板与浏览器 Store）

| 测试文件 | 对应源码 | 核心设计意图与不变量 | 通过 | 预期失败 |
|---|---|---|---:|---:|
| `tests/modules/toolPanel/terminal/main/terminalService.test.ts` | `toolPanel/terminal/main/terminalService.ts` | PTY 参数校验与回退、单会话 4 / 全局 16 上限、256KB 环形缓冲、`reassignTerminals` 迁移与资源回收 | 3 | 1 |
| `tests/modules/schedule/main/schedulerAndTaskJob.test.ts` | `schedule/main/{scheduler,taskJob,keepAwake,runState}.ts` | `keepAwake` 幂等、`runState` 一次性消费、`taskJob` 签名复用与错过策略、休眠唤醒与单步异常隔离 | 5 | 0 |
| `tests/modules/platform/main/envOpenWithAndDiscover.test.ts` | `platform/main/{env,openWith,startupNotice}` + `http` + `{skill,mcp}/main/discover` | 内置 Node shim 与 MCP PATH 排他、超时中断、打开方式/启动弹窗、发现缓存与 `cached: true` 标记 | 5 | 3 |
| `tests/modules/appCenter/apps/note/renderer/markdownCommandsAndCache.test.ts` | `note/renderer/utils/markdownCommands.ts` + `editorStateCache` + `useHighlight` + `hash` | 行内/标题/列表/块级/10 种 Mermaid 模板与激活态、10 条写入序淘汰、语法高亮与 WebCrypto 摘要 | 4 | 1 |
| `tests/modules/toolPanel/toolPanel/renderer/toolPanelAndBrowserStores.test.ts` | `toolPanel/{toolPanel,file,terminal,git,browser}/renderer/store` + `browserActionQueue` | 工具面板全动作、`adoptDraft` PTY 迁移与立即落盘、动作队列串行与取消、浏览器重载重映射 `activeId` | 4 | 1 |
| `tests/modules/schedule/renderer/scheduleUtilsAndShortcutInput.test.ts` | `ruleText` + `time` + `sessionOptions` + `useCommandPalette` + `sessionLabels` + `ShortcutInput.vue` | 规则文案与日期边界跨月、选项与会话状态全覆盖、命令面板单例、快捷键录制交互 | 4 | 0 |
| **Phase 8 小计** | **6 个测试套件** | **共 31 个用例** | **25** | **6** |
| **总计（Phase 1–8）** | **65 个测试套件** | **共 340 个用例** | **269** | **71** |

---

## 四、实证发现的缺陷台账（共 71 个锁定用例）

> [!WARNING]
> 以下所有缺陷均已通过真实 `vitest` 用例在本分支上以 `it.fails()` 零侵入锁定。其中 `DEFECT-H06a/b`、`DEFECT-H08a/b` 的生产修复已独立拆至基于 `master` 的纯净上游 PR `#17`（`fix/desk-harness-edit-history`）；`DEFECT-H14`、`DEFECT-H15`、`DEFECT-H16` 已提交上游 Issue `#21`（关联 PR `#18`，`fix/desk-harness-turn-history`）；`DEFECT-B01`（P0）已提交上游 Issue `#19`（关联 PR `#20`，`fix/desk-bot-apply-replan`）；其余 62 项待评审排期修复（Phase 8 新增 6 项，含 **1 个 P1：`DEFECT-PF01`**，**无新增 P0 缺陷**）。

| 编号 | 严重度 | 源码位置 | 缺陷摘要与最小复现 | 状态 / 建议修复方向 |
|---|---|---|---|---|
| `DEFECT-H01a` | **P1** | `harness/worker/tool/shellPolicy.ts#L275` | `looksLikePath` 的 `/\\[nrt]/` 正则将合法 Windows 路径 `C:\temp\evil.txt`（含 `\t`）误判为转义代码片段过滤，导致越界写入漏检 | 待修复：先识别 Windows 盘符绝对路径（`/^[A-Za-z]:\\/`）或仅在含多字符转义语境下过滤 |
| `DEFECT-H01b` | **P1** | `harness/worker/tool/shellPolicy.ts#L311` | `absoluteToken` 仅检查 `value.includes('/')`，漏检 Windows 反斜杠相对越界 `echo hi > ..\outside.txt` | 待修复：改为 `value.includes('/') \|\| value.includes('\\')` |
| `DEFECT-H01c` | **P1** | `harness/worker/tool/shellPolicy.ts#L36-L52` | `WRITE_OPERAND_COMMANDS` 仅有 Unix 命令，缺失 `del / erase / rd / rmdir` 等 Windows 原生写命令，导致 `del C:\other\important.txt` 漏检 | 待修复：补充 Windows 常见删除/写入命令别名 |
| `DEFECT-H02` | **P2** | `harness/worker/tool/shellPolicy.ts#L119-L130` | `detectDangerousCommand` 对整串命令直接跑正则，未剥离引号内容，导致 `git commit -m "fix reboot crash"` 被误拦为关机命令 | 待修复：匹配前剥离引号内纯文本或区分命令位置与普通参数字符串 |
| `DEFECT-H03` | **P1** | `harness/worker/tool/shellPolicy.ts#L242-L249, L373` | `tokenize` 把 `>>` 拆成两个 `>`，解析 `cp ./a.txt <outside> >> ./log.txt` 时 `./log.txt` 混入 `operands` 末尾，覆盖掉真实越界目标 `<outside>` 导致漏检 | 待修复：分词阶段识别 `>>` / `2>` / `2>&1` 为完整重定向 token |
| `DEFECT-H04a` | **P2** | `common/main/utils/pathGuard.ts#L36` | `rootPath` 为卷根目录（`E:\` 或 `/`）时，`rootPath + sep` 拼出双斜杠（`E:\\` / `//`），`isWithinRoot(root, join(root, 'foo'))` 恒为 `false` | 待修复：使用 `rootPath.endsWith(sep) ? rootPath : rootPath + sep` |
| `DEFECT-H04b` | **P2** | `common/main/utils/pathGuard.ts#L36` | Windows NTFS 大小写不敏感，但未创建目录的大小写变体（`NoSuchDir` vs `nosuchdir\a.txt`）因区分大小写比较误判为越界 | 待修复：Windows 平台对比前统一 `.toLowerCase()` |
| `DEFECT-H05a` | **P3** | `harness/worker/runtime/sandbox.ts#L166, L184` | `guardPaths` 传入 `[insideFile, outsideFile]` 时，首次审批通过返回 `pending[0]`（`outsideFile`），`sessionTrusted` 命中时返回 `targets[0]`（`insideFile`），语义不一致 | 待修复：统一返回 `targets[0]`（或显式返回被审批列表字段） |
| `DEFECT-H05b` | **P1** | `harness/worker/runtime/sandbox.ts#L73-L75` | `tempRoots()` 无条件包含 `'/tmp'`，Windows 上 `resolve('/tmp')` 解析为当前盘根目录（如 `E:\tmp`），导致 `workspace-write` 免审放行盘根 `\tmp` 写入 | 待修复：仅在非 Windows 平台追加 `'/tmp'` |
| `DEFECT-H06a` | **P1** | `harness/shared/content/history.ts` | `historyEntriesOf` 在遇到损坏 JSON 或 `system` 行时返回 `{ message: null, source }`，原 `trimHistory` 在过滤 `null` 前就把 `null` 传给 `stripThinking`，抛 `TypeError` | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的 PR 分支 `fix/desk-harness-edit-history`**（入口先过滤 `entry.message !== null`） |
| `DEFECT-H06b` | **P2** | `harness/shared/content/history.ts` | 条数/字符裁剪切断前置 `assistant(toolCall)` 后，残留孤立 `toolResult` 送给模型 | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的 PR 分支 `fix/desk-harness-edit-history`**（新增 `stripOrphanedToolResults` 在裁剪后清理孤立 `toolResult`） |
| `DEFECT-H07` | **P2** | `harness/main/runtime/interaction.ts#L114-L120` | `cancelInteractionsOf(sessionId)` 在会话中止/删除清理挂起交互时调用 `releasePrompt`，`pendingCount` 归零时会误调用 `setSessionStatus(sessionId, 'running')`，导致状态短暂回闪 | 待修复：区分「正常应答出队（恢复 `running`）」与「取消/终止出队（不改写为 `running`）」 |
| `DEFECT-H08a` | **P1** | `harness/worker/tool/fsWrite.ts` | `edit` 在 `replace_all=false` 时调用 `content.replace(old_string, new_string)`，`new_string` 含 `$$` / `$&` 等特殊替换模式时会损坏写入内容 | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的 PR 分支 `fix/desk-harness-edit-history`**（改为 `content.replace(old_string, () => new_string)`） |
| `DEFECT-H08b` | **P2** | `harness/worker/tool/fsWrite.ts` | `edit` 未拦截空 `old_string: ''`，`content.includes('')` 恒为真，`replace_all=true` 时会在每个字符之间插入 `new_string` | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的 PR 分支 `fix/desk-harness-edit-history`**（新增早返回拦截及中英文 `runtime.tool.editEmptyOldString` 文案） |
| `DEFECT-H09` | **P2** | `harness/worker/model/build.ts#L70` | Node 中 `new URL('http://[::1]:11434').hostname` 返回 `"[::1]"`，而 `isLocalBaseUrl` 比对的是 `"::1"`，导致 IPv6 本地服务未自动补 `'not-required'` | 待修复：改为比对 `'[::1]'` 或先剥离首尾方括号 |
| `DEFECT-H10` | **P3** | `harness/worker/tool/fsRead.ts#L89-L98` | 非空 3 行文件传入 `offset: 100` 时，`slice` 为空导致误报「文件为空」，且返回矛盾元数据 `startLine: 100, endLine: 3` | 待修复：当 `lines.length > 0 && start >= lines.length` 时返回明确越界提示并修正元数据 |
| `DEFECT-H11` | **P3** | `harness/worker/tool/interaction.ts#L232-L238` | 2 题 `ask_user` 中第 1 题被拒绝（`declined`）时，`parts.push(...)` 在 `break` 之前执行，导致 `details.answered` 返回 `1` 而非 `0` | 待修复：独立计数实际 `answered / autonomous` 题数后再写入 `details.answered` |
| `DEFECT-H12` | **P1** | `harness/worker/session/runtime.ts#L25-L37` | `acquireAgent` 把 `create()` 返回的 Promise 直接缓存且未挂失败清理；首次构建 reject 后，相同 `sessionId + fingerprint` 永久命中失败 Promise | 待修复：在 `runtime.catch(() => { if (runtimes.get(sessionId)?.runtime === runtime) runtimes.delete(sessionId) })` 自动驱逐 |
| `DEFECT-H13a` | **P1** | `harness/worker/loop/index.ts#L387-L389` | 首轮带 `knowledgeContext` 提问已入上下文（文本为 `${knowledgeContext}\n\n${text}`）后抛错，`hasUserText(agent, text)` 严格比对原 `text` 返回 `false`，导致重试复位 `first=true` 重复注入 RAG 与图片 | 待修复：按首轮实际已发送文本或布尔标记判断用户提问是否已入上下文 |
| `DEFECT-H13b` | **P1** | `harness/worker/loop/index.ts#L326-L333` | `lastAssistant(agent)` 从末尾扫描未限定 `>= start`；若上下文已有上一轮 `assistant(stop)` 且本轮 `prompt` 静默返回未产新消息，会误判为本轮 `done` | 待修复：`lastAssistant` 增加 `start` 下界或直接读取 `slice(start)` 范围 |
| `DEFECT-H14` | **P0** | `harness/main/loop/turn.ts#L486-L488` | 使用 `Math.max(summary.lastMessageId, turnId)` 作为 `afterId` 传给 `listHistoryMessagesAfter`（底层 SQL 为 `WHERE id > afterId`）；因 `turnId` 是本轮刚插入的新用户消息 ID，大于此前所有消息，**导致多轮会话全部历史上下文被清空** | 本分支 `it.fails()` 锁定（含 `chat/main/sessionService.test.ts` 真实 SQLite 端到端回归锁定）；**修复已拆至基于 `master` 的纯净上游 PR `#18`（`fix/desk-harness-turn-history`）** |
| `DEFECT-H15` | **P1** | `harness/main/loop/turn.ts#L370, L381` | `fail()` 先调用一次 `describeError`，随后 `emitEvent({ type: 'error', message: tip })` 在 `contextReady=true` 时再次调用 `describeError`，导致渲染层收到的错误文案双层嵌套重复 | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的纯净上游 PR `#18`（`fix/desk-harness-turn-history`）** |
| `DEFECT-H16` | **P1** | `harness/main/loop/turn.ts#L567-L576` | 运行中调用 `abortTurn(sessionId)` 后若 worker 返回 `{ ok: true, messages }`，`runTurn` 在 `finally` 改为 `aborted` 之前仍会先写 `completed` 并触发 `maybeCompressSession` / `maybeGenerateMemory` | 本分支 `it.fails()` 锁定；**修复已拆至基于 `master` 的纯净上游 PR `#18`（`fix/desk-harness-turn-history`）** |
| `DEFECT-H17a` | **P2** | `harness/main/runtime/host.ts#L115, L216` | `runTurnRuntime` 的 busy 提示与非退出态进程异常退出提示硬编码中文，未走 `t('runtime.sessionBusy')` / `t('runtime.error.runtimeProcessExited')` | 待修复：统一改为 `t(...)` 取词 |
| `DEFECT-H17b` | **P2** | `harness/main/runtime/host.ts#L137-L145` | `browser-action` 未校验 `sessionActiveResolver` 且缺少 `.catch()`；已删会话仍驱动渲染层动作，且 `requestBrowserAction` reject 会引发 Unhandled Rejection 与 worker 工具悬挂 | 待修复：先校验 `sessionActiveResolver`，并给 `.then(...)` 补 `.catch()` 回传 `{ ok: false, error }` |
| `DEFECT-H18` | **P2** | `harness/main/memory/trigger.ts#L183` | `maybeGenerateMemory` 异步等待模型返回后未复核 `data.getProject(project.id)`；生成期间若项目被删除仍会写入孤儿记忆 | 待修复：落库前复核项目仍存在 |
| `DEFECT-C01` | **P2** | `chat/main/metricsService.ts#L316, L328-L333` | `rebuildSessionMetrics` 在会话已无任何成功模型事件时，`latestContextOf` 回退保留旧 `row.contextJson`；删除全部消息后 `context.used` 仍不为 0 | 待修复：无成功模型事件且会话消息清空时重置为 `EMPTY_SESSION_CONTEXT` |
| `DEFECT-C02` | **P2** | `chat/main/sessionService.ts#L270` | `updateSession` 仅对 `existing.triggerType === 'schedule'` 锁定 `autonomous`；更新 `triggerType='bot'` 会话传入 `collaborationMode: 'ask-user'` 时，数据库原始列会被写脏（DTO 读取层虽兜底掩盖） | 待修复：复用 `resolveSessionCollaborationMode` 统一归一后再落库 |
| `DEFECT-C03` | **P1** | `chat/main/sessionService.ts#L819-L826` | `eventStatusOf` 仅将 `success` / `aborted` 原样映射，其余状态（含 `stopReason='length'` 正常截断续写对应的 `'truncated'`）一律落为 `'error'`，导致 `metrics.steps` 漏计且观测页误标红 | 待修复：区分正常截断续写（`truncated`）与真实模型错误，计入成功步数或单独状态 |
| `DEFECT-C04` | **P2** | `chat/renderer/utils/turnSteps.ts#L140` | `ensureStep(rawNo)` 在 `rawNo <= 0` 时取 `max(keys, 0) + 1`；首轮模型响应前连续触发两次 `stepNo=0` 的 `retry` 事件时，第 1 次占 Step 1，第 2 次会被误拆为幽灵 Step 2 | 待修复：缺失/0 步骤号且尚未存在真实模型步骤时统一附着到 Step 1 |
| `DEFECT-C05` | **P2** | `chat/renderer/store/messageMapping.ts#L135-L147` | `appendFinalContent` 在调用 `markFailedPart` / `appendPart(abortNote)` 之前执行 `refreshContent(message)`，导致 `aborted` 与无 `error` 失败轮次兜底提示未同步写入 `message.content` | 待修复：在追加兜底片段后再执行 `refreshContent(message)` |
| `DEFECT-C06` | **P2** | `chat/renderer/store/messageMapping.ts#L180` | 只要 `record.content` 非空就无条件跳过 `lastAnswerId`，导致失败轮次（`record.content` 已被覆写为错误提示）丢失此前步骤的尝试正文 | 待修复：仅在最后事件正文与 `record.content` 同源（相等或包含）时跳过，否则保留为 `processOnly` |
| `DEFECT-S01` | **P1** | `schedule/main/runner.ts#L97-L110` | `executeRun` 只监听 `payload.type === 'error'`，忽略 `payload.type === 'aborted'`；超时中止或人工停止会话时，运行日志与 `handleLastStatus` 会被误结算为 `'success'` | 待修复：在 observer 中记录 `aborted` 事件并按失败结算 |
| `DEFECT-K01` | **P2** | `plugin/knowledge/main/embedding.ts#L104-L115` | `embedBatch` 直接执行 `item.embedding.map((value) => Number(value))`，未校验有限数值，服务端返回 `null` / 非数字字符串时会静默写入 `NaN` 污染向量库 | 待修复：校验 `typeof value === 'number' && Number.isFinite(value)`，非法即抛可读错误 |
| `DEFECT-B01` | **P0** | `appCenter/apps/bot/main/taskService.ts#L285-L295` | `applyReplan` 重构 `mergedProgress` 时使用 `progress.find(item => item.status === 'success' && keptPlan.some(...))`，未按步骤号 `no` 一一关联；保留 ≥2 个成功步骤时会把 Step 2 进度与 `sessionId` 串写为 Step 1，且追加与已成功步骤同 `(projectId, title)` 的新步骤时会被直接标成 `'success'` 而跳过执行 | 本分支 `it.fails()` 锁定；**已提上游 Issue `#19`，修复已拆至基于 `master` 的纯净上游 PR `#20`（`fix/desk-bot-apply-replan`）** |
| `DEFECT-B02` | **P2** | `appCenter/apps/bot/main/botService.ts#L204-L215` | `saveBot` 仅检查 `provider.models.some(id === modelId)`，未复用 `isSessionModel` 拒绝 `embedding` 类型模型，导致可保存非法对话模型并在运行时报错 | 待修复：复用 `resolveSessionModelTarget` 或校验 `isSessionModel(model)` |
| `DEFECT-B03` | **P1** | `appCenter/apps/bot/main/supervisor.ts#L261-L271` | 任务超过 `timeoutMinutes` 超时失败时，`inspectTask` 仅调用 `failTask(task.id, null, ...)`，既未调用 `abortTurn(sessionId)` 中止运行中子会话，也未标失败当前步骤 | 待修复：超时时先对运行中步骤子会话调用 `abortTurn`，并将当前步骤传给 `failTask` |
| `DEFECT-B04` | **P1** | `appCenter/apps/bot/main/supervisor.ts#L273-L289` | `await planTask(task)` 异步返回后未重新检查任务状态；若等待期间用户取消了任务，`initPlan` 会将 `cancelled` 直接覆写回 `running`，导致已取消任务复活 | 待修复：`initPlan` 前重新读取任务状态，非 `pending` / `running` 则放弃落库 |
| `DEFECT-B05` | **P2** | `appCenter/apps/bot/main/taskService.ts#L480-L497` | `taskCommand('retry')` 对运行中任务重置进度后始终返回 `0`，导致调用方不会中止旧的子会话 | 待修复：当旧状态为 `running` 且存在运行中步骤 `sessionId` 时返回该 ID 供调用方中止 |
| `DEFECT-P01` | **P2** | `plugin/project/main/projectService.ts#L60-L64` | `createProject` 直接使用 `eq(projectTable.path, path)` 原始字符串查重，未复用同文件 `normalizePath`，导致同一目录加尾斜杠或 Windows 大小写变体可重复建项目，破坏 1:1 强绑定约束 | 待修复：改用 `normalizePath` 全表归一对比（或入库前归一） |
| `DEFECT-P02` | **P1** | `plugin/skill/main/install.ts#L140-L157` | `matchSkillRoots` 先 `.filter(Boolean)` 再 `.map(inlineSlug)`；纯中文 `skillName` 经 `inlineSlug` 归为空串 `''`，使 `targets` 变为 `Set { '' }`，导致误匹配仓库内所有中文技能并按路径错装第一个技能 | 待修复：先 `map(inlineSlug)` 再 `filter(Boolean)`，无法 slug 化时回退精确匹配去首尾空白小写原文 |
| `DEFECT-P03` | **P2** | `plugin/skill/main/service.ts#L86-L100, L204-L214` | 已登记技能的 `SKILL.md` 被改坏（如缺 `name`）后，`listSkills()` 将其隐藏但未删除 DB 行，而 `listSkillsForRuntime()` 仅判文件存在仍会暴露给 Agent 运行时 | 待修复：在 `listSkillsForRuntime()` 中复用元信息校验，或由 `listSkills()` 同步剔除损坏行 |
| `DEFECT-P04` | **P2** | `plugin/mcp/main/service.ts#L304-L338` | `buildRuntimeConfig`（未保存草稿测试连接）仅校验远程 `url` 非空，未校验必须为 `http/https` scheme，`ftp://` 等非法协议可穿过配置层 | 待修复：复用 `normalizeInput` 中的 `/^https?:\/\/\S+$/i` 校验 |
| `DEFECT-M01` | **P3** | `common/shared/providerUrl.ts#L15-L21` | `normalizeBaseUrl` 仅 `if (url.endsWith('/'))` 剥离单个尾斜杠，对 `'http://127.0.0.1:11434//'` 会拼出 `'http://127.0.0.1:11434//v1'` | 待修复：改为 `url = url.replace(/\/+$/, '')` |
| `DEFECT-T01` | **P2** | `appCenter/apps/translate/main/settingsService.ts#L28-L31` | `readPositiveInteger` 对 `null` / `''` / `false` 求值 `Number(value) === 0`（满足 `>= 0`），当配置存有 `providerId: null` 时会覆盖 `defaultSessionTarget().providerId` 为 `0` | 待修复：先校验 `typeof value === 'number' \|\| (typeof value === 'string' && value.trim() !== '')` |
| `DEFECT-N01` | **P2** | `appCenter/apps/note/main/noteService.ts#L232-L236` | `createNote(undefined, '.md')` 在 `sanitizeName` 之后才剥离 `.md` 导致 `stem === ''`，写出 `.md` 点文件并立即被 `listNotes` 隐藏 | 待修复：剥离 `.md` 后若 `stem` 为空则回退 `t('runtime.note.untitled')` |
| `DEFECT-N02` | **P1** | `appCenter/apps/note/main/noteService.ts#L101-L106` | `assertNotResource` 按大小写敏感比对 `first === 'resource'`；在 Windows 大小写不敏感文件系统上，可通过 `Resource/...` 绕过 `resource` 保护区限制 | 待修复：Windows/macOS 大小写不敏感对比（`first.toLowerCase() === 'resource'`） |
| `DEFECT-G01` | **P2** | `toolPanel/git/main/gitService.ts#L386-L398` | `getGitDiff` 在 `staged=false` 且 `git diff` 返回空 `stdout` 时直接调用 `untrackedDiff`，导致已提交无修改的已跟踪文件误返回伪造 `new file mode 100644` diff | 待修复：调用 `untrackedDiff` 前先确认文件确实处于 `untracked` 状态（如 `git ls-files --error-unmatch` 未命中） |
| `DEFECT-U01` | **P2** | `platform/main/updateService.ts#L132-L154` | `parseVersion` 直接 `split('-')[0]` 剥离 `-SNAPSHOT` 等预发布后缀，导致当前运行 `2.1.1-SNAPSHOT` 时检测正式版 `v2.1.1` 返回 `hasUpdate: false` | 待修复：主次修订号相同时，若当前版本含预发布后缀而目标为正式版，应判定为有更新 |
| `DEFECT-BR01` | **P2** | `harness/worker/tool/browser/tools.ts#L130-L133` | `browser_open(goto)` 用 `/^([a-z][a-z0-9+.-]*):/i` 提取协议，将合法本地地址 `localhost:3000` 误判为不支持协议 `'localhost'` 拒绝 | 待修复：校验协议前先放行 `localhost:\d+` 等无 `//` 端口形态，或改为识别 `scheme://` / `javascript:` / `file:` / `data:` |
| `DEFECT-BR02` | **P3** | `toolPanel/browser/main/browserBridge.ts#L53, L61, L88` | 窗口未就绪、超时与关闭的错误提示硬编码中文，英文模式下仍返回中文文案 | 待修复：统一改为 `t(...)` 并补齐 `zh/en` 成对词条 |
| `DEFECT-P05` | **P2** | `plugin/skill/main/community/skillsShAdapter.ts#L131`、`plugin/mcp/main/community/mcpSoAdapter.ts#L220` | `detailSkillSh('owner/../admin')` 与 `detailMcpSo('..')` 白名单正则允许 `.` 但未显式排除 `..` 段，导致可绕过校验发起越界 URL 请求 | 待修复：增加 `!id.split('/').includes('..')` / `!slug.includes('..')` 校验 |
| `DEFECT-R01` | **P2** | `plugin/mcp/renderer/utils/mcpSnippet.ts#L67-L88, L149` | `parseCommandSnippet` 取 `tokens[addIndex - 1]` 导致 `claude mcp add my-server -- npx` 错把 `'mcp'` 当服务名；`parseJsonSnippet` 未回填 `mcpServers` 的键名 | 待修复：CLI 取 `addIndex + 1`（跳过 flags），JSON 外层取 `entry[0]` 回填缺省 `name` |
| `DEFECT-R02` | **P2** | `appCenter/apps/note/renderer/utils/outline.ts#L60-L69` | `parseOutline` 关闭代码围栏仅检查首字符相同，未要求闭合长度 `>=` 开启长度且无 info string，4 反引号围栏内嵌 3 反引号会提前退出围栏误解析 `#` 注释为标题 | 待修复：记录开启围栏长度，闭合行仅匹配同字符且长度 `>=` 开启长度、后跟可选空白 |
| `DEFECT-R03` | **P1** | `common/renderer/utils/localFileUrl.ts#L20-L29` | `fromLocalFileUrl(toLocalFileUrl('E:\\repo\\report.pdf'))` 返回带前导斜杠的 `'/E:/repo/report.pdf'`，Windows 上交给 `path.resolve` 会错拼为非法路径 `E:\E:\repo\report.pdf`，导致 Markdown 本地链接打开与文件卡片预览/下载失败 | 待修复：解码后若命中 `/^\/[a-zA-Z]:/` 则去掉前导 `/` |
| `DEFECT-R04` | **P3** | `appCenter/apps/toolbox/renderer/utils/json.ts#L103-L115` | `unescapeJson('\\user')` 命中 `case 'u'` 后因 `sequence.slice(1)` 为空导致 `String.fromCharCode(NaN)` 产出 NUL 字节 `'\u0000ser'` | 待修复：仅在 `sequence.length === 5`（4 位合法十六进制）时按 `\uXXXX` 解码，否则保留原样 |
| `DEFECT-R05` | **P2** | `common/renderer/components/MarkdownBlock/useCodeBlock.ts#L150` | 使用 `target instanceof HTMLElement` 过滤点击目标，点击复制按钮内嵌 `<svg>` / `<path>`（属于 `SVGElement`）时直接返回 `false` 静默放弃复制，且 CSS 未给 `.code-copy svg` 设 `pointer-events: none` | 待修复：改为 `target instanceof Element`（或 CSS 对按钮内 SVG 设 `pointer-events: none`） |
| `DEFECT-R06` | **P1** | `common/renderer/components/MarkdownBlock/sanitize.ts#L67, L95` | `UNSAFE_STYLE` 正则未剥离 CSS 注释，`<span class="katex" style="/*x*/position:fixed">spoof</span>`（后续无明文危险属性时）可绕过拦截并在伪造 `.katex` 白名单下保留 `position:fixed` | 待修复：检测前先剥离 CSS 注释（`/\/\*[\s\S]*?\*\//g`）或改为解析后的 CSS 声明名白名单 |
| `DEFECT-R07` | **P1** | `common/renderer/components/MarkdownBlock/useMarkdown.ts#L365` + `sanitize.ts#L70` | 原始 HTML `<img src="E:/report/chart.png">` 先经 `sanitizeMarkdown` 消毒，`ALLOWED_URI_REGEXP` 将 Windows 盘符 `E:` 误判为非法协议剥离 `src`，导致随后的 `normalizeWorkspaceHtml` 无地址可归一 | 待修复：先执行 `normalizeWorkspaceHtml` 将本地路径转为 `desk-file://`，再交由 `sanitizeMarkdown` 消毒（或放行安全的盘符前导形态） |
| `DEFECT-R08` | **P2** | `toolPanel/browser/renderer/utils/browserScripts.ts#L319, L439, L469` | `buildClearScript` / `buildTypeScript` / `buildPressScript` 无条件使用 `\|\| __activeEl()` 回落；显式传入不存在的选择器时未返回 `{ ok: false, error: 'missing' }`，反而清空或改写了当前聚焦输入框 | 待修复：与 `buildTargetScript` 保持一致，仅在 `ref` 与 `selector` 均省略时才回退 `__activeEl()` |
| `DEFECT-R09` | **P3** | `toolPanel/browser/renderer/utils/browserScripts.ts#L504, L517` | `buildDialogScript('accept')` 未传 `promptText` 时序列化为 `""`，导致 `window.prompt('Name?', 'Alice')` 的 `policy.promptText ?? defaultValue` 永远返回 `""` 而非默认值 `'Alice'` | 待修复：未传 `promptText` 时序列化为 `undefined` / `null` |
| `DEFECT-R10` | **P2** | `common/renderer/components/MarkdownBlock/useMermaid.ts#L25-L44, L70` | `mermaidLoader` 仅在首次加载时按当时 `isDark()` 初始化一次；运行期切换 `html.dark` 后虽 `cacheKey` 切换为 `dark\n...`，但未重新调用 `mermaid.initialize({ theme: 'dark' })`，新图仍按初始主题渲染 | 待修复：记录上次初始化主题，渲染前若 `isDark()` 变化则重新调用 `mermaid.initialize` |
| `DEFECT-R11` | **P2** | `common/renderer/components/MarkdownBlock/useCodeBlock.ts#L38-L55` | 流式重渲染重建 DOM 后，`restoreCodeBlockState` 为新按钮挂上第二个 `scheduleRevert` 定时器；到期时旧按钮定时器先执行 `copyFeedback.delete(code)` 并因 `!oldButton.isConnected` 早退，导致新按钮定时器读到 `latest === undefined` 也早退，**新按钮永久卡死在「已复制」态** | 待修复：仅在 `button.isConnected` 或无更新定时器接管时删除登记，或按 `code` 只保留一个 `Map<string, timerId>` 并在重挂前 `clearTimeout` |
| `DEFECT-TM01` | **P3** | `toolPanel/terminal/main/terminalService.ts#L240` | `pty.spawn` 抛出空消息错误时回退硬编码中文 `'未知错误'`，英文模式下仍会混出中文 | 待修复：统一走 `t(...)` 并补齐 `zh/en` 词条 |
| `DEFECT-PF01` | **P1** | `platform/main/envService.ts#L215-L221` | `execVersion` 只要 `stdout + stderr` 非空即 `resolve`，完全忽略 `execFile` 的非空 `error`；传入不存在的可执行路径时，Windows cmd 输出错误文本到 `stderr`，导致 `detectExecutable` 误报 `{ ok: true, version: <错误提示> }` | 待修复：仅在 `!error && output` 时 `resolve`，`error` 非空时直接 `reject(error)` |
| `DEFECT-PF02` | **P3** | `platform/main/envService.ts#L255` | 英文模式下未检测到系统 Python 时返回硬编码中文 `'未检测到 Python，请手动选择解释器路径'` | 待修复：统一走 `t(...)` 并补齐 `zh/en` 词条 |
| `DEFECT-P06` | **P2** | `plugin/skill/main/discover.ts#L101-L106` | `parseSourceId` 的 `/^[\w.-]+$/` 允许 `'..'` 路径段，`installDiscoveredSkill('owner/../evil')` 未拦截并直接传递给 `installFromGithub` | 待修复：显式排除 `part === '.' \|\| part === '..'` |
| `DEFECT-N03` | **P2** | `appCenter/apps/note/renderer/utils/markdownCommands.ts#L75-L103` | `findWrappedRange` 未校验标记奇偶配对，在 `'**one** plain **two**'` 中选中 `'plain'` 加粗时，误将前一个闭合 `**` 与后一个开启 `**` 配对剥离，破坏整行格式为 `'**one plain two**'` | 待修复：匹配外侧包裹前先统计当前行标记出现奇偶性，仅当选区处于未闭合标记对内部时才取消 |
| `DEFECT-R12` | **P2** | `toolPanel/browser/renderer/store.ts#L142-L149, L196-L198` | `cleanup(['s1'])` 仅清理了 `localStorage` 未删除内存 `sessions.value['deleted']`；随后任意存活会话变更都会触发深层 `watch(sessions)` 遍历全部键，把已删除的 `'desk:browser:deleted'` 重新写回 `localStorage` 复活 | 待修复：在 `cleanup` 中同步删除无效键对应的 `sessions.value` 内存切片（与 `useToolPanelStore.cleanup` 对齐） |

---

## 五、后续扩展路线图

> **Phase 1–8（65 个测试套件 / 340 用例）已全部落地**，已全面覆盖 `harness` 全部 9 组件、`common`（main/shared/renderer 与 Markdown 安全消毒）、`chat` 全分层与交互组件、`schedule`（含调度器与规则文案）、`plugin` 全子域（含发现编排与缓存）、`settings`（含 `ShortcutInput`）、`appCenter`（`bot` / `translate` / `note` / `toolbox`）、`toolPanel`（含终端 PTY / 浏览器脚本 / 全量 Store）、`platform`（含运行环境探测）与 `renderer/shell`。后续建议：

1. **优先修复剩余 P1 缺陷（按纯净上游分支流水线提 PR）**：`DEFECT-PF01`（运行环境探测误报成功）、`DEFECT-R06`（KaTeX CSS 注释绕过）、`DEFECT-R07`（原始 HTML Windows 图片路径被提前剥离）、`DEFECT-R03`（Windows `desk-file://` 盘符前导斜杠）、`DEFECT-P02`（纯中文技能误安装）、`DEFECT-N02`（笔记 `Resource/` 大小写绕过）、`DEFECT-S01`（定时中止误判成功）、`DEFECT-B03` / `B04`（Bot 超时未中止会话 & 取消后复活）、`DEFECT-C03`（`truncated` 漏计步数）、`DEFECT-H01a/b/c` / `H03` / `H05b`（Windows 沙箱与 Shell 策略）。
2. **后续可选方向**：结合 Playwright CDP 开展真实 Electron 三进程端到端验收。

---

## 附：已知工具链提示

- 运行 `vitest` 时出现一条非阻塞提示：`vitest.config.ts` 在 CommonJS `package.json` 下使用 ESM `import` 语法（Vite 未来大版本计划默认启用 native config loader），不影响当前测试运行与 `electron-vite` 构建，后续可按需改名为 `vitest.config.mts`。
