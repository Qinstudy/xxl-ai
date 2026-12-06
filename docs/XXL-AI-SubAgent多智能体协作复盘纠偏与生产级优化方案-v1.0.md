# XXL-AI SubAgent 多智能体协作复盘纠偏与生产级优化方案（v1.0）

> 文档状态：待实施 ｜ 适用模块：`xxl-ai-api`、`xxl-ai-ui`、`docs` ｜ 关联特性：`[FEAT-013]` SubAgents 多智能体协作、前序方案 [XXL-AI-SubAgent多智能体架构演进与自适应拆解设计方案.md](./XXL-AI-SubAgent多智能体架构演进与自适应拆解设计方案.md)、协同方案 [XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md](./XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md)

---

## 一、现状架构复盘与四大关键认知纠偏

### 1.1 自适应单门面三模式全景

当前分支 `[FEAT-013]` 已废弃早期“每个子 Agent 注册一个 `subagent_{id}` 工具、串行阻塞执行”的方案，演进为**自适应单门面（每轮最多 0 或 1 个协同工具）+ 并行批处理 + 一层深度隔离（Depth=1）+ 全链路白盒追踪**架构。后台配置的 `subAgentIds`（关联预置子 Agent）与 `autoDecomposeStatus`（自主任务拆解开关）决定运行期向主 Agent 暴露哪个协同门面工具：

```mermaid
flowchart TD
    Cfg["主 Agent 配置 (xxl_ai_agent): subAgentIds + autoDecomposeStatus"] --> Filter["运行期过滤: 同 spaceId 且 publishStatus == 1"]
    Filter -->|"仅有有效预置专家"| ModeA["模式 A: 暴露 delegate_specialist"]
    Filter -->|"仅开启自主拆解"| ModeB["模式 B: 暴露 decompose_and_spawn"]
    Filter -->|"两者同时开启"| ModeC["模式 C: 暴露 dispatch_subagents"]
    Filter -->|"两者均未启用"| None["普通单 Agent (0 个协同工具)"]

    ModeA & ModeB & ModeC --> Prompt["ChatStreamTool#buildSystemPrompt 追加多智能体协同规范"]
    Prompt --> Arbiter["模式 C 路由纠偏: matchExistingSpecialist (优先重定向预置专家)"]
    Arbiter --> Pool["subAgentExecutor 线程池并行 (单批最多 4 项 / 默认超时 180s)"]
    Pool --> SpecPath["预置专家路径: 子模型 + 子RAG + 子MCP (无SubAgentTool)"]
    Pool --> DynPath["瞬态专家路径: 主模型 + 主RAG + 主MCP (无SubAgentTool)"]
    SpecPath & DynPath --> Obs["TraceCollector + ObservableToolCallback (EVENT_TOOL / EVENT_REFERENCE / Token汇总)"]
```

### 1.2 四大核心讨论纠偏点

围绕多智能体协作机制、硬编码边界及与 `refs/aiagentdemo` 的差异，结合源码核查明确以下四点纠偏：

#### 纠偏 1：工具的 `name`、`description` 与 `Schema` 约束的是“主 LLM”，不是“子智能体”
- **常见误解**：认为 `delegate_specialist` / `decompose_and_spawn` / `dispatch_subagents` 的 `name` 和 `description` 在约束子智能体的行为。
- **源码事实**：这三个工具定义的 `name`、`description` 和 `inputSchema` 全部注册在**主智能体（Supervisor LLM）**的 Tool Calling 列表上（见 [ChatStreamTool.java#L1083-L1086](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java#L1083-L1086)），约束的是主 LLM“**什么时候拆分、怎么选专家、按什么 JSON 结构传参**”。
- **子智能体自身行为的真正约束来源**：
  - **预置专家**：完全由数据库 `xxl_ai_agent.system_prompt` 驱动（见 [SubAgentTool.java#L668](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L668)）；
  - **瞬态专家**：由主 LLM 在工具入参中现场生成的 `systemInstruction` 驱动，仅当为空时才回退 Java 默认兜底文案（见 [SubAgentTool.java#L884-L886](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L884-L886)）。

#### 纠偏 2：`SubAgentTool#buildHybridDispatchCallback` 并非“纯硬编码”，而是三层混合结构
以最复杂的混合门面 [SubAgentTool.java#L288-L319](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L288-L319) 为例，其实现清晰分为三层：

1. **硬编码层（协议骨架与调度框架）**：
   - 工具名固定为 `delegate_specialist` / `decompose_and_spawn` / `dispatch_subagents`；
   - 入参结构固定为 3 套 JSON Schema 常量（`DELEGATE_SPECIALIST_SCHEMA` / `DECOMPOSE_SPAWN_SCHEMA` / `HYBRID_DISPATCH_SCHEMA`，见 [SubAgentTool.java#L75-L179](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L75-L179)）；
   - 调度规则模板固定，并发配额固定为 `MAX_PARALLEL_SUBTASKS = 4`。原因在于 Java 反序列化器（`parseHybridTasks` 等）需要确定性字段来路由任务。
2. **数据库动态拼装层（业务名录零硬编码）**：
   - 每次对话装配工具时，`buildTools`（[SubAgentTool.java#L244-L262](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L244-L262)）实时查询主 Agent 绑定的子 Agent，过滤同 `spaceId` 且 `publishStatus == 1` 的记录，随后由 [buildHybridDispatchCallback#L295-L298](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L295-L298) 与 `buildDelegateSpecialistCallback` 将各专家的 `ID`、`name`、`intro` 动态拼入工具 `description`。后台增删改专家后，下一轮对话立即生效。
3. **Java 代码硬拦截层（而非仅靠文字软提示）**：
   - `description` 对大模型只是软提示，系统在运行期通过硬代码兜底：模式 A 下 `specialistMap.get(agentId)` 查不到直接返回 `[委派失败]`；所有模式对 `tasks` 强制 `subList(0, 4)` 截断；模式 C 通过 `matchExistingSpecialist` 强制纠偏重定向；子任务装配时代码层面绝不注入 `SubAgentTool` 以锁死 `Depth=1`；保存与运行时均校验同 `spaceId` 防越权。

#### 纠偏 3：与 `aiagentdemo` 的核心区别不在“是否写死工具描述”，而在五层架构分化
- **反直觉事实**：`refs/aiagentdemo` 同样依赖 Spring AI `ToolCallback` 的 `name/description/Schema` 引导主 LLM，且它在 [AgentCore.java#L63-L84](../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/core/AgentCore.java#L63-L84) 启动期（`afterPropertiesSet()`）将 [SubAgentTool.java](../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/service/tool/impl/SubAgentTool.java) 中的 3 个工具全局静态写死注册，**比 XXL-AI 更彻底硬编码**（无任何数据库专家名录与请求级裁剪）。
- 两者真正的本质差异在于：`aiagentdemo` 是“**给主 LLM 一套内存级有状态子会话 CRUD 工具**”，而 XXL-AI 是“**请求级动态拼装的批处理并行调度网关**”（详见第二章对标表）。

#### 纠偏 4：文档与源码超时口径存在漂移
- [XXL-AI-FEAT-006与FEAT-013本地测试验证指南.md#L127](./XXL-AI-FEAT-006与FEAT-013本地测试验证指南.md#L127) 及 [SubAgentTool.java#L43](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L43) 类头注释仍写着“单个子任务硬超时 `60s`”；
- **代码实际值**：`SubAgentTool.SUBTASK_TIMEOUT_SECONDS`（[SubAgentTool.java#L61-L65](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L61-L65)）已调整为 `180` 秒（可通过 `xxl-ai.subagent.timeout-seconds` 覆盖），文档与类注释尚未同步。

---

## 二、三项目源码深度对标与生产盲区诊断

### 2.1 XXL-AI vs `aiagentdemo` vs `LightBot` 全景对照

| 对比维度 | `refs/aiagentdemo` | `refs/LightBot` | `XXL-AI` (`[FEAT-013]`) |
|---|---|---|---|
| **核心范式** | 纯动态裂变、有状态多轮交互 | 纯静态预置、持久化可续跑 | 预置 + 动态混合、无状态批处理并行 |
| **资产与存储模型** | 无库表；全局内存 `ConcurrentHashMap<String, SubAgent>`（[SubAgentManager.java](../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/core/SubAgentManager.java#L22)） | 独立实体与运行表：`subagent`（[SubAgent.java](../refs/LightBot/lightbot-tool/src/main/java/com/lightbot/entity/SubAgent.java)）+ `subagent_run` + `subagent_task_batch` | **零新表**：复用 `xxl_ai_agent`（`sub_agent_ids`、`auto_decompose_status`），追踪归集入消息 `ext_json` |
| **工具暴露协议** | 启动期全局固定 3 工具：`create_sub_agent`、`chat_with_sub_agent`、`destroy_sub_agent` | 单一门面：`delegate_to_subagent`（支持 `sync`/`parallel`、`tasks`、`thread_id`，`subagent_name` 强校验 `enum`，见 [DelegateSubAgentTool.java](../refs/LightBot/lightbot-tool/src/main/java/com/lightbot/subagent/DelegateSubAgentTool.java#L54-L72)） | 请求期按配置 4 选 1 暴露 0~1 个门面：`delegate_specialist` / `decompose_and_spawn` / `dispatch_subagents` |
| **自主拆解能力** | 支持（唯一模式） | **不支持**（仅限预置绑定专家） | 支持（模式 B/C 开启 `autoDecomposeStatus=1`） |
| **并发与调度机制** | 依赖主 LLM 逐轮调工具，无内置并行批调度 | 单批最多 5 任务，`parallel` 模式走 `subAgentExecutor`（默认并发度 3，[SubAgentTaskServiceImpl.java](../refs/LightBot/lightbot-agent/src/main/java/com/lightbot/subagent/service/impl/SubAgentTaskServiceImpl.java#L44-L108)） | 强制批量并行，单批硬截断 4 任务，专用线程池 `subAgentExecutor`（4~12 线程，队列 50） |
| **子记忆与续跑** | **支持**：私有 `ChatMemory`（10 轮），可反复 `chat_with_sub_agent`（[SubAgent.java](../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/core/SubAgent.java#L46-L72)） | **支持**：Redis `subagent:msg:*` 保存历史（24h TTL，最多 100 条），支持传 `thread_id` 续跑（[SubAgentThreadManager.java](../refs/LightBot/lightbot-tool/src/main/java/com/lightbot/subagent/SubAgentThreadManager.java)） | **不支持**：每次均为无历史单次调用，完成后即销毁，无法针对单一子任务续跑追问 |
| **子工具与权限控制** | **无**：裸调共享 `ChatClient`，无 RAG/Tool/MCP | 独立流式工具循环（最多 6 轮）+ 严格权限过滤策略 [SubAgentPermissionPolicy.java](../refs/LightBot/lightbot-tool/src/main/java/com/lightbot/subagent/SubAgentPermissionPolicy.java)（拦截禁用、`subagentAllowed=false`、危险工具及 `present_artifacts`） | 预置专家用自身模型+RAG+MCP；瞬态专家继承主模型+RAG+MCP；**暂无 MCP 读写/危险工具过滤** |
| **可靠性与治理** | 无超时、无取消、无幂等；LLM 忘调 `destroy` 即内存泄漏 | `requestId` 幂等、DB 状态与取消表、流式 chunk 间隔停滞检测、重试、`write_todos` 协议（[MessageMiddleware.java#L135-L144](../refs/LightBot/lightbot-agent/src/main/java/com/lightbot/service/chat/MessageMiddleware.java#L135-L144)） | `AtomicBoolean cancelled` 级联中断、`orTimeout(180s)`、Depth=1 硬隔离、全链路 Trace/Token 汇聚 |

### 2.2 客观双向 Trade-off 与五大生产盲区

**当前方案优势（为什么这样演进）**：
- 以极低的数据库与实体复杂度（不新增表、不割裂 Agent 管理台），同时满足了“受控专家协同”和“开放式自主拆解”两种需求；
- 比 `aiagentdemo` 多出了并发编排、隔离红线、级联取消与前端胶囊/瀑布图/引用穿透追踪，具备工程演示与内测验证的基础完备性。

**容易被低估的五大生产短板与隐形陷阱**：

1. **高危盲区：瞬态专家无条件继承主 Agent 全部 MCP 工具（无权限隔离）**
   - 在 [SubAgentTool.java#L873](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L873) 中，动态裂变出的最多 4 个瞬态专家直接继承 `mcpToolFactory.buildTools(parentAgent)` 的全部 MCP 工具，完全缺失类似 `LightBot` `SubAgentPermissionPolicy` 的写操作/危险工具拦截。
   - **后果**：若主 Agent 绑定了写库、发邮件、建工单或支付等有副作用的 MCP，4 个并行瞬态专家极易在一次提问中并发重复写入或误操作外部系统。
2. **脆弱规则：模式 C 路由纠偏 `isRoleOverlapped` 存在“闲置参数 + 漏劫持/误劫持”双重缺陷**
   - 在 [SubAgentTool.java#L434-L447](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L434-L447) 中，方法签名虽传入了 `task` 和 `staticIntro`，但**方法体内完全没有使用这两个参数**，仅对剥离停用词后的名称做 `contains` 与字符 Bigram Dice `>= 0.50` 判断：
     - **漏劫持**：预置专家叫 `SQL性能专家`，LLM 动态命名为 `数据库调优顾问` -> 去停用词后 `sql性能` 与 `数据库调优` Dice 系数为 `0.0`，纠偏失效，绕过了预置专家专属知识库与 MCP；
     - **误劫持**：若预置专家名称偏短（如 `安全专家` 去停用词后剩 `安全`），LLM 动态拆出 `供应链安全分析`，因满足 `contains("安全")` 会被强行劫持到代码安全专家，路由完全错误。
3. **模型兼容性与 Token 成本：`HYBRID_DISPATCH_SCHEMA` 对中小模型不友好**
   - `HYBRID_DISPATCH_SCHEMA` 将 `agentId` 与 `roleName`/`systemInstruction` 全部定义为同级可选属性，`required` 只有 `["task"]`，互斥规则全写在 `description` 文本里。中小参数模型（如部分 7B~14B 或兼容网关模型）在模式 C 下容易同时填写两套字段或只传 `task`。
   - 同时，已绑定专家的 `intro` 无截断地拼接进工具 `description`，在主 Agent 多轮 Tool Calling 推理中每轮都会重复计入输入 Token。
4. **木桶效应与单次一次性调用限制**
   - [awaitAndFormatResults](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L1032-L1059) 使用 `CompletableFuture.allOf(...).get(timeoutSeconds + 5L)` 同步阻塞等待整批结束。当 4 个子任务中前 3 个 5s 完成、第 4 个卡死至 `180s` 时，主会话必须整整僵持 3 分钟才能给用户吐出第一个结论字。
   - 子专家无独立短时记忆，主 LLM 发现某个子专家报告细节不足时无法原地追问，只能重新拼装更长的 `task` 重跑全套流程（包括重复 RAG 检索）。
5. **缺乏成本护栏与跨会话审计**
   - 开启模式 B/C 后，若用户提问较宽泛且系统 Prompt 抑制不足，单次对话可触发“1 次主规划 + 4 次子 RAG + 4 次子 LLM + 1 次主汇总”，Token 消耗扩大 5~6 倍；且缺少空间级调用统计（触发频次、纠偏命中率、超时率），难以做费用治理。

---

## 三、分阶段生产级优化落地方案（P0 / P1 / P2）

优化遵循 `AGENTS.md` 中的 KISS 与微创原则：**不推翻单门面并行框架，不新增重型子任务数据库表**，沿现有 `business` -> `harness` 单向边界分三期演进。

### 3.1 P0 阶段（1~2 天）：安全止血、路由纠偏加固与口径收口

#### P0-1：新增 `SubAgentToolPolicy`，隔离并行写操作副作用
- **落位**：`xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentToolPolicy.java`（不新增表）。
- **核心策略**：
  1. 新增配置开关 `xxl-ai.subagent.decompose-inherit-mcp`（建议默认设为 `false` 阻断瞬态专家隐式继承 MCP；若设为 `true`，则强制经过只读工具白名单过滤）。
  2. 对标 `LightBot` [SubAgentPermissionPolicy.java](../refs/LightBot/lightbot-tool/src/main/java/com/lightbot/subagent/SubAgentPermissionPolicy.java)，为 `SubAgentToolPolicy` 建立黑/白名单规则：默认拦截名称或描述含写语义/高危关键字（如 `create_`、`update_`、`delete_`、`remove_`、`send_`、`exec_`、`write_`、`pay_`）的 MCP 工具，或在工具元数据层面支持配置 `subagentAllowed` / `readOnly`。
  3. 对被策略剥离的 MCP 工具，向 `TraceCollector` 写入一条 `WARN` 日志：`[权限策略] 瞬态专家 [...] 已剥离高风险写工具 [...], 仅允许预置专家显式绑定使用`。
- **Trade-off**：开启默认拦截后，模式 B 瞬态专家默认只能做“模型推理 + RAG 检索”，如需调用外部写工具必须先固化为预置专家或在配置显式放行，用微小的灵活度退让换取并发写入安全。

#### P0-2：重构模式 C 路由纠偏与 `HYBRID_DISPATCH_SCHEMA` 显式判别
1. **加固 `matchExistingSpecialist` 与 `isRoleOverlapped`**（[SubAgentTool.java#L394-L471](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L394-L471)）：
   - **消除短词误劫持**：`contains` 匹配增加有效核心词最小长度门槛（去除停用词后长度 `< 3` 个字符且非纯英文缩写如 `sql` 时，禁止使用弱包含匹配，必须依靠完整词边界或复合权重）。
   - **启用闲置的 `staticIntro` 与 `task`**：从预置专家 `intro` 提取核心领域关键词集合（结合 `name`），计算动态角色（`roleName` + `task` 摘要）与预置专家领域词的联合命中率。
   - **置信度分级门控**：
     - 高置信度（如归一化核心词完全相等，或名称+简介联合匹配分 `>= 0.75`）：执行自动路由劫持重定向，记 `WARN` 日志；
     - 中低置信度（`0.45 ~ 0.74`）：仅记录 `INFO` 疑似重叠提示日志供调优，不强行改道，避免错路由灾难。
2. **清晰化 `HYBRID_DISPATCH_SCHEMA`**：
   - 在 `tasks.items.properties` 中新增 `dispatchType` 枚举字段（`"specialist"` / `"dynamic"`），并在 Java 解析层 `parseHybridTasks` **同时兼容**“显式传 `dispatchType`”和“旧模型漏传 `dispatchType` 但填了 `agentId` 或 `roleName`”两种情况，显著降低中小模型漏填错填率。

#### P0-3：同步文档与代码超时口径
- 统一更新 [XXL-AI-FEAT-006与FEAT-013本地测试验证指南.md#L127](./XXL-AI-FEAT-006与FEAT-013本地测试验证指南.md#L127) 及 [SubAgentTool.java#L43](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/SubAgentTool.java#L43) 类头注释，将硬超时描述由旧口径 `60s` 校准为当前实际配置口径 `180s`（及 `xxl-ai.subagent.timeout-seconds` 配置说明）。

---

### 3.2 P1 阶段（2~4 天）：打破木桶延迟、成本护栏与同会话轻量续跑

#### P1-1：收敛单任务超时与批次部分成功降级（打破 180s 木桶效应）
- **问题**：单批 `180s` 兜底等待导致一个慢子任务卡死整场对话。
- **方案**：
  1. 将默认单子任务超时从 `180s` 收敛为可配置的更合理默认区间（如 `90s`），同时新增批次硬上限配置 `xxl-ai.subagent.batch-timeout-seconds`（如 `100s`），明确“主 Agent 等待工具的容忍窗口”。
  2. 对标 `LightBot` 的流式 chunk 停滞检测（[SubAgentRuntime.java#L68](../refs/LightBot/lightbot-agent/src/main/java/com/lightbot/subagent/SubAgentRuntime.java#L68)），区分“正在稳定吐字的长输出（给足总超时）”与“连接/首字或 chunk 长时间无响应卡死（快速熔断释放）”。
  3. 批次超时时保留已完成子任务的 `SubTaskResult`，仅对未完成项标记为 `[执行超时降级]`，使主 Agent 可立刻基于已返回的 3 份报告继续汇总，并在结论中提示 1 项缺失。

#### P1-2：防过度拆解与 Token 成本护栏
1. **Prompt 经济性收敛**：在 `ChatStreamTool#buildSystemPrompt` 中明确**禁止对单一领域问题拆解**，动态裂变推荐 `2~3` 项互不重叠的关键视角，非必要不凑满 4 项。
2. **动态 `description` 长度限制**：拼接预置专家列表进工具 `description` 时，对单条 `intro` 做安全截断（如不超过 `80` 字符）并清理换行，避免主 Agent 系统简介或超长介绍在多轮工具推理中反复烧钱。
3. **环境可配并发上限**：将 `MAX_PARALLEL_SUBTASKS` 保留硬顶 `4`，同时通过配置项 `xxl-ai.subagent.max-parallel-subtasks` 允许中低配部署调降至 `2` 或 `3`。

#### P1-3：零新表同会话子专家轻量续跑（对标 LightBot）
- **目标**：不引入 `subagent_run` 持久化重表，补齐 `XXL-AI` 无法对子专家二次追问的短板。
- **实现思路**：
  1. 利用现有 Redis（与 SSO / Stream 同源），定义短周期线程键 `subagent:thread:{sessionId}:{subTaskKey}`（TTL `30 分钟`，最多保留 `10` 轮消息）。
  2. 每个子任务执行完成后，将 `[SystemMessage, UserMessage, AssistantMessage]` 写入该线程键，并在返回给主 LLM 的 Markdown 报告标题旁附带可引用标识（如 `[threadKey=...]`）。
  3. 在门面工具 Schema 中增加可选字段 `followUpThreadKey`（限定仅模式 A 预置专家或同会话最近一次瞬态专家可用，单次对话总轮次与深度仍受主会话预算保护）。主 LLM 仅当某份子报告明显缺漏时，可带着 `followUpThreadKey` 发起低成本增量追问。
- **Trade-off**：30 分钟 Redis TTL 既避免了长期存储膨胀与跨会话隐私泄漏，又让复杂分析具备“初稿 -> 补充核验”的闭环能力。

---

### 3.3 P2 阶段（按需演进）：可控路由与空间级治理

1. **用户输入显式点名 `@专家名`（对标 LightBot `MentionMiddleware`）**：
   - 在对话输入框支持 `@已绑定子Agent`，后端向主 Agent 注入高优先级路由提示“用户显式指定由某某专家处理，优先委派”，降低复杂场景下主 LLM 自己硬答或派错人的不确定性。
2. **空间级 SubAgent 运行指标与成本看板**：
   - 基于现有 `TraceCollector` 落库的 `ext_json` 或异步轻量埋点，聚合统计各 Agent 的协同触发率、模式 C `[路由纠偏]` 触发率、子任务超时率与 SubAgent Token 占比，辅助管理员精简无效绑定或优化专家 `intro`。

---

## 四、业务场景选型与验收清单

### 4.1 多模式与 Workflow 分工选型矩阵

结合 `[FEAT-009]` Workflow 演进方案，团队在落地业务应用时应按“确定性要求”与“工具副作用风险”清晰划界：

| 业务诉求特征 | 推荐架构路线 | 原因与边界说明 |
|---|---|---|
| **固定审批流、多步数据转换、接口编排、对输出结构与步骤强确定** | **`[FEAT-009]` Workflow（建议配合 Workflow-as-a-Tool）** | DAG 保证执行顺序与分支严格确定，不浪费多轮推理 Token |
| **企业受控多角色协同（客服/工单/代码审计/财务内控，带专属知识库与 MCP）** | **`[FEAT-013]` 模式 A（`delegate_specialist`）** | 关闭 `autoDecomposeStatus`，专家能力与写工具完全可预期、可审计 |
| **开放式调研、竞品对比、多维度方案评审（无写操作需求）** | **`[FEAT-013]` 模式 B 或 模式 C（须配 `SubAgentToolPolicy` 禁写）** | 充分发挥动态裂变与并行提炼优势，同时锁死写副作用与成本上限 |
| **普通单知识库问答、单 MCP 查数** | **普通单 Agent（关闭协同）** | 避免“为了协同而协同”造成 3~5 倍无效 Token 与时延开销 |

### 4.2 分阶段验收清单

#### P0 验收标准
- [ ] **权限隔离**：主 Agent 绑定写操作 MCP 并开启模式 B 时，触发瞬态专家不会调用写 MCP，Trace 实时日志流输出 `[权限策略]` `WARN` 记录。
- [ ] **路由纠偏精度**：补充单元测试覆盖“2 字短词不误劫持”（`安全专家` 不劫持 `供应链安全分析`）及“结合 `intro` 的同义角色正确劫持”（`SQL性能专家` 简介含数据库调优时成功劫持 `数据库调优顾问`）。
- [ ] **Schema 兼容**：`dispatch_subagents` 同时通过 `dispatchType` 显式传参与不传 `dispatchType` 的旧测试集。
- [ ] **文档口径一致**：`docs/` 测试指南与 `SubAgentTool.java` 类注释中的超时描述均已与代码常量一致。

#### P1 验收标准
- [ ] **部分完成降级**：模拟 3 个子任务 2s 返回、1 个子任务超时，主会话在 `batchTimeoutSeconds` 到达后立即返回主汇总结果且包含前 3 份有效内容与超时告警。
- [ ] **并发与长度门控**：配置文件调整 `max-parallel-subtasks=2` 生效；超长专家 `intro` 拼接进 `description` 时被正确截断。
- [ ] **轻量续跑**：同会话内基于 `followUpThreadKey` 追问子专家，Redis 命中历史上下文并返回增量结果；跨会话 `sessionId` 访问同一个 `threadKey` 必须被鉴权拦截。

#### P2 验收标准
- [ ] 对话页输入 `@专家名` 后，主 Agent 在工具证据链中正确命中对应 `agentId`；后台/Trace 统计可见纠偏率、超时率与 SubAgent Token 占比。
