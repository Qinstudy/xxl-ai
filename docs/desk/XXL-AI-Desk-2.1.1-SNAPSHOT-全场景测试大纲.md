# XXL-AI-Desk（2.1.1-SNAPSHOT）全场景测试大纲

- **适用版本**：`XXL-AI-Desk 2.1.1-SNAPSHOT`（Electron `45.8.2` + Vue `3.5.48` + Pi `1.10.0` + `better-sqlite3@13.2.0` + Drizzle `0.45.4` + `vitest@5.1.2` + `jsdom@29.1.1` + `@vue/test-utils@2.6.0`）
- **分析基准**：`docs/xxl-ai-desk-requirements`（基准提交 `14a870dd`）
- **关联文档**：
  - 全模块单元测试与缺陷台账：[XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)
  - 端到端串联验收报告：[XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md)
  - 测试驱动架构闯关手册：[XXL-AI-Desk-测试驱动架构闯关手册.md](./XXL-AI-Desk-测试驱动架构闯关手册.md)
  - 上位需求与架构：[XXL-AI-Desk需求分析文档.md](./XXL-AI-Desk需求分析文档.md) · [XXL-AI-Desk架构设计文档.md](./XXL-AI-Desk架构设计文档.md) · [XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)
  - 开发规范：[SKILL.md](../../.agents/skills/xxl-ai-desk/SKILL.md)

## 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 基准/提交 |
|---|---|---|---|---|
| `v1.0` | `2026-12-25 14:40` | 新增 | 初版落地：汇总 XXL-AI-Desk 双轨测试蓝图（轨道 A 白盒 Vitest 65 套件 / 340 用例与 Phase 9 待补清单 + 轨道 B Playwright CDP 零污染沙箱一期 `S1–S5` 22 检查点与二期 `P2-A~C` 18 检查点 + 19 张 SQLite 表取证与收尾 5 项安全门禁） | 基准 `v2.1.1-SNAPSHOT` (`14a870dd`) |
| `v1.1` | `2026-12-25 14:50` | 迁位 | 随 Desk 文档整体迁入 `docs/desk/` 目录并修正 `SKILL.md` 相对路径 | 基准 `v2.1.1-SNAPSHOT` (`14a870dd`) |

---

## 一、测试目标、双轨分层体系与自动化边界

本大纲为 XXL-AI-Desk 本地桌面端提供**白盒单元测试 + 黑盒端到端串联验收**的双轨全场景蓝图，确保每次版本迭代、Bug 修复和上游 PR 回归均可溯源、可复现、零污染日常数据。

### 1.1 双轨分层体系对照

| 轨道 | 测试工具与执行形态 | 覆盖规模 | 核心目标 | 验收与报告出口 |
|---|---|---|---|---|
| **轨道 A｜白盒单元测试** | `vitest@5.1.2` + `jsdom@29.1.1` + `@vue/test-utils@2.6.0` + 内存 `:memory:` SQLite | 已落地 **65 套件 / 340 用例**（`269 passed \| 71 expected fail`） | 毫秒级验证 9 组件契约、算法不变量、安全边界与异步竞态；以 `it.fails()` 零侵入锁定缺陷 | [XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md) |
| **轨道 B｜黑盒 E2E 串联验收** | Electron `--remote-debugging-port=9333` + Playwright CDP + `sqlite3` / `dump_sqlite_evidence.py` | 一期 **`S1–S5`（22 检查点：15 深度 + 7 轻量）**；二期 **`P2-A~C`（18 检查点）** | 零污染沙箱下验证三进程联调、真实 LLM / Embedding / MCP / 文件与终端、落库完整度与优雅退出 | [XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md) |

### 1.2 自动化边界声明

| 类别 | 能否全自动 | 说明 |
|---|---|---|
| 界面交互、路由切换、Element Plus 表单与弹窗 | ✅ 全自动 | 通过 Playwright 挂载 Electron CDP 端口（建议非默认 `9333`）驱动 |
| IPC 调用、SQLite 19 表落库、Float32 向量 BLOB、磁盘产物 | ✅ 全自动 | 配合 `sqlite3` 与 `dump_sqlite_evidence.py` 结构化对账 |
| 多轮对话、RAG / SKILL / MCP / 内置工具、HITL 审批、流式中断 | ✅ 全自动 | 实时监听 `console.error` / `pageerror` 并逐步截屏 |
| **OS 原生系统弹窗**（文件/目录选择、另存为） | ❌ 人工待补签 | 若 IPC 支持直传路径（如 `desk:project:create`）可绕过；若仅走 `dialog.showOpenDialog`（如知识库上传文档）则沙箱预置记录 + UI 测后续流程 |
| **系统标题栏拖拽区 / 外部默认程序打开** | ❌ 人工待补签 | CDP 无法接管 Win32 / macOS 原生窗口拖拽与系统默认程序行为 |

---

## 二、零污染沙箱隔离、环境启动与 Token 控费策略

### 2.1 构建产物一致性检查

实测前须核对 `xxl-ai-desk/out/main`、`out/preload`、`out/renderer/index.html` 的构建时间戳是否一致（`electron-vite dev` 可能仅更新主进程与预加载层而残留旧版渲染产物）。不一致时先执行完整构建：

```powershell
Set-Location xxl-ai-desk
npm run build
```

### 2.2 双层沙箱隔离规范（Windows）

1. **隔离缓存与单实例锁**：启动测试实例前将 `$env:LOCALAPPDATA` 指向沙箱专用子目录，隔离 Electron `userData`、`Local Storage` 与 `app.requestSingleInstanceLock()`。
2. **保护引导配置文件**：Windows 下 Electron 通过 `app.getPath('appData')` 读取 `C:\Users\<user>\AppData\Roaming\xxl-ai-desk\xxl-ai-desk-config.json`（忽略 `$env:APPDATA`）：
   - 启动前先检查是否已存在：若已存在则备份至沙箱 `orig_desk_config.json.bak`，收尾时**字节级原样恢复（绝不删除）**；若不存在则收尾时删除并确认消失。
   - **禁止使用 PowerShell 5.1 `Set-Content -Encoding UTF8` 写入引导 JSON**（会引入 UTF-8 BOM 导致 `JSON.parse` 失败并静默回退默认库），一律使用 Python `Path.write_text(..., encoding='utf-8')` 无 BOM 写入，启动后立即调用 `window.desk.project.list()` 核验确实挂载沙箱库。
3. **克隆在用 SQLite 库**：必须使用 Python `sqlite3` 在线备份 API（`mode=ro` 源库执行 `src.backup(dst)`），并改写副本 `desk_project.path` 指向新沙箱目录。
4. **基线记录**：启动前记录用户原有 Desk 进程 PID 以及真实库 `size` 与 `mtime`，供收尾门禁对账。

### 2.3 非默认 CDP 端口与 PowerShell 5.1 保活

- 默认 `9222` 端口常被占用，推荐启动参数 `--remote-debugging-port=9333`。
- PowerShell 5.1 后台启动 GUI 进程时使用 `Start-Process ... -PassThru; $p.WaitForExit()`（`IsDaemon: true`）避免命令结束连带回收进程；脚本内禁止使用 `&&` / `||`。
- 若需本地示例 MCP 服务，启动 `xxl-ai-sample` 监听 `127.0.0.1:8091`（端点 `/sample/mcp`）。

### 2.4 凭证零泄露与 Token 控费策略

- **低价快模型短输出**：执行前选定低价快模型（如 `glm-5.3-flash`），约束提示词要求单行短回复以控制费用。
- **凭证安全取用**：复用真实库 API Key 时仅在 Python 内存中只读解码写入沙箱，**禁止**在 stdout、日志、脚本注释或报告中打印明文 Key 或完整 Base64 密文。
- **留档不可覆盖**：首次摸底目录命名为 `xxl-ai-desk-e2e-YYYYMMDD/`，干净复测必须新建 `xxl-ai-desk-e2e-YYYYMMDD-run2/`，二期专项新建 `xxl-ai-desk-e2e-phase2-YYYYMMDD/`，**严禁覆写历史留档**。

---

## 三、轨道 A｜全模块单元测试全场景矩阵（65 套件 / 340 用例）

### 3.1 Phase 1–8 覆盖统计与功能域映射

| 阶段 | 覆盖模块与核心测试范围 | 套件数 | 用例结果（实测） | 重点锁定的代表缺陷 |
|---|---|---:|---|---|
| **Phase 1** | `harness` 核心纯逻辑 / 工具 / 安全 / 模型适配（`shared`、`prompt`、`token`、`build/invoke`、`sandbox`、`shellPolicy`、`fsTools`、`toolkit/registry`、`askUser`、`skillTool`、`mcp`、`pathGuard`） | 16 | `77 passed \| 18 expected fail` | `DEFECT-H01a/b/c`、`H03`、`H05b`、`H06a/b`（PR `#17`）、`H08a/b`（PR `#17`）、`H09` |
| **Phase 2** | `harness` 异步编排（`turn`、`host`、`status/interaction`、`summary/memory`、`worker/session/runtime`、`worker/loop`、`mcp/runtimeAndMainBridge`） | 7 | `29 passed \| 9 expected fail` | **`DEFECT-H14` (P0, PR `#18`)**、`H12`、`H13a/b`、`H15`、`H16`（PR `#18`） |
| **Phase 3** | `common/main/db` 与 `chat` 全分层（真实 `:memory:` SQLite DDL / 恢复 / `sessionService` / `metrics` / `eventService` / `turnSteps` / `messageMapping` / `stream` / `queue`） | 6 | `24 passed \| 7 expected fail` | `DEFECT-C01`、`C02`、`C03` (P1)、`C04`、`C05`、`C06` |
| **Phase 4** | `schedule`、`plugin/knowledge`（分块/向量/检索）、`appCenter/apps/bot`（契约/任务/监督器） | 7 | `28 passed \| 7 expected fail` | **`DEFECT-B01` (P0, Issue `#19`/PR `#20`)**、`B03`、`B04`、`S01`、`K01` |
| **Phase 5** | `plugin/{agent,project,memory,mcp,skill}`、`settings`、`appCenter/{appCenter,translate,note}`、`toolPanel/{file,git,observation,browser}`、`platform` | 9 | `27 passed \| 10 expected fail` | `DEFECT-P02` (P1)、`N02` (P1)、`R03` (P1)、`T01` |
| **Phase 6** | 浏览器工具 / 桥接 / 上传 / Shell、文件监听与缓存、社区 MCP/Skill 下载、Bot 委派记忆、渲染层纯工具（`common/renderer`、`mcpSnippet`、`ruleShape`、`gitChangeTree`、`note`、`toolbox`） | 8 | `25 passed \| 7 expected fail` | `DEFECT-M01`、`G01` 等 |
| **Phase 7** | UI DOM 与 Vue SFC 组件（`jsdom@29.1.1` + `@vue/test-utils@2.6.0`：Markdown/消毒/剪贴板、浏览器脚本、交互与聊天组件、搜索与 UI Store、Bot 组件、外壳组件） | 6 | `34 passed \| 7 expected fail` | `DEFECT-R05`、`R06` (P1)、`R07` (P1)、`R08`、`R09`、`R10`、`R11` |
| **Phase 8** | `terminalService`、`schedulerAndTaskJob`、`envOpenWithAndDiscover`、`markdownCommandsAndCache`、`toolPanelAndBrowserStores`、`scheduleUtilsAndShortcutInput` | 6 | `25 passed \| 6 expected fail` | `DEFECT-PF01` (P1)、`R12`、`N03`、`TM01`、`PF02`、`P06` |
| **合计** | **全仓库 `main / worker / shared` 覆盖约 98% + 核心渲染工具与组件** | **65** | **`269 passed \| 71 expected fail`（340）** | **0 新增 P0 残留（2 个 P0 已提 PR `#18`/`#20`）** |

### 3.2 一键回归命令

```powershell
Set-Location xxl-ai-desk
npm test                  # 全量运行 65 套件（预期退出码 0）
npm run type-check:test   # 仅检查 tests/ 与 vitest.config.ts 类型
npm run build             # 既有 node + web 类型检查 + 三进程构建
```

### 3.3 Phase 9 待补覆盖清单（渲染层重型模块）

以下模块体量较大或强耦合宿主环境，列入 Phase 9 规划或由轨道 B（E2E）覆盖：

- **浏览器渲染层运行时（约 2600 行）**：`browserActions.ts` (1096L)、`browserRuntime.ts` (989L)、`browserCursor.ts` (277L)、`browserStage.ts` (148L)、`browserSessionHost.ts` (96L)
- **核心对话 Store**：`chat/renderer/store/index.ts`（`useChatStore`，927L）
- **业务 Store 与组合函数**：`note/renderer/store.ts` (728L)、`useSessionTerminals.ts` (373L)、`useProjectFileTree.ts` (306L)、`useAppBootstrap.ts` (119L) 及 `skill/schedule/mcp/translate/appCenter/provider/agent` 渲染层 Store
- **主进程装配壳**：`src/main/harnessWiring.ts` (175L) 及 `browserOperate.ts` 深层分支
- **重交互 SFC（更适合轨道 B CDP 实测）**：`CodeEditor.vue`、`ChatComposer.vue`、`MessageTimeline.vue`、`ScheduleRuleEditor.vue`

---

## 四、轨道 B｜一期端到端场景串联测试大纲（S1–S5，共 22 检查点）

### 4.1 场景串联主干与数据血缘图

```mermaid
flowchart TD
    S1["S1 底座装配 (供应商/SKILL/MCP/工具目录/KB/Agent/项目)"] --> S2["S2 单会话综合回归 (RAG->SKILL->MCP->write->HITL->aborted->面板与观测)"]
    S2 --> S3["S3 应用生态与 Bot 委派 (市场/翻译/笔记/工具箱/Bot create_task)"]
    S2 --> S4["S4 定时任务 (手动触发/autonomous/日志幂等)"]
    S3 --> S5["S5 级联删除与收尾安全门禁 (临时对象清除/主数据完好/WAL=0)"]
    S4 --> S5
```

### 4.2 场景检查点明细（15 项深度 6 要素 + 7 项轻量基线）

#### S1：底座装配（7 组）

| 编号 | 类型 | 场景与核心输入 | 预期 UI 与 SQLite / 磁盘核验点 |
|---|---|---|---|
| `S1-00/01a/01b` | 轻量 | 冷启动基线、深浅主题切换、开启开发者模式 | 无白屏、默认定位「常规」、图标栏 `44px`；`desk_setting` 持久化 `appearance` 与 `developerMode` |
| `S1-02/02b` | 深度 | 供应商配置、远程模型查询与标签下拉过滤 | 远程模型返回有效；`chat` 含「推理/多模态」、`embedding` 仅「多模态」；`desk_provider.api_key` 非明文存储 |
| `S1-03` | 轻量 | 在 `data/skills/` 放置测试 `SKILL.md` 并刷新技能列表 | 识别技能元数据与详情；`desk_skill` 记录正确且磁盘权威文件存在 |
| `S1-04` | 深度 | 接入本地 Streamable HTTP MCP（`:8091/sample/mcp`）并测试连接 | `health.ok=true`，发现 `calculator` 与 `get_current_time` 2 个工具并写入 `desk_mcp` |
| `S1-05/05b` | 轻量 | 打开「扩展中心 → 内置工具」并展开 3 组只读面板 | 对齐 2.1.1 白名单命名，不含 `read_skill` / `search_knowledge` 或 MCP 混入 |
| `S1-06` | 深度 | 知识库新建、沙箱预置原文件并 UI 编辑正文、向量化与向量检测 | `desk_knowledge_doc.status=1`；`desk_knowledge_chunk` 存有效 Float32 BLOB；向量检测命中关键词 |
| `S1-07/07b` | 深度 | 新建综合 Agent（绑定 SKILL/MCP/KB 及 3 组内置工具开关）并创建绑定项目 | `desk_agent` 完整持久化绑定关系；`desk_project` 1:1 绑定测试工程目录 |

#### S2：单会话综合回归（9 组）

| 编号 | 类型 | 场景与核心输入 | 预期 UI 与 SQLite / 磁盘核验点 |
|---|---|---|---|
| `S2-T1` | 深度 | Turn 1：提问知识库专属密语 | 主进程预检索写 `toolSource='rag'` 事件（`step_no=1`），模型准确命中回答 |
| `S2-T2` | 深度 | Turn 2：触发 `read_skill` 读取测试技能 | 技能目录读免审批放行，写 `builtin` 工具事件并返回正确内容 |
| `S2-T3` | 深度 | Turn 3：调用 MCP `calculator`（注意当前 `xxl-ai-sample` 对空格敏感） | 写 `toolSource='mcp'` 事件并准确返回计算结果 |
| `S2-T4` | 深度 | Turn 4：内置 `write` 在项目目录生成交付文件 | 写入磁盘文件、聊天流渲染交付卡片、右侧文件树与 Git 面板同步可见变更 |
| `S2-T5a` | 深度 | Turn 5a：`workspace-write` 下请求越界写入触发 HITL 审批并点「拒绝」 | 切 `waiting-confirm` 弹内联审批卡，拒绝后文件未创建，状态恢复 `running` 并完成收尾 |
| `S2-T5b` | 深度 | Turn 5b：流式生成中途点击停止 | 终止请求、清空队列，最终结算为 `aborted`（关注 `ARCH-02` / `DEFECT-H16`） |
| `S2-06/07/10` | 轻量 | Agent 描述热更新与禁删保护、跨路由草稿保留、长期记忆页空态与写保护 | 热更新落库；内置/被引用 Agent UI 与 IPC 均禁删；切换路由草稿不丢；记忆空态正常 |
| `S2-08/09` | 深度 | 右侧五 Tab（文件/Git/终端/浏览器/观测）巡检 + 摘要保存 + 关闭开发者模式 | 观测页按需懒加载轨迹、`desk_session.summary` 可保存；关闭开发者模式后 `llm_data.request` 清空 |

#### S3：应用生态与 Bot 委派（4 组）

| 编号 | 类型 | 场景与核心输入 | 预期 UI 与 SQLite / 磁盘核验点 |
|---|---|---|---|
| `S3-01` | 轻量 | 应用市场安装全部 4 应用，切换「工具箱」停用再启用 | `desk_app_setting` 安装/启用分离，左侧 `44px` 图标栏实时增减 |
| `S3-02` | 深度 | 翻译应用流式翻译（独立 `Translate Worker`） | 正常流式返回译文且不产生会话表记录 |
| `S3-03/04` | 轻量 | 写入 `data/notes/` 新 Markdown 文件观察同步；工具箱 6 类工具冒烟 | `DirectoryWatcher` 实时发现新笔记；工具箱渲染无报错 |
| `S3-05` | 深度 | 个人总控 Bot 提出任务触发原生 `create_task` 与子会话自主执行 | 生成 `desk_bot_task`、`trigger_type='bot'` / `autonomous` 子会话与 `desk_bot_message` 汇总回复 |

#### S4：定时任务（1 组）

| 编号 | 类型 | 场景与核心输入 | 预期 UI 与 SQLite 核验点 |
|---|---|---|---|
| `S4-01` | 深度 | 创建远期 Cron 定时任务并点击立即手动运行 | `desk_scheduled_log` 记录 `manual / success`，关联 `trigger_type='schedule'` / `autonomous` 子会话完成 |

#### S5：级联删除与收尾完好性（2 组）

| 编号 | 类型 | 场景与核心输入 | 预期 UI 与 SQLite 核验点 |
|---|---|---|---|
| `S5-01` | 深度 | 删除独立临时项目与临时会话 | 关联 `desk_message` / `desk_message_event` / `desk_session` 级联清零，主测试数据零误删 |
| `S5-02/03` | 轻量 | 关闭主窗口、停止 `8091`、清理/恢复引导配置 | 3 个 Worker 均 `code=0` 退出无残留子进程；`integrity_check=ok`、`WAL=[(0,0,0)]`；真实库零改动 |

---

## 五、轨道 B｜二期高风险专项拓展大纲（P2-A ~ P2-C，18 检查点）

> 为降低噪声与 Token 成本，二期安全与长周期专项使用**无 KB / MCP / SKILL 的纯净专项助手**执行。

| 专项 | 场景主干与关键验证点 |
|---|---|
| **`P2-A` 安全围栏与人机交互** | ① `read-only` 档位下 `write`/`edit`/`bash` 拦截且 `read` 仍放行；② `bash` 执行无害 `sudo echo E2E_DANGER_CHECK` 触发 `shellPolicy` 危险规则硬拒；③ 全新 `workspace-write` 会话验证越界写 HITL「本会话全部允许」与同会话免重弹；④ `full-access` 下普通目录放行但 `~/.ssh` 等敏感目录仍由 `protectedRoots` 兜底硬拒；⑤ `ask_user` 内联单/多选问卷交互 |
| **`P2-B` AI 内置浏览器零外网闭环** | 本机启动 `python -m http.server 18923 --bind 127.0.0.1` 托管本地交互页（预埋 `console.warn`、输入框与提交按钮）：① 验证 `file://` 协议被拦截；② 串联 `browser_open` → `browser_read`（`snapshot/read/inspect`）→ `browser_operate`（输入/点击/抓取日志） |
| **`P2-C` 长周期智能与工作台 0 Token 回归** | ① 开启 `memoryEnabled=true` 后异步轮询 `desk_memory` 落库（建议轮询上限 ≥ 75s）并新开会话验证跨会话注入；② 验证 `desk_session.summary` 游标推进；③ 验证运行中发送队列自动出队；④ `desk:fs` / `desk:git` 文件编辑 → 暂存 → 提交闭环；⑤ PTY 终端执行命令并**主动关闭终端标签**以验证优雅退出 |

---

## 六、19 张 SQLite 表与三层磁盘目录取证清单

### 6.1 19 张 SQLite 表核验矩阵

| 分组 | 表名 | 主要触发场景 | 核心核验点 |
|---|---|---|---|
| **核心对话 (3)** | `desk_session` | `S2 / S3-05 / S4-01` | `status`、`trigger_type`、`collaboration_mode`、`summary*`、`metrics_json`、`context_json` |
| | `desk_message` | `S2 / S3-05 / S4-01` | `parent_message_id`、`status`、`attachments_json`（无 Base64）、`content` |
| | `desk_message_event` | `S2 / S3-05 / S4-01` | `event_type`、`step_no`、`llm_data.request`（关闭开发者模式后为空）、`tool_data`、`token_data` |
| **扩展能力 (8)** | `desk_project` | 种子 + `S1-07 / S5-01` | `path` 1:1 绑定测试工程、删项目级联 |
| | `desk_memory` | `S2-10 / P2-C` | `project_id` 1:1、空态写保护、生成后内容与游标 |
| | `desk_agent` | 种子 + `S1-07 / S2-06` | `kb_ids / mcp_ids / skill_ids`、3 类工具开关、`builtin` 禁删 |
| | `desk_mcp` | 种子 + `S1-04` | `transport`、`health` JSON |
| | `desk_skill` | `S1-03` | 启停与来源元数据 |
| | `desk_knowledge_base` | 种子 + `S1-06` | 嵌入模型与分片/TopK 参数 |
| | `desk_knowledge_doc` | `S1-06` | `status=1`、`chunk_count`、`content` |
| | `desk_knowledge_chunk` | `S1-06` | Float32 向量 BLOB 长度与维度一致 |
| **自动化 (2)** | `desk_scheduled_task` | 种子 + `S4-01` | Cron 规则、策略字段、水位 `trigger_last_at` |
| | `desk_scheduled_log` | `S4-01` | `task_id`、`session_id`、`(task_id, slot_at)` 唯一 |
| **应用与 Bot (4)** | `desk_app_setting` | `S3-01 / S3-02` | `installed` / `enabled` 分离与 `translate` 配置 |
| | `desk_bot` | 种子 + `S3-05` | 全局单行身份、模型与巡检间隔 |
| | `desk_bot_message` | `S3-05` | `task.create` 与 `task.summary` 记录 |
| | `desk_bot_task` | `S3-05` | 计划步骤、进度、重试/重规划计数与 `sessionId` |
| **基础设施 (2)** | `desk_setting` | `S1-01a/b` | 主题、开发者模式、默认模型与长期记忆开关 |
| | `desk_provider` | 种子 + `S1-02` | 加密 `api_key`（无明文）、`models` 类型与标签 |

### 6.2 三层磁盘目录取证点

- **业务数据目录（`<sandbox>/data/`）**：`xxl-ai-desk.sqlite`（及 `-wal` 收口校验）、`skills/`、`knowledge/`、`notes/`、`logs/`。
- **本机运行目录**：`runtime/bin/`、`runtime/shell/`（绑定本机，不随业务迁移）。
- **系统缓存目录（`$env:LOCALAPPDATA` 沙箱重定向）**：确保未写入真实用户缓存与单实例锁。

---

## 七、验收交付标准、收尾 5 项硬性安全门禁与复盘回看入口

### 7.1 交付物与 6 要素深度验收标准

- 每项深度验收须包含 **6 要素**：`前置条件 / 输入 / 执行过程与真实主键 / 预期输出 / 实际输出 / 判定与偏差说明`。
- 所有主键 ID、时间戳、耗时、Token 数与表行数必须源自导出的 `evidence_dump.json`，**禁止凭印象手写数值**。
- Run #1 摸底问题沉淀为独立待办清单，修复后在新建 `-run2` 目录执行干净复测。

### 7.2 收尾 5 项硬性安全门禁

1. **进程与端口清场**：停止测试用 `xxl-ai-sample` / 本地 `18923` HTTP 服务与沙箱 Electron，确认 `8091 / 9333 / 18923` 已关闭、3 个 Worker 均 `code=0` 退出、用户原有 Desk 进程仍存活（如启动前存在）。
2. **引导配置恢复 / 删除**：启动前存在 `xxl-ai-desk-config.json` 则从备份字节级恢复并校验无 BOM；不存在则删除并核验不存在。
3. **真实库零变动对账**：核对日常库 `size` 与 `mtime` 与启动前基线完全一致。
4. **沙箱库完整性收口**：收尾运行 `dump_sqlite_evidence.py --checkpoint` 确认 `wal == [[0, 0, 0]]` 与 `integrity == [["ok"]]`（**事后只读复核严禁加 `--checkpoint`**，以免改动留档库 `mtime`）。
5. **敏感信息零泄露与仓库洁净**：确认 `secret_scan.secret_hits == 0`，且仓库 `git status --short` 无测试产生的多余代码改动。

### 7.3 人工待补签项与复盘回看入口

- **待人工补签项**：OS 原生文件/目录选择器（聊天附件、知识库上传、另存为、新建项目选目录）、系统标题栏拖拽区与系统默认应用打开交付文件。
- **复盘回看入口**：桌面端会话与「会话观测」数据均保存在 SQLite（`desk_session` / `desk_message` / `desk_message_event`）而非项目代码目录中；直接在日常实例挂载测试工程目录显示「暂无会话」属正常现象。如需完整回看沙箱会话，在「**设置 → 运行设置 → 数据目录**」临时切换到对应沙箱 `data\` 目录重启查看，结束后点击「**恢复默认**」切回日常环境。
