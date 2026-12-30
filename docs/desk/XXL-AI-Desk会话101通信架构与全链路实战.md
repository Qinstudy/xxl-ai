# XXL-AI-Desk 会话 101 通信架构与全链路实战

> **文档定位**：通过一个具体的真实提问案例，把抽象的三进程架构与通信原语彻底落到地上——显式标出 `contextBridge`、`ipcRenderer`、`ipcMain`、`webContents.send`、`worker.postMessage`、`process.parentPort` 与 `SQLite` 的真实流转路径。  
> **实战场景**：`sessionId = 101`，用户提问「帮我查询一下 `docs/` 目录下有什么内容？」  
> **关联文档**：[XXL-AI-Desk-Worker与大模型交互架构与流程图.md](./XXL-AI-Desk-Worker与大模型交互架构与流程图.md) · [XXL-AI-Desk架构分享核心QA.md](../qa/XXL-AI-Desk架构分享核心QA.md)  
> **交互式看板（支持浏览器本地打开）**：[会话 101 双视图联动看板](./diagrams/desk_session_101_walkthrough.html)

---

## 一、开篇先校准 3 个关键顺序误区

1. **每个 `sessionId` 确实对应一个 Agent 运行时实例，但它是“懒创建 + 按指纹复用”**：不是新建会话就常驻占内存，而是在第一次发消息时于 Worker 内存池为 `101` 创建；后续只要配置装配指纹没变，就直接复用该热态实例。
2. **SQLite 绝不由 Worker 读写，而是 Main 主进程“一进一出”独占读写**：进 Worker 前由 Main 读库备料并落提问占位；出 Worker 后由 Worker 回传事件和快照，再由 Main 事务写入 SQLite。
3. **一次“查目录并回答”至少调用外部大模型 2 次**：云端大模型看不到本地硬盘，必须由**第 1 次推理**决定返回工具调用指令 → Worker 过本地护栏并查本地目录 → **第 2 次推理**读懂回喂的真实文件清单再总结出人话。
   - *真实工具细节*：在 Desk 的内置文件终端工具（`read / write / edit / bash`）里，`read` 专读单个文件（见 [`fsRead.ts`](../../xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts#L35-L47)），**列举目录内容**实际会由模型调用 `bash` 执行 `ls -la docs`（见 [`shell.ts`](../../xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L42-L55)），由于是纯读无越界写入，护栏在 Worker 本地直接放行，不弹审批卡片。

---

## 二、视图 A｜会话 101 物理进程与通信协议架构图

> 物理事实一目了然：**Preload 隔离上下文运行在渲染进程内部**（不是在 Main 中，也不是第 4 个独立进程）；Main 与 Worker 之间复用同一条 `utilityProcess` 全双工消息管道（父发子叫 `worker.postMessage`，子回父叫 `parentPort.postMessage`）。

```mermaid
flowchart TB
  subgraph P1["进程 1 · 渲染进程（Renderer Process · 零系统权限）"]
    R_VUE["Vue 对话前端（101 气泡 / 排队 / 80ms 节流 / 过程投影）"]
    R_PRELOAD["Preload 隔离上下文（contextIsolation: true · contextBridge 暴露 window.desk）"]
  end

  subgraph P2["进程 2 · Main 主控进程（唯一状态真相与中枢）"]
    M_IPC["IPC 接入与推送层（ipcMain.handle / webContents.send）"]
    M_ORCH["会话 101 编排与备料（互斥 / 备料 / 指纹 / 3s 草稿 / 检查点）"]
    M_SIDE["轮后事件驱动旁路判定（非定时扫描 · 摘要 20轮或80% · 记忆 5分钟冷却）"]
    M_HOST["Worker 托管网关（worker.postMessage / worker.on message）"]
  end

  subgraph P3["进程 3 · Agent Worker 进程（无状态执行进程）"]
    W_PORT["parentPort 收发口与 40ms 微批冲刷（process.parentPort）"]
    W_INST["会话 101 运行时实例（指纹复用 / 追加工具说明 / ReAct 双轮循环）"]
    W_TOOL["bash 与 read 工具及本地护栏（纯读无越界写入零 IPC 直放）"]
    W_MODEL["模型统一客户端（多供应商归一 / 默认超时 / 请求追踪）"]
    W_SIDE["旁路一次性补全通道（无工具轻补全：摘要 / 长期记忆）"]
  end

  subgraph EXT["存储与外部资源边界"]
    E_DB[("SQLite 本地唯一主库（仅 Main 读写）")]
    E_FS["本地 docs 目录（项目工作区）"]
    E_LLM["外部大模型 API（工具决策 / 总结 / 旁路补全）"]
  end

  R_VUE <-->|"同进程 contextBridge"| R_PRELOAD
  R_PRELOAD -->|"Electron IPC · ipcRenderer.invoke"| M_IPC
  M_IPC -.->|"Electron IPC · webContents.send -> ipcRenderer.on"| R_PRELOAD

  M_IPC <--> M_ORCH
  M_ORCH <-->|"唯一读写：占位 / 备料 / 草稿 / 检查点 / 事件查询"| E_DB
  M_ORCH -->|"终态后事件驱动异步触发"| M_SIDE
  M_SIDE <-->|"读增量转录 / 写新摘要与记忆"| E_DB
  M_ORCH <--> M_HOST
  M_SIDE <--> M_HOST

  M_HOST -->|"utilityProcess · worker.postMessage -> parentPort.on"| W_PORT
  W_PORT -.->|"utilityProcess · parentPort.postMessage -> worker.on"| M_HOST

  W_PORT <--> W_INST
  W_PORT <--> W_SIDE
  W_INST <--> W_TOOL
  W_INST <--> W_MODEL
  W_SIDE --> W_MODEL

  W_TOOL <-->|"执行 ls -la docs 读取清单"| E_FS
  W_MODEL <-->|"流式推理与一次性补全"| E_LLM
  W_INST -.-|"严禁 Worker 直连 SQLite"| E_DB

  style P1 fill:#eef6ff,stroke:#3b82f6,stroke-width:1.5px
  style P2 fill:#eef2ff,stroke:#6366f1,stroke-width:1.6px
  style P3 fill:#fffbeb,stroke:#d97706,stroke-width:2.3px
  style EXT fill:#ecfdf5,stroke:#10b981,stroke-width:1.4px,stroke-dasharray:6 4
  linkStyle 18 stroke:#dc2626,stroke-width:2.2px,stroke-dasharray:6 4
```

### 三进程跨边界通信原语速查表

| 边界 | 底层机制 | 上行 / 去程 | 下行 / 回程 | 约束与红线 |
| --- | --- | --- | --- | --- |
| **Vue 页面 ↔ Preload** | 同进程上下文隔离 | `contextBridge` 暴露 `window.desk` | Preload 剥离 `_event` 后回调页面 | 页面拿不到 `ipcRenderer` / Node / FS / DB |
| **Preload ↔ Main** | Electron IPC | `ipcRenderer.invoke` → `ipcMain.handle` | `webContents.send` → `ipcRenderer.on` | 仅透出白名单通道，IPC 层不堆业务逻辑 |
| **Main ↔ Worker** | `utilityProcess` 全双工结构化克隆管道 | `worker.postMessage` → `process.parentPort.on` | `process.parentPort.postMessage` → `worker.on('message')` | 不走 `ipcRenderer/ipcMain`；Renderer 与 Worker 永不直连 |
| **Main ↔ SQLite** | 本地唯一写入口 | Main 备料 / 占位 / 草稿 / 检查点 / 旁路回写 | 按需单条消息事件查询 | Worker 严禁直连 SQLite |

---

## 三、视图 B｜会话 101 端到端 6 泳道 10 步时序图

```mermaid
sequenceDiagram
  autonumber
  participant VUE as Vue 前端
  participant PRE as Preload 隔离上下文
  participant MAIN as Main 主进程
  participant DB as SQLite
  participant W101 as Worker (101 实例)
  participant EXT as 本地目录与外部大模型

  rect rgba(59, 130, 246, 0.08)
    Note over VUE,W101: 阶段 1｜入站、开单备料与下发 Worker
    VUE->>PRE: 01 校验 101 队列并画占位，经 contextBridge 调 window.desk.chat.send
    PRE->>MAIN: ipcRenderer.invoke -> ipcMain.handle 接单
    MAIN->>DB: 02 单会话互斥后写提问与运行中占位，再读库备料并算配置指纹
    MAIN-->>PRE: webContents.send 广播轮次开始
    MAIN->>W101: 03 worker.postMessage 下发备料 -> process.parentPort 接收，复用或新建 101 实例
  end

  rect rgba(245, 158, 11, 0.08)
    Note over W101,EXT: 阶段 2｜ReAct 双轮循环查询本地 docs 目录
    W101->>EXT: 04 第 1 次调外部大模型 API（已装填历史与工具说明）
    EXT-->>W101: 模型返回工具调用指令 bash: ls -la docs
    W101-->>MAIN: 先强冲刷流式缓冲，经 parentPort.postMessage 推 tool_start
    MAIN-->>VUE: 经 webContents.send -> ipcRenderer.on 展示工具执行卡片
    W101->>EXT: 05 过本地护栏（纯读无越界直放），查本地 docs 目录拿到文件清单
    EXT-->>W101: 清单经输出截断后塞回 101 上下文并推 tool_end
    W101->>EXT: 06 第 2 次调外部大模型 API（携带真实目录清单）
    EXT-->>W101: 模型流式输出中文总结直至正常结束 stop
  end

  rect rgba(6, 182, 212, 0.08)
    Note over VUE,W101: 阶段 3｜轨 1 实时流与轨 2 持久化落库
    W101-->>MAIN: 07 轨1 实时流：40ms 微批合并经 parentPort.postMessage 回推
    MAIN-->>PRE: webContents.send 实时透传
    PRE-->>VUE: ipcRenderer.on 剥壳回调，80ms 节流打字机渲染
    MAIN->>DB: 08 轨2 持久化：生成中每 3s 落草稿
    W101-->>MAIN: 每步结束回传 checkpoint 快照与终态结果
    MAIN->>DB: 事务写入模型事件、bash 事件与指标，更新终态
    MAIN-->>VUE: 广播完成态，驱动前端消费 101 待发队列
  end

  rect rgba(16, 185, 129, 0.08)
    Note over VUE,EXT: 阶段 4｜轮后事件驱动旁路与轨 3 按需观测
    MAIN->>DB: 09 终态后事件驱动判定摘要(20轮/80%)与长期记忆(5分钟冷却)，读增量转录
    MAIN->>W101: worker.postMessage 派发旁路补全 -> parentPort 接收
    W101->>EXT: 旁路通道调外部大模型做无工具一次性补全
    W101-->>MAIN: parentPort.postMessage 回传摘要或记忆文本
    MAIN->>DB: 唯一写回 SQLite（失败保留旧值，不阻断对话）
    VUE->>PRE: 10 轨3 按需观测：点开工具过程调 session.messageEvents
    PRE->>MAIN: ipcRenderer.invoke 查询单条消息事件
    MAIN->>DB: 仅查询该条消息关联的过程事件
    DB-->>VUE: 经 Main 与 Preload 返回事件，前端实时投影步骤明细
  end
```

---

## 四、10 步全链路深入浅出拆解

| 步序 | 阶段 | 发生了什么（含关键工程意图） |
| --- | --- | --- |
| **01** | 阶段 1 | **接单入站**：Vue 校验 `101` 空闲则发请求并画占位气泡（正忙则进内存 FIFO 队列），经 `contextBridge` 调 `window.desk.chat.send`，Preload 发 `ipcRenderer.invoke` 给 Main 的 `ipcMain.handle`。 |
| **02** | 阶段 1 | **开单备料**：Main 做 `101` 单会话互斥后，**立即向 SQLite 落提问与 `running` 占位**（断电不丢问题）；再读 SQLite 装配提示主体、记忆、摘要、裁剪历史与模型配置并算指纹，经 `webContents.send` 广播轮次开始。 |
| **03** | 阶段 1 | **下发 Worker**：Main 经 `worker.postMessage` 下发纯数据备料；Worker 的 `process.parentPort` 接收，在内存池 `runtimes.get(101)` 比对指纹复用或新建 `101` 实例，追加工具说明书并装填历史（两段式拼装第二段）。 |
| **04** | 阶段 2 | **第 1 次推理**：`101` 实例经模型统一客户端请求外部大模型 API；云端模型看不到硬盘，返回工具调用指令 `bash: ls -la docs`；Worker **先强冲刷前置流式缓冲**再经 `parentPort.postMessage` 推 `tool_start` 给 Main → 前端展示工具卡片。 |
| **05** | 阶段 2 | **查本地目录**：`bash` 过 Worker 本地贴身护栏（纯读无危险命令、无越界写入 → **零跨进程直放，不弹窗**），以项目根目录执行 `ls -la docs` 拿到清单，经长度截断后推 `tool_end` 并作为 `toolResult` 塞回 `101` 内存上下文。 |
| **06** | 阶段 2 | **第 2 次推理**：Worker 内层 ReAct 循环自动携带真实目录清单再次请求外部大模型 API，模型流式输出中文总结直至正常结束（`stop`）。 |
| **07** | 阶段 3 | **轨 1 实时流**：流式碎片在 Worker 按 **40ms 微批合并** → `parentPort.postMessage` → Main 不写库直转 `webContents.send` → Preload `ipcRenderer.on` 剥 `_event` → Vue **80ms 节流**打字机渲染。 |
| **08** | 阶段 3 | **轨 2 持久化**：长回复途中 Main 每 **3 秒**写草稿防丢；每步模型结束 Worker 回传 `checkpoint` 快照，Main 单事务写入模型事件、`bash` 事件与 Token 指标；终态落盘后通知前端消费 `101` 待发队列。 |
| **09** | 阶段 4 | **轮后事件驱动旁路**：终态落库瞬间 Main 异步判定（**非定时轮询**）短期摘要（空 / ≥20 轮 / ≥80%）与长期记忆（空 / 超 5 分钟冷却且有新消息），读 SQLite 拼 ≤6 万字转录经 `worker.postMessage` 交 Worker 旁路调外部大模型，结果经 `parentPort` 回传 Main 写库（失败保留旧值）。 |
| **10** | 阶段 4 | **轨 3 按需观测**：事后重新打开 `101` 会话默认只读正文；点开某条消息的“工具过程”时，才经 Preload `ipcRenderer.invoke` 按单条消息查 SQLite 事件并在前端实时投影为「消息 → 步骤 → 事件」。 |

### 一句话角色收束

- **外部大模型** = 云端「大脑」（只思考与下达工具指令，摸不到本地硬盘）；
- **Agent Worker（101 实例）** = 无状态「手脚」（替大脑调模型、过贴身护栏、查本地目录，但**绝不碰 SQLite**）；
- **Main 主进程** = 唯一「管家兼账房」（独占读写 SQLite、开轮备料、中转推流、HITL 策略分流与轮后旁路判定）；
- **Vue 渲染页面 + Preload 隔离上下文** = 「点单窗口 + 内嵌白名单安检门」（只管展示、排队与无状态转发）。

### 关键源码相对锚点

- Preload 隔离注入配置：[`window.ts`](../../xxl-ai-desk/src/main/window.ts#L91-L98)
- 对话域 Preload 白名单薄代理：[`chat/preload/index.ts`](../../xxl-ai-desk/src/modules/chat/preload/index.ts#L10-L59)
- 对话发送 IPC 入口：[`chat/main/ipc.ts`](../../xxl-ai-desk/src/modules/chat/main/ipc.ts#L46-L49)
- 主进程开轮备料与终态旁路触发：[`turn.ts`](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L465-L619)
- 主进程 `worker.postMessage` 与事件路由：[`host.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L83-L103)、[`host.ts`](../../xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L251-L254)
- Worker `parentPort` 端口与 40ms 微批冲刷：[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L40-L117)、[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L202-L231)、[`entry.ts`](../../xxl-ai-desk/src/modules/harness/worker/entry.ts#L333-L339)
- 文件读取 vs 终端列目录工具：[`fsRead.ts`](../../xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts#L35-L47)、[`shell.ts`](../../xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L42-L85)
- 摘要与长期记忆事件驱动门控：[`summary.ts`](../../xxl-ai-desk/src/modules/harness/main/session/summary.ts#L122-L172)、[`memory/trigger.ts`](../../xxl-ai-desk/src/modules/harness/main/memory/trigger.ts#L128-L195)
