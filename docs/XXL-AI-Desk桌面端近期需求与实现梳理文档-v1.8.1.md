# XXL-AI-Desk 桌面端近期需求与实现梳理文档（基于 `merge/upstream-1.8.1`，同步至 `v2.0.1-SNAPSHOT`）

> 本文档基于仓库 `merge/upstream-1.8.1` 分支中 **许雪丽（`xuxueli`）** 关于 `xxl-ai-desk` 桌面端（及对应文档/规范）的 Git 提交记录与当前源码状态梳理生成，用于团队需求盘点、架构对齐与功能验收。

---

## 一、文档元信息与统计范围

| 项 | 说明 |
|---|---|
| **基准分支** | `merge/upstream-1.8.1`（已合入 `upstream/master` 至 `c125fa36` / 合并提交 `e231a228`，版本标识 `2.0.1-SNAPSHOT`） |
| **统计作者** | `xuxueli` |
| **统计范围** | `xxl-ai-desk`（兼及 `.agents/skills/xxl-ai-desk/SKILL.md` 与 `doc/XXL-AI官方文档.md` 中本地版章节） |
| **重点分析窗口** | `v1.5.0` 标签（`3674a063`，2026-11-08）之后至 `c125fa36`（2026-12-14），实际变更集中于 **2026-11-14 ~ 2026-12-14**，共 **97 次**相关提交（其中 2026-12-12 ~ 12-14 新增 **15 次**，覆盖 `v2.0.0` 正式版与 `v2.0.1-SNAPSHOT`） |
| **目标技术栈** | Electron + Vue 3 + TypeScript + Element Plus + Pinia + Pi（`pi-ai` / `pi-agent-core`）+ SQLite（`better-sqlite3` + Drizzle ORM）+ `croner` + `@firecrawl/anydoc` |

### 历史基线（v1.1.0 ~ v1.5.0）简述

为便于理解近期需求演进脉络，先交代 `v1.5.0` 及之前的底座能力：

| 版本 | 发布日期 | 核心基线能力 |
|---|---|---|
| **v1.1.0 ~ v1.1.1** | 2026-10-08 | Desk 客户端上线（三进程架构：`Renderer → Main → utilityProcess Worker`）、SQLite 单文件存储、OpenAI 兼容多供应商、Plan/Build 双模式、内置 Node/Python 环境与自动更新检测 |
| **v1.2.0** | 2026-10-18 | 工程规范化重构（进程即目录、契约按域、网关薄化）与侧边栏 UI 重构 |
| **v1.3.0** | 2026-10-25 | 接入 SKILL 技能、MCP 工具管理与市场发现、浏览器工具（WebView）、Markdown 媒体渲染增强 |
| **v1.4.0** | 2026-11-01 | 统一 HITL 人机交互流程（权限确认/多选/输入）、Trace 可观测面板、Git 变更审核、GitHub 安装 SKILL、多主题与 Agent 自定义 |
| **v1.5.0** | 2026-11-08 | 会话上下文结构化与摘要压缩（>80% 或 >20 轮触发）、项目记忆沉淀与注入、扩展中心重塑与 Agent 多实例编排、三档权限模式（`read-only` / `workspace-write` / `full-access`）、模型分类与推理等级、应用中心与「笔记」内置应用、会话导航轨/搜索/状态条 |

---

## 二、版本演进总览（2026-11-14 ~ 2026-12-14）

| 版本 | 日期 | 核心演进主题 | 关键交付与代表 Commit |
|---|---|---|---|
| **v1.6.0 / v1.6.1-SNAPSHOT** | 2026-11-14 ~ 2026-11-16 | **自动化调度上线、断点持久化、体验与稳定性打磨** | 定时任务系统（`722c24fb`~`72a8fd66`）、对话三层持久化与断点恢复（`7a93e4ef`）、数据目录三层规范（`c7e45a3d`）、SQLite 升级防白屏备份重建（`c5a8e53d`）、笔记拖拽/Mermaid/滚动联动重构（`3e280618`~`e4b663a1`）、浏览器动作可视化（`a1847d11`）、思考跑马灯（`dcdf585f`）、多目标权限合并拦截（`709537e5`）、品牌个性化（`f9756a6a`） |
| **v1.7.0 / v1.7.1-SNAPSHOT** | 2026-11-22 ~ 2026-11-23 | **Harness 独立成域、会话模型标准化与调度引擎升级** | Harness 模块独立（`c3260ed2`）、会话 5 大属性枚举化（`c3260ed2`）、系统提示词结构化装配（`607a79cc`）、定时任务引擎升级为 `croner`（`454c9083`, `dac2afad`）、单轮多步骤手风琴折叠（`b607db94`） |
| **v1.8.0** | 2026-11-29 | **Harness 9 组件收口、两级模块化重构与工程化精简** | 观测面板新增「会话信息」Tab + 输入框隐藏人机模式 + 目录重构为「分组 → 领域」两级结构（`0a893b4f`）、调度过期策略与 9 家预设模型供应商（`242f6a7f`）、扩展中心「项目记忆」管理与依赖升级（`8c040d62`）、提示词多语言规则增强（`1f99df7a`）、安装包体积压缩（`827fedba`） |
| **v1.8.1-SNAPSHOT（初期）** | 2026-11-29 | **工具箱内置应用、非前台截图修复、SKILL 导入增强与跨端对齐** | 新增「工具箱（Toolbox）」内置应用（`a6b623ee`, `7342427d`）、修复浏览器非前台窗口截图（`597bae1a`）、SKILL 导入结果结构化弹窗（`d6b7214d`, `9a9380bb`）、按轮次收敛的消息删除（`3c6e932c`）、`DeskTooltip` 替换 `el-tooltip`（`462e2e18`）、文案报错标准化（`db16322a`） |
| **v1.9.0** | 2026-12-05 ~ 2026-12-06 | **会话三表重构、长期记忆独立化、发送队列、定时任务属性重构与笔记升级** | 笔记状态前进/后退与 MarkText 风格主题（`a81fbdb9`）、极简灰与配色一致性优化 + 连续 5 次异常判定修复（`a1e32d75`）、独立 `plugin/memory`（`desk_memory` 表 + 全局开关）与会话发送队列 `queue.ts` + 调度过期策略/非法配置日志修复（`9e630b70`, `0a549383`）、任务与会话属性重构为 `resourcePermission / runMode / collaborationMode`（`01a3b188`）、`Session / Message / Event` 三表重构 + 实时指标投影 + 移除 `desk_llm_trace` 收敛观测双 Tab + 移除 `general` 工具组 + 依赖升级（`c15a6376`, `83ec0da8`）、调度巡检 watchdog 异常处理增强（`b3d1dc70`）、v1.9.0 发布（`c1bc86e1`, `b86d721e`） |
| **v1.9.1-SNAPSHOT（初期）** | 2026-12-06 | **HITL 面板重构、会话文件上传/卡片预览下载、统一 `retry` 事件与 2min 超时收口** | `ApprovalPanel` / `QuestionPanel` 替换旧面板与交互状态归一化（`cbffd1ae`, `6281b88f`）、步骤过程与正文分层 + 耗时 1s 起算 + 调度状态统一 `skipped` + `harness/shared/provider.ts` 单一来源（`1f61899d`）、会话文件上传至 `<project>/tmp`（支持音视频）+ `FileCard` 与 Markdown 交付卡片 + 系统预览与另存为下载（`29b9c3e3`, `c5fa70a1`, `cdba4663`, `050e0c20`, `ab683faa`, `5f008796`）、`retry` 过程事件 + 连续 5 次/间隔 3s 重试循环 + Pi 模型请求统一 2min 默认超时（`5dfce739`, `e6968b74`）、更新 Desk `SKILL.md`（`1601ee17`）、升级至 `1.9.1-SNAPSHOT`（`4b8a9ba4`） |
| **v2.0.0** | 2026-12-12 ~ 2026-12-13 | **本地知识库、步骤模型统一、会话渲染 LRU 隔离、Shell 写意图识别与工作区删文件** | Shell `shellPolicy.ts` 写操作意图精细识别（`ca16ebe5`）、`Message/Step/Event` 步骤渲染统一（`927e9bd1`）、工作区支持手动删除文件（`47eeebed`）、会话与工具面板 LRU 隔离渲染 `useRecentSessions`（`cfb8b2b6`~`f4761aee`）、本地知识库 `plugin/knowledge`（`@firecrawl/anydoc` 离线解析 + SQLite 向量分块 + `desk_agent.kb_ids` 绑定，`64fec6f0`, `04c681db`, `c0c81cc2`）、命中提示 Tooltip 与搜索弹窗布局优化（`44ff4a77`）、`electron-builder.yml` 排除 Windows 调试符号瘦身（`00a8775b`） |
| **v2.0.1-SNAPSHOT** | 2026-12-13 ~ 2026-12-14 | **Bot 助理上线（常驻个人助理与长程任务监督）** | 新增独立 `modules/bot` 模块（`desk_bot` / `desk_bot_message` / `desk_bot_task`、独立 `bot/worker/entry.ts`、规划/验收 JSON 决策与周期巡检防死循环熔断，`35f50bfa`）、版本号升级至 `2.0.1-SNAPSHOT`（`c125fa36`） |

> [!IMPORTANT]
> **源码已落地但 Release Notes / Commit 描述易遗漏的关键核查发现**：
> 1. **全新内置应用「工具箱（Toolbox）」**（`a6b623ee`, `7342427d`）：包含 JSON 格式化、编码转换、文本对比、文本处理、时间戳转换、哈希计算 6 个本地工具，并同步重构了应用中心卡片与动作逻辑。
> 2. **SKILL 导入结构化结果弹窗与同名校验**（`d6b7214d`, `9a9380bb`）：新增 `SkillImportResultDialog.vue`，区分成功与跳过明细，禁止同名目录覆盖，多技能 Zip 自动递归解析。
> 3. **按轮次收敛的会话消息删除机制**（`3c6e932c`）：删除用户提问时清理整轮，删除助手/工具片段时只删本轮非用户部分，并联动清空摘要覆盖区与上下文分项缓存。
> 4. **`9e630b70` 实际包含两大核心功能落地**：该提交的 Commit Message 仅写了定时任务过期策略与非法配置日志修复，但其 Diff 同步完整落地了**长期记忆独立模块 `plugin/memory`（`desk_memory` 表 + 全局开关）**与**会话发送队列（`chat/renderer/store/queue.ts`）**。
> 5. **`c15a6376` 同步移除独立 Trace 表与通用工具组**：伴随 `Session / Message / Event` 三表重构，代码彻底移除了 `desk_llm_trace` 表与旧「模型通讯」Tab，并移除了 `worker/tool/general.ts` 通用工具组。
> 6. **部分写入官方 v1.9.0 Release Notes 的特性实际在 `v1.9.0` 版本号提交之后合入**：如 `6281b88f`（HITL 面板重构）、`29b9c3e3`~`5f008796`（会话文件上传、卡片渲染与预览下载）、`5dfce739` / `e6968b74`（`retry` 事件与 2min 超时收口）均在 `b86d721e` 之后合入 `1.9.1-SNAPSHOT`。
> 7. **SQLite 升级重建已内置供应商/API Key 自动回迁**：`src/main/db.ts` 在旧库结构不兼容触发备份重建后，会主动调用 `syncProvidersFromBackup(result.backupFile)` 将供应商、模型与 API Key（如智谱 GLM）迁入新库（其余业务表仍需从备份恢复）。

---

## 三、近期核心需求分项详解

### 需求域 1：定时任务与自动化调度系统（Schedule）

- **关联版本**：v1.6.0（初建） → v1.7.0（`croner` 重构与职责解耦） → v1.8.0（过期策略与字段规范化） → v1.9.0（过期策略与非法配置修复、属性重命名与巡检加固）
- **关键提交**：`722c24fb`, `59b7d8a3`, `a129044b`, `a68342aa`~`72a8fd66`, `c3260ed2`, `c8ec2a25`, `454c9083`, `dac2afad`, `242f6a7f`, `9e630b70`, `0a549383`, `01a3b188`, `b3d1dc70`, `1f61899d`

#### 1.1 需求目标
让桌面端 Agent 具备无人值守的周期性自动化执行能力（如每日早报、每周行业观察等），在桌面电脑休眠、跨时段重启、任务卡死超时或会话并发冲突场景下仍保持可靠、可观测、可兜底。

#### 1.2 核心功能规格
1. **任务定义与规范化模型（`desk_scheduled_task`）**
   - 在 v1.8.0（`242f6a7f`）中将任务字段收敛为「触发属性 `trigger_*`」与「执行属性 `handle_*`」两大维度，并在 v1.9.0（`01a3b188`、`1f61899d`）进一步规范化权限与状态字段：
     - **触发属性**：Cron 表达式 `triggerExpression`（经 `schedule/shared/rule.ts#toCronerExpression` 转换）、启停开关 `triggerEnabled`、过期策略 `triggerExpiredPolicy`、调度水位 `triggerLastAt`、派生下次触发时间 `triggerNextAt`。
     - **执行属性**：任务指令 `handlePrompt`、绑定项目 `handleProjectId`、Agent `handleAgentId`、供应商/模型/推理等级 `handleProviderId / handleModelId / handleReasoningLevel`、资源权限 `handleResourcePermission`（v1.9.0 由 `handlePermissionMode` 重命名）、会话模式 `handleSessionMode`（新建会话 / 复用上次会话）、阻塞策略 `handleSessionBlockPolicy`、超时分钟数 `handleTimeoutMinutes`（0 表示不限）、上次结果/错误/会话 ID；状态词表两端统一为 `skipped`（任务结果 `idle | success | failed | skipped`，运行日志 `running | success | skipped | failed`）。
   - 支持任务新增、编辑、启停、删除、立即运行，以及按关键词、项目、Agent、状态筛选。
2. **调度引擎与单任务串行控制**
   - v1.7.0 起采用 `croner` 库替代手写时间计算，每个启用任务在 `schedule/main/taskJob.ts` 维护独立的 `Cron` 实例。
   - 进程内运行态（运行标记、开始时刻、待强制重启请求）统一保存在 `schedule/main/runState.ts`，不落库。
   - **会话阻塞策略（`handleSessionBlockPolicy`）**：复用上次会话且上轮仍在运行时，`skip` 模式记「失败跳过」；`force` 模式主动 `abortTurn` 终止进行中轮次并按原计划时刻重触发。
3. **过期策略、非法配置容错与巡检兜底**
   - **过期策略（`triggerExpiredPolicy`，`242f6a7f` 初建，`9e630b70` / `0a549383` 修复）**：针对电脑关机/休眠/软件停止导致错过计划执行时间的场景，软件重启或唤醒后以持久化水位 `triggerLastAt` 主动执行过期检测——`ignore` 记录最近一次错过失败日志、`runOnce` 立即补跑一次，解决此前偶发失效问题。
   - **非法配置主动落库（`9e630b70` / `0a549383`）**：任务触发时若引用配置非法（如供应商不存在、模型已停用、项目/Agent 失效），仍主动写入失败运行日志并更新 `handleLastStatus / handleLastError`，不再静默丢弃。
   - **统一巡检兜底（`schedule/main/inspection.ts`、`scheduler.ts`）**：采用「单链 `setTimeout` + 10 秒看护自愈」机制，支持 30~600 秒可配置巡检间隔（默认 60 秒，`desk_setting.scheduleWatchdogInterval`），负责补偿丢失的计时器、处理过期任务、强制结算超时（`handleTimeoutMinutes`）或悬挂的运行态；v1.9.0（`b3d1dc70`）进一步加固了巡检看护异常捕获与恢复逻辑。
4. **保持电脑不睡眠（`schedule/main/keepAwake.ts`）**
   - 调度设置提供 `scheduleKeepAwake` 开关，调用 Electron `powerSaveBlocker.start('prevent-app-suspension')` 阻止系统因空闲进入休眠，同时允许屏幕熄灭；不越权拦截合盖、手动睡眠和关机。在应用启动、设置变更、系统唤醒及应用退出时幂等同步释放。
5. **无人值守交互结算（`harness/main/runtime/interactionPolicy.ts`）**
   - 定时任务触发的会话固定写入 `triggerType='schedule'` 且 `collaborationMode='autonomous'`（v1.9.0 由 `humanMode='off'` 重构而来），`runMode` 为 `chat`（预留 `goal`）。
   - 当 Agent 触发权限审批或 `ask_user` 询问时，主进程在推送渲染层前直接调用 `resolveUnattendedInteraction`：越界写入/命令返回 `declined`（引导模型收敛到工作区），`ask_user` 返回 `autonomous` 交回模型自行决策，杜绝后台任务永久挂起。
6. **运行日志与会话标识**
   - 每次触发（包括跳过与错过）均写入 `desk_scheduled_log`，通过 `(task_id, slot_at)` 局部唯一约束防止重复触发；支持按任务与时间范围分页查询、手动清理，删除任务时级联清理日志而保留历史会话。
   - 定时会话在侧边栏显示闹钟图标，标题固定为「任务名称 + 触发时间」，不随会话复用而被覆盖；用户打开界面时通过共享的 `turn-start` 事件无缝接入实时流式输出。

---

### 需求域 2：Agent 运行时架构标准化——Harness 9 组件与会话模型规范

- **关联版本**：v1.7.0（Harness 独立与模型标准化） → v1.8.0（9 组件收口与两级模块化重构） → v1.9.0 ~ v1.9.1-SNAPSHOT（属性重命名、重试与 2min 超时收敛）
- **关键提交**：`607a79cc`, `c3260ed2`, `0a893b4f`, `1f99df7a`, `a1e32d75`, `01a3b188`, `c15a6376`, `1f61899d`, `5dfce739`, `e6968b74`

#### 2.1 需求目标
解决早期会话 Loop 散落在 `chat`、`schedule`、扩展中心等模块导致的耦合与状态不一致问题，同时确立可跨端复用的 Agent 运行时架构边界。

#### 2.2 核心功能规格
1. **Harness 9 组件收口与绝对边界**
   - `xxl-ai-desk/src/modules/harness/` 成为 Agent 运行时唯一归属域，承担模型请求、工具执行、MCP/SKILL 装配、上下文组装、会话轮次控制及 Worker 进程管理。
   - 内部严格收口为 **9 个标准组件**，禁止新建第 10 个业务组件：
     `Loop` / `Content` / `Session` / `Tool` / `Runtime` / `Model` / `Memory` / `Mcp` / `Skill`。
   - `chat` 只负责会话/消息持久化与渲染，`schedule` 只负责触发与阻塞策略，`plugin/{agent,mcp,skill,memory}` 只管理配置与记忆数据；其余模块只能通过 `@modules/harness` 暴露的 `runTurn / abortTurn / isTurnRunning / resolveInteraction` 等公共出口驱动，不得触碰 Loop 状态。
   - v1.9.0（`c15a6376`）移除冗余的 `worker/tool/general.ts` 通用工具组，Agent 内置工具开关收敛为 **`fs / shell / browser / interaction`** 四类（`skill` 恒启用）；v1.9.1-SNAPSHOT（`1f61899d`）将供应商运行时配置单一来源收口至 `harness/shared/provider.ts`。
2. **会话模型 5 大属性标准化（`desk_session`，v1.9.0 属性重命名对齐）**
   - `triggerType`：`manual` / `schedule` / `resume`（标识触发来源）。
   - `resourcePermission`：`read-only` / `workspace-write` / `full-access`（v1.9.0 `01a3b188` 由 `permissionMode` 重命名，决定工具装配与沙箱范围）。
   - `collaborationMode`：`ask-user` / `autonomous`（v1.9.0 `01a3b188` 替代原 `humanMode`；聊天输入框隐藏切换入口，手动场景默认 `ask-user`，定时任务由 Harness 固定收敛为 `autonomous`）。
   - `runMode`：`chat` / `goal`（v1.9.0 `01a3b188` 替代原 `loopMode`，`goal` 模式预留）。
   - `status`：`idle` / `running` / `waiting-confirm` / `completed` / `failed` / `aborted`（Loop 状态实时回写 `desk_session`，启动时自动将异常遗留的运行态结算为 `failed`）。
3. **系统提示词结构化与精细化装配（`harness/main/content/prompt.ts`）**
   - 统一通过 `buildSystemPrompt(SystemPromptSources)` 按固定顺序拼装：
     1. Agent 指令（`agentInstruction`）
     2. 长期记忆（`memory`）
     3. 会话摘要（`summary`）
     4. SKILL 索引（仅名称与描述，正文按需通过 `read_skill` 读取）
     5. MCP 索引（声明可用服务名，防止模型误判未接入）
     6. 资源权限说明（区分只读/工作区/全权限）
     7. 工具使用约束（含文件交付规范 `harness.prompt.fileDelivery`）
     8. 人机交互说明
   - `SystemPromptSources` 为唯一数据源；当 Agent 未配置任何工具或特定段落为空时，渲染阶段自动省略对应约束段（`1f99df7a` 补充中英文工具/权限/交互说明，`ab683faa` 补充文件交付提示段控制）。
   - 提示词结果计入装配指纹哈希，Agent/记忆/MCP/SKILL/权限/模型配置变更后，下一轮对话自动触发运行时重建。
4. **重试循环与 2 分钟统一超时收口（v1.9.0 ~ v1.9.1-SNAPSHOT）**
   - **连续失败重试（`a1e32d75`, `5dfce739`）**：`worker/loop/index.ts#runPrompt` 将异常终止判定由「累计 5 次」修正为**连续失败上限 5 次**（首次 + 最多 4 次重试，间隔 3 秒，`loop/retry.ts`）。模型正常返回（非 `error`，含 `length` 截断续写）即清零连续计数；每次失败仅下发 `retry` 过程事件不污染助手正文，达到上限后写 `error` 事件并终结轮次。
   - **统一 2 分钟模型超时（`e6968b74`）**：主对话 `REQUEST_TIMEOUT_MS`、摘要/记忆生成 `timeoutMs` 及 `worker/model/build.ts` 均统一收敛为 `2min` 默认超时（超时按请求异常进入连续重试），并与流式草稿落库（3s）、MCP 请求（6min）、Shell/Browser 工具超时（60s / 8s）形成明确超时分层。
5. **工程目录两级重构（「分组 → 领域」）**
   - v1.8.0（`0a893b4f`）将全仓 `src/modules/` 统一重构为两级结构：独立领域（`common` / `platform` / `chat` / `harness` / `schedule`）与四大分组（`plugin` / `appCenter` / `toolPanel` / `settings`），每个模块按 `shared / main / preload / renderer / worker / i18n` 切片自包含。

---

### 需求域 3：对话持久化、会话三表重构与数据存储治理

- **关联版本**：v1.6.0（断点恢复初建） → v1.8.1-SNAPSHOT（按轮次删除收敛） → v1.9.0 ~ v1.9.1-SNAPSHOT（`Session / Message / Event` 三表重构与实时指标投影）
- **关键提交**：`c7e45a3d`, `c5a8e53d`, `7a93e4ef`, `3c6e932c`, `c15a6376`, `83ec0da8`, `5dfce739`

#### 3.1 需求目标
保证本地单机环境下「已产生的用户提问与 Agent 输出不丢失」、升级新版本数据库结构变更时不白屏崩溃、磁盘目录划分清晰可备份；同时在 v1.9.0 通过三表模型重构统一会话存储、实时指标与可观测轨迹数据源。

#### 3.2 核心功能规格
1. **`Session / Message / Event` 三表重构与统一 `Step` 步骤模型（`c15a6376`, `83ec0da8`, `5dfce739`）**
   - **三表职责彻底解耦**：
     - `desk_session`：会话属性、摘要及新增 **`metrics_json`**（`turns / steps / modelMs / toolMs / inputTokens / cacheReadTokens / cacheWriteTokens / outputTokens / reasoningTokens / totalTokens / lastEventId`）与 **`context_json`**（`used / window / breakdown`），由新增的 `chat/main/metricsService.ts` 在运行过程及消息删除后实时投影与重建（`rebuildSessionMetrics`）。
     - `desk_message`：只存用户输入（含 `attachments_json`）与助手最终输出，通过 `parent_message_id` 指向本轮用户消息；废弃原有 `turn_id` 与 Pi 原始 `data` 字段，消息状态规范为 `status: running | success | aborted | error | truncated | ''`。
     - `desk_message_event`：承载过程明细（`event_type: model | tool | notice | retry | error`，`step_no`、`notice`、`error`、`llm_data`、`tool_data`、`token_data`）。新增 `chat/main/eventService.ts` 管理事件正文生命周期——仅允许按保留期清理请求体 `llm_data.request`，`llm_data.response` 与 `tool_data` 作为历史重建来源不得清理。
   - **统一 `Step` 步骤模型（不落库）**：新增 `chat/shared/step.ts`、`chat/renderer/utils/turnSteps.ts#buildMessageSteps` 与 `chat/renderer/config/stepView.ts`，作为**唯一事件解析入口**同时驱动聊天时间线（`messageMapping.ts`）与会话观测轨迹；过程正文（`processOnly: true`）与最终正文严格分层，防止步骤内容错漏进正文。
2. **三层对话持久化与断点恢复（`7a93e4ef`，已在三表下演进保留）**
   - **用户提问即时落库**：`harness/main/loop/turn.ts#runTurn` 校验会话后即调用 `sessionService#startTurn` 写入用户消息 + 助手占位消息，轮次 +1。
   - **完成消息按轮次快照落库**：Worker 每次 `message_end` 回传 `checkpoint` 事件，主进程通过 `replaceTurnMessages` 同步更新 `desk_message_event`（模型/工具事件）与助手最终输出。
   - **流式草稿定时落库**：主进程聚合流式 `delta / thinking`，每 3 秒将未完成的草稿落库；异常退出或崩溃重启后可恢复最近内容，并支持消息状态归一（`aborted > error/errorMessage > length(truncated) > 有可见片段(success) / 否则 error`）。
   - **悬空工具调用清理**：`harness/shared/content/history.ts#stripUnpairedToolCalls` 在从消息与事件重建运行时历史时自动剔除没有对应结果的 `toolCall`，避免供应商接口报上下文结构非法错误。
3. **按轮次收敛的消息删除逻辑（`3c6e932c`）**
   - `chat/main/sessionService.ts#deleteMessages`：删除用户消息时清理整轮，删除助手消息时只删自身与关联事件，并联动 `rebuildSessionMetrics` 重算统计。
   - 若删除范围触及历史摘要覆盖区（`id <= lastMessageId`），自动清空旧摘要；同时清空 `context_json` 分项缓存，渲染层删除后回读数据库保持一致。
4. **三层数据目录规范与默认空间兜底（`c7e45a3d`）**
   - 明确区分 **业务数据目录**（macOS/Linux `~/.config/xxl-ai-desk`，Windows `%APPDATA%\xxl-ai-desk`，存放 `xxl-ai-desk.sqlite`、`skills/`、`projects/default/`、`notes/`、`tmp/log/`）、**本机数据目录**（`runtime/`）、**系统缓存目录**（Chromium 缓存）。
   - 仅业务数据目录随用户自定义路径切换（引导配置文件为 `xxl-ai-desk-config.json`）。初始化或项目表为空时自动建立 `projects/default`（默认项目空间）。
5. **SQLite 升级兼容性检测与备份重建（`c5a8e53d`）**
   - 在 `common/main/db/index.ts#initDatabase` 中，先在内存库执行聚合 DDL 生成期望表结构快照，再比对磁盘 SQLite 的表和字段。
   - 一旦检测到表缺失、字段缺失、残留旧版「必填无默认值」字段或文件损坏，先关闭连接并将旧库备份至 `{原文件名}-backup-{yyyyMMdd-HHmmss}{后缀}`，清理 `-wal / -shm / -journal` 后重建最新库并执行种子初始化，最后弹窗告知用户原因与备份路径，彻底规避升级后白屏。

---

### 需求域 4：应用中心扩展——笔记深度重构与全新「工具箱」应用（AppCenter）

- **关联版本**：v1.6.0（笔记重构） → v1.8.1-SNAPSHOT（工具箱上线与卡片重构） → v1.9.0（笔记前进/后退与 MarkText 风格主题）
- **关键提交**：`3e280618`, `37a8dcfb`, `9246ab18`, `d5bcd6ff`, `f6cf4ad1`, `dabce632`, `5fb93c05`, `97c26795`, `96e2e428`, `e4b663a1`, `a6b623ee`, `7342427d`, `a81fbdb9`

#### 4.1 需求目标
将 Desk 从单纯的对话工具拓展为具备高频本地生产力套件的个人工作台，一方面完善内置「笔记」的专业编辑体验，另一方面补齐离线开发工具集并规范应用中心架构。

#### 4.2 核心功能规格
1. **笔记应用（`appCenter/apps/note`）专业化升级**
   - **目录树交互升级**：隐藏冗余的根目录文件夹（`3e280618`）；支持笔记与目录拖拽移动（`useNoteTreeDrag.ts`）及一键全部展开/折叠（`37a8dcfb`）；新增复制笔记功能、文件名非法字符校验（`9246ab18`）。
   - **Markdown 编辑器重构**：支持 Mermaid 流程图/时序图实时渲染（`5fb93c05`）、编辑区与预览区双向滚动联动（`96e2e428`）、底部状态栏（含选区字符长度统计，`e4b663a1`）、紧凑行号列、工具栏快捷键丰富，以及浅/深色主题下选中态与非选中态文本对比度优化（`dabce632`）。
   - **状态记录前进/后退与 MarkText 风格主题（`a81fbdb9`）**：新增 `CodeEditor/editorStateCache.ts` 记录编辑器光标/滚动等状态并支持笔记视图前进/后退导航；参考 MarkText 全面扩充与优化多套编辑器主题样式（`editorThemes.ts`、`EditorThemeMenu.vue`）。
2. **全新内置应用「工具箱（Toolbox）」（`appCenter/apps/toolbox`，`a6b623ee`, `7342427d`）**
   - **定位**：全本地离线执行的常用开发与文本效率工具，不发送任何外部请求。
   - **工具清单（4 大分组，6 款工具，见 `toolbox/renderer/config/tools.ts`）**：
     - **数据（`data`）**：
       1. *JSON 格式化（`JsonTool.vue`）*：支持 2/4 空格缩进格式化、压缩、转义/去转义、语法错误行列精确定位、超大体积保护及交互式 JSON 树视图（`JsonTreeNode.vue`，支持全展开/全折叠）。
       2. *编码转换（`EncodingTool.vue`）*：支持 Base64、URL、HTML、Unicode 四类编解码与双向互转。
     - **文本（`text`）**：
       3. *文本对比（`DiffTool.vue`）*：逐行 Diff 对比，支持「统一（Unified）」与「并排（Split）」视图，展示新增/删除行数统计（含大文本行数保护）。
       4. *文本处理（`TextTool.vue`）*：去除首尾空格、删除空行、去重、排序、反转、添加行号，实时统计字符数/非空字符数/词数/行数。
     - **时间（`time`）**：
       5. *时间戳转换（`TimestampTool.vue`）*：实时每秒刷新的当前时间展示、秒/毫秒时间戳 ↔ 本地时间 / UTC / ISO 8601 双向转换。
     - **摘要（`digest`）**：
       6. *哈希计算（`HashTool.vue`）*：基于本地计算文本的 SHA 系列摘要。
   - **应用中心外壳重构**：同步提炼 `AppCard.vue` 与 `useAppActions.ts`，统一「我的应用」与「应用市场」的安装、启用、打开跳转与配置交互。

---

### 需求域 5：可观测性、长期记忆独立化、预设供应商与 SKILL 导入增强

- **关联版本**：v1.8.0 ~ v1.9.0（观测双 Tab 收敛与长期记忆独立建表）
- **关键提交**：`0a893b4f`, `242f6a7f`, `8c040d62`, `d6b7214d`, `9a9380bb`, `9e630b70`, `c15a6376`

#### 5.1 核心功能规格
1. **会话观测面板从三 Tab 收敛为双 Tab 同源观测（`toolPanel/observation`，`0a893b4f` → `c15a6376`）**
   - v1.8.0（`0a893b4f`）曾在「会话消息 / 模型通讯（`desk_llm_trace`）」基础上新增「会话信息」Tab；**v1.9.0（`c15a6376`）随三表模型重构彻底移除独立 `desk_llm_trace` 表及旧「模型通讯 / 会话消息」Tab（删除 `ModelTraceList.vue`、`ModelTraceDetailDialog.vue`、`SessionMessageList.vue` 等）**，正式收敛为两大 Tab：
     - **会话信息（`SessionInfoPanel.vue`）**：集中展示会话设置、实时统计（直接读取 `desk_session.metrics_json`）、Token 分项、上下文消耗（`context_json`）以及支持手动编辑的会话摘要（`desk:observation:summary`）。
     - **会话轨迹（`SessionConversationPanel.vue` + `ObservationText.vue`）**：复用 `buildMessageSteps` 与 `stepView`，左侧展示「消息 → 步骤 → 事件」树（支持折叠步骤，消息与事件进入详情），右侧展示模型请求/响应/Token 与工具入参/结果/`details`；数据走 `api.session.conversationMessages` 按消息倒序分页（每页 10 条 / 首页每 3 秒轮询，切走 Tab 立即停轮询，历史分页不跟随刷新）。
2. **长期记忆独立建表与全局开关（`plugin/memory`，`8c040d62` → `9e630b70`）**
   - v1.8.0（`8c040d62`）曾将项目记忆从设置迁移至 `plugin/project` 管理；**v1.9.0（`9e630b70`）进一步将长期记忆拆分为独立子模块 `plugin/memory` 与独立数据表 `desk_memory`**（一项目一条，项目名实时从项目域读取不在记忆表冗余存储），并移除原 `agentMemoryService.ts`、`ProjectMemoryDialog.vue` 与 `ProjectMemoryList.vue`。
   - 同步在系统设置新增全局开关 `desk_setting.memoryEnabled`，并在「扩展中心 → 长期记忆」提供独立管理页（`MemoryList.vue` / `MemoryDrawer.vue`）支持查看、编辑与删除。
3. **9 家预设模型供应商与模型停用防呆（`settings/provider`，`242f6a7f`, `0a893b4f`）**
   - `ensureSeedProviders` 预置覆盖 **9 家主流 OpenAI 兼容供应商**：OpenRouter、OpenCodeGo、Ollama、Deepseek、阿里云百炼、火山方舟、硅基流动、智谱GLM、月之暗面Kimi（OpenRouter / OpenCodeGo / Ollama 带初始模型示例，其余预置 Base URL，填入 Key 后支持一键拉取远程模型）。
   - 新建会话与定时任务触发前增加模型启用状态校验，避免模型或供应商停用后导致运行报错。
4. **SKILL 本地导入结构化反馈与同名拦截（`plugin/skill`，`d6b7214d`, `9a9380bb`）**
   - 规范解析逻辑：`SKILL.md` 的 `name` 为必填，`description` 允许为空（不再回退正文首段或目录名）；一个 Zip 支持递归识别多个技能根；本地/Zip 导入不做体积与数量上限限制；目录名归一化后若已存在则直接判定失败跳过，禁止自动追加 `-2 / -3` 覆盖。
   - 新增 `SkillImportResultDialog.vue`，以成功数/跳过数汇总卡片 + 分组列表替代原先简单的 `ElMessageBox.alert` 拼接文本。

---

### 需求域 6：右侧工具面板增强（浏览器可视化与非前台截图 / 文件 / 终端安全）

- **关联版本**：v1.6.0 ~ v1.8.1-SNAPSHOT
- **关键提交**：`3e280618`, `9246ab18`, `93a4ffe8`, `f694c772`, `0185ee65`, `a1847d11`, `597bae1a`

#### 6.1 核心功能规格
1. **浏览器工具增强与非前台截图修复（`toolPanel/browser`）**
   - **交互能力扩充**：新增鼠标移动、文本输入等浏览器动作 Tool（`0185ee65`），丰富工具栏操作与快捷键（`f694c772`）。
   - **操作动作实时可视化（`a1847d11`）**：Agent 操控浏览器时，在界面实时渲染模拟光标与当前操作动作、目标状态提示。
   - **非前台窗口截图稳定性修复（`597bae1a`）**：针对 Chromium 对视口外或 `visibility:hidden` 的 `<webview>` 停止合成导致 `capturePage` 抛出 `UnknownVizError` 的问题，新增 `browserStage.ts`「截图舞台」机制——截图前检测 guest 是否参与合成，未参与则临时移入可视舞台，前两次采用透明舞台避免界面闪屏、第 2 次起转为可见兜底，最多尝试 4 次且带 `FRAME_FALLBACK_MS` 超时保护，截完立即恢复原位。
2. **文件工具交互优化（`toolPanel/file`）**
   - 隐藏目录树根目录节点（`3e280618`）、文件编辑器左侧行号列紧凑化、文件工具栏组件重构（`9246ab18`, `93a4ffe8`）并统一高度与图标规范。
3. **终端命令沙箱误报治理（`f694c772`）**
   - 优化终端命令路径识别策略，过滤 `/dev/null` 等无害系统设备路径，避免后台执行重定向命令时触发无效越界告警与权限中断。

---

### 需求域 7：会话交互体验、发送队列、HITL 面板重构与全局 UI 规范化

- **关联版本**：v1.6.0 ~ v1.9.1-SNAPSHOT
- **关键提交**：`f9756a6a`, `20a24fc2`, `21938245`, `20dbabf2`, `dcdf585f`, `709537e5`, `5206a410`, `f694c772`, `b607db94`, `462e2e18`, `db16322a`, `9e630b70`, `a1e32d75`, `cbffd1ae`, `6281b88f`, `1f61899d`

#### 7.1 核心功能规格
1. **会话发送队列与交互精细化**
   - **会话发送队列（`chat/renderer/store/queue.ts`，`9e630b70`）**：进行中的会话允许用户继续输入并提交消息进入发送队列，当前轮次结算完成后自动出队触发下一轮对话，无需人工盯守等待。
   - **思考过程跑马灯（`dcdf585f`）**：模型正在深度思考时，思考头部展示实时流动的思考内容摘要，提升等待感知。
   - **步骤内容手风琴自动折叠（`b607db94`）**：单轮包含多个工具/思考步骤时，点击展开某个步骤自动折叠同轮其他步骤，保持长会话时间线清爽。
   - **模式与模型热切换不中断当前轮（`f694c772`）**：在生成过程中切换权限模式或模型，不打断当前正在执行的轮次，新设置于下一轮自动生效。
   - **耗时起点与正文/过程严格隔离（`1f61899d`）**：将运行中初始耗时提示由 0 秒改为“运行中，用时 1 秒”避免误导；修正轮次步骤正文只归入过程区展示。
   - **内置工具输出扩容**：调大内置文件/命令工具输出上限，减少关键上下文被过早截断。
2. **HITL 内联交互面板重构与状态归一化（`709537e5`, `cbffd1ae`, `6281b88f`）**
   - **多次权限拦截合并审批（`709537e5`）**：同一次工具调用涉及多个越界路径目标时，经 `guardPaths` 合并为**单张内联审批卡片**。
   - **审批与提问面板语义重构（`cbffd1ae`, `6281b88f`）**：将原有 `PermissionPanel.vue` / `ChoicePanel.vue` 重构替换为 **`ApprovalPanel.vue`（审批，淡红色）** 与 **`QuestionPanel.vue`（提问，黄色）**，请求类型固定 `type: 'approval' | 'question'`，其中 `ask_user` 支持 1~10 题按 `1/N` 逐题作答；结果状态全面归一化为 `answered | allowed | declined | autonomous | cancelled`（废弃旧的 `submitted / denied / auto`）。
3. **本地品牌个性化与主题配色治理（`f9756a6a`, `20a24fc2`, `a1e32d75`）**
   - 系统设置支持自定义应用名称、Slogan、应用 Logo、会话区背景图片及背景不透明度，配置仅存本机。
   - v1.9.0（`a1e32d75`）优化了「极简灰」配色方案，并统一校正全部预设主题的色值与名称一致性。
4. **全局 UI 与文案一致性治理**
   - **多分辨率与高度统一（`709537e5`, `5206a410`）**：适配多宽高显示器窗口布局，统一工具栏/输入框组件高度，输入框底部组件支持窄屏缩放，收紧浮动提示框高度。
   - **无延迟提示组件 `DeskTooltip`（`462e2e18`）**：全局将 `el-tooltip` 替换为 `DeskTooltip`，消除悬停延迟并统一视觉样式。
   - **通用标签与错误文案标准化（`db16322a`）**：收拢跨模块通用中文/英文文案至 `common/shared/i18n/locales`。

---

### 需求域 8：客户端发布压缩与工程依赖升级

- **关联版本**：v1.8.0 ~ v1.9.0
- **关键提交**：`827fedba`, `242f6a7f`, `8c040d62`, `c15a6376`

#### 8.1 核心功能规格
1. **安装包极致精简（`electron-builder.yml`，`827fedba`）**
   - 修复 `!src/*` 仅排除一层的问题为 `!src/**`，并按平台剔除多余资源：
     - 排除 `node_modules` 中的 `.ts / .mts / .cts` 源码、`.d.ts / .map / .md`、测试与示例目录；
     - 排除 `better-sqlite3`、`node-pty` 编译中间产物（`deps / src / build / third_party`）与 `node-addon-api` 头文件；
     - 排除 `@google/genai` 浏览器冗余变体与 Electron 已内置的 `web-streams-polyfill`；
     - Win / macOS / Linux 构建包各自剔除其他平台的原生二进制预编译文件；
     - `electronLanguages` 仅保留 `zh-CN` 与 `en-US`。
2. **前后端核心依赖升级（`8c040d62`, `c15a6376`）**
   - 按精确版本约束先后在 v1.8.0 与 v1.9.0 升级 `xxl-ai-desk/package.json` 及关联模块依赖，修复潜在安全与稳定性问题。

---

### 需求域 9：会话文件上传、交付卡片渲染与预览下载

- **关联版本**：v1.9.0 ~ v1.9.1-SNAPSHOT
- **关键提交**：`29b9c3e3`, `c5fa70a1`, `cdba4663`, `050e0c20`, `ab683faa`, `5f008796`

#### 9.1 需求目标
打通会话内「用户上传工作区文件 → Agent 读取处理并交付结果文件 → 会话区卡片化渲染与安全预览/下载」全闭环，同时守住渲染层不传源路径、不做高风险多模态/在线 Office 渲染的简洁边界。

#### 9.2 核心功能规格
1. **受控上传与附件落库（`toolPanel/file/shared/upload.ts`、`chat/main/sessionService.ts`）**
   - 会话输入框上传仅走主进程系统文件对话框 `api.fs.upload(projectId)`，主进程将文件复制到 `<project>/tmp` 目录（同名文件自动编号 `name (1).ext` 避免覆盖），禁止渲染层直接传入本地源路径；输入框移除待发送附件时同步回收刚上传至 `tmp` 的副本，重复选择同名同体积文件时提示并回收新副本。
   - 允许文件分类由 `common/shared/fileTypes.ts#FILE_KIND_EXTENSIONS` 单一来源派生，覆盖图片、音频、视频（`5f008796` 补齐）、文本/Markdown、PDF、Office；跨进程附件契约统一使用 `WorkspaceFile { name, path, size, kind }`。
   - 附件列表持久化于 `desk_message.attachments_json`；发送前由 `sessionService.ts#validateSessionAttachments` 校验文件位于当前项目根目录内且为真实文件，并由主进程按扩展名重算 `kind`；用户原始提问保持纯净，模型所需工作区相对路径块仅在 `buildHistory` 单点拼接注入。
2. **统一文件卡片与 Markdown 交付渲染（`chat/renderer/components/FileCard.vue`、`MarkdownBlock`）**
   - 输入框待发送卡片与用户消息附件统一使用 `FileCard.vue`（类型徽标 + 文件名 + 体积 + 移除/交互态，超长省略并悬停展示完整路径）。
   - 提示词段 `harness.prompt.fileDelivery`（仅当存在内置/技能/MCP 工具时下发）约定 Agent 以项目相对路径 Markdown 链接 `[文件名](相对路径)` 或 `![描述](相对路径)` 交付文件；`MarkdownBlock` 将本地文件链接渲染为同款高度的视觉卡片，并提供「预览」「下载」两个下划线文字入口。
   - 图片、音视频及 raw HTML（`img[src]`、`video/audio/source/track`、`a[href]`）的相对路径按项目根统一解析为 `desk-file://` 协议展示。
3. **系统预览与安全另存为下载（`platform/main/saveFileService.ts`）**
   - 卡片本身不可点击，点击「预览」调用系统默认应用打开文件；点击「下载」走 `api.shell.saveFile` 调起系统「另存为」对话框，主进程校验源路径属于已登记本地根目录（取消保存返回空串不弹报错）。
4. **明确边界**
   - 当前不做拖拽上传、Office 在线预览与图片多模态内联（图片仅作为工作区文件路径交给 Agent 处理）。

---

### 需求域 10：Bot 助理——常驻个人助理与长程任务委派监督（Bot）

- **关联版本**：v2.0.1-SNAPSHOT
- **关键提交**：`35f50bfa`、`c125fa36`

#### 10.1 需求目标与定位
在「Agent（能力）、Session（一次会话）、Schedule（触发时机）」之上建立承载独立身份、长期记忆并对目标拆分与结果验收负长期责任的常驻个人助理实体，实现多步骤长程目标的自主推进、失败纠偏与重规划。

#### 10.2 核心架构亮点与功能规格
1. **监督者与执行者职责硬隔离（`bot/main/{decision,delegation,supervisor}.ts`）**
   - **纯决策层（`decision.ts`）**：`planTask` 与 `reviewStep` 刻意使用**无工具单次补全 + 严格 JSON 校验**（温度 `0.2`），让 Bot 专注于“拆解步骤计划”和“对照验收标准审查”，不直接下场读写文件或跑命令。
   - **标准化委派层（`delegation.ts`）**：通过 `delegateStep` 创建或复用 `triggerType = 'bot'` 的标准会话（携带项目绑定的 `agentId`、`providerId/modelId` 与 `resourcePermission`），交由 `@modules/harness` 的 `runTurn` 执行；单步重试时若项目与 Agent 未变则复用上次子会话保留执行上下文，直接复用整套沙箱、审批守卫与观测面板。
2. **独立 Worker 子进程与数据持久化（`bot/main/ddl.ts`、`bot/worker/entry.ts`）**
   - 新增三张核心表：`desk_bot`（身份指令、长期记忆、巡检间隔、`project_bindings_json` 等）、`desk_bot_message`（对话与 `event_json` 任务同步事件）、`desk_bot_task`（标题、目标、验收标准、`plan_json`、`progress_json`、失败/重规划计数、状态与超时）。
   - 渲染层落地对话/任务/配置三页及事件/任务卡片；模型补全独立运行于 `bot/worker/entry.ts` 子进程，遵守“Worker 不碰数据库”约束。
3. **周期巡检与多重防死循环硬熔断（`bot/main/supervisor.ts`、`shared/contracts.ts`）**
   - `supervisor.ts` 按 `inspectionIntervalSeconds`（不低于 `BOT_INSPECTION_MIN_SECONDS`）定期巡检可执行任务，推进中实时向 `desk_bot_message` 写入操作同步事件。
   - 内置多维度硬熔断常数（`BOT_MAX_STEPS`、`BOT_MAX_STEP_ATTEMPTS`、`BOT_MAX_REPLANS`、`BOT_MAX_PROGRESS_FAILURES`、`BOT_MAX_CONCURRENT_TASKS`）：连续失败、阻塞或重规划超限时自动 fail 收口，防止自治 Agent 陷入无限重试死循环。

---

### 需求域 11：本地知识库——离线多格式解析与零外置向量检索（Knowledge）

- **关联版本**：v2.0.0
- **关键提交**：`64fec6f0`、`04c681db`、`44ff4a77`、`c0c81cc2`

#### 11.1 需求目标
在桌面端不引入 Milvus / Redis / Qdrant 等任何外部向量中间件的前提下，为扩展中心提供与云端能力对齐的多格式知识文档解析、向量化入库与 Agent 会话自动检索能力。

#### 11.2 核心架构亮点与功能规格
1. **领域模型与存储目录（`plugin/knowledge/main/{ddl,schema,knowledgePath}.ts`）**
   - 新增 `desk_knowledge_base`、`desk_knowledge_doc`、`desk_knowledge_chunk` 三张表；`desk_agent` 新增 `kb_ids` 字段绑定知识库。
   - 原始文档按库隔离落盘于用户数据目录 `knowledge/{baseId}` 下（`docNameOf` 剥离扩展名，`knowledgeDocService.ts` 支持上传、编辑改名、删除联动清分块与原文件）。
2. **纯本地文档解析与显式拒收扫描版 PDF（`plugin/knowledge/main/documentParse.ts`）**
   - 支持 `txt / md / doc / docx / ppt / pptx / pdf` 7 种格式：`txt/md` 直接 UTF-8 读取并清洗空白，其余格式引入 `@firecrawl/anydoc`（`toMarkdown(path, { ocr: 'reject' })`）在本机离线转写为 Markdown，不发起任何外部请求。
   - 不内置 OCR 引擎：遇到无文本层的扫描版 PDF 时，`anydoc` 抛出 `needsOcr` 及精确页码数组，由 `describeParseError` 转为可读错误直接拒绝入库（同步拦截 `encrypted`、`unsupported`、`resourceLimit`）。
3. **OpenAI 兼容 Embedding 链路与二进制紧致存储（`plugin/knowledge/main/{embedding,chunk,retrievalService}.ts`）**
   - 本安装包不内置离线模型权重：`resolveEmbeddingConfig` 读取 `desk_provider` 中已启用且类型为 `'embedding'` 的模型，统一走 `POST {baseUrl}/embeddings`（既可对接硅基流动/百炼/智谱等云端接口，也可对接本机 Ollama 如 `qwen3-embedding:0.6b`）。
   - `embedTexts` 按 `EMBED_BATCH_SIZE = 16` 分批串行请求（单批超时 60s），按 `index` 重排响应并校验向量数量与维度一致性；向量通过 `encodeVector` 转为 `Float32Array` 原始字节流存入 SQLite `BLOB`（同时记录 `embedding_dim`）。
   - `retrieveKnowledge` 检索时对同一 Embedding 模型缓存查询向量、先按 `embedding_dim` 过滤、解码 `Float32Array` 做内存余弦相似度并全局重排截断（`KNOWLEDGE_CONTEXT_MAX_CHARS`）；单库失败写入 `degraded` 列表自动降级，不阻断其他知识库。
4. **Harness 前置检索与事件对齐（`harness/main/loop/turn.ts`）**
   - 因 Worker 不访问 SQLite，知识库检索在主进程 `turn.ts` 启动 Worker 前显式执行：依次发出 `tool_start` / `tool_end`（`toolName = 'search_knowledge'`、`toolSource = 'rag'`、`stepNo = 1`），把命中的 `hits` 与 `degraded` 持久化到 `desk_message_event` 并发送给前端渲染，再把上下文片段注入 Worker 提示词。

---

### 需求域 12：会话渲染 LRU 隔离、步骤模型统一与 Shell 写意图精细拦截

- **关联版本**：v2.0.0
- **关键提交**：`ca16ebe5`、`927e9bd1`、`47eeebed`、`cfb8b2b6`~`f4761aee`、`00a8775b`

#### 12.1 核心亮点与实现
1. **会话区域与工具面板 LRU 渲染隔离（`chat/renderer/composables/useRecentSessions.ts`、`ChatRegion.vue`）**
   - 维护按使用顺序排列的最近会话列表，上限 `RECENT_SESSION_LIMIT = 10`；已挂载的最近会话切回时免销毁重建卡顿，草稿态切为真实会话后即时移除草稿挂载，超过上限从队尾淘汰以控制渲染进程内存占用。
2. **`Message / Step / Event` 渲染逻辑彻底统一（`chat/renderer/utils/turnSteps.ts`、`SessionConversationPanel.vue`）**
   - 统一 `Message → Step → Event` 解析与渲染口径，使对话区时间线与观测区会话轨迹 100% 同构，并与云版 2.0 步骤模型对齐，降低跨端对照与维护成本。
3. **Shell 权限拦截的写操作意图精细识别（`harness/worker/tool/shellPolicy.ts`）**
   - 将粗粒度路径字符串匹配重写为带命令语义的纯函数分析：区分 `WRITE_OPERAND_COMMANDS`（`rm/mkdir/touch/chmod/tee` 等）、`WRITE_DEST_COMMANDS`（`cp/mv/ln/rsync` 仅校验末位目标参数）、`IN_PLACE_COMMANDS`（`sed/perl/ruby -i`）、重定向 `>` 目标与 `--output` 等长参数；过滤 `/dev/null` 等无害设备与 `df /` 等裸卷根目录，大幅降低只读排查命令触发的 HITL 审批打扰。
4. **工作区与工程打包体验打磨（`47eeebed`、`44ff4a77`、`00a8775b`）**
   - 支持在会话工作区手动删除文件；优化搜索弹窗布局与命中片段 Tooltip；更新 `electron-builder.yml` 排除 Windows 调试符号与冗余嵌套依赖以进一步缩减安装包体积。

---

## 四、v2.0.1-SNAPSHOT 演进落地状态与后续 Roadmap

根据 `doc/XXL-AI官方文档.md`、`upstream/master` 最新代码及此前 `v1.9.1 Release Notes[ING]` / `TODO LIST` 核查结果，各规划项最新状态如下：

| 类别 | 规划需求 | 当前代码核查状态 |
|---|---|---|
| **v1.9.0 已落地** | **输入框会话队列**（进行中会话新输入自动排队，上轮结束后自动续发） | **已完成**：已在 v1.9.0（`9e630b70`）通过 `chat/renderer/store/queue.ts` 落地 |
| **v2.0.0 已落地** | **本地知识库**（多格式离线解析、Embedding 入库、Agent `kb_ids` 绑定与检索事件） | **已完成**：已在 v2.0.0（`64fec6f0` / `04c681db`）落地 `plugin/knowledge` |
| **v2.0.0 已落地** | **聊天区步骤与云版渲染对齐**（统一 `Message/Step/Event` 模型） | **已完成**：已在 v2.0.0（`927e9bd1`）完成桌面端与云版双端同构收口 |
| **v2.0.1 已落地** | **Bot 功能（Personal Agent）**（独立身份、长期记忆、任务委派与监督，新增 `desk_bot / desk_bot_message / desk_bot_task`） | **已完成**：已在 `35f50bfa` 落地完整 `modules/bot` 与 `bot/worker/entry.ts` |
| **v1.9.1 [ING]** | **应用中心统一契约（`app.manifest`）与动态外部应用加载**（安装目录动态扫描与宿主路由/i18n 自动注册） | **未完成**：当前 `appCenter` 仍使用 `appCenter/shared/registry.ts` 静态注册表挂载 `note` 与 `toolbox` |
| **v1.9.1 [ING]** | **长程任务独立 Goal 运行模式**（单会话原生 Goal Loop，区别于 Bot 的多会话监督） | **部分演进**：长程目标拆分与验收已在 `modules/bot` 闭环，普通会话 `SessionRunMode`（`harness/shared/session.ts`）仍按 `chat` 运行 |
| **TODO** | **Bot 桌面悬浮窗机器人**、**云本结合（Desk 复用云端 SaaS 能力）**、**SKILL 多版本管理**、**多模态输入/生图/生视频**、**扫描版 PDF OCR** | **待启动** |

---

## 五、架构演进特征与技术权衡（Trade-off 与风险视角）

从近期 97 次提交的演进轨迹可以看出，许雪丽在 `xxl-ai-desk` 上执行了非常清晰的「先做全功能验证 → 收口架构边界与数据模型 → 再向上叠加知识库与 Bot 自治闭环」的工程策略，其中存在以下关键权衡（Trade-off）与需关注的隐形边界：

1. **Harness 9 组件收口 vs 跨模块编排成本**
   - **收益**：彻底消除了 `chat`、`schedule`、`plugin` 多头操作运行时状态导致的并发竞态和状态漂移，Worker 进程不碰 DB 的设计使异常崩溃隔离极好。
   - **代价/约束**：`src/main/harnessWiring.ts` 组合根承担了较多跨模块能力桥接，后续新增需要调用 DB 或系统能力的运行时特征时，必须严格遵守「主进程装配注入、Worker 纯执行」的接口契约，不可图省事在 Worker 侧直连数据源。
2. **SQLite「校验 + 备份重建 + 供应商回迁」vs 增量 DDL 迁移脚本**
   - **收益**：`common/main/db/index.ts` 通过内存库结构比对兜底，彻底消灭了字段变更引发的升级白屏；`src/main/db.ts` 在重建后自动调用 `syncProvidersFromBackup` 回迁供应商、模型与 API Key（实测可 9/9 完整保住智谱 GLM 等已配密钥）。
   - **代价/潜在风险**：`v1.9.0` 重构三表、`v2.0.0` 新增知识库表及 `desk_agent.kb_ids`、`v2.0.1` 新增 Bot 三表后，仍会触发旧库备份与新库重建；由于缺少版本号驱动的 `ALTER TABLE` 增量迁移，**历史会话、消息、记忆、自定义 Agent、知识库与 Bot 任务均不会自动迁入新库**（仅留存在 `xxl-ai-desk-backup-*.sqlite` 中），在用户长期沉淀个人知识库与 Bot 记忆前这是最急需补齐的底座短板。
3. **会话级信任放行（`sessionTrusted`）vs 细粒度权限控制**
   - **收益**：合并多次越界审批（`709537e5`）配合「本会话允许」显著降低了连续文件写入的交互疲劳。
   - **风险盲区**：当前 `sessionTrusted` 在 `workspace-write` 模式下属于会话级全量放行（虽保留 `~/.ssh` 等敏感路径兜底拦截），若在同一会话中先允许写入某个安全目录，后续模型向其他非项目目录写入也将免批通过，需在后续迭代中收敛为「目录 + 动作」粒度（`SKILL.md` 中亦已注明此演进项）。
4. **本地定时任务强依赖进程存活**
   - **收益**：`croner` + 单链巡检 + 过期策略 + `powerSaveBlocker` 已经覆盖了桌面端绝大部分休眠/错过场景，无需任何外部调度中心。
   - **边界**：Electron 合盖睡眠、系统强杀或退出桌面端后仍无法触发，属于桌面端物理边界；需重度依赖 7×24 小时无人值守的任务，仍需向云版调度能力迁移或结合云本混合架构。
5. **三表统一观测（去除独立 Trace 表）vs 单库体积膨胀治理**
   - **收益**：`v1.9.0` 移除 `desk_llm_trace` 后，会话区时间线、状态指标投影与观测面板共享 `desk_message_event` 与 `buildMessageSteps`，彻底消除了双写不一致与两套事件解析代码。
   - **代价/潜在风险**：`llm_data.response` 与 `tool_data` 承担历史重建职责而不可清理，长期重度使用会导致单 SQLite 文件体积持续增长；当前依赖 `eventService.ts` 按保留期清理 `llm_data.request` 缓解，后续仍需考虑历史会话归档或冷数据压缩清理策略。
6. **Bot 监督/执行解耦 vs Token 放大与弱模型 JSON 脆弱性**
   - **收益**：Plan/Review 无工具纯决策 + Delegation 复用标准 Harness 会话，加上 `BOT_MAX_STEPS` / `BOT_MAX_STEP_ATTEMPTS` / `BOT_MAX_REPLANS` / `BOT_MAX_PROGRESS_FAILURES` 多重硬熔断，安全性与架构复用度极高。
   - **代价/边界**：多步任务会叠加「规划 + 执行轮次 + 验收 + 重试/重规划 + 总结」，Token 消耗成倍放大；`decision.ts` 依赖纯文本解析 JSON，小模型/指令遵循较弱的模型更易触发解析失败；周期巡检强依赖客户端进程保持运行。
7. **SQLite 零外置中间件本地 RAG vs 规模天花板、Embedding 外依与无内置 OCR**
   - **收益**：无需用户额外维护 Milvus/Docker/Python OCR 运行时即可开箱启用多格式本地知识库；对扫描版 PDF 以 `{ ocr: 'reject' }` 显式报出缺失文本层的页码，避免静默漏召回。
   - **代价/边界**：① `retrievalService.ts` 每次查询将同维度分片全量读入主进程内存做暴力余弦计算（无 ANN 索引、无 BM25 词法混合），数万级以上分片会拖慢主进程事件循环；② 安装包不内置向量模型，向量化仍需联网调用云端 `/embeddings` 或自备本地 Ollama；③ `embedding_dim` 无法拦截“同维度不同模型系列”混用导致的语义失真；④ 混合 PDF 只要含部分纯图片页会被 `anydoc` 整份拒收。
8. **Shell 静态写意图解析 vs 间接执行与动态展开盲区**
   - **收益**：`shellPolicy.ts` 按命令语义区分读写操作数后，大幅减少 `ls/cat/git status/df /` 等日常排查对用户的 HITL 弹窗打扰。
   - **边界**：如源码注释所明示，环境变量/命令替换（`$VAR`、`$(...)`）以及 `python -c`、`node -e` 等脚本内嵌写盘不在静态路径解析范围内，其定位是「防模型常规误操作、降审批噪音」，而非对抗恶意注入的硬安全边界。

---

## 六、附录：近期关键提交记录索引（2026-11-14 ~ 2026-12-14）

| Commit | 日期 | 归属需求域 | 核心摘要 |
|---|---|---|---|
| `c125fa36` | 2026-12-14 | 版本基线 | 升级 `xxl-ai-desk` 版本至 `2.0.1-SNAPSHOT` |
| `35f50bfa` | 2026-12-13 | Bot 助理 | 新增 `modules/bot`（`desk_bot*` 三表、独立 Worker、规划/验收决策、委派子会话与周期巡检防死循环熔断） |
| `00a8775b` | 2026-12-13 | 发布工程 | 更新 `electron-builder.yml` 排除 Windows 调试符号与冗余嵌套依赖 |
| `44ff4a77` | 2026-12-13 | UI/搜索体验 | 增强命中片段 Tooltip 展示与搜索弹窗布局优化 |
| `04c681db` / `64fec6f0` | 2026-12-13 | 本地知识库 | 新增 `plugin/knowledge`（`@firecrawl/anydoc` 解析、SQLite 向量存储、`desk_agent.kb_ids` 绑定与 `rag` 检索事件） |
| `c0c81cc2` | 2026-12-13 | 版本基线 | 升级至 `v2.0.0` 并完善知识库相关文档 |
| `f4761aee`~`cfb8b2b6` | 2026-12-13 | 性能与会话隔离 | 新增 `useRecentSessions.ts`（上限 10）实现会话区与工具面板渲染隔离及 LRU 内存控制 |
| `47eeebed` | 2026-12-12 | 工作区文件 | 支持在会话工作区手动删除文件 |
| `927e9bd1` | 2026-12-12 | 步骤模型统一 | 会话步骤模型统一为 `Message/Step/Event`，收口对话过程与轨迹渲染逻辑 |
| `ca16ebe5` | 2026-12-12 | 权限拦截优化 | 增强 `shellPolicy.ts` 写操作意图识别，降低人工介入频率 |
| `4b8a9ba4` | 2026-12-06 | 版本基线 | 升级 `xxl-ai-desk` 版本至 `1.9.1-SNAPSHOT` |
| `e6968b74` / `5dfce739` | 2026-12-06 | Harness/错误处理 | 新增 `retry` 过程事件、连续 5 次/间隔 3s 重试循环，Pi 模型请求默认超时统一收口为 2min |
| `1601ee17` | 2026-12-06 | 工程规范 | 更新 `xxl-ai-desk/SKILL.md` 明确三进程边界、会话模型与项目目录规范 |
| `5f008796` / `ab683faa` / `050e0c20` | 2026-12-06 | 会话文件 | 扩展上传类型覆盖音视频、文件错误文案国际化、支持工作区图文视频预览与 Excel/TXT 卡片下载 |
| `cdba4663` / `c5fa70a1` / `29b9c3e3` | 2026-12-06 | 会话文件 | 落地会话文件上传至 `<project>/tmp`、统一 `FileCard` 与 Markdown 交付卡片渲染、另存为下载 |
| `1f61899d` | 2026-12-06 | 体验/架构收敛 | 修复步骤内容误入正文、运行耗时改为从 1 秒起算、调度状态统一 `skipped`、`provider.ts` 单一来源 |
| `6281b88f` / `cbffd1ae` | 2026-12-06 | 人机交互 | 新增 `ApprovalPanel` / `QuestionPanel` 替换旧面板，交互结果状态归一化 |
| `b86d721e` / `c1bc86e1` | 2026-12-06 | 版本基线 | 升级 `xxl-ai-desk` 版本至 `1.9.0` |
| `b3d1dc70` | 2026-12-06 | 定时任务 | 增强 `inspection.ts` 看护与 `scheduler.ts` 异常处理 |
| `83ec0da8` / `c15a6376` | 2026-12-06 | 会话模型/观测 | 重构 `Session / Message / Event` 三表模型与实时指标投影；移除 `desk_llm_trace` 收敛观测双 Tab；移除 `general` 工具组；升级依赖 |
| `01a3b188` | 2026-12-05 | 定时任务/会话模型 | 重构任务与会话属性为 `resourcePermission` / `runMode` / `collaborationMode` |
| `0a549383` / `9e630b70` | 2026-12-05 | 定时任务/记忆/队列 | 修复重启后过期策略偶发失效与非法配置日志缺失；同步落地独立 `plugin/memory`（`desk_memory`）与会话发送队列 |
| `a1e32d75` | 2026-12-05 | 主题/Harness | 优化极简灰及全部预设主题色值名称一致性；修复连续 5 次异常终止判定 |
| `a81fbdb9` | 2026-12-05 | 应用中心（笔记） | 笔记编辑器支持状态记录前进/后退，参照 MarkText 丰富完善多套编辑器主题 |
| `adaae46c` | 2026-11-29 | 版本基线 | 升级 `xxl-ai-desk` 版本至 `1.8.1-SNAPSHOT` |
| `3c6e932c` | 2026-11-29 | 对话持久化 | 桌面端会话消息删除改为按轮次收敛，同步清理摘要与上下文分项 |
| `d6b7214d` / `9a9380bb` | 2026-11-29 | SKILL 导入 | 新增 `SkillImportResultDialog.vue` 结构化导入结果弹窗与提示词规范 |
| `597bae1a` | 2026-11-29 | 浏览器工具 | 新增 `browserStage.ts` 截图舞台，修复非前台窗口 `<webview>` 截图失败 |
| `a6b623ee` / `7342427d` | 2026-11-29 | 应用中心 | 新增「工具箱（Toolbox）」内置应用（6 款本地工具）并重构应用卡片 |
| `db16322a` | 2026-11-29 | UI 规范化 | 统一多模块通用标签与错误提示文案 |
| `462e2e18` | 2026-11-29 | UI 规范化 | 全局以无延迟 `DeskTooltip` 替换 `el-tooltip` |
| `1f99df7a` | 2026-11-29 | Harness 提示词 | 增强系统提示词中工具使用、人机交互与权限边界的多语言描述 |
| `8c040d62` | 2026-11-29 | 项目记忆/工程 | 扩展中心新增「项目记忆」独立管理（`plugin/project`）与前后端依赖升级 |
| `242f6a7f` | 2026-11-29 | 调度/供应商 | 调度新增过期策略（`triggerExpiredPolicy`）与字段分层；预置 9 家模型供应商 |
| `827fedba` | 2026-11-29 | 发布工程 | 优化 `electron-builder.yml` 排除规则，大幅精简跨平台安装包体积 |
| `0a893b4f` | 2026-11-29 | 观测/Harness/重构 | 观测面板新增「会话信息」Tab；隐藏输入框人机模式开关；Harness 9 组件标准化；模块「分组→领域」两级重构 |
| `454c9083` / `dac2afad` | 2026-11-23 | 定时任务 | 调度器全面升级为 `croner` 库并重构调度规则 |
| `c8ec2a25` | 2026-11-22 | 会话/调度 | 重构会话状态展示与调度逻辑优化 |
| `c3260ed2` | 2026-11-22 | Harness/会话模型 | Harness 模块独立；会话 5 大属性标准化；定时会话固定关闭人机模式；模块职责解耦 |
| `b607db94` | 2026-11-22 | 会话交互 | 单轮多步骤内容支持点击展开并自动折叠其他步骤 |
| `607a79cc` | 2026-11-22 | Harness 提示词 | 系统提示词结构化生成工具初版落地 |
| `a68342aa`~`72a8fd66` | 2026-11-16 | 定时任务 | 增强调度运行日志、可配置巡检间隔与前端 UI 完善 |
| `722c24fb` / `59b7d8a3` / `a129044b` | 2026-11-15 | 定时任务 | 定时任务模块核心落地（任务 CRUD、日志表、IPC、定时会话触发） |
| `7a93e4ef` | 2026-11-15 | 对话持久化 | 用户提问即时落库、每 3 秒草稿落库、按轮次快照幂等重写与断点恢复 |
| `709537e5` | 2026-11-15 | 安全/体验 | 合并多次越界权限拦截为单张卡片；适配多宽高显示器 |
| `dcdf585f` | 2026-11-15 | 会话交互 | 模型思考期间新增思考内容跑马灯展示 |
| `a1847d11` / `0185ee65` | 2026-11-15 | 浏览器工具 | 新增鼠标/输入交互工具并实现操作动作与状态实时可视化 |
| `f9756a6a` / `20a24fc2` | 2026-11-15 | 个性化 | 支持应用名称、Slogan、Logo、会话背景图及不透明度自定义 |
| `c5a8e53d` | 2026-11-14 | 数据存储 | 启动期 SQLite 结构校验与自动备份重建兜底，解决升级白屏 |
| `f694c772` / `93a4ffe8` | 2026-11-14 | 工具/会话/安全 | 浏览器与文件工具栏及快捷键丰富；模式/模型切换下轮生效；终端过滤 `/dev/null` 等无害路径 |
| `3e280618`~`e4b663a1` | 2026-11-14 | 笔记/文件/目录 | 隐藏根目录、笔记拖拽与折叠、复制与校验、Mermaid 支持、滚动联动、选区字数状态栏、主题对比度优化与默认项目初始化（`c7e45a3d`） |
