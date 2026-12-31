# XXL-AI-Desk 架构分享核心 Q&A 备稿文档

> **文档定位**：面向 AI 应用 / 架构工程师对外技术分享的 Q&A 备稿与口径校准手册，配套 [XXL-AI-Desk架构设计文档.md](../desk/XXL-AI-Desk架构设计文档.md)、[XXL-AI-Desk-Worker与大模型交互架构与流程图.md](../desk/XXL-AI-Desk-Worker与大模型交互架构与流程图.md) 与 [XXL-AI-Desk会话101通信架构与全链路实战.md](../desk/XXL-AI-Desk会话101通信架构与全链路实战.md) 使用。  
> **覆盖主题**：聚焦讨论中已核实源码的六处高频追问与易误解边界——**上下文两段式拼装**、**HITL 跨三层职责分工**、**单进程多 Agent 运行时与多会话并行关系**、**Preload 归属与两段跨进程通信**、**`worker.postMessage` 与 `parentPort.postMessage` 辨析**、**摘要/长期记忆事件驱动触发机制**。

---

## Q1｜提示词（系统提示、长期记忆、历史对话、当前提问）拼装成上下文，是 Worker 进程实现的吗？

### 一句话核心结论

**不是由 Worker 独立完成业务级拼装，而是「两段式分工」**：**主控进程（第二层）负责取数、裁剪与业务级拼装备料，Agent Worker（第三层）负责运行时最终装填与本轮多轮上下文演化。**

### 四大上下文组成部分的双进程分工对照

| 上下文组成部分 | 主控进程（第二层 · 备料与业务拼装） | Agent Worker（第三层 · 运行时装填与演化） |
| --- | --- | --- |
| **系统提示词主体**（Agent 指令 / 长期记忆 / 会话摘要 / 技能与 MCP 索引 / 权限与约束） | 读库并按固定段落顺序完整拼成一段 `systemPrompt` 文本 | 仅在创建运行时实例时，在末尾追加**实际已装配的工具使用说明书**（`systemPrompt + builtin.guide`） |
| **历史对话** | 读库、按摘要游标取增量、剔除思考块与未配对工具调用、按预算裁剪，输出结构化 `history` 数组 | 接收主进程下发的 `messages`，保留 `system` 角色消息后覆盖装填进 Agent 内存状态 |
| **当前提问 + 附件 + 知识库检索** | 校验附件、按模型是否多模态决定图片 base64 内联或降级为相对路径块；在开轮前预检索知识库产出 `knowledgeContext` | 首轮调用前把 `knowledgeContext` 拼到 `text` 前面，连同 `images` 一并传给推理入口 |
| **最终发给 LLM 的 `context.messages`** | 通过跨进程契约 `RunAgentInput` 将上述四块原料统一下发 | 底层推理引擎将 `systemPrompt + 历史 messages + 本轮 user 消息` 组装为真实 LLM 请求体，并在 ReAct 工具调用、截断续写与失败重试中动态追加后续消息 |

### 设计取舍（Why）

1. **数据权限边界**：长期记忆、会话摘要、历史对话、知识库向量、Agent 配置全部存储在本地数据库与工作区中；Worker 严禁访问数据库，因此“取数 + 业务级提示词拼装 + 历史裁剪”只能收口在主进程。
2. **运行时动态边界**：哪些内置工具最终实际装配生效、本轮多步 ReAct 产生了哪些工具结果、是否触发长度截断续写或退避重试，只有 Worker 实时知晓；因此“追加工具说明书 + 合并知识库前缀 + 组装 HTTP 请求体并多轮演进”必须留在 Worker。

### 对外分享精准口径

> “主进程负责**备料和业务级拼装**（系统提示主体、记忆、摘要、裁剪后的历史、附件路由与知识库预检索），Worker 负责**最终装填与多轮演化**（追加实际工具说明、把知识库片段拼到首轮提问前、维护本轮 ReAct 与续写重试期间动态增长的 `context.messages`）。”

### 源码速查锚点

- 系统提示词集中拼装：[`prompt.ts`](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L125-L142)（`buildSystemPrompt`）
- 主进程开轮备料与下发：[`turn.ts`](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L465-L553)（附件路由、知识库检索、历史裁剪、指纹计算与 `RunAgentInput`）
- Worker 接收与装填：[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L129-L182)（`getAgent`、`applyRunMessages`、`runPrompt`）
- Worker 追加工具说明与首轮合并：[`loop/index.ts`](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L99-L108)（`builtin.guide`）、[`loop/index.ts`](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L163-L168)（`applyRunMessages`）、[`loop/index.ts`](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L300-L309)（`knowledgeContext` 拼接与 `agent.prompt`）

---

## Q2｜路径与高危命令护栏、挂起桥为什么放在第三层（Worker），而不是第二层（主进程）？所有 HITL 不都是在第二层管控吗？

### 一句话核心结论

**HITL 并非全部堆在第二层，而是严格的「跨三层分工」**：**第三层（Worker）负责“拦与挂”、第二层（主进程）才是“管与分”的 HITL 管控中枢、第一层（渲染进程）负责“显与答”。**

### 三层职责对照

| 层级 | 定位 | 核心职责 |
| --- | --- | --- |
| **第三层：Agent Worker** | **拦与挂**（贴身执行护栏 + 请求挂起端） | 1. **执行前护栏**：真实路径归一化、三档权限判定、系统与凭证目录硬禁写、高危命令静态拦截，以及会话级免重复审批标记 `sessionTrusted`（由主进程按需发指令清理）。<br>2. **原地挂起端**：需要越界审批或模型主动提问时，在工具调用栈内创建挂起 `Promise`、监听取消信号，并发出跨进程协同请求等待唤醒。 |
| **第二层：主控进程** | **管与分**（HITL 管控中枢） | 1. **策略分流**：定时/自动委派等无人值守会话由主进程直接同步结算（审批拒绝、提问交回模型自主决策），不推界面。<br>2. **状态机管控**：人工请求入队时将对应会话切换为 `waiting-confirm`，全部结算后恢复 `running`。<br>3. **配对与清场**：维护全局待响应请求表并回传结果；在会话中止、删除会话或 Worker 退出时统一撤回卡片并释放挂起等待。 |
| **第一层：渲染进程** | **显与答**（内联交互展示） | 按会话隔离内联交互队列，在输入框位置展示审批 / 提问卡片，支持多题逐题确认与“本会话全部允许”，并回传用户选择。 |

### 为什么「护栏 + 挂起端」必须留在第三层，而不能搬去第二层？

1. **安全闸门必须贴紧工具执行点**：文件读写和终端命令在第三层直接触发。留在 Worker 本地先行校验后，工作区内合法写入、全局读取、受信技能目录及已授权的“本会话全部允许”访问都能**零跨进程通信直接放行**；高危命令和硬禁写目录也在执行前**原地直接拒绝**并把原因回填模型，无需惊动主进程。
2. **异步挂起只能发生在工具调用栈所在进程**：ReAct 循环与工具 `execute()` 运行在第三层。要暂停工具等待人工确认，只能在第三层原地 `await requestInteraction(...)` 挂住当前异步调用，等待第二层回传决策后再继续执行或返回拒绝。同时此时上一轮模型 HTTP 流已结束、下一轮请求尚未发出，**长时间等待审批不会触发模型推理超时**。
3. **解耦“需要确认的事实”与“由谁拍板的策略”**：第三层只负责诚实地发出“越界了 / 模型要提问了”并等待结果，完全不感知当前是人工还是无人值守、窗口是否存在、状态机如何流转——**所有真正的 HITL 管控权都在第二层**。

### 对外分享精准口径

> “我们的 HITL 是**三层拦与挂、二层管与分、一层显与答**：贴身路径/命令护栏和异步挂起端留在 Worker，确保正常操作零 IPC 放行、挂起不耗推理超时；策略分流（人工 vs 无人值守）、`waiting-confirm` 状态机和全局配对清场全由主进程统一管控。”  
> *（边界诚实说明：本地路径与高危命令拦截面向**防误操作软护栏**，而非操作系统容器 / 虚拟机级硬隔离。）*

### 源码速查锚点

- Worker 路径闸门与 `sessionTrusted`：[`sandbox.ts`](../../xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L127-L187)
- Worker 高危命令静态拦截：[`shellPolicy.ts`](../../xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L74-L120)
- Worker 异步挂起桥：[`worker/runtime/hitl.ts`](../../xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts#L60-L87)
- 主进程 HITL 管控中枢：[`main/runtime/interaction.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts#L81-L130)
- 主进程无人值守策略分流：[`main/runtime/interactionPolicy.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/interactionPolicy.ts#L16-L29)

---

## Q3｜「多会话并行」与「Agent 运行时」分别如何理解，两者之间是什么关系？

### 一句话核心结论

**整个桌面端只启动 1 个核心 Agent Worker 进程；在这个进程内存里，按会话维度维护 N 个独立的「Agent 运行时实例」——正是这 N 个彼此隔离的运行时实例，共同支撑了「跨会话异步并行、单会话严格串行」。**

### 核心概念辨析

1. **「Agent 运行时」有两层含义**
   - **进程级运行时（1 个）**：主进程懒启动的**唯一一个**核心 Worker 子进程，提供物理隔离壳与进程级共享底座（如底层 MCP 连接池）。
   - **会话级 Agent 运行时（N 个，每个会话对应 1 个）**：存放在 Worker 内存 `runtimes` 映射表中、按 `sessionId` 索引的**已装配 `Agent` 内存实例**，打包该会话的热态资源——解析好的模型与推理强度配置、固化后的 `systemPrompt + 工具说明书`、按该项目目录/权限/开关装配出的工具集，以及内存对话上下文与请求追踪队列。
   - **缓存意义**：同一会话连续追问时，只要配置装配指纹（`runtimeFingerprint`）未变化，直接复用内存实例，省去重复装配工具与探测外部服务；配置变更引起指纹变化后，下一轮按新指纹原地重建。

2. **「多会话并行」的两个关键前提**
   - **跨会话并行，同会话严格串行**：不同 `sessionId` 可同时推进（例如会话 A 跑耗时脚本、会话 B 新发对话、定时任务会话 C 后台触发）；但**同一个 `sessionId` 同一时刻只允许跑 1 轮**（主进程互斥拦截，连发消息在前端内存队列顺序排队）。
   - **单进程异步并发，不是“一会话一进程”**：多个会话共用同一个 Worker 进程，靠 Node.js 事件循环异步交错执行——因为 Agent 大部分时间都在等待大模型网络流、命令子进程、MCP IO 或用户点击审批，属于典型的异步 I/O 密集型任务。

### 1 : N : 1 架构关系图

```mermaid
flowchart LR
  HOST["主控进程（pendingRuns 按 sessionId 互斥 · 单会话最多 1 轮）"]

  subgraph WORKER["1 个核心 Agent Worker 进程（进程级共享：底层 MCP 连接池）"]
    RT_A["会话 A · Agent 运行时实例（独立上下文 / 权限 / 工具 / 缓冲 / 急停）"]
    RT_B["会话 B · Agent 运行时实例（独立上下文 / 权限 / 工具 / 缓冲 / 急停）"]
    RT_C["会话 C · 定时/委派运行时实例（独立上下文 / 无人值守策略）"]
  end

  HOST -->|"并发异步调度"| RT_A
  HOST -->|"并发异步调度"| RT_B
  HOST -->|"并发异步调度"| RT_C
```

### 三层架构联动与取舍

1. **按 `sessionId` 分桶是“并行不串味”的前提**：Worker 侧的 `runtimes` / `activeAgents` / `abortedSessions`、流式微批缓冲 `deltaBuffers`，以及主进程侧的 `pendingRuns` 和交互队列，全部以 `sessionId` 为主键隔离。
2. **延迟淘汰 + 精准急停**：
   - 运行期间（甚至正在等待审批时）收到配置淘汰请求，主进程会先暂存至 `pendingEvictions`，等本轮结束后再清理，避免误打断当前交互；
   - Worker 把缓存池 `runtimes` 与活跃运行表 `activeAgents` 解耦，用户点击停止时只精准中断目标会话，绝不误伤并行中的其它会话。
3. **架构取舍与爆炸半径**：
   - **收益**：显著节省内存、多会话共享外部 MCP 连接池、热切换会话几乎零冷启动。
   - **代价**：所有会话同处 1 个 Worker 进程；若某一会话触发极端异常导致 Worker 崩溃，并行中的其它会话也会随进程退出回调被主进程统一结算为失败——这正是系统必须配套 **3 秒定时草稿 + 检查点落库 + 下次按需重建历史** 的根本原因。

### 对外分享精准口径

> “我们的‘多会话并行’是 **1 个 Worker 进程 + N 个按会话隔离的内存 Agent 运行时实例**，靠事件循环异步并发支撑跨会话并行、靠主键互斥确保同会话串行；换取了省内存和共享连接池，同时用‘定时草稿 + 检查点 + 历史重建’兜住单进程爆炸半径。”

### 源码速查锚点

- 会话运行时缓存、活跃表与中止标记：[`worker/session/runtime.ts`](../../xxl-ai-desk/src/modules/harness/worker/session/runtime.ts#L12-L86)
- 主进程单 Worker 托管、`pendingRuns`、`pendingEvictions` 与崩溃结算：[`main/runtime/host.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L45-L129)
- Worker 流式微批缓冲按会话隔离：[`worker/entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L54)
- 主进程单会话互斥拦截：[`main/loop/turn.ts`](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L255-L258)

---

## Q4｜Preload 是在 Main 主进程中吗？渲染层、Main 与 Worker 之间分别靠什么通信？

### 一句话核心结论

**Preload 不在 Main 进程中，也不是第 4 个独立进程。** 物理上它运行在**渲染进程（Renderer）**内部的独立隔离上下文里（`contextIsolation: true`），只充当无状态的白名单薄代理；真正的跨进程通信分两段——**上段走 Electron IPC，下段走 `utilityProcess` 双向消息管道**，两头都以 Main 为唯一中转枢纽。

### 两段跨进程通信链

```text
[ Vue 前端页面上下文 ]
      │  同进程内 contextBridge（只暴露 window.desk 白名单）
      ▼
[ Preload 隔离上下文（仍在渲染进程内 · 无状态薄代理） ]
      │  Electron IPC：invoke / handle + webContents.send / ipcRenderer.on
      ▼
[ Main 主控进程 ]  ◀── 唯一中枢（Renderer 与 Worker 永不直连）
      │  utilityProcess 全双工结构化消息管道（postMessage / parentPort）
      ▼
[ Agent Worker 进程 ]
```

### Preload 在一次会话中干的 4 件纯粹传话活

1. **上行发请求**：Vue 调 `window.desk.chat.send` / `abort` → Preload 原样转成 `ipcRenderer.invoke('desk:chat:send', input)` 交给 Main。
2. **下行收广播**：Main 推来 `turn-start`、`delta`、`tool_start`、`tool_end`、`done` 与指标更新 → Preload 监听器剥掉 Electron 内部 `_event` 对象，只把干净业务 `payload` 交给 Vue。
3. **审批双向传话**：触发越界审批或主动提问时，Preload 通过 `onInteraction` 把卡片推给前端，用户选择后再经 `respondInteraction` 回传 Main。
4. **轨 3 按需查事件**：用户点开某条消息的“工具过程”时，Preload 将 `session.messageEvents(sessionId, messageId)` 转发给 Main 查 SQLite。

### 对外分享精准口径

> “Preload 既不在 Main 里，也不是独立进程；它物理上跑在渲染进程的隔离上下文里，像一份内嵌客户端的薄 RPC Client Stub。上段靠 `Preload + Electron IPC` 连 Renderer 和 Main，下段靠 `utilityProcess` 消息管道连 Main 和 Worker，两者永不直连。”

### 源码速查锚点

- 窗口创建与隔离参数：[`window.ts`](../../xxl-ai-desk/src/main/window.ts#L91-L98)
- 预加载白名单聚合与暴露：[`preload/index.ts`](../../xxl-ai-desk/src/preload/index.ts#L29-L55)
- 对话域 Preload 传话实现：[`chat/preload/index.ts`](../../xxl-ai-desk/src/modules/chat/preload/index.ts#L10-L59)

---

## Q5｜Main 指向 Worker 的 `worker.postMessage` 和 Worker 指回 Main 的 `parentPort.postMessage` 有什么区别？

### 一句话核心结论

**没有任何协议或技术区别，它们是「同一根全双工双向通道的两头」。** 底层都是 Electron `utilityProcess` 的异步结构化克隆消息（Structured Clone），纯粹因为站在父进程（Main）和子进程（Worker）两个视角里，手里握着的端口对象名字不同（类比 Java TCP Socket 服务端拿着 `clientSocket`、客户端拿着 `serverSocket`）。

### 两头对称收发对照表

| 通信方向 | 发送方调什么 | 接收方听什么 | 典型传输内容 |
| --- | --- | --- | --- |
| **Main → Worker**（父发给子） | Main：[`worker.postMessage(req)`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L253) | Worker：[`process.parentPort.on('message', ...)`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L333-L339) | 会话备料（`run`）、急停（`abort`）、淘汰（`evict`）、旁路摘要/记忆（`summary-generate` / `memory-generate`） |
| **Worker → Main**（子回给父） | Worker：[`process.parentPort.postMessage(msg)`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L57-L59) | Main：[`worker.on('message', ...)`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L101-L103) | 40ms 微批流、工具启停、`checkpoint` 检查点、审批/浏览器反向请求、终态与旁路结果 |

### 为什么两边不叫同一个名字？

1. **一对多 vs 一对一**：1 个 Main 父进程可 `fork` 出多个子进程（如核心 Agent Worker、Bot Worker、翻译 Worker），必须持各自句柄 `worker` 区分发给谁；而任意 Worker 的父进程永远只有唯一一个，因此 Electron 固定挂在 `process.parentPort`（父进程端口）上。
2. **回调参数小差异**：Main 侧 `worker.on('message', (msg) => ...)` 直接收到消息体；Worker 侧 `port.on('message', (event) => event.data)` 需从 `event.data` 中取值。

### 对外分享精准口径

> “父发子用 `worker.postMessage`，子回父用 `parentPort.postMessage`——同一根双向管道，一头握着子句柄，一头连着父端口。”

### 源码速查锚点

- Main 侧子进程托管与消息收发：[`host.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L87-L103)、[`host.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L253)
- Worker 侧父端口收发：[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L40-L59)、[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L333-L339)

---

## Q6｜后台摘要和长期记忆更新，是 Main 每 5 分钟定时扫库再交 Worker 调大模型吗？

### 一句话核心结论

**后半段完全对，前半段需纠偏：没有“每 5 分钟扫库”的定时任务，而是「每轮对话刚落终态后的事件驱动异步触发」**；你印象里的 **“5 分钟”其实是长期记忆的冷却节流阀**，不是轮询周期。

### 执行链路（完全由 Worker 旁路调大模型，Main 写 SQLite）

1. Main 从 SQLite 读出旧摘要/旧记忆及增量对话，拼成 ≤6 万字符的转录文本；
2. Main 经 `worker.postMessage` 派发 `summary-generate` 或 `memory-generate` 给 Worker；
3. Worker 的旁路一次性补全通道复用模型统一客户端，向外部大模型发起一次不带工具的轻补全；
4. Worker 经 `parentPort.postMessage` 回传纯文本结果，由 Main **唯一写入 SQLite**（失败只记日志、保留旧值，绝不阻断对话）。

### 门控条件对比表

| 后台维护任务 | 触发入口 | 满足什么条件才真正调 Worker 请求大模型 | 并发防重 |
| --- | --- | --- | --- |
| **短期会话摘要** | 每轮对话 `completed` 后异步触发（fire-and-forget） | **三选一满足即压缩**：无摘要 / 距上次摘要后真实对话 ≥ **20 轮** / 本轮上下文占比 ≥ **80%** | 同会话 `compressingSessions` 去重 |
| **项目级长期记忆** | 每轮对话 `completed` 后异步触发（fire-and-forget） | 全局开关开启，且**同时满足**：记忆为空 **或距上次更新超过 5 分钟**（冷却期）+ 该项目确实存在新对话消息 | 同项目 `generatingProjects` 去重 |

### 为什么不用定时扫描？

1. **不空转**：不聊天时零后台查库、零定时唤醒；
2. **反应快**：聊完那一刻上下文刚好冲到 80%，立刻异步压缩，不必干等下一个 5 分钟周期；
3. **防刷爆**：5 分钟冷却期确保连续快聊十几句时，长期记忆最多刷新一次，避免无谓消耗 Token。

### 对外分享精准口径

> “后台摘要与长期记忆是**对话终态事件驱动 + 冷却门控**的异步外包活：Main 拼转录发给 Worker 调大模型做一次无工具补全，结果回传 Main 唯一写库；5 分钟是防连发刷 Token 的冷却期，不是定时扫库间隔。”

### 源码速查锚点

- 终态后 fire-and-forget 触发：[`turn.ts`](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L611-L619)
- 短期摘要门控与派发：[`summary.ts`](../../xxl-ai-desk/src/modules/harness/main/session/summary.ts#L122-L172)
- 长期记忆 5 分钟冷却门控与派发：[`memory/trigger.ts`](../../xxl-ai-desk/src/modules/harness/main/memory/trigger.ts#L95-L195)
- Worker 旁路补全接收处理：[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L202-L231)

---

## 附录｜对外分享易混淆表述纠偏速查表

| 主题 | 易讲偏的表述（建议避免） | 推荐精准表述（可直接上墙 / 口播） |
| --- | --- | --- |
| **上下文拼装** | “提示词拼装全在主进程，Worker 不碰上下文” | **两段式分工**：主进程做业务级拼装备料（指令/记忆/摘要/裁剪历史/附件/预检索），Worker 做运行时最终装填与多轮演化（追加工具说明/合并首轮知识库/动态维护 `context.messages`） |
| **HITL 归属** | “所有 HITL 和安全校验都在主进程” | **跨三层分工**：第三层 Worker **拦与挂**（贴身路径/命令护栏 + 原地挂起），第二层主进程**管与分**（策略分流 + 等待态状态机 + 配对清场），第一层渲染层**显与答**（内联卡片） |
| **并行与运行时** | “每个会话一个独立 Agent 进程并行跑” | **1 : N : 1 异步并发**：1 个核心 Worker 进程内存托管 N 个按会话隔离的 Agent 运行时实例，跨会话异步并行、单会话严格串行，崩溃靠草稿/检查点/历史重建兜底 |
| **Preload 归属** | “Preload 在 Main 进程里，或者是独立第 4 进程” | **物理在渲染进程隔离上下文、逻辑做白名单薄代理**：上段走 `Preload + Electron IPC` 连 Main，下段走 `utilityProcess` 管道连 Worker，两头永不直连 |
| **postMessage 命名** | “`worker.postMessage` 和 `parentPort.postMessage` 是两套通道” | **同一根全双工双向通道的两头**：父（Main）握子句柄调 `worker.postMessage`，子（Worker）握父端口调 `parentPort.postMessage` |
| **摘要与记忆触发** | “Main 有个定时任务每 5 分钟扫库生成摘要” | **轮后终态事件驱动 + 冷却节流**：每轮结束后异步判定，5 分钟只是长期记忆冷却期，摘要按空 / ≥20 轮 / ≥80% 触发 |
