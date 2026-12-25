# XXL-AI 桌面端（XXL-AI-Desk）深度需求分析文档

> **文档定位**：深度研读 / 开源拆解型需求分析报告（聚焦产品定位、核心功能抽象、架构亮点、许雪里的设计取舍与演进洞察；轻化逐字段建表细节与像素级 UI 拆解）。
> **分析基准**：以当前工作区最新 `master`（同步上游 [`xuxueli/xxl-ai`](https://github.com/xuxueli/xxl-ai) **v2.1.1-SNAPSHOT**，基准提交 `14a870dd`）源码及[官方文档](https://www.xuxueli.com/xxl-ai/)完整形态为准。*（注：文中凡提及 `v1.5 → v2.1` 变化，均作为架构演进脉络参考。）*
> **关联文档**：架构总纲见 [XXL-AI-Desk架构设计文档.md](./XXL-AI-Desk架构设计文档.md)；已落地详设见 [详设-01-统一会话模型与三层持久化.md](./detail/详设-01-统一会话模型与三层持久化.md)、[详设-02-Harness运行时与安全交互.md](./detail/详设-02-Harness运行时与安全交互.md)。

### 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 基准/提交 |
|---|---|---|---|---|
| `v1.0` | `2026-12-21 22:46` | 新增 | 初版落地：完成 XXL-AI-Desk v2.1 全景需求拆解、七大功能域矩阵、ER 概念图与演进建议 | `4226c076`（作者 `Qinstudy`） |
| `v1.1` | `2026-12-22 18:58` | 修订 | 对齐最新 `v2.1.1-SNAPSHOT`（`14a870dd`）源码细节：明确 Turn/Step/Event 术语边界、统一会话模型下沉详设说明、补齐多模态直传与 `autonomous` 现状注记 | `2440678d`（作者 `maque`） |
| `v1.2` | `2026-12-25 11:20` | 同步 | 补齐标准化文档变更履历；增补架构设计文档与 `docs/detail/` 首批已落地详设（`详设-01`、`详设-02`）入口链接 | 本次同步（基准 `14a870dd`） |

---

## 一、文档说明与产品顶层定位

### 1.1 产品定位

XXL-AI 定位为「**云本结合（Cloud + Desk）**」双形态的开源 AI Agent 开发平台。其中 **XXL-AI-Desk（本地版 / 桌面端）** 是面向个人开发者与隐私敏感用户的 **本地优先（Local-First）单用户 AI Agent 桌面工作台**：

- **零服务依赖，开箱即用**：无需 MySQL、Redis 或 Milvus，全部状态与业务数据落本机单文件 SQLite，断网亦可正常浏览历史与离线使用（接入本地 Ollama 可完全离线）。
- **项目即工作区**：直接围绕本机磁盘项目目录提供对话、文件读写、终端命令、Git 审核与内嵌浏览器操作，让 Agent 真正「在本机工程里干活」。
- **从对话工具走向自主助理**：从 v1.x 的单会话编码助手，演进到 v2.1 的「**多 Agent 能力配置 + 本地 RAG 知识库 + 定时任务 + Bot 跨会话委派监督助理**」完整工作台。*（注：单个普通会话创建时 1:1 强绑定 1 个 Project 与 1 个 Agent 且不可修改，不支持单会话绑定多 Agent；多 Agent 协同由上层 Bot 拆解任务并跨会话委派实现。）*

### 1.2 云版 vs 本地版（Cloud vs Desk）定位边界对照

本地版所有顶层架构取舍的根源，都来自它与云版的清晰分工——**不把桌面端做成云端的浏览器套壳，也不强行塞进多租户与分布式复杂度**。

| 对比维度 | 云版（Cloud / Web 服务端） | 本地版（Desk / 桌面客户端） |
|---|---|---|
| **产品形态** | B/S Web 应用（浏览器访问，支持单包内嵌与 Docker Compose） | C/S 跨平台桌面应用（Electron 一键安装，macOS / Windows / Linux） |
| **服务对象** | 团队——多用户、多业务空间（Tenant） | 个人——单机单用户本地工作台 |
| **核心定位** | Agent 编排、权限治理、一键发布对外服务 | 本地优先、直操本机工程与系统能力、个人长程自动化 |
| **运行与部署依赖** | MySQL 8 + Redis 8（可选 Milvus 向量库） | **零外部服务依赖**（单文件 SQLite，`better-sqlite3` + Drizzle） |
| **内核技术栈** | Spring Boot + MyBatis + spring-ai + XXL-SSO + Redis Stream | Electron 45 + Vue 3 + TypeScript + **Pi**（`pi-ai` / `pi-agent-core` / `pi-mcp` 1.10.0）+ `node-pty` / `xterm` |
| **流式与可靠性** | SSE + Redis Stream 无状态化，支持集群水平扩展与断线续传 | IPC 事件流 + `utilityProcess` 进程隔离 + 三层持久化（即时落库 / 快照重写 / 3s 草稿） |
| **权限与安全模型** | 多空间隔离 + XXL-SSO 登录 + RBAC 菜单/按钮权限 + 审计日志 | 无登录/无角色；**三档资源权限 + 路径沙箱 + 命令写操作识别 + 内联人机审批** |
| **知识库（RAG）** | 文档分片入库 Redis / Milvus（Apache Tika 解析） | 本地文件解析（`@firecrawl/anydoc`）+ SQLite `Float32 BLOB` 向量检索 |
| **长期记忆维度** | 访客 × Agent | **项目维度（`desk_memory`）** + Bot 助理独立长期记忆 |
| **独有特色能力** | 一键发布免登录公开地址 `/#/chat/{uuid}`、租户/审计治理 | 本地文件/Git/终端/浏览器工作面板、**定时任务、Bot 助理、应用中心** |

> **核心判断**：云版追求「**可共享、可治理、可扩展**」，Desk 追求「**零依赖、可直操、可信任、强续航**」。两者共享品牌与理念，但在架构上彻底解耦（独立构建、零运行时耦合）。

---

## 二、全景功能矩阵与核心领域模型

### 2.1 七大功能域全景功能矩阵（v2.1 完整形态）

按产品价值与架构权重划分为 **6 大核心域（P0 / P1）** 与 **应用中心常规子应用（P2）**。*（注：Bot 助理在 UI 入口上收纳于应用中心，但在能力权重上属于 P0 核心创新域。）*

| 功能域 | 核心等级 | 核心子功能点与能力抽象 | v2.1 状态与关键特征 |
|---|---|---|---|
| **1. Harness 运行时与权限安全** | **P0** | 三进程隔离架构、Harness 9 组件收口、装配指纹重建、精简内置工具集、三档资源权限、三层安全闸门、内联人机协同（越界审批 + `ask_user`） | **成熟定型**：工具大幅收敛至 `read/write/edit/bash` + 3 个动作式浏览器工具；输入框隐藏人机模式切换 |
| **2. 扩展中心与能力编排** | **P0** | 多 Agent 能力配置（单会话 1:1 强绑定）、MCP 外部工具（HTTP/stdio + 市场发现）、SKILL 流程知识（目录权威 + 双市场）、本地 RAG 知识库、双层记忆（短期摘要 + 项目长期记忆） | **完整闭环**：v2.0 新增本地知识库；v1.9 记忆独立建表 `desk_memory` 并从系统设置迁入扩展中心 |
| **3. 核心对话工作区** | **P0** | 统一 `Message/Step/Event` 模型（完整设计流程与实现方案下沉详设文档）、流式时间线与状态机、会话发送队列、多模态图片与文件附件、导航轨与状态信息条、三层持久化与断点恢复 | **性能强化**：`Step` 不落库按需聚合；首屏仅查正文、展开过程懒加载事件；支持多模态图片直传（DB 只存路径、发请求时按模型标签实时 Base64 编码） |
| **4. 自动化与 Bot 助理** | **P0** | **定时任务**（Cron/复用/阻塞/过期/超时/防休眠/无人值守/日志）；**Bot 助理**（独立身份与记忆、任务委派监督、项目会话复用、重试/重规划熔断） | **核心亮点**：v1.6 上线定时任务并经 v1.7–v1.9 加固；v2.0–v2.1 引入 Bot Super Agent 并收敛至应用中心可选启用 |
| **5. 右侧工具面板与可观测** | **P1** | 统一右侧 Tab（文件编辑 / Git 审核推送 / `node-pty` 真实终端 / 内嵌多标签浏览器 + 虚拟光标人机共视）；开发者模式会话观测（会话信息 + 会话轨迹） | **收敛优化**：取消独立 `desk_llm_trace` 表，观测复用 `desk_message_event`；`llm_data.request` 仅开发者模式记录 |
| **6. 多供应商与本地基础设施** | **P1** | OpenAI 兼容多供应商与模型分类/标签/推理等级、API Key 加密、三层数据目录、SQLite 增量回收与 WAL 限流、零迁移备份重建、品牌个性化、Atom Feed 更新检测与跨平台打包 | **稳健工程化**：预置 9 大主流供应商；超 256MB 自动增量回收已删数据释放的空闲页；v2.1.1 改用 Atom Feed 避开 GitHub API 限流 |
| **7. 应用中心与常规子应用** | **P2** | 内置应用注册表、安装/启用分离、应用设置面板解耦、子应用隐藏外壳子菜单；已落地 **笔记（Note）**、**工具箱（Toolbox）**、**翻译（Translate）** | **精炼聚焦**：v2.1 新增翻译应用、工具箱支持模块级状态单例；清理了 v1.5 预留的「公众号」占位 |

### 2.2 核心领域概念分层

到 v2.0–v2.1，许雪里完成了对桌面端 Agent 产品模型的清晰抽象，核心哲学可以概括为一句话：

> **「Agent 是能力，Session 是一次会话，Schedule 是触发时机，Bot 是承载独立身份与长期记忆、长期负责的主体。」**

围绕这四元主体，外加两个支撑基石：
- **Project（项目）**：绑定本机磁盘目录的 1:1 工作区边界，既是文件沙箱根与默认工作目录（`cwd`，Current Working Directory——即 `bash` 命令执行、文件工具相对路径解析与右侧终端启动的默认基准目录；单次命令内可 `cd` 切出，越界写触发审批），也是项目级长期记忆的唯一归属维度。
- **Harness（运行时引擎）**：全应用唯一的 Agent 执行闭环，负责模型请求、上下文组装、工具/MCP/SKILL 装配、沙箱审批与轮次状态机；被手动会话（Chat）、定时任务（Schedule）与 Bot 委派执行统一复用。

### 2.3 核心领域概念与实体关系图

以下模型抽象了 v2.1 核心业务实体及关联关系（省略逐字段 DDL 细节，突出领域边界与数据归属）：

```mermaid
erDiagram
    PROJECT ||--o| MEMORY : "沉淀 0..1 条项目记忆"
    PROJECT ||--o{ SESSION : "1:1 目录边界归属"
    AGENT ||--o{ SESSION : "创建时强绑定(不可改)"
    PROVIDER ||--o{ SESSION : "提供模型与推理等级"

    AGENT }o--o{ KNOWLEDGE_BASE : "kb_ids 多选引用"
    AGENT }o--o{ MCP_SERVER : "mcp_ids 多选引用"
    AGENT }o--o{ SKILL : "skill_ids 多选引用"

    KNOWLEDGE_BASE ||--o{ KNOWLEDGE_DOC : "包含文档"
    KNOWLEDGE_DOC ||--o{ KNOWLEDGE_CHUNK : "切分并存 Float32 向量"

    SESSION ||--o{ MESSAGE : "用户输入与助手正文"
    MESSAGE ||--o{ MESSAGE_EVENT : "执行事件(渲染层按 step_no 聚合 Step)"

    SCHEDULE_TASK ||--o{ SCHEDULE_LOG : "记录每次触发(至多一次)"
    SCHEDULE_TASK ||--o{ SESSION : "按规则新建或复用"

    BOT ||--o{ BOT_MESSAGE : "独立对话与事件"
    BOT ||--o{ BOT_TASK : "目标/验收/步骤计划"
    BOT_TASK }o--o{ SESSION : "委派项目 Agent(同项目复用)"

    SETTING {
        string key "全局配置与开关"
    }
    APP_SETTING {
        string app_id "安装/启用分离与专属配置"
    }
```

> **模型演进注记**：相比 v1.5，v2.1 完成了三项关键实体重构——① 长期记忆从 `desk_project` 行内字段拆出为独立表 `desk_memory`；② 执行过程从单表 `desk_message.data` + 独立 `desk_llm_trace` 收敛为 **`desk_message`（正文）+ `desk_message_event`（事件）**，**不再设独立 Trace 表**；③ 新增知识库三表（`desk_knowledge_base / doc / chunk`）、定时任务双表（`desk_scheduled_task / log`）与 Bot 三表（`desk_bot / bot_message / bot_task`）。
>
> **核心术语辨析（Turn / Step / Event，三层不等价）**：
> - **Turn（轮次）**：**1 次完整用户问答**（用户发送 1 次提问 → Agent 历经若干步推理/工具调用 → 助手给出最终答复）。对应 `desk_message` 中 1 条 `user`（其 `id` 即 `turnId`）+ 1 条 `assistant`（`parent_message_id = turnId`），发送即 `turns + 1`。**1 个 Turn 包含 1~N 个 Step**。
> - **Step（步骤）**：**轮次内 1 次真实模型请求 + 该次响应触发的 0~M 次工具调用**。不建表，按 `step_no`（1, 2, 3…）在渲染层实时聚合；真实模型响应成功才 `steps + 1`。
> - **Event（事件）**：落库在 `desk_message_event` 中的原子执行记录（`model / tool / notice / retry / error`）。`notice / retry` 附着最新步且不计步，`error` 写 `max(step_no) + 1` 作为末尾合成步。

---

## 三、核心功能域深度拆解

### 3.1 核心域一：Harness 运行时架构与权限安全（P0）

#### （1）三进程隔离架构与 Harness 9 组件收口

桌面端严格执行 **Renderer / Main / Worker（`utilityProcess`）** 三进程安全隔离，并在 v1.7–v1.8 完成了 **Harness 标准化收口**——一切与 Agent Loop 相关的逻辑只能留在 Harness 内，业务模块只负责配置 CRUD、数据持久化与 UI 渲染。

```mermaid
flowchart TB
    subgraph Renderer["Renderer 渲染进程 (Vue 3 + Pinia, 无 Node 直连)"]
        R_UI["对话工作区 / 扩展中心 / 定时任务 / 工具面板 / 子应用"]
        R_INTERACT["内联人机协同面板 (按会话队列隔离)"]
    end

    subgraph Preload["Preload 预加载层"]
        P_API["contextBridge 白名单 (DeskApi)"]
    end

    subgraph Main["Main 主进程 (Electron Node 网关)"]
        M_DB["唯一 SQLite 出口 (better-sqlite3 + Drizzle)"]
        M_DATA["支撑域服务 (Chat / Agent / Project / MCP / SKILL / Knowledge / Provider)"]
        M_AUTO["调度与宿主 (Schedule 巡检 / AppCenter / DirectoryWatcher / FileRoots)"]
        M_HARNESS["Harness Main 编排层 (turn / content / status / interaction / runtimeHost)"]
        M_PORTS["三大标准端口: DataSource / SessionStore / EventSink"]
    end

    subgraph Workers["独立 utilityProcess 运行时进程 (无 Electron / 无 DB)"]
        W_HARNESS["Harness Worker (Pi 1.10.0 运行时)"]
        W_COMPS["核心能力: Loop / Content / Session / Tool / Runtime / Model / Memory / Mcp / Skill"]
        W_BOT["Bot Worker (对话调用, 复用 Harness 模型适配)"]
        W_TRANS["Translate Worker (单轮流式, 复用 Harness 模型适配)"]
    end

    R_UI <-->|"IPC invoke / event"| P_API
    R_INTERACT <-->|"审批应答 / 询问回传"| P_API
    P_API <--> M_HARNESS
    P_API <--> M_DATA
    P_API <--> M_AUTO
    M_HARNESS --> M_PORTS
    M_PORTS --> M_DATA
    M_PORTS --> M_DB
    M_AUTO -->|"无人值守 runTurn"| M_HARNESS
    M_HARNESS <-->|"parentPort 结构化协议"| W_HARNESS
    W_HARNESS --> W_COMPS
    M_AUTO <-->|"Bot 委派仍走 Harness runTurn"| W_BOT
    M_AUTO <--> W_TRANS
```

**Harness 九组件边界清晰分工**：

| 组件 | 核心职责 | 明确边界（不做什么） |
|---|---|---|
| **Loop** | 轮次编排、prompt、续写、重试、停止、终止 | 不构建模型、不装配工具、不拼提示词 |
| **Content** | 上下文模型、系统提示、历史裁剪、Token 分项、序列化 | 不访问 DB、不调用模型 |
| **Session** | Agent 缓存与装配指纹、状态机、会话压缩 | 不持有会话表 SQL |
| **Tool** | 内置工具注册执行、权限过滤、工具指南、沙箱、HITL | 不管理 Agent 配置、不实现 MCP 协议 |
| **Runtime** | `utilityProcess` 托管、请求关联、事件合批、退出清理 | 不决定何时运行、如何重试、如何落库 |
| **Model** | Pi 模型构建、目标解析、流式/单次调用、超时（对外复用给 Bot/Translate） | 不做重试策略与提示词内容 |
| **Memory** | 记忆生成触发、压缩调用、记忆段落渲染 | 不持有项目/记忆 SQL |
| **Mcp** | MCP 工具转换、装配、预算内等待、迟到追加、测试列举 | 不自行实现 MCP 协议 |
| **Skill** | SKILL 过滤装配、索引注入、`read_skill` 执行 | 不负责技能安装与市场发现 |

**`runtimeFingerprint`（装配指纹）机制**：主进程在每轮下发前根据当前模型、指令、工具、MCP、SKILL 等影响装配的配置计算指纹。配置变更**不再粗暴中断或清空正在等待审批的会话运行时**，而是只落库数据，待下一轮对话触发时由指纹变化自动重建 Agent 实例。

#### （2）内置工具大收敛（v1.5 → v2.1 演进）

v2.1 对内置工具面进行了一次极具克制感的重构收敛，显著降低了系统提示与工具 Schema 的常驻上下文占用：

- **`fileTerminal` 组**：从 v1.5 的 8 个细粒度文件工具（`read_file / list_directory / glob_files / search_files / write_file / edit_file / delete_file / move_file`）+ `run_command` + `get_current_time`，**大幅收敛为 `read / write / edit / bash` 4 个核心工具**。
- **`browser` 组**：从 v1.5 的 13 个分散工具，**收口为 `browser_open`（导航/标签/等待）、`browser_read`（读取/快照/截图/诊断）、`browser_operate`（点击/填写/键盘/悬停/拖拽/滚动/上传/对话框）3 个动作式工具**（通过 `args.action` 分发）。
- **`interaction` 组**：`ask_user`（多选项主动询问）。
- **内部 `skill` 组**：`read_skill`（仅在存在启用且被当前 Agent 选中的技能时注册；按许雪里的产品白名单约束**不暴露在「扩展中心 → 内置工具」目录中**——该目录只收录面向用户可独立管理的自有能力，而非运行时注册表镜像；SKILL 已在独立页与 Agent 抽屉中配置，`read_skill` 仅是两级加载的内部胶水工具，同理 RAG 预检索 `search_knowledge` 也不入该目录，仅在开发者会话轨迹中透明展示）。

#### （3）三档资源权限与三层安全闸门

安全控制从「工具装配层」与「执行路径层」双层落地，而非寄希望于提示词约束模型自觉：

1. **三档资源权限**（随会话持久化）：
   - `read-only`（仅可查看）：全局可读；装配层直接剔除写/命令工具，MCP 仅注册服务端声明 `readOnlyHint === true` 的工具。
   - `workspace-write`（工作区内修改，默认）：全局可读；仅项目目录与系统临时目录可直接写入，越界写入进入人工审批。
   - `full-access`（完全权限）：全局读写；但系统关键目录与用户敏感目录（如 `~/.ssh`）依然硬拦截。
2. **三层独立安全闸门**：
   - **权限装配闸门**：按档位与 Agent 工具开关决定是否注册工具；
   - **文件路径规范化闸门**（`guardPath` / `guardPaths`）：递归回落至最近存在祖先并 `realpath`，摊平软链接与 `..` 穿越；技能库目录读取直接放行（区别于启用状态）；
   - **命令危险规则与写操作意图识别闸门**：`bash` 先过危险命令规则库（提权、删根、`curl | sh`、fork 炸弹等直接拒绝）；越界审批只针对**写入用途路径**（重定向目标、`cd/pushd` 切换、写类命令操作数、`--output`/`of=`、`find -delete`），对 `ls/cat/grep/find/stat/du` 等读操作、`/dev/null` 等无害设备、动态展开与 heredoc/正则文本不做误报拦截。

#### （4）内联人机协同机制

- **被动越界审批**（权限审批申请，淡红风险配色）：多个越界目标自动合并为一张卡片，支持「允许一次 / 本会话全部允许 / 拒绝」；会话级信任仅驻内存，重启失效。
- **主动多选询问**（`ask_user` 用户确认，黄色提示配色）：每题 2~20 选项，支持单选/多选+「其他」，多题按 `1/N` 逐题推进。
- **交互形态收敛**：两类交互均**内联占用输入框位置**，不再使用全局模态弹窗；交互队列按会话严格隔离，切换会话不抢占输入区；交互入队触发会话状态切至 `waiting-confirm`，结算后恢复 `running`。
- **无人值守边界**：v1.8 起隐藏输入框内的人机协同模式切换按钮——手动会话默认 `ask-user`，定时任务与 Bot 委派会话强制 `autonomous`。在 `autonomous` 模式下，主进程 `openInteraction` 在推送 UI 与切换状态前即通过 `autoResolver` 同步拦截结算（越界审批返回 `declined`，`ask_user` 返回 `autonomous` 交回模型自行决策），**既不弹审批 / `ask_user` 面板，也不进入 `waiting-confirm` 状态**（会话状态保持 `running`）。

> **就地取舍点**：
> - **不自研协议，复用 Pi SDK**：Agent 循环、模型适配与 MCP 协议全面基于 `@earendil-works/pi-*`，把研发精力集中在产品编排与本地安全边界。
> - **工具面宁少勿繁**：现代强模型对 `read/write/edit/bash` 四件套理解极佳，合并冗余原子工具既省 Token 又降低选错工具概率。
> - **明确声明 `bash` 静态解析不是安全边界**：拒绝叠加脆弱的「只读命令白名单」，坦诚动态展开与解释器脚本无法靠正则穷举。

---

### 3.2 核心域二：扩展中心与能力编排（P0）

扩展中心在 v2.1 统一收口 **Agent / MCP 工具 / SKILL 技能 / 知识库 / 内置工具 / 长期记忆** 六个子页，遵循「**配置归扩展中心、执行归 Harness**」原则。

#### （1）多 Agent 能力配置实体
- Agent 持有：名称、描述、头像、系统指令、知识库引用（`kb_ids`）、SKILL 引用（`skill_ids`）、MCP 引用（`mcp_ids`）与**三类内置工具开关（`fileTerminal / browser / interaction`，落库列 `tool_file_terminal / tool_browser / tool_interaction`）**。
- 首次启动预置「通用助手（默认）/ 编程助手 / 陪伴交流」；默认内置 Agent 与仍被会话引用的 Agent 禁止删除（提示关联会话数）。
- 新建会话 **1:1 强绑定单 Project 与单 Agent 且创建后不可修改**，不支持单会话绑定多个 Agent 或中途切换（多 Agent 协同由上层 Bot 拆解任务并跨会话委派实现）；Agent 能力修改只写库，下一轮按装配指纹生效。

#### （2）MCP 外部工具接入与市场
- 支持远程 **Streamable HTTP** 与本地 **stdio 子进程**两种协议，集成 **mcp.so** 社区检索发现。
- 严格三层解耦：配置层（CRUD、密钥加密、健康回写，不引 MCP 客户端）→ 编排层（连通测试与工具列举）→ 运行时层（连接缓存、调用、`AgentTool` 转换，不感知 DB）。
- **可靠性工程设计**：按配置指纹缓存连接（配置一变即关闭旧 stdio 子进程）；分级超时（装配期 stdio 300s / HTTP 30s、显式测试 30s、列举 30s、调用 60s）+ 失败进入 5 分钟冷却；单服务上限 1000 工具；命名归一为 `mcp_{服务}_{工具}`（总长 ≤ 64 字符，冲突自动加序号）；统一 `sequential` 顺序执行；单服务故障隔离跳过，不阻断对话。

#### （3）SKILL 流程知识与市场
- 定位为「**文件即插件**」的领域流程包：目录 + `SKILL.md`（YAML frontmatter 提供名称/描述/版本）+ 附属脚本/参考文档。
- **目录内容为权威源**：`desk_skill` 仅保存启停状态与来源，支持用户直接拷入技能目录并自动扫描补登记；支持本地目录/Zip 导入（一包多技能，防符号链接逃逸与 Zip Slip）、**skills.sh** 与 **GitHub 仓库**在线安装。
- **提示词经济（两级加载）**：系统提示只注入已启用且被当前 Agent 选中的技能**名称 + 单行描述索引**（显式声明技能内容不得覆盖系统安全规则以防注入），正文与附属文件由模型按需调用 `read_skill` 读取。

#### （4）本地 RAG 知识库（v2.0 核心新增）
- **零外部向量库**：文档解析、分片、嵌入与检索全部留在本机，无需 Redis / Milvus。
- **多格式接入**：支持 Markdown / Text / Word / PDF / PPT（通过 `@firecrawl/anydoc` 解析为 Markdown）；上传先落临时目录解析，成功再移入知识库目录，单文件失败回滚且不影响同批其它文档。
- **分片与向量存储**：按段落切分、超长硬切并保留重叠；嵌入向量以 **Float32 BLOB** 存本地 SQLite（`desk_knowledge_chunk`）；嵌入模型或分片参数变更时自动清空旧向量并重置文档状态，仅改正文时只失效单文档向量。
- **检索编排边界**：主进程在 `runTurn` 派发 Worker 前预执行多库 TopK 余弦相似度检索与全局排序，限制注入总量后拼入**首轮用户提问上下文**；**不进入系统提示词，不影响 `runtimeFingerprint`**；检索过程写 `toolSource='rag'` 工具事件附着首步，便于观测命中片段与降级原因；单库不可用自动降级跳过。

#### （5）双层记忆体系（生成与消费严格解耦）

| 维度 | 短期记忆（会话内压缩） | 长期记忆（项目级沉淀） |
|---|---|---|
| **归属与存储** | 会话级，存 `desk_session`（摘要 + 消息 ID 游标） | 项目级，独立表 `desk_memory`（一项目一条，全局开关控启停） |
| **触发条件** | 每轮结束异步检查：无摘要 / 上下文使用率 ≥ 80% / 摘要后真实用户轮次 ≥ 20 | 每轮结束异步检查：记忆为空 / 距上次生成 > 5 分钟 / 游标后存在新消息 |
| **输入范围** | 旧摘要 + 增量转录（仅用户/助手正文，排除 thinking 与工具结果） | 项目内**每个会话**按时间游标独立查增量，按发生时间排序 |
| **输出结构** | 定长 2000 字符，固定 5 章节（背景与约束 / 目标 / 关键决策 / 进展与产物 / 待办与风险） | 低温度生成、固定 4 章节（用户偏好 / 项目事实 / 关键决策 / 待办与风险） |
| **失效与安全** | 删除消息触及覆盖区自动清空摘要；失败保留旧摘要与游标 | 注入时显式标注「可能过时，以当前指令为准」；删项目级联删除记忆 |

> **就地取舍点**：
> - **RAG 不新增 Harness 第十组件，且拼入首轮提问而非 System Prompt**：既保持 Harness 九组件纯洁性，又保护服务商 Prompt Cache 命中率与 `runtimeFingerprint` 稳定性。
> - **SKILL 采用「索引常驻 + 正文按需」**：避免数个技能全文直接吃掉数万 Token 并互相干扰。
> - **记忆按「项目」而非「全局/单会话」建模**：既能跨同一工程的多次会话持续沉淀偏好与技术决策，又天然避免不同项目上下文互相污染。

---

### 3.3 核心域三：核心对话工作区与持久化恢复（P0）

#### （1）统一会话模型（Message / Step / Event）

v1.9–v2.0 重构彻底告别早期「大 JSON 塞进单条消息」的做法，确立清晰三层语义（**注**：本节仅明确「正文与过程分离、按需加载、观测同源」的需求与边界约束；完整表结构、读写/投影事务流程与聚合实现方案统一放入对应的**详细设计文档**）：
- **`desk_message`（持久层）**：只存用户输入与助手最终正文（及起止时间、附件元数据、父消息 ID）。
- **`desk_message_event`（持久层）**：细粒度记录 `model / tool / notice / retry / error` 执行事件，承载 `step_no`、`llm_data`、`tool_data`、`token_data`。
- **`Step`（渲染聚合层，不落库）**：**1 轮（Turn）包含 1~N 步（Step）**；由渲染层按 `step_no` 实时聚合（1 步 = 1 次真实 `model` 请求 + 同 `step_no` 的 0~M 次工具事件；`notice/retry` 附着最新步不计步，`error` 为末尾合成步）。

**v2.1 性能强化**：进入会话时**仅查询并渲染正文数据**，用户点击展开执行过程时才**异步懒加载事件数据**；同时限制并行渲染会话数量并隔离工具面板渲染，显著降低长会话切换卡顿与内存峰值。

#### （2）核心交互与多模态能力
- **时间线交错渲染**：思考过程（运行中跑马灯吸底、完成后自动收起）、工具调用（icon + 动作摘要 + 参数/状态/耗时，支持单轮多步展开互斥）、最终正文（GitHub 风格代码高亮、Mermaid、KaTeX）。
- **会话发送队列（v1.9）**：会话运行中提交新消息自动入队，当前轮正常结束后无缝触发下一轮，消除等待空转。*（实现与取舍：队列按会话隔离、**仅驻留渲染进程内存、不落库，应用重启即清空**，并在本轮报错 / 手动停止 / 删除会话时主动清空，避免异常中断重启后自动误触发后续指令。）*
- **多模态与会话文件（v1.9 & v2.1）**：上传文件默认落 `<project>/tmp`（同名不覆盖，移除附件同步回收），以统一 `FileCard` 渲染与下载；**智能多模态适配**：`desk_message.attachments_json` 仅存文件元数据、**不存 Base64**；每次发请求或重建历史时按当前模型是否带有 `multimodal` 标签动态决定——支持多模态且为工作区内 ≤ 10MB 真实图片时，实时读盘编码为 `image` 内容块直传（Pi 模型构建时同步声明 `input: ['text', 'image']`），否则回退为工作区相对路径文本（避免纯文本模型 400 报错）；历史窗口裁剪忽略 Base64 字符体积，且摘要 / 记忆 / 错误续写不重复内联图片，兼顾 SQLite 瘦身与同会话中途切换模型兼容。
- **可感知工作台**：右侧会话导航轨（多轮刻度定位）、会话内关键词搜索、输入框底部会话状态信息条（轮次/步数/耗时/生成速度、Token 用量与缓存命中、上下文占用率与分项估算）。

#### （3）三层对话持久化与断点恢复
本地桌面端最大的灾难是「长轮次生成一半应用闪退，整轮白干」。Desk 采用三层落库（涉及 **`desk_message`、`desk_message_event`、`desk_session`** 三张表）保证**已产生内容尽量不丢**：
1. **层 1 · 用户提问即时落库（`startTurn`）**：发送即建轮次（`turnId`）——同事务向 `desk_message` 插入 `user` 行与 `assistant` 占位行，并更新 `desk_session`（`metrics_json.turns + 1`、首次更新 `title`、状态置 `running`），哪怕模型冷启动即崩溃也不丢提问。
2. **层 2 · 完成消息快照重写（`checkpoint` → `replaceTurnMessages`）**：Worker 每次完成一条消息（含工具调用/结果）回传快照，主进程按 `turnId` 幂等 upsert `desk_message_event`（真实 `model` 与 `tool` 事件），更新 `desk_message` 助手行的最终正文/状态/错误/结束时间，并同事务按差值增量更新 `desk_session.metrics_json`（另在 `usage` 事件更新 `context_json`）。
3. **层 3 · 流式草稿 3s 节流落库（`persistRound`）**：聚合 `delta / thinking`，每 3 秒将进行中的正文写入 **`desk_message` 助手占位行**（保持 `status='running'`）；**草稿不写 `desk_message_event`、不生成步骤、不含未完成工具调用**，避免写入半截工具数据。
4. **辅助事件与崩溃自愈**：RAG 预检索、`notice / retry` 写入 `desk_message_event`，失败/中断备注同时追加 `desk_message.content` 并补 `error` 事件；重启或重发加载历史时，`stripUnpairedToolCalls` 自动剔除「有调用无结果」的悬空工具调用，避免供应商因上下文结构非法直接 400 拒绝。

#### （4）核心对话全链路时序图

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户 / Renderer
    participant H as Main: Harness Loop
    participant DB as SQLite 持久化层
    participant K as Plugin: Knowledge
    participant W as Worker: Harness (Pi)
    participant LLM as 模型供应商 API

    U->>H: 发送提问 (或队列自动出队)
    H->>DB: 层1: 写 desk_message(user+assistant占位) & desk_session(turns+1)
    H-->>U: 推送 turn-start (状态切至 running)

    opt Agent 绑定了知识库
        H->>K: 预执行多库 TopK 余弦检索
        K-->>H: 返回命中片段 / 降级提示
        H->>DB: 写入 toolSource='rag' 事件至 desk_message_event
    end

    H->>H: 组装提示词/历史/attachments 并计算 runtimeFingerprint
    H->>W: 下发 RunAgentInput
    W->>W: 指纹变更则按权限与开关重建 Agent (MCP/SKILL/内置工具)

    loop Agent 执行循环 (每步 1 次短连接 LLM 请求)
        W->>LLM: Step N 发起 HTTP/SSE 流式请求 (超时 2min)
        LLM-->>W: 返回 delta / thinking / toolCall 并结束本次流 (HTTP 断开)
        W-->>H: 流式增量 (3s 节流仅更新 desk_message 草稿 - 层3)
        H-->>U: 实时渲染时间线与状态信息条
        W-->>H: message_end 触发 checkpoint (层2: 快照幂等重写)
        H->>DB: upsert desk_message_event + 更新 desk_message / metrics_json

        opt 模型返回了 toolCall，进入本地工具执行阶段
            Note over W,LLM: 本次 LLM 连接已断开，本地工具与 waiting-confirm 挂起期间无网络通信，不触发模型 2min 超时
            opt 写操作 / bash 写目标越界，或调用 ask_user (仅 ask-user 模式)
                W->>H: interaction-request (Worker 本地挂起 Promise)
                H-->>U: 内联审批 / 提问卡片 (状态切至 waiting-confirm)
                U->>H: 允许一次 / 本会话允许 / 拒绝 / 提交选项
                H->>W: interaction-response 唤醒 Promise (恢复 running)
            end
            W->>W: 执行内置工具或 MCP 工具，生成 toolResult
            W-->>H: message_end 触发 checkpoint (写入 tool 事件)
            H->>DB: upsert desk_message_event + 更新 metrics_json
            Note over W,LLM: 下一循环携带 toolResult，向 LLM 重新发起 Step N+1 全新 HTTP 请求
        end
    end

    H->>DB: 终态结算 (completed / failed / aborted)
    par 后台异步维护 (不阻塞下轮)
        H->>W: 检查并生成会话摘要 (≥80% / ≥20轮 / 无摘要)
        H->>W: 检查并沉淀项目长期记忆 (>5min 且有增量)
    end
```

> **通信机制一句话理解**：大模型采用无状态短连接交互——每次返回 `toolCall` 后当次 HTTP/SSE 流即关闭断开；`waiting-confirm` 期间 Worker 仅在本地挂起 `Promise` 等待用户点击（零网络通信、不消耗模型超时）；用户应答恢复 `running` 后，工具执行完毕再携 `toolResult` 发起下一次全新模型请求。

#### （5）会话 Loop 状态机

按生命周期分为**「① 初始态 → ② 执行中 → ③ 静止结果态 + 多轮回环」**三阶段（保留源码真实枚举名 `waiting-confirm`）：

```mermaid
flowchart LR
    subgraph G1["① 初始态 (只经历一次)"]
        IDLE["idle (新建未对话)"]
    end

    subgraph G2["② 执行中 (本轮 Turn 活跃期)"]
        RUN["running (模型生成 / 执行工具)"]
        WAIT["waiting-confirm (暂停等审批 / 选项)"]
        RUN -->|"越界写 / ask_user"| WAIT
        WAIT -->|"允许 / 拒绝 / 已作答"| RUN
    end

    subgraph G3["③ 静止结果态 (停下并记住上轮结果)"]
        OK["completed (上轮正常完成)"]
        FAIL["failed (上轮失败 / 退出 / 崩溃重启)"]
        ABORT["aborted (上轮手动停止 / 超时)"]
    end

    IDLE -->|"发送首条消息"| RUN

    RUN -->|"模型输出完毕"| OK
    RUN -->|"报错 / 退出 / 崩溃重启"| FAIL
    RUN -->|"手动停止 / 超时 / force抢占"| ABORT

    WAIT -->|"手动停止"| ABORT
    WAIT -->|"退出 / 崩溃重启"| FAIL

    OK --> NEXT(["再发下一句 / 队列出队 / 定时或Bot复用"])
    FAIL --> NEXT
    ABORT --> NEXT
    NEXT --> RUN
```

- **流转要点**：① `idle` 仅在会话新建未发送首条消息时出现，之后永不再回 `idle`；② **删除会话**直接物理删除 `desk_session` 行，不属于状态流转；③ 定时任务与 Bot 委派会话固定 `autonomous`，永远不会进入 `waiting-confirm`；④ 应用强杀/崩溃后下次启动时，`settleInterruptedSessions()` 会将库中遗留的 `running` 和 `waiting-confirm` 统一结算为 `failed`。
- **v2.1.1-SNAPSHOT 源码现状注记**（后续详设与改造待修正项）：① Worker 在连续失败 5 次达上限时仅发出 `error` 事件并正常返回 `run-done`，导致主进程将 `desk_session.status` 误落成 `completed`（尽管助手消息本身已正确落为 `error`）；② 用户在 `waiting-confirm` 或 `running` 态点击停止时，主进程可能先短暂写入一次 `completed` 再于 `finally` 覆盖为 `aborted`，存在瞬态状态抖动（可能干扰 `onSessionStatusChange` 订阅方）。

> **就地取舍点**：
> - **`Step` 不落库、事件按需懒加载**：把易变的 UI 展示分组从持久层解耦，同时避免打开长会话时一次性拉取数百 KB 工具输出造成主线程卡顿。
> - **快照重写 + 3s 草稿而非逐 token 写库**：在「绝不整轮丢失」与「避免高频 SQLite 写放大」之间取得务实平衡。

---

### 3.4 核心域四：自动化与 Bot 助理（P0）

这是 XXL-AI-Desk 相对传统聊天套壳工具最显著的差异化护城河——从「人找 AI 对话」升级为「AI 按时机干活、按目标长程负责」。

#### （1）定时任务（Schedule）
- **核心模型**：Cron 表达式（`croner`，本地时区），绑定项目/Agent/模型/推理等级/权限模式与指令。
- **会话策略**：
  - **复用模式**：每次新建会话（「任务名 + 触发时间」固定）或复用上次会话（上次被删或归属不符则自动新建）；
  - **阻塞策略**（同任务串行）：`ignore`（记失败跳过）或 `force`（先登记待执行、终止在途轮次，收尾后按原计划时刻补跑）。
- **可靠性工程体系**：
  - **线程模型**：「单一巡检链（30~600s 可配，默认 60s，异常必续排自愈）+ 任务级调度器 Map + 异步会话执行」；
  - **过期策略**：记录水位 `trigger_last_at`（不回溯历史），计算机关机/休眠错过时按 `ignore`（记跳过日志）或 `runOnce`（仅补跑最近一次）；
  - **超时与并发**：单任务超时主动终止 + 全局最大并发上限 + 悬挂状态巡检兜底结算；
  - **保持电脑不睡眠**：调用 Electron `powerSaveBlocker('prevent-app-suspension')` 仅阻止系统空闲睡眠，允许屏幕熄灭，不越权干预合盖/手动休眠；
  - **日志与无人值守**：每次触发写入 `desk_scheduled_log`，`(task_id, slot_at)` 唯一保证至多一次；会话固定 `trigger_type='schedule'` 且人机模式强制 `autonomous`；删除任务清理日志但保留历史会话。

#### （2）Bot 助理（Super Agent，v2.0–v2.1 核心创新）

Bot 是 Desk 中定位最高的抽象实体——**拥有独立身份、专属指令、长期记忆与巡检周期的常驻个人助理**。

- **「委派 + 监督」双层架构**：Bot **自身不直接持有文件/终端/浏览器工具**，只通过独立 Worker 与用户对话，并持有 **3 个原生协同工具**：
  - `create_task`：将用户需求拆解为带「目标 + 验收标准 + 步骤计划」的任务并委派；
  - `task_command`：控制任务推进、重试、中止等指令；
  - `session_read`：校验绑定项目后读取委派会话的可见正文（截断保留最近 12000 字），用于验收判断。
- **项目会话统筹与复用（v2.1）**：Bot 委派给绑定项目的 Agent 经 Harness `runTurn` 执行；**单任务在同一项目内复用同一 `triggerType='bot'` 会话**，避免任务步骤一多造成侧栏会话爆炸，且每次触发下一步均完整携带「整体目标 + 历史步骤进展 + 新步骤要求」。
- **事件驱动 + 巡检兜底监督闭环**：订阅 `onSessionStatusChange` 在委派会话结束、规划完成、步骤通过/重试/重规划后立即推进下一步；同时由默认 **10s（5~600s）** 巡检链兜底（单轮最多并行 5 任务、`inFlight` 去重）。
- **防死循环熔断**：单步骤尝试上限 **3 次**，任务级重规划/连续失败上限 **20 次**；Bot 委派会话固定 `autonomous`（主进程前置结算，本身不会弹审批或进入 `waiting-confirm`；监督器对 `waiting-confirm` 的单次阻塞提示仅为防御性兜底）。
- **交互克制与规范**：固定 Dock 多任务浮卡（多任务标签切换、新任务自动聚焦、可展开步骤时间线、终态缓慢闪烁 5s 后自动收起），不在对话消息流内堆砌任务卡；完成时发送一条汇总正文（与用户消息一致的对话流体验）。**v2.1 将 Bot 从一级主导航下沉为应用中心可选应用**，不打扰纯对话/编码用户。

```mermaid
flowchart TD
    U["用户向 Bot 提出长程目标"] --> BW["Bot Worker 对话理解 (仅查绑定项目上下文)"]
    BW -->|"调用 create_task"| TASK["生成任务: 目标 / 验收标准 / 步骤计划"]
    TASK --> DOCK["固定 Dock 浮卡展示实时进度"]
    TASK --> DEL["委派项目 Agent (复用同项目 bot 会话)"]
    DEL --> HARNESS["Harness runTurn (autonomous 无人值守)"]

    HARNESS -->|"onSessionStatusChange 即时通知"| SUP["Bot 监督器 (事件驱动 + 10s 巡检兜底)"]
    HARNESS -.->|"10s 巡检看护 (并行≤5, inFlight 去重)"| SUP

    SUP --> READ["调用 session_read 读取会话正文"]
    READ --> CHECK{"对照验收标准评估"}
    CHECK -->|"本步通过且有下一步"| NEXT["携带整体目标+历史进展+新步骤要求触发下一轮"]
    NEXT --> HARNESS
    CHECK -->|"本步失败 (尝试 < 3)"| RETRY["自动重试当前步骤"]
    RETRY --> HARNESS
    CHECK -->|"阻塞或多次失败 (replan < 20)"| REPLAN["重新规划步骤并继续推进"]
    REPLAN --> HARNESS
    CHECK -->|"达到重试/重规划上限"| FAIL["熔断终止并记录失败摘要"]
    CHECK -->|"全部验收通过"| DONE["汇总完整执行结果"]

    DONE --> MSG["发送单条汇总正文消息 + 浮卡闪烁 5s 收起"]
    FAIL --> MSG
```

> **就地取舍点**：
> - **定时任务与 Bot 委派都强制 `autonomous`**：无人值守场景一旦弹审批或 `ask_user`，整个后台自动化将永久挂起；因此主进程入口直接同步结算，既不弹审批 / `ask_user` 卡片，也不触发 `waiting-confirm` 状态。
> - **Bot 做「管理者」而非「全能执行者」**：解耦「目标规划验收」与「项目工程执行」，天然复用项目隔离、Agent 专业能力与 Harness 全套沙箱。
> - **Bot 从一级菜单收进应用中心**：避免把高频实验性/进阶能力强加给所有用户，提升主导航屏效。

---

### 3.5 核心域五：右侧工具面板与会话可观测（P1）

#### （1）右侧统一工具面板（按会话严格隔离）
将原本分散的辅助工具收敛为右侧统一 Tab（固定顺序：**文件 / Git / 终端 / 浏览器**；开启开发者模式追加 **会话观测**），支持像素宽度持久化与一键放大占满正文区：
- **文件面板**：按已展开目录非递归监听（复用通用 `DirectoryWatcher`，50ms 去抖）；CodeMirror 6 多主题代码编辑与查找替换；图片/文本预览与右键快捷操作（系统打开、定位、删除、复制路径）。
- **Git 面板**：项目维度变更文件浏览、Diff 审核、提交与推送，闭环本地 AI 编程审查流程。
- **终端面板**：基于 `node-pty + xterm` 真实系统终端，随项目目录启动，UTF-8 编码规避中文乱码。
- **浏览器面板**：内嵌多标签 WebView（前进/后退/刷新/地址栏搜索兜底/快捷键）；核心亮点是**人机共视**——Agent 调用 `browser_open/read/operate` 操作页面时实时叠加虚拟光标与动作状态提示，并支持非前台窗口截图。

#### （2）开发者会话观测（v1.8–v2.1 重构）
- **四类记录术语边界清晰**：**运行日志**（进程文件按天落盘）/ **会话消息**（`desk_message`）/ **执行事件**（`desk_message_event`）/ **会话观测**（只读聚合视图）。
- **零冗余存储**：取消早期独立的 `desk_llm_trace` 表；观测面板内层固定「**会话信息**」（设置/统计/Token/上下文/摘要）+「**会话轨迹**」（复用 `buildMessageSteps` 按 消息 → 步骤 → 事件 树形查看模型请求与工具细节）双 Tab。
- **低开销策略**：轮询只在面板可见且当前 Tab 激活时运行，折叠消息不查询事件；模型响应与工具结果永久保留，`llm_data.request` 仅开发者模式开启时存储且按保留期清理。

> **就地取舍点**：
> - **取消独立 Trace 表**：观测数据与执行事件本就同源，合一后减少双写负担、消除数据不一致，也让普通用户在开启开发者模式后无需补采历史。
> - **内嵌 WebView + 可视化光标而非纯无头 Playwright**：牺牲了一定的自动化跑分极限稳定性，换取了「免下载数百 MB 浏览器内核」和「用户可实时看到并随时接管 Agent 浏览器动作」的桌面端独特体验。

---

### 3.6 核心域六：多供应商与本地基础设施（P1）

#### （1）多供应商与精细化模型治理
- 统一兼容 OpenAI 协议，首次启动预置 **9 大主流供应商**：OpenRouter、OpenCodeGo、Ollama、Deepseek、阿里云百炼、火山方舟、硅基流动、智谱 GLM、月之暗面 Kimi。
- 支持远程模型列表拉取（`/models`）、连通测试、停用模型前置检测、自定义 Header 与 **`{session}` 会话占位替换**（兼容网关会话粘性），API Key 编解码存储不落明文。
- **精细化模型元数据**：模型类型限定 `chat / embedding / text_to_image`（仅 `chat` 进入会话选择）；能力标签区分 `reasoning`（仅对话模型可用，开启后才展示 `Default / Low / High / Max` 推理等级）与 `multimodal`（决定是否将图片直传为 `image` 内容块）。

#### （2）三层数据目录架构
按「**是否用户数据、是否需备份、是否可清理、是否随数据目录切换**」清晰划分三层目录：

| 目录层级 | 默认位置与核心内容 | 可备份/迁移 | 可安全清理 | 随切换跟随 |
|---|---|---|---|---|
| **业务数据目录** | `~/.config/xxl-ai-desk`（mac/Linux）或 `%APPDATA%\xxl-ai-desk`（Win）：SQLite、`skills/`、`projects/default/`、`knowledge/`、`notes/`、`tmp/log/` | 是（唯一核心资产） | 否（`tmp/` 可清） | 是（支持设置页切换） |
| **本机数据目录** | `runtime/bin/`（内置 Node shim）、`runtime/shell/`（终端 shell 集成） | 否 | 可重建 | 否（绑定本机路径） |
| **系统缓存目录** | Electron `userData` / `sessionData`：Cache、Code Cache、GPUCache、Cookies、Local Storage | 否 | 是（仅丢登录态） | 否 |

#### （3）SQLite 存储治理与「零迁移」升级兼容
- **存储优化（v2.1）**：启用增量空间回收（`auto_vacuum = INCREMENTAL` + `PRAGMA incremental_vacuum`）与 WAL 体积上限（`journal_size_limit = 32MB`）；重启或删除会话后若主库文件超过 **256MB**，则自动回收**已删数据释放的空闲页（`freelist`）**并从文件尾截断还给操作系统。**增量回收不删除任何有效业务数据**，相比全量 `VACUUM` 避免了锁库与双倍磁盘占用；有效数据规模由 7 天清理 `llm_data.request` 及附件/知识库原文件外置磁盘协同控制。
- **零迁移升级兼容策略**：启动时在内存库执行最新 DDL，与磁盘库表/字段对比；若检测到结构不兼容或库损坏：
  1. 关闭连接并自动备份旧库为 `{原文件名}-backup-{yyyyMMdd-HHmmss}`；
  2. 删除旧库及其 `-wal/-shm/-journal`，按最新 DDL 重建并初始化种子；
  3. **主动从备份库按同名字段回填 `desk_provider`**（保住用户最高痛点的供应商与 API Key 配置）；
  4. 弹窗说明重建原因、结构差异、备份文件与日志目录，绝不留白屏。

#### （4）个性化、更新与跨平台分发
- **品牌与主题**：自定义应用名称、Slogan、运行期 Logo（≤ 2MB，不改安装包图标）、会话区背景图（≤ 15MB）与不透明度；浅色 / 深色 / 跟随系统 + 多套主题配色；中英双语。
- **更新检测（v2.1.1）**：由请求 GitHub REST API 改为 **GitHub Release Atom Feed**，规避匿名 IP 高频限流导致检测失败。
- **跨平台打包**：electron-builder 输出 mac（dmg/zip）、win（nsis）、linux（AppImage/deb）；通过 `install-target-deps.cjs` 按目标平台动态补齐可选原生依赖包（如文档解析相关原生二进制），主进程/Worker 对可选原生包采用动态 `import()`。

> **就地取舍点**：
> - **放弃历史 Schema Migration，采用「备份重建 + 回填供应商」**：在 v1.x→v2.x 一周一个大版本的高速迭代期，极大降低了开发心智负担与半成品迁移引发的隐蔽 Bug；代价是对已沉淀大量会话/知识库/记忆/定时任务的长期用户不够友好（见第五章改进建议）。
> - **三层目录解耦**：避免把数百 MB 的浏览器缓存与业务数据库混在一起，让「备份/迁移/切换工作空间」变得极度干净。

---

### 3.7 应用中心与常规子应用生态（精炼篇，P2）

应用中心承担轻量效率工具的托管扩展：
- **核心机制**：单一内置应用注册表、`desk_app_setting` 实现 **安装与启用分离**（安装决定出现在「我的应用」，启用决定是否进入左侧图标栏）；应用设置面板通过注册表解耦（避免反向依赖子应用）；进入子应用页自动隐藏外壳子菜单以最大化工作区。
- **已落地常规子应用**（截至 v2.1，清理了 v1.5 预留的「公众号」占位）：
  - **笔记（Note）**：目录树监听（过滤隐藏项与资源目录）、Markdown 编辑/分屏/预览与滚动联动、浮动文章目录、资源插图、编辑状态前进/后退与多主题样式。
  - **工具箱（Toolbox）**：高频开发小工具集合（如 JSON 格式化等），v2.1 支持模块级状态单例，切换模块后持续保留输入与结果。
  - **翻译（Translate，v2.1 新增）**：独立 Worker 承接单轮流式翻译（复用 Harness 模型适配出口），支持自定义模型、目标语言、翻译风格、个人偏好与术语表；不建业务表、不污染主会话。

---

## 四、许雪里的十大核心设计取舍全景复盘

纵观 `v1.0 → v2.1` 两个多月的密集迭代，许雪里展现出了非常典型的**务实派架构师风格：先守住单人可用性与架构整洁度，宁可大刀阔斧重构与做减法，也不提前堆砌重型基础设施与脆弱兼容层**。

| # | 取舍议题 | 许雪里的选择 | 明确放弃的方案 | 核心收益 | 引入的代价 / 已知边界 |
|---|---|---|---|---|---|
| 1 | **本地存储与向量库** | 单文件 SQLite（含 Float32 BLOB 向量）零外部依赖 | 内嵌 Redis / Milvus 或要求用户自建容器 | 开箱即用、备份迁移只需拷一个目录、可完全离线 | 超大规模知识库（数万分片以上）全量扫描性能有上限 |
| 2 | **内置工具粒度** | v2.1 大做减法：文件终端仅保留 `read/write/edit/bash`，浏览器收敛为 3 个动作工具 | 维持 20+ 细粒度原子工具 | 显著降低系统提示与 Schema Token 占用，提升模型工具选择准确率 | 对极小模型或不支持复杂 action schema 的弱模型略有门槛 |
| 3 | **Harness 架构边界** | 强制 9 组件收口，业务模块只管 CRUD/渲染；配置变更走 `runtimeFingerprint` 下轮重建 | 逻辑散落 Chat/Schedule/Agent；配置保存立即强杀重置运行时 | 复用同一 Loop 给手动/定时/Bot，杜绝误取消在途审批 | 抽象层变重，新增跨进程能力需同步协议与多端契约 |
| 4 | **数据库升级兼容** | 内存库比对 DDL，不兼容则「自动备份 + 重建 + 尽力回填供应商」 | 维护数十个历史版本 `ALTER TABLE` 迁移脚本 | 迭代期极低维护成本，彻底杜绝半升级白屏与脏数据 | 深度用户升级时会话、知识库、记忆与定时任务需从备份手工处理 |
| 5 | **观测与数据加载** | 取消独立 Trace 表，复用 `desk_message_event`；`Step` 不落库；事件展开懒加载 | 独立 `desk_llm_trace` 表全量持久化 + 首屏全量加载 | 消除双写与数据不一致，大幅优化长会话打开速度与内存占用 | 关闭开发者模式后不存 `llm_data.request`，历史请求报文无法回溯 |
| 6 | **RAG 上下文注入点** | 主进程预检索，结果拼入**首轮用户提问上下文** | 拼入 System Prompt 或作为 Harness 新组件 | 保护供应商 Prompt Cache 命中率与装配指纹稳定性，保持 Harness 纯洁 | 检索策略与多轮改写（Query Rewriting）能力较基础 |
| 7 | **UI 入口与交互克制** | 隐藏人机协同切换开关、Bot 下沉为应用中心可选应用、长期记忆归入扩展中心 | 把所有新特性都做成一级菜单与输入框按钮 | 主界面高屏效、低认知负担，新手默认路径清晰 | 高阶用户寻找「长期记忆」「Bot」「自主决策态」需要多一层认知 |
| 8 | **`bash` 命令沙箱** | 仅解析写操作意图防误操作，坦诚拒绝做「只读命令白名单」 | 试图用正则穷举 Shell 语法与只读命令 | 误报率显著下降（不打断日常 `ls/cat/grep`），代码简洁可维护 | 无法防御 `$VAR` 动态展开、`python -c` 等脚本绕过 |
| 9 | **Bot 助理架构** | 「对话监督主体 + 委派项目 Agent 执行」两层解耦（仅 3 个原生工具） | 打造一个直接持有全量工具的单一超级 Agent | 职责清晰、复用既有沙箱与项目隔离、长程状态可验收可熔断 | 委派链路较长，单任务多步时延与 Token 消耗高于直接执行 |
| 10 | **云本形态边界** | 坚持单机单用户离线工作台，与云版彻底解耦 | 将桌面端做成 Web 套壳或内嵌多租户/公开端发布 | 架构极简、本地系统直操体验极佳、无服务端运维包袱 | 当前阶段云版与 Desk 的资产（Agent/SKILL/MCP/知识库）尚未打通同步 |

---

## 五、演进路线与后续优化改进建议（双轨）

### 5.1 官方演进路线（基于 v2.1.1-SNAPSHOT 与官方 TODO LIST）

| 阶段 | 官方规划方向 | 关键要点 |
|---|---|---|
| **近期进行中（v2.1.1）** | 稳定与体验打磨 | Atom Feed 更新检测（已落地）、Bot 主动巡检保活强化（防中断/死循环）、Bot 过程分配步骤细化展示 |
| **中远期核心** | **Goal 长程任务模式** | 任务规划（目标 + 验收标准 + 动态规划步骤）与实例执行（当前步骤/进展/失败巡检/防死循环）正式融入主会话 |
| **中远期生态** | **应用中心统一契约（`app.manifest`）** | 搭建应用宿主托管（路由/i18n 动态挂载），支持指定目录扫描与**外部第三方应用动态加载**（配开发规范与 SKILL） |
| **中远期协同** | **云本结合（SaaS + Desk）** | 复用账号体系、Agent、SKILL、MCP、RAG、模型等资产；Desk 作为云版客户端混合运行本地与云端 Agent |
| **中远期 AI 扩展** | **多模态与流程编排** | Workflow 工作流定义与分布式执行、文生图/图生图、文生视频/图生视频、SKILL 多版本管理与升级切换、**Computer Use** |

### 5.2 独立批判性优化建议（按优先级分级）

跳出官方视角，从真实高频生产使用、安全边界与长期留存角度，提出以下值得优先关注的改进方向：

#### P0｜安全边界、数据可靠性与性能底线

1. **会话信任授权粒度收敛**
   - *现状问题*：`sessionTrusted` 在 `workspace-write` 模式下为「会话级全量放行」，一次误点「本会话允许」可能放大到任意目录的读写与命令执行。
   - *建议方案*：收敛为 **`(目录前缀, 动作类型 read/write/bash)`** 二元授权粒度，并在会话观测或顶部状态栏提供一键撤销当前会话信任列表的入口。
2. **可选的 OS 级轻量沙箱层**
   - *现状问题*：静态路径解析天生无法覆盖 Shell 动态展开、命令替换与解释器脚本（如 `python -c`）。
   - *建议方案*：在不影响默认开箱体验的前提下，为进阶用户提供基于系统原生机制的可选命令沙箱（macOS `sandbox-exec` / Linux `bubblewrap` / Windows Job Object 或受限令牌），真正把「防误操作」升级为「硬隔离」。
3. **升级数据保底能力升级（补齐长期用户留存短板）**
   - *现状问题*：随着知识库、长期记忆、自定义 Agent、定时任务与 Bot 任务的沉淀，用户本地数据价值急剧上升，「备份重建仅回填 `desk_provider`」在正式版进入成熟期后会成为极强的升级痛点。
   - *建议方案*：在 v2.x 核心表结构趋稳后，引入轻量版本化迁移（针对加字段/建新表等无损变更）；若仍保留兜底重建机制，至少将自动回填范围扩大至 **`desk_agent / desk_project / desk_memory / desk_mcp / desk_scheduled_task`**。
4. **本地 RAG 向量检索扩展性与混合召回**
   - *现状问题*：SQLite BLOB 全量余弦扫描在数百篇文档内足够快，但知识库膨胀到数万分片时会带来内存与延迟尖峰；同时纯向量检索对精确代码符号、专有名词命中率偏弱。
   - *建议方案*：引入轻量向量索引（如 `sqlite-vec`）并结合 **SQLite FTS5（BM25 关键词检索）+ 向量 RRF 混合召回**，在保持零外部服务依赖前提下显著提升召回精度与规模上限。

#### P1｜核心 Agent 体验与成本治理

5. **Bot 长程监督的成本熔断与人工接管**
   - *现状问题*：目前防失控仅依赖步数/重试上限（3 次 / 20 次），在昂贵推理模型下 20 轮重规划仍可能烧掉大量费用，且后台静默跑偏时缺少提前介入手段。
   - *建议方案*：新增**任务级 Token / 金额预算上限**、连续相似失败原因聚类检测（比单纯计数更早发现死循环），以及在固定 Dock 浮卡内提供「暂停并人工接管该步骤」按钮。
6. **上下文 Token 统计误差动态校准**
   - *现状问题*：本地估算与各家供应商实际 tokenizer（尤其代码密集与多语种场景）存在偏差，可能导致 80% 会话压缩触发过早或已超窗口才触发。
   - *建议方案*：以供应商返回的真实 `usage.prompt_tokens` 为锚点，按会话/模型记录滑动比例系数，自动修正未回传前的估算值。
7. **会话级临时能力挂载/屏蔽**
   - *现状问题*：当前会话能力完全固化于绑定的 Agent，面对偶发任务需要临时多挂一个 MCP 或屏蔽某个 SKILL 时，只能去改共享 Agent 或复制新 Agent。
   - *建议方案*：支持在单会话内做轻量覆写（临时增减 MCP / SKILL / 知识库），既不污染 Agent 模板，也贴合真实开发高频需求。
8. **知识库增量更新与来源引用溯源**
   - *现状问题*：目前知识库文档缺少与本地源文件的自动同步机制，回答中也缺乏可点击溯源的引用角标。
   - *建议方案*：支持关联本地文档并按内容 Hash 增量重算分块；在注入提示词中携带片段 ID，渲染层将模型引用渲染为可点击预览原文段落的角标。

#### P2｜生态、云本协同与分发体验

9. **macOS 签名公证与静默自动更新**
   - *现状问题*：当前 macOS 安装后需用户手工执行 `sudo xattr -rd com.apple.quarantine` 命令，极大抬高了非技术用户与大众用户的首装流失率。
   - *建议方案*：推进代码签名与公证（或提供 Homebrew Cask / 校验安装脚本过渡），并接入基于 Atom Feed 的下载校验与增量更新流程。
10. **云本资产双向互通协议**
    - *现状问题*：「云本结合」目前停留在概念与品牌层面，桌面端与云版之间尚无任何资产复用通道。
    - *建议方案*：优先定义轻量标准化的 **Agent / SKILL / MCP 导出包格式（JSON/Zip）**，先实现低成本离线互通，再演进到账号级云端同步与混合调度。
11. **外部动态应用（`app.manifest`）的前置安全沙箱**
    - *现状问题*：官方规划在未来开放外部目录扫描动态加载第三方应用。若外部应用直接运行在主渲染进程并获得全量 `DeskApi` 权限，将引入严重供应链风险。
    - *建议方案*：在设计 `app.manifest` 时同步前置规划**声明式权限清单**（文件/网络/模型/会话访问权限）与 iframe/隔离窗口沙箱，做到安全架构先于生态开放。
