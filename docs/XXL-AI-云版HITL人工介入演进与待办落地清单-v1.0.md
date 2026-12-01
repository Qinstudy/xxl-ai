# XXL-AI 云版 HITL（人工介入与审批阻断）演进与待办落地清单（v1.1 · 免登边界收敛版）

> 本文档面向 `XXL-AI` 云版工程研发，先结合主干**公开免登访客访问机制**完成需求真伪裁决，再结合 `LightBot` 零阻塞异步挂起设计与 `XXL-AI-Desk` 底层硬门禁思想，收敛出 **P0 / P0.5 / P1 / P2 四档可落地待办清单**，避免把“匿名访客同体自批高危操作”这类伪需求做进系统。

---

## 一、需求合理性与身份边界裁决（先裁真伪，再排工期）

### 1. 源码核查事实：`XXL-AI` 云版对话端确实全量免登录

- **C 端对话与会话接口均放行登录**：[ChatController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/chat/controller/ChatController.java#L42-L95) 与 [ChatSessionController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/chat/controller/ChatSessionController.java#L33-L75) 均标注 `@XxlSso(login = false)`，仅以 URL `uuid` 和前端 `localStorage` 生成的匿名 `visitorId` 隔离数据；
- **管理后台也复用同一个免登页**：在 [agent/pages/index.vue](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-ui/src/modules/business/agent/pages/index.vue#L63-L69) 中点击「访问 Agent」同样打开免登页 `/#/chat/{uuid}`；仅在研分支 `feat/workflow-dag` 中的画布调试抽屉 `WorkflowDebugDrawer.vue` 处于管理后台 `@XxlSso` 登录态下，后台「对话管理」则由 [SessionController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/controller/SessionController.java#L35-L70) 按 `@XxlSso(permission = "session:default")` + `spaceService.checkSpace` 管控。

### 2. 三类 HITL 在「免登录访问」下的真伪裁决矩阵

| HITL 细分类型 | 谁来点确认？ | 核心目的 | 免登录公开访问下是否合理？ | 排期裁决 |
| :--- | :--- | :--- | :---: | :--- |
| **类型 1：意图澄清与选参**<br>（`AskUserTool` 对话追问卡） | **免登访客本人** | 防止 AI 参数缺失时胡猜跑偏（如询问时间范围、报告格式、偏好维度） | **✅ 完全合理**（无写权、纯提升交互准确度） | **保留 P0（必做）** |
| **类型 2：提交前表单核对**<br>（`ConfirmNode` 动态表单） | **免登访客本人**（或后台调试者） | 提交申请/工单前核对补充字段（或供后台登录构建者在画布调试确认） | **✅ 条件合理**（下游只可走只读或新建“待审工单”，严禁直连写核心库） | **保留 P1（限定语义）** |
| **类型 3：高危操作安全审批**<br>（拦截 `DELETE` / 删改 / 敏感命令） | **若让免登访客本人点「批准」** | 防 Prompt 注入越权删库、防资损 | **❌ 伪需求 / 安全悖论！**<br>匿名攻击者注入诱出 `DELETE` 后再弹卡问攻击者“是否批准？”，等于自己审自己 | **直接砍掉同体自批！** 改为「免登默认一刀切硬拒绝」+「后台异体代批 / SSO 实名后启用」 |

> **核心结论**：在安全域中，只有满足以下两种身份拓扑之一，**审批型 HITL** 才真正成立：
> 1. **前店后厂 · 异体跨端审批**：前台免登访客触发敏感动作后仅提示“已提交待审核”，真正的「批准 / 改金额 / 驳回」按钮只存在于 **已登录 `@XxlSso` 后台的 [SessionController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/controller/SessionController.java)**（管理端「对话管理」）；
> 2. **受信实名 · 同体防呆确认**：仅限**管理后台工作流调试台**，或企业二开将公开页改造为 **内网 SSO / 企微飞书实名认证** 且操作者具备对应业务权限后，才开放给操作者本人做二次防误操作确认（类比桌面端 `xxl-ai-desk` 由本机开发者本人点击确认）。

---

## 二、云端 HITL 三大架构铁律（全局验收底线）

1. **零 Worker 线程阻塞铁律**：[application.properties](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/resources/application.properties#L80-L81) 默认 `xxl-ai.chat.worker.count=4`，[ChatStreamTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java#L61-L185) 消费线程绝不能用 `Future.get()` 或锁等待人工点击；一律采用「状态落盘 ➔ 推流交互事件 ➔ `ackTask` 释放线程 ➔ 回调投递新任务恢复」。
2. **严守 `business / harness` 职责边界**：`business/harness/*` 只放纯运行时工具、节点处理器、Redis 挂起仓储与底层守卫，严禁出现 `@RestController` 或租户查库逻辑；所有对外端点及 `spaceService.checkSpace` / `(uuid, visitorId, sessionId)` 校验全部放在 `business/` 控制器与服务层。
3. **Redis 快照 + `ext_json` 状态与 `expireAt` 双写（规避 LightBot 幽灵表单坑）**：借鉴 LightBot 时必须额外在 `xxl_ai_session_msg.ext_json` 同步写入 `status`（`PENDING / ANSWERED / APPROVED / REJECTED / ABANDONED / EXPIRED`）与 `expireAt` 毫秒时间戳，操作终结或超时后刷新历史会话自动锁定/置灰，绝不留下可重复点击的幽灵表单。

---

## 三、收敛后的四阶段推荐落地优先级总览

```mermaid
flowchart LR
    P0["P0 · 主干最快见效 (0.5~1 天)<br/>AskUserTool 意图澄清选参<br/>(Spring AI 2.0.2 returnDirect)"] --> P05["P0.5 · 免登安全止血 (0.5 天)<br/>ObservableToolCallback 免登高危硬阻断<br/>(不弹匿名自批卡，物理直拒)"]
    P05 --> P1["P1 · feat/workflow-dag (2~3 天)<br/>DAG ConfirmNode 动态表单核对<br/>(访客核对补参 + 后台调试确认)"]
    P1 --> P2["P2 · 按需进阶 (1~2 天)<br/>前店后厂后台异体代批 / SSO实名自批<br/>(管理员代批 + 一次性票据)"]
```

| 优先级 | 阶段名称 | 目标受众 / 使用场景 | 预计工期 | 与原方案相比的收敛变化 |
| :---: | :--- | :--- | :---: | :--- |
| **P0** | **对话级 `AskUserTool` 意图澄清** | **免登访客本人**（通用对话） | **0.5 ~ 1 天** | 保持高优不变：不涉及权限变更，性价比最高 |
| **P0.5** | **免登高危操作一刀切硬阻断** | **免登公开链路安全兜底** | **0.5 天** | **新增高优止血项**：不给匿名访客弹批准卡，命中写库/危险命令直接底层报错拒绝 |
| **P1** | **DAG `ConfirmNode` 动态表单核对** | ① **免登访客提交前信息核对**；② **后台调试台** | **2 ~ 3 天** | 明确免登端定位为“补参/核对提交”，不直接承接越权高危审批 |
| **P2** | **后台异体代批 / SSO 实名审批票据** | **后台 `@XxlSso` 主管异体代批** / **已实名二开企业** | **1 ~ 2 天** | **砍掉匿名访客同体自批**，改为后台「对话管理」代批或以 SSO 实名为前置条件 |

---

## 四、各阶段详细工程待办清单（To-Do Checklist）

### 阶段一（P0 · 0.5~1 天）：对话级 `AskUserTool` 轻量澄清与选参

> **源码级必读避坑**：
> 1. 根 [pom.xml](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/pom.xml#L46) 已使用 `Spring AI 2.0.2`，[ObservableToolCallback.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ObservableToolCallback.java#L85-L88) 原样透传 `getToolMetadata()`，直接声明 `returnDirect = true` 即可自动跳出工具循环，无需重写 `LlmChatTool`；
> 2. 因 [LlmChatTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/llm/LlmChatTool.java#L121-L141) `buildMessages` 仅回放 `user/assistant` 纯文本，**`AskUserTool` 绝不能 return 裸 JSON 字符串**：应通过旁路回调把结构化 `questions` JSON 推给 `EVENT_INTERACTION` 与 `ext_json.interaction` 渲染卡片，而返回值输出清晰可读的中文 Markdown 提问清单作为助手正文落库。

- [ ] **1. 新增 `AskUserTool.java`（`business/harness/chat/`）**
  - 参考 LightBot [AskUserTool.java](file:///e:/code/spring-ai-project/juejin-gitee/LightBot/lightbot-tool/src/main/java/com/lightbot/tool/builtin/AskUserTool.java#L43-L120) 收敛 `1~5` 题结构（`questionId / question / options / multiSelect / allowOther`）；
  - 声明 `ToolMetadata.builder().returnDirect(true).build()`；通过 `Consumer<String> onInteraction` 发送 `{"type":"ask_user","status":"PENDING","questions":[...]}`，方法返回人类可读中文 Markdown 提问摘要。
- [ ] **2. 扩展 `ChatStreamTool.java` 与 `TraceCollector.java`**
  - 在 [ChatStreamTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java#L66-L86) 新增 `EVENT_INTERACTION = "interaction"` 并推入结果流；
  - 在 [TraceCollector.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/TraceCollector.java#L41-L48) 增加 `interaction` 字段随 `ext_json` 落库；
  - 在 Agent 工具组装处接入（注意避免与外部 `Filesystem MCP` 类重名冲突，定位纯用户交互引导）。
- [ ] **3. 前端 `ChatInteractionCard.vue` 与双语词条**
  - 在 `xxl-ai-ui/src/modules/business/chat/components/` 抽离 `ChatInteractionCard.vue`，支持单选即提交、多选组装与开放补充输入；提交后调 `/chat/send` 发起下一轮并锁定原卡片防重复提交；
  - 在 [chat/pages/index.vue](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-ui/src/modules/business/chat/pages/index.vue) 接入 SSE `interaction` 事件与历史 `ext_json.interaction` 还原；
  - 在 [zh.json](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-ui/src/i18n/locales/zh.json) 与 [en.json](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-ui/src/i18n/locales/en.json) 成对新增 `business.chat.*` 词条。
- [ ] **4. DoD 验收**：触发 `ask_user` 后 SSE 立即收敛 `done`、Worker 线程不挂起；`F5` 刷新后选项卡可还原，点选后下一轮延续任务上下文。

---

### 阶段二（P0.5 · 0.5 天 · 公开端强烈建议必补）：`ObservableToolCallback` 免登高危操作物理硬阻断

> **设计动机**：免登录公开访客**不应拥有高危写权限，更不能由访客自己点批准**。与其花 2 天做不安全的匿名审批 UI，不如先花半天在底层直接把写库/高危命令物理封死（即使模型被 Prompt 注入也调不出去）。

- [ ] **1. 工具与 MCP 策略标签（`business/mcp/` + `business/harness/`）**
  - 为 MCP 配置或 Agent 调用上下文增加运行域身份标识（`accessMode = PUBLIC_ANON | ADMIN_DEBUG | AUTHENTICATED_SSO`）与 MCP 审批策略开关（`READ_ONLY` / `GUARD_WRITE` / `TRUSTED`）。
- [ ] **2. `ObservableToolCallback` 物理直拒守卫（`business/harness/chat/`）**
  - 新增轻量化规则判断器 `ToolApprovalGuard.java`：识别写操作 SQL 关键字（`INSERT / UPDATE / DELETE / DROP / TRUNCATE / ALTER / GRANT`）、危险 Shell 命令（`rm / mv / chmod / wget / curl | sh`）或受保护系统路径；
  - 在 [ObservableToolCallback.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ObservableToolCallback.java#L26) 执行 `delegate.call(...)` 前检测：当处于 `PUBLIC_ANON` 免登态且触发高危写操作（或 P2 后台审批未开通）时，**不弹任何批准卡片，直接拦截底层调用并向模型/用户返回明确只读安全提示（`PERMISSION_DENIED_READONLY`）**，同步写入 `TraceCollector` 拦截审计日志。
- [ ] **3. DoD 验收**：在 `/#/chat/{uuid}` 中构造 Prompt 注入要求执行 `DELETE` 或删除目录命令，后台确认 `delegate.call` 零执行，审计轨迹明确标出拦截原因。

---

### 阶段三（P1 · 2~3 天 · `feat/workflow-dag`）：DAG `ConfirmNode` 动态表单核对与挂起恢复双闭环

> **场景限定（合规边界）**：
> - **面向免登公开页**：`ConfirmNode` 仅用于 **“访客提交前表单信息核对 / 补充联系人与工单要素”**（后续节点创建 `PENDING_REVIEW` 待人工处理的工单或只读分析，不直改核心业务状态）；
> - **面向管理后台 `WorkflowDebugDrawer.vue`**：供已登录构建者在画布调试时模拟断点检查并修正 `variables` 继续往下跑。

- [ ] **1. 状态枚举与 `CONFIRM` 节点定义**
  - 在 [SessionConstant.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/constant/SessionConstant.java#L18-L24) 新增 `MSG_STATUS_SUSPENDED = 3`；
  - 在 [WorkflowNode.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/workflow/model/WorkflowNode.java) 注册 `CONFIRM` 节点（含 `message`、`formFields[]`、`timeoutSeconds` 默认 `86400`）。
- [ ] **2. 快照结构与 Redis 仓储（`business/harness/workflow/`）**
  - 新建 `WorkflowSuspendedSnapshot.java`（参考 LightBot [WorkflowSuspendedRun.java](file:///e:/code/spring-ai-project/juejin-gitee/LightBot/lightbot-workflow/src/main/java/com/lightbot/workflow/WorkflowSuspendedRun.java#L20-L53)）：锁定 `workflowGraphJson`、`variables`、`nodeOutputs`、`nextNodeId`、`expireAt`、`visitorId`、`spaceId`、`source（debug / chat）`；
  - 新建 `WorkflowSuspendStore.java`（参考 [WorkflowRunStateUtil.java](file:///e:/code/spring-ai-project/juejin-gitee/LightBot/lightbot-workflow/src/main/java/com/lightbot/util/WorkflowRunStateUtil.java#L16-L65)）：Redis Key `xxl-ai:workflow:suspended:{runId}`，TTL `24h`。
- [ ] **3. `ConfirmNodeHandler` 与 `WorkflowDagEngine` 挂起续跑改造**
  - 新增 `ConfirmNodeHandler.java` 支持 `info`（纯展示 `{{var}}`）+ `text / textarea / number / select / radio` 五类可编辑表单控件（参考 LightBot [ConfirmNodeProcessor.java](file:///e:/code/spring-ai-project/juejin-gitee/LightBot/lightbot-workflow/src/main/java/com/lightbot/workflow/processor/ConfirmNodeProcessor.java#L60-L156)）；
  - 改造 [WorkflowDagEngine.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/workflow/WorkflowDagEngine.java)：遇挂起信号写快照、推 `EVENT_INTERACTION`、收敛 `MSG_STATUS_SUSPENDED`；新增 `resumeFrom(snapshot, formInput)` 将修改后的表单值写回上下文并从 `nextNodeId` 续跑。
- [ ] **4. 恢复/放弃接口与严格双端鉴权（`business/`）**
  - 在 `WorkflowExecutionController.java`（调试台）新增 `/resume`、`/abandon`，校验 `@XxlSso` 与 [SpaceService.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/space/service/SpaceService.java#L52) `checkSpace`；
  - 在 [ChatController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/chat/controller/ChatController.java) 新增 `/chat/workflow/resume`（原子 `GETDEL` 防并发重复提交）与 `/chat/workflow/abandon`（清 Redis 快照并同步把原消息 `ext_json` 覆写为 `ABANDONED` 防幽灵表单），强制校验 `(uuid, visitorId, sessionId, msgId, runId)` 归属。
- [ ] **5. 前端画布节点配置器、表单控件与双语词条（`xxl-ai-ui`）**
  - 工作流画布与 `WorkflowDebugDrawer.vue` 支持 `Confirm` 节点可视化配置与调试续跑；对话页 `ChatInteractionCard.vue` 支持可编辑表单渲染、`expireAt` 倒计时与超期/放弃只读锁定；成对更新 `zh.json` / `en.json`。
- [ ] **6. DoD 验收**：`Confirm` 挂起不占 Worker；修改默认值继续后下游拿到新值；点击放弃或超时后刷新无法二次提交。

---

### 阶段四（P2 · 按需进阶 · 1~2 天）：「前店后厂」后台异体代批 / SSO 实名审批票据

> **严格准入前提（必须满足其一才开发本阶段）**：
> - **条件 A（保持公开页免登）**：审批操作只放在 **管理后台 [SessionController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/controller/SessionController.java)（对话管理菜单）**，由已登录主管异体审批；
> - **条件 B（二开接入企业 SSO/企微实名）**：`visitorId` 已绑定真实员工工号且可查验操作者权限后，才允许该实名员工本人执行防呆自批。

- [ ] **1. 一次性审批票据与挂起通道（`ObservableToolCallback.java` + `ChatStreamTool.java`）**
  - 当满足条件 A 或 B 且工具配置开启 `REQUIRE_APPROVAL` 时，`ObservableToolCallback` 核验到 `ToolContext` 无已签名 `argsHash` 凭证，生成 Redis 票据 `xxl-ai:hitl:ticket:{ticketId}`（绑定 `spaceId, agentId, sessionId, msgId, requesterVisitorId, toolName, argumentsJson, argsHash, expireAt`，TTL `30min`），推送待审结构入 `ext_json`（前台显示“操作已冻结，等待负责人审批”或实名员工显示确认卡），抛出受控 `ToolApprovalRequiredException` 让 `ChatStreamTool` 安全 `ackTask` 收尾。
- [ ] **2. 异体代批与防重放接口（`SessionController.java` + 条件化 `ChatController.java`）**
  - **后台代批主通道（[SessionController.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/controller/SessionController.java)）**：新增 `@XxlSso(permission = "session:approve")` 的 `/session/tool/approve` 与 `/session/tool/reject`，强校验 `spaceService.checkSpace`；
  - 原子 `GETDEL` 消费 `ticketId` 并比对 `argsHash` 防并发重放与参数篡改；审批通过后使用原始锁定参数执行目标工具、记入 `TraceCollector`，并向原会话结果流推入续答结果；拒绝则回写 `ext_json` 为 `REJECTED`。
  - **后台「对话管理」待审队列 UI（`xxl-ai-ui/src/modules/business/session/`）**：列表支持筛选 `status = MSG_STATUS_SUSPENDED` 的待审对话，详情高亮展示请求方工号/访客、精确 SQL/Shell 参数与「批准执行 / 驳回」操作及双语词条。
- [ ] **3. DoD 验收**：匿名免登端无法调用任何审批接口；并发两次批准同一 `ticketId` 仅首次生效、第二次因 `GETDEL` 被拒；管理员跨空间审批越权返回拒绝。

---

## 五、全链路联调与上线前验收测试矩阵

| 用例编号 | 验证场景 | 操作与检查点 | 验收通过标准 |
| :---: | :--- | :--- | :--- |
| **HITL-01** | **免登端高危物理直拒（P0.5）** | 在公开页 `/#/chat/{uuid}` 通过 Prompt 注入诱导模型执行 `DELETE` 或危险 Shell 命令 | `ObservableToolCallback` 物理阻断，`delegate.call` 未触发，前台不弹出“批准执行”按钮 |
| **HITL-02** | **Worker 防饿死压测（全阶段）** | `xxl-ai.chat.worker.count=4` 下并发挂起 10 个 `Confirm` / 待审会话，随即发送第 11 个普通提问 | 第 11 个会话正常秒级首字响应，后台 4 根线程无阻塞 |
| **HITL-03** | **`F5` 刷新与防幽灵表单（P0/P1）** | 挂起中、点击放弃后、`expireAt` 超期后分别按 `F5` 刷新页面与点接口重试 | 挂起中正常还原；放弃/超期后界面只读锁定，重放恢复请求被服务端拒绝 |
| **HITL-04** | **异体跨空间审批越权拦截（P2）** | 免登访客直接请求后台审批接口，或 B 空间管理员尝试审批 A 空间的挂起票据 | 返回权限校验失败，Redis 票据与底层工具零执行 |
| **HITL-05** | **高危票据防篡改与防重放（P2）** | 并发两次提交同一 `ticketId` 批准请求，或伪造修改后的 SQL 参数 | `GETDEL` 保证最多执行 1 次；参数与 `argsHash` 不符直接拒绝 |
