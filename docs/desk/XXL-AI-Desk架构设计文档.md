# XXL-AI 桌面端（XXL-AI-Desk）系统架构设计文档

> **文档定位**：承接后续详细设计的**系统架构总纲（架构 + 关键契约骨架版）**——聚焦静态结构边界、核心动态运行流、标准端口与跨进程协议骨架、表级归属及架构不变式。**本文不含逐字段 DDL、逐个 IPC 参数定义与具体函数/组件实现**（均留待后续各模块详细设计文档展开）。
> **分析基准**：以当前工作区最新 `master`（同步上游 [`xuxueli/xxl-ai`](https://github.com/xuxueli/xxl-ai) **v2.1.1-SNAPSHOT**，基准提交 `14a870dd`）源码为准。
> **关联文档**：上位需求见 [XXL-AI-Desk需求分析文档.md](./XXL-AI-Desk需求分析文档.md)；详设进度见本文 `§5.3`；单元测试与缺陷台账见 [XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)；全场景测试大纲见 [XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md)。

### 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 文档提交 | 源码基准 |
|---|---|---|---|---|---|
| `v1.0` | `2026-12-22 18:58` | 新增 | 初版落地：系统架构总纲（5 张静态架构图 + 6 张端到端动态流 + 关键契约骨架 + 10 条架构不变式 + 5 项偏差锚点 `ARCH-01..05` + 6 篇详设拆分规划） | `2440678d` | `v2.1.1-SNAPSHOT (14a870dd)` |
| `v1.1` | `2026-12-25 11:20` | 同步 | 补齐标准化文档变更履历；更新 `§5.3` 详设落地状态与相对路径链接（`详设-01`、`详设-02` 标记已落地），补充单元测试与缺陷台账交叉引用 | `bd6af08e` | `v2.1.1-SNAPSHOT (14a870dd)` |
| `v1.2` | `2026-12-25 13:15` | 同步 | 同步 `§5.3` 中 `详设-01`、`详设-02` 最近更新时间至 `v1.1`（新增端到端实操举例章节） | `bd6af08e` | `v2.1.1-SNAPSHOT (14a870dd)` |
| `v1.3` | `2026-12-25 14:05` | 修订 | 核校源码与需求文档 v1.3 跨文档对齐：修正 SQLite 文件名（`xxl-ai-desk.sqlite`）、路径闸门读放行与技能库完全信任规则、长期记忆触发逻辑优先级、摘要上限与 RAG 本轮首次注入口径、API Key/MCP Base64 编解码口径、Bot 连续失败熔断与单会话 N:1 强绑定表述；同步 §5.3 详设版本至 `v1.2` | 本次修订 | `v2.1.1-SNAPSHOT (14a870dd)` |
| `v1.4` | `2026-12-25 14:40` | 同步 | 同步单测报告重命名链接为 `XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md`，并关联 `XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md` | 本次同步 | `v2.1.1-SNAPSHOT (14a870dd)` |
| `v1.5` | `2026-12-25 14:50` | 迁位 | 随 Desk 文档整体迁入 `docs/desk/` 目录并同步 `§5.3` 详设落位路径为 `docs/desk/detail/` | 本次同步 | `v2.1.1-SNAPSHOT (14a870dd)` |

---

## 一、架构总览与设计基石

XXL-AI-Desk 采用「**零外部服务依赖、Local-First、单机多进程隔离**」的桌面端架构。面对「本地文件/终端/浏览器直操」「多步长程 Agent 运行」「实时流式 UI」与「后台无人值守调度」四类并发诉求，系统确立了 **4 条核心架构基石**：

1. **三进程隔离与多 Worker 分治**：渲染进程（Renderer）零 Node 权限，仅通过 Preload 白名单访问能力；主进程（Main）专职做 IPC 网关、唯一 SQLite 出口与后台宿主，不跑 Agent；重计算与流式推理按域拆入 3 个独立 `utilityProcess`（Harness Worker / Bot Worker / Translate Worker），且 Pi 模型适配只保留单一共享出口。
2. **组合根依赖倒置**：业务模块（`chat / plugin/* / schedule / settings/*`）与运行内核（`harness`）禁止互相 import 内部实现；由组合根 `src/main/{index,db,ipc,harnessWiring}` 在启动期通过 `HarnessDataSource / HarnessSessionStore / HarnessEventSink` 三大端口完成装配。
3. **项目 Agent 执行唯一 Loop 与 Harness 9 组件收口**：手动对话、定时任务、Bot 委派项目执行全部复用 Harness 的 `runTurn` 唯一执行入口（Bot 自身对话/规划/验收与翻译应用则运行在各自独立轻量 Worker，仅复用 Harness Pi 模型适配出口）；配置保存只写库、不强杀在途审批，靠 `runtimeFingerprint` 指纹在下一轮按需重建 Agent。
4. **单一数据源与按需计算**：SQLite 仅存权威原始数据，不建冗余 `desk_step` 与 `desk_llm_trace` 表；`Step` 由渲染层按 `step_no` 实时聚合；首屏只查正文、展开过程懒加载事件；附件与多模态图片只存磁盘路径，发请求时按模型标签实时编码。

---

## 二、静态架构设计（5 张核心架构图）

### 2.1 图 1｜三进程与多 Worker 运行时拓扑架构图

```mermaid
flowchart TB
    subgraph EXT["外部依赖与本地环境"]
        LLM["大模型供应商 API (OpenAI 兼容协议)"]
        MCP_EXT["MCP 服务 (Streamable HTTP / 本地 stdio 子进程)"]
        FS["本机磁盘 (项目目录 / 三层数据目录 / 技能库)"]
    end

    subgraph REND["Renderer 渲染进程 (Vue 3 + Pinia, 无 Node/FS/DB 直连)"]
        R_CHAT["核心对话工作区 (LRU 面板 / 内存发送队列)"]
        R_PANEL["右侧统一工具面板 (文件 / Git / 终端 / 浏览器 WebView / 观测)"]
        R_EXT["扩展中心 / 定时任务 / 设置"]
        R_APPS["应用中心子应用 (笔记 / 工具箱 / 翻译 / Bot Dock)"]
    end

    subgraph PRE["Preload 预加载隔离层"]
        P_API["contextBridge 白名单 (window.desk / DeskApi)"]
    end

    subgraph MAIN["Main 主进程 (Electron Node 网关, 不执行 Agent)"]
        M_GATE["IPC 注册转发层 (modules/*/main/ipc.ts)"]
        M_DB["唯一 SQLite 出口 (better-sqlite3 + Drizzle)"]
        M_HOST["宿主与调度 (Schedule 巡检 / Bot 监督 / PTY / Watch / desk-file 协议)"]
        M_HARNESS["Harness Main 编排层 (loop / content / status / interaction / runtimeHost)"]
    end

    subgraph W1["Harness Worker (utilityProcess, 无 Electron/DB)"]
        HW_CORE["Agent Loop / 沙箱 / 工具装配 / MCP / SKILL / 摘要与记忆"]
        HW_MODEL["共享 Pi 模型适配出口 (worker/model/build & invoke)"]
    end

    subgraph W2["Bot Worker (utilityProcess, 懒启动)"]
        BW_CORE["Bot 对话 / 规划 / 验收 / 汇总 (独立 Loop 与协议)"]
    end

    subgraph W3["Translate Worker (utilityProcess, 懒启动)"]
        TW_CORE["单轮流式翻译 (独立 Loop 与协议, 零落库)"]
    end

    R_CHAT <-->|"IPC invoke / event"| P_API
    R_PANEL <-->|"IPC invoke / webview 控制"| P_API
    R_EXT <-->|"IPC invoke"| P_API
    R_APPS <-->|"IPC invoke / event"| P_API

    P_API <--> M_GATE
    M_GATE --> M_DB
    M_GATE --> M_HOST
    M_GATE --> M_HARNESS

    M_HOST -->|"无人值守 runTurn"| M_HARNESS
    M_HOST <-->|"desk-file:// & PTY"| FS

    M_HARNESS <-->|"parentPort (WorkerRequest / WorkerMessage)"| HW_CORE
    HW_CORE --> HW_MODEL
    M_HOST <-->|"parentPort (BotWorkerRequest / BotWorkerMessage)"| BW_CORE
    M_HOST <-->|"parentPort (TranslateWorkerRequest / TranslateWorkerMessage)"| TW_CORE

    BW_CORE -.->|"复用 @modules/harness/worker"| HW_MODEL
    TW_CORE -.->|"复用 @modules/harness/worker"| HW_MODEL

    HW_MODEL <-->|"HTTP/SSE (2min 超时)"| LLM
    HW_CORE <-->|"HTTP / stdio"| MCP_EXT
    HW_CORE <-->|"受沙箱约束读写 / bash"| FS
```

> **关键边界说明**：Bot Worker 与 Translate Worker 只复用 Harness Worker 公共出口中的 Pi 模型适配（模型构建、请求头、`{session}` 占位、默认 2min 超时与一次补全），**各自的 `utilityProcess` 生命周期、Loop、重试与事件协议完全独立**。

---

### 2.2 图 2｜两级模块边界与组合根端口解耦架构图

`src/modules` 严格采用**两级「分组 → 领域」结构**（禁止三级嵌套与第五个分组）；每个模块按需持有 `shared / main / preload / renderer / worker / i18n` 切片，跨模块只经公共 `index.ts` 通信。

```mermaid
flowchart TB
    subgraph BOOT["组合根入口壳 (src/main · src/preload · renderer/shell)"]
        SHELL_MAIN["src/main/{index, db, ipc, harnessWiring, window, i18n}"]
        SHELL_PRE["src/preload/index.ts (聚合各模块 DeskApi)"]
        SHELL_UI["renderer/src/shell (布局 / 路由 / nav / i18n / appSettings 装配)"]
    end

    subgraph CORE["核心运行与对话域 (单级)"]
        HARNESS["harness (Agent Loop 唯一归属)"]
        CHAT["chat (会话 / 消息 / 事件 / 指标投影)"]
        SCHEDULE["schedule (Cron 调度 / 运行日志 / runState)"]
        PLATFORM["platform (更新 / 运行时 PATH / desk-file / 另存为)"]
    end

    subgraph GROUPS["四大业务分组域 (两级: 分组 -> 子域)"]
        PLUGIN["plugin/ -> plugin · agent · mcp · skill · project · memory · knowledge · tool"]
        APPCENTER["appCenter/ -> appCenter · apps/{note, toolbox, translate, bot}"]
        TOOLPANEL["toolPanel/ -> toolPanel · file · git · terminal · browser · observation"]
        SETTINGS["settings/ -> settings · provider"]
    end

    subgraph COMMON["common 公共底座 (无业务规则 / 无领域 DTO)"]
        C_SHARED["common/shared (contracts / fileTypes / model / resourcePermission / i18n)"]
        C_MAIN["common/main (db.getDb / paths / pathGuard / directoryWatcher / logger)"]
        C_REND["common/renderer (api / components / tokens.scss / layout.ts / storageKeys)"]
    end

    subgraph PORTS["Harness 依赖倒置端口 (harness/shared/ports.ts)"]
        P_DS["HarnessDataSource (只读快照 + retrieveKnowledge)"]
        P_SS["HarnessSessionStore (轮次 / 快照 / 指标 / 游标落库)"]
        P_ES["HarnessEventSink (流式事件 / 交互面板推送)"]
    end

    SHELL_MAIN -->|"注入实现"| PORTS
    HARNESS -->|"仅依赖接口"| PORTS
    P_DS -.->|"桥接"| CHAT
    P_DS -.->|"桥接"| PLUGIN
    P_DS -.->|"桥接"| SETTINGS
    P_DS -.->|"桥接"| PLATFORM
    P_SS -.->|"桥接"| CHAT
    P_SS -.->|"桥接"| PLUGIN
    P_ES -.->|"桥接"| SHELL_MAIN

    CHAT -->|"仅经公共出口"| HARNESS
    SCHEDULE -->|"仅经公共出口"| HARNESS
    APPCENTER -->|"Bot 委派经公共出口"| HARNESS

    SHELL_PRE --> CORE
    SHELL_PRE --> GROUPS
    SHELL_UI --> CORE
    SHELL_UI --> GROUPS

    CORE --> COMMON
    GROUPS --> COMMON
```

> **分层依赖硬约束**：`common` 禁止反向引用 `@modules/*` 或承载业务规则；`*/shared` 禁止引入 Node/Vue；`*/main` 禁止读其他模块 `main/schema`（跨表级联必须调所属域 `main/index.ts` 导出的 service）；`*/worker` 禁止访问 DB 与主进程内部；配置模块（`plugin/*`、`settings/*`）禁止调用 `runTurn / abortTurn / evictAgent`。

---

### 2.3 图 3｜Harness 九组件与安全防线架构图

```mermaid
flowchart TB
    subgraph H_MAIN["Harness Main 编排侧 (src/modules/harness/main)"]
        M_LOOP["1. Loop: turn.ts (唯一轮次入口 / 预检 / 预检索RAG / SHA1指纹 / 结算)"]
        M_CONTENT["2. Content: prompt.ts · serialize.ts (SystemPromptSources 固定9段 / 历史序列化)"]
        M_SESSION["3. Session: status.ts · summary.ts (状态机唯一出口 / 摘要压缩触发)"]
        M_RUNTIME["5. Runtime: host.ts · interaction.ts · interactionPolicy.ts (托管 / 交互配对 / 无人值守)"]
        M_MODEL["6. Model: target.ts (会话模型目标解析)"]
        M_MEM["7. Memory: trigger.ts (项目长期记忆触发)"]
        M_MCP["8. Mcp: index.ts (MCP 运行时配置准备)"]
        M_SKILL["9. Skill: index.ts (启用技能过滤)"]
    end

    subgraph FINGERPRINT["装配指纹机制 (SHA1 runtimeFingerprint)"]
        FP["覆盖: provider / modelId / reasoningLevel / systemPrompt / resourcePermission / rootDir / mcpServers / skills / skillsDir / tools / language"]
    end

    subgraph H_WORKER["Harness Worker 运行侧 (src/modules/harness/worker)"]
        W_LOOP["1. Loop: loop/index.ts · retry.ts (执行循环 / 连续5次重试 / length 续写)"]
        W_CONTENT["2. Content: token.ts (上下文分项 Token 估算)"]
        W_SESSION["3. Session: runtime.ts · summary.ts (Agent 缓存与 activeAgents 解耦 / 摘要生成)"]
        W_TOOL["4. Tool: registry · assemble · fileTerminal · browser · interaction (工具装配与执行)"]
        W_RUNTIME["5. Runtime: hitl.ts · sandbox.ts (本地交互 Promise 桥 / 路径闸门)"]
        W_MODEL["6. Model: build.ts · invoke.ts (Pi Models 构建 / 默认2min超时 / 跨Worker复用)"]
        W_MEM["7. Memory: generate.ts (记忆压缩调用)"]
        W_MCP["8. Mcp: runtime.ts · convert.ts (2s 预算等待 / 迟到热追加 / 命名归一)"]
        W_SKILL["9. Skill: tool.ts (read_skill 按需加载)"]
    end

    subgraph SEC["三档资源权限 × 三层安全闸门 × 双模式协同"]
        S_G1["闸门1 · 权限装配: read-only 剔除写与命令 / MCP 仅 readOnlyHint=true"]
        S_G2["闸门2 · 路径闸门 guardPath(s): 读取全局放行 / 技能库完全信任(非只读可写) / realpath归一 / 敏感目录写硬拒"]
        S_G3["闸门3 · 命令闸门 shellPolicy: 危险规则直拒 / 仅解析写意图路径"]
        S_MODE["交互分流 openInteraction: autonomous 同步结算 vs ask-user 队列挂起"]
    end

    M_LOOP --> M_CONTENT
    M_LOOP --> M_MODEL
    M_LOOP --> M_SKILL
    M_LOOP --> M_MCP
    M_LOOP --> FP
    FP -->|"一致复用 / 变化重建"| W_SESSION
    M_LOOP --> M_RUNTIME
    M_RUNTIME <-->|"parentPort"| W_LOOP
    M_LOOP --> M_SESSION
    M_LOOP --> M_MEM

    W_LOOP --> W_MODEL
    W_LOOP --> W_TOOL
    W_LOOP --> W_MCP
    W_LOOP --> W_SKILL
    W_LOOP --> W_CONTENT

    W_TOOL --> S_G1
    W_TOOL --> S_G2
    W_TOOL --> S_G3
    S_G2 -->|"越界写/命令"| W_RUNTIME
    S_G3 -->|"越界写目标"| W_RUNTIME
    W_TOOL -->|"ask_user"| W_RUNTIME
    W_RUNTIME -->|"interaction-request"| M_RUNTIME
    M_RUNTIME --> S_MODE
```

> **安全防线边界**：`bash` 静态写意图识别定位为「防误操作」而非 OS 级硬隔离（明确不维护脆弱的只读命令白名单）；即使处于 `full-access` 档位，系统目录与 `~/.ssh` / `~/.aws` 等敏感目录的**写入与命令**仍由 `protectedPathOf` 硬拦截（读取不受限）。

---

### 2.4 图 4｜本地数据域（19 张表分组）与三层目录拓扑架构图

```mermaid
flowchart TB
    subgraph SQLITE["单文件 SQLite (xxl-ai-desk.sqlite, better-sqlite3 + Drizzle)"]
        subgraph D_CHAT["核心对话域 (3 表)"]
            T_CHAT["desk_session · desk_message · desk_message_event"]
        end

        subgraph D_PLUGIN["扩展能力域 (8 表)"]
            T_AGENT["desk_agent · desk_project · desk_memory"]
            T_EXT["desk_mcp · desk_skill"]
            T_KB["desk_knowledge_base · desk_knowledge_doc · desk_knowledge_chunk (Float32 BLOB)"]
        end

        subgraph D_SCHED["自动化调度域 (2 表)"]
            T_SCHED["desk_scheduled_task · desk_scheduled_log (task_id+slot_at 唯一)"]
        end

        subgraph D_APP["应用中心与 Bot 域 (4 表)"]
            T_APP["desk_app_setting · desk_bot · desk_bot_message · desk_bot_task"]
        end

        subgraph D_SET["设置与供应商域 (2 表)"]
            T_SET["desk_setting · desk_provider"]
        end

        GOV["存储治理: WAL (journal_size_limit=32MB) + auto_vacuum=INCREMENTAL (超 256MB 回收 freelist 空闲页) + 7 天清 llm_data.request"]
    end

    subgraph ZEROTABLE["零建表模块 (复用已有表 / 磁盘 / 内存)"]
        Z1["observation: 只读 desk_message + desk_message_event (无 trace 表)"]
        Z2["tool/builtin: 静态白名单目录"]
        Z3["note: 本地 notes/ 目录 Markdown"]
        Z4["toolbox: 模块级内存单例"]
        Z5["translate: 配置存 desk_app_setting, 对话不落库"]
    end

    subgraph DIRS["三层磁盘目录隔离边界"]
        DIR1["业务数据目录 (应用自身唯一核心资产, 可备份/迁移/设置页切换; 外部绑定项目及 <project>/tmp 附件随项目目录): SQLite · skills/ · projects/default/ · knowledge/ · notes/ · tmp/log/"]
        DIR2["本机数据目录 (绑定本机路径, 不可迁移): runtime/bin/ (Node shim) · runtime/shell/"]
        DIR3["系统缓存目录 (userData / sessionData, 可安全清空): Cache · Code Cache · GPUCache · Cookies · Local Storage"]
    end

    SQLITE --> DIR1
    Z3 --> DIR1
    Z1 -.->|"只读聚合"| D_CHAT
    Z5 -.->|"读写配置"| T_APP
```

> **零迁移升级策略**：启动时在内存库执行最新聚合 DDL 生成期望快照，与磁盘库对比字段结构；若检测到缺表、缺列或遗留必填无默认列，则自动备份旧库、删除旧库及 `-wal/-shm/-journal`、重建新库并尽力回填 `desk_provider`，随后弹窗告知备份位置。

---

### 2.5 图 5｜扩展中心 / 右侧工具面板 / 应用中心插件解耦架构图

```mermaid
flowchart LR
    subgraph EXT["扩展中心 (配置归属, 只写库不跑 Loop)"]
        E_AG["Agent (持有 kb_ids / mcp_ids / skill_ids / 3类工具开关)"]
        E_MCP["MCP 三层解耦: 配置层(CRUD/Base64编解码) -> 编排层(测连/列举) -> 运行时层(缓存/调用)"]
        E_SK["SKILL 目录权威: skills/ 目录 + SKILL.md (db 仅存启停与来源)"]
        E_KB["知识库域 (plugin/knowledge): 主进程预检索 (非 LLM 工具, 合成 rag 观测事件)"]
        E_MEM["长期记忆 (plugin/memory): 按项目 1:1 独立存储"]
        E_BT["内置工具目录 (plugin/tool): 产品白名单 (不暴露内部胶水工具 read_skill)"]
    end

    subgraph TP["右侧统一工具面板 (会话级常驻 LRU: ChatRegion + ToolPanelLayout 同生共死)"]
        TP_HOST["统一 Tab 宿主 (固定顺序, 像素宽度持久化, 隐藏面板停轮询)"]
        TP_FILE["文件面板 (CodeMirror 6 + DirectoryWatcher 引用计数)"]
        TP_GIT["Git 面板 (系统 git CLI + 纯 Vue 自研 Unified Diff + 监听引用计数)"]
        TP_TERM["终端面板 (node-pty + xterm, cwd=project.path)"]
        TP_BR["浏览器面板 (内嵌 WebView + 虚拟光标人机共视桥接)"]
        TP_OBS["会话观测 (仅开发者模式: 会话信息 + 会话轨迹复用 buildMessageSteps)"]
    end

    subgraph AC["应用中心插件解耦 (appCenter)"]
        AC_REG["单一注册表 appCenter/shared/registry.ts + desk_app_setting (安装/启用分离)"]
        AC_SET["应用设置面板注册表 (shell/appSettings.ts 按 appId 装配, 防反向依赖)"]
        AC_APPS["子应用 (/apps/{appId}): note · toolbox · translate · bot"]
    end

    E_AG -->|"装配引用"| E_MCP
    E_AG -->|"装配引用"| E_SK
    E_AG -->|"装配引用"| E_KB
    E_KB -.->|"经 retrieveKnowledge 端口"| TP_OBS

    TP_HOST --> TP_FILE
    TP_HOST --> TP_GIT
    TP_HOST --> TP_TERM
    TP_HOST --> TP_BR
    TP_HOST --> TP_OBS

    AC_REG --> AC_APPS
    AC_SET --> AC_APPS
    AC_APPS -.->|"Bot 启停订阅 subscribeAppState"| AC_REG
```

> **实现边界注记**：
> - **RAG 与 `read_skill` 本质不同**：`read_skill` 是实际注册给大模型的内部胶水工具（仅在 Agent 选中启用技能时挂载，按白名单不进内置工具目录）；而 **`search_knowledge` 并非注册给大模型的工具**——RAG 由主进程在发给 Worker 前强制预检索并拼入本轮首次用户提问上下文（同轮续写/重试不重复注入，不落库进用户正文与后续历史），人为合成 `toolSource='rag'` 的 `tool_start / tool_end` 事件仅用于复用统一工具卡片 UI、`desk_message_event` 表与观测轨迹。
> - **Git 面板零第三方 Git/Diff 库依赖**：主进程通过 `execFile('git', ['-c', 'core.quotepath=false', ...args])` 并设 `GIT_OPTIONAL_LOCKS=0` 调用本机系统 Git CLI（天然复用 SSH/凭据配置），以 `fs.watch` 监听项目根与 `.git`（120ms 防抖 + 引用计数）；渲染层纯 Vue 3 手写变更目录树与单栏 Unified Diff（`parseDiff` 解析 `@@` 新旧行号）。

---

## 三、核心运行流程图（6 张端到端动态流）

### 3.1 流 1｜核心对话端到端运行流（含多模态 / RAG / 三层落库）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户 / Renderer
    participant Q as 内存发送队列
    participant H as Main: Harness 编排侧
    participant DB as SQLite
    participant KB as plugin/knowledge
    participant W as Harness Worker (Pi)
    participant LLM as 模型供应商 API

    U->>Q: 提交消息与附件元数据 (若当前会话忙则仅入渲染层内存队列)
    Q->>H: 空闲直接派发 / 上轮正常结束自动出队
    H->>DB: 层1 · startTurn (desk_message 插 user+assistant占位, desk_session turns+1)
    H-->>U: turn-start + status=running

    opt Agent 关联了知识库 (kbIds 非空)
        H->>KB: retrieveKnowledge (多库 TopK 余弦检索)
        KB-->>H: 命中片段 / 单库降级信息
        H->>DB: 写 toolSource='rag' 工具事件至 desk_message_event (step_no=1)
    end

    H->>H: 按当前模型 multimodal 标签动态处理附件 (≤10MB 图片实时 Base64 / 否则相对路径)
    H->>H: 组装 SystemPromptSources (不含 RAG) + 计算 SHA1 runtimeFingerprint
    H->>W: 下发 RunAgentInput (RAG 拼入本轮首次 user text 之前, 不入正文与历史)
    W->>W: 校验指纹: 命中缓存复用 / 变化则重建 Agent

    loop Agent 多步执行循环 (1 Turn = 1..N Step)
        W->>LLM: Step N 发起短连接 HTTP/SSE 请求 (超时 2min)
        LLM-->>W: 流式返回 delta / thinking / toolCall 后关闭连接
        W-->>H: 40ms 合批事件流 (delta / thinking / tool / usage)
        H-->>U: 推送渲染层 (80ms 节流缓冲更新 DOM)
        H->>DB: 层3 · 3s 节流写草稿 (仅更新 desk_message 助手正文, 不写事件表)
        W-->>H: message_end -> checkpoint (本轮消息快照)
        H->>DB: 层2 · replaceTurnMessages (幂等 upsert desk_message_event + 差值更新 metrics_json)

        opt 响应含 toolCall (此时 HTTP 连接已断开)
            W->>W: 本地执行工具 (如越界/ask_user 则走流 2 双路径)
            W-->>H: message_end -> checkpoint (写入 toolResult 事件)
            H->>DB: 层2 · 更新 desk_message_event 与 metrics_json
        end
    end

    H->>DB: 终态结算 (completed / failed / aborted)
    H-->>U: status / done / aborted / error
```

---

### 3.2 流 2｜HITL 人工协同与 `autonomous` 无人值守双路径运行流

```mermaid
flowchart TD
    T["Worker 工具执行期: guardPaths 写或命令越界 / ask_user 主动询问"] --> REQ["Worker hitl.ts 创建本地 Promise 并挂起 (无 LLM 连接, 无 2min 模型超时)"]
    REQ -->|"IPC: interaction-request"| OPEN["Main interaction.ts#openInteraction"]
    OPEN --> CHECK{"autoResolver 检查会话实际 collaborationMode"}

    CHECK -->|"autonomous (schedule / bot 强制)"| AUTO["resolveUnattendedInteraction 同步结算"]
    AUTO -->|"approval"| DECL["返回 status='declined' (自动拒绝越界写/命令)"]
    AUTO -->|"question"| AUTODEC["返回 status='autonomous' (交回模型自行决策)"]
    DECL -->|"不推 UI, 不切 waiting-confirm"| RESUME
    AUTODEC -->|"不推 UI, 不切 waiting-confirm"| RESUME

    CHECK -->|"ask-user (手动会话)"| UI_CHK{"主窗口是否存在?"}
    UI_CHK -->|"否"| CANCEL["返回 status='cancelled' 防悬挂"]
    UI_CHK -->|"是"| ENQ["retainPrompt 入按会话隔离队列; 首请求切 status='waiting-confirm'"]
    ENQ --> CARD["Renderer 输入框位置内联展示审批 / 1..N 询问卡片"]
    CARD --> ACT{"用户操作或显式取消"}
    ACT -->|"允许一次 / 本会话允许 / 拒绝 / 提交选项"| REL["releasePrompt 出队; 队空切回 status='running'"]
    ACT -->|"用户停止 / 删会话 / 运行时退出"| ABT["cancelInteractionsOf 结算 cancelled 并撤除卡片"]
    CANCEL --> RESUME
    REL --> RESUME
    ABT --> RESUME

    RESUME["IPC: interaction-response 唤醒 Worker 本地 Promise"] --> EXEC["工具按结果继续执行或返回拒绝/取消原因"]
    EXEC --> NEXT["生成 toolResult, 进入下一步 Step N+1 新 LLM 请求"]
```

---

### 3.3 流 3｜装配指纹重建、MCP 迟到热追加与双层记忆异步维护流

```mermaid
flowchart TD
    subgraph CFG["配置变更路径 (零中断)"]
        C1["用户修改 Agent / MCP / SKILL / 记忆 / 模型 / 权限"] --> C2["仅写库落盘; 运行中会话若触发 evict 则延迟到本轮结束 (pendingEvictions)"]
    end

    subgraph RUN["下一轮启动装配路径"]
        R1["runTurn 计算 SHA1 runtimeFingerprint"] --> R2{"Worker acquireAgent 比对缓存指纹"}
        R2 -->|"一致"| REUSE["直接复用内存 Agent 实例"]
        R2 -->|"不一致或首次"| REBUILD["重建 Pi Agent 与 builtin 工具"]
        REBUILD --> MCP_B["assembleMcpTools 启动 MCP 连接 (MCP_DISCOVERY_BUDGET=2000ms)"]
        MCP_B --> M_CHK{"2s 内是否就绪?"}
        M_CHK -->|"是 (缓存命中/快连接)"| M_NOW["本轮直接携带 MCP 工具集"]
        M_CHK -->|"否 (stdio 冷启动/下载依赖)"| M_LATE["不阻塞首字: 本轮先以 builtin 启动, 返回 late Promise"]
        M_LATE -.->|"后台完成后"| M_HOT["热追加更新 agent.state.tools (后续步自动生效)"]
    end

    subgraph BG["轮次终态后的并行异步维护 (不阻塞下一轮)"]
        END["turn 完成 (status='completed')"] --> S1["短期摘要检查 maybeCompressSession"]
        S1 --> S_CHK{"无摘要 或 上下文>=80% 或 增量真实轮次>=20?"}
        S_CHK -->|"是"| S_GEN["Worker 生成上限 2000 字 5 章节摘要并推进 summary_last_message_id (失败保留旧摘要)"]
        S_CHK -->|"否"| S_SKIP["跳过"]

        END --> L1["长期记忆检查 maybeGenerateMemory"]
        L1 --> L_CHK{"memoryEnabled 且 游标后有增量 且 (记忆为空 或 距上次>5min)?"}
        L_CHK -->|"是"| L_GEN["按项目逐会话取增量 -> Worker 低温度生成 4 章节记忆落 desk_memory"]
        L_CHK -->|"否"| L_SKIP["跳过"]
    end

    C2 -.->|"下轮自然生效"| R1
    M_NOW --> END
    M_HOT -.-> END
    REUSE --> END
```

---

### 3.4 流 4｜定时任务调度、阻塞抢占与看护自愈运行流

```mermaid
flowchart TD
    TRIG1["croner 定时触发 (带计划时刻 slotAt)"] --> START["startScheduledRun"]
    TRIG2["单一巡检链 (30~600s, 默认 60s) + 10s 看护"] --> CHECK_MISS{"重启/休眠错过触发?"}
    CHECK_MISS -->|"ignore"| SKIP_M["写 skipped 日志并推进 trigger_last_at"]
    CHECK_MISS -->|"runOnce"| START
    TRIG2 --> CHECK_HANG{"超时或 running 状态悬挂?"}
    CHECK_HANG -->|"是"| FORCE_END["abortTimedOutRun / forceFinishRun 兜底结算"]

    START --> VALID{"任务启用 & 引用有效?"}
    VALID -->|"否"| NO_RUN["记 failed/skipped 日志 (手动运行直接抛错)"]
    VALID -->|"是"| BUSY{"本任务在途 或 复用会话正忙?"}

    BUSY -->|"是"| POL{"handleSessionMode='reuse' 且 blockPolicy='force'?"}
    POL -->|"否 (ignore)"| SKIP_B["写 skipped 日志, 不打断在途轮次"]
    POL -->|"是 (force)"| FORCE["先登记 pendingForce (防收尾竞态) -> abortTurn 终止旧轮"]
    FORCE -.->|"旧轮 finally 收尾后"| CONSUME["runPendingForce 按原 slotAt 补跑"]
    CONSUME --> START

    BUSY -->|"否"| CONC{"全局并发 < 上限?"}
    CONC -->|"否"| SKIP_C["定时记 skipped / 手动报 failed"]
    CONC -->|"是"| IDEM{"(task_id, slot_at) 幂等检查 + 登记 runLog"}
    IDEM -->|"已存在"| DROP["忽略重复触发"]
    IDEM -->|"登记成功"| SESS["按策略新建或复用会话 (triggerType='schedule' -> 强制 autonomous)"]
    SESS --> EXEC["异步执行 Harness runTurn -> 结束写 runLog 与任务结果 -> 消费 pendingForce"]
```

---

### 3.5 流 5｜Bot Super Agent 委派、监督与熔断闭环运行流

```mermaid
flowchart TD
    U["用户向 Bot 提出长程目标"] --> BW["Bot Worker 流式对话 (原生 3 工具: create_task / task_command / session_read)"]
    BW -->|"工具循环上限 BOT_CHAT_MAX_TOOL_ROUNDS=5"| LOOP_C{"是否调用 create_task?"}
    LOOP_C -->|"否 (普通问答/查会话)"| REPLY["流式 Markdown 回复落 desk_bot_message (chat.reply)"]
    LOOP_C -->|"是"| TASK["落 desk_bot_task (plan/progress/status) + 正文含任务介绍 (兜底 buildTaskIntro)"]

    TASK --> DOCK["推送刷新底部固定 BotTaskDock 浮卡 (不内联任务卡)"]
    TASK --> SUP_IN["supervisor 推进单任务 (inFlight 去重, 并行<=5)"]

    SUP_IN --> STEP_CHK{"当前任务状态?"}
    STEP_CHK -->|"未规划"| PLAN["planTask 调 Bot Worker 生成步骤计划"]
    PLAN -->|"deferTaskInspect"| SUP_IN

    STEP_CHK -->|"当前步骤 pending"| DEL["resolveTaskSession 复用同项目 bot 会话 (缺失/变更才建)"]
    DEL --> HARNESS["Harness runTurn (triggerType='bot' -> 强制 autonomous)"]

    HARNESS -->|"即时驱动: onSessionStatusChange / runTurn finally"| EVT["立即触发 deferTaskInspect"]
    HARNESS -.->|"兜底: 10s 巡检链 (5~600s) + 10s 看护"| EVT
    EVT --> SUP_IN

    STEP_CHK -->|"子会话空闲待验收"| READ["读取子会话可见正文 -> reviewStep 验收评估"]
    READ --> JUDGE{"验收结果"}
    JUDGE -->|"通过且有下一步"| NEXT["更新 progress, 携带整体目标+历史进展+新步要求推进下一步"]
    NEXT --> SUP_IN
    JUDGE -->|"失败且步骤尝试 < 3"| RETRY["复用同 sessionId 重试当前步骤"]
    RETRY --> SUP_IN
    JUDGE -->|"阻塞或需调整且 replan < 20"| REPLAN["重新规划步骤继续推进"]
    REPLAN --> SUP_IN
    JUDGE -->|"达重试(3) / 连续失败(20) / 重规划(20) / 超时上限"| FAIL["熔断落 failed 终态"]
    JUDGE -->|"全部步骤通过"| SUM["completeTask -> summarizeTask 生成单条汇总正文 (chat.reply + task.complete + task.summary)"]

    FAIL --> DONE_UI["BotTaskDock 卡片缓慢闪烁 5s 后移除"]
    SUM --> DONE_UI
```

---

### 3.6 流 6｜应用冷启动自愈与优雅退出清理运行流

```mermaid
flowchart TB
    subgraph BOOT["冷启动引导与自愈链路 (src/main/index.ts)"]
        B1["获取单实例锁 (防多开 SQLite 竞争)"] --> B2["初始化业务数据目录 & 隔离 userData/sessionData 至系统缓存目录"]
        B2 --> B3["initDatabaseFromModules: 内存库执行 DDL 对比磁盘结构"]
        B3 -->|"不兼容或损坏"| B_REC["关闭 -> 备份旧库 -> 删库及 WAL -> 重建 -> syncProvidersFromBackup 回填供应商"]
        B3 -->|"通过"| B4["设主进程语言; 如有重建则弹窗说明备份路径"]
        B_REC --> B4
        B4 --> B5["purgeExpiredEventPayloads (清 7 天请求体) + 开发者模式关闭则清空全部 request"]
        B5 --> B6["reclaimDatabaseSpaceIfNeeded (主库 > 256MB 则回收 freelist 空闲页)"]
        B6 --> B7["清理技能安装临时包 + 种子补齐 (供应商 / 示例定时任务 / 默认 Bot / 默认知识库)"]
        B7 --> B8["registerLocalFileProtocol + registerIpc (含 settleInterruptedSessions 将遗留 running / waiting-confirm 置 failed)"]
        B8 --> B9["创建主窗口 + 拦截 webview window.open 转新标签 + 绑定浏览器快捷键"]
        B9 --> B10["窗口就绪后启动 Schedule 调度器与 Bot 监督器"]
    end

    subgraph QUIT["优雅退出清理链路 (before-quit)"]
        Q1["before-quit 首次拦截 event.preventDefault()"] --> Q2["停 Schedule 调度器 + 停 Bot 监督器 (防退出期新触发)"]
        Q2 --> Q3["关闭 Bot Worker & Translate Worker"]
        Q3 --> Q4["disposeRuntime (6s 优雅等待 Harness Worker 关闭 MCP stdio 子进程; 超时强杀整棵后代进程树)"]
        Q4 --> Q5["释放全部 PTY 终端 + File / Note / Git 目录监听"]
        Q5 --> Q6["置退出标志后调用 app.quit() 真正退出"]
    end
```

---

## 四、关键契约骨架（架构层总览）

> 以下仅给出接口职责与消息/表名骨架，**不含逐字段类型定义、逐参数 DDL 或函数实现细节**。

### 4.1 Harness 三大标准端口骨架（`harness/shared/ports.ts`）

| 端口接口 | 方向 / 职责 | 核心能力骨架（方法名） | 组合根桥接域 |
|---|---|---|---|
| **`HarnessDataSource`** | 只读数据供给 | `getSession` / `getSessionSummary` / `getAgent` / `getProject` / `getProvider` / `getMemoryState` / `listSkills` / `listMcpServers` / `getSettings` / `getRuntimePath` / `getMcpRuntimePath` / `getSkillsDir` / `retrieveKnowledge` | `chat` · `plugin/*` · `settings/*` · `platform` |
| **`HarnessSessionStore`** | 运行状态与落库 | `beginTurn` / `replaceTurnMessages` / `appendTurnMessages` / `appendTurnNotice` / `appendTurnToolEvent` / `updateSessionStatus` / `updateSessionTitle` / `saveContextUsage` / `getSessionSummary` / `listHistoryMessages` / `listHistoryMessagesAfter` / `countTurnsAfter` / `saveSessionSummary` / `listNewProjectMessages` / `saveMemory` / `isSessionActive` | `chat` · `plugin/memory` |
| **`HarnessEventSink`** | 事件与交互输出 | `event` / `interactionRequest` / `interactionCancel` | `src/main/harnessWiring.ts` (IPC 转发) |

### 4.2 三类 Worker 跨进程消息协议骨架

| Worker 与协议文件 | 主进程 → Worker 请求类型 | Worker → 主进程消息类型 |
|---|---|---|
| **Harness Worker**<br>`harness/shared/protocol.ts`<br>`harness/shared/event.ts` | **`WorkerRequest`（11 种）**：`run` · `abort` · `evict` · `clear-permissions` · `shutdown` · `interaction-response` · `mcp-test` · `mcp-tools` · `memory-generate` · `summary-generate` · `browser-action-result` | **`WorkerMessage`（11 种）**：`event` · `browser-action` · `run-done` · `run-error` · `interaction-request` · `interaction-cancel` · `mcp-test-result` · `mcp-tools-result` · `memory-result` · `summary-result` · `mcp-result-error`<br>**内嵌 `HostEvent`（10 种）**：`delta` · `thinking` · `tool_start` · `tool_end` · `usage` · `checkpoint` · `notice` · `retry` · `done` · `error`<br>**下发渲染层 `ChatEvent`**：剔除 `checkpoint`，叠加 `turn-start` · `status` · `aborted` |
| **Bot Worker**<br>`appCenter/apps/bot/shared/protocol.ts` | **`BotWorkerRequest`（4 种）**：`chat` · `generate` · `abort` · `shutdown` | **`BotWorkerMessage`（4 种）**：`delta` · `done` · `error` · `aborted` |
| **Translate Worker**<br>`appCenter/apps/translate/shared/protocol.ts` | **`TranslateWorkerRequest`（3 种）**：`translate` · `abort` · `shutdown` | **`TranslateWorkerMessage`（4 种）**：`delta` · `done` · `aborted` · `error` |

> **共享供应商契约**：三类 Worker 均统一使用 `harness/shared/provider.ts` 定义的 `ProviderModelConfig`；禁止在业务 Worker 另建供应商配置类型。

### 4.3 19 张 SQLite 表归属与主键/关联骨架

> SQLite 未启用外键约束，所有父删子级联与运行时清理均由所属域 service 事务内手动完成。

| 领域分组 | 表名 | 所属模块 | 核心职责与关联骨架（省略逐字段 DDL） |
|---|---|---|---|
| **核心对话 (3)** | `desk_session` | `chat` | 会话主表：绑定 `project_id` + `agent_id`（创建后不可改）+ `provider_id / model_id`；含摘要游标与指标/上下文快照 JSON |
| | `desk_message` | `chat` | 仅存 `user` 与 `assistant` 最终正文；`session_id` → 会话，`parent_message_id` → 本轮用户消息（即 `turnId`）；`attachments_json` 只存元数据 |
| | `desk_message_event` | `chat` | 原子执行事件（`model / tool / notice / retry / error`）；归属 `session_id` + `message_id`，按 `step_no` 聚合 `Step` |
| **扩展能力 (8)** | `desk_project` | `plugin/project` | 项目工作区，1:1 绑定本机目录路径；删项目级联会话与项目记忆 |
| | `desk_memory` | `plugin/memory` | 项目级长期记忆，与 `desk_project` 1:1 关联（独立建表，不含冗余项目名） |
| | `desk_agent` | `plugin/agent` | Agent 能力配置：指令、`kb_ids / mcp_ids / skill_ids` 与 3 类内置工具开关；默认内置或被会话引用禁删 |
| | `desk_mcp` | `plugin/mcp` | MCP 服务配置（HTTP/stdio、Base64 编解码敏感头/环境变量、启停、健康状态） |
| | `desk_skill` | `plugin/skill` | 技能启停与来源登记（`skills/` 目录与 `SKILL.md` 为权威源） |
| | `desk_knowledge_base` | `plugin/knowledge` | 知识库元数据、嵌入供应商/模型与分片/TopK 参数 |
| | `desk_knowledge_doc` | `plugin/knowledge` | 知识库文档（归属 `base_id`）、解析正文与向量化状态 |
| | `desk_knowledge_chunk` | `plugin/knowledge` | 分片正文与 Float32 BLOB 嵌入向量（归属 `base_id / doc_id`） |
| **自动化 (2)** | `desk_scheduled_task` | `schedule` | Cron 规则、复用/阻塞/过期/超时策略、绑定项目/Agent/模型与上次运行水位 |
| | `desk_scheduled_log` | `schedule` | 每次触发日志（归属 `task_id` + `session_id`），`(task_id, slot_at)` 唯一保证至多一次 |
| **应用与 Bot (4)** | `desk_app_setting` | `appCenter` | 应用安装 / 启用分离状态与专属配置 JSON（按 `app_id` 唯一） |
| | `desk_bot` | `appCenter/apps/bot` | 全局单行：Bot 身份、指令、记忆、模型、巡检间隔与项目绑定列表 |
| | `desk_bot_message` | `appCenter/apps/bot` | Bot 独立对话消息与精简定位事件 `event_json` |
| | `desk_bot_task` | `appCenter/apps/bot` | Bot 任务目标、计划步骤、执行进度与重试/重规划计数 |
| **基础设施 (2)** | `desk_setting` | `settings/settings` | 全局键值对/配置（语言、默认模型、开发者模式、长期记忆开关、品牌等） |
| | `desk_provider` | `settings/provider` | 供应商配置（Base64 编解码 API Key（非强加密）、自定义头、模型列表含 `type / tags`） |

*零建表模块（5 个）*：`toolPanel/observation`（只读 `desk_message` + `desk_message_event`）、`plugin/tool`（静态白名单目录）、`appCenter/apps/note`（`notes/` 目录 Markdown）、`appCenter/apps/toolbox`（内存单例）、`appCenter/apps/translate`（复用 `desk_app_setting`）。

---

## 五、架构不变式、已知源码偏差与后续详设承接地图

### 5.1 十大不可违背的架构不变式

1. **三进程隔离**：Renderer 禁止直连 Node/FS/DB，只能经 `common/renderer/api` 访问 Preload 白名单。
2. **唯一数据库出口**：全应用只允许经 `common/main/db#getDb()` 读写 SQLite，严禁 Worker 碰库。
3. **项目 Agent 执行唯一入口与 Harness 9 组件红线**：手动/定时/Bot 委派项目执行全部经 `harness` 执行，禁止新增第 10 个 Harness 业务组件（RAG 通过端口预检索接入；Bot 自身对话与翻译走独立轻量 Worker，仅复用 Pi 模型适配）。
4. **Pi 模型适配唯一实现**：`buildModels / resolveModel / completeText / textOf` 只落在 `harness/worker/model/{build,invoke}.ts`，Bot / Translate 仅复用不复制。
5. **无冗余视图表与 Trace 表**：不建 `desk_step` 与 `desk_llm_trace`；`Step` 纯前端聚合，观测与执行事件同源。
6. **单会话强绑定唯一项目与 Agent（N:1）**：普通会话创建时强绑定单 `project_id` + 单 `agent_id` 且不可修改，多 Agent 协作只走 Bot 跨会话委派。
7. **`autonomous` 主进程前置拦截**：无人值守交互在推 UI 与切 `waiting-confirm` 前同步结算，永不挂起后台任务。
8. **路径沙箱唯一闸门**：所有文件写入与命令写目标统一走 `guardPath(s)`，严禁业务工具自写路径判断。
9. **内置工具产品白名单与 SKILL 目录权威**：「扩展中心 → 内置工具」不镜像内部胶水工具 `read_skill`（注：`search_knowledge` 并非注册给大模型的工具，仅为主进程预检索写入的合成观测事件）；技能内容始终以 `skills/` 目录为准。
10. **无历史兼容包袱（当前演进期）**：面向新版本迭代直接统一契约与命名，不保留旧工具别名或双读双写兼容层。

### 5.2 已知 `v2.1.1-SNAPSHOT` 源码偏差与演进锚点

以下为研读最新源码时核实的 **5 项实现偏差 / 架构优化锚点**，供后续详设与二开修正承接（不影响当前架构总纲主干）：

| 编号 | 模块 | 源码现状偏差 / 已知局限 | 建议详设修正方向 |
|---|---|---|---|
| **ARCH-01** | `harness` | 连续失败 5 次达上限时 Worker 仅发 `error` 事件并正常返回 `run-done`，导致主进程将 `desk_session.status` 误落成 `completed`（消息行本身已正确为 `error`） | 显式区分终态结果码（如 `run-done` 携带终态或回传 `run-error` 语义），确保连续 5 次失败会话态正确落为 `failed` |
| **ARCH-02** | `harness` | 用户在 `waiting-confirm` 或 `running` 态点击停止时，主进程可能先写入一次 `completed` 再于 `finally` 覆盖为 `aborted`，导致 `onSessionStatusChange` 收到瞬态假 `completed` | 在 `turn.ts` 终态写库前统一判定 `abortRequested` 优先级，保证状态直达 `aborted`、无瞬态抖动 |
| **ARCH-03** | `common/main/db` | `reclaimDatabaseSpaceIfNeeded()` 目前仅在「启动」和「删会话」触发，未覆盖「删知识库/文档」「清过期请求体」；且一次性回收全部 `freelist_count`，大库可能短暂阻塞主线程 | 补齐知识库删除与请求体清理后的触发点，改为分批限额 `PRAGMA incremental_vacuum(batchPages)` |
| **ARCH-04** | `harness/worker/runtime` | `sessionTrusted` 为会话级全量越界写/命令放行（非受保护目录），误点「本会话全部允许」后授权范围偏粗；`bash` 静态解析无法防御脚本动态绕过 | 将授权收敛为 `(目录前缀, 动作类型)` 并支持撤销；中长期为进阶用户提供可选 OS 级轻量命令沙箱 |
| **ARCH-05** | `harness` | `autonomous` 模式仅在主进程 `openInteraction` 事后拦截，`SystemPromptSources` 未传入 `collaborationMode` 且工具装配层未剔除 `ask_user`，导致定时/Bot 会话可能空转 1 个 Step 调 `ask_user` 后再被打回自主决策（且 Bot 监督器残留 `waiting-confirm` 近似死分支） | 改为「事前 + 事后双层配合」：`autonomous` 装配层直接剔除 `ask_user` 并在系统提示词明示无人值守，主进程拦截退守为安全兜底；中长期可扩展任务级额外可写目录白名单或带超时异步审批策略 |

### 5.3 后续详细设计文档拆分规划

进入详细设计阶段后，按以下 **6 篇模块级详设**依次展开，统一落位 `docs/desk/detail/`（均为纯现状源码逆向详设，基准 `v2.1.1-SNAPSHOT` / `14a870dd`）：

| 序号 | 详设文档 | 承接范围 | 挂接的已知偏差锚点 | 状态 | 最近更新 |
|---|---|---|---|---|---|
| 1 | [详设-01-统一会话模型与三层持久化.md](./detail/详设-01-统一会话模型与三层持久化.md) | `desk_session / message / event` 逐字段 DDL、`Step` 聚合算法、按需懒加载、事务差值投影、历史重建与草稿自愈 | `ARCH-03` | ✅ 已落地 | `2026-12-25 14:05 (v1.2)` |
| 2 | [详设-02-Harness运行时与安全交互.md](./detail/详设-02-Harness运行时与安全交互.md) | `RunAgentInput` 全字段、装配指纹规则、重试/截断状态机、HITL 队列配对、`guardPath(s)` 与 `shellPolicy` 细则 | `ARCH-01` · `ARCH-02` · `ARCH-04` · `ARCH-05` | ✅ 已落地 | `2026-12-25 14:05 (v1.2)` |
| 3 | `详设-03-多模态与扩展能力(MCP-SKILL-RAG-记忆).md` | 动态 Base64 附件规则、MCP 缓存/冷却/命名归一、SKILL 导入与两级加载、RAG 解析分块向量化、双层记忆触发与游标 | — | ⏳ 待拆解 | — |
| 4 | `详设-04-定时任务调度与可靠性.md` | Croner 规则转换、巡检看护状态机、`ignore / force / runOnce` 完整分支、电源防休眠与 `(task_id, slot_at)` 幂等 | — | ⏳ 待拆解 | — |
| 5 | `详设-05-Bot助理与多任务监督.md` | 原生 3 工具 JSON Schema、`resolveTaskSession` 复用策略、`supervisor` 推进/重试/重规划算法、`BotTaskDock` 交互与防抖 | — | ⏳ 待拆解 | — |
| 6 | `详设-06-工具面板-应用中心与基础设施.md` | 会话面板整体 LRU 与监听引用计数、浏览器虚拟光标桥接、应用中心注册表与 Translate 独立流、SQLite 备份重建与跨平台原生依赖打包 | `ARCH-03` | ⏳ 待拆解 | — |

> 单测实证缺陷编号、严重度分级与上游 Issue/PR 进度统一维护于 [XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)。
