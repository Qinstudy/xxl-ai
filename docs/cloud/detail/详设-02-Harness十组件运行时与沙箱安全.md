# 详设-02｜Harness 十组件运行时与沙箱安全

> **文档定位**：纯现状源码逆向详细设计（100% 忠实还原当前实现，不含目标态重构或改造方案；已知偏差与安全漏洞仅以编号外链至架构总纲与待办清单）。
> **分析基准**：`xxl-ai-api` **`v2.1.1-SNAPSHOT`**（云端基准提交 `71aa7ab8`）。
> **上位文档**：[XXL-AI-Cloud需求分析文档.md](../XXL-AI-Cloud需求分析文档.md) · [XXL-AI-Cloud架构设计文档.md](../XXL-AI-Cloud架构设计文档.md)
> **实测与缺陷台账**：[XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md](../XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md) · [XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)

## 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 文档提交 | 源码基准 |
|---|---|---|---|---|---|
| `v1.0` | `2026-12-25 14:15` | 新增 | 初版落地：对照云端需求 §3.2/§3.4 与架构 §2.3/§3.3–3.6，完成 `business/harness` 38 个 Java 文件十组件映射、Spring AI `ChatClient`/Advisor 链、5 次重试与 `truncated` 收敛、`FileTerminalTools` 工作区沙箱、`/chat/file/**` 托管及 4 个端到端实操推演 | 本次新增 | `v2.1.1-SNAPSHOT (71aa7ab8)` |

---

## 一、需求与架构承接对照及 10 组件目录映射

### 1.1 需求与架构承接矩阵

| 上位章节 / 约束 | 本文承接章节 | 核实要点 |
|---|---|---|
| 需求 §3.2 Harness 十组件与工作区沙箱安全 | §1.2、§3.3、§4.4–4.5 | 无 `@RestController`、不建表、仅工作区+技能目录白名单、静态托管 `CSP: sandbox` |
| 需求 §3.4 扩展能力与 Harness 接入 | §4.6 | MCP / SKILL / RAG / 记忆与主循环协同点（细节留待详设-04） |
| 架构 图 2 / 图 3 / 流 3 / 流 6 | §1.2、§3、§4 | `ChatClient` 程序化构建、Advisor 洋葱链、5 次重试与 `truncated` 收敛 |
| 架构不变式 1 / 6 / 7 / 8 / 9 | 全文 | 单向依赖、不自动续写断流、RedisSearch db 0、动态 `Media`、静态沙箱头 |

### 1.2 `business/harness/` 全部 38 个 Java 文件映射

路径前缀：`xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/`。

| 组件（文件数） | 文件清单（含实测行数） | 核心职责边界 |
|---|---|---|
| **1. `loop` (6)** | `ChatTool.java` (995L) · `ChatTaskQueueTool.java` (280L) · `ChatSseMessageQueueTool.java` (458L) · `ChatAliveTool.java` (112L) · `ChatEventCodec.java` (153L) · `ChatEventEnum.java` (41L) | 任务排队、编排、5 次重试、SSE 转发、心跳、事件 JSON（详设见 [详设-01](./详设-01-统一会话模型与分布式流式运行时.md)） |
| **2. `content` (2)** | `ContentTool.java` (248L) · `AttachmentContentTool.java` (105L) | 系统提示词+记忆+权限+交付前缀、历史 50 条裁剪、10MB 图片 `Media` 与路径块装配 |
| **3. `session` (1)** | `SessionTool.java` (487L) | 消息/事件落库、条件终态迁移与指标投影（详设见 [详设-01](./详设-01-统一会话模型与分布式流式运行时.md)） |
| **4. `tool` (6)** | `ToolAssemblyTool.java` (50L) · `BuiltinToolCatalog.java` (48L) · `ToolBinding.java` (11L) · `ToolCallEvent.java` (35L) · `ToolCallListener.java` (16L) · `ToolTraceCallback.java` (123L) | 工具统一装配与追踪回调；静态内置工具展示目录 |
| **5. `runtime` (4)** | `RuntimePathTool.java` (87L) · `RuntimeToolFactory.java` (183L) · `FileTerminalTools.java` (69L) · `SkillShellTracker.java` (64L) | 工作区目录解析、`visitorId` 净化、`Read/Write/Edit/Bash` 装配与 shell 取消跟踪 |
| **6. `model` (6)** | `LlmModelFactory.java` (303L) · `LlmChatTool.java` (752L) · `ModelRequestAdvisor.java` (106L) · `ModelStepListener.java` (75L) · `ChatFinishReasonEnum.java` (70L) · `SupplierApiTool.java` (237L) | 禁用自动装配自建 `OpenAIClient`（三段超时 1/5/10min、`maxRetries=0`）、流式调用、请求快照与供应商探测 |
| **7. `memory` (2)** | `MemoryTool.java` (189L) · `MemoryArchiveTool.java` (226L) | 长期记忆注入与 60s `SETNX` 抢锁异步归档 |
| **8. `mcp` (2)** | `McpClientTool.java` (601L) · `McpToolFactory.java` (133L) | 远程 HTTP / 本地 stdio 连接探测与 `__` 工具命名转换 |
| **9. `skill` (3)** | `SkillPathTool.java` (76L) · `SkillSyncTool.java` (354L) · `SkillToolFactory.java` (106L) | 上传临时目录、DB→磁盘 300s `.fingerprint` 物化与技能工具挂载 |
| **10. `rag` (6)** | `RagTool.java` (506L) · `RagTraceAdvisor.java` (162L) · `DocumentParseTool.java` (59L) · `KnowledgePathTool.java` (95L) · `impl/RedisRagTool.java` (141L) · `impl/MilvusRagTool.java` (112L) | Apache Tika 文档解析、RedisSearch（db 0）/ Milvus 双向量库实现与检索事件装饰 |

---

## 二、核心请求/回调与运行时契约

### 2.1 `LlmChatTool` 关键 Record 与监听接口

```java
/* LlmChatTool.java:705-751 */
public record ChatRequest(
    SupplierRuntime runtime,                    /* 供应商与模型运行时（含 tags / contextWindow / headers） */
    String sessionId,                           /* "xxl-ai-session-" + sessionId，供 {session} 占位替换 */
    String systemPrompt,
    List<ContentTool.HistoryMessage> history,   /* 仅来自 xxl_ai_session_message 正文 */
    String content,                             /* 原始提问 + 路径块文本 */
    List<Media> images,                         /* 多模态 <=10MB 图片字节 */
    List<ToolBinding> tools,
    List<Advisor> ragAdvisors
) {
    /* 记忆生成等纯文本聚合场景专用（无工具/RAG/图片） */
    public static ChatRequest plain(SupplierRuntime runtime, String sessionId,
                                    String systemPrompt, String content);
}

public record ChatCallbacks(
    Consumer<String> onThinking,
    Consumer<String> onContent,
    ToolCallListener onToolCall,
    ModelStepListener onModelStep
) {
    public static final ChatCallbacks NONE = new ChatCallbacks(null, null, null, null);
}

public record ChatText(String content, String thinking, boolean truncated, String usage, int steps) {}
```

- **`ToolCallEvent`**（`tool/ToolCallEvent.java:12-34`）：`(id, name, status, source, label, args, result, details, durationMs)`；`SOURCE_* = "builtin" | "mcp" | "rag"`；`STATUS_* = "running" | "success" | "error"`。
- **`ModelStepListener`**（`model/ModelStepListener.java:12-74`）：含 `onStepStart()`、`onStepEnd(ModelStep)`、`onStepError(ModelStep)`、`onModelRequest(List<ModelRequestMessage>)`。

### 2.2 `ChatFinishReasonEnum` 真值表（`model/ChatFinishReasonEnum.java:15-25`）

| 枚举项 | `failure` | `terminal` | 判定与后续行为 |
|---|---|---|---|
| `COMPLETED` | `false` | `true` | 终止边界，忽略后续流尾异常，按 `success` 收敛 |
| `TRUNCATED` | `false` | `true` | 终止边界，忽略后续流尾异常，按 `truncated` 收敛 |
| `TOOL_CALL` | `false` | `false` | 正常中间结束，工具回调后开启下一轮模型请求 |
| `FILTERED` | `true` | `false` | 明确失败，转异常进入 5 次连续重试 |
| `OTHER` / `UNSPECIFIED` | `false` | `false` | 放过并视情况判定终止 |

### 2.3 `ResourcePermissionEnum` 与 `BuiltinToolCatalog`

| `code` | 档位 | `FileTerminalTools` 暴露工具 | 底层实现 |
|---|---|---|---|
| `0` | 仅可查看 (`READ_ONLY`) | 仅 `Read`（`shellTools = null`） | `FileSystemTools`（白名单 = 工作区 + 技能目录） |
| `1` | 工作区内修改 (`WORKSPACE_WRITE`，默认) | `Read` / `Write` / `Edit` / `Bash` | `FileSystemTools` + `ShellTools`（`SkillShellTracker` 封装） |
| `2` | 完全权限（预留） | 归一化为 `1` | 同 `1` |

`BuiltinToolCatalog`（48L）当前仅收录类别 `fileTerminal`，供「扩展中心 → 内置工具」在线展示，不参与执行期权限判断。

---

## 三、核心运行流程与状态机

### 3.1 图 1｜Spring AI `ChatClient` 与 Advisor 洋葱链多步工具循环时序图

```mermaid
sequenceDiagram
    autonumber
    participant CT as "ChatTool#handleTask"
    participant LC as "LlmChatTool#chat"
    participant TC as "ToolCallingAdvisor (外层)"
    participant RAG as "RagTraceAdvisor -> QuestionAnswerAdvisor"
    participant MRA as "ModelRequestAdvisor (LOWEST-1 最内层)"
    participant API as "OpenAI 兼容 API"

    CT->>LC: "chat(ChatRequest, ChatCallbacks)"
    LC->>TC: "启动流式请求 (ToolCallingManager 500/2000)"
    loop "第 k 步模型请求 (k = 1, 2, ...)"
        TC->>RAG: "before(): 检索向量库 (写 source=rag tool 事件; 重复触发见 ARCH-C06)"
        RAG->>MRA: "adviseStream(): 抓取最终 Prompt.getInstructions() (step=1 漏抓见 ARCH-C07)"
        MRA->>API: "HTTP/SSE 流式请求 (1m建连 / 5m读 / 10m整轮, streamUsage=true)"
        API-->>LC: "thinking / delta / toolCall / usage / finishReason"
        opt "finishReason = TOOL_CALL"
            TC->>TC: "执行工具 (onToolCall 触发步骤分界并记录模型耗时)"
        end
    end
    LC-->>CT: "ChatText(content, thinking, truncated, usage, steps)"
```

### 3.2 图 2｜`ChatTool#handleTask` 5 次连续失败重试与 `truncated` 收敛状态机

```mermaid
stateDiagram-v2
    [*] --> Attempt: "failures = 0"
    Attempt --> Reassemble: "重新读 DB 装配上下文与工具 (不沿用旧上下文续写)"
    Reassemble --> Calling: "LlmChatTool#chat"
    Calling --> Success: "COMPLETED (忽略后续流尾异常)"
    Calling --> Truncated: "TRUNCATED 或 已产生正文但无结束原因断流"
    Calling --> Aborted: "用户终止 (context.cancelled = true)"
    Calling --> FailedStep: "无正文异常 或 FILTERED/error/failed"
    FailedStep --> CloseAndRetry: "closeFailedAttempt + 写 retry 事件 + failures++"
    CloseAndRetry --> Waiting: "failures < 5"
    Waiting --> Reassemble: "sleep(3000ms)"
    CloseAndRetry --> FinalError: "failures >= 5 (写 error 事件 -> failed)"
    Success --> [*]
    Truncated --> [*]
    Aborted --> [*]
    FinalError --> [*]
```

### 3.3 图 3｜工作区目录隔离、`FileTerminalTools` 沙箱与 `/chat/file/**` 托管安全链路图

```mermaid
flowchart TB
    ROOT["{xxl-ai.runtime.root}/space_{spaceId}/"] --> SK["skills/skill_{skillId}/ (.fingerprint, 300s 同步)"]
    ROOT --> WS["projects/agent_{agentId}/user_{sanitize(visitorId)}/ (tmp/ + Agent 产出)"]
    ROOT --> KB["knowledge/knowledge_{baseId}/ ({docId}.{ext})"]

    PERM["RuntimeToolFactory#buildExecutorTools"] --> RO{"resourcePermission == 0?"}
    RO -->|"是"| R_ONLY["仅装配 Read (shellTools = null)"]
    RO -->|"否 (1 或 2归一为1)"| RW["装配 Read / Write / Edit / Bash"]
    R_ONLY --> WL["allowedDirectories = workspace + skillDirectories (无全局读)"]
    RW --> WL

    HTTP["GET /chat/file/{uuid}/{visitorId}/{path}"] --> MAP["SimpleUrlHandlerMapping (LOWEST_PRECEDENCE - 2)"]
    MAP --> RES["WorkspaceFileResolver -> ChatFileService#resolve 边界与真实文件校验"]
    RES --> HDR["拦截器响应头: nosniff + ACAO:* + noStore + HTML/SVG 加 CSP: sandbox + 其余文本 text/plain"]
```

---

## 四、核心组件与关键算法拆解

### 4.1 `LlmModelFactory`（`model/LlmModelFactory.java`, 303L）
- **禁用默认自动装配**：`application.properties` 中将 `spring.ai.model.{chat,embedding,image,audio.*,moderation,decision}` 全部设为 `none`，改由本工厂按空间供应商配置程序化构建。
- **自建 `OpenAIClient` 分段超时**（L63–L76, L145–L155）：`CONNECT_TIMEOUT = 1m`、`READ_IDLE_TIMEOUT = 5m`、`write = 5m`、`REQUEST_CALL_TIMEOUT = 10m`，关闭 SDK 重试 `.maxRetries(0)`（杜绝与业务 5 次重试叠加放大）；必须写入 `ClientOptions.timeout`（不能只靠 `httpClientCustomizer`，因为 Spring AI 默认 `60s` 会覆盖 OkHttp 超时）。
- **流式用量与缓存**：`OpenAiChatOptions.streamUsage(true)`（L133），否则兼容协议默认不下发 usage；`SESSION_PLACEHOLDER = "{session}"` 替换为 `"xxl-ai-session-" + sessionId`；`USER_AGENT = "XXL-AI"`；模型实例缓存 `CACHE_MAX = 1000`、`CACHE_EXPIRE = 5min`。
- **工具调用限额**：构建 `ChatClient` 时显式注入容器 `ToolCallingManager` 并挂载 `ToolCallingAdvisor`（L97），使 `max-calls-per-tool-default=500`、`max-total-tool-calls=2000`、`on-limit-exceeded=THROW` 生效。

### 4.2 `LlmChatTool` + `ModelRequestAdvisor` + `RagTraceAdvisor`
- **工具轮次分界**：Spring AI 内部自动循环调用工具，因此 `LlmChatTool` 在工具开始执行时结算当前模型步骤并记录模型响应结束时刻（避免把工具执行耗时算进 `modelMs`），无正文的工具轮次由 `ChatTool` 幂等开步，避免 0 耗时步骤。
- **失败步骤即时收敛**：无正文中断时同步回调 `ModelStepListener#onStepError`，保留已产生的思考/正文/用量并收敛为 `error`/`aborted`；`closeFailedAttempt` 只兜底未关闭步骤与工具。
- **`ModelRequestAdvisor`**（106L）：`getOrder() = Ordered.LOWEST_PRECEDENCE - 1`（最内层），遍历 `prompt.getInstructions()` 记录 `system / user / assistant([toolCall]) / tool` 纯文本（**不记录图片 Base64**）。**现状偏差（`ARCH-C07`）**：实测每轮 `step=1` 的 `llm_data.request` 为空，仅 `step>=2` 有值。
- **`RagTraceAdvisor`**（162L）：装饰 `QuestionAnswerAdvisor`（`getOrder()` 委托给 `delegate`），检索前发 `running` 事件、后回填 `resultText`（限长 `4000`）与 `detailsText`（限长 `200_000`），不作为轮次分界。**现状偏差（`ARCH-C06`）**：多步工具循环内每次回调后都会再次触发 `before()`，同一 `query` 重复检索 2x–5x。

### 4.3 `ContentTool` & `AttachmentContentTool`
- **`ContentTool`**（248L）：`loadHistory(sessionId, msgId, workspace, multimodal)` 只读 `xxl_ai_session_message` 正文（上限 `xxl-ai.chat.history.limit = 50`），助手消息不带图片；`buildSystemPrompt` 在 `tool_types` 非空时注入权限提示，存在任意工具（内置/技能/MCP）时注入 `chat_file_delivery_prompt`（固定前缀 `WORKSPACE_FILE_SCHEME = "xxl-ai-desk-file://"`，不注入真实域名）。
- **`AttachmentContentTool`**（105L）：`MAX_INLINE_IMAGE_BYTES = 10MB`（L29）；仅处理 `attachments_json`（**正文中手写相对路径不自动识别为图片**）；当 `ModelTagEnum#isMultimodal(tags)` 为 `true` 且满足 `imageMimeOf`、`normalize` 边界、`Files.isRegularFile`、`toRealPath()` 防软链逃逸且 `<= 10MB` 时，读取字节封装 Spring AI `Media` 直传（不再重复附路径块）；其余一律回退工作区相对路径文本块。

### 4.4 `RuntimeToolFactory` / `FileTerminalTools` / `RuntimePathTool` / `SkillShellTracker`
- **`RuntimePathTool`**（87L）：路径格式 `{root}/space_{spaceId}/projects/agent_{agentId}/user_{sanitizeVisitorId(visitorId)}`；净化规则将非 `[a-zA-Z0-9._-]` 替换为 `_`，空/`.`/`..` 归为 `anonymous`，限长 `64`。
- **`FileTerminalTools`**（69L）：仅暴露 `Read / Write / Edit / Bash`（`Bash` 默认超时 `120000ms`、最大 `600000ms`）。
- **`SkillShellTracker`**（64L）：封装 `LocalExecBackend`，跟踪本轮执行中的子进程以便用户点击停止时强杀进程。
- **安全边界与 Desk 对比**：云端文件工具白名单为「工作区 + 技能目录」（无 Desk 的全局读）；但 `Bash` **没有 Desk 的 `shellPolicy` 命令级写意图识别**，多租户强隔离场景需依赖外部容器沙箱。

### 4.5 `WorkspaceFileResourceConfig` & `ChatFileServiceImpl`
- **上传与列表**（`ChatFileServiceImpl.java`）：`MAX_UPLOAD_BYTES = 20MB`、`MAX_ATTACHMENTS = 10`、`MAX_LIST_SIZE = 500`、上传目录 `tmp/`。
- **静态挂载**（`WorkspaceFileResourceConfig.java`）：映射 `/chat/file/**`，优先级 `Ordered.LOWEST_PRECEDENCE - 2`（低于 Controller、高于 Boot 静态资源）；`WorkspaceFileResolver` 仅拆 URL 段并委托 `ChatFileService#resolve` 做工作区边界校验。
- **安全响应头**：`X-Content-Type-Options: nosniff`、`Access-Control-Allow-Origin: *`、`CacheControl.noStore()`、`setUseLastModified(false)`；非 `NATIVE_EXTENSIONS`（`.html/.htm/.css/.js/.mjs/.json/.xml`）文本统一 `text/plain;charset=UTF-8`；HTML/SVG 附加 `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups`。
- **前端编码要求**：路径式 URL 必须逐段 `encodeURIComponent`（禁止整段编码把 `/` 转 `%2F` 被 Tomcat 拒绝）。

### 4.6 其余 4 扩展组件与主循环接入点（细节见规划中详设-04）
- **`McpClientTool` / `McpToolFactory`**：远程 HTTP（建连 `10s` / 请求 `30s` / 初始化 `15s`）与本地 stdio（请求 `60s` / 初始化 `15s`）；工具名使用 `__` 分隔。
- **`SkillSyncTool` / `SkillToolFactory`**：`SYNC_INTERVAL_SECONDS = 300s`，校验 `.fingerprint` 将 DB `xxl_ai_skill_file` 树物化至 `skills/skill_{skillId}/`。
- **`RagTool`（`RedisRagTool` / `MilvusRagTool`）**：缓存 `CACHE_MAX = 1000` / `5min`，默认 `DEFAULT_TOP_K = 5`；`xxl-ai.rag.store=redis` 强绑定 `db 0`；文档解析由 `DocumentParseTool`（Apache Tika）承担。
- **`MemoryArchiveTool` / `MemoryTool`**：每 `60_000ms` 抢 Redis 锁 `xxl:ai:memory:archive:lock`（TTL `60s`），经 `ChatCallbacks.NONE` 提炼 5 章节 Markdown（默认上限 `2000`）。

---

## 五、边界行为、异常处理与关键阈值常量总表

| 常量 / 参数 | 取值 | 源码位置 |
|---|---|---|
| `CONNECT_TIMEOUT` / `READ_IDLE_TIMEOUT` / `REQUEST_CALL_TIMEOUT` | `1m` / `5m` / `10m` | `LlmModelFactory:63, 66, 69` |
| `maxRetries`（OpenAI SDK 层） | `0`（交业务层统一重试） | `LlmModelFactory:155` |
| `CACHE_MAX` / `CACHE_EXPIRE`（模型 & RAG） | `1000` / `5min` | `LlmModelFactory:57, 60` · `RagTool:56, 58` |
| 工具调用限额（单工具 / 总计） | `500` / `2000`（`THROW`） | `application.properties` |
| `MAX_CONSECUTIVE_FAILURES` / `RETRY_DELAY_MILLIS` | `5` 次 / `3000` ms | `ChatTool:81, 83` |
| `Bash` 默认超时 / 最大超时 | `120000` ms / `600000` ms | `FileTerminalTools:65` |
| `MAX_UPLOAD_BYTES` / `MAX_ATTACHMENTS` / `MAX_LIST_SIZE` | `20MB` / `10` / `500` | `ChatFileServiceImpl:39, 41, 43` |
| `MAX_INLINE_IMAGE_BYTES` | `10MB` | `AttachmentContentTool:29` |
| `MAX_TEXT_LENGTH` / `MAX_DETAILS_LENGTH`（RAG 事件） | `4000` / `200_000` | `RagTraceAdvisor:32, 34` |
| `McpClientTool` 探测 HTTP / 调用 stdio / 初始化 / 建连 | `30s` / `60s` / `15s` / `10s` | `McpClientTool:117, 173, 118, 255` |
| `SYNC_INTERVAL_SECONDS`（SKILL 物化） | `300` s | `SkillSyncTool:81` |
| `TICK_MILLIS` / `DEFAULT_MAX_LEN`（记忆归档） | `60_000` ms / `2000` 字符 | `MemoryArchiveTool:47, 55` |

---

## 六、端到端实操举例（Advisor 链、重试收敛与沙箱托管实战）

### 6.1 例 1｜`ChatClient` 两步工具循环（含 `ARCH-C06 / C07` 现场实录）

以 Agent 绑定知识库 `E2E知识库` 与 `fileTerminal` 工具，用户提问「查一下项目文档并写入 `demo.txt`」为例：
1. **Step 1**：`ToolCallingAdvisor` 发起首轮请求 → `RagTraceAdvisor#before` 执行向量检索（写入 `tool` 事件 #1，`source=rag`, `query="查一下..."`）→ `ModelRequestAdvisor#adviseStream` 回调 `onModelRequest`（因 `StepBuffer` 开步时序偏差，**`step=1` 的 `llm_data.request` 最终落库为空**，即 `ARCH-C07`）→ 模型返回 `toolCall: Write(demo.txt)`，框架结算 Step 1 并开启工具执行。
2. **Step 2**：工具回调完成后，`ToolCallingAdvisor` 携 `toolResult` 再次进入 Advisor 链 → **`RagTraceAdvisor#before` 再次对相同 `query` 执行第 2 次向量检索**（即 `ARCH-C06`，E2E 实测 5 步任务重复检索 5 次）→ `ModelRequestAdvisor` 成功记录含系统指令、历史、工具调用与结果的完整 `messages` 快照 → 模型返回 `COMPLETED` 结束。

### 6.2 例 2｜5 次连续失败重试 vs 已出正文断流 `truncated` vs 尾异常忽略

| 场景 | 是否已收到 `finishReason` | 是否已产生正文 | 运行时行为与最终状态 |
|---|---|---|---|
| API 连续返回 `502` / 建连超时 | 否 | 否 | 逐次 `closeFailedAttempt` + 写 `retry` 事件 + 间隔 3s 重装上下文重试；第 5 次写 `error` 事件 → 消息 `error`、会话 `failed` |
| 输出到一半服务端切断连接 | 否 | **是** | **不重试、不自动续写**（防止工具重复执行）；保留半截正文，`chat_truncated_notice` 落 `error` 字段 → 消息 `truncated`、会话 `completed` |
| 已收到 `COMPLETED` 后流尾抛 `IOException` | **是** | 是 | 视为已达终止边界，仅记 `warn` 并忽略尾异常 → 消息 `success`、会话 `completed` |

### 6.3 例 3｜`ResourcePermissionEnum` 装配对比与 `AttachmentContentTool` 4 组判定

| 场景 | 判定结果 |
|---|---|
| `resourcePermission = 0`（只读）+ `tool_types = "fileTerminal"` | `shellTools = null`，仅注册 `Read`（白名单 = `workspace + skillDirectories`） |
| `resourcePermission = 1`（工作区内修改）+ `tool_types = "fileTerminal"` | 注册 `Read / Write / Edit / Bash`（默认工作目录 = `workspace`） |
| 多模态模型 + `tmp/a.png`（200KB，工作区内真实文件） | 读取字节封装 Spring AI `Media` 直传 LLM，**不重复附路径块** |
| 非多模态模型 / `tmp/big.png`（12MB）/ 软链指向 `/etc/passwd` / `tmp/data.xlsx` | 返回 `null`，**回退为工作区相对路径文本块**，由模型调用 `Read` 工具读取 |

### 6.4 例 4｜`/chat/file/{uuid}/{visitorId}/...` 静态托管响应头实录

| 请求路径 | 校验与响应头结果 |
|---|---|
| `GET /chat/file/40bd.../fced.../demo.html` | 通过 `ChatFileService#resolve`；`Content-Type: text/html`、**`Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups`**、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`、`Access-Control-Allow-Origin: *` |
| `GET /chat/file/40bd.../fced.../report.py` | 不在 `NATIVE_EXTENSIONS` 集合内 → 强制降级为 **`Content-Type: text/plain;charset=UTF-8`** + `nosniff` + `no-store` |
| `GET /chat/file/40bd.../fced.../../../etc/passwd` | `ChatFileService#resolve` 归一化边界校验失败 → 拒绝访问，不暴露宿主文件 |

---

## 七、关联测试与已知偏差/缺陷编号索引

- **现有单元测试**：`xxl-ai-api/src/test/java/com/xxl/ai/api/business/harness/model/LlmModelFactoryTest.java`。
- **实测 E2E 用例覆盖**：见 [端到端串联验收报告](../XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md)（`S3-T1~T7`、`S3-08~09`、`S4-03~04`、`S5-03`、`S6-01`）。

| 编号 | 级别 | 现状源码锚点 | 现状简述 | 外链 |
|---|---|---|---|---|
| `ARCH-C01` | **P0 安全** | `agent / supplier / mcp / skill` Service | 7 项接口未复核记录 `space_id`，跨空间 IDOR 穿透 | [待办 #1](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| `ARCH-C02` | **P0 安全** | `ConfigController` · `LogController` | 缺少 `permission = "system:config" / "system:log"` | [待办 #2](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| `ARCH-C03` | **P0 安全** | `business/supplier` | `api_key` 明文落库且管理端接口明文回传 | [待办 #3](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| `ARCH-C06` | **P1 性能** | `harness/rag/RagTraceAdvisor` | 工具循环内重复触发相同 RAG 检索 2x–5x | [待办 #6](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
| `ARCH-C07` | **P1 观测** | `harness/model/ModelRequestAdvisor` | 每轮 `step=1` 请求快照缺失，仅 `step>=2` 记录 | [待办 #7](../XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) |
