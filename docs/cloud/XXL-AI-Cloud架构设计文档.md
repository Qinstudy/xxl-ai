# XXL-AI 云端（XXL-AI-Cloud）系统架构设计文档

> **文档定位**：承接后续详细设计的**系统架构总纲（架构 + 关键契约骨架版）**——聚焦部署拓扑、分层边界、核心动态运行流、Redis 键空间与接口骨架、表级归属及架构不变式。**本文不含逐字段 DDL、逐个接口全参数与具体函数/组件实现**（均留待 `docs/cloud/detail/` 下各篇详设展开）。
> **分析基准**：以当前工作区最新 `master`（同步上游 [`xuxueli/xxl-ai`](https://github.com/xuxueli/xxl-ai) **v2.1.1-SNAPSHOT**，云端基准提交 `71aa7ab8`）源码为准；严格 **100% 纯现状源码逆向**，不含目标态改造方案。
> **关联文档**：上位需求见 [XXL-AI-Cloud需求分析文档.md](./XXL-AI-Cloud需求分析文档.md)；详设进度见本文 `§5.3`；E2E 实测与缺陷台账见 [XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md)、[XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)；桌面端架构对标见 [XXL-AI-Desk架构设计文档.md](../desk/XXL-AI-Desk架构设计文档.md)。

### 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 文档提交 | 源码基准 |
|---|---|---|---|---|---|
| `v1.0` | `2026-12-25 14:15` | 新增 | 初版落地：云端系统架构总纲（5 张静态架构图 + 6 张端到端动态流 + Redis/SSE/接口/18 表契约骨架 + 10 条架构不变式 + 7 项实锤偏差锚点 `ARCH-C01..C07` + 5 篇详设拆分规划） | 本次新增 | `v2.1.1-SNAPSHOT (71aa7ab8)` |
| `v1.1` | `2026-12-25 15:55` | 迁位 | 镜像归拢至 `docs/cloud/` 目录（详设迁入 `docs/cloud/detail/`），同步修正路径说明与跨目录相对链接 | 本次同步 | `v2.1.1-SNAPSHOT (71aa7ab8)` |

---

## 一、架构总览与设计基石

XXL-AI-Cloud 采用「**单包内嵌、无状态水平扩展、Redis Stream 解耦、多空间治理**」的 Web 服务端架构。面对「多租户资产编排」「匿名访客高并发流式对话」「长耗时工具执行与浏览器断线」「集群发版不误杀在途任务」四类核心诉求，系统确立了 **4 条架构基石**：

1. **HTTP 转发与 Worker 生成彻底解耦**：`POST /chat/send` 只负责校验落库与向 Redis Stream 投递任务；节点内独立 Worker 线程消费任务并向结果流写增量；SSE 连接线程仅负责转发与续传，连接断开绝不中断后端生成。
2. **`business / harness` 单向分层与 10 组件收口**：全部对外 Controller、空间校验与业务编排落在 `business/{module}`；底层模型、流队列、MCP、RAG、技能物化与文件沙箱全部收敛在 `business/harness`（10 个包、38 个 Java 文件，无 `@RestController`、不建元数据表）。
3. **统一会话模型与按需加载**：`xxl_ai_session / xxl_ai_session_message / xxl_ai_session_event` 三表分离；历史上下文装配**仅读 `message` 正文**；首屏与分页只返回正文，展开过程才按 `messageId` 异步拉取事件；前后端均无 `MessagePart` 中间层。
4. **单包内嵌与零重型前置依赖**：部署期将 Vue 3 构建产物同步至 `classpath:/static/`，配合 Hash 路由实现单 Jar 单端口对外；默认使用 MySQL 8 + Redis 8（含 RedisSearch，db 0），仅在超大规模向量检索场景可选启用 Milvus。

---

## 二、静态架构设计（5 张核心架构图）

### 2.1 图 1｜云端全栈部署与无状态集群拓扑图

```mermaid
flowchart TB
    subgraph CLIENT["客户端层"]
        ADMIN_B["管理端浏览器 (/#/dashboard · /agent · /session ...)"]
        VIS_B["公开端访客浏览器 (/#/chat/{uuid})"]
    end

    subgraph EDGE["接入层 (可选)"]
        NGX["Nginx / 负载均衡 (关闭 SSE 缓冲 X-Accel-Buffering: no)"]
    end

    subgraph APP["无状态应用集群 (单包单端口 8080, 内嵌 xxl-ai-ui dist)"]
        API1["xxl-ai-api 节点 1 (worker=4 / sse.max=64)"]
        API2["xxl-ai-api 节点 N (worker=4 / sse.max=64)"]
    end

    subgraph INFRA["共享基础设施层"]
        MYSQL["MySQL 8.4 (18 张 xxl_ai_* 表, utf8mb4)"]
        REDIS["Redis 8.2 (db 0: SSO + Stream 任务/结果 + 心跳 + 记忆锁 + RedisSearch)"]
        MILVUS["Milvus (可选, xxl-ai.rag.store=milvus)"]
    end

    subgraph FS["运行时磁盘目录 (xxl-ai.runtime.root)"]
        DIRS["space_{id}/skills/ · projects/agent_{id}/user_{visitorId}/ · knowledge/ · tmp/"]
    end

    subgraph EXT["外部 AI 与工具服务"]
        LLM["OpenAI 兼容模型供应商 API (9 大预置)"]
        SAMPLE["xxl-ai-sample 示例 MCP (:8091 /sample/mcp)"]
        MCP_EXT["第三方 HTTP / 本地 stdio MCP 服务"]
    end

    ADMIN_B --> NGX
    VIS_B --> NGX
    NGX --> API1
    NGX --> API2
    API1 --> MYSQL
    API2 --> MYSQL
    API1 --> REDIS
    API2 --> REDIS
    API1 -.->|"可选"| MILVUS
    API2 -.->|"可选"| MILVUS
    API1 --> DIRS
    API2 --> DIRS
    API1 --> LLM
    API2 --> LLM
    API1 --> SAMPLE
    API1 --> MCP_EXT
```

> **多节点共享提示**：`xxl-ai-api` 的数据库、SSO 登录态、任务队列、结果流、心跳与记忆归档锁均已外置，支持水平扩容；但 `projects/`（访客工作区附件与产出文件）默认落在本地 `xxl-ai.runtime.root`，多节点部署时需挂载共享卷（NFS/PVC）或启用粘性路由，否则文件预览/下载会出现节点本地文件不一致。

---

### 2.2 图 2｜前后端工程分层与 `business / harness` 单向依赖架构图

```mermaid
flowchart TB
    subgraph UI["xxl-ai-ui (Vue 3 + Element Plus + TypeScript + Vite, 开发 :3000)"]
        UI_FW["modules/framework/{auth, system, dashboard, help, common}"]
        UI_BIZ["modules/business/{agent, chat, knowledge(base/doc), mcp, memory, session, skill, space, supplier, tool}"]
        UI_I18N["i18n/locales/{zh, en}.json + utils/{fileTypes, markdown}"]
    end

    subgraph FW["xxl-ai-api: framework 平台底座"]
        FW_SSO["XXL-SSO 2.5.0 鉴权与 XxlRoleEnum 纯枚举菜单"]
        FW_SYS["system/{user, config, log} + Response / GlobalException"]
        FW_UTIL["IdListUtil / I18nUtil / DateTool"]
    end

    subgraph BIZ["xxl-ai-api: business 10 大业务域 (全部 Controller & 业务编排)"]
        B_SPACE["space / supplier / agent"]
        B_EXT["mcp / skill / knowledge / tool"]
        B_CONV["chat (公开端 4 Controller + 静态挂载) / session / memory"]
    end

    subgraph HARNESS["xxl-ai-api: business/harness (10 组件 · 38 Java 文件 · 无 Controller)"]
        H_LOOP["loop (队列/SSE/心跳/编排/编解码)"]
        H_CORE["content / session / model / tool / runtime"]
        H_EXT["mcp / skill / rag / memory"]
    end

    subgraph SAMPLE["xxl-ai-sample (:8091)"]
        S_MCP["@McpTool: get_current_time / calculator"]
    end

    UI_FW --> FW_SYS
    UI_BIZ --> B_SPACE
    UI_BIZ --> B_EXT
    UI_BIZ --> B_CONV

    B_SPACE --> FW_UTIL
    B_EXT --> HARNESS
    B_CONV --> HARNESS
    B_SPACE -->|"evictAgent / SupplierApiTool"| HARNESS
    HARNESS -.->|"按 ID 只读元数据 Mapper/Service"| B_SPACE
    HARNESS -.->|"只读元数据"| B_EXT
    H_EXT -->|"Streamable HTTP"| S_MCP
```

> **分层依赖硬约束**：`business/{module}` 禁止直接依赖 Spring AI / Milvus / MCP SDK / Redis（除平台基础封装外），禁止新增 `client/rag/tool/stream` 等运行时子包；`business/harness` 禁止定义 `@RestController`、禁止校验空间归属、禁止新增元数据表。

---

### 2.3 图 3｜Spring AI Harness 十组件、Advisor 链与工作区沙箱架构图

```mermaid
flowchart TB
    subgraph H10["business/harness 十组件总览 (38 个 Java 文件)"]
        C_LOOP["1. loop (6L/文件): ChatTool · ChatTaskQueueTool · ChatSseMessageQueueTool · ChatAliveTool · ChatEventCodec · ChatEventEnum"]
        C_CONT["2. content (2): ContentTool · AttachmentContentTool"]
        C_SESS["3. session (1): SessionTool"]
        C_TOOL["4. tool (6): ToolAssemblyTool · BuiltinToolCatalog · ToolBinding · ToolCallEvent/Listener · ToolTraceCallback"]
        C_RT["5. runtime (4): RuntimePathTool · RuntimeToolFactory · FileTerminalTools · SkillShellTracker"]
        C_MOD["6. model (6): LlmModelFactory · LlmChatTool · ModelRequestAdvisor · ModelStepListener · ChatFinishReasonEnum · SupplierApiTool"]
        C_MEM["7. memory (2): MemoryTool · MemoryArchiveTool"]
        C_MCP["8. mcp (2): McpClientTool · McpToolFactory"]
        C_SK["9. skill (3): SkillPathTool · SkillSyncTool · SkillToolFactory"]
        C_RAG["10. rag (6): RagTool · RedisRagTool · MilvusRagTool · RagTraceAdvisor · DocumentParseTool · KnowledgePathTool"]
    end

    subgraph CHAIN["ChatClient 执行与 Advisor 洋葱链"]
        CLI["ChatClient (禁用自动装配, 自建 OpenAIClient: 1m/5m/10m, maxRetries=0, streamUsage=true)"]
        A1["外层: ToolCallingAdvisor (显式注入 ToolCallingManager: 单工具 500 / 单轮 2000)"]
        A2["中层: RagTraceAdvisor -> QuestionAnswerAdvisor (order 随 delegate, 写 source=rag 事件)"]
        A3["内层: ModelRequestAdvisor (LOWEST_PRECEDENCE - 1, 每次真实请求前抓 messages 快照)"]
        CLI --> A1 --> A2 --> A3
    end

    subgraph SBX["工作区与文件沙箱边界"]
        PERM["ResourcePermissionEnum: 0-仅可查看(Read) / 1-工作区内修改(Read+Write+Edit+Bash) / 2-预留归一为1"]
        WL["文件白名单: workspace + skillDirectories (无全局读; Bash 无命令级路径拦截)"]
        HTTP["静态托管 /chat/file/**: ChatFileService#resolve + text/plain + CSP: sandbox + nosniff + noStore"]
    end

    C_LOOP --> C_CONT
    C_LOOP --> C_SESS
    C_LOOP --> C_MOD
    C_LOOP --> C_TOOL
    C_TOOL --> C_RT
    C_TOOL --> C_MCP
    C_TOOL --> C_SK
    C_CONT --> C_RAG
    C_MOD --> CLI
    C_RT --> PERM
    C_RT --> WL
```

---

### 2.4 图 4｜18 张 MySQL 表分组、Redis 键空间与磁盘运行目录拓扑图

```mermaid
flowchart TB
    subgraph MYSQL["MySQL 8 (xxl_ai, 18 表, InnoDB / utf8mb4, 无外键约束)"]
        G1["租户与空间 (2): xxl_ai_space · xxl_ai_user_space"]
        G2["供应商与模型 (2): xxl_ai_supplier · xxl_ai_supplier_model"]
        G3["扩展能力 (5): xxl_ai_mcp · xxl_ai_skill · xxl_ai_skill_file · xxl_ai_knowledge_base · xxl_ai_knowledge_doc"]
        G4["Agent 与会话 (6): xxl_ai_agent · xxl_ai_visitor · xxl_ai_session · xxl_ai_session_message · xxl_ai_session_event · xxl_ai_memory"]
        G5["平台基础 (3): xxl_ai_user · xxl_ai_config · xxl_ai_log"]
    end

    subgraph REDIS["Redis 8 (db 0, RedisSearch 强依赖 db 0)"]
        R1["xxl:ai:chat:tasks (Stream, group=default-group, maxlen≈5000)"]
        R2["xxl:ai:chat:result:{msgId} (Stream, TTL=600s, 半TTL续期)"]
        R3["xxl:ai:chat:alive:{msgId} (String, TTL=15min, 60s节流续期)"]
        R4["xxl:ai:memory:archive:lock (SETNX 互斥锁, TTL=60s)"]
        R5["xxl_sso_user:* (SSO 登录态, TTL=7 天)"]
        R6["kb_base_{baseId} (RedisSearch 向量索引, store=redis 时)"]
    end

    subgraph DISK["磁盘目录 ({xxl-ai.runtime.root}/space_{spaceId}/)"]
        D1["skills/skill_{skillId}/ (.fingerprint + SKILL.md + scripts/ + reference/)"]
        D2["projects/agent_{agentId}/user_{visitorId}/ (tmp/ 上传 + Agent 产物)"]
        D3["knowledge/knowledge_{kbId}/ ({docId}.{ext})"]
        D4["tmp/skills/{skillId|upload}/ (下载与上传解压临时目录)"]
    end

    G3 -->|"300s 指纹物化"| D1
    G3 -->|"向量化"| R6
    G4 -->|"附件相对路径"| D2
    G4 -.->|"消息驱动"| R1
    R1 -.->|"Worker 消费"| R2
```

---

### 2.5 图 5｜多租户鉴权、公开端托管与前端双视图架构图

```mermaid
flowchart LR
    subgraph AUTH["鉴权与菜单层"]
        SSO["XXL-SSO (@XxlSso) + xxl-sso-login-token"]
        ENUM["XxlRoleEnum (ADMIN / USER 纯枚举树 -> MenuVO)"]
        HDR["请求头 xxl-space-id (空间切换上下文)"]
    end

    subgraph PUB["公开端 (login = false, /#/chat/{uuid})"]
        VIS["VisitorController (/chat/visitor/create)"]
        CHAT_C["ChatController (/load · /send · /resume · /stop)"]
        SESS_C["ChatSessionController (/create · /list · /detail · /msgList · /msgEvents ...)"]
        FILE_C["ChatFileController (/upload · /list · /delete) + WorkspaceFileResourceConfig (/chat/file/**)"]
    end

    subgraph FE["前端双视图 (xxl-ai-ui, 无 MessagePart 中间层)"]
        ENGINE["统一构建器: chat/utils/turnSteps.ts + config/stepView.ts (13 种 StepKind)"]
        V1["C 端: MessageTimeline.vue (折叠单槽位) + ChatToolPanel (文件3s刷新/观测3s轮询)"]
        V2["管理端: SessionTrace.vue (消息->步骤->事件三层树 + TraceText 悬停复制)"]
        MD["MarkdownView.vue (固定替换 xxl-ai-desk-file:// -> 逐段编码挂载地址)"]
    end

    SSO --> ENUM
    SSO --> HDR
    VIS --> CHAT_C
    CHAT_C --> V1
    SESS_C --> V1
    SESS_C --> V2
    FILE_C --> MD
    ENGINE --> V1
    ENGINE --> V2
```

---

## 三、核心运行流程图（6 张端到端动态流）

### 3.1 流 1｜核心对话分布式全链路（任务队列 → Advisor 链 → 结果流 → SSE）

```mermaid
sequenceDiagram
    autonumber
    participant UI as 浏览器 (useChatStream)
    participant API as Web 节点
    participant DB as MySQL
    participant R as Redis
    participant W as Worker 线程
    participant LLM as 模型 API

    UI->>API: POST /chat/send (仅原始文本 + 附件相对路径元数据)
    API->>DB: openRound: 插 user + assistant(running), session=running, turns+1
    API->>R: XADD xxl:ai:chat:tasks {msgId, agentId, sessionId, content}
    API->>R: 订阅结果流 xxl:ai:chat:result:{msgId}
    API-->>UI: SSE: stream(msgId) + session(running)

    W->>R: XREADGROUP + markAlive(msgId, TTL=15m)
    W->>DB: 读取 Agent / 供应商 / 历史正文 / 记忆 / 附件元数据
    W->>W: AttachmentContentTool 装配 Media/路径块 + ToolAssemblyTool 装配工具
    W->>LLM: 流式请求 (ToolCalling -> RagTrace -> ModelRequest Advisor)
    loop 流式步骤与工具回调
        LLM-->>W: thinking / delta / toolCall / usage
        W->>R: XADD result (60s 节流续期 alive + 半 TTL 续期 result)
        W->>DB: 3s 节流快照 + 模型/工具事件 + 指标增量投影
        R-->>API: XREAD (5s 阻塞)
        API-->>UI: SSE: thinking / message / tool / notice / retry / ping
    end
    W->>DB: 条件迁移 running -> 终态 (message & session)
    W->>R: 写 done/error + clearAlive + XACK
    API-->>UI: SSE: session(终态) + done/error
```

---

### 3.2 流 2｜SSE 断线无限续传、活动心跳与跨节点终止/失联回收协同流

```mermaid
flowchart TD
    DIS["前台 SSE 连接断开或达 180s emitter 超时"] --> RESUME["前端退避 min(500ms * attempt, 3s) 无限调 GET /chat/resume?msgId&lastEventId"]
    RESUME --> PIF{"processIfFinished: DB 终态检查"}
    PIF -->|"已非 running"| END_OK["补发 session + done, 前端回读 DB 渲染"]
    PIF -->|"仍 running"| STALE{"now - add_time >= 30min 且 !isAlive?"}
    STALE -->|"是 (worker 失联; 现状受 ARCH-C04 时钟偏差影响)"| TMO["timeoutProcess: 置 error/failed + 写超时事件"]
    TMO --> END_ERR["补发 session(failed) + error"]
    STALE -->|"否 (仍有心跳或未超阈值)"| XREAD["继续 XREAD xxl:ai:chat:result:{msgId} (fromId=lastEventId)"]

    STOP["用户点击停止 POST /chat/stop?sessionId"] --> LOCAL{"本节点是否有在途 RunContext?"}
    LOCAL -->|"是"| INT["置 cancelled=true -> 中断生成线程 -> 取消 Shell 进程 -> aborted"]
    LOCAL -->|"否 (排队中 / 他节点执行)"| DB_AB["DB 直接置 running 消息为 aborted + 补发 session/done"]
    DB_AB -.->|"执行节点独立线程 5s 巡检 checkCancelled"| INT

    REC["reclaimTasks (60s 间隔)"] --> IDLE{"PEL 空闲 >= 31min 且 !isAlive?"}
    IDLE -->|"是"| CLAIM["XCLAIM 认领失联任务重跑"]
    IDLE -->|"否 (在途长任务有心跳)"| SKIP["跳过, 防止重复执行"]
```

---

### 3.3 流 3｜5 次连续失败重试、`ChatFinishReasonEnum` 与断流 `truncated` 收敛流

```mermaid
flowchart TD
    CALL["ChatTool#handleTask 单次尝试 (failures = 0)"] --> EXEC["重新装配上下文与工具 -> LlmChatTool#chat"]
    EXEC --> CHK{"是否收到结束原因?"}
    CHK -->|"COMPLETED / TRUNCATED"| TERM["终止边界: 忽略后续流尾异常, 按 success / truncated 收敛"]
    CHK -->|"TOOL_CALL"| NEXT_STEP["工具执行完成后开启下一步模型请求"]
    CHK -->|"FILTERED / 原始 error / failed"| FAIL_PATH["转异常进入失败重试判定"]
    CHK -->|"无结束原因中断"| HAS_TXT{"是否已产生正文?"}
    HAS_TXT -->|"是"| TRUNC["直接按 truncated 收敛 (不自动续写, 保留半截正文)"]
    HAS_TXT -->|"否"| FAIL_PATH

    FAIL_PATH --> CAN{"用户已取消?"}
    CAN -->|"是"| ABORT["直接退出, 置 aborted (不计失败终态)"]
    CAN -->|"否"| CLOSE["closeFailedAttempt: 收敛未完成步骤/工具, 截断失败尝试正文, 写 retry 事件"]
    CLOSE --> CNT{"++failures >= 5?"}
    CNT -->|"否"| WAIT["sleep(3000ms) 后重新装配上下文重试"]
    WAIT --> EXEC
    CNT -->|"是"| ERR_END["写 error 事件 -> message=error / session=failed -> 下发终态并 ACK"]
```

---

### 3.4 流 4｜SKILL Zip 导入物化、RAG 向量化与检索追踪流

```mermaid
flowchart LR
    subgraph SKILL_FLOW["SKILL (DB 权威 -> 磁盘物化)"]
        Z["POST 上传 .zip (<=20MB, <=1000条目)"] --> PARSE["SkillArchiveParser (纯计算 + SnakeYAML SafeConstructor)"]
        PARSE --> TX["单事务落库 xxl_ai_skill + xxl_ai_skill_file"]
        TX --> SYNC["SkillSyncTool (300s 巡检 .fingerprint)"]
        SYNC --> FS["物化至 space_{id}/skills/skill_{id}/"]
    end

    subgraph RAG_FLOW["RAG (RedisSearch db 0 / Milvus 可切换)"]
        DOC["文档上传 -> DocumentParseTool (Apache Tika)"] --> CHUNK["按 chunk_size=500 / overlap=50 分片"]
        CHUNK --> EMB["调用嵌入模型向量化"]
        EMB --> VS["写入 RedisSearch (kb_base_{id}) 或 Milvus"]
    end

    VS --> ADV["对话时 RagTraceAdvisor 包装 QuestionAnswerAdvisor"]
    ADV --> EV["写 tool 事件 (source=rag, name=KnowledgeRetrieval) -> 前端置顶展示"]
```

---

### 3.5 流 5｜长期记忆分布式抢锁（`SETNX` 60s）异步归档流

```mermaid
flowchart TD
    TICK["MemoryArchiveTool 定时心跳 (每 60s)"] --> LOCK{"Redis SETNX xxl:ai:memory:archive:lock (TTL=60s)"}
    LOCK -->|"未抢到"| SKIP["本节点直接忽略"]
    LOCK -->|"抢锁成功"| SCAN["扫描开启 memory_status=1 的 Agent 与有增量消息的访客会话"]
    SCAN --> INC["按 xxl_ai_memory.last_msg_id 拉取未归档消息正文"]
    INC --> GEN["LlmChatTool.chat(ChatCallbacks.NONE) 提炼 5 章节 Markdown (上限读 config 默认 2000 字)"]
    GEN --> SAVE["更新 xxl_ai_memory.content 与 last_msg_id"]
    SAVE --> UNLOCK["释放分布式锁"]
```

---

### 3.6 流 6｜工作区附件上传、多模态 `Media` 装配与 `CSP: sandbox` 托管流

```mermaid
flowchart LR
    UP["POST /chat/file/upload (<=20MB)"] --> TMP["落盘 workspace/tmp/, attachments_json 只存相对路径"]
    TMP --> SEND["发送消息: Redis 队列不带附件路径与 Base64"]
    SEND --> READ["Worker 按 parent_message_id 读附件元数据 + 模型 multimodal 标签"]
    READ --> CHK{"multimodal && 真实图片 && <=10MB && 防软链未越界?"}
    CHK -->|"是"| MEDIA["读取字节包装 Spring AI Media 直传 (不附路径块)"]
    CHK -->|"否"| PATH["回退工作区相对路径文本块 (由工具 Read 读取)"]

    MD["Markdown xxl-ai-desk-file:// 逐段编码"] --> GET["GET /chat/file/{uuid}/{visitorId}/{path}"]
    GET --> RES["WorkspaceFileResolver -> ChatFileService#resolve 边界校验"]
    RES --> HDR["响应头: nosniff · noStore · ACAO:* · HTML/SVG 带 CSP: sandbox · 其余文本 text/plain"]
```

---

## 四、关键契约骨架（架构层总览）

### 4.1 后端对外接口域骨架

| 分组 | 路径前缀 | 鉴权策略 | 核心接口骨架 |
|---|---|---|---|
| **公开端 (4)** | `/chat` · `/chat/visitor` · `/chat/session` · `/chat/file` | `@XxlSso(login = false)` | `/load /send /resume /stop`；`/create`；`/create /list /rename /delete /detail /msgList /msgEvents /msgDelete`；`/upload /list /delete` + `GET /chat/file/{uuid}/{visitorId}/{path}` 静态挂载 |
| **核心业务 (10)** | `/space` · `/supplier` · `/supplier/model` · `/mcp` · `/skill` · `/knowledge/{base,doc}` · `/agent` · `/session` · `/memory` · `/tool` | `@XxlSso(permission = ...)`（现状偏差见 `ARCH-C01`） | 标准 `pageList / load / insert / delete / update` + 域专属动作（如 `/agent/publish`、`/skill/upload`、`/session/msgEvents`、`/session/delete`） |
| **系统管理 (3)** | `/system/user` · `/system/config` · `/system/log` | 应为管理员专属（现状偏差见 `ARCH-C02`） | 用户/空间授权、系统配置键值、操作/登录审计日志 |
| **认证与字典** | `/auth/*` · `/loadBaseConfig` · `/getMenus` · `/system/dict/loadEnumItem` | 部分免登录 / 登录态 | 登录、验证码、语言同步、`MenuVO` 下发、枚举动态扫描 |

### 4.2 Redis 键空间与 10 种 SSE 事件协议骨架

- **Redis 键空间（6 类）**：`xxl:ai:chat:tasks`（任务队列，`default-group`）、`xxl:ai:chat:result:{msgId}`（结果流，`600s`）、`xxl:ai:chat:alive:{msgId}`（心跳，`15min`）、`xxl:ai:memory:archive:lock`（归档锁，`60s`）、`xxl_sso_user:*`（SSO，`7 天`）、`kb_base_{baseId}`（RedisSearch 向量索引，强绑定 `db 0`）。
- **SSE 协议（`ChatEventEnum` ↔ `CHAT_STREAM_EVENT`，10 种）**：`stream`（`msgId`）· `thinking`（`{eventId,stepNo,delta}`）· `message`（纯文本增量）· `notice`（`{eventId,stepNo,text}`）· `tool`（含 `stepNo/source/id/name/status/label/args/result/details/durationMs`）· `retry`（`{eventId,stepNo,text}`）· `session`（`{sessionId,status}`）· `ping` · `done` · `error`。

### 4.3 18 张 MySQL 表归属与关联骨架

| 领域分组 | 表名 | 核心职责与关联骨架（省略逐字段 DDL） |
|---|---|---|
| **租户与空间 (2)** | `xxl_ai_space` · `xxl_ai_user_space` | 空间主表（`code` 唯一）与用户多对多授权关联 |
| **供应商与模型 (2)** | `xxl_ai_supplier` · `xxl_ai_supplier_model` | 空间级供应商（现状 `api_key` 明文，见 `ARCH-C03`）；模型含 `model / type / tags / context_window` |
| **扩展能力 (5)** | `xxl_ai_mcp` · `xxl_ai_skill` · `xxl_ai_skill_file` · `xxl_ai_knowledge_base` · `xxl_ai_knowledge_doc` | MCP（HTTP/stdio 配置）；SKILL 树形文件（DB 权威）；知识库参数与文档向量化状态 |
| **Agent 与会话 (6)** | `xxl_ai_agent` · `xxl_ai_visitor` · `xxl_ai_session` · `xxl_ai_session_message` · `xxl_ai_session_event` · `xxl_ai_memory` | Agent 绑定与发布 `uuid`；访客标识；会话主表（`status/metrics_json/context_json`）；消息正文与附件相对路径；事件明细；`Agent×Visitor` 记忆与 `last_msg_id` 水位 |
| **平台基础 (3)** | `xxl_ai_user` · `xxl_ai_config` · `xxl_ai_log` | 账号与 `admin/user` 角色；全局 KV 配置；操作与登录审计日志 |

---

## 五、架构不变式、已知源码偏差与后续详设拆分规划

### 5.1 十大不可违背的云端架构不变式

1. **`business / harness` 单向边界**：`harness` 永不定义 `@RestController`、不校验空间归属、不建元数据表；`business` 不直连 Spring AI / Milvus / MCP SDK / Redis 运行时细节。
2. **HTTP 请求与模型生成彻底解耦**：发送接口只投递 Redis Stream 任务，SSE 连接中断绝不终止后端 Worker 生成。
3. **无启动全量恢复**：集群下严禁在启动时把所有 `running` 消息置为失败，统一靠活动心跳 + 30/31min 阈值收尾。
4. **历史上下文只读 Message 正文**：`xxl_ai_session_event` 只服务展示、指标与观测，绝不作为历史重建源。
5. **前后端统一 `Step[]` 模型**：不存在 `MessagePart` 中间层，聊天区与管理端 `SessionTrace` 复用同一 `turnSteps.ts` 与 `stepView.ts`。
6. **已出正文断流按 `truncated` 收敛**：禁止盲目重放/续写导致服务端工具重复执行。
7. **RedisSearch 强绑定 `db 0`**：`xxl-ai.rag.store=redis` 时不可更改 `spring.data.redis.database`。
8. **附件相对路径与动态多模态**：`attachments_json` 禁存服务器绝对路径与 Base64；图片 Base64 禁入 Redis 队列、SSE、`llm_data` 与 `requestTrace`。
9. **静态文件托管沙箱头**：`/chat/file/**` 必须经 `ChatFileService#resolve` 校验并强制输出 `nosniff` 与 HTML/SVG `CSP: sandbox`。
10. **菜单资源纯枚举驱动**：菜单树统一在 `XxlRoleEnum` 注册，后端只返回 `MenuVO`，前端适配路由。

### 5.2 已知 `v2.1.1-SNAPSHOT` 源码偏差与安全锚点

以下 **7 项偏差**均源自既有云端 E2E 实测（详见 [待办清单](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) 与 [端到端串联验收报告](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md)），本架构总纲与详设均如实保留现状描述：

| 编号 | 级别 | 涉及模块 | 源码现状偏差 / 安全风险 | 对应待办 / 上游状态 |
|---|---|---|---|---|
| **ARCH-C01** | **P0 安全** | `agent / supplier / mcp / skill` | 7 项接口仅校验请求头 `xxl-space-id`，Service 按主键操作未复核记录 `space_id`，存在跨空间 IDOR 穿透 | [待办 #1](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| **ARCH-C02** | **P0 安全** | `system/config · system/log` | `ConfigController`、`LogController` 缺失 `permission = "system:config" / "system:log"`，普通用户可垂直越权 | [待办 #2](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| **ARCH-C03** | **P0 安全** | `business/supplier` | `api_key` 明文落库，且 `GET /supplier/{load,pageList}` 明文回传未脱敏 | [待办 #3](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| **ARCH-C04** | **P0 稳定** | `harness/loop` | `processIfFinished` 用 JVM 当前时间减 MySQL `add_time`（UTC 差 8h），且 `submit` 入队前未预置心跳，导致新消息被瞬间误杀超时 | [待办 #4](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)（上游 Issue `#25` / PR `#26`） |
| **ARCH-C05** | **P0 安全** | `chat/ChatSessionController` | 公开端 `/chat/session/{detail,msgList,msgEvents,rename,delete,msgDelete}` 未校验 `uuid + visitorId` 归属 | [待办 #5](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| **ARCH-C06** | **P1 性能** | `harness/rag/RagTraceAdvisor` | 每次工具回调后的模型请求都会重新触发 `QuestionAnswerAdvisor`，单轮重复 RAG 检索 2x–5x | [待办 #6](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| **ARCH-C07** | **P1 观测** | `harness/model/ModelRequestAdvisor` | 与 `StepBuffer` 开步时序导致每轮 `step=1` 的 `llm_data.request` 缺失，仅 `step>=2` 有值 | [待办 #7](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |

### 5.3 后续详细设计文档拆分规划

云端详细设计统一落位 `docs/cloud/detail/`，按以下 **5 篇**依次展开（均为纯现状源码逆向详设，基准 `v2.1.1-SNAPSHOT / 71aa7ab8`）：

| 序号 | 详设文档 | 承接范围 | 挂接的偏差锚点 | 状态 | 最近更新 |
|---|---|---|---|---|---|
| 1 | [详设-01-统一会话模型与分布式流式运行时.md](./detail/详设-01-统一会话模型与分布式流式运行时.md) | `xxl_ai_session / message / event` 全字段 DDL、Redis 键空间与 SSE 契约、续传/心跳/取消/回收、指标投影、`Step[]` 聚合与 3 个实操推演 | `ARCH-C04` · `ARCH-C05` · `ARCH-C07` | ✅ 已落地 | `2026-12-25 14:15 (v1.0)` |
| 2 | [详设-02-Harness十组件运行时与沙箱安全.md](./detail/详设-02-Harness十组件运行时与沙箱安全.md) | 38 文件十组件地图、`ChatClient` 与三段超时、Advisor 链、5 次重试与 `truncated`、`FileTerminalTools` 工作区沙箱、`/chat/file/**` 托管与 4 个实操推演 | `ARCH-C01..C03` · `ARCH-C06` · `ARCH-C07` | ✅ 已落地 | `2026-12-25 14:15 (v1.0)` |
| 3 | `详设-03-多租户空间与公开端安全体系.md` | `XXL-SSO` 流程、`XxlRoleEnum` 菜单树、空间切换与授权矩阵、`apiKey` 治理、公开端访客鉴权加固设计对照 | `ARCH-C01` · `ARCH-C02` · `ARCH-C03` · `ARCH-C05` | ⏳ 待拆解 | — |
| 4 | `详设-04-扩展能力(MCP-SKILL-RAG-记忆).md` | `McpClientTool` 与 `xxl-ai-sample`、`SkillArchiveParser` 多根解析与 300s 物化、`RedisRagTool / MilvusRagTool` 细节、`MemoryArchiveTool` 抢锁归档 | `ARCH-C06` | ⏳ 待拆解 | — |
| 5 | `详设-05-前端工作区-管理端与单包容器部署.md` | `xxl-ai-ui` 分层、`WorkspaceFilePanel` 3s 刷新与 Range 预览、`SessionTrace` 展开态恢复、`sync:dist` 单包内嵌与 Docker Compose 部署编排 | — | ⏳ 待拆解 | — |
