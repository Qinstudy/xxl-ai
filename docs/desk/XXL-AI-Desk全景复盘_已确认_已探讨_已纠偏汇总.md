# XXL-AI-Desk 全景复盘汇总：已确认、已探讨与人机双向纠偏全景透视

> **复盘背景与跨对话索引**：
> 本文参照云版复盘文档 [XXL-AI全景复盘_已确认_已探讨_已纠偏汇总.md](../ref/XXL-AI全景复盘_已确认_已探讨_已纠偏汇总.md) 的三维度结构，深度穿透并系统整合了 `xxl-ai-desk`（`v1.2 / v1.5 → v1.8.1 / v1.9.1 → v2.0.1 → v2.1.1-SNAPSHOT`，基准提交 `14a870dd`）全周期 **12 段核心实战对话** 与已沉淀文档：
> - **架构初探与竞品/端云对比**：[桌面端初探与四代架构对比](conversation://fe40ca05-f2af-45ea-8812-5c7394e7537f) · [插件体系设计与实操](conversation://e57ff46b-20b2-465d-8526-54de61c70ab2) · [Desk vs Pi 对比与演进大纲](conversation://9f2a8155-2000-41d9-b9f6-b05aef67b6e4)
> - **双端显微对比、Harness 9 组件与排错**：[v1.8.1 需求梳理与测试大纲](conversation://b99a170d-2114-404a-82ba-aff6b42c6bae) · [Harness 9/9 深挖与 v2.0.1 迭代](conversation://f3e271be-3236-4750-bcd2-14835e341b9e) · [`npm run dev` 编译排障](conversation://349aee41-c9db-49c3-ae8c-9c4b9a509e01)
> - **长期记忆排障与上游 PR #15**：[Memory 故障初查修复](conversation://78a98252-3896-42f7-add2-4dc53dd7926c) · [`master` 沙箱复现与 PR #15 提交](conversation://ed4cc7fa-118e-4b0b-bee0-a7c69cb79425)
> - **v2.1.1 升级、CDP 双期验收与文档定稿**：[升级与双期 E2E 验收](conversation://860c1862-9856-4234-8819-2f0db9412a8d) · [无 Computer Use 原理](conversation://99e2dbdc-fb6a-4134-b706-7795fa8eb3d3) · [Bot vs 多 Agent](conversation://36715443-45c5-4021-984a-257e0d661dc6) · [Skill/RAG 位置与 `master` 对照](conversation://a0105910-d7a4-4a48-b836-7de1156c01a3) · [需求与架构文档定稿](conversation://f45fa6b9-5f62-49c8-840e-dd1f3ed55599)
>
> **关联已落盘核心资产**：
> - [XXL-AI-Desk需求分析文档.md](./XXL-AI-Desk需求分析文档.md) · [XXL-AI-Desk架构设计文档.md](./XXL-AI-Desk架构设计文档.md)
> - [XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md) · [XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)
> - [XXL-AI-Desk对比差异学习与实践手册-v2.0.md](../ref/XXL-AI-Desk对比差异学习与实践手册-v2.0.md) · [XXL-AI-Desk桌面端近期需求与实现梳理文档-v1.8.1.md](../ref/XXL-AI-Desk桌面端近期需求与实现梳理文档-v1.8.1.md)
>
> 全文按照 **【已确认的】**、**【已探讨的】** 与 **【已纠偏的（AI 纠偏用户 vs 用户反向纠偏 AI）】** 三大维度进行全景式结构化归纳。

---

## 模块一：【已确认的】（Confirmed Facts & Architectural Pillars）

经过源码审计、沙箱实测、文档修订与上游 PR 闭环，**100% 确立的 12 大 Desk 技术真相与工程基石**：

### 1. 端云定位边界：Local-First、零外部服务、与云版彻底解耦
* **确立事实**：Desk 与云版（`xxl-ai-api` + `xxl-ai-ui`）是平行双轨、零运行时依赖，不连 MySQL / Redis / Milvus，无登录与多租户菜单体系。
* **确立事实**：全部业务状态集中存在本机单文件 SQLite（19 张表，`better-sqlite3` + Drizzle），供应商 `api_key` 以 `Base64(UTF-8)` 存储（区别于云版 MySQL 明文）；本地项目磁盘目录仅保留代码文件，不存放对话数据库。

### 2. 三进程隔离 + 三类 `utilityProcess` Worker 拓扑
* **确立事实**：`Renderer`（Vue3 沙箱，无 Node/FS/DB 权限，仅经 Preload `window.desk` 白名单 IPC 调用）→ `Main`（唯一 `getDb()` 出口 + 显式组合根装配）→ `utilityProcess`（Worker 禁止碰库）。
* **确立事实**：运行三类独立 Worker —— `Harness Worker`（承载 Pi Agent 及共享 Pi 模型适配 `harness/worker/model/{build,invoke}.ts`）、`Bot Worker`、`Translate Worker`；后两者按需懒启动，**只复用 Harness 模型适配，不复制实现、不属 Harness 9 组件**。

### 3. 目录与模块硬约束：两级分组 + Harness 9 组件红线
* **确立事实**：`src/modules/` 严格两级结构 —— **5 个独立域**（`common / platform / chat / harness / schedule`）+ **4 大分组**（`plugin / appCenter / toolPanel / settings`），禁止三级嵌套与第 5 分组。
* **确立事实**：所有手动对话、定时任务、Bot 委派全部经由 `modules/harness` 唯一执行入口，内部固定收口 **9 组件**（`Loop / Content / Session / Tool / Runtime / Model / Memory / Mcp / Skill`），禁止新增第 10 组件。

### 4. 统一会话三表模型与零冗余 `Step` 视图
* **确立事实**：彻底废弃独立 `desk_llm_trace` 表，收敛为 **`desk_session` / `desk_message` / `desk_message_event`** 三表（与云版同构）；不建 `desk_step` 表，前端按 `step_no` 聚合 `1 Message → N Step → M StepItem`（1 `turn` = 1 次用户提问，内含多 `step`）。
* **确立事实**：首屏仅查正文、展开过程懒加载事件；`metricsService.ts` 实时差值投影指标至 `desk_session`；`llm_data.request` 仅开发者模式记录且 7 天过期清理（关闭开发者模式即刻清零历史请求体，保留响应与工具轨迹）。

### 5. 核心领域分工与单会话 1:1 强绑定
* **确立事实**：「**Agent 是能力，Session 是一次会话，Schedule 是触发时机，Bot 是承载独立身份与长期记忆、长期负责的主体**」。
* **确立事实**：普通会话创建时 1:1 强绑定单 `project_id` + 单 `agent_id` 且创建后不可修改；不支持单会话多 Agent，多 Agent 协作统一由 Bot 按 `projectId` 路由锚点跨会话委派并逐关验收。

### 6. 工具极简收敛、SKILL 两段披露与本地 RAG 主进程预检索
* **确立事实**：`v2.1.1` 内置工具由 25 个收敛为 **3 组开关**（`fileTerminal`：`read / write / edit / bash`、`browser`：`browser_open / browser_read / browser_operate`、`interaction`：`ask_user`），降低 Tools Schema Token 占用。
* **确立事实**：SKILL 采用「SystemPrompt 轻量目录 + 单一通用读取工具 `read_skill`（上限 15 万字符）」两段式渐进披露，`skills/` 目录为权威源，不镜像入「扩展中心 → 内置工具」。
* **确立事实**：本地 RAG 基于 `@firecrawl/anydoc` 纯文本解析（无 OCR，拒收扫描版 PDF）+ SQLite `Float32 BLOB` 主进程余弦相似度检索；**`search_knowledge` 不是注册给模型的工具**，而是主进程预检索后拼入本轮 `UserMessage` 头部（提问前，保护前缀 KV Cache）并合成的 `toolSource='rag'` 观测事件。

### 7. 「管家模型」安全体系与 `autonomous` 无人值守前置拦截
* **确立事实**：区别于云版「监狱模型」，Desk 采用「管家模型」：三档权限（`read-only` / `workspace-write` / `full-access`）+ `guardPath(s)` 路径沙箱（`canonicalize` 防软链逃逸 + `protectedRoots()` 对系统目录与 `~/.ssh` / `~/.aws` / `~/.kube` 等即使 `full-access` 也硬拒绝）+ `shellPolicy`（硬拦 8 类危险命令 + `findOutsideWriteTargets` 只拦越界写入、放行全局读，合并单次审批）。
* **确立事实**：手动会话触发越界审批 / `ask_user` 时，Worker 用 Node 异步 `Promise` 挂起（零 OS 线程占用），会话切为 `waiting-confirm`；定时任务与 Bot 委派强制走 `autonomous`，主进程 `openInteraction` 在推 UI 与切状态前同步拦截结算（越界返回 `declined`、`ask_user` 返回 `autonomous`），**永不弹窗、永不进入 `waiting-confirm`**。

### 8. 浏览器工具与 Git 面板的零重依赖实现
* **确立事实**：AI 浏览器不打包 Playwright，而是用 Electron `<webview>` + **Worker → Main → Renderer → Main → Worker** 三进程反向异步 RPC 桥与虚拟光标人机共视。
* **确立事实**：Git 面板零第三方 Git / Diff 库依赖，采用 `execFile('git')` + `GIT_OPTIONAL_LOCKS=0` + `fs.watch` + 纯 Vue3 手写单栏 Unified Diff。

### 9. SQLite 零迁移备份重建与超 256MB 增量空间回收
* **确立事实**：冷启动通过内存库执行 DDL 对比磁盘结构，不兼容时不执行 `ALTER TABLE`，而是自动备份旧库、删库重建空库并自动回填供应商表（`syncProvidersFromBackup`）。
* **确立事实**：主库超过 `256MB` 时在启动与删会话后调用 `PRAGMA incremental_vacuum` 回收已删数据释放的 `freelist` 空闲页（辅以 `journal_size_limit = 32MB` 封顶 WAL），不删除有效数据。

### 10. 长期记忆 `3000 tokens` 截断与 `pi-ai` 思考参数兼容根因实证及上游 PR #15
* **确立事实**：OpenAI 兼容推理模型（如智谱 `glm-5.3-flash`）的 `max_tokens` 为 **`reasoning_content + content` 共享总预算**；后台硬编码 `maxTokens: 3000` 在长对话压缩时被思考吃光触发 `stopReason: "length"` 空正文，且原代码未校验终态直接吞错报「模型未返回记忆内容」。
* **确立事实**：`pi-ai` 1.10.0 的 `openai-completions` 适配器在 `zai / qwen / qwen-chat-template / together` 分支忽略 `thinkingLevelMap.off = null`，且 `clampThinkingLevel` 会把显式 `reasoning: 'off'` 向上夹取为开启思考，导致始终思考模型报 `400 (code 1210)`。
* **确立事实**：已基于纯净分支 `fix/desk-memory-reasoning-truncation`（`635131d4`）完成 10 文件最小修复、隔离沙箱双场景实测并通过合规审计，正式向上游提交 **[PR #15](https://github.com/xuxueli/xxl-ai/pull/15)**。

### 11. Electron CDP 零污染自动化验收体系与 Skill 沉淀
* **确立事实**：虽无 OS 级 Computer Use，但通过 Electron `--remote-debugging-port=9333` + Python Playwright CDP + `window.desk` IPC + 独立沙箱 SQLite 穿透校验，可覆盖 90%+ 桌面端链路（除 OS 原生文件弹窗与顶栏原生拖拽外）。
* **确立事实**：在 `2.1.1-SNAPSHOT` 完成三轮零污染自动化验收 —— 一期 Run #1（22/22）、Run #2 干净复测（22/22 一次全通）、二期深度验收（18/18 全通，Console 0 error/0 warning），并将整套五步 SOP 与避坑清单沉淀为全局技能 `electron-desk-e2e-acceptance`。

### 12. 需求/架构文档基线定稿与分支协作规约
* **确立事实**：采用 `git rebase --onto master` 将历史文档分支平移至 `v2.1.1-SNAPSHOT`，保持 `master` 为 `upstream/master` 纯净镜像；定稿 [需求分析文档](./XXL-AI-Desk需求分析文档.md) 与 [架构设计文档](./XXL-AI-Desk架构设计文档.md)（确立十大架构不变式与 6 篇模块级详设拆分规划）。

---

## 模块二：【已探讨的】（Explored Concepts, Trade-offs & Backlog）

双方已做深入原理推导与双向权衡，但尚未改动源码、属于 **中长期架构演进 / 详设承接 / 待办优化** 的 **9 大议题**：

### 1. Bot（应用层持久化总控）vs 经典多 Agent（运行时嵌套 SubAgent）
* **探讨结论**：Bot 是 Control Plane（落库任务状态机 + 跨项目会话复用 + 独立验收裁判）；经典 SubAgent 是 Execution Plane（运行时嵌套 `Agent-as-a-Tool` 或并行分片）。若未来在 Desk 补只读 SubAgent，须按 Worker 禁碰库铁律二选一：经 `protocol.ts` 由主进程建子会话，或做成无独立表的内存态调研工具。

### 2. RAG 预检索的合理性与向 Agentic RAG / 门控演进
* **探讨结论**：本轮 `UserMessage` 内部「参考资料在前、用户问题在后」兼顾前缀 KV Cache、因果注意力与防中间迷失，完全合理；但存在两项可优化点：① 当前绑库即每轮必查（实测 8/8 轮均触发 `embedding-3`，含 `read_skill / calculator / CRON_OK`，记为 `TODO-03`）；② 拼接处 `${knowledgeContext}\n\n${text}` 缺少类似云版的 `## 用户问题` 或 `</knowledge>` 显式闭合边界。

### 3. 长期记忆与摘要 2000 字符硬截断（尾部腰斩）治理
* **探讨结论**：证实云端与桌面端同源执行 `.slice(0, 2000)`，实测已在 `1,999` 字处拦腰截断半句话；探讨了「软目标收紧至 1500~1800 字 + 硬上限放宽至 3000 字 + 超限时按 `\n` 整条边界回退截断 + 防滚动合并长度锚定膨胀」的组合方案（且须同步改齐 4 处截断位）。

### 4. Pi SDK 原生能力边界与 MCP 冷启动 KV Cache 权衡
* **探讨结论**：对照 `@earendil-works/pi-*` 源码，权衡了 `beforeToolCall / afterToolCall` 统一收口权限与 MCP 输出裁剪、`agent.continue()` 替代外层重试、放开 `readOnlyHint` 只读 MCP 并行执行，以及 MCP 冷启动 `withinBudget(2000ms)` 引发的「首轮盲区 + 第 2 轮工具列表变动导致 KV Cache 重算税」（探讨前置预热 vs `search_tools` 动态工具检索）。

### 5. 会话渲染多实例 LRU（上限 10）的端侧分治取舍
* **探讨结论**：分析 36 文件改动的复杂度与内存成本后，确立分端决策 —— **桌面端值得做**（终端/浏览器/编辑器重建昂贵，后续可补「运行中会话免淘汰」+「WebView/Terminal 单独小上限保活」）；**云端 Web 版不应盲目照搬多实例 DOM 保活**，采用数据层缓存 + 虚拟滚动性价比更高。

### 6. 端云双向借鉴与可选轻量同步（PAT 拉取）
* **探讨结论**：逐项核验云版 ↔ Desk 10 条借鉴点，明确 4 条可直接复用（如 `RagTextSplitter` 纯函数算法 + 阈值、增量摘要反哺云版等），否决直接照搬云版全盘 CRC32 扫描到万级文件桌面工程（应改用 `git write-tree` / `afterToolCall`）；探讨了在不引入 Desk 登录页前提下，未来通过「云端生成 PAT 凭据 → Desk 单向拉取供应商/模板配置」实现可选元数据同步。

### 7. 架构文档收敛的 5 项源码偏差（`ARCH-01` ~ `ARCH-05`）
已挂接至后续 6 篇模块级详设中承接修正（详见 [架构设计文档 §5.2](./XXL-AI-Desk架构设计文档.md#L621-L632)）：
* `ARCH-01`：连续失败 5 次达上限时 Worker 发 `run-done`，主进程误将 `desk_session.status` 落成 `completed`（消息行已为 `error`）；
* `ARCH-02`：中止时主进程可能先瞬态写一次 `completed` 再于 `finally` 覆盖为 `aborted`；
* `ARCH-03`：SQLite 增量回收未覆盖删知识库/清请求体，且一次回收全部 `freelist` 缺分批限额；
* `ARCH-04`：`sessionTrusted` 授权粒度为会话全量越界放行偏粗、`bash` 静态解析无法防脚本动态绕过；
* `ARCH-05`：`autonomous` 仅事后在主进程拦截，未在装配层剔除 `ask_user` 并在提示词明示无人值守，导致可能空转 1 步。

### 8. `v2.1.1-SNAPSHOT` 双期 E2E 实测沉淀的 11 项待办（`TODO-01` ~ `TODO-11`）
详见 [XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)：
* **P1（4 项）**：输入框同名模型不显示供应商名易误选（`TODO-01`）；缺 API Key / 401 等确定性错误仍连续重试 5 次（`TODO-02`）；绑库后每轮无条件 RAG 预检索（`TODO-03`）；右侧浏览器未预挂载时首次 `browser_open` 报「WebView 未就绪」白耗 1 步（`TODO-04`）。
* **P2（7 项）**：Ollama 标签与右侧 5 Tab 轻微裁切（`TODO-05`）；停止按钮缺 `title / aria-label`（`TODO-06`）；Windows 活跃 PTY 关窗耗时 ~23s 且伴 `AttachConsole` 与摘要尾部报错噪音（`TODO-07`）；知识库 UI 编辑仅改 DB 未回写磁盘原文件（`TODO-08`）；`xxl-ai-sample` `calculator` 不清洗空格（`TODO-09`）；Windows `bash` 走 `cmd.exe` 执行 Unix 命令 stderr 中文乱码（`TODO-10`）；超短会话摘要失败、`readConfig()` 遇 UTF-8 BOM 静默回退、`fs:write` 仅支持绝对路径覆盖（`TODO-11`）。

### 9. 6 篇模块级详细设计文档拆分路线
已确认「先需求 → 再架构 → 按 6 模块拆详设」：统一会话模型与持久化、Harness 运行时与安全、多模态与扩展能力、定时任务调度、Bot 助理与监督、工具面板/应用中心与基建。

---

## 模块三：【已纠偏的】（Mutual Corrections & Breakthroughs）

全周期最具含金量的 **20 项人机双向纠偏**（AI 破除用户直觉盲区 10 项 + 用户现场/源码证伪 AI 假设 10 项）：

### 维度 A：AI 帮用户纠偏（破除直觉误区与概念混淆，10 项）

| # | 用户初始直觉 / 疑问 | 底层物理真相与源码纠偏 |
|---|---|---|
| **1** | Desk 是 TS 写后端、Vue 写前端，且与云端共享 MySQL？ | 前后端**全是 TS**，真正分界是 Electron 进程模型（Renderer / Main / Worker）；Desk 完全不用 MySQL，独立用本机单文件 SQLite，且 API Key 存 Base64 非明文。 |
| **2** | 手动把沙箱项目目录添加到日常 Desk，为何看不到测试对话？ | `desk_project` 只存 `(id, name, path)` 映射，所有会话、消息与观测轨迹均集中存在当前数据目录的 `xxl-ai-desk.sqlite`，不在项目文件夹内。 |
| **3** | Preload `invoke` 是转发给渲染进程？IPC 进程通信会不会很重？`sandbox: true` 会不会断掉 Preload？ | 方向相反，是**替渲染进程单向转发给主进程**；本机 Mojo IPC 单次 `0.1~1ms` 比本机 HTTP 还轻（流式另做 `40ms` 合批）；`sandbox: true` 保留 `contextBridge / ipcRenderer`，不会阻断 Preload，只禁 Preload 里的完整 Node 环境。 |
| **4** | `waiting-confirm` 审批挂起时会占 OS 线程且保持大模型连接？多会话会互锁？ | Worker 靠 Node 异步 `Promise` 挂起，**零 OS 线程占用**；此时上一步 LLM 请求已断开，用户点击后再发下一步；执行槽 `pendingRuns` 是**会话级（`sessionId`）**，同项目多会话互不阻塞。 |
| **5** | 单会话能同时绑多个 Agent？Bot 拆任务能自由选任意 Agent？ | 单会话 1:1 强绑定单 Project + 单 Agent 且不可修改；Bot 计划与工具入参只有 `projectId` 无 `agentId`，按配置期「1 项目 ↔ 1 Agent」间接跨项目委派。 |
| **6** | Skill 是每个技能注册一个 Tool？RAG 的 `search_knowledge` 也是注册给模型的内置工具？ | Skill 仅注册 **1 个通用只读工具 `read_skill`** 做两段渐进披露；**`search_knowledge` 根本不在模型 `tools` 里**，是主进程预检索后为复用事件表/UI 人为合成的观测事件。 |
| **7** | 云端或桌面端 RAG 支持扫描版 PDF（OCR）解析吗？ | 两端均**无 OCR**（云端仅 Tika/PDFBox，Desk 用 `@firecrawl/anydoc` 纯文本提取并明确拒收扫描版 PDF）。 |
| **8** | `npm run dev` 报错是 Vite 启动问题？二次启动直接退出是崩了？ | 报错实为 `npm install` 的 `postinstall` 重编 `node-pty` 缺 VS Spectre 缓解库（`MSB8040`）；二次启动退出码 `0` 是触发 Electron **单实例锁**（本机已有旧实例在跑）。 |
| **9** | 长期记忆系统提示词已限制 ≤2000 字，为何还会撞 `maxTokens: 3000`？ | 提示词只软约束正文，管不住深度思考；协议层 `max_tokens` 是「思考 + 正文」共享预算，`3000` 是作者面向非思考模型留的防跑飞熔断阀，推理模型思考一长即吃光触发 `length` 空正文。 |
| **10** | 升级官方代码或合入文档直接 merge 到 `master` / `upstream-1.8.1`？ | 保持 `master` 为 `upstream/master` 纯净镜像；未提交代码先切备份分支 + 打快照 Tag；过旧文档分支用 `git rebase --onto master` 平移，避免污染后续 PR。 |

---

### 维度 B：用户反向纠偏 AI & 现场/源码证伪 AI 假设（10 项硬核实证）

| # | AI 初始假设 / 漏洞 | 用户反向推动 / 现场抓包与最终纠偏 |
|---|---|---|
| **1** | **WorkBuddy 架构片面概括**：AI 称其 PC 端与网页端强联动、资产全上云 | **用户实测打脸**：指出 PC 端选本地目录对话时，`a.txt`、产物与对话均未上云、网页端不可见 → 纠偏为「云端公共库 + PC 端本地工作区」双轨混合架构。 |
| **2** | **OpenAI Codex 整合载体误判**：AI 推断 Codex 合并进了浏览器网页端 | **用户截图举证纠偏**：指出是下线独立 Codex 应用并合并进 **ChatGPT 桌面客户端** → 修正行业事实，并反证「Web + Desktop 双轨混合」是必然终局。 |
| **3** | **演进路线与双向借鉴“纸上谈兵”**：初稿存在参数失实与照搬隐患 | **用户连环追问“是否合理”**：逼出深度代码复核，抓出“指数级固定重试”自相矛盾（实为固定 3s）、`package.json (1.5.0)` vs `lock (1.4.0)` 漂移、无 DB 迁移、Checkpoint 漏 `bash`/MCP、不可照搬全盘 CRC32 遍历，以及未核实外部竞品口径。 |
| **4** | **升级 Desk 零迁移误判**：AI 在方案 3A 称旧库历史与配置“零迁移直接可用” | **用户升级后数据消失触发 AI 认错**：源码证实 `db/index.ts` 检测到 `desk_agent` 合并列 `tool_file_terminal` 不兼容，直接备份旧库并重建空库（仅回填供应商），随后按方案 B 从旧库备份无损迁回 5 张配置表。 |
| **5** | **E2E 测试大纲“模块平铺”**：初版草案按页面零散平铺、费 Token 且无闭环 | **用户提出“场景串联”重构**：改为单会话多轮定向短词串联 RAG/SKILL/MCP/内置工具/审批 + 应用中心/定时任务，跑通双期 22/22 + 18/18 验收并沉淀为可复用全局 Skill。 |
| **6** | **用旧分支下错误定论**：AI 在 `master-local-study`（v1.5）断言 Desk 无 Bot、无 RAG、25 个工具 | **用户纠正“使用 `master` 分支分析”**：切换 `2.1.1-SNAPSHOT` 复核后核心定调反转 —— Bot 已完整落地、工具收敛为 9 个、新增本地 RAG 与 `shellPolicy` 写意图精细拦截。 |
| **7** | **混淆自研扩展与上游原版**：AI 拿扩展类 `ObservableToolCallback` 解释许雪丽原版实现 | **用户精准识破**：指出该类是扩展实现的 → 立即回溯上游 `5c802364` 还原许雪丽 123 行 `ToolTraceCallback.java` 原貌，并产出「纯旁路观察者 vs 主动治理网关」深度对照。 |
| **8** | **记忆修复二次报错 + PR 进程边界违规**：首轮仅修 `maxTokens` 后换对话模型仍报 400；初版 PR 共享层引入了 `electron-log/main` | **用户实测与合规追问双推动**：深挖 `pi-ai` 源码抓出 `zai/qwen/together` 忽略 `off: null` 及 `clampThinkingLevel` 向上夹取两层底层 Bug；合规审计纠出 `invoke.ts` 违规耦合未初始化日志目录的 Bot/Translate Worker，修正后提交 PR #15。 |
| **9** | **需求/架构文档批注纠偏**：文档残留旧版本口径与易误导措辞 | **用户多轮逐行批注**：修正过时 `v1.5` 注记与“四类内置工具开关”（实为三类）；将“多 Agent 编排”校正为「单会话 1:1 + Bot 跨会话委派」；追问 `search_knowledge` 与 `autonomous` 顺带挖出 `ARCH-01 / 02 / 05` 源码瑕疵并补齐架构文档。 |
| **10** | **去迎合 / 防报喜不报忧 + 构建陷阱排雷**：初版分析单向拔高；E2E 初期误用 `dev` 残留旧构建产物 | **用户明令“不要迎合，要 Trade-off”**，确立冷峻双向权衡口径；同时在现场踩实 **`electron-vite dev` 不刷新 `out/renderer/index.html`** 陷阱（曾残留旧 `2.0.1` 页面）与 PowerShell 5.1 写入 `xxl-ai-desk-config.json` 带 UTF-8 BOM 导致 `readConfig` 静默回退坑。 |

---

## 总结：XXL-AI-Desk 全景沉淀总表

| 维度 | 数量 | 核心沉淀一句话收束 |
| :--- | :---: | :--- |
| **已确认的** | **12 大支柱** | Local-First 零依赖、三进程+三 Worker、两级目录 & Harness 9 组件、三表零冗余 `Step`、单会话 1:1 + Bot 委派、工具收敛/`read_skill`/预检索 RAG、管家安全模型 & `autonomous` 前置拦截、`<webview>` 反向桥 & 零依赖 Git、SQLite 零迁移重建与增量回收、思考模型 `maxTokens/pi-ai` 根因与 PR #15、CDP 沙箱验收 Skill、需求/架构基线定稿 |
| **已探讨的** | **9 大课题** | Bot vs SubAgent 边界、Agentic RAG 门控、2000 字硬截断治理、Pi 原生原语 & MCP 预热、LRU 分端取舍、端云 PAT 轻量同步、**5 项架构偏差（`ARCH-01~05`）**、**11 项 E2E 待办（`TODO-01~11`）**、6 篇详设拆分规划 |
| **已纠偏的** | **20 项双向排雷** | **AI 纠偏用户（10 项）**：TS/进程边界、SQLite 集中存库、Preload 方向与 IPC/沙箱、Promise 挂起粒度、单会话/Bot 路由、Skill/RAG 机制、无 OCR、Win 编译/单实例锁、3000 token 共享预算、纯净镜像分支。<br>**用户反向纠偏 AI（10 项）**：WorkBuddy 双轨、Codex 进桌面端、路线/CRC32 复核、升级重建丢数据认错、场景串联 E2E 大纲、切 `master` 结论反转、区分原版与扩展回调、`pi-ai` 深层 Bug & PR 日志边界、文档多轮批注挖出 `ARCH-05`、Trade-off 纪律与 `dev`/BOM 构建陷阱。 |
