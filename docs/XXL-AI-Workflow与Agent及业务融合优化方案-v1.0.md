# XXL-AI Workflow 与 Agent 及业务融合优化方案（v1.0）

> 文档状态：待实施 ｜ 适用模块：`xxl-ai-api`、`xxl-ai-ui`、`doc/db` ｜ 关联特性：`[FEAT-009]` 工作流编排、`OPEN-005` 发布态收敛、`[FEAT-016]` HITL 人工介入

---

## 一、优化背景与对标诊断（XXL-AI vs LightBot）

### 1.1 现状核心症结：内核已闭环，业务出口全断

当前分支已完成 `[FEAT-009]` 阶段一轻量 DAG 引擎、6 类节点处理器与后台调试抽屉，但工程落地上处于**「只有引擎与后台调试抽屉、没有终端和业务出口」**的孤岛状态：

1. **与 Agent 体系完全割裂**：`Agent` 实体仅支持绑定 `kbIds` / `mcpIds` / `skillIds` / `subAgentIds`（见 [Agent.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/agent/model/entity/Agent.java)），无工作流关联字段；`WorkflowDagEngine` 仅支持 `START / RETRIEVAL / TOOL / CONDITION / LLM / END`，也无法反调 Agent。
2. **外部与终端无法触发**：唯一执行入口 `POST /workflow/run`（[WorkflowController.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/workflow/controller/WorkflowController.java)）受 `@XxlSso(permission = "workflow:default")` 登录态保护，员工在对话台、外部访客在免登链接、ERP/定时任务在系统间均无法触发。
3. **向下仅支持 MCP 对接**：`TOOL` 节点在阶段一硬编码限制 `toolType = "MCP"`（[WorkflowServiceImpl.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/workflow/service/impl/WorkflowServiceImpl.java)），调用任何存量 REST API 都必须先额外开发并部署 MCP 服务，对接门槛过高。
4. **发布态 Mock 风控未收口（`OPEN-005`）**：`WorkflowServiceImpl#run` 默认硬编码 `ctx.setAllowMock(true)` 且 `triggerType` 固定为 `"DEBUG"`，草稿（`status=0`）与已发布（`status=1`）在执行行为上几乎无差异，若漏配真实资源 ID 易在生产静默返回 Mock 假数据。

### 1.2 对标 LightBot：为什么它能用起来，又有哪些局限？

对照 `refs/LightBot` 源码，其工作流能够触达终端用户与业务系统的本质在于：
- **同源一体**：将 Workflow 建模为 `AgentType.WORKFLOW`，经 `WorkflowMiddleware` 直接复用 `/api/chat`、会话历史、敏感词过滤、流式推字控制（`WorkflowChatExposure`）以及 `ApiKeyAuthInterceptor` 外部密钥鉴权；
- **连接能力全**：向下提供 `ApiNodeProcessor`（HTTP+SSRF 防护）、`ConfirmNodeProcessor`（HITL 挂起恢复）、`ParameterExtractorNodeProcessor`（自然语言抽参）及 `AppComponentNodeProcessor`（子工作流嵌套）。

但同时必须看到 **LightBot 的两项结构性代价**：
1. **`CHAT` 与 `WORKFLOW` 二选一互斥**：`AppComponentNodeProcessor` 明确拦截并禁止嵌套 `CHAT` 型 Agent，同时 `CHAT` 型 Agent 也没有将 `WORKFLOW` 包装为 Tool 调用，无法在同一个企业助手里实现「自由多轮问诊 + 关键 SOP 确定性执行」混合编排；
2. **改造耦合重**：照搬 `AgentType.WORKFLOW` 必须改造核心流式聊天管道（拆改 `ChatStreamTool` 向 Redis 结果流同步吐节点状态），且强依赖前端用户一次性说全 `START` 入参或额外维护参数提取节点。

### 1.3 架构选型：路线 B（保留独立表 + 补齐双出口轻量融合）

综合投入产出比与 XXL-AI 单包轻量架构原则，采用**路线 B（双出口融合）**：不破坏现有 `ChatStreamTool` 主链路，保留独立 `xxl_ai_workflow`，通过补齐 **「向上融入 Agent Tool」+「向上暴露 OpenAPI Token」+「向下直连 HTTP API」** 让工作流盘活。

```mermaid
flowchart LR
    User["员工 / 公网访客"] -->|"自然语言多轮对话与槽位追问"| Chat["ChatStreamTool + Agent"]
    Chat -->|"WorkflowToolFactory (WORKFLOW ToolCallback)"| PubRun["WorkflowService#runPublished (status=1, allowMock=false)"]
    ExtSys["ERP / 工单 / XXL-JOB"] -->|"POST /openapi/workflow/{id}/run (API Token)"| PubRun
    Admin["研发 / 管理员"] -->|"调试抽屉 JSON 试跑"| DebugRun["WorkflowService#run (DEBUG, allowMock=true)"]

    PubRun --> Engine["WorkflowDagEngine (Kahn拓扑 + 50步/180s熔断)"]
    DebugRun --> Engine

    Engine --> Nodes["节点矩阵: START / RETRIEVAL / CONDITION / LLM / TOOL(MCP) / HTTP(新增) / END"]
    Nodes -->|"SSRF拦截 + 敏感头脱敏"| BizApi["企业存量 HTTP 接口"]
    Nodes -->|"McpClientTool"| McpSrv["MCP 服务"]
    Nodes -->|"RagTool"| KB["Milvus + BM25 知识库"]
```

#### 路线 A vs 路线 B 权衡（Trade-off）

| 维度 | 路线 A（照搬 LightBot `AgentType.WORKFLOW`） | 路线 B（本方案：双出口轻量融合） |
|---|---|---|
| **核心形态** | Workflow 成为一种独立对话型 Agent | Workflow 作为 Agent 的可调用工具 + 独立 OpenAPI 微流程 |
| **用户交互体验** | 聊天窗固定走流程图；缺参时若无参数提取器易报错 | **Agent 先多轮追问补齐参数**，再触发确定性 DAG，最后润色输出 |
| **混合编排能力** | 弱（`CHAT` 与 `WORKFLOW` 互斥） | **强**：一个企业助手可同时挂载知识库 + Skill + 多条确定性 Workflow |
| **改造侵入性** | 高（需改 `Agent` 主链、重构 `WorkflowDagEngine` 支持流式吐字） | **低**（复刻 `SubAgentTool` / `ObservableToolCallback` 现有模式即可） |
| **潜在盲区与代价** | 开发周期长、维护成本高 | Workflow 执行期间作为 Tool 同步等待，用户看到的是工具状态胶囊而非逐字流式（需控制工具态超时并防止拖死会话） |

---

## 二、P0 阶段（最高 ROI，1~2 天）：出口 1 — `Workflow-as-a-Tool` 融入 Agent 与发布态收敛

本阶段目标是**零侵入 DAG 内核、1~2 天内让已编排工作流真正走进企业助手对话台**，同时关闭 `OPEN-005` 生产 Mock 风险。

### 2.1 数据库微创扩展（`doc/db`）

遵循现有 `xxl_ai_agent` 逗号分隔 ID 集合约定（与 `kb_ids` / `mcp_ids` / `skill_ids` / `sub_agent_ids` 一致），新增 `workflow_ids` 字段，同步更新 `doc/db/tables_xxl_ai.sql` 与增量补丁脚本：

```sql
-- 新增 Agent 绑定工作流集合字段
ALTER TABLE `xxl_ai_agent`
    ADD COLUMN `workflow_ids` VARCHAR(500) NOT NULL DEFAULT '' COMMENT '关联Workflow ID集合(逗号分隔)' AFTER `sub_agent_ids`;
```

对应实体层同步修改：
- `Agent.java`、`AgentDTO.java`、`AgentAdaptor.java`、`AgentMapper.xml` 新增 `workflowIds` 映射；
- `AgentServiceImpl` 保存与更新时校验所选 `workflowIds` 必须归属当前 `spaceId`（防跨租户绑定 IDOR）。

### 2.2 执行入口分层与发布态 Mock 收敛（解决 `OPEN-005`）

当前 [WorkflowServiceImpl.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/workflow/service/impl/WorkflowServiceImpl.java) 仅有一个 `run(spaceId, id, inputs)` 方法且硬编码 `allowMock=true`、`triggerType="DEBUG"`。改造为明确区分两条路径：

| 接口/方法 | 适用场景 | 状态约束 | `allowMock` | `triggerType` |
|---|---|---|---|---|
| `run(spaceId, id, inputs)`（保留原签名供调试抽屉） | 后台 `/workflow/run` 调试试跑 | 允许 `0-草稿` 与 `1-已发布`（仅 `2-已停用` 拦截） | `true`（且仅在未填真实资源 ID 时兜底） | `"DEBUG"` |
| `runPublished(spaceId, id, inputs, triggerType)`（新增） | Agent 对话触发 / OpenAPI 触发 | **强制要求 `status == 1`（已发布）**，草稿与停用均拒绝 | **强制 `false`**（未配置真实模型/知识库/MCP 直接报错失败） | `"CHAT"` 或 `"API"` |

同步在 `WorkflowMapper` 与 `WorkflowService` 新增 `listPublishedByIds(long spaceId, List<Long> ids)`，确保只有同空间且 `status = 1` 的工作流才会暴露给 Agent。

### 2.3 严守单向依赖防线：`WorkflowToolFactory` 装配设计

平台设计红线规定 **`business` 层可调 `harness`，`harness` 层绝不能反向注入 `business` Service**（否则易触发 Spring 循环依赖死锁）。具体落位采用与 `WorkflowRuntimeProvider` 一致的依赖反转方案：

1. **在 `harness/workflow` 新增轻量化包装与装配组件 `WorkflowToolFactory`**：
   - **避免反向依赖业务 Service**：`WorkflowToolFactory` 仅直接注入只读 Mapper（`WorkflowMapper`、`WorkflowExecutionMapper`，参考同层 `SubAgentTool` 注入 `AgentMapper` 的做法）以及 `WorkflowDagEngine`、或通过一个定义在 `harness/workflow` 层的静态/运行时注册接口 `WorkflowExecutionRunner` 由 `WorkflowServiceImpl` 提供真实 `WorkflowRuntimeProvider`（推荐后者，避免在 `WorkflowToolFactory` 重复写一遍 `SupplierService` / `McpService` 装配代码）；
   - **更简洁的无环方案**：定义一个极薄的 `harness` 接口 `WorkflowToolInvoker`（方法：`WorkflowExecutionResult invoke(long spaceId, long workflowId, Map<String, Object> inputs, String triggerType, BooleanSupplier cancelled)`），放在 `harness/workflow`，由 `business/workflow` 中的 `WorkflowServiceImpl` 实现（或委托给 `runPublished`）。`ChatStreamTool` 在 `harness/chat` 中注入 `WorkflowToolFactory`，`WorkflowToolFactory` 仅依赖 `WorkflowMapper`（读元数据）与 `WorkflowToolInvoker`（执行），**全程不直接反向注入 `WorkflowService` Bean 形成死环**。
   *(注：若直接在 `harness` 注入 `WorkflowService` 并加 `@Lazy`，虽能启动但违背文档确立的 `harness` 不依赖业务 Service 规范，因此采用 `WorkflowToolInvoker` 接口反转更符合架构约束。)*

2. **`FunctionToolCallback` 协议映射规则**：
   - **工具命名**：`workflow__{workflow.getId()}`（例如 `workflow__12`）。禁止直接用中文工作流名做 Function Name，避免部分 OpenAI 兼容模型因函数名含中文或特殊字符报 400。
   - **工具描述（引导模型正确选工具）**：拼接 `"[确定性工作流] " + workflow.getName() + "：" + workflow.getDescription()`，并明确提示调用前需收集齐必填参数，禁止臆造参数。
   - **入参 JSON Schema 自动推导**：解析 `workflow.getGraphJson()` 中 `type == "START"` 节点的 `config.fields` 数组：
     - 将 `STRING` / `NUMBER` / `BOOLEAN` / `OBJECT` / `ARRAY` 映射为标准 JSON Schema `type`；
     - 将字段 `description` 与 `default` 写入属性描述；
     - 将 `required == true` 的字段写入顶层 `required` 数组；
     - 若 `START.config.fields` 为空，降级生成单字段 `{"query": {"type": "string", "description": "传入工作流的输入内容"}}`。
   - **返回结构裁剪**：只将 `WorkflowExecutionDTO` 中的核心字段 `{executionId, status, durationMs, totalTokens, output, errorMsg}` 序列化返回给主模型（不把庞大的逐节点 `executionJson` 灌回对话上下文，防止撑爆 Token）。

3. **接入全链路可观测、Token 账单归集与取消信号穿透**：
   - **挂入工具包装器**：在 [ChatStreamTool.java#L1086](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java#L1086) `buildObservableTools` 中追加：
     ```java
     for (Object wfTool : workflowToolFactory.buildTools(agent, traceCollector, cancelled)) {
         taggedTools.add(new ObservableToolCallback.TaggedTool("WORKFLOW", wfTool));
     }
     ```
     接入后可免费复用 `ObservableToolCallback` 的 `RUNNING / SUCCESS / ERROR` 实时 SSE `tool` 帧保活、16000 字符截断保护、Trace Span 瀑布图与工具证据链落库。
   - **Token 账单穿透（防账单漏记）**：工作流内部 `LLM` 节点产生的 `totalTokens` 在执行完成后，应同步累加进主对话 `TraceCollector`（参考 `SubAgentTool` 汇聚子任务 Token 的做法），确保主会话 Token 消耗真实可信。
   - **中断信号穿透与 Tool 态超时收敛**：
     - 在 `WorkflowContext` 增加 `BooleanSupplier cancelChecker`，在 `WorkflowDagEngine#execute` 的 `while` 循环每步开头检查取消状态，用户点击前端 **Stop** 时能及时打断尚未执行完的后续 DAG 节点；
     - 为避免某个长工作流拖死主对话流，在 `CHAT` 工具触发态下允许通过配置项 `xxl-ai.workflow.tool-timeout-ms`（默认 `90000`，即 90 秒）覆盖 `WorkflowDagEngine` 默认的 180 秒上限。

### 2.4 前端与国际化改动（`xxl-ai-ui`）

1. **Agent 编辑页**：新增「关联工作流」多选框（`workflowIds`），数据源仅请求同空间 `status=1`（已发布）的工作流列表，并在选项旁提示工作流描述，方便配置者确认 `START.fields` 是否完整。
2. **对话工作台 & Trace 抽屉**：前端工具证据链组件（识别 `toolType === "WORKFLOW"`）显示专属标签颜色与图标（如「工作流」），点击可展开入参 JSON 与工作流返回的结构化结果及 `executionId`。
3. **国际化词条**：在 `xxl-ai-ui/src/i18n/locales/zh.json` 与 `en.json` 成对新增 `business.agent.workflows`、`business.workflow.typeLabel` 等词条。

---

## 三、P1 阶段（约 1.5~2 天）：出口 2 — 外部业务直连（`HTTP` 节点 + OpenAPI Token）

P0 解决了「员工在对话台用工作流」，P1 解决「工作流连老业务系统」和「外部业务系统调工作流」两个问题。

### 3.1 向下直连存量系统：新增第 7 类节点 `HttpNodeHandler`

当前若要调企业 ERP/CRM/OA 接口，必须把每个接口包装成 MCP Server。新增 `type = "HTTP"` 节点后，直接在 DAG 中完成 REST API 编排（对标 LightBot `ApiNodeProcessor` 并针对内网与安全做增强）。

1. **节点 `config` 结构设计**：
   - `method`：`GET` / `POST` / `PUT` / `DELETE` / `PATCH`（默认 `GET`）；
   - `url`：支持 `{{nodeId.prop}}` 变量插值；
   - `headers`：键值 Map，支持变量插值；
   - `body`：字符串或 JSON 对象，递归解析 `{{nodeId.prop}}`；
   - `connectTimeoutSec`（默认 5s，上限 15s）与 `readTimeoutSec`（默认 15s，上限 30s）；
   - `failOnHttpError`（默认 `true`，4xx/5xx 状态码直接抛异常阻断或按配置透传）。
2. **节点输出规范（复用 `WorkflowContext` 点路径取值）**：
   - 输出包含 `statusCode`（整型）、`body`（截断后字符串，上限 64KB）、`json`（若响应体为合法 JSON 对象/数组则自动反序列化为 `Map`/`List`，否则为 `null`）、`success`（2xx 为 `true`）。
   - 下游节点可直接写 `{{http_1.json.data.orderStatus}}`，无需额外脚本节点解析 JSON（完美复用 [WorkflowContext.java#L93-L127](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/workflow/WorkflowContext.java#L93-L127) 已有的点路径遍历器）。
3. **三道强制安全防线**：
   - **SSRF 防护与私有化白名单**：仅允许 `http` / `https` 协议；发请求前对目标域名执行 `InetAddress.getAllByName` 解析，默认拦截回环地址（`127.0.0.0/8`、`::1`）、链路本地/云元数据地址（`169.254.0.0/16`）及内网私有网段（`10/8`、`172.16/12`、`192.168/16`），同时提供服务端配置文件白名单 `xxl-ai.workflow.http.allow-hosts` / `allow-cidrs`（默认空），仅在私有化部署且管理员显式配置内部 ERP 域名/网段后才放行内网请求；同时禁止 HTTP 客户端自动跟随 301/302 重定向到未校验目标。
   - **敏感 Header 落库脱敏**：`WorkflowDagEngine` 在记录 `trace.inputSnapshot`（最终序列化进 `xxl_ai_workflow_execution.execution_json`）时，对 `HTTP` 节点的 `headers` 中的 `Authorization`、`Cookie`、`X-API-Key`、`Token`、`Secret`（大小写不敏感）做掩码替换（如 `***REDACTED***`），防止业务接口鉴权密钥明文落入执行历史表被低权限用户回查。
   - **响应体大小熔断**：单次 HTTP 响应读取限制最大字节数（默认 64KB~128KB），防止拉取大文件或恶意接口打爆内存与 `execution_json`。

### 3.2 向上开放系统触发口：`POST /openapi/workflow/{id}/run`

为解决外部系统（ERP、工单回调、XXL-JOB 定时任务）无法使用后台 `@XxlSso` 登录态的问题，增加独立 OpenAPI 触发入口：

- **接口路径与鉴权设计**：
  - 入口控制器放在 `business/workflow/controller`（或独立 `OpenApiWorkflowController`），标注 `@XxlSso(login = false)` 并挂载自定义 Token 校验过滤器/拦截器；
  - 鉴权头统一读取 `Authorization: Bearer xai-wf-...`（或 `X-API-Key`）。
- **密钥管理方案选型（二选一，推荐按演进阶段选）**：
  - **轻量化方案（零新表，适合 1 天落地）**：在 `xxl_ai_workflow.ext_json` 中支持为单条已发布工作流生成/轮换独立 `apiToken`（库内仅存 **SHA-256 哈希 + 展示前缀**，创建时明文仅返回一次，同 `xxl_ai` 安全习惯）。适用范围仅限单条工作流触发，零数据库表变更。
  - **平台治理方案（对齐 LightBot `ApiKeyAuthInterceptor`）**：新增 `xxl_ai_api_key` 表（`id`、`space_id`、`name`、`key_hash`、`key_prefix`、`scope_type`、`scope_ids`、`rate_limit_rpm`、`expire_time`、`status`），统一支持按空间签发、绑定多条 Workflow（未来也可平滑扩展给 Agent 对话 API 复用）、支持 RPM 限流与过期禁用。
  - **选型建议**：若近期只有定时任务/一两个内部系统调工作流，可先用轻量化方案；若平台定位即将面向多部门或外部集成方开放，建议直接按平台治理方案建 1 张 `xxl_ai_api_key` 表，避免后续迁移两套密钥体系。
- **执行与风控规则**：
  - 强制调用 `WorkflowService.runPublished(spaceId, id, inputs, "API")`，确保草稿/停用工作流返回 403/400，且 `allowMock` 恒为 `false`；
  - 对外响应体仅返回 `{executionId, status, durationMs, totalTokens, output, errorMsg}`，**不默认暴露内部节点 Prompt 与执行快照**，排查细节仍进后台【执行记录】页签按 `triggerType = API` 检索；
  - 限流保护：按 Token + IP 做 Redis 滑动窗口限流，防止外部死循环脚本刷爆模型账单。

---

## 四、P2 阶段（按需演进）：发布隔离、轻表单与画布体验升级

当 P0/P1 已在真实业务跑通 5~10 条高频工作流后，再按实际痛点依次推进以下增强，避免过早重投入：

1. **草稿与发布态版本冻结（解决线上修改误伤）**：
   - `xxl_ai_workflow` 增加 `published_graph_json`（或拆分极简版本快照字段），后台点击【保存】只更新草稿 `graph_json`，不影响线上 Agent 或 OpenAPI 正在调用的版本；只有点击【发布】时才通过拓扑校验并将草稿冻结拷贝到 `published_graph_json`。
2. **零代码「工作流表单轻应用」页**：
   - 参考公开对话链接 `/chat/{uuid}` 的免登思路（可复用后台登录态或受控分享码），前端根据 `START.config.fields` 自动渲染出标准表单输入框，员工无需聊天、填完表单点「提交」即可同步拿到结构化输出卡片或下载产物，补齐非对话型填表业务场景。
3. **编排体验与复杂节点升级（衔接 `[FEAT-009]` 阶段二与 `[FEAT-016]`）**：
   - 接入 Vue Flow 拖拽画布与节点配置表单（模型/知识库/MCP 改为下拉选择，消灭手填 ID）；
   - `CONDITION` 节点升级支持 `AND / OR` 多条件组合逻辑；
   - 新增 `AGENT` 节点（受控嵌套调用专项 Agent，见下节防递归约束）与 `CONFIRM` 节点（对接 `[FEAT-016]` P1 的 24 小时 Redis Checkpoint 挂起与人工表单审批恢复）。

---

## 五、核心风险清单与验收标准

### 5.1 架构与安全风险防范

| 风险项 | 触发场景 | 防护策略 |
|---|---|---|
| **同步工具调用拖死主对话流** | Agent 在单轮对话中调用包含多个耗时 LLM/HTTP 节点的工作流 | ① `CHAT` 触发态收紧工作流单次超时（默认 90s）；<br/>② `ObservableToolCallback` 调用前即推 `RUNNING` 帧激活前端胶囊，防假死；<br/>③ 将对话页 `cancelled` 信号注入 `WorkflowContext`，支持用户点 Stop 中断后续节点。 |
| **未来双向递归无限循环** | 若 P2 既支持「Agent 调 Workflow」又支持「Workflow 内嵌 `AGENT` 节点」，可能出现 `Agent A -> Workflow X -> Agent A` 死循环 | **强制深度熔断（`depth <= 1`，同 `SubAgentTool` 铁律）**：`WorkflowToolFactory` 包装给 Agent 调用的工作流上下文中携带调用深度标记；当工作流内部调用 `AGENT` 节点时，剥离该子 Agent 的 `workflowIds` 与 `subAgentIds`，物理杜绝嵌套递归。 |
| **`HTTP` 节点 SSRF 与凭据泄露** | `url` 引用用户输入参数拼接后访问内网元数据，或 `headers` 含 `Bearer` 密钥落库 `execution_json` | ① URL 协议白名单 + DNS 解析后校验 IP 网段 + 禁重定向 + 私有白名单显式放行；<br/>② 快照保存前自动对敏感 Header 脱敏。 |
| **Mock 假数据漏进生产环境** | 模板工作流忘记填写 `modelId` / `kbIds`，被 Agent 或外部系统调用后仍返回 `mockResponse` | `WorkflowService#runPublished` 硬编码强制 `ctx.setAllowMock(false)`，`status != 1` 一律拒绝执行。 |
| **Token 账单与监控失真** | 主 Agent 调工作流耗费了大量 Token，但主对话 `TraceCollector` 只记了外部一次工具调用的壳开销 | `WorkflowToolFactory` 执行完毕后，将工作流返回的 `totalTokens` 与耗时 Span 汇总回写到主会话 `TraceCollector`。 |

### 5.2 分阶段验收清单

#### P0 验收标准（`Workflow-as-a-Tool` + `OPEN-005`）
- [ ] **单测覆盖**：
  - `WorkflowServiceTest` 验证 `runPublished` 对 `status=0`（草稿）与 `status=2`（停用）工作流强制拦截报错；
  - `WorkflowServiceTest` 验证 `allowMock=false` 时即使节点配置了 `mockResponse`/`mockHits`/`mockResult`，未配真实资源也必须抛出异常而非返回 Mock 数据；
  - `WorkflowToolFactoryTest` 验证 `START.fields` 正确转为 JSON Schema，且执行中响应 `cancelled` 中断信号；
- [ ] **页面端到端回归**：
  - 在工作流页发布一条含必填入参的「RAG + LLM」真实工作流；
  - 在 Agent 编辑页勾选绑定该工作流并保存；
  - 在对话工作台故意发一句缺少必填入参的话 → 验证 Agent 先追问补全参数 → 用户补充后验证触发 `workflow__{id}` 工具、工具证据链正常展开、主对话 Token 统计包含工作流消耗。

#### P1 验收标准（`HTTP` 节点 + OpenAPI）
- [ ] **单测覆盖**：
  - `HttpNodeHandlerTest` 验证变量插值、JSON 响应 `{{http_1.json.xxx}}` 路径解析、64KB 响应截断、敏感 Header 快照脱敏，以及拦截 `127.0.0.1` / `169.254.169.254` / `10.0.0.1` 等 SSRF 用例；
  - `OpenApiWorkflowControllerTest` 验证无效 Token、过期 Token、跨工作流越权 Token 与非发布态工作流均返回鉴权/拒绝错误；
- [ ] **联调验证**：
  - 通过 `curl` 携带合法 Token 调用 `POST /openapi/workflow/{id}/run`，成功驱动包含 `HTTP -> CONDITION -> LLM -> END` 的真实业务工作流，且后台【执行记录】页签可按 `triggerType=API` 准确回溯耗时与脱敏后快照。
