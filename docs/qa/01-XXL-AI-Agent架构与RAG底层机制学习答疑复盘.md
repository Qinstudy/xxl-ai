# 01 · XXL-AI Agent 架构与 RAG 底层机制学习答疑复盘

> **学习周期**：`2026-12-24 ~ 2026-12-31`
> **最近更新**：`2026-12-31 09:27`（当前版本 `v1.4`）
> **涵盖范围**：`xxl-ai-api`（云版） · `xxl-ai-desk`（桌面版） · `refs/aiagentdemo`（参考实验 Demo）
> **关联文档**：[XXL-AI-Desk全景复盘_已确认_已探讨_已纠偏汇总.md](../desk/XXL-AI-Desk全景复盘_已确认_已探讨_已纠偏汇总.md) · [XXL-AI全景复盘_已确认_已探讨_已纠偏汇总.md](../ref/XXL-AI全景复盘_已确认_已探讨_已纠偏汇总.md)
> **组织维度**：按 **「Q&A 追踪索引 · 已纠偏 · 已确认 · 已探讨」** 梳理，便于后续在 `docs/qa/` 下持续沉淀 `02-...` / `03-...`。

> [!IMPORTANT]
> **一句话核心心智模型**
> 构建一个真正能干活的 Agent，**LLM 只占 30%**（负责推理与填参），**另外 70% 全在 Harness**（用确定性的工程代码做好上下文调度、协议适配、权限沙箱、状态挂起、错误自愈、本地存储与容灾）。

---

## 零、学习过程与疑惑追踪索引（Q&A 脉络表）

| 编号 | 原始疑惑 | 最终解答核心结论 | 对应章节 |
|---|---|---|---|
| **Q1** | 云端 `xxl-ai-api` 用 `stdio` 连 MySQL，是否存在一个 MySQL MCP 服务端？ | **是**。`xxl-ai-api` 是 MCP Client，被拉起的 `stdio` 子进程才是 MySQL MCP Server；MySQL 3306 本身不懂 MCP。 | 一#1 · 2.1 |
| **Q2** | MySQL MCP 服务端是谁开发的？如何适配 3306 MySQL？ | 非 MySQL 官方内核内置（多为社区/云厂商/自研）；本质是内置 JDBC/`mysql2`/`pymysql` 驱动的普通 DB 客户端外包 MCP 协议壳，账号密码经 `env` 注入。 | 一#2 · 2.1 |
| **Q3** | Desk 端内部工具、MCP、SKILL 如何结合？内部工具怎么设计？三者在上下文放什么位置？ | 分工为「手和眼 / 外部插槽 / SOP 剧本」；System Prompt 放轻量索引，顶层 `tools` 放 Schema，完整 `SKILL.md` 正文经 `read_skill` 进 `toolResult`。 | 2.2 |
| **Q4** | `ask_user` 何时生效、为何生效？`grill-me` 几百字如何实现持续反问？ | 策略（`grill-me` 反转急于交卷倾向 + 决策树控制流）× 机制（`ask_user` 把人工拍板封装为异步挂起工具）。 | 一#7 · 2.3 |
| **Q5** | `await` 挂起 Agent Loop 的原理？CPU/线程/进程/内存是否回收？逐题询问是轮询还是事件驱动？ | Deferred Promise 存 `resolve` 进 Map；CPU 与线程立刻释放（0% CPU），进程常驻、内存保留现场；**0 轮询，100% IPC 事件唤醒**。 | 一#5/#6 · 2.3 |
| **Q6** | 请求体/响应体具体长什么样？`content` 是数组还是字符串？`write` 的 1280 字与入参是谁给的？ | 内部 `context.messages` 为数组；OpenAI HTTP 中 `user.content` 可为字符串/数组，其余角色发纯字符串。1280 字与入参 100% 由模型按 Schema 填回。 | 一#3/#4 · 2.2 |
| **Q7** | Desk 端 Harness 做了哪些“马具”？MCP 全串行会不会慢？报错回喂算自愈吗？Checkpoint 怎么理解？ | 六大马具支柱；启动连接并行、调用全串行（保守稳态）；`isError: true` 回喂即错误驱动自愈；Checkpoint 为 `message_end` 级幂等覆盖存盘。 | 2.4 · 3.1 |
| **Q8** | SQLite 支持 `ALTER TABLE ADD COLUMN`，为何桌面端加字段还要迁移？微信/WorkBuddy 怎么升级？ | `ADD COLUMN` 解决不了意图丢失、语义回填、跨版本幂等、约束限制与原子防裂脑；成熟端用 `user_version` 增量迁移或 WCDB 渐进迁移。 | 一#8 · 2.6 · 3.4 |
| **Q9** | Desk 端 RAG 为何不用 SQLite 向量库而用 `BLOB(Float32)`？编解码怎么理解？是不是无向量索引？ | 零原生扩展打包坑、万块内性能足够、多维度混存、同库 ACID；`Float32Array` 相当于 Java `float[]`；无向量索引，`sqlite-vec` 默认同样无 HNSW。 | 一#9 · 2.5 · 3.3 |
| **Q10** | `refs/aiagentdemo` 里的 RAG 没有数据库是怎么实现的？与 `xxl-ai-desk` 有哪些本质区别？ | 已复核真实源码：纯内存 `ArrayList<DocumentWithVector>` 存 `double[]`（重启重算），但实现了三路召回 RRF + LLM Rerank + Agentic Tool；与 Desk 互补。 | 一#10 · 2.5.6 |
| **Q11** | Desk 端状态机归属谁？事件为何分为增量、控制（`turn-start / status / done / error / aborted`）等 6 类？ | 状态机归属会话 `desk_session.status`（非 Agent 模板/内存对象）；事件为跨三进程直播流（增量吐字 + 控制管起止状态灯 + 工具/用量/快照/交互）。 | 一#11 · 2.7 |
| **Q12** | 「允许一次/本会话允许/拒绝」与「2~20 业务选项」都属 `ask_user` 吗？选项是谁返回的？3 按钮是否写死？ | 仅 2~20 业务选项属 `ask_user`（模型作为入参动态传，返回用户所选文本）；3 个审批按钮由系统沙箱触发且代码写死在 `ApprovalPanel.vue`。 | 一#12 · 2.3 |
| **Q13** | 为什么把状态机绑在 `desk_session`？有何取舍？有绑在任务上的设计吗？ | 贴合单会话单并发、侧栏零 JOIN 与 `sessionId` 统一路由；复杂多阶段/跨会话编排需上升为任务级（如本仓 `desk_bot_task` 与业界 Run/Task 范式）。 | 3.5 |
| **Q14** | `runId` 和 `turnId` 是同一个概念吗？ | 不是：`turnId` 为对话轮次视角，`runId` 为引擎执行调度视角；`xxl-ai-desk` 因单会话 1:1 重合做了降维合并（仅留 `sessionId → turnId → stepNo`）。 | 一#13 · 2.7 |
| **Q15** | 对话、翻译、Bot 如何使用“同一套 Worker”？同时使用会起 3 个进程吗？ | 不是挤在同一个进程，而是「3 个独立 `utilityProcess`（按域单例封顶 3 个，Bot/翻译懒启动）+ 复用 `@modules/harness/worker` 的 4 个 Pi 模型适配函数」。 | 一#14 · 2.8 |
| **Q16** | 第 1 轮选「仅可查看」、第 2 轮切「工作区内修改」，会造成提示词缓存（KV Cache）失效吗？ | **会失效**：切换权限同时改变顶层 `tools` 数组与 System Prompt 第 6/10 段，触发该轮首次请求前缀失效；但属低频操作，紧接着后续步数与轮次即恢复命中，且换取了工具洁净与防越权。 | 3.6 |
| **Q17** | 发给模型的 `tools` 工具完整定义，包含入参和出参吗？长什么样？ | **只包含入参（`parameters` JSON Schema），不包含结构化出参 Schema**；仅含 `name / description / parameters` 三字段，关键返回约定写在 `description` 自然语言里。 | 一#15 · 2.2 |

---

## 一、已纠偏清单（15 条，含人机双向纠偏）

| 序号 | 之前的直觉 / 模糊点 | 纠偏后的准确理解 |
|---|---|---|
| **1** | “云端本地启动 MCP 客户端 `stdio` 连 MySQL” | **角色相反**：`xxl-ai-api` 自身永远是 **MCP Client**；被它拉起的 `stdio` 子进程才是 **MySQL MCP Server**；MySQL 3306 只是普通下游数据源（不懂 MCP）。且云版里的「本地」指 **运行 `xxl-ai-api` 后端的服务器/容器本机**，不是用户浏览器电脑。 |
| **2** | “MySQL MCP 服务端是不是 MySQL 官方开发的？” | **不是 MySQL 官方（Oracle）内置在数据库里的**，也不是 `xxl-ai-api` 内置的。常见来源有三类：开源社区第三方包（`npx` / `uvx`）、云厂商外挂数据库适配层、企业自研。它本质上是普通数据库客户端程序（内部用 `mysql2` / `pymysql` / JDBC 走 TCP 3306），外面包了一层 MCP 协议壳，账号密码通过 `env` 注入、不发送给大模型。 |
| **3** | “发给大模型的 HTTP 请求体里 `content` 都是数组吧？” | **分两层看**：在 Pi SDK 内部及 Desk 观测面板（`context.messages`）里，消息 `content` 统一为内容块数组 `[{ type, ... }]`；但在发往 OpenAI 兼容接口的真实 HTTP 请求体里，**`user.content` 同时支持字符串和数组**（带图片附件或历史数组重建时发数组），而 **`system` / `assistant` / `tool` 发纯字符串**（避免部分兼容模型模仿数组结构输出嵌套 JSON）。 |
| **4** | “`write` 写入的 1280 字符是谁写的？Harness 怎么知道传什么入参？” | **不是 Harness 拼的**：Harness 只提前在顶层 `tools` 数组的 JSON Schema 里给出“空白表格规范”；**1280 字 `content` 与 `path` 100% 是大模型填好发回来的**（装在 `tool_calls[].function.arguments` 里）。Harness 只做 `JSON.parse` + Schema 校验 + 原样透传给 `execute()`，落盘后再把 `"已写入文件 report.md（1280 字符）"` 作为回执喂回模型。 |
| **5** | “`await` 挂起整个 Agent Loop，会不会占死 CPU 和线程？” | **零 CPU、不占线程执行权**：`await` 立刻交还 CPU 与 Node.js 事件循环线程（不卡 UI 和其他会话，区别于 Java `future.get()` 阻塞住 OS 线程）；Harness Worker 进程常驻，仅将挂起时的闭包现场和 `pending` Map 里的 `{ requestId, resolve }` 刻意留在堆内存中等待唤醒，并绑定 `AbortSignal` 与清理方法防内存泄漏。 |
| **6** | “逐题询问时，会不会定期轮询用户是否点击了按钮？” | **零轮询，100% 纯事件驱动**：Worker 发出 `interaction-request` 后安静休眠；用户点击提交后，通过 **渲染层 IPC → 主进程 `worker.postMessage({ type: 'interaction-response' })` → Worker `respondInteraction()` → `item.resolve(result)`** 毫秒级唤醒进入下一题。 |
| **7** | “`grill-me` 才几百字提示词，怎么能实现多轮反问状态机？” | 它不是教 AI 怎么分析需求，而是**反转大模型“急于交卷”的默认对齐倾向**；几百字编码了「决策树遍历 + 单步聚焦发问 + 先查代码再问人 + 共识停止条件」的微型控制流，再借对话历史充当内存，每轮靠注意力计算 `所需决策 − (已知事实 + 已拍板结论)` 的隐式差集。 |
| **8** | “SQLite 支持 `ALTER TABLE ADD COLUMN`，为何桌面端加字段还要做迁移？” | `CREATE TABLE IF NOT EXISTS` 对已存在表会直接跳过；裸 `ADD COLUMN` 解决不了：① 终态 DDL 丢失变更意图（改名 vs 删旧建新、旧版无默认必填列）；② 存量数据业务语义回填（DML）；③ 桌面端跨版本幂等追踪（SQLite 不支持 `ADD COLUMN IF NOT EXISTS`）；④ SQLite `ALTER` 硬限制（不能加 `PRIMARY KEY`/`UNIQUE`、改列类型或约束、动态默认值）；⑤ 原子化与崩溃防“裂脑半残库”。 |
| **9** | “桌面端 RAG 存 `BLOB(Float32)` + 内存算余弦是‘偷懒’吗？用 `sqlite-vec` 就会有向量索引吗？” | **不是偷懒，而是精准算账后的克制取舍**：`desk_knowledge_chunk` 确实无向量索引（只有 `base_id` / `doc_id` 普通 B-Tree 索引），属于内存中 Flat 精确检索。同时行业常见误区是以为 `sqlite-vec` 默认就有 HNSW 索引——**其实 `sqlite-vec` 默认 `vec0` 底层也是暴力全扫**（只是下沉到 C + SIMD 执行），真正带 ANN 图/聚类索引（HNSW / IVF）的是 Milvus / Redis HNSW / pgvector / LanceDB / `sqlite-vss`。 |
| **10** | **【AI 自我纠偏 / 源码复核】** 上一轮答疑误判“当前工作区没有 AI Agent demo 子项目，仅按 `SimpleVectorStore` 类推” | **仓库根目录实际存在 `refs/aiagentdemo/`**。核对真实源码后确认：`refs/aiagentdemo` 并非 Spring AI 内置 `SimpleVectorStore`，而是手写的纯内存 `VectorStore`（`ArrayList<DocumentWithVector>` 存 **`double[]`** 向量，启动时逐条嵌入、无持久化），但在召回漏斗上实现了三路召回 RRF + LLM Rerank + Function Tool 触发（Agentic RAG），与 `xxl-ai-desk` 形成鲜明互补。 |
| **11** | “状态机是 Agent 实例（内存对象或配置模板）的吗？” | **归属会话（`desk_session.status`）**：`desk_agent` 是无状态静态模板，Worker 里的 Pi `Agent` 对象会随指纹重建或退出销毁；真正的持久化状态机唯一出口在主进程 `status.ts`，应用冷启动会把遗留的 `running / waiting-confirm` 统一结算为 `failed` 以防侧边栏僵尸转圈。 |
| **12** | “允许一次/本会话允许/拒绝、以及 2~20 业务选项都属 `ask_user` 吗？选项是工具返回的吗？” | **严格拆成两类**：仅 `type: 'question'`（2~20 业务选项）属 `ask_user`，且选项是**大模型调用时传入的动态入参**，工具最终返回的是**用户选择后的文本**；而「允许一次 / 本会话全部允许 / 拒绝」属 `type: 'approval'`，由**系统路径沙箱强制触发**、100% 写死在 `ApprovalPanel.vue`，关掉人机交互开关依然生效。 |
| **13** | “`runId` 和 `turnId` 是同一个概念吗？” | **不是同一个概念**：`turnId` 是业务对话轮次视角（一问一答），`runId` 是运行时调度视角（一次执行过程）。在重新生成、跨重启续跑、并发子 Agent、无用户提问的后台触发场景下必须拆离；`xxl-ai-desk` 因单会话单并发 1:1 重合，按 KISS 降维合并，直接复用 `user` 消息 ID 作为 `turnId`。 |
| **14** | “对话、翻译、Bot 共用同一个运行的 Worker 进程吗？” | **不是挤在同一个进程里**，而是 **「进程物理隔离 + 模型适配代码复用」**：三者分别运行在独立的 `utilityProcess`（按域模块级单例，三者都用过时系统并存**最多 3 个**进程，Bot/翻译懒启动），仅通过 `@modules/harness/worker` 公共出口复用 4 个 Pi 模型适配函数。 |
| **15** | “`tools` 里的工具完整定义包含入参和出参 Schema 吗？” | **只含入参，不含出参**：OpenAI 兼容 `tools` 规范与 Pi SDK `convertTools()` 只发送 `name`、`description`、`parameters`（入参 JSON Schema），不发送结构化出参 `returns` / `outputSchema`（客户端本地的 `label`/`execute`/`meta` 也不发给模型）；关键返回形式仅在 `description` 里用自然语言简述以节省 `toolTokens`。 |

---

## 二、已确认的核心原理与源码铁律（8 大专题）

### 2.1 云端 MCP（`stdio` vs `Streamable HTTP`）与 MySQL 三跳链路

```text
┌──────────────────────────────────────────────────────────┐
│ 云端服务器（运行 xxl-ai-api 的机器 / 容器）                │
│                                                          │
│  [ xxl-ai-api (Java) ]          <── MCP Client           │
│          │                                               │
│          │ 1. stdin/stdout 管道发送 JSON-RPC (MCP 协议)    │
│          ▼ （父进程拉起子进程，不走网络端口）                │
│  [ MySQL MCP Server 子进程 ]    <── MCP Server（翻译官）  │
│    (如 npx mcp-server-mysql / uvx / 自研)                 │
└──────────┼───────────────────────────────────────────────┘
           │ 2. TCP 3306 标准 MySQL 协议（驱动 + 只读账号）
           ▼
    [ MySQL 数据库 (mysqld) ]     <── 普通下游数据源（不懂 MCP）
```

| 对比维度 | 本地模式（`stdio`） | 远程模式（`Streamable HTTP`） |
|---|---|---|
| **MCP Server 形态** | 无网络端口，由 `xxl-ai-api` 拉起为**本机子进程** | 独立部署 Web 服务，监听 HTTP 端口（如 [SampleMcpTool.java](../../xxl-ai-sample/src/main/java/com/xxl/ai/api/sample/mcp/SampleMcpTool.java#L1-L45) 监听 `8091/sample/mcp`） |
| **通信方式** | 父子进程标准输入输出管道（`StdioClientTransport`） | HTTP 请求（`HttpClientStreamableHttpTransport`） |
| **源码入口** | [McpClientTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L270-L282) `buildStdioTransport` | [McpClientTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L221-L265) `buildHttpTransport` |
| **预设参考** | [tables_xxl_ai.sql](../../doc/db/tables_xxl_ai.sql#L352-L355)（Fetch / Filesystem / Playwright） | [tables_xxl_ai.sql](../../doc/db/tables_xxl_ai.sql#L350-L351) |

- **运行期特征**：[McpClientTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L93-L185) 按 `mcpId + config` 指纹缓存常驻 `McpSyncClient`（调用时 `synchronized` 串行读写 stdio 管道），并由 [McpToolFactory.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java#L50-L91) 桥接为 Spring AI `ToolCallback`。

---

### 2.2 Desk 端内部工具、MCP 工具、SKILL 协同与上下文精确落位

#### 1. 三类能力的黄金分工
- **内部工具** = 本地“手和眼”（操作本机项目文件、终端、内置浏览器、询问用户）；
- **MCP 工具** = 外部系统“扩展插槽”（连数据库、第三方 API、外部工具服务）；
- **SKILL** = 领域“操作手册（SOP）+ 附属模板/脚本”（指导模型组合调用内部工具与 MCP 工具）。

| 所属域 | 工具名 | 读写 | 作用与特点 | 实现位置 |
|---|---|---|---|---|
| **文件与终端** `fileTerminal` | `read` | 只读 | 按行范围读文件附行号；读图片返 base64 图像块；其他二进制返元信息 | [fsRead.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts#L34-L102) |
| | `write` | 可写 | 创建或覆盖文件，自动创建父目录（返回字符数回执） | [fsWrite.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts#L31-L63) |
| | `edit` | 可写 | 按精确原文（`old_string` → `new_string`）局部编辑，支持 `replace_all` | [fsWrite.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts#L66-L116) |
| | `bash` | 可写 | 项目目录内执行 Shell（危险命令拦截、写路径提取审批、超时杀进程） | [shell.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L42-L129) |
| **内置浏览器** `browser` | `browser_open` | 只读 | 聚合动作：`goto / reload / back / forward / tab_* / wait` | [tools.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/browser/tools.ts#L32-L147) |
| | `browser_read` | 只读 | 聚合动作：`read / snapshot(生成稳定ref) / screenshot / inspect` | [tools.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/browser/tools.ts#L150-L279) |
| | `browser_operate` | 可写 | 聚合动作：`click / fill / type / press / hover / drag / scroll / upload / dialog` | [browserOperate.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/browser/browserOperate.ts#L33-L60) |
| **人机交互** `interaction` | `ask_user` | 只读 | 多方案抉择挂起本轮，内联弹出 1~10 题单/多选卡片 | [interaction.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/interaction.ts#L186-L254) |
| **技能** `skill` | `read_skill` | 只读 | 按需读取已启用技能的 `SKILL.md` 或附属文件（`realpath` 防穿越，上限 15 万字） | [tool.ts](../../xxl-ai-desk/src/modules/harness/worker/skill/tool.ts#L51-L106) |

- **装配机制**：[registry.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/registry.ts#L22-L101) 按域工厂装配并统一做权限过滤、`raceAbort` 中止竞速与 `maxOutput` 结果截断；[index.ts](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L75-L152) 将内部工具与 MCP 工具合并入同一数组 `tools: [...builtin.tools, ...mcp.tools]`（MCP 发现设 2s 预算，超时后台热挂载 `mcp.late`）。

#### 2. 发给大模型的上下文 3 大区块（对应顶栏 Token 三分项）

```text
发给大模型的请求上下文（一次无状态 POST /v1/chat/completions）
│
├── 1. System Prompt（system 角色消息，对应 systemTokens，固定 10 段）
│      ├─ [1] Agent 系统指令       [2] 长期记忆（开启且非空）     [3] 会话摘要
│      ├─ [4] ★ SKILL 索引（仅名称 + 简介，引导先调 read_skill）
│      ├─ [5] ★ 已关联 MCP 服务索引（仅服务名，不列具体工具）
│      ├─ [6] 资源权限说明        [7] 工具使用约束（禁伪造调用） [8] 文件交付约束
│      ├─ [9] ★ 人机交互说明（仅开启 interaction 时下发）
│      └─[10] ★ 内置工具清单（Worker 末尾追加 builtin.guide）
│
├── 2. tools 参数数组（Function Calling Schema，对应 toolTokens）
│      ├─ 前半段：★ 生效的内部工具完整定义（含 read_skill，是 SKILL 在此的唯一入口）
│      └─ 后半段：★ 已就绪的 MCP 工具完整定义（归一化为 mcp_{server}_{tool}）
│
└── 3. messages 对话消息数组（对应 messageTokens）
       ├─ 历史消息（往轮 user / assistant / toolResult；有摘要时只取增量）
       ├─ 本轮 user 消息（知识库检索片段拼在提问正前方，不污染 System Prompt）
       └─ 本轮循环追加的 assistant(toolCall) ↔ toolResult（role: "tool"）：
            ├─ ★ SKILL.md 完整正文（调完 read_skill 后按需进入）
            ├─ ★ 内部工具执行输出（文件内容 / 回执 / bash 输出 / ask_user 选项）
            └─ ★ MCP 工具执行结果（经 toLlmContent 转换的文本 / 图片）
```

| 能力 | System Prompt 位置 | 顶层 `tools` 数组 | `messages` 对话流 |
|---|---|---|---|
| **内部工具** | 第 6~9 段规则 + **第 10 段** `## 内置工具` | **前半段**完整 Schema | 调用在 `assistant(toolCall)`，输出/回执在 `toolResult` |
| **MCP 工具** | **第 5 段** `## 已关联 MCP 服务`（仅服务名） | **后半段**完整 Schema | 调用在 `assistant(toolCall)`，数据在 `toolResult` |
| **SKILL** | **第 4 段** `## 可用技能（SKILL）`（仅索引） | 体现为 **`read_skill`** 单个 Schema | **完整 `SKILL.md` 正文**在 `read_skill` 的 `toolResult` 里 |

- **协议层细节**：详见 [prompt.ts](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L123-L142)、[token.ts](../../xxl-ai-desk/src/modules/harness/worker/content/token.ts#L20-L26) 与 [openai-completions.js](../../xxl-ai-desk/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js#L864-L1020)。HTTP 请求无状态，每轮响应若 `finish_reason === "tool_calls"` 就追加结果滚雪球重发，直至返回 `"stop"`（固定前面的 `system` 与 `tools` 可最大化命中服务端 KV Prompt Cache）。
- **`tools` 完整定义真实示例（只含入参，不含出参 Schema）**（见 `convertTools`：[openai-completions.js](../../xxl-ai-desk/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js#L1111-L1120)、[fsRead.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts#L34-L45)、[mcp/convert.ts](../../xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts#L114-L125)）：

```jsonc
"tools": [
  // 前半段：内部工具 read（仅 name / description / parameters 三字段）
  {
    "type": "function",
    "function": {
      "name": "read",
      "description": "读取文件；可用 offset / limit 按行读取，图片返回图像内容，其它二进制返回文件信息\nRead a file; use offset / limit for a line range. Images are returned as image content; other binaries return metadata only.",
      "parameters": {
        "type": "object",
        "properties": {
          "path":   { "type": "string", "description": "文件路径，相对项目目录或绝对路径" },
          "offset": { "type": "number", "description": "起始行号，从 1 开始" },
          "limit":  { "type": "number", "description": "读取行数，缺省读到文件末尾" }
        },
        "required": ["path"]
      }
    }
  },
  // 后半段：MCP 工具 mcp_mysql_prod_query（仅透传 inputSchema 作为 parameters）
  {
    "type": "function",
    "function": {
      "name": "mcp_mysql_prod_query",
      "description": "在 MySQL 数据库上执行只读 SQL 查询",
      "parameters": {
        "type": "object",
        "properties": {
          "sql": { "type": "string", "description": "要执行的只读 SELECT / EXPLAIN / SHOW 语句" }
        },
        "required": ["sql"]
      }
    }
  }
]
```

---

### 2.3 策略（`grill-me`）× 机制（`ask_user`）与 Deferred Promise 异步挂起

- **`ask_user` 三层生效条件**：
  1. **装配条件**：Agent 开启 `tool_interaction = 1`（属只读工具，三档资源权限均装配）；
  2. **业务触发**：仅在多个明确候选方案中拍板时调用（1~10 题、每题 2~20 选项）；简单确认/自由文本直接回复提问，越界写操作由沙箱发 `approval` 卡片；
  3. **运行模式**：手动会话（`ask-user`）真正弹窗挂起；无人值守（`autonomous`，如定时任务 / Bot 委派）由主进程 [interactionPolicy.ts](../../xxl-ai-desk/src/modules/harness/main/runtime/interactionPolicy.ts#L16-L28) 拦截并返回 `{ status: 'autonomous' }` 交回模型自决。
- **跨三进程纯事件唤醒链路（等价于 Java `CompletableFuture`）**：

```text
[Worker] interaction.ts#execute() 调 hitl.ts#requestInteraction()
           │ 创建未 resolve 的 Deferred Promise，把 resolve 存入 pending Map，await 原地挂起
           │ postMessage({ type: 'interaction-request', requestId }) ──▶ 随即释放 CPU/线程进入休眠
           ▼
[Main]   host.ts → openInteraction() 登记状态为 waiting-confirm，经 IPC 推给渲染层
           ▼
[UI]     InteractionPanel.vue 内联弹出卡片，用户点击提交 ──▶ IPC 回传 resolveInteraction(requestId, result)
           ▼
[Main]   host.ts#179 worker.postMessage({ type: 'interaction-response', requestId, result })
           ▼
[Worker] entry.ts#313 → hitl.ts#respondInteraction() → item.resolve(result) 毫秒级唤醒 await！
```

| 资源 | `await` 挂起期间状态 | 原因与兜底 |
|---|---|---|
| **CPU** | ✅ 立刻归还（0% 占用） | 控制权还给 libuv 事件循环，空闲时进入内核休眠 |
| **线程** | ✅ 不被阻塞（立即复用） | JS 主线程可正常处理其他会话流式输出与 IPC |
| **进程** | ❌ 常驻不回收 | `utilityProcess` 还要服务其他会话与 MCP 连接 |
| **内存** | ❌ 刻意保留现场 | 闭包与 `pending` Map 强引用待唤醒；由 [hitl.ts](../../xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts#L41-L103) 的 `AbortSignal` / `cancelSessionInteractions` / `cancelAllInteractions` 在停止/删除/退出时清理防泄漏 |

- **共用 HITL 管道的两类独立交互对比**（契约见 [interaction.ts](../../xxl-ai-desk/src/modules/harness/shared/interaction.ts#L22-L44)）：

| 对比维度 | 业务选项提问（`type: 'question'`） | 权限审批（`type: 'approval'`） |
|---|---|---|
| **是否属于 `ask_user` 工具** | **✅ 是**（模型主动发起） | **❌ 不是**（大模型无权主动发起，由沙箱强制触发） |
| **选项 / 按钮来源** | **动态入参**：模型根据业务传入 1~10 题、每题 2~20 选项（可多选 + 「其他」自由填） | **代码写死**：[ApprovalPanel.vue](../../xxl-ai-desk/src/modules/chat/renderer/components/interaction/ApprovalPanel.vue#L59-L73) 固定 3 个按钮（允许本次 / 本会话全部允许 / 拒绝） |
| **返回结果** | 格式化文本回传模型（见 [zh.json](../../xxl-ai-desk/src/modules/common/shared/i18n/locales/zh.json#L373-L377)）：`"用户选择：..."` / `"用户已拒绝。"` / 取消 / 无人值守自决 | `{ status: 'allowed', remember }` 或 `{ status: 'declined' }`（`remember: true` 加入 `sessionTrusted` 集合） |
| **关掉「人机交互」开关后** | `ask_user` 不装配，不再弹业务选择题 | **依然生效**（沙箱安全不受工具开关影响） |
| **无人值守模式（`autonomous`）** | 返回 `{ status: 'autonomous' }`，交回模型自决 | 返回 `{ status: 'declined' }`，自动拒绝越界写入 |

---

### 2.4 Harness 六大“马具”体系、错误驱动自愈与实时 Checkpoint

1. **安全缰绳**：`read-only` 工具源头硬裁剪；[sandbox.ts](../../xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L38-L185) 软链接归一化 + 越界写审批 + `protectedPathOf` 敏感目录兜底拦截；[shellPolicy.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L70-L120) 危险命令拦截与写目标静态提取。
2. **上下文护栏**：按需披露 + 工具输出按 `maxOutput` 统一截断 + [history.ts](../../xxl-ai-desk/src/modules/harness/shared/content/history.ts#L15-L144)（50 条 / 12 万字裁剪、对齐 `user` 起点、剥离历史 `thinking`、`stripUnpairedToolCalls` 修复悬空调用）+ [summary.ts](../../xxl-ai-desk/src/modules/harness/main/session/summary.ts#L20-L150)（80% 使用率或 20 轮后台异步摘要）。
3. **稳态控步**：有副作用工具与 MCP 强制 `executionMode: 'sequential'` 串行；参数 Schema 强校验；MCP 工具名归一化（≤64 字符防冲突）；`runtimeFingerprint` 配置指纹变更自动重建 Agent。
4. **容错减震与实时 Checkpoint**：连续失败 **5 次**重试（间隔 3s）+ `length` 截断自动续写 + MCP 2s 发现预算；[turn.ts](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L279-L322) 实现**两级自动存档**——每次 `message_end` 触发 `checkpoint` 幂等覆盖落 SQLite，流式吐字期间每 3 秒落草稿（不存半截 `toolCall`），崩后可恢复且不扰前端。
5. **进程隔离与急停**：独立 `utilityProcess` 崩溃兜底结算（[host.ts](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L166-L185)）；主对话 2 min / Shell 60s / Browser 8s 超时；`AbortSignal` + `raceAbort` 瞬时打断与杀子进程；同会话单轮互斥。
6. **错误驱动自愈与观测**：参数错误、危险命令或越界拦截不直接崩溃，而是封装为 `isError: true` 的 `toolResult` 喂回模型自主纠错（如读缩进再 `edit`、越界改写回项目目录），外层由连续失败 5 次止损；步骤级 HTTP 状态、原始响应与三分项 Token 全链路落库可观测。

---

### 2.5 桌面端 RAG 实现深度剖析（`BLOB Float32` 编解码与作者考量）

#### 1. 表结构与双链路
三张表（[ddl.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/ddl.ts#L6-L45)）：`desk_knowledge_base`（库配置/模型/分片参数/`top_k`）、`desk_knowledge_doc`（文档元数据与解析正文）、`desk_knowledge_chunk`（核心存 `content TEXT` + **`embedding BLOB`** + **`embedding_dim INTEGER`**，仅建 `base_id`、`doc_id` 两条普通 **B-Tree 索引**，无向量索引）。

- **入库**（[knowledgeDocService.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/knowledgeDocService.ts#L280-L325)）：解析文本 → [chunk.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/chunk.ts#L20-L59) 段落优先切分（默认 500 字 / 重叠 50）→ [embedding.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/embedding.ts#L124-L138) 每批 16 条请求 `/embeddings` → `encodeVector` 压成 `Buffer` → 每批 100 条事务落库。
- **检索**（[retrievalService.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/retrievalService.ts#L14-L111)）：计算提问向量 → 按 `base_id = ? AND embedding_dim = ?` 拉出全部分块 → `decodeVector` 还原 `Float32Array` → 内存暴力算 `cosineSimilarity` 排序取各库 `TopK` → 全局合并截断至 **8000 字符**拼在本轮 `user` 提问正前方。

#### 2. `number[]` / `Float32Array` / `Buffer` 概念辨析

| JS/TS 类型 | Java 对标 | 单元素大小 | 能否直接做小数乘加？ | 能否直接存 SQLite `BLOB`？ |
|---|---|---|---|---|
| **`number[]`** | `List<Double>`（64 位） | ≥ 8 字节 + 数组开销 | ✅ 能 | ❌ 不能（转 JSON 文本约 20~30 KB/条） |
| **`Float32Array`** | **`float[]`**（32 位定型数组） | 严格 **4 字节** | ✅ 能（`arr[0]` 读出小数） | 取底层 `.buffer` 转 `Buffer` 可存 |
| **`Buffer`** | **`byte[]`**（原始字节流） | 每格 1 字节（`0~255`） | ❌ 不能（读出的是字节整数） | ✅ 能（SQLite `BLOB` 存储格式） |

> **核心直觉**：底层是同一块连续内存——戴上 `Buffer` 眼镜是一串字节（负责**存库**），戴上 `Float32Array` 眼镜是每 4 字节拼 1 个小数（负责**计算**）。

#### 3. 3 维向量 `[0.5, -0.25, 1.0]` 编解码实例与全景流转

```text
【入库：encodeVector（打包存盘）】
嵌入模型返回 number[] (64位 double)        [0.5, -0.25, 1.0]
        │  Float32Array.from(vector)       ← 压成 32 位 float（每数严格 4 字节，小端序）
        │    0.5   → 00 00 00 3F
        │   -0.25  → 00 00 80 BE
        │    1.0   → 00 00 80 3F
        ▼
Float32Array (float[] 视图，12 字节)
        │  Buffer.from(floats.buffer.slice(0))  ← 取出底层原始字节流 byte[]
        ▼
Buffer <00 00 00 3f 00 00 80 be 00 00 80 3f>  ──▶ 存入 SQLite BLOB
        （放大到 1536 维：1536 × 4 B = 6144 B = 6 KB/条，体积仅为 JSON 文本的 1/4）

─────────────────────── 用户提问检索时 ───────────────────────

【检索：decodeVector（拆包算分）】
SQLite BLOB 读出 Buffer <00 00 00 3f 00 00 80 be 00 00 80 3f>
        │  new Float32Array(...)           ← 每 4 字节按 IEEE 754 单精度重新解读
        ▼
Float32Array [0.5, -0.25, 1.0]
        │  cosineSimilarity(查询向量, 分块向量)
        ▼
算出余弦相似度分数（越接近 1 越相关） ──▶ 排序取 TopK 拼入上下文
```

#### 4. 许雪里放弃 `sqlite-vec` 的 5 大工程考量
1. **避开 Electron 跨平台原生扩展打包地狱**：[package.json](../../xxl-ai-desk/package.json#L24-L26) 已需分别打 `win32 x64` / `darwin arm64` 包并关掉 `npmRebuild`；原生 `.dll/.dylib/.so` 无法从 `asar` 直接加载，涉及解包、签名公证与杀软误报。普通 `BLOB` 实现 **0 新增原生依赖**。
2. **个人桌面数据量级下性能远超够用**：1 万分块（约 500 万字）向量仅 **60 MB**，V8 暴力算完约 **几十毫秒**，远小于在线 `/embeddings`（200~800 ms）与大模型首字耗时（数秒）。
3. **单表原生兼容多模型、任意维度混存**：`sqlite-vec` 的 `vec0` 建表必须写死维度（如 `float[1536]`），而 `embedding BLOB + embedding_dim` 一张表可同时存 1024 / 1536 / 3072 等任意维度。
4. **单文件强 ACID 且不破坏现有 DB 治理**：删文档、换模型与清旧分块同处一个 SQLite 事务，杜绝双写不一致；不产生虚拟表隐藏影子表，兼容统一 Schema 巡检与 256 MB 增量回收。
5. **100% 精确召回（Exact kNN）**：免除 HNSW / IVF 调参与多倍索引磁盘膨胀。

#### 5. 源码里值得学习的 6 个工程巧思
- `WHERE base_id = ? AND embedding_dim = ?` 双重过滤防串维；
- 同嵌入模型 `vectorCache` 复用，避免多库共用模型时重复调嵌入接口（[retrievalService.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/retrievalService.ts#L34-L57)）；
- 空库 `LIMIT 1` 短路，连 API 都不调；
- 单库失效记入 `degraded` 降级提示，不阻断其它库与主对话；
- 嵌入模型或分片参数变更自动清空旧分块并重置状态（[knowledgeBaseService.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/knowledgeBaseService.ts#L166-L185)）；
- 按 `index` 重排嵌入响应防代理乱序（[embedding.ts](../../xxl-ai-desk/src/modules/plugin/knowledge/main/embedding.ts#L97-L101)）+ 分批嵌入（16）/ 分批入库（100）+ 注入上限硬封顶 **8000 字符**。

#### 6. 实证对照：`refs/aiagentdemo` vs `xxl-ai-desk` vs `xxl-ai-api`

核对仓库内 `refs/aiagentdemo` 真实源码：
- [VectorStore.java](../../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/service/rag/VectorStore.java#L13-L107)：使用 `List<DocumentWithVector>` 在 JVM 堆内存常驻全部文档与向量；将 `EmbeddingModel` 返回的 `float[]` 转为 **`double[]`**（每维 8 字节，无持久化，重启即丢且逐条串行重算），检索时 `stream()` 全量算余弦排序。
- [RagService.java](../../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/service/rag/RagService.java#L54-L161)：构造时读取 `resources/knowledge/*.txt` → `TextSplitter(500, 50)`（另有 8 种分块策略实验实现）→ `MultiRetriever`（9 条候选）→ `LlmReranker`（精排 Top 3）。
- [MultiRetriever.java](../../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/service/rag/retrieve/MultiRetriever.java#L19-L82)：三路召回（`SemanticRetriever` 语义 + `Bm25Retriever` 关键词 + `QueryRewriteRetriever` 查询改写）+ **RRF 融合**（`1.0 / (60 + rank + 1)`）。
- [RagTool.java](../../refs/aiagentdemo/src/main/java/com/zoujuexian/aiagentdemo/service/tool/impl/RagTool.java#L20-L49)：封装为 Function Tool `knowledge_search`（**Agentic RAG**，由大模型自主决定是否调用及传入 `question`）。

| 对比维度 | `refs/aiagentdemo`（实验 Demo） | `xxl-ai-desk`（桌面端） | `xxl-ai-api`（云版） |
|---|---|---|---|
| **存储与持久化** | ❌ 无库，JVM 内存 `ArrayList` 常驻（重启重算） | ✅ 单文件 SQLite `BLOB` 持久化（按需加载） | ✅ MySQL + Redis / Milvus 独立向量库 |
| **向量字节格式** | `double[]`（1536 维 ≈ **12 KB/条**，未压字节） | `Float32` 原始字节（1536 维严格 **6 KB/条**） | 向量库原生 Float32 + 索引结构 |
| **多库/多模型/事务** | 单知识目录、单一嵌入模型、无事务 | ✅ 多库隔离 + `embedding_dim` 混存 + 同库 ACID | ✅ 多租户/多空间 + 独立向量集合 |
| **召回算法深度** | ✅ **丰富**：8 种分块 + 三路召回 + RRF + LLM Rerank | 精简：段落优先分块 + 单路余弦精确召回 | 段落优先分块 + 余弦 ANN 检索 |
| **触发模式** | **Agentic RAG**（注册 `knowledge_search` 由模型决策） | **Pre-retrieval 预检索**（主进程拼 `user` 前，保 KV Cache） | Advisor 预检索注入 |
| **容错与限流** | 偏教学验证，缺降级与总量封顶 | ✅ 单库降级 `degraded`、查询缓存、8000 字封顶、观测事件 | ✅ 单库降级、企业级权限与审计 |

> **核心结论**：工程底座 `xxl-ai-desk` 远胜 `aiagentdemo`；召回算法漏斗与 Agentic 触发 `aiagentdemo` 更丰富；大规模高并发交给云版 `xxl-ai-api`（Redis / Milvus）。

---

### 2.6 本地桌面端 SQLite 初始化与升级机制

- `xxl-ai-desk` 当前在 [db.ts](../../xxl-ai-desk/src/main/db.ts#L25-L36) 与 [index.ts](../../xxl-ai-desk/src/modules/common/main/db/index.ts#L50-L204) 采用：**全量 DDL → `:memory:` 内存库生成期望快照 → `PRAGMA table_info` 对比旧库**。
- 早期高速迭代阶段刻意不做旧库迁移：发现缺新字段或残留旧版必填无默认列（`incompatible`）时，自动备份旧库为 `*-backup-时间戳.db` → 删库重建 → `syncProvidersFromBackup` 抢救回供应商与模型配置，确保零历史包袱、启动绝不白屏。

---

### 2.7 会话状态机、6 类跨进程事件流与四级执行模型

#### 1. 会话状态机（唯一归属 `desk_session.status`）
定义在 [session.ts](../../xxl-ai-desk/src/modules/harness/shared/session.ts#L40-L50)，唯一写入出口在主进程 [status.ts](../../xxl-ai-desk/src/modules/harness/main/session/status.ts#L22-L36)（`setSessionStatus` 同步完成：落 SQLite + 推 `{ type: 'status' }` 给渲染层 + 通知主进程订阅者）：

```text
新建会话（未发过消息）
  idle ──(发消息 runTurn)──▶ running ──(正常完成落库)────────▶ completed
                               ▲  │
                               │  ├──(报错 / 重试5次失败)───▶ failed
                               │  ├──(用户主动点停止)───────▶ aborted
                               │  └──(审批或 ask_user 入队)─▶ waiting-confirm
                               └─────────(全部交互结算完)───────────┘
```

- **崩溃兜底**：应用冷启动时把库里遗留的 `running / waiting-confirm` 结算为 `failed`，防止闪退/断电后侧边栏永久卡在转圈态。

#### 2. 6 类跨进程事件流（契约见 [event.ts](../../xxl-ai-desk/src/modules/harness/shared/event.ts#L1-L38)）
> **核心理解**：状态机是**静态结果**（当前阶段，落库可查）；事件是**动态信令与内容流**（三进程间传递增量、驱动状态灯、刷盘存档）。

| 分类 | 具体事件 | 流向 | 一句话职责 |
|---|---|---|---|
| **增量** | `delta` / `thinking` | Worker → Main → UI | **内容流**：打字机逐段吐思考与正文（[stream.ts](../../xxl-ai-desk/src/modules/chat/renderer/store/stream.ts#L158-L169) 80ms 节流刷新） |
| **控制** | `turn-start` / `status` / `done` / `error` / `aborted` | Worker/Main → UI/Observer | **信令流**：`turn-start` 让后台触发的轮次通知前端补建气泡；`status` 同步状态灯；`done`/`error` 关流式态；`aborted` 供定时任务区分“正常结束”与“被手动强停”（[turn.ts](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L611-L616)） |
| **工具** | `tool_start` / `tool_end` | Worker → Main → UI | **动作流**：插入工具卡片、将此前正文标为过程文本、回填结果与耗时 |
| **用量** | `usage` | Worker → Main → UI | **计量流**：更新上下文用量与三分项 Token，触发会话摘要判定 |
| **快照** | `checkpoint` | **仅 Worker → Main（不下发 UI）** | **存档流**：每条 `message_end` 回传快照覆盖写 SQLite 防崩溃丢数据 |
| **交互** | `interaction-request` / `interaction-cancel` | Worker ⇄ Main ⇄ UI | **中断流**：驱动审批 / `ask_user` 卡片弹出与撤回，联动状态机进出 `waiting-confirm` |

#### 3. 标准四级执行模型与 `xxl-ai-desk` 降维映射
```text
Session（会话：上下文与权限的边界容器）
  └── Turn（轮次：用户一问 + 助手一答，对话/UI 粒度）
        └── Run（运行：引擎的一次调度执行，重试/取消/并发/追踪粒度）
              └── Step（步骤：一轮内发给大模型的第 N 次请求 + 该次触发的工具调用）
```
- `xxl-ai-desk` 对话层因「单会话单并发、发一问跑一次」，`Turn` 与 `Run` 1:1 重合，按 KISS 原则砍掉了 `Run` 层，只留 **`sessionId → turnId（= 本轮 user message.id）→ stepNo`** 三级（见 [protocol.ts](../../xxl-ai-desk/src/modules/harness/shared/protocol.ts#L45-L47)）。

---

### 2.8 三类独立 `utilityProcess` Worker 拓扑（进程隔离 × 代码复用）

对话、Bot、翻译**不是**共用同一个运行的 Worker 进程，而是 **3 个独立 OS 子进程（按域模块级单例，三者都使用过时系统并存最多 3 个，不随会话数增长）+ 共用底层 Pi 模型适配代码**：

```text
                           [ Main 主进程（IPC + SQLite 唯一出口） ]
                             /                |                 \
              utilityProcess/   utilityProcess|    utilityProcess\
                           ▼                  ▼                   ▼
             ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
             │  Harness Worker  │  │    Bot Worker    │  │ Translate Worker │
             │ xxl-ai-desk-agent│  │xxl-ai-desk-bot   │  │xxl-ai-desk-trans │
             │                  │  │  [按需懒启动]     │  │   [按需懒启动]    │
             ├──────────────────┤  ├──────────────────┤  ├──────────────────┤
 【各自独立】 │ • 完整 Agent Loop│  │ • 规划/验收/对话  │  │ • 极简单轮流式    │
             │ • 工具/沙箱/HITL │  │ • 委派项目干活时  │  │ • 2次800ms轻重试 │
             │ • MCP / SKILL    │  │   再调 Harness   │  │ • 无工具/不建会话│
             ├──────────────────┴──┴──────────────────┴──┴──────────────────┤
 【真正共用】 │ 1. 同一架构约束：纯 Node utilityProcess（无 Chromium），禁碰 DB   │
             │ 2. 唯一公共出口 @modules/harness/worker（仅 4 个模型适配函数）： │
             │    buildModels / resolveModel / completeText / textOf          │
             └────────────────────────────────────────────────────────────────┘
```

- **源码实证**：[harness/worker/index.ts](../../xxl-ai-desk/src/modules/harness/worker/index.ts#L1-L8) 仅导出 4 个模型适配函数，由 [bot/worker/generate.ts](../../xxl-ai-desk/src/modules/appCenter/apps/bot/worker/generate.ts#L6) 与 [translate/worker/loop.ts](../../xxl-ai-desk/src/modules/appCenter/apps/translate/worker/loop.ts#L6) 直接复用；三处单例托管分别在 [host.ts](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L86-L87)、[bot/main/runtime.ts](../../xxl-ai-desk/src/modules/appCenter/apps/bot/main/runtime.ts#L38-L45) 与 [translate/main/runtime.ts](../../xxl-ai-desk/src/modules/appCenter/apps/translate/main/runtime.ts#L37-L44)，退出时各自发 `shutdown` 优雅回收（`stdio` MCP / 终端等外部子进程不计入这 3 个业务 Worker）。
- **设计收益**：① DRY——BaseURL 归一化、本地免 Key、推理/多模态开关与 2 分钟默认超时改一处三端生效；② 故障隔离 + 懒启动省内存；③ KISS——拒绝往 Harness `runTurn` 里硬塞 `if (isTranslate)` 特判分支。

---

## 三、已探讨的工程权衡与演进路线（6 大对照）

### 3.1 MCP 全串行 vs 只读并行
- **现状**：启动连接多 MCP 服务拉取工具定义是 `Promise.all` **并行**的；但运行时调用全部标记 `executionMode: 'sequential'`（同批 `tool_calls` 只要有一个串行，整批退化为串行）。
- **原因**：社区 `readOnlyHint` 注解不可靠、有状态 MCP（如浏览器/SQLite/SSH）禁并发、`stdio` 单管道易堵、KISS 稳态优先。
- **权衡与演进**：单步调用无影响；多路慢速只读查询并发扇出时会叠加耗时（如 5×2s=10s）。后续若成为瓶颈，可对 **「远程 HTTP 且可信 `readOnlyHint === true`」** 放开并行。

### 3.2 云端 MCP 部署选型
- **开发/单机验证**：`stdio` 子进程最省事；
- **云端多副本 / 精简容器 / 高并发查库**：优先将 MySQL MCP 独立部署为 **Streamable HTTP 远程服务**（推荐企业自研管控只读账号、表白名单、结果脱敏、行数截断与 SQL 审计）。

### 3.3 桌面端 RAG 三档架构对比与渐进优化路径

| 方案层级 | 代表实现 | 是否有向量索引（ANN）？ | 距离计算方式与适用量级 |
|---|---|---|---|
| **纯业务表 + 内存算** | **`xxl-ai-desk`（当前实现）** | ❌ 无（仅 `base_id` B-Tree） | 全量读入 Node.js V8 内存暴力算余弦（100% 精确，适合 **≤1 万块**，零原生依赖） |
| **SQLite 向量扩展（Flat）** | `sqlite-vec`（默认 `vec0`） | ❌ **默认也是暴力全扫，无 HNSW** | 下沉到 SQLite C 层 + SIMD 边扫边算 TopK（更快更省内存，但需跨平台打包原生扩展且建表固定维度） |
| **真正带 ANN 索引** | Milvus / Redis HNSW / pgvector / LanceDB / `sqlite-vss` | ✅ **有（HNSW / IVF）** | 近似跳搜，复杂度近 $O(\log N)$（适合 **10 万～亿级**，换取轻微精度损失与索引开销） |

> [!TIP]
> **`xxl-ai-desk` 现有 RAG 的短板与渐进吸收路径**：
> 1. **降内存峰值与防 UI 掉帧**（单库 5~10 万块时 `SELECT * ... .all()` 会把大块文本与向量全拉进主进程）：先只查 `(id, embedding)` 算完 TopK 再按 `id` 回表取正文；配合 `better-sqlite3` `.iterate()` 流式扫描 + 固定大小最小堆（内存 $O(N) \to O(K)$）；并下沉 Worker 执行。
> 2. **提算力**：减少 `decodeVector` 重复内存拷贝；入库 `encodeVector` 前做 **L2 单位归一化**，检索时余弦相似度退化为纯点积，算力省一半。
> 3. **吸收 `aiagentdemo` 召回精华**：利用 SQLite **原生自带的 FTS5** 做关键词 BM25，与向量结果做 **RRF 混合检索**（补齐精确单号/函数名/错误码召回）；按需引入轻量 Rerank、最低相似度阈值 `minScore`，甚至为特定场景提供可选的 Agentic Tool 检索入口。

### 3.4 桌面端 SQLite 升级演进三档对比

| 维度 | `xxl-ai-desk`（当前版） | WorkBuddy PC 端 | 微信（WCDB） |
|---|---|---|---|
| **存储分工** | 会话 / 消息 / 事件 / 向量全存单 SQLite | **SQLite 存轻量索引 + `.jsonl`/`.md` 存正文与配置** | 全量加密 SQLite 分片库（+ 媒体文件） |
| **减少改表的技巧** | 部分扩展放 `*_json` 列 | 正文放 JSONL、配置放 JSON/MD，天然免迁移 | `Reserved` 预留列 + Protobuf/XML 扩展列 |
| **版本升级策略** | 不兼容即备份重建 + 抢救供应商配置 | **`PRAGMA user_version` 事务化增量 Migration** | ORM 自动补列 + `ATTACH + TEMP VIEW` 后台渐进迁移 + 跨代迁移器 |

- **给 `xxl-ai-desk` 正式发版的轻量演进 3 步法**：① 用原生 `PRAGMA user_version` 管版本号；② 维护有序迁移脚本列表 `v1 → v2 → ...`，升级前备份 `.db`、单事务内按序执行（纯加列跑 `ADD COLUMN`，复杂变更跑回填或影子表重建）；③ 保留现有 `describeMismatch` 仅作不可恢复损坏时的最终容灾兜底。

### 3.5 状态机绑定「Session」vs「Task / Run」的架构取舍

| 范式 | 状态机绑定对象 | 典型代表 | 核心收益与代价 |
|---|---|---|---|
| **Session 级状态机** | 会话（`desk_session.status`） | **`xxl-ai-desk` Chat**、Claude Code CLI、常规对话客户端 | **收益**：单会话单并发 1:1 映射、侧栏 0 `JOIN` 直出、`sessionId` 跨进程唯一锚点、冷启动一行 SQL 收口（每轮成败另存 `desk_message.status`）。<br>**代价**：同会话不能并发跑多任务、状态只反映最后一轮、难表达跨会话/可重规划目标。 |
| **Task / Run 级状态机** | 独立任务（Task）或单次执行（Run） | **本仓 `desk_bot_task.status`**（[bot/main/schema.ts](../../xxl-ai-desk/src/modules/appCenter/apps/bot/main/schema.ts#L42-L57)）、OpenAI Assistants（`Thread`/`Run` 拆离）、Google A2A `Task`、LangGraph / Temporal | **收益**：支持同会话并发派生子任务、跨会话委派多项目、独立超时/重试/验收与重规划（`replanCount`）。<br>**代价**：多一张状态表，需维护 `Task ↔ Run ↔ Session` 跨表同步与调度复杂度。 |

- **选型规律**：人与单 Agent 一轮一轮聊的对话工作台 → 绑 **Session**（简单高效）；多步骤、跨会话、并发子任务、验收重规划的目标编排引擎 → 必须抽象出独立的 **Task / Run** 一等公民。

### 3.6 权限切换与 KV Prompt Cache 失效的工程权衡
- **切换权限为何必然打破缓存前缀**（以 `read-only` → `workspace-write` 为例）：
  1. **顶层 `tools` 数组变了（最致命）**：新增 `write / edit / bash / browser_operate` 及非只读 MCP 工具（多数推理引擎将 `tools` 编排在序列最开头，增删即从头 miss）；
  2. **System Prompt 第 6 段变了**：[prompt.ts](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L90-L101) 的 `resourcePermissionSection` 权限说明文本变更；
  3. **System Prompt 第 10 段变了**：[registry.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/registry.ts#L79-L101) 生成的 `builtin.guide` 清单多出 4 行写工具；
  - 本地进程侧也因 `runtimeFingerprint` 变更重建 Pi `Agent`（历史消息继续注入）。
- **为什么值得承受这一次失效**：
  - 切换权限属极低频操作，**仅切换后的第 1 次请求重建缓存**，紧接着该轮后续工具调用步及往后轮次立刻恢复 100% 缓存命中；
  - 硬裁剪写工具可避免模型误调 `write` 被拦后白烧多步重试 Token 并污染上下文；
  - 真正每轮必变的内容（RAG 知识库检索结果）已刻意拼在本轮 `user` 消息正前方（[index.ts](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L285-L290)），确保整段前缀缓存稳稳命中。
- **业界对照**：部分 CLI Agent 为保切换瞬间 0 失效，会保持 `tools` 与 `System Prompt` 一字不改，改用 `<system-reminder>` 追加进最新 `user` 消息并由执行层硬拦截——代价是只读态也常驻写工具 Schema Token 且模型偶尔误调被拒。
- **长会话（如第 31 轮）切换代价量化**：受 20 轮自动摘要压缩与 50 条 / 12 万字符硬窗口约束，第 31 轮实际失效重算约 **15K ~ 40K tokens**；**只切 1 次**仅首步多等 1~5s、重算费用约几分～1 元级，后续步与轮次立刻恢复缓存命中，完全可控（应避免超长上下文下每轮来回反复切换）。

---

## 四、文档变更履历

| 版本 | 变更时间 | 变更内容摘要 |
|---|---|---|
| `v1.0` | `2026-12-25 21:45` | 初版成稿：整理云端 MCP（MySQL `stdio`/`Streamable HTTP`）、Desk 工具/SKILL/上下文落位、人机交互异步挂起、Harness 六大马具、SQLite 迁移对比及桌面端 RAG（`BLOB Float32` 编解码与无索引检索）。 |
| `v1.1` | `2026-12-27 09:52` | 落盘至 `docs/qa/`；新增「零、学习过程与疑惑追踪索引（Q1–Q10）」；源码复核 `refs/aiagentdemo`，补充纠偏 #10 及 2.5.6 三端 RAG 实证对照。 |
| `v1.2` | `2026-12-30 16:49` | 补充会话状态机、6 类跨进程事件流、`ask_user` vs 沙箱审批、`runId` vs `turnId`、三类独立 `utilityProcess` Worker 拓扑及 Session vs Task/Run 取舍（新增 Q11–Q15、纠偏 #11–#14、专题 2.7/2.8、权衡 3.5）。 |
| `v1.3` | `2026-12-30 17:11` | 新增 Q16 与 3.6「权限切换与 KV Prompt Cache 失效的工程权衡」；补充文档头最近更新时间与文档变更履历表。 |
| `v1.4` | `2026-12-31 09:27` | 新增 Q17、纠偏 #15 与 2.2 `tools` 真实定义示例（明确只含入参 `parameters`、不含出参 Schema）；补充 3.6 第 31 轮长会话切换权限的量化代价评估。 |
