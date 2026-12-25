# XXL-AI 云端（XXL-AI-Cloud）深度需求分析文档

> **文档定位**：深度研读 / 开源拆解型需求分析报告（聚焦云端产品定位、核心功能抽象、分布式架构亮点、许雪里的设计取舍与演进洞察；轻化逐字段建表细节与像素级 UI 拆解）。
> **分析基准**：以当前工作区最新 `master`（同步上游 [`xuxueli/xxl-ai`](https://github.com/xuxueli/xxl-ai) **v2.1.1-SNAPSHOT**，云端基准提交 `71aa7ab8`）源码及[官方文档](https://www.xuxueli.com/xxl-ai/)完整形态为准。*（注：本文全部安全/稳定性问题锚点均源自既有云端 E2E 实测，仅作事实挂接，不含源码修改。）*
> **关联文档**：架构总纲见 [XXL-AI-Cloud架构设计文档.md](./XXL-AI-Cloud架构设计文档.md)；已落地详设见 [详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md)、[详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md)；实测证据见 [XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md)、[XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)；桌面端对标见 [XXL-AI-Desk需求分析文档.md](../desk/XXL-AI-Desk需求分析文档.md)。

### 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 文档提交 | 源码基准 |
|---|---|---|---|---|---|
| `v1.0` | `2026-12-25 14:15` | 新增 | 初版落地：对标 Desk 需求分析文档体系，完成 XXL-AI 云端（Cloud）v2.1.1-SNAPSHOT 全景需求拆解、七大功能域矩阵、18 表领域 ER 概念图、十大云端设计取舍与基于 E2E 实测的独立批判优化建议 | 本次新增 | `v2.1.1-SNAPSHOT (71aa7ab8)` |
| `v1.1` | `2026-12-25 15:55` | 迁位 | 镜像归拢至 `docs/cloud/` 目录（详设迁入 `docs/cloud/detail/`），同步修正跨目录相对链接 | 本次同步 | `v2.1.1-SNAPSHOT (71aa7ab8)` |

---

## 一、文档说明与产品顶层定位

### 1.1 产品定位

XXL-AI 定位为「**云本结合（Cloud + Desk）**」双形态的开源 AI Agent 开发平台。其中 **XXL-AI-Cloud（云版 / Web 服务端）** 是面向研发团队与企业业务方的 **多空间、可治理、无状态化分布式 AI Agent 编排与发布平台**：

- **多空间协作与权限治理**：围绕「业务空间（Space）」组织供应商、模型、MCP、SKILL、知识库与 Agent 资产，配合 `XXL-SSO` 登录态与 `XxlRoleEnum` 角色资源枚举，实现团队级统一管理与操作审计。
- **一键发布免登录公开端**：任何完成编排的 Agent 均可生成唯一 UUID 并一键发布为免登录公开对话地址 `/#/chat/{uuid}`，直接面向终端访客（Visitor）提供带附件、工具执行与工作区文件的完整 Agent 体验。
- **无状态分布式流式内核**：通过 Redis Stream 将对话任务队列、结果流续传、活动心跳与分布式记忆归档锁全部外置，使 `xxl-ai-api` 可单包单端口轻装部署，亦可经 Nginx 水平扩容为多节点集群。

### 1.2 云版 vs 本地版（Cloud vs Desk）定位边界对照

云版所有架构取舍的根源，都来自它与本地版（Desk）的清晰分工——**不把云端退化为单机工具，也不强行照搬桌面端的重交互能力（如内嵌浏览器、定时任务与 Bot 总控）**。

| 对比维度 | 云版（Cloud / Web 服务端） | 本地版（Desk / 桌面客户端） |
|---|---|---|
| **产品形态** | B/S Web 应用（单包内嵌前端，支持 Jar 与 Docker Compose 一键部署） | C/S 跨平台桌面应用（Electron 安装包，macOS / Windows / Linux） |
| **服务对象** | 团队——多用户、多业务空间（Space），并面向匿名访客发布 | 个人——单机单用户本地工作台 |
| **核心定位** | Agent 编排、权限治理、一键发布对外服务 | 本地优先、直操本机工程与系统能力、个人长程自动化 |
| **运行与部署依赖** | MySQL 8 + Redis 8（可选 Milvus 向量库）+ `xxl-ai-sample` 示例 MCP | **零外部服务依赖**（单文件 SQLite `xxl-ai-desk.sqlite`） |
| **内核技术栈** | Spring Boot `4.2.1` + Spring AI `2.1.1` + MyBatis + XXL-SSO `2.5.0` + Vue 3 / Element Plus | Electron 45 + Vue 3 + TypeScript + Pi（`1.10.0`）+ `node-pty` / `xterm` |
| **流式与可靠性** | Redis Stream 任务队列 + 结果流（600s）+ SSE 断线无限续传 + 活动心跳 + 31min 失联回收 | IPC 事件流 + `utilityProcess` 隔离 + 三层持久化（即时落库 / 快照 / 3s 草稿） |
| **权限与安全模型** | 多空间授权 + XXL-SSO 登录 + `XxlRoleEnum` 枚举菜单 + 审计日志；公开端 `read-only / workspace-write` + `CSP: sandbox` | 无登录/无角色；三档资源权限 + 路径沙箱 + 命令写操作识别 + 内联人机审批 |
| **知识库（RAG）** | Apache Tika 解析 + RedisSearch（db 0）/ Milvus 双向量库 | 本地 `@firecrawl/anydoc` 解析 + SQLite `Float32 BLOB` 向量检索 |
| **长期记忆维度** | **访客 × Agent**（`xxl_ai_memory`，60s 定时抢锁异步归档） | **项目维度**（`desk_memory`）+ Bot 独立长期记忆 |
| **历史重建语义** | **仅读 `xxl_ai_session_message` 正文**（Event 仅服务展示、指标与观测） | 读 `desk_message` + `desk_message_event` 原始响应与工具结果高保真回放 |
| **独有特色能力** | 一键发布 `/#/chat/{uuid}`、空间/用户/审计治理、分布式集群部署、动态静态文件沙箱托管 | 本地文件/Git/终端/浏览器工作面板、定时任务、Bot 助理、应用中心 |

> **核心判断**：云版追求「**可共享、可治理、可扩展、断线不丢**」，Desk 追求「**零依赖、可直操、可信任、强续航**」。两者共享品牌、领域词汇（Agent / MCP / SKILL / RAG / 统一会话与步骤视图）与极简设计克制感，但在运行时与工程实现上彻底解耦。

---

## 二、全景功能矩阵与核心领域模型

### 2.1 七大功能域全景功能矩阵（v2.1.1-SNAPSHOT）

按产品价值与架构权重，将云端七大功能域划分为 **4 个核心基石域（P0）**、**2 个支撑强化域（P1）** 与 **1 个平台治理域（P2）**（分级表征产品权重而非迭代排期）。

| 功能域 | 核心权重 | 核心子功能点与能力抽象 | v2.1.1-SNAPSHOT 状态与关键特征 |
|---|---|---|---|
| **1. 分布式对话运行时与 SSE 续传** | **P0** | Redis Stream 任务队列、结果流、SSE 断线无限续传、15min 活动心跳与 60s 续期、跨节点 5s 终止感知、30min 超时收尾与 31min 未 ACK 回收、5 次连续失败重试与断流 `truncated` 收敛 | **架构完备**：单包/集群同源，不做启动全量恢复以免误伤他节点；实测暴露 UTC 时钟偏差误杀问题（见 `ARCH-C04`） |
| **2. Spring AI Harness 十组件与沙箱安全** | **P0** | `business / harness` 单向分层、10 个无 Controller 运行时组件、`ChatClient` 程序化构建与三段超时、`Advisor` 链（工具循环 / RAG 追踪 / 请求快照）、`fileTerminal` 四件套、工作区隔离与 `/chat/file/**` 沙箱托管 | **成熟定型**：禁用 Spring AI 自动装配；自建 `OpenAIClient` 管控分段超时；存在多步重复 RAG 与 `step=1` 请求快照缺失（见 `ARCH-C06 / C07`） |
| **3. 多租户空间、鉴权与一键公开端** | **P0** | 业务空间（Space）与用户-空间关联、XXL-SSO 登录态（存 Redis 7 天）、纯枚举菜单 `XxlRoleEnum`（无权限表）、Agent 一键发布 `/#/chat/{uuid}` 与访客标识（Visitor） | **待加固**：主流程闭环，但 E2E 实测暴露跨空间 IDOR、垂直越权与 C 端跨访客越权（见 `ARCH-C01 / C02 / C05`） |
| **4. 扩展中心与能力编排** | **P0** | 多 Agent 能力配置（绑定模型/KB/MCP/SKILL/内置工具/记忆/权限）、MCP 服务（HTTP/stdio + `xxl-ai-sample`）、SKILL 文件树与多根 Zip 导入物化、本地文档 RAG（RedisSearch / Milvus）、访客×Agent 长期记忆异步归档 | **完整闭环**：SKILL 仅 DB 存权威、磁盘按 `.fingerprint` 300s 同步；RAG 复用 `tool` 事件（`source=rag`）不建新表 |
| **5. 核心对话工作区、工具面板与双端观测** | **P1** | `Message / Step / Event` 统一视图（无 `MessagePart` 中间层）、首屏正文按需懒加载、C 端右侧文件面板（3s 刷新 + Range 预览 + 逐段编码）、C 端会话观测与管理端 `SessionTrace` 三层树及批量级联删 | **对齐 Desk**：思考跑马灯、工具单槽位展开、`TraceText` 悬停复制、Markdown 固定识别 `xxl-ai-desk-file://` 前缀 |
| **6. 供应商模型治理与单包容器部署** | **P1** | 9 大预置 OpenAI 兼容供应商、模型类型（`chat / embedding / text_to_image` 预留）与标签（`reasoning / multimodal`）、`context_window=1,000,000`、前端产物流水线内嵌 `classpath:/static/`、Docker Compose（MySQL/Redis/Milvus/API/Sample） | **稳健工程化**：模型无独立名称/状态字段，统一受供应商启停管控；`apiKey` 现状明文落库与回传（见 `ARCH-C03`） |
| **7. 系统管理与审计治理** | **P2** | 用户管理（状态切换/重置密码/空间授权）、系统配置（验证码开关、默认语言、记忆上限，30s 本地 LRU 缓存）、操作/登录审计日志、中英文 i18n 由后端配置同步 | **轻巧实用**：默认 `zh` 由 `loadBaseConfig` 同步，不支持运行时切换；配置更新未主动驱逐本地缓存（见待办 #8） |

### 2.2 核心领域概念分层

云端围绕 5 个核心概念构建多租户 Agent 服务模型，可以概括为一句话：

> **「Space 是租户边界，Agent 是可发布的能力单元，Visitor × Session 是公开端的长程上下文，Event 是展示与观测事实源，Harness 是无状态分布式执行内核。」**

- **Space（业务空间）**：团队级资产与配额隔离边界（供应商、模型、MCP、SKILL、知识库、Agent 均归属单个 Space）。
- **Agent（智能体）**：绑定模型、系统指令、知识库、MCP、SKILL、内置工具类型（当前收敛为 `fileTerminal`）、资源权限与记忆开关的能力实体；发布后对外暴露唯一 `uuid`。
- **Visitor（访客）**：公开端匿名/轻量访客标识（`visitor_id`），与 `Agent` 共同构成工作区隔离目录（`agent_{agentId}/user_{visitorId}`）与长期记忆归属键。
- **Session（会话）**：归属某 `Agent × Visitor` 的多轮对话容器，承载实时状态（`idle / running / completed / failed / aborted`）、指标快照 `metrics_json` 与上下文快照 `context_json`。
- **Harness（运行时引擎）**：`business/harness` 10 个纯能力组件，无 `@RestController`、不校验空间归属、不建元数据表，被管理端探测与公开端对话统一单向调用。

### 2.3 核心领域概念与实体关系图（18 张 MySQL 表）

```mermaid
erDiagram
    SPACE ||--o{ USER_SPACE : "授权成员"
    USER ||--o{ USER_SPACE : "可访问多空间"

    SPACE ||--o{ SUPPLIER : "拥有供应商"
    SUPPLIER ||--o{ SUPPLIER_MODEL : "维护模型(1:N)"

    SPACE ||--o{ MCP : "维护 MCP"
    SPACE ||--o{ SKILL : "维护 SKILL"
    SKILL ||--o{ SKILL_FILE : "树形文件(parent_id)"

    SPACE ||--o{ KNOWLEDGE_BASE : "维护知识库"
    KNOWLEDGE_BASE ||--o{ KNOWLEDGE_DOC : "包含文档"
    SUPPLIER_MODEL ||--o{ KNOWLEDGE_BASE : "提供嵌入模型"

    SPACE ||--o{ AGENT : "拥有 Agent"
    SUPPLIER_MODEL ||--o{ AGENT : "提供会话模型"
    AGENT }o--o{ KNOWLEDGE_BASE : "kb_ids 逗号引用"
    AGENT }o--o{ MCP : "mcp_ids 逗号引用"
    AGENT }o--o{ SKILL : "skill_ids 逗号引用"

    AGENT ||--o{ SESSION : "对外产生会话(1:N)"
    VISITOR ||--o{ SESSION : "发起多条会话(1:N)"
    AGENT ||--o{ MEMORY : "沉淀记忆"
    VISITOR ||--o{ MEMORY : "Agent x Visitor 唯一"

    SESSION ||--o{ SESSION_MESSAGE : "用户提问与助手终稿"
    SESSION_MESSAGE ||--o{ SESSION_EVENT : "仅挂助手消息"

    CONFIG {
        string key "系统键值(验证码/语言/记忆上限)"
    }
    LOG {
        bigint id "操作与登录审计日志"
    }
```

> **核心术语辨析（Turn / Step / Event，云端与 Desk 的关键差异）**：
> - **Turn（轮次）**：**1 次完整用户问答**，对应 `xxl_ai_session_message` 中 1 条 `user`（`parent_message_id = 0`）+ 1 条 `assistant`（`parent_message_id = user.id`）。**云端与 Desk 的本质区别**：云端**历史上下文装配只读取 `xxl_ai_session_message` 正文**，不回放 `xxl_ai_session_event` 中的 `toolCall / toolResult`。
> - **Step（步骤）**：**轮次内 1 次真实模型请求 + 该次响应触发的 0~M 次工具调用**。不建表，由前端 `turnSteps.ts` 按 `step_no` 实时聚合（无 `MessagePart` 中间层）；前置 RAG 检索事件（`source=rag`）属于当前步骤，**不作为轮次分界**，前端展示时稳定置顶于步骤最前。
> - **Event（事件）**：落库在 `xxl_ai_session_event` 中的执行过程原子记录（`model / tool / notice / retry / error`），**仅服务过程展示、指标投影与管理端/C 端会话观测**。

---

## 三、核心功能域深度拆解

### 3.1 分布式对话运行时与 SSE 无状态架构（P0）

云端对话面对多用户并发、长耗时工具执行与浏览器随时刷新/断网三大挑战，通过「**HTTP 请求与生成线程彻底解耦**」实现了无状态水平扩展：

- **任务队列与结果流分离**：
  - `POST /chat/send` 只负责校验、落库占位消息与向 Redis Stream `xxl:ai:chat:tasks` 投递 `{msgId, agentId, sessionId, content}`（消费组 `default-group`，上限 5000 条近似裁剪），**不直接同步跑模型**；
  - 节点内置 `worker.count=4` 消费线程抢占执行，并将增量事件写入独立结果流 `xxl:ai:chat:result:{msgId}`（`stream.ttl=600s`，非终态按半 TTL 续期，终态设 TTL 并清理续期记录与心跳）；
  - 前端 SSE 转发线程（上限 `sse.max=64`）仅阻塞 `XREAD` 结果流转发事件，连接最长 `180s` 断开后由前端携 `msgId + lastEventId` 退避（封顶 3s）**无限自动续传**，后端生成绝不中断。
- **活动心跳与失联回收（不做启动全量恢复）**：
  - 集群部署下若某节点重启时把 DB 内全部 `running` 消息重置为失败，将误杀其他节点正在生成的长任务。因此云端改为：**Worker 执行期维护 `xxl:ai:chat:alive:{msgId}` 心跳**（TTL 15min、非终态事件 60s 节流续期、终态清除）；
  - 仅当「超 30min **且**无活动心跳」才由 SSE/续传时的 `processIfFinished` 结算为超时失败（`timeoutProcess`）；仅当「PEL 空闲超 31min **且**无活动心跳」才由 `reclaimTasks` 执行 `XCLAIM` 回收。
- **跨节点终止与中断保护**：
  - 本地节点直接置 `RunContext.cancelled` → 中断线程 → 取消 shell 进程；
  - 跨节点或排队中任务：数据库先置 `aborted` 并补发终态，执行节点通过独立线程每 **5s** 巡检 DB 状态（`checkCancelled`），发现非 `running` 即自我中止，并临时清除线程中断标记以避免 Lettuce 抛出 `RedisSystemException: Redis command interrupted`。
- **连续 5 次失败重试与断流 `truncated` 收敛**：
  - 与 Desk 的原上下文续写不同，云端每次重试**重新从 DB 装配上下文并重放调用**（最多 5 次、间隔 3s，不区分不可重试状态码/关键字）；
  - 未产生正文即中断 → 进入重试；**已产生正文但未收到结束原因 → 直接按 `truncated` 收敛，不自动续写**（防止重复执行工具或重复下发 SSE）；已收到终止边界（`COMPLETED / TRUNCATED`）后的流尾异常只记 `warn` 忽略。

#### 核心对话分布式全链路时序图

```mermaid
sequenceDiagram
    autonumber
    participant UI as 访客浏览器 (useChatStream)
    participant API as Web 节点 (ChatController)
    participant DB as MySQL 8
    participant R as Redis 8 (Stream + Heartbeat)
    participant W as Worker 节点 (ChatTool)
    participant LLM as 模型供应商 API

    UI->>API: POST /chat/send (uuid, visitorId, sessionId, content, attachments)
    API->>DB: openRound: 插 user + assistant(running) & 会话置 running
    API->>R: XADD xxl:ai:chat:tasks {msgId, agentId, sessionId, content}
    API-->>UI: 建立 SSE 连接, 推送 stream(msgId) + session(running)

    W->>R: XREADGROUP 消费任务 & SET xxl:ai:chat:alive:{msgId} (TTL 15m)
    W->>DB: 读取 Agent/Supplier/历史正文/附件元数据 (动态装配 Media)
    W->>LLM: 流式请求 (经 ToolCalling/RagTrace/ModelRequest Advisor 链)
    loop 多步生成与工具执行
        LLM-->>W: 思考 / 正文 / toolCall / usage
        W->>R: XADD xxl:ai:chat:result:{msgId} (60s 节流续期心跳)
        W->>DB: 3s 节流快照 + 模型/工具事件落库 + 指标投影
        R-->>API: XREAD 结果流增量 (5s 阻塞)
        API-->>UI: SSE 推送 thinking/message/tool/retry/notice/ping
    end
    W->>DB: 条件迁移 running -> 终态 (message & session)
    W->>R: 写 done/error + 清除心跳 + XACK 任务
    API-->>UI: 推送 session(终态) + done/error 并结束连接
    UI->>DB: 回读会话消息列表确保终态一致
```

#### 会话状态机（5 态，无 `waiting-confirm`）

云端面向多用户/匿名访客服务，不支持弹窗阻断式人机审批，因此会话状态机较 Desk 少一个 `waiting-confirm` 态：

```mermaid
flowchart LR
    IDLE["idle (新建未对话)"] -->|"发送首条消息"| RUN["running (队列排队 / Worker 生成中)"]
    RUN -->|"正常完成 / 截断"| OK["completed"]
    RUN -->|"5次失败耗尽 / 30min无心跳超时"| FAIL["failed"]
    RUN -->|"用户终止 / 跨节点5s感知取消"| ABORT["aborted"]
    OK --> NEXT(["再发下一句"])
    FAIL --> NEXT
    ABORT --> NEXT
    NEXT --> RUN
```

> **就地取舍点**：
> - **不做“启动全量恢复 running 会话”**：集群逐节点滚动发布时，启动恢复会误杀兄弟节点的在途长任务；用「心跳 + 阈值回收」把容错精度从节点生命周期提升至任务存活度。
> - **已出正文断流按 `truncated` 收敛不自动续写**：在服务端工具可执行的场景下，盲目续写/重试极易造成重复写文件或重复调用外部接口。
> - **实测现状锚点（`ARCH-C04`）**：`processIfFinished` 用 JVM 当前时间戳减 MySQL `add_time` 且 `submit` 入队前未预置心跳，当 MySQL 容器处于 UTC 而 JVM 为 `Asia/Shanghai` 时会瞬间误杀新消息超时（见 [待办清单 #4](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)）。

---

### 3.2 Spring AI Harness 十组件与工作区沙箱安全（P0）

云端在 `com.xxl.ai.api.business.harness` 下收敛了 **10 个无 `@RestController`、不校验空间归属、不建元数据表**的运行时组件（共 38 个 Java 文件），严格遵守「业务编排归 `business/{module}`、底层运行能力归 `harness`」单向依赖原则。

| 组件包 | 核心类 | 核心职责 | 明确边界（不做什么） |
|---|---|---|---|
| **loop** | `ChatTool / ChatTaskQueueTool / ChatSseMessageQueueTool / ChatAliveTool / ChatEventCodec / ChatEventEnum` | 任务排队、Worker 编排、5 次重试、SSE 转发、心跳与事件 JSON 编解码 | 不暴露 HTTP 接口、不做空间校验 |
| **content** | `ContentTool / AttachmentContentTool` | 系统指令+记忆+权限+交付约定装配、历史 50 条裁剪、10MB 图片 `Media` 与路径块装配 | 不直接操作 DB 写消息、不拼服务器域名 |
| **session** | `SessionTool` | 消息回写、事件写入、条件终态迁移、指标增量投影与全量重建 | 不处理公开端/管理端查询鉴权 |
| **tool** | `ToolAssemblyTool / BuiltinToolCatalog / ToolBinding / ToolCallEvent / ToolCallListener / ToolTraceCallback` | 统一装配 MCP + SKILL + 沙箱工具并追踪回调；静态内置工具展示目录 | 目录类不参与运行时开关判断 |
| **runtime** | `RuntimePathTool / RuntimeToolFactory / FileTerminalTools / SkillShellTracker` | 工作区路径计算、`visitorId` 净化、`Read/Write/Edit/Bash` 装配与 shell 进程取消跟踪 | 不管理技能元数据和上传业务 |
| **model** | `LlmModelFactory / LlmChatTool / ModelRequestAdvisor / ModelStepListener / ChatFinishReasonEnum / SupplierApiTool` | 禁用自动装配程序化构建 `OpenAIClient`（三段超时 1/5/10min、`maxRetries(0)`、`streamUsage(true)`）、流式对话与供应商探测 | 不负责重试策略与空间归属 |
| **memory** | `MemoryTool / MemoryArchiveTool` | 长期记忆注入与 60s 定时 `SETNX` 抢锁归档（5 章节，默认上限 2000 字符） | 不做访客登录/权限治理 |
| **mcp** | `McpClientTool / McpToolFactory` | 远程 HTTP（10s/30s/15s）与本地 stdio（60s/15s）连接探测、`__` 工具命名转换 | 不存 MCP 元数据 CRUD |
| **skill** | `SkillPathTool / SkillSyncTool / SkillToolFactory` | 技能上传临时目录、DB→磁盘按 `.fingerprint` 300s 增量物化与工具挂载 | 不解析上传 Zip 业务与同名校验 |
| **rag** | `RagTool / RedisRagTool / MilvusRagTool / RagTraceAdvisor / DocumentParseTool / KnowledgePathTool` | 云端扩展：Apache Tika 解析、RedisSearch（db 0）/ Milvus 向量化与检索事件装饰 | 不新增独立事件类型与元数据表 |

- **资源权限与沙箱边界（`ResourcePermissionEnum`）**：
  - `0`（仅可查看）：仅装配 `Read`，`shellTools = null`；
  - `1`（工作区内修改，默认）：装配 `Read / Write / Edit / Bash`（`fileTerminal` 四件套，底层复用 `springaicommunity` `FileSystemTools / ShellTools`）；
  - `2`（完全权限）：预留枚举，运行期归一为 `1`。
  - **与 Desk 沙箱的本质差异**：云端文件白名单严格限定为「**当前 `Agent × Visitor` 工作区 + 本次会话技能目录**」（**不做 Desk 的全局读**）；终端目前**不做命令级路径拦截**，仅依赖工作区默认目录与系统提示词约束。
- **工作区静态文件安全托管**：
  - `/chat/file/{uuid}/{visitorId}/{path}` 通过 `WorkspaceFileResourceConfig`（`ResourceHttpRequestHandler`）挂载，由 `ChatFileService#resolve` 完成边界与真实文件校验；非浏览器原生渲染扩展名统一输出 `text/plain`，HTML/SVG 追加 `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups`，全响应附加 `X-Content-Type-Options: nosniff`、`Access-Control-Allow-Origin: *` 与 `CacheControl.noStore()`。

> **就地取舍点**：
> - **禁用 Spring AI 自动装配 + 自建 `OpenAIClient`**：规避默认 `60s` 超时误杀长流，并关闭 SDK 内部重试避免与业务 5 次重试叠加放大成本。
> - **与 Desk 对齐 `fileTerminal` 四件套**：放弃细粒度原子文件工具堆砌，显著降低常驻工具 Schema Token 占用。
> - **静态托管加 `CSP: sandbox`**：允许访客在线预览 Agent 生成的 HTML 报表/SVG 图表，同时隔离同源防止 XSS 窃取登录态或调用管理接口。

---

### 3.3 多租户空间、XXL-SSO 鉴权与一键公开端发布（P0）

- **业务空间隔离模型**：管理端所有资产（供应商/模型/MCP/SKILL/知识库/Agent/会话/记忆）均归属 `xxl_ai_space`，用户通过 `xxl_ai_user_space` 获得多空间授权，请求经请求头 `xxl-space-id` 切换当前工作空间。
- **纯枚举 RBAC 权限体系（下线数据库菜单表）**：
  - `XXL-SSO 2.5.0` 管理登录会话（存 Redis `xxl_sso_user:`，默认 7 天）；
  - 彻底移除 `xxl_ai_resource / xxl_ai_role_res` 权限表，改为在 `XxlRoleEnum#buildRoleResources` 按 `ADMIN / USER` 两个角色直接注册 `MenuVO` 树（首页、Agent、会话和记忆、扩展中心、RAG 知识库、供应商模型、帮助中心为公共菜单；系统管理 4 项仅 `ADMIN` 可见）。
- **一键发布公开端（`/#/chat/{uuid}`）**：
  - Agent 发布后生成唯一 32 位 `uuid`，所有 `/chat/**` 接口标注 `@XxlSso(login = false)`；
  - 访客首次打开由 `/chat/visitor/create` 分配 `visitor_id`（存 `xxl_ai_visitor`）并存于浏览器本地，支撑免登录多轮会话、工作区文件隔离与长期记忆沉淀。

> **就地取舍点**：
> - **菜单资源纯枚举化**：对于中小型开源团队管理后台，代码内枚举注册省去了复杂的动态权限配置与 SQL 菜单迁移脚本，前后端路由由 `adaptMenusToRoutes` 自动映射，开箱极简。
> - **安全现状锚点（`ARCH-C01 / C02 / C05`）**：当前源码在空间 ID 复核、系统配置/日志接口权限注解及 C 端 `sessionId` 访客归属校验上存在 10 项实锤越权漏洞（详列 [待办清单 #1/#2/#5](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)），上线生产前必须闭环。

---

### 3.4 扩展中心与能力编排（P0）

- **多 Agent 实体**：持有名称、介绍、模型供应商/模型 ID、系统指令、`kb_ids / mcp_ids / skill_ids / tool_types`（逗号分隔，统一走 `IdListUtil#parseLongIds`）、记忆开关、资源权限、发布状态与 `uuid`。首次初始化预置 5 个示例 Agent（Hi Agent / 小玥 / 三体知识问答 / PPT 专家 / 热点新闻）。
- **MCP 外部工具与示例服务**：支持远程 **Streamable HTTP**（建连 10s / 请求 30s / 初始化 15s）与本地 **stdio**（请求 60s / 初始化 15s），工具名以 `__` 分隔服务与工具名。独立模块 `xxl-ai-sample`（端口 `8091`，端点 `/sample/mcp`）提供 `@McpTool` 注解式 `get_current_time` 与 `calculator` 作为开箱联调样例。
- **SKILL 文件树与多根 Zip 导入**：
  - 数据库存储权威文件树（`xxl_ai_skill` + `xxl_ai_skill_file`，`SKILL.md / scripts/ / reference/` 为锁定骨架）；
  - 上传仅限 `.zip`（≤ 20MB，条目 ≤ 1000、单文件 ≤ 5MB、总解压文本 ≤ 50MB），由纯计算 `SkillArchiveParser` 解析多根技能与 SnakeYAML `SafeConstructor` frontmatter，校验通过后单事务落库；
  - `SkillSyncTool` 定期（300s）比对 `.fingerprint` 将 DB 技能树异步物化至 `{runtime.root}/space_{spaceId}/skills/skill_{skillId}/`，供模型工具按需读取执行。
- **RAG 知识库（双向量库可切换）**：
  - 支持 `xxl-ai.rag.store=redis`（默认，依赖 **RedisSearch，仅限 db 0**）或 `milvus`；
  - `DocumentParseTool` 借 Apache Tika 解析 `doc/docx/ppt/pptx/pdf/txt/md`；
  - 默认 `chunk_size=500 / chunk_overlap=50 / top_k=5`；检索由 `RagTraceAdvisor` 装饰 `QuestionAnswerAdvisor`，把检索过程写为 `source=rag` 的 `tool` 事件并置顶展示于步骤内。
- **访客 × Agent 长期记忆**：
  - `MemoryArchiveTool` 每 **60s** 心跳触发，以 Redis `SETNX` 抢锁 `xxl:ai:memory:archive:lock`（TTL 60s）避免多节点重复归档；
  - 按 `last_msg_id` 增量水位线读取未归档消息，经 `LlmChatTool.ChatCallbacks.NONE` 提炼 5 章节（用户画像 / 偏好习惯 / 关键事实 / 目标与意图 / 近期进展）Markdown 记忆（上限读配置 `memory.content.max.length`，默认 2000 字符）。

> **就地取舍点**：
> - **SKILL 采用“DB 权威 + 磁盘物化”**：与 Desk 的“目录权威”相反，云端支持多节点无共享存储部署，必须以 MySQL 为唯一数据源，各节点通过指纹按需同步本地副本。
> - **默认 RedisSearch 零新增中间件**：单机/中小企业部署只需 MySQL + Redis 即可跑通完整 RAG 链路，大规模场景再平滑切至 Milvus。

---

### 3.5 核心对话工作区、工具面板与双端观测（P1）

- **统一 `Step[]` 渲染模型（无 `MessagePart` 中间层）**：
  - `chat/types/step.ts` 定义 13 种 `StepKind`（`thinking / answer / notice / retry / error / mcpTool / skillLoad / runCommand / fileRead / fileWrite / fileEdit / ragSearch / unknownTool`）；
  - `turnSteps.ts` 提供唯一构建器——落库态 `buildMessageSteps` 与实时流四函数（`applyThinking / appendContent / applyTool / appendNotice`）写入同一 `Step[]` 结构，保证刷新前后视觉一致；
  - `ragSearch` 在同一步骤内固定稳定置顶于模型思考与回答之前；思考支持跑马灯（尾部 120 字）与吸底滚动。
- **首屏按需懒加载**：C 端 `msgList` 与管理端 `/session/msgList` 均只返回消息正文，点击展开某助手消息时才调用 `msgEvents` 按 `messageId` 异步补载事件。
- **右侧工作区文件面板与观测 Tab**：
  - 默认宽 50%，支持拖拽与放大；文件树 3s 静默刷新（切离 Tab 即停），文本预览走 HTTP `Range` 取前 10MB，右键复制工作区相对路径；
  - Markdown 固定识别前缀 `xxl-ai-desk-file://`，逐段编码后映射为 `/chat/file/{uuid}/{visitorId}/{path}`（避免整段编码 `%2F` 被 Tomcat 拒绝）；
  - C 端 `SessionObservationPanel` 展示会话统计、TPS、缓存命中与上下文分项（3s 轮询）；管理端 `SessionTrace` 复用同一 `buildMessageSteps` 展示「消息 → 步骤 → 事件」三层树，支持单条/批量事务级联删除并按时间正序分页。

---

### 3.6 多供应商治理与单包容器基础设施（P1）

- **9 大预置 OpenAI 兼容供应商**：OpenRouter、OpenCodeGo（默认配置 `{session}` 请求头占位）、Ollama、Deepseek、阿里云百炼、火山方舟、硅基流动、智谱 GLM、月之暗面 Kimi。
- **精细化模型治理**：模型标识 `model` 为展示与搜索唯一来源（无独立 `name`/`status` 列，启停统一由供应商管控）；`context_window` 默认 `1,000,000`；类型限定 `chat (0) / embedding (1) / text_to_image (2 预留)`；标签 `reasoning`（仅 metadata 展示）与 `multimodal`（决定是否将 ≤10MB 图片作为 Spring AI `Media` 直传 LLM）。
- **单包内嵌与 Docker Compose 部署**：
  - 开发期前后端分离（`3000` 代理 `/api → 8080`）；发布期 `npm run build && npm run sync:dist` 将前端产物打入 `xxl-ai-api/src/main/resources/static/`，实现**单 Jar 单端口**对外；
  - `docker/docker-compose.yml` 编排 `mysql:8.4` + `redis:8.2` + `xxl-ai-api` + `xxl-ai-sample`（另附 `docker-compose-milvus.yml` 可选栈）。

> **就地取舍点**：
> - **Hash 路由 + 静态内嵌单包**：省去了独立 Nginx 托管前端与 History 模式回退配置的运维成本，大幅降低开源用户首次部署门槛。
> - **安全现状锚点（`ARCH-C03`）**：`xxl_ai_supplier.api_key` 当前明文落库且管理端列表/详情明文回传，必须优先脱敏与加密落盘。

---

### 3.7 系统管理与运维治理（P2）

- **用户与空间授权**：管理员维护账号启停、密码重置与多空间授权矩阵。
- **系统配置与 i18n**：内置登录验证码开关（`system.login.captcha.enabled`）、界面语言（`system.i18n.language`，默认 `zh` 经 `loadBaseConfig` 同步，不支持运行时切换）与长期记忆最大长度（`memory.content.max.length`）；采用 30s 本地 LRU 缓存（注意：当前更新/删除未主动驱逐缓存，见待办 #8）。
- **审计日志**：记录登录与核心管理操作（`xxl_ai_log`），支撑团队追溯。

---

## 四、许雪里的十大云端核心设计取舍全景复盘

| # | 取舍议题 | 许雪里的选择 | 明确放弃的方案 | 核心收益 | 引入的代价 / 已知边界 |
|---|---|---|---|---|---|
| 1 | **分布式流式架构** | Redis Stream 任务队列 + 结果流（600s）+ 无限自动续传 | 内存 `SseEmitter` 直连线程或引入 Kafka/RocketMQ | 零额外 MQ 运维成本即可支持多节点水平扩容与断线续传 | 需自维护 TTL 续期、心跳、5s 取消感知与 31min 回收逻辑 |
| 2 | **部署打包形态** | 前端产物内嵌 `classpath:/static/` + Hash 路由，单包单端口 | 强绑定前后端分离双容器与 History 回退配置 | 开源用户一条 `java -jar` 或 Compose 即可拉起完整服务 | 静态资源升级需随 API 发版（大流量场景仍建议前置 CDN/Nginx） |
| 3 | **RBAC 权限模型** | 下线菜单/角色关联表，改 `XxlRoleEnum` 纯枚举注册 | 维护 `resource / role_res` 动态菜单树与 SQL 迁移 | 架构极简、零脏权限数据、角色菜单变更随代码版本管理 | 无法在运行期零发版动态自定义任意细粒度角色 |
| 4 | **历史上下文重建** | **仅读 `xxl_ai_session_message` 正文**，Event 仅服务观测与指标 | 像 Desk 一样每次高保真回放全量 `toolCall / toolResult` | 上下文体积可控、避免历史脏工具结构触发模型 400 | 跨轮次继续追问上一轮工具原始返回细节时，信息保真度低于 Desk |
| 5 | **流式中断收敛** | 未出正文重试 5 次；已出正文断流直接 `truncated` 不续写 | 对所有断流都盲目自动重放或续写整轮 | 规避服务端工具被重复执行（如重复写文件/发请求）与 SSE 重复输出 | 用户在长文本中途断流后需手动点击继续追问 |
| 6 | **节点重启容错** | 不做启动全量恢复，改「活动心跳 + 30/31min 无心跳回收」 | 应用启动即把库中所有 `running` 消息重置为失败 | 集群滚动发版绝不误伤兄弟节点的在途长任务 | 失联 worker 留下的孤儿消息最长需等待 30min 才超时收尾 |
| 7 | **向量数据库选型** | 默认 RedisSearch（零新组件），`xxl-ai.rag.store` 可切 Milvus | 强制要求部署 Milvus / Qdrant / Elasticsearch | 中小部署栈极简（MySQL + Redis 即可跑通完整 RAG） | RedisSearch 强绑定 `db 0`；超大规模文档需切换 Milvus |
| 8 | **Spring AI 集成方式** | 禁用自动装配，自建 `OpenAIClient` 程序化构建 `ChatClient` | 直接依赖 `spring.ai.openai.*` 自动配置与默认超时 | 精准控制 1m/5m/10m 三段超时、关闭 SDK 重试、开启 `streamUsage` | 需自行跟进 Spring AI 大版本内部 API 与 `ToolCallingManager` 行为变化 |
| 9 | **SKILL 存储权威** | MySQL `xxl_ai_skill_file` 为权威源 + 磁盘 300s `.fingerprint` 物化 | 仅存服务器本地目录（无法多节点同步） | 天然支持多容器无共享存储扩容与 Web 在线编辑文件树 | DB 与磁盘之间存在最高 5min 的弱一致性同步窗口 |
| 10 | **工具沙箱与文件托管** | `fileTerminal` 仅 4 工具 + 仅工作区/技能目录白名单 + `CSP: sandbox` | 暴露 20+ 细粒度工具、开放全局读或同源直出 HTML | 省 Token、防越界读取服务器文件、隔离生成页面 XSS 风险 | 终端 `Bash` 缺乏 OS/命令级硬隔离，多租户强安全场景必须引入容器沙箱 |

---

## 五、演进路线与基于 E2E 实测的独立批判优化建议

### 5.1 官方演进路线方向（结合云本协同与 README 规划）

| 阶段 | 演进方向 | 关键要点 |
|---|---|---|
| **近期修复（v2.1.1+）** | 安全加固与缺陷清零 | 修复跨空间 IDOR、垂直越权、明文 `apiKey`、C 端访客越权与 UTC 时区误杀（PR `#26` 已提）；优化重复 RAG 与 `step=1` 请求快照 |
| **中期协同** | **云本结合（SaaS + Desk）** | 统一账号体系，打通 Agent / SKILL / MCP / RAG / 供应商模型资产双向同步与混合调度 |
| **中远期扩展** | **编排与多模态** | Workflow 工作流定义与分布式执行、文生图/图生图（落地 `TEXT_TO_IMAGE` 预留类型）、视频生成与 SKILL 多版本管理 |

### 5.2 独立批判性优化建议（按优先级分级，锚定 E2E 实测）

#### P0｜阻断生产上线：安全边界与稳定性底线

1. **补齐多租户空间归属校验，根治 7 项跨空间 IDOR（`ARCH-C01` / 待办 #1）**
   - *现状问题*：Controller 虽验请求头 `xxl-space-id`，但 Service 按主键读写/删除/发布未复核目标记录的 `space_id`，普通用户可越权操作甚至窃取其他空间资产。
   - *建议方案*：所有按 `id / ids` 的业务 Service 强制传入 `spaceId`，在 SQL `WHERE` 子句层完成联合过滤，杜绝仅靠 Controller 头校验。
2. **补全系统管理垂直越权注解（`ARCH-C02` / 待办 #2）**
   - *现状问题*：`ConfigController` 与 `LogController` 仅标 `@XxlSso`，普通用户可直接访问系统配置与审计日志。
   - *建议方案*：补全 `@XxlSso(permission = "system:config")` 与 `@XxlSso(permission = "system:log")`，并建立接口权限回归单测矩阵。
3. **供应商 `apiKey` 脱敏回传与静态加密（`ARCH-C03` / 待办 #3）**
   - *现状问题*：明文落库且 `GET /supplier/{load,pageList}` 明文回传；叠加 IDOR 可被一键导出全平台密钥。
   - *建议方案*：管理端返回掩码（如 `sk-****xxxx`），更新时忽略掩码占位符；落库引入基于外部密钥注入的 AES-256-GCM 静态加密。
4. **C 端公开会话接口强制归属校验（`ARCH-C05` / 待办 #5）**
   - *现状问题*：仅凭递增整数 `sessionId` 即可跨访客读取他人完整对话。
   - *建议方案*：所有 `/chat/session/*` 公开接口强制复核 `uuid + visitorId` 与会话归属一致，并评估引入不可枚举的会话随机令牌。
5. **消除异源时钟误杀与队列无心跳竞态（`ARCH-C04` / 待办 #4）**
   - *现状问题*：MySQL UTC `add_time` 与 JVM `Asia/Shanghai` 相差 8h，新消息入队未预置心跳即被误判为“超时 30min”。
   - *建议方案*：合入 PR `#26` 方案——超时判定优先使用 JVM 同源的 `started_at`，且 `submit` 入队前预置 `markAlive(msgId)`。

#### P1｜成本、性能、可观测与硬隔离

6. **轮次级 RAG 检索缓存复用（`ARCH-C06` / 待办 #6）**：在 `RagTraceAdvisor` 按 `(messageId, query)` 做轮次内缓存，消除多步工具循环内 2x–5x 的重复 Embedding 与检索成本。
7. **修复 `ModelRequestAdvisor` 漏抓 `step=1` 快照（`ARCH-C07` / 待办 #7）**：排查 `StepBuffer` 初始化与 `onModelRequest` 回调顺序，确保每轮首步请求快照完整落库，并评估 `llm_data.request` 的保留期清理策略（对齐 Desk 的 7 天生命周期）。
8. **配置缓存主动失效与分布式广播（待办 #8）**：`ConfigServiceImpl#update/delete` 成功后立即驱逐本地 30s LRU 缓存，多节点场景配合 Redis Pub/Sub 广播失效。
9. **终端工具 `Bash` OS 级沙箱加固**：云端多租户共享同一后端宿主时，仅靠工作目录与提示词无法阻止 `Bash` 访问宿主环境变量或其它访客目录。建议面向公网多租户部署提供 Docker/nsjail/gVisor 隔离执行后端，或默认对公开端强制 `READ_ONLY`。

#### P2｜记忆质量、集群验收与生态演进

10. **长期记忆提炼质量优化（待办 #9）**：提示词明确要求保留显式编号/暗号/版本号，并精简寒暄描述避免单轮即逼近 2000 字符上限。
11. **补齐自动化测试与多节点集群压测**：当前 `xxl-ai-api` 单元测试覆盖极薄（仅 3 个测试类），`xxl-ai-ui` 尚无单测；建议引入 CI 回归用例并补签双节点跨节点取消、31min 失联回收及 Nginx SSE `X-Accel-Buffering: no` 验收。
12. **云本资产导出导入标准化**：优先定义与 Desk 通用的 `Agent / SKILL / MCP` JSON/Zip 导出包协议，先打通离线互通，再演进到账号级云端同步。
