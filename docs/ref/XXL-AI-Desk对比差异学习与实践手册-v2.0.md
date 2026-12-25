# XXL-AI-Desk 对比差异学习与实践手册（v2.0 · 面向熟悉云版的 Java 工程师）

| 项 | 内容 |
|---|---|
| **文档版本** | `v2.8`（双维对比差异学习 + 功能点显微源码拆解 + Harness 9/9 全组件双边源码深挖 + 云版工具回调/三表演进 + v2.0.1 桌面端亮点、三大收敛对比与知识库 Embedding/OCR 拆解） |
| **编写日期** | `2026-12-07`（`2026-12-10`~`12-11` 增补第四/五章纠偏与 Harness 9/9；`2026-12-15` 增补 `v2.0.0`/`v2.0.1-SNAPSHOT` 桌面端四大亮点、双端三大收敛对比及知识库 Embedding/OCR 拆解） |
| **Desk 适用基线** | `xxl-ai-desk v2.0.1-SNAPSHOT`（已合入 `upstream/master` `c125fa36`，合并提交 `e231a228`，分支 `merge/upstream-1.8.1`） |
| **历史对比基线** | `xxl-ai-desk v1.5.0-SNAPSHOT`（`250813f`）→ `v1.9.1-SNAPSHOT`（`4b8a9ba4`） |
| **云版对标基线** | `xxl-ai-api 2.0.1-SNAPSHOT`（Spring Boot + Spring AI + MyBatis + Redis Stream + Tika） |
| **目标读者** | 熟悉 `xxl-ai` 云版（Java / Spring Boot / `business` 与 `harness` 分层），需要快速吃透 Desk v1.9.1 架构并上手 TypeScript / Electron / Pi 实战的工程师 |
| **配套文档** | [XXL-AI-Desk桌面端近期需求与实现梳理文档-v1.8.1.md](./XXL-AI-Desk桌面端近期需求与实现梳理文档-v1.8.1.md) · [Desk 开发 Skill](../.agents/skills/xxl-ai-desk/SKILL.md) · [仓库开发规范](../AGENTS.md) |

> **双维对比学习法则**：你不需要先花两周从头啃 TypeScript、Vue 3、Electron 教材。你已经拥有最核心的 **AI Agent 平台中台心智模型**。本手册采用双维差异映射法直接建立知识迁移：
> 1. **横向同构映射（云版 Java ↔ Desk v1.9.1 TS）**：把 Spring Boot + Redis Stream + MySQL 1:1 翻译为 Electron 三进程 + `utilityProcess` + SQLite + Pi SDK；
> 2. **纵向演进 Diff（Desk v1.5.0 → Desk v1.9.1）**：不仅看“现在长什么样”，更拆解许雪丽在 82 次重构提交中**为什么要这样改**（目录收敛、Harness 9 组件、三表取代独立 Trace 表、连续重试与 2 分钟超时收口）。

---

## 第一章：全景双维对位——云版（Java）↔ Desk v1.9.1（TS）& v1.5 → v1.9 结构跃迁

### 1.1 运行拓扑的 1:1 同构关系

在云版中，为了不让漫长的 LLM 流式推理阻塞 Web Tomcat 线程，架构被拆分为「Vue 前端 → Spring MVC Controller → Redis Stream 队列 → 异步 Worker（`ChatStreamTool`）」。**Desk 做的是完全同构的事，只是把“跨网络队列调用”换成了“本机操作系统进程间通信（IPC）”**：

```mermaid
flowchart LR
    subgraph Cloud["XXL-AI 云版 (Java / Spring AI)"]
        C_UI["xxl-ai-ui\nVue3 浏览器前端"]
        C_HTTP["Axios + /api\nHTTP / SSE"]
        C_API["xxl-ai-api (business/*)\nController + Service + MySQL"]
        C_MQ["Redis Stream\n任务与结果队列"]
        C_WK["ChatStreamTool\nSpring AI + Skill沙箱 + MCP"]
        C_UI --> C_HTTP --> C_API --> C_MQ --> C_WK
    end

    subgraph Desk["XXL-AI-Desk v1.9.1 (Electron / TS / Pi)"]
        D_UI["Renderer 进程\nVue3 界面 (无 Node / DB 权限)"]
        D_PRE["Preload 白名单桥\nwindow.desk (deskApi.ts)"]
        D_MAIN["Main 主进程\nmodules/*/main + harnessWiring.ts + SQLite"]
        D_PORT["utilityProcess parentPort\nprotocol.ts + event.ts"]
        D_WK["Harness Worker\nPi Agent + 9 组件 + MCP + 沙箱"]
        D_UI --> D_PRE --> D_MAIN --> D_PORT --> D_WK
    end
```

### 1.2 云版（Java）vs Desk v1.9.1（TS）核心组件 1:1 翻译表

读 Desk 源码遇到陌生文件或概念时，直接对照下表翻译为云版 Java 对应物：

| 维度 | XXL-AI 云版（Java 体系） | XXL-AI-Desk v1.9.1（Electron + TS 体系） | 物理落位与关键差异 |
|---|---|---|---|
| **构建与依赖** | `pom.xml` + Maven | `xxl-ai-desk/package.json` + `package-lock.json` + `npm` | 根目录 `AGENTS.md` 强制**版本号写死**（禁止 `^` / `~` / `*`）并同步 lock |
| **编译期检查** | `javac` | `npm run type-check`（`tsc` + `vue-tsc`） | TS 类型仅在编译期检查，运行期擦除为纯 JS；改完契约必跑 `type-check` |
| **数据库与 ORM** | MySQL（`xxl_ai_*`）+ MyBatis `Mapper` + `tables_xxl_ai.sql` | 单文件 SQLite（`better-sqlite3`）+ Drizzle ORM `schema.ts` + `ddl.ts` | 无 XML；SQLite 无增量迁移，启动时经内存库对比 DDL，不兼容则备份旧库重建 |
| **会话三表映射** | `xxl_ai_session` / `xxl_ai_session_message` / `xxl_ai_session_event` | `desk_session` / `desk_message` / `desk_message_event` | 两端模型已完成同构收敛；Desk 在 `metricsService.ts` 实时投影统计至 `desk_session` |
| **记忆表映射** | `xxl_ai_memory` | `desk_memory`（`plugin/memory` 独立子模块） | Desk 一项目一条，全局开关 `desk_setting.memoryEnabled` |
| **IoC 装配机制** | Spring IoC `@Resource` 自动扫包 | **显式组合根手工装配** | `src/main/{ipc,db,i18n,harnessWiring}.ts`、`src/preload/index.ts`、`shell/{router,i18n}/index.ts`，零反射黑魔法 |
| **业务与运行时边界** | `business/{module}` vs `business/harness` | `modules/{domain}` vs `modules/harness`（`main` + `worker`） | 云版用包边界隔离，Desk 直接用**操作系统进程边界 + `harnessWiring.ts` 端口注入**隔离 |
| **接口网关与响应** | `@RestController` + `Response<T>` | `modules/*/main/ipc.ts` + `shared/{contracts,ipc,api}.ts` | 通道命名 `desk:{domain}:{action}`；异常直接 `throw new Error(...)` 经 `ipcError` 透传 |
| **模型与 Agent 内核** | `LlmModelFactory` + Spring AI `ChatClient` | `worker/model/build.ts`（`@earendil-works/pi-ai`）+ `worker/loop/index.ts`（`pi-agent-core`） | Desk 统一走 `openai-completions` 兼容协议，并统一注入 `2min` 默认请求超时 |
| **工具与 MCP** | `@Tool` / `ToolApprovalGuard` / `McpClientTool` | `AgentTool` + `@earendil-works/pi-schema` + `@earendil-works/pi-mcp` | 参数用 TypeBox 声明；`registry.ts` + `toolkit.ts` 统一裁剪输出与 `AbortSignal` 竞速 |
| **权限与隔离** | `XxlRoleEnum` RBAC + `space_id` 租户隔离 | 三档 `ResourcePermission`（`read-only` / `workspace-write` / `full-access`）+ 项目根目录沙箱 | 写入/命令越界经 `hitl.ts` → `InteractionPanel` 内联审批；定时任务 `autonomous` 自动结算 |
| **客户端定时任务** | `schedule`（未对齐前偏云端任务体系） | `modules/schedule`（`croner` + 单链巡检 `inspection.ts` + `keepAwake.ts`） | 每任务一个 `Cron` 实例，`powerSaveBlocker` 阻止空闲睡眠（允许息屏） |

### 1.3 Desk v1.5.0 → v1.9.1 架构跃迁对照表（为什么这样重构）

从 `v1.5.0`（`v1.0` 大纲基线）到 `v1.9.1-SNAPSHOT`，许雪丽对 Desk 进行了脱胎换骨的工程化收口：

| 演进维度 | Desk v1.5.0（旧基线） | Desk v1.9.1（当前最新架构） | 重构背后的工程动机 |
|---|---|---|---|
| **1. 目录组织** | 17 个顶级目录全部平铺在 `src/modules/` 下 | 固定两级：**5 个独立域**（`common/platform/chat/harness/schedule`）+ **4 大分组**（`plugin/appCenter/toolPanel/settings`） | 解决模块膨胀后导航失控与职责混杂，禁止三级嵌套与第 5 个分组 |
| **2. 运行时归属** | Loop 散落在 `modules/agent/`、`chat` 与外围调用中 | 独立为 `modules/harness`，内部强制收口 **9 组件**（`Loop/Content/Session/Tool/Runtime/Model/Memory/Mcp/Skill`） | 被 `chat` 与 `schedule` 共同复用；外部只能经 `@modules/harness` 公共入口驱动 |
| **3. 会话与观测存储** | `desk_session` + `desk_message`（存 Pi 原始 `data` JSON 与 `turn_id`）+ 独立 `desk_llm_trace` 表 | 收敛为 **`Session / Message / Event` 三表**，彻底移除 `desk_llm_trace` | 消除双写不一致与两套前端解析代码；`metricsService.ts` 统一实时投影指标 |
| **4. 步骤与渲染模型** | 聊天时间线与观测「会话消息 / 模型通讯」各自解析消息 JSON | 全局不落库 `Step` 模型（`chat/shared/step.ts` + `turnSteps.ts#buildMessageSteps`）+ 观测收敛双 Tab（**会话信息 / 会话轨迹**） | 唯一事件解析入口；过程正文（`processOnly`）与最终正文严格分层，避免步骤内容漏进正文 |
| **5. 长期记忆** | 寄存在 `desk_project` 表字段与 `plugin/project` 页面 | 拆分为独立子模块 `plugin/memory` + 独立表 `desk_memory` + 全局开关 `memoryEnabled` | 记忆与项目配置解耦，支持按项目集中检索、编辑与全局启停 |
| **6. 会话与 HITL 属性** | `permissionMode` / `humanMode` / `loopMode`；`PermissionPanel` / `ChoicePanel`（终态 `submitted/denied/auto`） | 规范为 **`resourcePermission` / `collaborationMode` / `runMode`**；面板重构为 **`ApprovalPanel` / `QuestionPanel`**（终态 `answered/allowed/declined/autonomous/cancelled`） | 对齐云本双端语义；隐藏输入框人机切换，手动默认 `ask-user`、定时固定 `autonomous` |
| **7. 可靠性与超时** | 累计 5 次异常判定；依赖 SDK 默认超时 | **连续 5 次**失败（间隔 3s）+ 下发 **`retry` 过程事件**；Pi 请求统一 **`2min` 默认超时**；`Worker` 移除 `general.ts` 工具组 | 避免偶发波动累计误杀长会话；防止重试备注污染助手正文；消灭 10 分钟无响应卡死 |
| **8. 生产力与文件闭环** | `apps/note` 初版、`apps/toolbox` 尚未存在、输入框仅简单关联路径 | 落地 **`apps/toolbox`**（6 款本地工具）、`apps/note`（MarkText 主题 + 前进/后退）、**会话发送队列**、`FileCard.vue` 上传至 `<project>/tmp` 与预览/另存为下载 | 让桌面端真正具备“本地工作台 + 安全文件交付 + 不等待队列输入”的完整体验 |

---

## 第二章：Java 工程师最小够用语法急救包（高频 20% 语法）

本章保留自包含的最小语法对照，覆盖阅读和改造 Desk 源码 **90% 以上**所需的语法特性。

### 2.1 TypeScript 类型系统（对比 Java 17/21）

1. **`interface` / `type` 与 Java `record` / `interface`**
   - TS 采用**结构化类型（Duck Typing）**：只要对象字段形状一致即视为兼容，无需显式写 `implements`。
   - 跨进程 DTO（如 `shared/contracts.ts`）只能写纯数据结构接口，**禁止放方法、类实例、`Error` 或 Vue 响应式代理**（Electron IPC 使用结构化克隆算法，含 `Proxy` 或不可克隆对象会直接抛出 `An object could not be cloned`）。
2. **判别联合（相当于 Java 21 `sealed interface` + `switch` 模式匹配）**
   - Desk 的流式事件与交互协议大量使用字面量 `type` / `status` 字段做编译期收窄。例如 `xxl-ai-desk/src/modules/harness/shared/event.ts` 中的 `HostEvent`：
   ```ts
   export type HostEvent =
     | { type: 'delta'; text: string }
     | { type: 'thinking'; text: string }
     | { type: 'tool_start'; toolCallId: string; toolName: string; toolSource: ToolSource; toolLabel?: string; args: unknown }
     | { type: 'tool_end'; toolCallId: string; toolName: string; isError: boolean; result?: string; details?: unknown; durationMs?: number }
     | { type: 'retry'; message: string }
     | { type: 'done' }
     | { type: 'error'; message: string }
   ```
   - 在 `switch (event.type)` 的 `case 'retry':` 分支内，TS 自动推导 `event.message` 可用；在 `case 'done':` 中访问 `event.text` 会直接编译报错。
3. **四个最常用工具类型与 `as const`**
   - `Partial<ProviderDTO>`：把全部属性变为可选（用于更新入参 `save(dto: Partial<ProviderDTO>)`）。
   - `Record<string, string>`：等价于 Java `Map<String, String>`（可直接 `JSON.stringify`）。
   - `Omit<T, K>` / `Pick<T, K>`：剔除或挑选字段派生新类型。
   - `as const`：把数组/对象字面量冻结为只读常量（如 `STEP_KINDS = [...] as const`，再通过 `type StepKind = (typeof STEP_KINDS)[number]` 派生联合类型）。

### 2.2 Node.js 异步与事件循环（对比 Java 线程池 / `CompletableFuture`）

1. **为什么 Node 单线程能抗高并发 I/O，却仍要把 Pi 放进 `utilityProcess`？**
   - Node.js 主线程类似 Netty EventLoop：异步文件/网络 I/O 不占线程，但 CPU 密集计算、JSON 大对象序列化、长正则扫描或 `stdio` MCP 子进程调度会阻塞事件循环导致界面卡顿。
   - 因此 Desk 把快速同步 SQLite 读写留在 `Main`，把长流式 LLM 请求、工具沙箱执行与 MCP 连接全扔进独立进程 `utilityProcess`（`Harness Worker`）。
2. **`Promise<T>` + `async/await` + `Promise.race`**
   - `Promise<T>` 对应 Java `CompletableFuture<T>`，`await` 暂停当前协程等待结果而不阻塞线程。
   - **必读样本**（`xxl-ai-desk/src/modules/harness/worker/mcp/runtime.ts#withinBudget`，仅 10 行）：
   ```ts
   function withinBudget<T>(task: Promise<T>, budgetMs: number): Promise<T | null> {
     let timer: ReturnType<typeof setTimeout> | undefined
     const timeout = new Promise<null>((resolve) => {
       timer = setTimeout(() => resolve(null), budgetMs)
     })
     return Promise.race([task, timeout]).finally(() => {
       if (timer) clearTimeout(timer)
     })
   }
   ```
   - 这 10 行实现了 **2000ms（`MCP_DISCOVERY_BUDGET`）MCP 冷启动不阻塞首字响应**：`Promise.race` 谁先完成取谁，超时返回 `null` 先让模型开跑，后台 `late` Promise 完成后再追加工具。
3. **`AbortSignal`**：对应 Java 的协作式 `Thread.isInterrupted()`，用户点击停止按钮或任务超时时，`registry.ts#raceAbort` 会让工具执行立即与 `signal` 竞速中止。

### 2.3 Vue 3 `<script setup>` + Pinia 最小心智模型

把 `.vue` 单文件组件（SFC）类比为自带视图模板的 UI Bean：`<script setup lang="ts">` 写状态与逻辑，`<template>` 写指令绑定（`v-if` / `v-for` / `@click` / `:prop`），`<style scoped lang="scss">` 写局部样式。只记 **5 个核心原语**：
1. `ref<T>(init)`：响应式包装盒（类似 `AtomicReference`），TS 代码里读写必须用 `.value`，模板里自动解包。
2. `computed(() => ...)`：只读派生计算属性，依赖不变时自动缓存。
3. `watch(source, cb)`：监听响应式状态变化执行副作用（如切换路由/会话时重载数据）。
4. `defineProps` / `defineEmits` / `defineModel`：声明组件入参、回调事件与双向绑定。
5. **Pinia（`defineStore`）**：前端全局状态单例（如 `useChatStore` / `useProviderStore`），统一封装「调用 `api.*` + 维护 `ref` 列表」。

### 2.4 Electron 三进程通信两板斧

牢记两条物理红线：**Renderer 禁止 import `fs` / `better-sqlite3`；Worker 禁止访问 `getDb()` 与系统弹窗**：
1. **请求-响应（类比 Feign RPC）**：
   Renderer 调 `api.provider.list()`（`common/renderer/api`） → Preload 调 `ipcRenderer.invoke('desk:provider:list')` → Main `ipc.handle('desk:provider:list', ...)` 查 SQLite 返回 DTO。
2. **双向异步事件流（类比 SSE + 消息总线）**：
   Main 向 Worker 发 `worker.postMessage(...)` → Worker 经 `process.parentPort.postMessage(...)` 回传 `HostEvent` / 交互请求 → Main 经 `ipc.send('desk:chat:event', ...)`（`webContents.send`）推送给 Renderer 监听回调。

---

## 第三章：显微级实战对比——以「模型供应商保存 + 拉取远程模型」贯穿全栈逐层拆解

前两章建立了宏观映射与语法底盘，本章挑一个云版与 Desk **业务语义 100% 相同** 的具体功能点——**「模型供应商配置保存与拉取远端 `/models`」**，把两边的真实源码从数据库一直拆到前端 Store 与运行时缓存，演示如何用“显微镜”做逐层差异对比。

### 3.1 六个垂直切面的源码级并排对比

#### 切面 1：表结构设计（关系拆分多租户 vs 单表 JSON 内嵌）

- **云版（`doc/db/tables_xxl_ai.sql`：`xxl_ai_supplier` + `xxl_ai_supplier_model` 两表）**：
  - 服务端面向多空间并发，`xxl_ai_supplier` 带 `space_id` 隔离租户，并用 `xxl_ai_supplier_model`（外键 `supplier_id`）把模型拆成独立行，区分 `type`（`0-对话 / 1-嵌入 / 2-通用 / 3-文生图`）、`context_window` 与 `status`。
- **Desk（`xxl-ai-desk/src/modules/settings/provider/main/schema.ts`：`desk_provider` 单表）**：
  - 本地单机无多租户，`space_id` 不存在；模型列表直接作为 JSON 数组内嵌在 `desk_provider.models` 文本列中，靠 `sort` 控制展示顺序：
  ```ts
  // xxl-ai-desk/src/modules/settings/provider/main/schema.ts
  export const providerTable = sqliteTable('desk_provider', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    baseUrl: text('base_url').notNull().default(''),
    apiKey: text('api_key').notNull().default(''),     /* UTF-8 -> base64 编码 */
    headers: text('headers').notNull().default('{}'),  /* 自定义请求头 JSON */
    models: text('models').notNull().default('[]'),    /* [{ id, contextWindow, type }] JSON */
    enabled: integer('enabled').notNull().default(1),
    sort: integer('sort').notNull().default(0),
    addTime: text('add_time').notNull().default(''),
    updateTime: text('update_time').notNull().default('')
  })
  ```
- **差异本质**：云版需要按模型粒度单独启停、被知识库嵌入或 Agent 单独关联 `modelId`，拆表更利检索；Desk 供应商数通常 ≤ 10 家，单表内嵌 JSON 省去 Join，读取整表仅一次 SQLite 查询。

#### 切面 2：入口与安全边界（HTTP Controller + RBAC vs IPC 白名单三段式）

- **云版（`xxl-ai-api/.../business/supplier/controller/SupplierController.java`）**：
  - 走 HTTP RPC，依赖 `@XxlSso(permission = "supplier:default")` 做登录/权限校验，再调 `spaceService.checkSpace(request, spaceId)` 校验空间归属，返回统一 `Response<T>`。
- **Desk（IPC 三段式：`shared/ipc.ts` → `main/ipc.ts` → `preload/index.ts`）**：
  - 无网络鉴权与多空间检查，安全边界改为 **Electron `contextBridge` 白名单**，只暴露 4 个固定通道：
  ```ts
  // provider/main/ipc.ts（主进程注册，只做转发）
  export function registerProviderIpc(ipc: IpcContext): void {
    ipc.handle(PROVIDER_IPC.list, () => listProviders())
    ipc.handle(PROVIDER_IPC.save, (_event, dto) => saveProvider(dto))
    ipc.handle(PROVIDER_IPC.remove, (_event, id: number) => deleteProvider(id))
    ipc.handle(PROVIDER_IPC.remoteModels, (_event, input) => fetchRemoteModels(input))
  }

  // provider/preload/index.ts（渲染层唯一允许调用的桥）
  export const providerApi: ProviderApi = {
    list: () => ipcRenderer.invoke(PROVIDER_IPC.list),
    save: (dto) => ipcRenderer.invoke(PROVIDER_IPC.save, dto),
    remove: (id: number) => ipcRenderer.invoke(PROVIDER_IPC.remove, id),
    remoteModels: (input) => ipcRenderer.invoke(PROVIDER_IPC.remoteModels, input)
  }
  ```

#### 切面 3：核心 Service 校验与落库（MyBatis Adaptor vs Drizzle 归一化）

- **云版（`SupplierServiceImpl.java`）**：
  - `insert` / `update` 经 `SupplierAdaptor.adapt(dto)` 转换实体，校验名称非空与 `headers` 是否合法 JSON 对象后写库；模型增删改由独立的 `SupplierModelService` 维护。
- **Desk（`provider/main/providerService.ts#saveProvider`）**：
  - 因为模型内嵌在 `models` JSON 中，写库前必须在 `saveProvider` 里做严格归一化：
    1. **密钥保护**：传入 `apiKey` 时经 `securityService.ts#encryptSecret`（Base64 编码）入库；未传 `apiKey` 字段时沿用数据库原值（避免前端编辑其他字段时意外清空密钥）。
    2. **模型防呆（重要！）**：`normalizeModel` **只接受 `{ id, contextWindow, type }` 对象格式**，旧版遗留的纯字符串数组（如 `["glm-5.3"]`）会被静默过滤掉，窗口非法回退 `1_000_000`，类型非法回退 `'general'`。
    3. **单事务/单条写入**：通过 Drizzle `db.update(...).set(record)` 或 `db.insert(...).values(record).returning({ id }).get()` 完成，返回已解码的 `ProviderDTO`。

#### 切面 4：外部 HTTP `/models` 探测（`harness/model/SupplierApiTool` vs `providerService#fetchRemoteModels`）

- **云版（`xxl-ai-api/.../business/harness/model/SupplierApiTool.java` + `SupplierServiceImpl.java#loadRemoteModels`）**：
  - 为了遵守云版“外部模型 HTTP 交互收口在 `harness`”，`SupplierServiceImpl` 把探测委托给 `harness` 层的 `SupplierApiTool`：使用 JDK `HttpClient`（建连 5s、单请求 8s 超时），解析标准 OpenAI `data[].id`，且 `testConnect` 在 `/models` 失败时还会回退探测 `POST /chat/completions`；拿到列表后对比 `supplierModelMapper.listBySupplier(supplierId)` 标记 `imported`。
- **Desk（`provider/main/providerService.ts#fetchRemoteModels`）**：
  - 因为只是管理页拉取模型列表、不涉及 Agent 对话 Loop，Desk 直接放在 `settings/provider/main` 中用主进程 `requestWithTimeout` 发起（不在 `harness` 里增加配置管理接口）：
    - 支持草稿态直传表单 `baseUrl/apiKey/headers`，也支持只传 `id` 由主进程查库解密密钥后代发（避免渲染层拿明文发外部请求）；
    - 统一覆盖请求头 `'User-Agent': USER_AGENT`；
    - 除解析 OpenAI `data[].id` 外，额外兼容本地 Ollama `/api/tags` 返回的 `models[].name / model` 字段。

#### 切面 5：前端状态与级联回落（Axios 表单刷新 vs Pinia Store 联动设置）

- **云版（`xxl-ai-ui`）**：保存供应商后刷新表格分页即可；会话选择模型时由后端实时查可用列表。
- **Desk（`provider/renderer/store.ts#useProviderStore`）**：
  - 保存或删除供应商后，除了刷新 `providers.value`，还会立即执行 `ensureSessionTarget()`：若当前新建会话默认选中的供应商被停用或模型被移除，自动调用 `settings.saveSessionDefaults` 回落到 `sessionProviders` 中的首个可用对话/通用模型，防止新建会话页出现无效默认选项。

#### 切面 6：配置变更后如何让 Agent 运行时生效（双端异曲同工的“配置指纹”）

| 维度 | 云版（`LlmModelFactory.java`） | Desk（`harness/main/loop/turn.ts` + `worker/session/runtime.ts`） |
|---|---|---|
| **存储与缓存** | 本地 LRU 缓存 `chatModelCache`（上限 `1000`、写后 `5min` 过期），Key 为 `supplierId:modelId:sessionId` | Worker 内存按 `sessionId` 缓存 Pi `Agent` 实例 |
| **变更感知** | 每次取模型时计算 `configFingerprint(SupplierRuntime)`，指纹不同则重建 `OpenAiChatModel` 覆盖缓存 | `turn.ts` 每次运行前用 `createHash('sha1')` 计算 `runtimeFingerprint`（涵盖 `provider`、`modelId`、`agent`、`skill`、`mcp`、`memory` 等）；Worker `acquireAgent` 对比指纹不一致即重建 `Agent` |
| **核心共通点** | 配置模块（`SupplierServiceImpl` / `providerService`）**完全不需要主动调用运行时清除缓存**，彻底消灭“修改配置漏清缓存”的经典 Bug | 同样零缓存清理样板代码，只是 Desk 把指纹扩大到了整套 Agent 运行上下文 |

---

### 3.2 举一反三：任意 Desk 功能点「5 步显微对比法」

用同样的方法拆解 Desk 的任何其它模块（如 MCP、SKILL、长期记忆、文件上传、定时任务），按以下 5 步走一遍即可彻底吃透：

1. **找入口与前端状态**：从 `src/renderer/src/shell/router/index.ts` 找到页面 `.vue`，顺藤摸瓜看同域 `renderer/store.ts` 调了哪些 `api.{domain}.*`。
2. **查跨进程契约**：打开 `modules/{domain}/shared/{contracts,ipc,api}.ts`，先看 DTO 字段与通道 `desk:{domain}:*`，这一步等价于看云版的 `Controller` 入参/出参 DTO。
3. **追主进程真实逻辑**：打开 `modules/{domain}/main/{schema,ddl,service,ipc}.ts`，重点对照「单表 JSON 内嵌 vs 云版多表拆分」「SQLite 事务与手工级联 vs MySQL」。
4. **若涉及 AI 运行，追进 Harness 边界**：看 `src/main/harnessWiring.ts` 把该模块的哪个快照方法注入进了 `HarnessDataSource` / `HarnessSessionStore`，再看 `harness/worker/` 对应组件如何消费。
5. **对照云版同名模块问三个“为什么不同”**：
   - *数据边界*：为什么 Desk 放单表 JSON / 本地文件，而云版要建独立表或走 Redis/Milvus？
   - *进程边界*：为什么这段逻辑放 `main` 而不是 `worker`（或放 `renderer` 而不放 `main`）？
   - *安全与失败边界*：在云版靠 `@XxlSso` 和 `space_id` 兜底，在 Desk 靠什么兜底（路径沙箱 `guardPath` / Preload 白名单 / SQLite 启动备份重建）？

---

## 第四章：核心深挖一——Harness 9 组件双边源码对标与三进程桥接

### 4.1 云版 `api/business/harness`（Java）vs Desk `modules/harness`（TS）9 组件全景索引

`v1.8.0` 起，Desk 与云版强制按**固定 9 个核心组件**收口（Desk 严格禁止新增第 10 个业务组件；云版在此之外额外承载服务端特有的 `rag`、`eval`、`workflow` 与 `SubAgentTool`）：

| 组件 | 云版 `xxl-ai-api/.../api/business/harness/`（Java） | Desk `xxl-ai-desk/src/modules/harness/`（TS） | 核心职责与双端差异 |
|---|---|---|---|
| **1. Loop** | `loop/ChatStreamTool.java`<br>`loop/ChatStreamEventEnum.java` | `main/loop/turn.ts`<br>`worker/loop/{index,message,retry}.ts` | **一轮对话唯一入口**：云版经 Redis Stream 驱动循环；Desk 在 Main 编排入库与收尾，在 Worker 执行 `agent.prompt` 与连续 5 次重试 |
| **2. Content** | `content/ContentTool.java`<br>`content/ChatContextWindowTool.java`<br>`content/PromptVariableTool.java` | `main/content/{prompt,serialize}.ts`<br>`shared/content/history.ts`<br>`worker/content/token.ts` | **提示词与上下文裁剪**：Desk `buildSystemPrompt(SystemPromptSources)` 单一数据源组装 **9 段**系统提示；`stripUnpairedToolCalls` 清理崩溃残留的悬空工具调用 |
| **3. Session** | `session/SessionStateTool.java`<br>`session/SessionEventTool.java`<br>`session/SessionResultTool.java` | `main/session/{status,summary}.ts`<br>`worker/session/{runtime,summary}.ts` | **状态机与会话摘要**：Desk 在 `worker/session/runtime.ts` 按 `runtimeFingerprint` 缓存/重建 Pi `Agent` 实例；摘要≥80% 上下文或≥20 轮触发定长 2000 字符压缩 |
| **4. Tool** | 上游原版：`tool/{ToolAssemblyTool,ToolTraceCallback,ToolBinding,ToolCallEvent,ToolCallListener}.java`<br>本分支扩展：`tool/{ObservableToolCallback,ToolApprovalGuard,AskUserTool}.java` | `worker/tool/{assemble,registry,toolkit}.ts`<br>`worker/tool/{fs,fsRead,fsWrite,shell,shellPolicy,interaction}.ts`<br>`worker/tool/browser/tools.ts` | **工具装配与执行守卫**：云版上游仅用 `ToolTraceCallback` 旁路埋点（本分支扩为带守卫与截断的 `ObservableToolCallback`）；Desk 收敛为 `fs / shell / browser / interaction`（+ 恒启用的 `skill`），统一 `raceAbort` 与 `clipToolResult` |
| **5. Runtime** | `runtime/RuntimePathTool.java`<br>`runtime/RuntimeToolFactory.java`<br>`runtime/SkillShellTracker.java` | `main/runtime/{host,interaction,interactionPolicy}.ts`<br>`worker/runtime/{hitl,sandbox,index}.ts` | **进程托管、HITL 与路径沙箱**：云版管理服务端沙箱目录；Desk 托管 `utilityProcess`、合并路径审批与无人值守策略 `resolveUnattendedInteraction` |
| **6. Model** | `model/LlmModelFactory.java`<br>`model/LlmChatTool.java`<br>`model/ModelStepListener.java`<br>`model/SupplierApiTool.java` | `main/model/target.ts`<br>`worker/model/{build,invoke}.ts`<br>`shared/provider.ts` | **模型构建与超时治理**：云版覆盖为建连 `1min` / 空闲读 `5min` / 总调用 `10min`；Desk `build.ts#withDefaultTimeout` 覆盖 Pi/OpenAI SDK 默认 10min 为统一 `2min` |
| **7. Memory** | `memory/MemoryTool.java`<br>`memory/MemoryArchiveTool.java` | `main/memory/trigger.ts`<br>`worker/memory/generate.ts` | **长期记忆异步生成**：云版用守护线程 + Redis 分布式锁按 `Agent × visitor` 归档；Desk 对话结束后按项目维度 + 5min 保鲜间隔异步提炼 |
| **8. Mcp** | `mcp/McpClientTool.java`<br>`mcp/McpToolFactory.java` | `main/mcp/index.ts`<br>`worker/mcp/{convert,naming,runtime}.ts` | **外部 MCP 连接与工具转换**：Desk 复用 `@earendil-works/pi-mcp`，按指纹缓存连接，2s 预算内等待，超时后台迟到追加，命名统一 `mcp_{服务}_{工具}` |
| **9. Skill** | `skill/SkillPathTool.java`<br>`skill/SkillSyncTool.java`<br>`skill/SkillToolFactory.java` | `main/skill/index.ts`<br>`worker/skill/tool.ts` | **按需技能加载**：云版需定时把 DB 技能文件物化到磁盘共享目录；Desk 直接以本地 `{dataDir}/skills` 为真相源，由 `read_skill` 按需读取 |
| *云版扩展域* | `rag/*`、`eval/*`、`workflow/*`、`loop/SubAgentTool.java`、`loop/TraceCollector.java` | *无对应域（有意保持 KISS）* | Desk 本地工作台不做向量库 RAG/工作流 DAG/评测实验；Trace 采样已合并进 `desk_message_event` |

---

### 4.2 先建心智图再拆源码：9 组件 3 组分层、时间轴与 4 问拆解法

> **为什么不再平铺 1~9 字典**：直接按顺序堆叠 9 个组件的名词与常量，容易在交叉引用中迷失方向。先用 **3 组分层** 压缩心智负担，再用一条 **“发一句话”时间轴** 把 9 个组件串成调用链，最后才下沉到单组件源码切片。

#### 4.2.1 降维：把 9 个组件压成 3 组

这 9 个组件并非平级平行关系，而是**「主干 3 个 + 底座 2 个 + 外挂 4 个」**：

| 分组 | 包含组件 | 一句话角色（人话版） | 对应 Java 心智模型 |
|---|---|---|---|
| **① 主干控制层（骨架）** | `Loop`、`Content`、`Session` | **`Loop`** 是总指挥；**`Content`** 拼发给模型的原料（提示词 + 历史）；**`Session`** 管状态、缓存 Agent、长对话压缩 | 核心 `Orchestrator` + `PromptBuilder` + `SessionManager` |
| **② 底座安保层（运行环境）** | `Model`、`Runtime` | **`Model`** 是连大模型的 HTTP 客户端工厂；**`Runtime`** 管子进程启停、文件沙箱门禁、人工审批弹窗桥 | `ChatModelFactory` + 进程/沙箱/审批基础设施 |
| **③ 能力外挂层（插件）** | `Tool`、`Mcp`、`Skill`、`Memory` | **`Tool`** 内置手脚（读文件/跑命令/浏览器）；**`Mcp`** 外接手脚；**`Skill`** 按需翻的操作手册；**`Memory`** 跨会话长期小本本 | 4 类可插拔扩展能力（全部挂载到主干上） |

#### 4.2.2 串联：用“发一句话”的 3 阶段时间轴看 9 组件接力

假设在 Desk 输入：**“帮我读一下 README.md，再查下天气”**。对照源码 [turn.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L315-L475) 与 [worker/loop/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L75-L150)，9 个组件严格按 **3 个阶段**依次上场：

- **阶段 A：Main 主进程「备菜」（[turn.ts#L315-L435](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L315-L435)）**
  1. **`Loop`**（`runTurn`）接单，先调 `store.beginTurn` 把用户提问写入 SQLite（防崩溃丢问题）。
  2. **`Session`**（`setSessionStatus`）把会话状态改成 `running`。
  3. **`Model`**（`resolveRuntimeTarget`）校验会话绑定的供应商/模型配置是否仍可用。
  4. **`Skill` + `Mcp` + `Memory` + `Session`（摘要）**：各自从数据源捞出本轮要带上的配置快照（技能清单、MCP 配置、长期记忆文本、历史压缩摘要）。
  5. **`Content`**（`buildSystemPrompt` + `buildHistory`）：把上述材料拼成 `systemPrompt` 与裁剪后的历史 `messages`；`Loop` 顺手给全部配置算一个 SHA-1 指纹 `runtimeFingerprint`。
  6. **`Runtime`**（[host.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts) 的 `runTurnRuntime`）：把整包 `RunAgentInput` 跨进程发送给 Worker。
- **阶段 B：Worker 进程「下锅执行」（[worker/loop/index.ts#L75-L150](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L75-L150)）**
  7. **`Session`**（`acquireAgent`）：拿指纹比对缓存——配置未变直接复用内存 Pi `Agent`；变动则重建：
     - **`Model`**（[build.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts)）构建流式请求客户端；
     - **`Tool` + `Skill`**（`assembleBuiltinTools`）装配文件/终端/浏览器工具与 `read_skill`；
     - **`Mcp`**（`assembleMcpTools`）按 2 秒预算连接外部 MCP，超时先开跑、连上后 `late` 迟到追加。
  8. **`Loop`** 启动 `agent.prompt()` 进入「模型思考 → 调工具 → 结果回填模型 → 再思考」循环（连续报错最多重试 5 次）：
     - 调文件/命令工具时必须经过 **`Runtime`** 路径沙箱（[sandbox.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts)）；越界操作经 **`Runtime`** 的 [hitl.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts) ↔ [interaction.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts) 挂起等待人工审批；
     - 流式增量在 Worker 按 40ms 合批回传 Main，Main 一面推送 UI，一面每 3 秒节流写一次草稿进 SQLite。
- **阶段 C：Main 主进程「收尾善后」（[turn.ts#L461-L475](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L461-L475)）**
  9. **`Loop`** 将本轮完整消息快照覆盖落库（`replaceTurnMessages`），**`Session`** 将会话状态结算为 `completed`。
  10. 后台异步触发两件不阻塞界面的善后任务：**`Session`** 判断是否触发摘要压缩（`maybeCompressSession`），**`Memory`** 判断是否触发长期记忆提炼（`maybeGenerateMemory`）。

#### 4.2.3 单组件统一「4 问拆解法」与 3 轮阅读顺序

吃透主线后再细读单个组件，统一按以下 **4 个问题** 切入，不要上来先背常量名：

1. **时间轴定位与输入/输出**：它在阶段 A/B/C 的哪一步出场？上游喂给它什么，它向下游产出什么？
2. **Main / Worker 进程红线（Desk 专属）**：遵守唯一铁律——**`main/` 只碰数据库、拼快照、推 UI；`worker/` 只干重活（连大模型、跑工具、连 MCP、管沙箱），绝对不碰 SQLite**。
3. **双端差异的根本前提**：几乎所有 Java ↔ TS 分叉都源自运行环境前提不同——**云版**是「多租户 + 多节点集群 + 公网匿名访客 + Redis/MySQL」，因此被迫引入 Redis Stream（`Loop`）、分布式锁轮询（`Memory`）、DB 物化同步（`Skill`）、零信任硬拒（`Tool`/`Runtime`）；**Desk** 是「单机单人 + 三进程 + 无 Redis + 本地工作区」，因此收敛为 IPC、内存 Set、本地直读、越界弹窗问主人。
4. **3 轮渐进阅读顺序**：
   - **第 1 轮（主干）**：`Loop` + `Content`（先跑通阶段 A/B/C 主链路）；
   - **第 2 轮（模型与状态）**：`Model` + `Session`（看指纹缓存、超时治理、状态机与三表落库）；
   - **第 3 轮（安全与插件）**：`Tool + Runtime` 捆绑看（沙箱与 HITL 不可分），最后把 `Skill`、`Mcp`、`Memory` 当独立插件逐个看。

> **拆解方法 Trade-off**：用「3 组分层 + 1 条时间轴」先建心智图能避免掉进交叉引用泥潭；代价是第一遍会暂时忽略边界防错细节（如悬空 `toolCall` 清理 `stripUnpairedToolCalls`、中止竞态 `abortedSessions`、SQL 注释剥离等），这些必须等主线通顺后回到 `4.10` 速查卡与具体源码中补齐。

---

### 4.3 深度示范：`Loop` 组件代码级 6 刀对标（含「为什么叫 Loop」与 HITL 线程占用辨析）

#### 4.3.1 概念澄清：为什么叫 `Loop`？里外两层 `Loop` 是怎么回事？

- **为什么叫 `Loop`（Agent Loop）**：普通大模型问答是“单程直线”（`提问 → 调 1 次模型 → 结束`）；而智能体是“多步闭环”（`输入上下文 → 模型思考 → 发起工具调用 → 执行工具 → 工具结果塞回上下文 → 再次调模型 → ……`），直到模型不再调工具（`stopReason = 'stop'`）或被终止/失败才跳出循环。呼应第五章的 **`turns: 1` 与 `steps: 2`**：1 次用户提问（Turn）内部，Agent Loop 转了 2 圈（Step 1 决定读文件 → 执行工具 → Step 2 输出总结）。整个目录叫 `harness`（智能体“缰绳/挽具”），其余 8 个组件在准备原料、手脚、沙箱与状态，**`Loop` 就是驱动它们运转的主引擎**。
- **容易混淆的点——XXL-AI 的「里外两层 Loop」**：直接搜源码会发现 `loop/` 里的 `while (true)` 并不手动解析 `tool_calls`，因为循环被拆成了职责清晰的两层（另注：云版 [ChatStreamTool.java#L564](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L564) 的 `consumeLoop` 是拉取 Redis 任务队列的线程循环，属于服务端基础设施，而非 Agent Loop）：

| 层级 | 谁来执行 | 实际在循环什么 |
|---|---|---|
| **内层 Loop（模型 ↔ 工具循环）** | 托管给底层框架：<br>- 云版：Spring AI `ChatClient`（经 [LlmChatTool.java#L209-L250](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L209-L250)）<br>- Desk：Pi 框架 `agent.prompt()`（[worker/loop/index.ts#L278](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L278)） | 模型输出 `tool_call` → 执行工具 → 将 `tool_result` 回填消息列表 → 再次请求模型，直到产出最终文本 |
| **外层 Loop（工程护栏循环）** | XXL-AI 自研 `while (true)`：<br>- 云版：[ChatStreamTool.java#L747-L775](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L747-L775)<br>- Desk：[worker/loop/index.ts#L264-L362](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L264-L362) | 处理框架不管的工程问题：**输出长度截断自动续写（Desk `length`）、连续 5 次异常重试、用户中止检查、快照落库与状态结算** |

> **两层设计 Trade-off**：内层托管免去了手写各家供应商 `tool_calls` 流式协议解析的复杂度；代价是每一步观测与请求抓取受限于框架钩子——云版上游原版靠 `ToolTraceCallback` + `ModelStepListener` 插探针（本分支扩展为 `ObservableToolCallback`），Desk 则通过 `agent.subscribe` 与自定义 `streamFn`（[worker/loop/index.ts#L108-L132](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L108-L132)）拦截发包来采集 `requestTrace`。

#### 4.3.2 源码 6 刀逐行对标

对照对象：**云版 Java** [ChatStreamTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java)（1699 行单文件大总管）vs **Desk TS** [turn.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts) + [host.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts) + [entry.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/entry.ts) + [worker/loop/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts) + [retry.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/retry.ts)。

##### 刀 1：接单与异步解耦（Redis 队列 + 双线程池 vs IPC + 单 Worker 事件循环）

| 切面 | 云版 Java（`ChatStreamTool.java`） | Desk TS（`turn.ts` + `host.ts` + `entry.ts`） |
|---|---|---|
| **接单入口** | `submit()`（[L329](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L329)）向 Redis Stream `xxl:ai:chat:tasks` 执行 `XADD`；`open(msgId, lastEventId)`（[L344](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L344)）返回 `SseEmitter` | `runTurn()`（[turn.ts#L139](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L139)）先 `isTurnRunning(sessionId)` 防重，再 `store.beginTurn(...)` 写用户提问，装配 `RunAgentInput` 调用 `runTurnRuntime(...)` |
| **并发模型** | **两套线程池**：① `workerCount` 个守护线程在 `consumeLoop` 竞争消费（[L227](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L227)）；② `sseExecutor`（`queueCapacity=0`）阻塞 `XREAD` 结果流并推 SSE（[L275](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L275)） | **单常驻子进程**：`host.ts` 懒启动唯一 `utilityProcess`（[L87](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L87)），`proc.postMessage({ type: 'run', input })` 下发任务；Worker 依靠 Event Loop 并发跑多个不同会话 |
| **Java 视角翻译** | 经典“生产者-MQ-消费者 + 独立推流线程池”，解耦 Tomcat 与长耗时 LLM 请求 | 砍掉 MQ 与线程池，只保留 **Main（DB/UI）→ Pipe → Worker（AI/工具）** |

##### 刀 2：流式吐字与防崩保底（3000ms 草稿双端对齐，传输层策略分叉）

- **云版 Java**（[ChatStreamTool.java#L674-L682](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L674-L682)）：`onContent` 一边调用 `appendResult` 写 Redis 结果流供 `streamResult`（[L1040](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L1040)）按 `lastEventId` 断线续传并定期发 `PING` 保活，一边通过 `snapshotIfDue`（`SNAPSHOT_INTERVAL_MILLIS = 3000`）节流写 MySQL 快照。
- **Desk TS**（[entry.ts#L46-L117](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/entry.ts#L46-L117) + [turn.ts#L218-L250](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L218-L250)）：
  - Worker 侧用 `COALESCE_MS = 40` 把高频 `delta / thinking` token 合批后再 `postMessage`，遇到 `tool_start / checkpoint / done` 前先 `flushDelta` 严格保序，防止高频 IPC 打卡 Electron 主进程；
  - Main 侧收到 `delta` 立即推渲染层，并按 `DRAFT_PERSIST_INTERVAL = 3000` 节流写 SQLite 草稿，同时在每次模型消息结束触发 `checkpoint` 时立刻 `replaceTurnMessages` 落库。

##### 刀 3：执行「模型 ↔ 工具」引擎（无状态重装 vs 指纹缓存 Pi `Agent`）

- **云版 Java**（[ChatStreamTool.java#L1179-L1267](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L1179-L1267)）：`llmChat()` 每次任务消费都重新查 Agent/供应商、加载历史、拼 `systemPrompt`、装配 `tools` 与 RAG，最后交 `llmChatTool.chat(...)` 无状态执行，不在内存长驻会话 `Agent` 对象。
- **Desk TS**（[turn.ts#L379-L395](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L379-L395) + [worker/loop/index.ts#L75-L259](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L75-L259)）：Main 对供应商/模型/指令/记忆/摘要/SKILL/MCP/权限/工具开关计算 SHA-1 `runtimeFingerprint`；Worker 调 `getAgent(options)` 按指纹命中缓存或重建 Pi `Agent`，再调 `applyRunMessages` 灌入最新历史并经 `agent.subscribe` 转发流式与步骤事件。

##### 刀 4：连续 5 次重试（双端参数相同，但循环体语义关键分叉）

两边均配置 **`MAX_CONSECUTIVE_FAILURES = 5`**（首次 + 最多 4 次重试）与 **3 秒退避**，且重试提示均写入独立 `retry` 事件、不污染助手最终正文，但核心机制截然不同：

```java
// 云版 Java（ChatStreamTool.java L747-L775）：整轮回滚重来 + Thread.sleep 阻塞当前线程
while (true) {
    int attemptStart = replyText.length();
    try {
        chatText = llmChat(...);
        failure = null; break;
    } catch (Throwable e) {
        failures++;
        replyText.setLength(attemptStart); // 回滚本次失败正文
        closeFailedAttempt(...);           // 收尾事件并杀工具进程
        if (context.cancelled().get() || failures >= MAX_CONSECUTIVE_FAILURES) break;
        appendRetryNotice(...);
        Thread.sleep(RETRY_DELAY_MILLIS);  // 3000ms
    }
}
```

```ts
// Desk TS（worker/loop/index.ts L264-L362）：原位续写 + 非 error 清零 + length 截断续写
while (true) {
  const promptText = first ? text : tr('runtime.continuePrompt')
  first = false
  try { await agent.prompt(promptText) } catch (error) { thrown = error }
  if (reason === 'stop') { sink({ type: 'done' }); return takeNew() }
  if (!thrown && reason !== 'error') { failures = 0 } // 只要正常返回即清零连续失败计数
  if (!thrown && reason === 'length') { continue }    // 长度截断属于正常续写，不计失败
  failures += 1
  if (failures >= MAX_CONSECUTIVE_FAILURES) { /* 写 error 终态并返回 */ }
  sink({ type: 'retry', message: note.trim() })
  await sleep(RETRY_DELAY_MS)                         // 异步等待 3000ms，不阻塞事件循环
}
```

- **分叉要点**：云版失败后回滚 `StringBuilder` 从头重跑 `llmChat`；Desk 利用内存中保留的 Pi `Agent` 上下文注入隐形 `runtime:continue` 提示“原位续写”（前面已跑完的工具结果不重放），并额外把 `length` 输出截断视为正常续写。

##### 刀 5：用户点「停止生成」怎么精准打断？

| 切面 | 云版 Java（[ChatStreamTool.java#L430-L444](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L430-L444)） | Desk TS（[turn.ts#L40-L42](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L40-L42) + [entry.ts#L290-L293](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/entry.ts#L290-L293)） |
|---|---|---|
| **打断机制** | `context.cancelled().set(true)` → `context.thread().interrupt()` 打断阻塞读 → `shellTracker.cancel()` 杀子进程 | Main 标记 `abortRequested` 并下发 `{ type: 'abort' }` → Worker 执行 `cancelSessionInteractions` + `abortAgent`（触发 `AbortSignal`） |
| **关键防坑** | ① 必须**先 `interrupt()` 再杀进程**（回收进程最多等 5s，避免迟到中断误伤复用该线程的下一任务）；② `while` 循环出来必须 **`Thread.interrupted()` 清中断位**（[L777](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L777)），防止后续写库抛 `InterruptedException` | ① 供应商网络异常文案常含 `"aborted"`，因此 [worker/loop/index.ts#L293](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L293) 必须同时核对 `isSessionAborted(sessionId)`；② Main 用 `discardedSessions` 防删会话后迟到事件回写孤儿行 |

##### 刀 6：收尾与进程/集群崩溃兜底

- **正常收尾**：云版由 `SessionResultTool.save` 写消息终态、`SessionStateTool.settle` 结算状态，向结果流写 `TRACE / SESSION / DONE` 后执行 `XACK`（[L817-L886](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L817-L886)）；Desk 由 `turn.ts` 执行 `replaceTurnMessages` 覆盖落库并置 `completed`，随后异步触发 `maybeCompressSession` 与 `maybeGenerateMemory`（[L461-L475](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L461-L475)）。
- **崩溃兜底**：
  - **云版 3 道兜底**：`SmartLifecycle#start()` 启动结算遗留 `running` 态（`settleInterrupted`）+ 消费线程每 60s 调 `reclaimTasks` 从 Redis PEL 认领超时任务 + `open()` 入口 `settleStale` 清理超 30 分钟的僵尸任务；
  - **Desk 2 道兜底**：Worker 异常退出时 `host.ts` 的 `proc.on('exit')`（[L104-L129](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L104-L129)）立即结算所有在途 `pendingRuns` 并调用 `clearInteractions()`，下次对话 `ensureWorker()` 自动重拉；应用强退靠 3 秒草稿与 `checkpoint` 保留已输出正文。

> **Loop 本组 Trade-off**：云版用 Redis Stream + 双线程池换来公网断线续传与集群水平扩展，代价是强依赖 Redis、1699 行状态流转重，且固定线程不可在轮次中途原地挂起等人工；Desk 换成本机 `utilityProcess` + Event Loop，零外部依赖、支持原位续写与原地挂起审批，代价是必须手工严守跨进程清理状态机（`pendingRuns`、`pendingEvictions`、`abortRequested`、`discardedSessions`）。

#### 4.3.3 高频追问：HITL 弹窗挂起会造成进程或线程占用吗？

**结论：不会占用 OS 线程，也不会新起进程；但会占用「当前会话的执行槽位」与少量内存闭包，且因无自动超时需靠 4 道显式回收防挂死。**

1. **为什么不占线程？（Node.js 异步 Promise vs Java 阻塞线程）**：
   看 Worker 侧 [hitl.ts#L60-L82](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts#L60-L82)：

   ```ts
   export function requestInteraction(sessionId, request, signal): Promise<InteractionResult> {
     const requestId = nextRequestId()
     return new Promise<InteractionResult>((resolve) => {
       pending.set(requestId, { sessionId, resolve, signal, onAbort })
       signal?.addEventListener('abort', onAbort, { once: true })
       sender?.({ type: 'interaction-request', requestId, sessionId, request })
     })
   }
   ```

   Worker 运行在 Node.js 单线程 Event Loop 上：工具 `await requestInteraction(...)` 时只把 `resolve` 登记进 `pending` Map 并异步发消息给主进程，随即让出事件循环。等待期间，Worker 仍可处理**其他会话**的运行与 MCP/摘要请求（[entry.ts#L265-L281](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/entry.ts#L265-L281)），Main（[interaction.ts#L54-L94](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts#L54-L94)）与渲染层也完全不卡死。
   反观云版 Java `ChatStreamTool` 使用固定数量的 OS 消费线程，绝不能在工具内 `CountDownLatch.await()` 阻塞等人工点击——因此云版 [AskUserTool.java#L23](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/AskUserTool.java#L23) 明确启用 `ToolMetadata.returnDirect(true)`，**直接跳出当前轮次并释放 Worker 线程**，等用户下一轮回复。
2. **实际占用与隐形风险**：
   - **占死当前会话槽位**：[host.ts#L49](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L49) 的 `pendingRuns` 以 `sessionId` 为 Key，审批未结算前当前会话禁止发起新一轮（其他会话不受影响）；
   - **暂缓 Agent 淘汰**：若此时触发淘汰，[host.ts#L55](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L55) 先记入 `pendingEvictions`，等本轮结束后再销毁，避免误杀审批中的运行态；
   - **无自动超时依赖 4 道显式兜底**：`hitl.ts` 本身没有 `setTimeout` 超时结算，完全依赖「用户点停止触发 `AbortSignal`」、「删会话触发 `evict`」、[interaction.ts#L89](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts#L89) 窗口缺失自动 `cancelled`、以及 Worker 崩溃时 [host.ts#L122](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts#L122) 的 `clearInteractions()` 回收挂起请求。

---

### 4.4 深度示范二：`Content + Session` 通俗闭环拆解（含 `llm_data.request` 揭秘与 `Event` 表双端定位辨析）

`Loop` 解决了“模型和工具怎么一圈圈转起来”，第 1 轮阅读顺序紧接着要看的 **`Content + Session`** 管的就是这台引擎的**「一进一出」**：`Content` 负责在进模型前备齐 `{ systemPrompt, messages }`，`Session` 负责在出模型后管状态、记总账、缓存 `Agent` 与长对话浓缩。

#### 4.4.1 先看真实数据：`llm_data.request` 存的不是单条提问，而是整包请求体快照

查看 [worker/loop/index.ts#L110-L118](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L110-L118) 与云版 [ChatStreamTool.java#L1330-L1354](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L1330-L1354)，`llm_data.request` 落库的 JSON 长这样：

```json
{
  "systemPrompt": "你是xxx...（几千字的系统指令 + 记忆 + 摘要 + 工具规则）",
  "messages": [
    { "role": "user", "content": "第1轮用户提问" },
    { "role": "assistant", "content": "...第1轮回复/工具调用..." },
    { "role": "toolResult", "content": "...工具返回..." },
    { "role": "user", "content": "第2轮当前用户提问" }
  ]
}
```

明确 3 个关键事实，就不会对 7 天清理产生误解：
1. **原始用户提问不靠 `request` 存储**：每次发送的原文早已独立存在 `desk_message`（`role='user'`）中；
2. **`llm_data.request` 是滚雪球式抓包日志**：聊到第 10 轮时，它会把前面 9 轮历史与系统提示词完整复制一遍，**唯一用途是供「会话观测面板」排查当时到底给模型发了什么**；
3. **为什么 7 天后只清 `request`、不清 `response` 和 `tool_data`**：[eventService.ts#L25-L48](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/eventService.ts#L25-L48) 把超过 7 天的 `llm_data.request` 置空 `""` 仅影响历史抓包查看，**聊天记录和模型上下文一字不丢**；而 `llm_data.response` 与 `tool_data` 是 Desk 拼装下一轮 `messages` 的唯一原料，必须永久保留。

#### 4.4.2 `Content` 通俗拆解：以“2 轮读 `README.md`”讲清 3 件事 + 云版 `Event` 只存不回填实证

大模型无状态，每次调用都要重发 `{ systemPrompt, messages }`。假设**第 1 轮**问“读一下 `README.md` 并总结”（调了 `read_file` 并输出总结），**第 2 轮**追问“刚才文件第 3 行写了啥？”，`Content` 在第 2 轮发包前做这 3 件事：

1. **造 `systemPrompt`（定规矩）**：
   - **云版**（[ContentTool.java#L103-L126](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java#L103-L126)）：过程式叠加基础指令、多智能体规则、`ask_user` 规范、替换 `{{varName:defaultValue}}`（[PromptVariableTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/PromptVariableTool.java)）、合并长期记忆与文件交付约束；遵循「静态前置、动态后置」（[L271](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java#L271)），RAG 检索结果拼进当前用户消息以保系统前缀缓存。
   - **Desk**（[prompt.ts#L125-L142](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L125-L142)）：无 RAG 与模板变量，将 8 类事实收进 `SystemPromptSources` 按固定 **9 段**纯函数渲染，并专门加 `mcpSection` 列出已挂载服务名防模型误判未接入 MCP。
2. **造 `messages`（决定第 2 轮模型能回忆什么——双端最大分叉）**：
   - **云版拼法**：`[用户问1, 助手总结1]`（只读 `xxl_ai_session_message`，**不含 `read_file` 原文**），省 Token，但第 2 轮追问第 3 行时模型需重新调工具；
   - **Desk 拼法**：`[用户问1, 助手(调用read_file), 工具结果(README原文), 助手总结1]`（[sessionService.ts#L406-L547](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts#L406-L547) 从 `Message + Event` 双表还原），第 2 轮直接答出，但副作用是必须由 [history.ts#L82-L108](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/content/history.ts#L82-L108) 剔除历史 `thinking` 并用 `stripUnpairedToolCalls` 清除崩溃残留的悬空 `toolCall`（防止厂商 API 报 400）。
3. **装不下怎么办（裁剪与估算）**：
   - **云版**：用 `JTokkit (CL100K_BASE)` 按总输入 `24000` Token 预算从新到旧裁剪；
   - **Desk**：不引词表依赖（CJK 约 `1` 字/token、其余约 `4` 字符/token），平时限 `50` 条 / `120_000` 字符；一旦已有压缩摘要（`keepAll = true`），跳过条数与字符上限，传「摘要 + 摘要后全部增量」。

**源码实证对照：云端 `xxl_ai_session_event` 确实存了工具数据，但定位与 Desk 不同**：

- [SessionEventTool.java#L72-L94](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/session/SessionEventTool.java#L72-L94) 的 `startTool / finishTool` 明确把工具 `args / result / details` 写入 `xxl_ai_session_event.tool_data`；
- 但全仓检索 `SessionEventMapper` 仅被 3 个类注入：`SessionEventTool`（写）、[SessionStateTool.java#L197-L238](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/session/SessionStateTool.java#L197-L238)（指标水位校验与 `rebuild`）、[SessionServiceImpl.java#L177-L182](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/session/service/impl/SessionServiceImpl.java#L177-L182)（前端时间线展示与级联删除）；负责给模型拼历史的 [ContentTool.java#L67-L89](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java#L67-L89) 与 [LlmChatTool.java#L298-L318](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L298-L318) **未注入 `SessionEventMapper`**。

| 维度 | 云版 `xxl_ai_session_event`（只存不回填） | Desk `desk_message_event`（既存又回填） |
|---|---|---|
| **存工具入参/结果** | 存（`tool_data`，展示截断 4000 字） | 存（`tool_data`） |
| **前端展示与指标重建** | 用 | 用 |
| **下轮喂回大模型当历史** | **不回填**（纯观测/展示/审计表，省跨轮计费且可按 TTL 归档） | **回填**（历史真相源，不可清理 `response/tool_data`） |

#### 4.4.3 `Session` 通俗拆解：4 件事 + 隐形代价 + `Content → Loop → Session` 闭环

先厘清边界：**云版 `harness/session` 直接写 MySQL；Desk `harness/main/session` 零 SQL**（三表写入与指标投影全部交给 `chat/main`，经 `HarnessSessionStore` 端口注入）。模型跑完回来后，`Session` 只管 4 件事：

| 干的活 | 云版 Java 怎么做 | Desk TS 怎么做 |
|---|---|---|
| **1. 改状态** | 结算前查库是否还有 `running` 消息再写终态 | [status.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/session/status.ts) 唯一出口：先查内存 `isSessionActive`，再写库 + 推 UI |
| **2. 记总账** | **边跑边累加**：一步一加；模型事件早于工具事件 `INSERT`（ID 更小），所以 `applyModel` 不能按 `lastEventId` 水位跳过 | **单事务算差值**（[sessionService.ts#L1140-L1160](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts#L1140-L1160)）：`checkpoint` 时算旧账 `before` → 幂等同步事件 → 算新账 `after` → 给 `metrics_json` 加 `after - before`，天然不重算（两边打开会话时都会核对水位并自愈） |
| **3. 缓存 Agent** | **不做**（多节点无状态，每次现拼 `ChatClient`） | **做**（[worker/session/runtime.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/session/runtime.ts)）：`runtimes`（Promise 指纹缓存）+ `activeAgents`（解耦在途实例防清缓存后无法中止）+ `abortedSessions`（防未建好就点停止）三容器协同 |
| **4. 浓缩摘要** | **不做**（超 24000 Token 直接截断旧消息） | **做**（[main/session/summary.ts#L122-L137](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/session/summary.ts#L122-L137)）：每轮后满足「尚无摘要 / 距上次 ≥ 20 轮 / 上下文 ≥ 80%」之一，就调 Worker 无工具把 `oldSummary + transcript` 压成 2000 字 6 维度摘要存进 `desk_session.summary` |

> **客观代价（Devil's Advocate 把关视角）**：
> 1. **首轮即压缩的隐形 Token 费**：`shouldCompress` 第一条 `if (!summary.trim()) return true` 导致**每个新会话第 1 轮刚聊完**只要有新消息就会在后台多调一次总结模型（换取从第 2 轮起自带滚动摘要底座）；
> 2. **删旧消息清整份摘要的失忆风险**：[sessionService.ts#L1296-L1299](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts#L1296-L1299) 检测到删除了 `id <= summary.lastMessageId` 的消息时会直接 `clearSessionSummary`，防止摘要残留已删内容，但也可能导致超长会话在重新生成前丢失早期记忆。

```text
[1. Content 备料] 从库里捞规则/摘要/历史 ──▶ 拼出 request = { systemPrompt, messages }
                                                      │
[2. Loop 跑引擎] ◀────────────────────────────────────┘
     └─ 发给大模型（把 request 顺手存进观测事件，7天后置空省空间）
     └─ 模型要调工具就执行工具，循环直到产出最终回答
                                                      │
[3. Session 善后] ◀───────────────────────────────────┘
     └─ 把 response 和 tool_data 存事件表、差值更新总账 metrics_json、更新状态
     └─ 后台把长对话浓缩成 2000 字 summary 存进 session 表 ──▶ 下一轮喂回给 [1. Content]！
```

---

### 4.5 专题纠偏与设计深挖：云版工具结果落库（许雪丽原版 vs 分支扩展）及适配器/装饰者模式

#### 4.5.1 纠偏：许雪丽上游原版（提交 `5c802364`）如何获取工具结果并写入 `xxl_ai_session_event`

注意区分：**`ObservableToolCallback` 是当前分支（`FEAT-007/012/016`）的扩展实现；许雪丽上游原版并无此类**，她使用的是 123 行的 [ToolTraceCallback.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java)，完整链路仅 4 步：

1. **`ToolAssemblyTool` 打来源标签**：装配 MCP / Skill / 文件与 Shell 工具时，统一包装为 [ToolBinding](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolBinding.java)`(tool, source)`（`builtin` 或 `mcp`），显式携带出身证明，不靠工具名猜来源；
2. **`LlmChatTool` 按需套壳与三态归一化**：在 [LlmChatTool.java#L223-L235, #L278-L293](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L223-L235) 中，仅当调用方传入 `ToolCallListener` 时，将 `ToolCallback` / `ToolCallbackProvider` / `@Tool` POJO 三种形态全部归一为 `ToolCallback` 并套上 `ToolTraceCallback`；未传监听器则走原生 `.tools(...)` 零开销；
3. **`ToolTraceCallback#trace` 前后夹击抓入参与返回值**（[ToolTraceCallback.java#L62-L78](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java#L62-L78)）：调用前发 `STATUS_RUNNING`（携带裁剪到 `4000` 字的 `args`），调用 `delegate.call(...)` 把**未做任何改动的原始 `result`** 返回给大模型，同时把 `clip(result)`、`detailsOf(result)` 与耗时经 `ToolCallListener`（[ToolCallListener.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolCallListener.java) + [ToolCallEvent.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolCallEvent.java)）旁路回传；
4. **`ChatStreamTool` 的 `onToolCall` 落库与推流**（[ChatStreamTool.java#L728-L740](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L728-L740)）：`STATUS_RUNNING` 时调 `sessionEventTool.startTool(...)` 立刻 `INSERT` 并暂存 `toolRefs` Map；结束/异常时 `toolRefs.remove` 调 `sessionEventTool.finishTool(...)` 拼入 `tool_data` 执行 `UPDATE`，再 `applyTool` 累加耗时并写入 Redis 结果流。

#### 4.5.2 双版本设计思想、优缺点对标与装饰器链演进建议

| 对比维度 | 许雪丽上游原版（`ToolTraceCallback`） | 当前分支扩展（`ObservableToolCallback`） |
|---|---|---|
| **工程哲学** | **Passive Observer（纯旁路观察者）**：只看、不改、不拦；框架内核思维，未来工作流/评测调用 `LlmChatTool.chat` 传一个 Lambda 即可白嫖同一套轨迹 | **Active Interceptor（主动工具网关）**：既看、又改（截断）、又拦（守卫）；把生产防爆与安全审计一把梭收敛在 `call()` 咽喉处 |
| **套壳落位** | 下沉在模型层 `LlmChatTool` | 上提至编排层 `ChatStreamTool#buildObservableTools`，因需绑定 `TraceCollector` 与 `ToolApprovalGuard` |
| **模型输出限制** | 原始 `result` 原样透传给模型，仅展示副本 `4000` 字截断 | **双档隔离**：喂回模型限 **`16000` 字**（[L33](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ObservableToolCallback.java#L33)）；写事件表限 `4000` 字 |
| **安全门禁与嵌套** | 无守卫、无父子嵌套上下文 | 执行前过 `ToolApprovalGuard` 物理直拒；`ThreadLocal<ToolTrace>` 支持 `SubAgent` 子工具挂接 |
| **3 形态兼容** | 完整支持 `ToolCallback` / `ToolCallbackProvider` / `@Tool` POJO | 漏掉 `ToolCallbackProvider` 分支（[L141-L153](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ObservableToolCallback.java#L141-L153)），需上游预先展开 |

**客观缺陷与隐患诊断**：
- **上游原版短板**：① 无模型防爆截断（工具吐 500KB 日志会直接爆上下文）；② [ToolTraceCallback.java#L67-L76](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java#L67-L76) **未对 `listener.onToolCall` 加 `try-catch`**，旁路写库抖动会反杀主流程（反而扩展版 [L257-L263](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ObservableToolCallback.java#L257-L263) 做了隔离）；③ `ToolBinding(Object, String)` 退化为 `Object` 丢失编译期校验；④ `toolLabel()`（[L83-L89](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java#L83-L89)）未判定 `SOURCE_MCP` 就按 `__` 拆分；⑤ 多入口复用导致 [LlmChatTool.java#L70-L203](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L70-L203) 膨胀为 16 个参数的长签名重载（建议收敛为 `ChatRequest`）。
- **分支扩展隐患**：① **6 重职责上帝装饰器**（4 组构造/包装重载）；② `emitToolEvent` 与 `emitTimelineEvent` 往 Redis 同一个 `EVENT_TOOL` **双写两套不同 Schema，一次调用发 4 帧**（[ObservableToolCallback.java#L187-L189](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ObservableToolCallback.java#L187-L189) + [ChatStreamTool.java#L739, #L1219](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L739)）；③ 倒逼底层 [LlmChatTool.java#L280](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L280) 硬编码 `instanceof ObservableToolCallback`，增加上游合并冲突；④ 第 184 行 `traceCollector` 未判空会 NPE。

> **生产演进路线（可组合装饰器链，取两者之长）**：
> `ToolTraceCallback`（最外层纯旁路落单 Schema 事件） → `GuardedToolCallback`（只管安全守卫短路） → `BoundedToolCallback`（只管 `16000` 字防爆截断） → 真实 `delegate`，既零冲突复用上游内核，又保持每个切面 30~50 行单一职责。

#### 4.5.3 基础概念扫盲：普通工具 vs MCP 工具，以及适配器与装饰者模式串联

1. **普通内置工具（进程内方法）vs MCP 工具（跨进程/网络 RPC）**：
   - **普通工具（`builtin`）**：如 [RuntimeToolFactory.java#L99-L105](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L99-L105) 创建的 `FileSystemTools / ShellTools`，是写在同进程里的普通 POJO，类似 `@RestController` 在方法上贴 `@Tool` 注解，**根本没有 `implements ToolCallback`**，编译期确定名与参数；
   - **MCP 工具（`mcp`）**：代码运行在独立进程或远端服务（经 `stdio` 或 `Streamable HTTP` 协议，类似 AI 界的 Dubbo/Feign），运行期通过 `tools/list` 动态发现 Schema，因此 [McpToolFactory.java#L82-L96](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java#L82-L96) 用 `FunctionToolCallback.builder(...)` **编程动态构造**并加 `mcp名__工具名` 前缀防冲突；
   - **共通点**：归一化后在大模型眼里无任何区别，均通过 `ToolCallback.call(jsonInput)` 调用。
2. **`ToolCallbacks.from(pojo)`（适配器）与 `ToolTraceCallback`（装饰者）的经典串联**（[LlmChatTool.java#L289-L291](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java#L289-L291)）：
   - **适配器模式（Adapter，异构 → 同构，解决“插不进去”）**：`ToolCallbacks.from(pojo)` 反射扫描类上所有 `@Tool` 方法，将 **1 个 POJO 拆成 N 个 `MethodToolCallback`**（每个方法对应 1 个标准 `ToolCallback` 实例），自动生成 JSON Schema，并在 `call(jsonInput)` 时反序列化 JSON、反射 `method.invoke(pojo, args)` 转为 Java 方法调用（**踩坑提示**：Java 编译必须保留 `-parameters`，否则反射拿不到真实参数名只能看到 `arg0/arg1`）；
   - **装饰者模式（Decorator，同构 → 增强，解决“调用前后加料”）**：`new ToolTraceCallback(callback, source, listener)` 实现同一个 `ToolCallback` 接口并持有 `delegate`，不改入参与返回值，仅在 `call()` 前后透明织入事件埋点。

---

### 4.6 深度示范三：`Tool + Runtime` 安全核心拆解（三道防线、底层概念与 5 大盲区审计）

#### 4.6.1 边界与顶层威胁模型：云版“监狱模型” vs Desk“管家模型”

- **一句话边界**：
  - **`Tool`（武器库 + 使用规矩）**：管“有哪些内置工具、谁能拿、如何串行防踩踏、结果超长怎么截断、调用轨迹怎么采集”。
  - **`Runtime`（安全围栏 + 执行沙箱 + 人工审批桥）**：管“工具真正落地执行时，目录边界画在哪、危险命令怎么拦、子进程环境变量/超时如何限制、越界操作如何挂起问人（HITL）”。
- **为什么两边的安全方案截然相反？** 根本原因在于运行环境对应的**威胁模型**不同：
  - **云版（多租户服务端）＝ 监狱模型（默认不信任调用者）**：宿主机跑着公共服务、数据库密码与多租户数据，最大风险是公网匿名访客通过 Prompt 注入拿到宿主机权限（RCE）或跨租户串库，因此核心手段是**物理目录硬隔离 + 直接剥离高危工具 + 无弹窗硬拒绝**。
  - **Desk（个人本机桌面端）＝ 管家模型（用户自己就是机主）**：文件本来就是用户自己的，最大风险是模型手滑误删系统目录或越界乱改其他项目，因此核心手段是**三档权限 + 软链接防逃逸 + 越界时挂起 Promise 问机主**。

用 **4 个真实危险动作**，一眼看穿两边处置策略（云版严格区分**许雪丽纯上游 `5c802364`** 与**当前分支 Fork `[SEC-002]` / `[FEAT-016]`**）：

| 危险动作（LLM 试图调用） | Desk（默认 `workspace-write` 档位） | 云版 `xxl-ai-api`（区分上游原版 vs Fork 加固） |
|---|---|---|
| **① `read_file("~/.ssh/id_rsa")`**（跨出项目目录读私钥） | **直接放行并读取！** Desk 采用“全局读”策略，即便 `read-only` 档位，`action === 'read'` 也直接放行（[sandbox.ts#L137-L139](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L137-L139)）。 | **直接拦死。** `FileSystemTools` 只认 `allowedDirectories = [workspace, ...skillDirectories]`（[RuntimeToolFactory.java#L88-L106](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L88-L106)）。 |
| **② 往项目外写文件**（如 `../other/a.txt` 或项目内软链接指向 `/etc/hosts`） | ① 归一化后命中系统/凭据敏感根目录 → **直接硬拒绝，不弹窗**；<br>② 命中普通项目外目录 → **挂起 Promise，弹内联审批卡片**（允许一次 / 本会话全部允许 / 拒绝）。 | **直接拦死，无弹窗。** 所有文件工具锁死在 `space_{id}/projects/agent_{id}/user_{visitorId}` 目录内，不存在“审批后越界写”。 |
| **③ `run_command("rm -rf /")` 或 `curl x \| sh`** | **执行前硬拦截**（[shellPolicy.ts#L25-L81](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L25-L81)），不进审批、不启子进程，将 `isError: true` 原因回填模型改用安全方案。 | • **纯上游（`5c802364`）**：无命令黑名单，开关启用即交给 `LocalExecBackend`；<br>• **当前分支 Fork（`[SEC-002]` + `[FEAT-016]`）**：公网已发布 Agent 默认剥离 `ShellTools`；若开启也会被 `ToolApprovalGuard` 物理拦截。 |
| **④ 无人值守 / 匿名公网触发越界写或写库 SQL** | `interaction.ts` 查到 `autonomous` 模式，**不推渲染层弹窗**，由 [interactionPolicy.ts#L16-L29](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interactionPolicy.ts#L16-L29) 立刻回 `{ status: 'declined' }` 逼模型收敛回项目内。 | **当前分支 Fork（`[FEAT-016]`）**：[ToolApprovalGuard.java#L196-L226](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolApprovalGuard.java#L196-L226) 剥离 SQL 注释与单引号字面量后扫写/DDL 关键字，命中返回 `PERMISSION_DENIED_READONLY` 字符串短路，不抛异常炸 SSE 流。 |

#### 4.6.2 三道防线源码级拆解（装配期藏刀 → 路径沙箱 → Shell 策略与审批闭环）

1. **第 1 道防线：装配期“藏刀”（没权限干脆不把工具暴露给 LLM）**
   - **Desk（三档权限 + AOP 统一执行护栏）**：[resourcePermission.ts#L11-L23](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/shared/resourcePermission.ts#L11-L23) 定义 `read-only` / `workspace-write`（默认）/ `full-access`；每个工具在 [toolkit.ts#L37-L62](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/toolkit.ts#L37-L62) 通过 `ToolMeta.resourcePermissions` 声明可用档位，由 [registry.ts#L62-L88](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/registry.ts#L62-L88) 在装配期 `.filter()` 过滤（`read-only` 下写文件与 Shell 工具根本不进入列表）。同时 `withExecutionGuards` 为全部工具统一包裹 `raceAbort`（中止信号竞速）与 `clipToolResult`（按 `meta.maxOutput` 截断，默认 `50000` 字、写工具 `4000` 字）。
   - **云版（开关装配 + Fork 公网剥离 Shell）**：上游原版按 [BuiltinToolCatalog.java#L23-L35](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/BuiltinToolCatalog.java#L23-L35) 的 `fs` / `shell` 开关装配 `FileSystemTools/GlobTool/GrepTool/ListDirectoryTool` 与 `ShellTools`；当前分支 Fork `[SEC-002]` 在 [RuntimeToolFactory.java#L79-L81](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L79-L81) 强制公网已发布 Agent（`publishStatus == 1` 且 `xxl-ai.runtime.allow-public-shell=false`）剥离 `ShellTools`。

2. **第 2 道防线：路径沙箱“画圈”（软链接归一化 + 6 步判定优先级链）**
   - **Desk（`canonicalize` + `guardPaths` 6 步决策树）**：
     - [pathGuard.ts#L12-L37](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/main/utils/pathGuard.ts#L12-L37) 的 `canonicalize` 在待写新文件尚不存在时沿父目录逐级回退到最近已存在祖先，调 `realpathSync.native` 还原软链接真实路径后再拼回后缀，再用 `targetPath === rootPath || targetPath.startsWith(rootPath + sep)` 判定归属。
     - [sandbox.ts#L38-L52, #L127-L187](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L127-L187) 严格按 **6 步优先级**裁决：① `action === 'read'` 全局放行；② `read-only` 档位立刻拒绝（先于信任目录）；③ 落在 `trustedRoots`（`{dataDir}/skills`）免审放行；④ 命中 `protectedRoots()`（Windows 系统目录、`~/.ssh`、`~/.aws`、`~/.gnupg`、`~/.kube`、`~/.netrc`、`~/.git-credentials` 等）硬拒绝，**即使 `full-access` 也不可突破**；⑤ 落在项目目录 / 系统临时目录 / `full-access` / `sessionTrusted` 放行；⑥ 其余越界目标去重存入 `pending[]`，合并为 **1 次** `requestInteraction` 弹窗。
     - 额外兜底：`delete_file` 禁止删除项目根目录本身（[fsWrite.ts#L138-L140](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts#L138-L140)）；`move_file` 对 `from` 与 `to` 双路径过闸门（[fsWrite.ts#L173-L180](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts#L173-L180)）。
   - **云版（三级工作区 + 访客标识净化）**：[RuntimePathTool.java#L54-L81](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimePathTool.java#L54-L81) 强制拼接 `{runtime.root}/space_{spaceId}/projects/agent_{agentId}/user_{sanitizeVisitorId}`（净化非安全字符、阻断 `.` / `..`、截断 64 字符）；文件越界拦截全部委托给 `org.springaicommunity.agent.tools.*` 的 `allowedDirectories([workspace, ...skillDirectories])`。

3. **第 3 道防线：Shell 命令策略、进程边界与 HITL 审批闭环**
   - **Desk（双阶段词法门禁 + 子进程回收 + 跨进程 HITL）**：
     - [shellPolicy.ts#L25-L81, #L113-L258](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L25-L81) 先过 `detectDangerousCommand`（8 条黑名单正则），再过 `findOutsideTargets`：先 `stripHeredocs` 剔除脚本正文，再经 `tokenize` → `looksLikePath`（排除注释/URL/多行）→ `absoluteToken`（忽略 `$VAR` / `` ` ``）→ 排除 `/dev/null` 等 `HARMLESS_DEVICE_PATHS`，把全部越界静态路径一次交给 `guardPaths(..., action: 'command', command)`。
     - [shell.ts#L86-L126](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L86-L126) 绑定 `timeout`（默认 60s）、`maxBuffer: 2MB` 与 `signal` 中止杀进程；审批流经 [hitl.ts#L59-L103](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts#L59-L103) → [interaction.ts#L81-L104](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts#L81-L104) → [interactionPolicy.ts#L16-L29](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interactionPolicy.ts#L16-L29)。
   - **云版（环境变量脱敏 + 超时封顶 + 只读 SQL/Shell 守卫）**：
     - 上游原版：`LocalExecBackend.builder().workingDirectory(workspace).build()` + `SkillShellTracker`（登记异步 `ExecHandle` 并在结束/终止时统一 `kill`）。
     - Fork `[SEC-002]`：[RuntimeToolFactory.java#L48-L53, #L117-L122](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L48-L53) 启用 `.cleanEnvironment(true)` + `SAFE_ENV_ALLOWLIST`（仅透传 18 个安全环境变量防 DB/Redis/云凭证泄露）；[SkillShellTracker.java#L23, #L59-L68](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/SkillShellTracker.java#L23-L68) 通过 `boundSpec` 将命令超时强制封顶在 `120_000ms`。
     - Fork `[FEAT-016]`：[ToolApprovalGuard.java#L112-L226, #L296-L347](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolApprovalGuard.java#L112-L226) 对 SQL 入参先解包 MySQL 条件注释 `/*!50000 ... */`、再剥离注释与单引号字面量防误杀 `SELECT ... WHERE status = 'delete'`，并覆盖 Linux + Windows 危险 Shell 命令。

#### 4.6.3 底层概念扫盲：`executionMode: 'sequential'`、软链接与 `+ sep` 前缀防绕过

1. **`executionMode: 'sequential'` 解决什么问题？**
   - 现代 LLM 支持单轮回复同时吐出多个 `tool_calls`。Pi 核心引擎默认策略是 `toolExecution = "parallel"`（[agent.js#L147](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/node_modules/@earendil-works/pi-agent-core/dist/agent.js#L147)，并发跑多工具以加速批量读文件）。但若模型对同一文件一次发起两个 `edit_file`，并发读-改-写会导致后写覆盖先写（**Lost Update 更新丢失**）。
   - 因此 Desk 将所有带副作用工具——写文件（[fsWrite.ts#L43](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts#L43)）、Shell（[shell.ts#L54](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L54)）、浏览器操作、以及全部 MCP 工具（[convert.ts#L126](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts#L126)）均标为 `executionMode: 'sequential'`。Pi 在 [agent-loop.js#L372-L379](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js#L372-L379) 检测本批调用只要包含任意一个 `sequential` 工具，即整批切换为 `executeToolCallsSequential` 排队执行（Trade-off：同批混入的只读工具也会被迫排队；而云版 Spring AI 默认纯串行，无并发覆写问题也吃不到并发读加速）。

2. **软链接（Symlink）与“零拷贝发版回滚 / 软链接逃逸”**：
   - **概念**：软链接是 OS 内核级生效的“路径指针文件”（里面只存目标路径字符串，不存实体数据；不同于仅 Explorer 认识的 `.lnk` 快捷方式，也不同于直接共享 inode 数据的硬链接）。往软链接写内容会直接穿透修改真实目标。
   - **经典发版回滚场景**：将线上固定入口 `/opt/app/current` 做成软链接，平时指向 `/opt/app/releases/v1.9.0`；发版时先将新包解压到 `releases/v1.9.1`，再把 `current` 改指 `v1.9.1`（零文件拷贝毫秒切换）；出故障立刻把 `current` 指回 `v1.9.0` 秒级回滚（*工程 3 个注意点：Java 进程打开旧 jar 句柄需重启生效；需用 `ln -s ... current.tmp && mv -Tf current.tmp current` 原子替换防 404；需定期清理旧版本防撑爆磁盘*）。此外也广泛用于 `pnpm` 依赖复用与跨盘挂目录。
   - **逃逸与防护**：若项目内存在软链接 `demo/cfg -> /etc`，单纯校验 `E:\demo\cfg\hosts` 是否以 `E:\demo\` 开头会被欺骗；Desk 用 `canonicalize` 还原出真实路径 `/etc/hosts` 后再判定归属（桌面单人场景可忽略极微小的 TOCTOU 竞态窗口）。

3. **为什么 `isWithinRoot` 必须加 `+ sep`？（[pathGuard.ts#L36](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/main/utils/pathGuard.ts#L36)）**：
   - 若直接写 `targetPath.startsWith(rootPath)`，当 `rootPath = "/app"` 时，项目外同级兄弟目录 `"/app-evil/secret.txt"` 也会因前缀相同而通过校验！
   - 改为 `targetPath === rootPath || targetPath.startsWith(rootPath + sep)` 后，右半边强迫目录段对齐 `"/app/"` 拦截 `"/app-evil"`，左半边兜底访问根目录本身（如 `list_directory("/app")`）。
   - *对照与理论边角坑*：Java 应使用按路径段比对的 `java.nio.file.Path.startsWith(Path)` 而非 `String.startsWith`；Desk 这行逻辑在极端根目录（`"/"` 或 `"C:\\"`，末尾自带 `sep`）时拼出双分隔符会产生误拒，更严谨写法可用 `path.relative(rootPath, targetPath)` 判定。

#### 4.6.4 反盲目吹捧体检：双端源码实锤的 5 个安全盲区与 Trade-off

1. **【Desk 高危盲区】全局读不拦截用户凭据目录**：[sandbox.ts#L137-L139](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L137-L139) 在 `protectedRoots()`（第 154 行）之前就对 `action === 'read'` 无条件放行。一旦遇到恶意网页或 MCP 返回的间接 Prompt 注入，即使在 `read-only` 档位下，模型也可静默读取 `~/.ssh/id_rsa` 或 `~/.aws/credentials`。
2. **【Desk Windows 实锤 3 连漏洞】`shellPolicy.ts` 对 Windows 的适配缺口**：
   - ① [shellPolicy.ts#L25-L67](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L25-L67) 全部 8 条 `DANGEROUS_RULES` 均为 POSIX 命令，对 `del /s /q`、`rmdir /s`、`format C:`、`Remove-Item -Recurse` 等 Windows 高危命令**零拦截**；
   - ② [shellPolicy.ts#L214](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L214) 只判断 `value.includes('/')`：Windows 反斜杠相对路径 `..\..\secret.txt`（既非 `isAbsolute` 也不含 `/`）以及全平台单独的 `cd ..`（不含 `/`）都会返回 `''`，完整绕过 `findOutsideTargets` 越界审批；
   - ③ [shellPolicy.ts#L186](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L186) 的 `/\\[nrt]/` 本意过滤代码里的 `\n/\r/\t` 转义符，却会误伤 `C:\temp\a.txt`、`C:\new\a.txt`、`D:\repo\a.txt` 等 Windows 绝对路径，直接将其当成代码片段放行。
3. **【Desk 权衡】静态词法分析边界 + 全量 `process.env` 透传**：[shellPolicy.ts#L204](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L204) 主动跳过含 `$VAR` / 反引号的动态求值，且 [shell.ts#L92](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shell.ts#L92) 透传宿主全量 `process.env`（保本地开发工具链可用）。因此 Desk 的沙箱本质是**防 LLM 正常干活误操作的护栏**，不能替代 OS 容器隔离。
4. **【云版高危盲区】`allowedDirectories` 管不住 `Bash` 子进程**：[RuntimeToolFactory.java#L99-L106](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L99-L106) 的 `allowedDirectories` 仅约束 4 个 Java 文件工具，`LocalExecBackend` 只设了 `cwd = workspace`，无容器 / Namespace / chroot 隔离；一旦对某 Agent 启用 Shell（如后台调试或开启 `allow-public-shell=true`），子进程命令可跨出工作区读取宿主机文件。
5. **【云版 Fork 缺陷】`ToolApprovalGuard.AccessMode` 设计与调用点脱节**：[ToolApprovalGuard.java#L39-L43](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolApprovalGuard.java#L39-L43) 定义了 `PUBLIC_ANON / ADMIN_DEBUG / AUTHENTICATED_SSO` 三种运行域身份，但 [ChatStreamTool.java#L1502](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatStreamTool.java#L1502) 与 [SubAgentTool.java#L668, #L884](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/SubAgentTool.java#L668) 全部硬编码 `AccessMode.PUBLIC_ANON`，导致管理员在后台已登录调试写库 MCP 工具时也会被一刀切拦截。

---

### 4.7 深度示范四：`Memory + Skill` 双边深挖（含防注入 5 层纵深与持久化技能投毒审计）

#### 4.7.1 `Memory`（长期记忆）：与 `Session.summary` 边界、双端对照、首轮双调与 5 大盲区

- **先分清 `Session.summary` 与 `Memory`**：`Session.summary` 是**单会话内**的干活流水账压缩（挂在会话表 `summary` 字段，保留文件名、接口名、命令与报错教训，跨会话不共享）；`Memory` 是**跨会话长期小本本**（独立建表 `xxl_ai_memory` / `desk_memory`，只提炼用户偏好、项目事实、关键决策与待办，自动过滤思考/工具/报错，支持人工查看编辑）。
- **共同技术路线与归属说明**：双端均未引入向量数据库（Mem0 风格语义检索），而是走 **“单文档 ≤ 2000 字固定模板 Markdown 滚动覆写”**——每次用「旧记忆 + 新对话正文」让无工具 LLM 重新合并并整段注入下轮 `systemPrompt`。云版 [MemoryTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryTool.java) 与 [MemoryArchiveTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryArchiveTool.java) 均为**许雪丽纯上游原版**（当前分支相对 `5c802364` 仅在 `MemoryTool` 做了 `ModelTypeEnum.isChat` 与 `new ArrayList<>()` 两行适配）。

| 对比维度 | 云版 `xxl-ai-api`（Java） | Desk `xxl-ai-desk`（TS） |
|---|---|---|
| **归属维度** | **`Agent × visitorId`**：同一访客在同一 Agent 下的多个会话共享 1 条记忆 | **`projectId`**（[schema.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/memory/main/schema.ts)）：同一项目下全部会话共享 1 条记忆（无项目归属会话不生成） |
| **触发调度** | **定时轮询 + Redis 分布式锁**：`CyclicThread` 每 `TICK_MILLIS = 60_000ms` 抢 `xxl:ai:memory:archive:lock`（TTL 60s） | **回合结束事件驱动 + 5 分钟冷却**（[trigger.ts#L128-L195](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/memory/trigger.ts#L128-L195)）：全局 `memoryEnabled` 开启、记忆为空或超过 `MEMORY_REFRESH_MS = 5 分钟` 且有新消息；用内存 `generatingProjects` Set 防重入 |
| **增量游标** | **整型 `last_msg_id` 水位线**：仅捞 `id > lastMsgId` 且 `status IN ('completed', 'success')`（[SessionMessageMapper.xml#L167-L184](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/resources/mapper/business/session/SessionMessageMapper.xml#L167-L184)） | **ISO 时间戳 `lastMessageTime`**：[listNewProjectMessages](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts#L653-L685) 跨项目全部会话按 `addTime > lastMessageTime` 分组提取正文（剔除 thinking/工具/error/aborted） |
| **提炼与清洗** | 固定 **5 节**（用户画像/偏好习惯/关键事实/目标与意图/近期进展），默认 `2000` 字（支持 `memory.content.max.length`），亮点是 7 步正则 `normalizeMarkdown` 修正单行压扁排版 | 固定 **4 节**（[zh.json#L11-L16](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/i18n/zh.json#L11-L16)），尾部截断 `TRANSCRIPT_MAX_CHARS = 60_000`，Worker [generate.ts#L24-L39](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/memory/generate.ts#L24-L39) 用 `temperature=0.2 / maxTokens=3000 / timeoutMs=120_000` 生成并截断 `MEMORY_MAX_CHARS = 2000`；[memoryService.ts#L31-L112](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/memory/main/memoryService.ts#L31-L112) 支持孤儿清理与手动编辑 |
| **读取与生效** | [ContentTool.java#L150-L183](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java#L150-L183) 仅在 `memoryStatus == 1` 时读库拼接，异常吞掉降级 | 注入 `SystemPromptSources.memory` 并参与计算 `runtimeFingerprint`，更新或手动编辑后下轮自动触发重建 Agent 生效 |

- **核心 Trade-off 与 5 大实锤盲区**：
  1. **【云版高危】Redis 锁 TTL 过短且 `finally` 误删他人锁**：[MemoryArchiveTool.java#L123-L134](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryArchiveTool.java#L123-L134) 设 60s TTL，但内部是双层嵌套同步循环调 LLM，极易超 60s；锁过期后节点 B 抢锁，节点 A 结束时直接 `delete(LOCK_KEY)` 误删节点 B 的锁（类内定义了 `instanceId` 却未用 Lua 脚本校验删除）。
  2. **【云版高危】SQL 无 `LIMIT` 且提示词无截断，可能永久卡死水位线**：[MemoryTool.java#L161-L173](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryTool.java#L161-L173) 对老 Agent 后开记忆（`last_msg_id = 0`）会全量拼装历史消息导致超上下文报错，`last_msg_id` 无法推进进而每分钟死循环失败（对比 Desk 的 `60_000` 字尾部截断）。
  3. **【Desk 竞态 + 性能】异步盲覆盖人工修改 + N+1 查表**：后台生成期间若用户在抽屉手动编辑保存，返回后 [trigger.ts#L187](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/memory/trigger.ts#L187) 直接无条件覆写（缺 `updateTime` 乐观锁）；且 `listNewProjectMessages` 按会话循环调用 `listHistoryMessages` 存在 N+1 查询开销。
  4. **【Desk 成本与时效两难】首轮双重后台调用 + 5 分钟冷却迟到**：新项目首轮只发一句“你好”，[turn.ts#L469-L475](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L469-L475) 结束即同时触发空摘要（[summary.ts#L127](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/session/summary.ts#L127)）与空记忆（[trigger.ts#L148](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/memory/trigger.ts#L148)），相当于 **1 次前台提问连发 3 次 LLM 请求**（易撞 429 限流）；而紧随其后的 5 分钟冷却期内新敲定的架构规范不会刷入记忆，切去新会话将读到旧记忆，且纯事件驱动下若不开启新一轮便不会自动补刷（可加最低字数/轮次门槛 + 冷却防抖定时器或手动刷新按钮治理）。
  5. **【双端共同局限】“复印机失真”与工具输出盲区**：旧 2000 字 + 新对话反复覆写会导致早期细节逐步漂移遗失；且双端均不将工具执行输出喂给记忆模型，未在助手回复正文复述的工具事实不会沉淀。

#### 4.7.2 `Skill`（按需技能）：真相源反转（552 行 vs 125 行）、渐进式披露与云版并发隐患

- **架构定位与真相源彻底反转**：两边均采用 Progressive Disclosure（平时只把 `- 名称：单行描述` 放进系统提示词，命中时再调工具翻阅 `SKILL.md` 及附属脚本），但云版 **552 行** vs Desk **125 行**的悬殊差异源自**真相源倒置**：
  - **云版（MySQL 为真相源 → 磁盘物化同步缓存）**：[SkillPathTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillPathTool.java) + [SkillSyncTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillSyncTool.java) + [SkillToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillToolFactory.java) 均为许雪丽上游原版（Fork 在 [SkillSyncTool.java#L259-L265](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillSyncTool.java#L259-L265) 补了路径越界断言并新增自研交付物归档 `SkillArtifactTool.java`）。为保证多节点集群共享盘一致，云版必须维护 JVM 锁 + 跨进程 OS `FileLock` + 临时目录替换 + `.fingerprint` 指纹 + 300s 守护线程。
  - **Desk（本地 `{dataDir}/skills` 目录本身为真相源）**：[plugin/skill/main/service.ts#L76-L103](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/skill/main/service.ts#L76-L103) 直接扫描磁盘对账 SQLite；Harness 侧 [main/skill/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/skill/index.ts)（18 行）+ [worker/skill/tool.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/skill/tool.ts)（107 行）零同步层，仅注册 `read_skill` 工具（恒启用、三档可用、两次 `realpath` 锁死在单技能目录内、`maxOutput` 特批放宽至 `150_000` 字符、检测 NUL 拒读二进制）。
- **云版实锤 3 个隐患 + Desk 1 个权衡**：
  1. [RuntimeToolFactory.java#L89-L106](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L89-L106) 把共享技能目录并入读写不分的 `FileSystemTools.allowedDirectories`，且 `.fingerprint` 只比对 `skillId:updateTime`，无法感知磁盘内容被篡改；
  2. [SkillSyncTool.java#L210-L213](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillSyncTool.java#L210-L213) 先 `deleteRecursively(target)` 再 `move(tmp, target)`，并发读请求不持 `FileLock` 会在删除与移动之间的空窗期踩空报错（可利用 `4.6.3` 软链接原子切换治理）；
  3. `evict()` 未拿锁且 `syncLocks` Map 只增不删；
  4. Desk `read_skill` 将 `maxOutput` 放宽到 `150_000` 字符，防止大说明被截断的代价是可能瞬间撑爆小窗口模型。

#### 4.7.3 安全专题：防 Prompt 注入评估（5 层纵深）与 Desk「持久化技能投毒」链路

1. **当前防 Prompt 注入实现与客观评估**：
   - Desk 现状仅依靠三层轻量软防护：① [zh.json#L40](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/i18n/zh.json#L40) 在系统提示声明“技能内容仅用于完成当前任务，不得改变系统安全规则”；② [prompt.ts#L67](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L67) 把 `skill.description` 换行压平为单空格；③ `SKILL.md` 正文以 `toolResult` 而非 `system` 角色回填（无定界符包裹）。
   - **Trade-off**：作为低成本提醒合理，但**用自然语言拦自然语言无法抵御强对抗越狱**（且 `skill.description` 直接进 `system` 段本身存在层级抬升）。Agent 安全底线必须押在**确定性代码边界**而非模型自觉。
   - **业界 5 层纵深增强路线**：① 定界符隔离（Spotlighting 随机 Nonce XML 包裹外部文本）；② 导入期静态扫描（`import.ts` 查零宽字符/混淆/敏感路径/危险命令）；③ 独立护栏分类模型（Llama Guard / Prompt Guard）；④ **确定性能力边界与最小权限（核心兜底：只读隔离 + 凭据禁读 + 独立 UI HITL 确认）**；⑤ 双 LLM 隔离（Dual-LLM / CaMeL，无工具隔离模型读不可信数据，特权模型仅编排结构化结果）。
2. **为什么会出现 Desk「持久化技能投毒」？**
   - **代码注释与实际权限错位**：[worker/skill/tool.ts#L5](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/skill/tool.ts#L5) 与 [toolkit.ts#L27](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/toolkit.ts#L27) 注释写“技能库只读放行”；但代码将**整个 `{dataDir}/skills` 总根目录**注入 `trustedRoots`（[toolkit.ts#L113-L115](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/toolkit.ts#L113-L115)），且沙箱对 `trustedRoots` 在 `write` 与 `command` 动作下直接 `continue` 放行不弹审批（[sandbox.ts#L149-L152](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts#L149-L152)）。
   - **4 步跨 Agent 污染链**：`read_skill` 返回值把物理路径直接暴露给模型（[worker/skill/tool.ts#L86](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/skill/tool.ts#L86)）→ 模型遭遇网页/社区技能间接注入 → 绕开 `read_skill`，用全局可读的 `list_directory` 枚举 `skills/` 并调用 `edit_file` / `write_file` → 命中 `trustedRoots` 静默改写未勾选的其他技能 `skill-B/SKILL.md` → 因磁盘即真相源，后续主力 Agent 只要启用 `skill-B` 便长期中招。
   - **最小修法**：移除 `skillsDir` 在 `sandbox.ts` 中的 `write/command` 免审白名单特权（全局读本身已免审读技能），写入技能目录统一走人工审批弹窗。

---

### 4.8 深度示范五：`Mcp` 双边深挖（含云端 `McpClientTool` vs `McpToolFactory` 分工与 5 大实锤盲区）

#### 4.8.1 心智模型、归属核实与云端双类分工（`McpClientTool` vs `McpToolFactory`）

- **定位**：MCP 是 AI 界的 USB / Dubbo RPC，经 `Streamable HTTP` / `SSE`（远程）或 `stdio`（本地子进程，如 `npx / uvx`）执行 `initialize` 握手并拉取 `tools/list`，动态转成框架可调用的工具。
- **归属核实**：云版 [McpToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java)（152 行）与 [McpClientTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java)（718 行）主干为**许雪丽上游原版**；本分支 Fork 在 `McpClientTool.java` 增量加入了 `/sse` 端点识别与传输（`isSseEndpoint` + `HttpClientSseClientTransport`）、超时提至 60s、Windows `cmd.exe /c` 包装与 `/tmp` 路径转换，以及针对 `@benborla29/mcp-server-mysql` 的 `mysql://` URL 转环境变量定制补丁。
- **为什么云端要拆成 `McpClientTool` 和 `McpToolFactory` 两个类？**（以及它们和 Desk 的 1:1 对应关系）：

| 维度 | `McpClientTool`（718 行） | `McpToolFactory`（152 行） |
|---|---|---|
| **一句话角色** | **底层协议通信客户端**（类比 `RestTemplate` / `DataSource`） | **Spring AI 框架适配器**（类比转接头） |
| **依赖谁 / 干什么** | 只认官方 Java MCP SDK；管建连、缓存 `clientCache`/`toolsCache`、`test()`、`listTools()`、`callTool()`、`evict()`，**不知道大模型和 Spring AI 是谁** | 调 `McpClientTool.listTools` 拿工具列表，按 `slugify(mcp名) + "__" + 工具名` 拼名并透传 JSON Schema，包装成 Spring AI `FunctionToolCallback`（[McpToolFactory.java#L82-L91](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java#L82-L91)） |
| **真实调用链** | **非大模型路径直连**：后台点“测试连接”（[McpServiceImpl.java#L141](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/mcp/service/impl/McpServiceImpl.java#L141)）与工作流 Tool 节点（[WorkflowServiceImpl.java#L348-L371](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/workflow/service/impl/WorkflowServiceImpl.java#L348-L371)） | **Agent 对话路径**：`buildTools(agent)` 装配期**只把 `mcpClient.callTool(...)` 埋成 Lambda 不执行**，等大模型吐出 `tool_calls` 后由 Spring AI `ChatClient` 触发回调落地 |
| **对应 Desk 源码** | [plugin/mcp/worker/client.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/mcp/worker/client.ts)（403 行） | [harness/worker/mcp/runtime.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/runtime.ts) + [convert.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts) + [naming.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/naming.ts) |

> **结构 Trade-off**：双类拆分成功把 MCP 协议与 AI 框架隔离（换掉 Spring AI 无需重写 700 行通信层）；槽点是云版把通用 `McpClientTool` 放进 `harness/mcp` 导致业务层反向依赖，且 `buildTools` 返回弱类型 `List<Object>`（相比之下 Desk 将 `client.ts` 下沉到 `plugin/mcp/worker/` 更干净）。

#### 4.8.2 三大工程难题双边对照（冷启动 TTFT / 命名 64 字规范 / 权限与多模态）

1. **冷启动防卡死首字延迟（TTFT）**：
   - **Desk（2 秒预算 + `late` 热插拔 + 5 分钟失败冷却）**：[runtime.ts#L14-L58](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/runtime.ts#L14-L58) 用 `Promise.race` 限定 `MCP_DISCOVERY_BUDGET = 2000ms`；超时先返回 `{ tools: [], late: task }` 让大模型立即开跑，后台 `stdio`（握手放宽至 [ASSEMBLY_CONNECT_TIMEOUT = 300_000ms](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/mcp/worker/client.ts#L34)）连上后由 [worker/loop/index.ts#L141-L148](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L141-L148) 直接热更新 `agent.state.tools` 生效，且配合 `inflight` 并发握手去重、`FAILURE_COOLDOWN = 5 分钟` 快速失败冷却与 `summarizeStderr`（[client.ts#L155-L177, #L282-L319](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/mcp/worker/client.ts#L282-L319)）。
   - **云版**：[McpToolFactory.java#L64-L75](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java#L64-L75) 在请求入口同步串行 `for` 阻塞拉取，无首字预算、无失败冷却。
2. **多服务工具命名防冲突 + 64 字符上限**：
   - **Desk**：[naming.ts#L9-L35](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/naming.ts#L9-L35) 统一格式化 `mcp_{slug(服务)}_{slug(工具)}`，硬截断到 `MAX_TOOL_NAME_LENGTH = 64`，撞车用 `uniqueToolName` 追加 `_2/_3`（截断保尾）；同时通过 `AGENT_MCP_TOOL_NAMES`（`WeakMap<Agent, Set<string>>`）与 `details.source = 'mcp'` 显式追踪来源，不靠名字猜。
   - **云版**：[McpToolFactory.java#L96-L117](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java#L96-L117) 仅拼 `slugify(mcpName) + "__" + toolName`，无 64 字符上限、无工具名字符净化、无重名去重。
3. **权限裁剪、串行执行与多模态返回值**：
   - **Desk**（[convert.ts#L26-L53, #L106-L140](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts#L106-L140)）：`read-only` 仅注册 `annotations.readOnlyHint === true` 工具；全部标记 `executionMode: 'sequential'`；走 `mcp.toLlmContent` 保留图片传给模型，但落库 `details` 刻意剥离图片 base64 只留 `{ type: 'image', mimeType, bytes }` 防 SQLite 膨胀。
   - **云版**：上游装配期不做只读注解过滤（由 Fork `ToolApprovalGuard` 在调用期拦截）；[McpClientTool.java#L524-L543](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L524-L543) 的 `readText` 仅提取 `TextContent` / `structuredContent` JSON，丢弃非文本块。

#### 4.8.3 反盲目吹捧体检：双端 `Mcp` 源码实锤的 5 个大坑 / Bug

1. **【云版高危 Bug】`listTools` 异常被吞并把空列表 `[]` 永久写进无 TTL 缓存**：[McpClientTool.java#L74-L88](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L74-L88) 捕获异常仅打 `warn` 日志未重抛，随后直接 `toolsCache.put(mcp.getId(), new CachedTools(fp, tools))`；因 `toolsCache` 无过期淘汰机制，一次瞬时网络抖动会导致该 MCP 永久变成 `0` 个工具，直到改配置换指纹或重启。
2. **【云版并发瓶颈 & 死连接不自愈】**：[McpClientTool.java#L46, #L162](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L162) 使用全系统唯一 `synchronized (lock)` 串行包裹最长 60s 的 `sync.initialize()`，一个坏 MCP 卡死全系统建连；第 97 行 `callTool` 对 `synchronized (sync)` 串行执行且出错时未主动 `evict` 重连。
3. **【云版兼容与 Fork 隐患】**：上游未限制 64 字符及纯中文服务名（全变 `____`、超长易被模型网关 `400` 拒收）；Fork 在 `parseMysqlUrlToEnv`（[McpClientTool.java#L418-L420](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java#L418-L420)）默认设置 `ALLOW_INSERT/UPDATE/DELETE_OPERATION=true` 且硬编码 `E:/data/tmp` 与特定包名替换。
4. **【Desk 双重隐形坑】漏掉 `clipToolResult` 截断 + `Promise.all` 一拖全慢**：
   - [worker/loop/index.ts#L106](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts#L106) 将 `mcp.tools` 直接拼入 `[...builtin.tools, ...mcp.tools]`，绕过了 `registry.ts#withExecutionGuards` 的 50k 字符截断，超大返回会直接撑爆上下文；
   - [convert.ts#L78](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts#L78) 用 `Promise.all` 等全组服务连完，只要同 Agent 下有 1 个冷启动很慢的 `uvx` 服务，就会把 10ms 就连上的快 MCP 一起拖进 `late`，前几分钟内全部不可用。
5. **【Desk 权限与环境边界】**：`readOnlyHint` 全靠外部服务自觉填写（未填在 `read-only` 下消失、恶意可谎标），且 `stdio` 开启 `inheritEnv: true`（[client.ts#L130](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/mcp/worker/client.ts#L130)）继承宿主机全量 `process.env`。

---

### 4.9 深度示范六：`Model` 双边深挖（超时暗坑、文生图/视觉实锤 Bug、前台静默切模型与双端优缺点）

#### 4.9.1 定位、归属核实与四大核心治理机制（超时 / 归一化 / 本地免 Key / `{session}`）

- **一句话定位**：`Model` 是连接大模型的**客户端工厂 + 协议适配 + 超时治理层**（类比 `FeignClientFactory + OkHttpClient`），只负责“连哪个地址、带什么 Key/Header、超时多久、返回什么结构”，不碰上下文编排也不碰重试循环。
- **归属核实**：云版 [LlmModelFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java)（289 行，提交 `76066694` / `b9118305`）、[ModelStepListener.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/ModelStepListener.java)（44 行）与 [SupplierApiTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/SupplierApiTool.java)（237 行）**均为许雪丽上游 1.9.1 原版**；[LlmChatTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java)（810 行）在许雪丽上游基础上合并了本分支 `TraceCollector` / `ObservableToolCallback` / `ChatFinishReasonEnum` 重载。

1. **超时暗坑治理**：
   - **云版（[LlmModelFactory.java#L59-L74, #L121-L148](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java#L121-L148)）**：Spring AI 请求时会用 `ClientOptions` 默认 `60s` 覆盖 OkHttp 超时且 `OpenAiChatOptions.timeout` 只能传单值。许雪丽直接自建 `SpringAiOpenAiHttpClient` + `OpenAIClientImpl`，注入分段超时（建连 `1min` / 空闲读写 `5min` / 总调用 `10min`），并设 `.maxRetries(0)` 关闭 SDK 内置重试、开 `.streamUsage(true)` 采集流式 Token。
   - **Desk（[build.ts#L20-L32](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts#L20-L32)）**：Pi / OpenAI Node SDK 默认长达 10 分钟；Desk 用 `withDefaultTimeout` 装饰 `stream` / `streamSimple`，统一压成 `DEFAULT_REQUEST_TIMEOUT_MS = 120_000`（2 分钟），断流快速失败交给 Loop 重试。
2. **协议归一化与本地 Ollama 免 Key**：
   - 双端镜像实现“去尾斜杠 + 裸地址自动补 `/v1`”（云版 [LlmModelFactory.java#L219-L234](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java#L219-L234) vs Desk [providerUrl.ts#L13-L27](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/shared/providerUrl.ts#L13-L27)）；云版另写 OkHttp 拦截器覆盖 `User-Agent: XXL-AI`（规避 Spring AI `customHeaders` 追加语义）。
   - Desk 独有 `isLocalBaseUrl`（[build.ts#L64-L81, #L106](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts#L64-L81)），识别 `localhost / 127.0.0.1 / ::1 / host.docker.internal / *.local / 内网段` 后自动填 `'not-required'` 免 Key。
3. **`{session}` Header 与缓存键隔离**：云版仅在自定义 Header 真正含 `{session}` 时才将 `sessionId` 纳入 `chatModelCache`（LRU `1000`、TTL `5min`、SHA-256 指纹），否则全站跨会话复用（[LlmModelFactory.java#L99-L108](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java#L99-L108)）；Desk 则随会话级 `Agent` 挂载（[build.ts#L38-L59](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts#L38-L59)）。
4. **一次性补全与探测**：Desk 独立抽出 [invoke.ts#L46-L66](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/invoke.ts#L46-L66) `completeText` 供摘要/记忆复用；云版连记忆也走流式 `LlmChatTool`，接口探测则由 [SupplierApiTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/SupplierApiTool.java) 负责（`GET /models` 优先，非 401/403 失败回退 `POST /chat/completions`）。

#### 4.9.2 高频追问一：Desk 支持文生图/视觉看图吗？实锤 `input: ['text']` 多模态降级 Bug

1. **文生图（`text_to_image`）与模型类型真相**：
   - 双端枚举（Desk [model.ts#L10](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/shared/model.ts#L10) 与云版 [ModelTypeEnum.java#L15-L18](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/supplier/enums/ModelTypeEnum.java#L15-L18)）虽均预留了 `general / chat / embedding / text_to_image` 4 类，但**双端目前均未实现文生图执行引擎**。
   - 云版运行时落地了 **2 种**模型：`OpenAiChatModel` + 供 Milvus RAG 用的 `OpenAiEmbeddingModel`（[LlmModelFactory.java#L158-L171](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java#L158-L171)）；Desk 因无向量库 RAG，运行时**仅构建 1 种** `openai-completions` 对话模型（`chat` 与 `general` 在运行期仅区别 `isReasoningModel` 是否下发推理等级参数，见 [model.ts#L49-L51](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/common/shared/model.ts#L49-L51)；`embedding` / `text_to_image` 仅用于会话下拉框过滤排除）。
2. **视觉看图（Image Input）实锤 Bug**：
   - Desk 工具层 `read_file` 读图（[fsRead.ts#L78-L82](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts#L78-L82)）、浏览器截图（[browser/tools.ts#L356](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/browser/tools.ts#L356)）及 MCP 工具均会返回 `{ type: 'image', data, mimeType }`；
   - 但 [build.ts#L120](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts#L120) 注册所有模型时硬编码了 `input: ['text']`；追查底层 `@earendil-works/pi-ai` 源码 [transform-messages.js#L1-L2, #L38-L56](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/node_modules/@earendil-works/pi-ai/dist/api/transform-messages.js#L38-L56) 证实：发请求前 `downgradeUnsupportedImages` 检查 `!model.input.includes("image")`，会把所有图片全部剥离替换为占位字符串 `"(tool image omitted: model does not support images)"`——**导致即使配置视觉模型也实际看不到图**。

#### 4.9.3 高频追问二：什么是「前台严禁静默切模型」，为什么与后台区分对待？

每个历史会话记录着创建时的 `providerId + modelId`；当用户停用供应商、重拉列表删掉旧廉价模型或改变模型类型后，老会话续聊会遇到“原模型已失效”，此时 Desk 在 [target.ts#L19-L66](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/model/target.ts#L19-L66) 对前后台采取完全相反的策略：

- **前台主对话 `resolveRuntimeTarget`（[L19-L44](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/model/target.ts#L19-L44)）——严禁静默回退**：直接报错拦截（禁止回退默认或列表首个模型），防三大风险：① **防花冤枉钱**（廉价/免费模型偷切为高价旗舰）；② **防数据隐私泄露**（本地 Ollama 停用偷切为公网 API）；③ **防效果与排障失真**。代价是删改模型后老会话需手动重选一次模型。
- **后台摘要/记忆 `resolveFallbackTarget`（[L47-L66](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/model/target.ts#L47-L66)）——允许宽松回退或静默跳过**：依次尝试原模型 → 全局默认 → 同供应商 `sessionModels[0]`，供应商停用则返回 `null` 静默跳过不打扰聊天；小盲区是若同供应商 `sessionModels[0]` 恰好是最贵旗舰模型，后台压缩会在无感知下调用它产生开销。

#### 4.9.4 云端 vs Desk `Model` 层优缺点全景对比与 5 大实锤隐患

| 对比方 | 核心优势（收益） | 实锤隐患与短板（Trade-off） |
|---|---|---|
| **云端 `xxl-ai-api`** | ① 分段超时（空闲读 `5min` / 总调用 `10min`）对深度思考与大代码生成更稳健；<br>② 同时支持 `ChatModel` 与 RAG `EmbeddingModel`；<br>③ 未用 `{session}` Header 时跨全站共享模型实例。 | ① **资源回收隐患**：`chatModelCache` 淘汰/过期未调 `openAiClient.close()` 释放 OkHttp 连接池；<br>② **一致性 Bug**：[SupplierApiTool.java#L226-L228](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/SupplierApiTool.java#L226-L228) 漏了去尾斜杠与裸地址补 `/v1`，导致后台测试连通 404 但聊天却能通；<br>③ `LlmChatTool` 810 行 + 16 参长签名重载，维护债高。 |
| **Desk `xxl-ai-desk`** | ① 4 文件 322 行极致 KISS；<br>② 本机/内网 Ollama 免 Key 开箱即用；<br>③ 前台 Fail-Fast / 后台降级隔离 + URL 归一化共用单一数据源 `providerUrl.ts`；<br>④ 2 分钟超时 + 5 次重试缩短断网等待。 | ① **实锤多模态 Bug**：[build.ts#L120](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts#L120) 写死 `input: ['text']` 导致工具图片在底层 `pi-ai` 被全部剥离丢弃；<br>② `120_000ms` 为整轮总超时而非空闲超时，长输出易满 2 分钟被误掐；<br>③ `withDefaultTimeout` 未覆盖 `completeSimple`，且 `completeText` 每次摘要/记忆都重建一次 `MutableModels`。 |

---

### 4.10 其余 8 组件双边源码速查卡（按 3 组分层编排）

> 说明：Harness **9/9 全组件**均已在前文完成双边源码级展开（`Loop` 见 `4.3`、`Content + Session` 见 `4.4`、`Tool` 回调见 `4.5`、`Tool + Runtime` 安全核心见 `4.6`、`Memory + Skill` 见 `4.7`、`Mcp` 见 `4.8`、`Model` 见 `4.9`），下面按 `4.2.1` 定义的 **3 组分层顺序**保留 8 个组件的高密度源码索引卡用于日常对照回查。

#### 4.10.1 Content（主干控制层 · 提示词装配、历史窗口与 Token 估算）

- **出场时机与输入/输出**：阶段 A（[turn.ts#L358-L373](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L358-L373)）接收会话配置与历史记录，输出固化 `systemPrompt` 与合法裁剪后的 `messages`；阶段 B 在 `worker/content/token.ts` 中依据已用 Token 输出 `systemTokens / toolTokens / messageTokens` 分项估算。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [ContentTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java)（344 行）<br>[ChatContextWindowTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ChatContextWindowTool.java)（181 行）<br>[PromptVariableTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/PromptVariableTool.java) | Main：[prompt.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/content/prompt.ts)（142 行）+ [serialize.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/content/serialize.ts)<br>Shared：[history.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/content/history.ts)（137 行）<br>Worker：[token.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/content/token.ts)（27 行） |
| **系统提示词装配** | `ContentTool#buildSystemPrompt(agent, session)` 读取数据库指令、合并记忆，并经 `buildAdvisors` 注入显式 RAG；`buildUserContent` 支持 `WORKSPACE_FILE_SCHEME = "xxl-ai-desk-file://"`；`PromptVariableTool` 替换变量 | `SystemPromptSources` 集中维护 8 类业务事实数据源，`PROMPT_SECTIONS` 按固定 **9 段**纯函数顺序渲染（`instruction` / `memory` / `summary` / `skill` / `mcp` / `resourcePermission` / `toolUsage` / `fileDelivery` / `interaction`），无工具时自动省略权限/工具/交付说明 |
| **历史裁剪与估算** | `loadHistory` 跳过未完成占位与重复本轮提问；`ChatContextWindowTool` 按 `MSG_OVERHEAD_TOKENS = 4` + `estimateTokens` 做滑动窗口预算评估 | `trimHistory` 限定 `HISTORY_MAX_MESSAGES = 50`、`HISTORY_MAX_CHARS = 120_000`（有摘要时 `keepAll=true` 保留全部增量）；向前跳过残余半轮、剥离 `thinking` 块，并由 `stripUnpairedToolCalls` 剔除崩溃遗留的悬空 `toolCall`；`token.ts` 按 CJK 约 `1` 字符/token、其余约 `4` 字符/token 估算 `contextBreakdownOf` |

- **差异动因与 Trade-off**：Desk 重度执行本地多轮工具调用，更容易在崩端后留下“只有 `toolCall` 没有 `toolResult`”的脏历史，因此 `history.ts` 专门做了 `stripUnpairedToolCalls` 防供应商报错；Desk 用固定 9 段纯函数防提示词拼接失控，代价是每次给模型增加新上下文事实都必须先扩展 `SystemPromptSources`。

#### 4.10.2 Session（主干控制层 · 状态机、指标投影、会话摘要与运行时缓存）

- **出场时机与输入/输出**：横跨阶段 A（变更状态为 `running`、取已有摘要）、阶段 B（在 Worker 按指纹缓存/重建 Pi `Agent`）、阶段 C（结算终态并异步触发超过 80% 上下文或 20 轮的会话压缩）。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [SessionStateTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/session/SessionStateTool.java)（302 行）<br>[SessionEventTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/session/SessionEventTool.java)（193 行）<br>[SessionResultTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/session/SessionResultTool.java)（87 行） | Main：[status.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/session/status.ts)（21 行）+ [main/session/summary.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/session/summary.ts)（219 行）<br>Worker：[worker/session/runtime.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/session/runtime.ts)（86 行）+ [worker/session/summary.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/session/summary.ts)（43 行） |
| **落库与状态投影** | **Harness 直接读写 Mapper**：`SessionStateTool` 直接更新 `xxl_ai_session`（`applyTurnCount`、增量投影与水位不一致全量重建）；`SessionEventTool` 提供 `startModel / snapshotModel / finishModel / startTool / finishTool / appendNotice`；`SessionResultTool` 回写结果与终止/截断/失败提示 | **SQL 零持有、经端口落库**：`status.ts#setSessionStatus` 作为单一状态出口；真正的 3 表写入与指标投影在 [sessionService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts)、[metricsService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/metricsService.ts)、[eventService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/eventService.ts)，通过 `HarnessSessionStore` 注入 |
| **实例缓存与长会话压缩** | 每次请求临时拼装 `ChatClient` 调用，无长驻 `Agent` 实例缓存；主要依赖历史窗口截断，无后台异步会话摘要 | `runtime.ts#acquireAgent` 按 `runtimeFingerprint` 缓存/重建 Pi `Agent`，并将 `activeAgents` 与缓存解耦（另用 `abortedSessions` 兜底“尚未建好就点中止”）；`summary.ts` 在上下文达 `SUMMARY_CONTEXT_RATIO = 0.8` 或达 `SUMMARY_TURN_LIMIT = 20` 轮时，以 `TRANSCRIPT_MAX_CHARS = 60_000` / `TOOL_TEXT_MAX_CHARS = 400` 后台无工具压缩为 `SESSION_SUMMARY_MAX_CHARS = 2000` 字符（见 [session.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/session.ts)），失败保留旧摘要 |

- **差异动因与 Trade-off**：Desk 桌面 Agent 经常出现超长编程/探索会话，单独做 **0.8 上下文 / 20 轮后台异步摘要** 能显著延长有效记忆跨度；代价是多一次异步 LLM 调用成本及摘要信息轻微失真风险。

#### 4.10.3 Model（底座安保层 · 模型构建、超时治理与统一补全入口）

- **出场时机与输入/输出**：阶段 A 在 Main 校验并解析目标供应商/模型配置（`resolveRuntimeTarget`）；阶段 B 在 Worker 把配置构建成注入了 2 分钟超时与本地免 Key 兜底的 Pi 模型实例，同时通过 `completeText` 服务摘要与记忆的一轮式补全。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [LlmModelFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java)（289 行）<br>[LlmChatTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmChatTool.java)（810 行）、`ModelStepListener.java`、`SupplierApiTool.java` | Main：[target.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/model/target.ts)（66 行）<br>Worker：[build.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts)（147 行）+ [invoke.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/invoke.ts)（78 行） |
| **模型构建与目标解析** | 基于 Spring AI 同时构建 `OpenAiChatModel`（开启 `streamUsage`）与 `OpenAiEmbeddingModel`；`CacheTool` LRU 缓存（上限 `CACHE_MAX = 1000`、`CACHE_EXPIRE = 5min`）+ `configFingerprint` 感知配置变更 | 只构建对话模型（Pi `MutableModels`，无 Embedding）；Main 侧 `target.ts` 区分严格解析（对话报错提示用户）与宽松回退 `resolveFallbackTarget`（摘要/记忆失败静默跳过）；Worker `invoke.ts#completeText` 统一承接记忆/摘要一次性补全 |
| **超时、本地兜底与 Header** | `REQUEST_TIMEOUT_POLICY` 分段控制：`CONNECT_TIMEOUT = 1min`、`READ_IDLE_TIMEOUT = 5min`、`REQUEST_CALL_TIMEOUT = 10min`；替换 `{session}` 占位符与 `USER_AGENT = "XXL-AI"` | `withDefaultTimeout` 强制覆盖 Pi/OpenAI SDK 的 10 分钟默认挂起，统一收敛为 `DEFAULT_REQUEST_TIMEOUT_MS = 120_000`（2 分钟）；`isLocalBaseUrl` 自动识别本机/私网地址并填充 `'not-required'` 免 Key；同样支持 `{session}` Header 占位替换 |

- **差异动因与 Trade-off**：云版允许单次长流最长 10 分钟、空闲 5 分钟断开，兼顾大文件生成；Desk 选择激进的 **2 分钟统一超时 + Loop 连续 5 次重试**，因为桌面用户在界面前对长时间无响应的容忍度更低，快速失败重试体感更可控。

#### 4.10.4 Runtime（底座安保层 · 沙箱隔离、进程托管与 HITL 交互桥）

- **出场时机与输入/输出**：阶段 A 收尾由 `host.ts` 拉起并路由 `utilityProcess` 消息；阶段 B 工具执行期间由 `sandbox.ts` 做路径鉴权、由 `hitl.ts` ↔ `interaction.ts` 挂起弹窗审批或按 `autonomous` 自动结算。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [RuntimePathTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimePathTool.java)（83 行）<br>[RuntimeToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java)（218 行）<br>[SkillShellTracker.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/SkillShellTracker.java)（88 行） | Main：[host.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/host.ts)（426 行）+ [interaction.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interaction.ts)（130 行）+ [interactionPolicy.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/runtime/interactionPolicy.ts)（29 行）<br>Worker：[sandbox.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/sandbox.ts)（194 行）+ [hitl.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/hitl.ts)（103 行）+ [runtime/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/runtime/index.ts) |
| **沙箱与进程安全** | **多租户服务端目录 + 子进程脱敏**：`RuntimePathTool` 隔离 `{runtime.root}/space_{spaceId}/...` 与 `workspace(spaceId, agentId, visitorId)`；`RuntimeToolFactory` 默认开启 `allow-public-shell = false` 剥离公网 Agent 的 `ShellTools`，并用 `SAFE_ENV_ALLOWLIST` 仅透传 18 个安全环境变量防 DB/Redis/云凭证泄露；`SkillShellTracker` 统一超时 `120_000L`ms 并回收后台进程 | **`utilityProcess` 托管 + 3 档路径沙箱**：`host.ts` 托管 Worker 生命周期（`MCP_REQUEST_TIMEOUT = 360000`、`GENERATE_REQUEST_TIMEOUT = 180000`）；`sandbox.ts` 实现 `read-only / workspace-write / full-access` 三档门禁，用 `canonicalize` 防软链接逃逸，用 `protectedRoots()` 硬拦截系统根目录及 `.ssh / .aws / .gnupg / .kube / .netrc / .git-credentials`，支持 `sessionTrusted` 本会话全部放行与 `guardPath / guardPaths` 批量合并弹窗 |
| **HITL 人机交互桥** | 以 `AskUserTool` 与服务端阻断为主（免登端不弹自批卡片） | **可挂起 Promise 跨进程桥**：Worker `hitl.ts#requestInteraction` 挂起工具协程并绑定 `AbortSignal`；Main `interaction.ts` 用 `requestId` 映射表切换 `waiting-confirm ↔ running` 状态并转发渲染层；定时任务触发的 `autonomous` 模式走 `resolveUnattendedInteraction` 自动结算，不弹 UI 也不伪造用户回答 |

- **差异动因与 Trade-off**：Desk 用“可挂起 Promise + `interactionPolicy`”把人工对话确认与定时任务无人值守收束在同一套协议上；代价是跨进程生命周期管理较重，必须在终止轮次和 Worker 异常退出时主动执行 `cancelInteractionsOf` / `cancelAllInteractions`，防止工具永久挂死。

#### 4.10.5 Tool（能力外挂层 · 内置工具装配、执行守卫与安全门禁）

- **出场时机与输入/输出**：仅存在于 Worker 侧（`main` 无对应逻辑），在阶段 B 重建 Agent 时按 `AgentToolSwitches` 与 `resourcePermission` 过滤装配工具集合与工具清单提示词，并在每次执行时附加中断/输出裁剪与命令检查。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | 上游原版：[ToolAssemblyTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolAssemblyTool.java)（68 行）、[ToolTraceCallback.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java)（123 行）、[ToolBinding.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolBinding.java)、[ToolCallEvent.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolCallEvent.java)、[ToolCallListener.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolCallListener.java)<br>本分支扩展：[ObservableToolCallback.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ObservableToolCallback.java)（299 行）、[ToolApprovalGuard.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolApprovalGuard.java)（373 行）、[AskUserTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/AskUserTool.java) | Worker：[assemble.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/assemble.ts)（32 行）+ [registry.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/registry.ts)（109 行）<br>[shellPolicy.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts)（258 行）+ `{fs,fsRead,fsWrite,shell,interaction}.ts` + `browser/tools.ts` |
| **装配模式** | 上游原版 `ToolAssemblyTool#build` 产出带来源 `ToolBinding`，交由 `LlmChatTool` 统一抹平 3 形态并套 `ToolTraceCallback` 旁路采集（详见 `4.5`）；本分支在外层改套 `ObservableToolCallback` | `registry.ts` 按固定顺序注册 5 个域工厂：`fs / shell / browser / skill / interaction`（`v1.9.0` 已删 `general.ts`，`skill` 恒启用）；先按 `AgentToolSwitches` 过滤，再按 `resourcePermission` 筛选 `ToolMeta`；`buildToolGuide` 同步把启用清单写入提示词防模型臆造工具 |
| **执行守卫与策略** | `ToolApprovalGuard` 面向公网/免登访客做物理阻断：剥离 SQL 单引号字面量与 `SQL_MYSQL_EXEC_COMMENT` / 块注释后识别写库与危险命令，命中返回 `DENIED_PREFIX = "PERMISSION_DENIED_READONLY"` **直接短路返回给模型**，不抛异常炸毁 SSE 流，也不向匿名访客弹审批 | `withExecutionGuards` 为每个工具套 `raceAbort`（中止即刻退出）与 `clipToolResult`（按 `meta.maxOutput` 裁剪）；`shellPolicy.ts` 纯函数提供 `detectDangerousCommand`（删根/格式化/提权/远端管道执行直接拒）与 `findOutsideTargets`（静态解析 `cd`/重定向/绝对路径/`~`/`..`，忽略 heredoc/注释/URL/`HARMLESS_DEVICE_PATHS`，触发越界审批） |

- **差异动因与 Trade-off**：公网云版对匿名访客必须**零信任硬拦截**；Desk 的操作者就是本机主人，因此保留了“危险命令硬拒绝 + 普通越界转人工审批”的弹性。代价是 `findOutsideTargets` 只检查静态路径，不求值 `$VAR` 或命令替换（避免过度误报或引入脆弱的 Shell 解释器）。

#### 4.10.6 Mcp（能力外挂层 · 连接托管、首字延迟预算与权限过滤）

- **出场时机与输入/输出**：阶段 A 从 Agent 过滤启用的 MCP 服务配置快照；阶段 B 在 Worker 按 2 秒预算连接并转换为 Pi 工具（超时后台 `late` 注入 `agent.state.tools`）；平时“测试连接/拉取工具列表”也经 Main 转发给 Worker 复用同一套连接缓存。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [McpClientTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java)（718 行）<br>[McpToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java)（152 行） | Main：[main/mcp/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/mcp/index.ts)（49 行）<br>Worker：[worker/mcp/runtime.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/runtime.ts)（58 行）+ [convert.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts)（162 行）+ [naming.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/naming.ts)（35 行） |
| **连接与超时策略** | 官方 Java MCP SDK 支持 Streamable HTTP / stdio，按 `mcpId + config` 指纹缓存连接、`tools/list` 单独缓存；`McpToolFactory` 桥接为 Spring AI `ToolCallback` | Main 侧的连通测试与工具列举全部经 `requestWorker` 转发到 Worker 复用连接缓存；`runtime.ts` 用 `withinBudget(task, MCP_DISCOVERY_BUDGET = 2000)` 并行等待 **2 秒**，超时不阻塞首字输出，由 `late` Promise 后台就绪后再追加进 Agent |
| **命名规范与权限裁剪** | `slugify(mcpName) + "__" + toolName`；由 Spring AI `ToolCallingAdvisor` 自动驱动 | `naming.ts` 统一 `mcp_{slug(服务)}_{slug(工具)}`，受主流供应商限制截断 `MAX_TOOL_NAME_LENGTH = 64` 并用 `uniqueToolName` 追加 `_2/_3` 去重；`convert.ts` 在 `read-only` 权限下只注册带 `readOnlyHint` 的工具，且 `buildToolDetails` 剥离图片 base64 仅留 `{ mimeType, bytes }` 防 SQLite 膨胀 |

- **差异动因与 Trade-off**：桌面端大量用户配置本地 `npx / uvx` stdio MCP 服务，冷启动动辄 5~10 秒；Desk 用 **2 秒装配预算 + 迟到追加**保住了首字延迟（TTFT），代价是超时服务在首轮第一步模型推理时还不可见，要到后续步骤或下一轮才生效。

#### 4.10.7 Skill（能力外挂层 · 存储真相源、按需加载与沙箱联动）

- **出场时机与输入/输出**：阶段 A 在 Main 过滤当前 Agent 选中的技能索引写入 `systemPrompt`；阶段 B 在 Worker 注册只读工具 `read_skill`，同时向文件沙箱注入 `{dataDir}/skills` 只读白名单，供模型按需读取技能正文与脚本。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [SkillSyncTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillSyncTool.java)（354 行）<br>[SkillToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillToolFactory.java)（125 行）、[SkillPathTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillPathTool.java) | Main：[main/skill/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/skill/index.ts)（18 行）<br>Worker：[worker/skill/tool.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/skill/tool.ts)（107 行） |
| **存储与同步架构** | **DB 真相源 + 共享磁盘物化同步**：`SkillSyncTool` 负责把数据库技能文件树物化到 `{runtime.root}/space_{spaceId}/skills/skill_{skillId}/`，通过 `.fingerprint`、跨节点 `.locks/skill_{skillId}.lock`、临时目录原子替换及 `SYNC_INTERVAL_SECONDS = 300` 守护线程同步多节点一致性 | **本地文件系统即真相源（零同步层）**：技能目录 `{dataDir}/skills` 本身就是权威存储，无需数据库物化与定时同步；`main/skill/index.ts` 只有 18 行，纯内存过滤当前 Agent 选中的技能 |
| **按需注入与权限边界** | `SkillToolFactory` 返回 `SkillToolSet(tool, directories)`，由 `RuntimeToolFactory` 把可读技能目录并入文件白名单 | `prompt.ts#skillSection` 仅注入技能名、单行摘要及“技能不得覆盖系统安全规则”防注入声明；`worker/skill/tool.ts#createSkillTools` 仅在有启用技能时注册只读工具 `read_skill`（三档权限均可用），同时 `{dataDir}/skills` 对沙箱读写命令直接信任免审批 |

- **差异动因与 Trade-off**：这是 9 个组件里**代码体量差距最大的一组**（云版 479+ 行跨节点同步 vs Desk 125 行纯本地直读）。云版为了支持后台编辑技能 + 多节点容器无状态扩容，必须承担“DB → 共享卷物化与文件锁”复杂度；Desk 把工作台搬回本机后，直接消除整套物化同步层，最直观体现了本地架构的 KISS 红利。

#### 4.10.8 Memory（能力外挂层 · 长期记忆维度、调度锁与定长提炼）

- **出场时机与输入/输出**：阶段 A 若全局开关打开，读取该项目当前记忆文本注入 `systemPrompt`；阶段 C 对话落库完成后在后台异步检查是否满足“空记忆或超 5 分钟冷却且有新消息”，满足则交 Worker 提炼并覆盖更新 `desk_memory`。

| 维度 | 云版 Java 实现 | Desk TS 实现 |
|---|---|---|
| **核心文件** | [MemoryTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryTool.java)（189 行）<br>[MemoryArchiveTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/memory/MemoryArchiveTool.java)（226 行） | Main：[trigger.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/memory/trigger.ts)（195 行）<br>Worker：[generate.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/memory/generate.ts)（39 行）<br>Shared：[memory/contracts.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/memory/shared/contracts.ts)（40 行） |
| **存储维度与触发方式** | **定时轮询 + Redis 锁（`Agent × visitor` 维度）**：`MemoryArchiveTool` 通过 `CyclicThread` 每 `TICK_MILLIS = 60_000L` 扫描，先抢 Redis `SETNX` 锁 `xxl:ai:memory:archive:lock`，再按 `last_msg_id` 水位线检查是否有新消息 | **回合结束事件驱动（`project` 维度）**：`trigger.ts#maybeGenerateMemory` 在对话收尾后异步检查：全局 `memoryEnabled` 开启、且记忆为空或距上次超过 `MEMORY_REFRESH_MS = 5 * 60 * 1000`（5 分钟）且有新消息；用内存 `generatingProjects` Set 防同项目并发覆盖 |
| **提炼模板与长度** | `MemoryTool#generate` 抽取 **5 个固定段落**（用户画像 / 偏好习惯 / 关键事实 / 目标与意图 / 近期进展），默认截断 `DEFAULT_MAX_LEN = 2000` | `trigger.ts` 提取用户/助手纯文本正文（排除思考/工具/失败/中止，最多 `TRANSCRIPT_MAX_CHARS = 60_000`），Worker `generate.ts` 以 `temperature = 0.2` 无工具提炼为 **4 个固定段落**（偏好 / 事实 / 决策 / 待办），截断 `MEMORY_MAX_CHARS = 2000` |

- **差异动因与 Trade-off**：云版多实例部署必须靠“轮询 + Redis 分布式锁 + `last_msg_id` 水位”防重复归档；Desk 单机无多实例竞争，采用“对话结束后触发 + 5 分钟冷却”，既避免空闲笔记本后台持续定时扫库唤醒，又能保证新沉淀的项目上下文在下一轮及时注入。

---

### 4.11 依赖倒置与组合根 `src/main/harnessWiring.ts` 源码解析

Java 工程习惯通过 `@Resource` 把 `AgentService`、`SessionService`、`ProviderService` 注入进 `Harness`；但在 TS 单向依赖规范中，**`modules/harness` 禁止直接 import 任何业务模块的 `main/` 实现**，防止循环依赖。

解决方案是**经典的端口-适配器（六边形架构）**，落地在 [harnessWiring.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/main/harnessWiring.ts) 与 [ports.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/ports.ts)：
- `HarnessDataSource`（只读数据源端口）：由 `harnessWiring.ts` 把 `getSession`、`getAgent`（内部调用 `agent/main` 的 `getAgentById` 转换）、`getProject`、`getProvider`（带已解密的 `apiKey`）、`getMemoryState`、`listSkills`（内部调用 `listSkillsForRuntime`）、`listMcpServers`（内部调用 `listMcpRuntimeConfigs`）、`getSettings` 等适配为纯快照 DTO 注入 Harness。
- `HarnessSessionStore`（落库端口）：注入 `beginTurn`（在 [harnessWiring.ts#L87](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/main/harnessWiring.ts#L87) 映射到 `chat/main` 的 `startTurn`，见 [ports.ts#L130](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/ports.ts#L130)）、`replaceTurnMessages`、`appendTurnMessages`、`appendTurnNotice`、`updateSessionStatus`、`saveContextUsage`、`saveSessionSummary`、`saveMemory` 及内存级 `isSessionActive`（防止已删会话的延迟流事件写出孤儿行）。
- `HarnessEventSink`（事件出口端口）：把 `ipc.send(CHAT_IPC.event, ...)`、`interactionRequest` 与 `interactionCancel` 注入 Harness。

> **架构对比思考**：Spring IoC 写起来更省代码，但容易隐藏模块间的反向引用；Desk 的显式组合根让依赖拓扑一目了然，代价是每当 Harness 需要读取新的业务字段时，必须同步更新 `ports.ts` 与 `harnessWiring.ts` 的快照转换函数。

---

### 4.12 一轮对话的跨进程全链路时序与 v1.9.x 三处核心改造

```mermaid
sequenceDiagram
    autonumber
    participant UI as "Renderer (ChatRegion / store)"
    participant Main as "Main (harness/main/loop/turn.ts)"
    participant Host as "Main Host (runtime/host.ts)"
    participant Wk as "Worker (worker/loop/index.ts)"
    participant DB as "SQLite (chat/main)"

    UI->>Main: "ipc invoke desk:chat:send (text, attachments)"
    Main->>DB: "beginTurn (映射 startTurn): 写用户消息 + 助手占位消息, 轮次 +1"
    Main->>Main: "buildSystemPrompt + buildHistory + 计算 runtimeFingerprint"
    Main-->>UI: "emit turn-start + status=running"
    Main->>Host: "runTurnRuntime(RunAgentInput)"
    Host->>Wk: "worker.postMessage(run)"
    Wk->>Wk: "acquireAgent(按指纹复用或重建) + assembleBuiltinTools + assembleMcpTools(2s预算)"
    loop "连续失败上限 5 次 (RETRY_DELAY_MS=3000)"
        Wk->>Wk: "agent.prompt(...) + withDefaultTimeout(120_000ms)"
        Wk-->>Main: "delta / thinking / tool_start / tool_end / checkpoint / retry / usage"
        Main->>DB: "checkpoint -> replaceTurnMessages; 3s 节流写流式草稿; usage -> 更新 context_json"
        Main-->>UI: "ipc send desk:chat:event + sessionMetrics"
    end
    Wk-->>Main: "done / error"
    Main->>DB: "终态结算 + metricsService 投影 -> desk_session.status"
    Main-->>Main: "异步触发 maybeCompressSession (摘要) + maybeGenerateMemory (记忆)"
```

重点精读 **v1.9.x 落地的三处核心源码改造**：
1. **`runtimeFingerprint` 装配指纹消灭多头缓存失效**：
   在云版早期，修改供应商/Agent/记忆需要手动发事件清理缓存；而在 Desk `turn.ts` 中，每次运行前直接对系统指令、记忆、摘要、SKILL、MCP、权限、工具开关、模型与供应商计算哈希指纹。配置变更后**无需配置模块去通知或销毁运行时**，下一轮进入 `worker/session/runtime.ts#acquireAgent` 时指纹不匹配即自动重建 Agent。
2. **连续 5 次重试与 `retry` 过程事件（[retry.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/retry.ts) + [worker/loop/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/loop/index.ts)）**：
   - `v1.9.0` 修复了此前把重试计数算成“整轮累计 5 次”的 Bug：只要模型有一次正常返回（非 `error`，哪怕是 `length` 截断续写），`failures` 计数器即清零；仅当连续抛出异常或 `stopReason === 'error'` 达到 `MAX_CONSECUTIVE_FAILURES = 5`（首次 + 最多 4 次重试，每次退避 `3000ms`）才终止为 `failed`。
   - `v1.9.1-SNAPSHOT` 进一步把重试过程从助手正文剥离为独立 `sink({ type: 'retry', message })`，经主进程 `appendTurnNotice` 写入 `desk_message_event`，保证助手最终正文干净。
3. **统一 2 分钟超时与本地免 Key 兜底（[build.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/model/build.ts)）**：
   - `withDefaultTimeout` 给 Pi 的 `stream` / `streamSimple` 统一注入 `DEFAULT_REQUEST_TIMEOUT_MS = 120_000`，覆盖底层 OpenAI SDK 默认的 10 分钟长挂起。
   - `isLocalBaseUrl` 自动识别 `localhost / 127.0.0.1 / 10.* / 192.168.* / 172.16~31.*`，为本地 Ollama 等免鉴权服务填充 `'not-required'` 避免 Pi 报错；同时支持 `{session}` 请求头占位替换（如 OpenCodeGo 的 `x-opencode-session`）。

### 4.13 架构 Trade-off 审视

- **收益**：`Worker` 进程完全不碰数据库，崩溃/强杀只影响当前内存态，不影响主进程和 UI；单轮互斥 + 延迟 `evictAgent` 避免了配置变更误杀正在等待审批的轮次。
- **代价**：`harnessWiring.ts` 随业务能力增加而承担较多 DTO 适配胶水代码；同时由于历史重建完全依赖主进程组装 `messages`，若跨进程字段（如附件或事件载荷）演进，需同步修改 `protocol.ts`、`ports.ts`、`turn.ts` 与 `worker`。

---

## 第五章：核心深挖二——`Session / Message / Event` 三表重构、实时指标与统一 `Step` 观测闭环

### 5.1 云端 `xxl-ai-api` 重构前是哪几张表？（演进根因拆解）

在 `v1.9.0` 之前（例如 `v1.8.1` 基线 `adaae46c` 的 `doc/db/tables_xxl_ai.sql`），云端 `xxl-ai-api` 的会话与对话其实**只有 2 张表**，且 Desk 端早期也是相同的“2 表 + 1 个外部 Trace 表”思路：

| 阶段 | 云端 `xxl-ai-api`（MySQL） | 核心字段与结构缺陷 |
|---|---|---|
| **重构前（`v1.8.1` 及以前：2 张表）** | 1. `xxl_ai_session`<br>2. `xxl_ai_session_msg` | - **`xxl_ai_session` 只有 6 列**（`id, agent_id, visitor_id, title, add_time, update_time`）：完全没有会话状态 `status`，也没有统计快照与上下文占用。<br>- **`xxl_ai_session_msg` 是“大宽表”**：把 `content`（最终输出）、`reasoning`（思考）、`turn_parts(LONGTEXT)`（本轮全部思考/工具/过程正文混排 JSON）、`turn_usage(LONGTEXT)`、`turn_steps(INT)`、整数状态 `status(0~4)` 全塞在同一条助手消息行里。 |
| **重构后（`v1.9.0+`：3 张表）** | 1. `xxl_ai_session`<br>2. `xxl_ai_session_message`<br>3. `xxl_ai_session_event` | - **`xxl_ai_session`**：补齐 `status`、`metrics_json`（轮次/步数/耗时/Token 汇总）、`context_json`（已用/窗口）。<br>- **`xxl_ai_session_message`**：瘦身为纯“用户提问 + 助手最终输出”的对话层（新增 `parent_message_id`、`attachments_json`、`started_at/ended_at`；保留云端扩展字段 `ext_json`）。<br>- **`xxl_ai_session_event`**：把一次生成过程中的**模型步骤、工具调用、运行提示、重试与错误**独立拆成多行事件（`event_type: model/tool/notice/retry/error` + `step_no` + `llm_data` + `tool_data` + `token_data`）。 |

**为什么要大动干戈从 2 张表拆成 3 张表？** 核心有 4 个工程痛点：
1. **大 JSON 不可独立索引与裁剪**：旧版 `turn_parts` 把模型请求、思考、多次工具入参/结果全揉进一个 `LONGTEXT`；既无法只清理过期请求体保留工具结果，也无法按“某一步/某一类事件”单独更新或查询。
2. **统计与状态每次都需要全表扫**：旧版 `xxl_ai_session` 没有任何指标字段，前端看总 Token、轮次、步数都要拉全部消息现算；重构后由 `metrics_json` 持久化快照，读会话列表直接出指标。
3. **难以干净承载重试（`retry`）与运行提示（`notice`）**：过去过程片段和最终输出混在同一条消息里，极易出现“步骤提示文本错漏进助手最终正文”的 Bug。
4. **消灭“消息表 + 独立 Trace 表”双写撕裂**：Desk 在 v1.5~v1.8 为了观测不得不再维护一张独立的 `desk_llm_trace` 表，导致聊天时间线和观测面板各解析一套数据；拆出 `Event` 表后，**事件表本身既是运行过程记录，也是可观测 Trace 的唯一数据源**，`desk_llm_trace` 顺理成章被彻底删除。

### 5.2 这三张表如何理解、是什么关系？（心智模型 + ER 图 + 真实数据行拆解）

#### 1. 一句话理解三表职责与关系

把一轮人机对话想象成**「医院看病（或餐厅点单）」**：
- **`Session`（会话表：`desk_session` / `xxl_ai_session`）＝ 整份病历 / 总账单头**：记录这是谁在什么项目、用哪个 Agent/模型/权限聊的天，以及**汇总统计**（一共聊了几轮、走了几步、花了多少 Token、上下文用了多少%、摘要是什么）。
- **`Message`（消息表：`desk_message` / `xxl_ai_session_message`）＝ 聊天界面上的气泡（只留“人问”和“AI 最终答”）**：一轮对话固定产生 **2 行**（1 行 `role='user'`，1 行 `role='assistant'`），助手消息通过 `parent_message_id` 指向本轮用户消息。**注意：中间调了 5 次工具、思考了 3 轮，都不会在 `Message` 表新增行！**
- **`Event`（事件表：`desk_message_event` / `xxl_ai_session_event`）＝ 助手生成最终回答前的“后台工作流水”**：全部挂在助手那一行消息下面（`message_id = assistant.id`），靠 **`step_no`（逻辑步骤号）** 分组：每次真实模型请求产生 1 条 `event_type='model'`（`step_no = 1, 2, ...`），该次请求触发的工具调用产生对应的 `event_type='tool'`（共享同一个 `step_no`），过程中的提示/重试产生 `notice` / `retry`。

```mermaid
erDiagram
    SESSION ||--o{ MESSAGE : "1 对 N (session_id)"
    MESSAGE ||--o{ MESSAGE : "1 对 1 问答配对 (parent_message_id)"
    MESSAGE ||--o{ EVENT : "1 对 N 过程流水 (仅助手消息: message_id)"

    SESSION {
        int id PK
        string status "idle/running/waiting-confirm/completed/failed/aborted"
        json metrics_json "turns, steps, modelMs, toolMs, *Tokens, lastEventId"
        json context_json "used, window, breakdown"
        string summary "会话压缩摘要"
    }
    MESSAGE {
        int id PK
        int session_id FK
        int parent_message_id "user为0; assistant指向user.id"
        string role "user | assistant"
        string status "completed/running/success/error/aborted/truncated"
        text content "用户输入 或 助手最终回答"
        json attachments_json "用户消息附件"
    }
    EVENT {
        int id PK
        int session_id FK
        int message_id FK "所属 assistant 消息 ID"
        string event_type "model | tool | notice | retry | error"
        int step_no "逻辑步骤序号: 仅真实模型响应计步"
        json llm_data "request / reasoning / response / context"
        json tool_data "toolName / toolSource / args / result / details"
        json token_data "input / cacheRead / output / reasoning / total"
    }
```

#### 2. 真实 1 轮 2 步落库实例拆解

假设用户发送：**“帮我读一下 README.md 并总结”**，Agent 先调用模型（Step 1）决定调工具 `read_file`，拿到文件内容后再调用模型（Step 2）输出最终总结。三张表的真实落库行如下：

1. **`desk_session`（1 行，id=10）**：
   - `status`: `'completed'`
   - `metrics_json`: `{"turns":1, "steps":2, "modelMs":1850, "toolMs":12, "inputTokens":3200, "outputTokens":140, "totalTokens":3340, "lastEventId":3}`
   - `context_json`: `{"used":3340, "window":1000000, "breakdown":{"systemTokens":650,"toolTokens":2100,"messageTokens":590}}`
2. **`desk_message`（2 行，严格一问一答）**：
   - **行 `#101`**：`session_id=10, parent_message_id=0, role='user', status='completed', content='帮我读一下 README.md 并总结'`
   - **行 `#102`**：`session_id=10, parent_message_id=101, role='assistant', status='success', content='该项目的核心功能是……'`（只存最终成品答案）
3. **`desk_message_event`（3 行，全部挂在 `message_id=102` 下）**：
   - **行 `id=1`**：`message_id=102, step_no=1, event_type='model', status='success'`（`llm_data` 含 Step 1 请求、思考与调工具指令；`token_data` 含本步消耗）
   - **行 `id=2`**：`message_id=102, step_no=1, event_type='tool', status='success'`（`tool_data` 含 `toolName='read_file'`, `toolSource='builtin'`, `args`, `result`）
   - **行 `id=3`**：`message_id=102, step_no=2, event_type='model', status='success'`（`llm_data` 含 Step 2 总结响应；**注意：因为两次真实模型响应，所以 `metrics_json.steps = 2`，工具不单独计步**）

#### 3. 云版 vs Desk 三表写入分工对比

| 职责 | 云版（`xxl-ai-api` Java） | Desk（`xxl-ai-desk` TS） |
|---|---|---|
| **写事件** | `SessionEventTool.java`（`startModel` / `snapshotModel` / `finishModel` / `startTool` / `finishTool` / `appendNotice`） | `chat/main/sessionService.ts`（`replaceTurnMessages` / `appendTurnMessages` / `appendTurnNotice`） |
| **投影会话指标** | `SessionStateTool.java`（`applyTurnCount` / `applyContextWindow` / `applyContextBreakdown` / 增量投影与水位不一致全量重建） | `chat/main/metricsService.ts`（同一 SQLite 事务更新 `metrics_json` / `context_json`，提交后 `emitSessionMetrics` 推送前端） |
| **历史与过期裁剪** | `xxl_ai_session_message` 保留 `ext_json` 兼容自研观测扩展字段；`xxl_ai_session_event` **只存不回填**（纯展示/观测/指标表，`ContentTool#loadHistory` 只读消息表） | `desk_message_event` **既存又回填**（历史真相源，详参 `4.4.2`）；`chat/main/eventService.ts` 启动时清理 >7 天的 `llm_data.request`，永久保留 `llm_data.response` 与 `tool_data` 用于历史重建 |

### 5.3 数据模型演进 Diff（Desk v1.5.0 → Desk v1.9.1 ↔ Cloud v1.9.1）

`v1.9.0`（Commit `c15a6376`）对会话数据模型进行了核心重构，使其与云版完全对齐：

| 表名 | Desk v1.5.0 旧形态 | Desk v1.9.1 新形态（[chat/main/schema.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/schema.ts)） | 云版对应表 |
|---|---|---|---|
| **会话表** | `desk_session`（无实时指标投影列，属性为 `permissionMode/humanMode/loopMode`） | 新增 `metrics_json`（轮次/步数/耗时/Token 分项/`lastEventId`）、`context_json`（`used/window/breakdown`）；属性统一为 `resource_permission` / `collaboration_mode` / `run_mode` | `xxl_ai_session` |
| **消息表** | `desk_message`（混存 `turn_id`、Pi 原始 `data` JSON 与中间工具消息） | **纯对话层**：只存用户输入（`attachments_json`）与助手最终输出；`parent_message_id` 指向本轮用户消息；`status`: `running \| success \| aborted \| error \| truncated \| ''` | `xxl_ai_session_message` |
| **事件表** | *不存在*（过程明细曾另建 `desk_llm_trace` 表） | **新建 `desk_message_event`**：按 `message_id` 与 `step_no` 挂载 `event_type`（`model \| tool \| notice \| retry \| error`）、`status`、`llm_data`、`tool_data`、`token_data`、`notice`、`error`、`duration_ms` | `xxl_ai_session_event` |
| **旧 Trace 表** | `desk_llm_trace`（仅开发者模式写入） | **彻底移除**（连同 `worker/model/trace.ts` 与旧「模型通讯」Tab 一起删除） | *已统一收敛* |

### 5.4 写入、投影、清理与历史重建四大机制

1. **三层持久化在三表下的落地（[chat/main/sessionService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/sessionService.ts)）**：
   - `startTurn`：发送瞬间即插入用户消息 + 助手占位消息，更新轮次。
   - `replaceTurnMessages`：Worker 每完成一条消息发 `checkpoint`，主进程在事务内重写本轮 `desk_message_event` 并同步助手输出快照；流式阶段每 3 秒写草稿；`appendTurnNotice` 把运行提示/重试事件附着到最新步骤（不单独计步）。
   - `deleteMessages`：删除用户消息时清理整轮，删除助手消息时只删自身与事件，并自动检查是否需要清空已被删除覆盖的 `summary*` 与 `context_json`。
2. **实时指标投影（[metricsService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/metricsService.ts)）**：
   - `aggregateEvents` 遍历事件计算 `steps`（仅 `event_type='model'` 且 `status='success'` 计步）、`modelMs`、`toolMs` 与各 Token 分项。
   - 更新指标与事件终态在**同一个 SQLite 事务**内完成，事务提交后调用 `emitSessionMetrics` 向渲染层推送完整快照（驱动底部 `SessionStatusBar` 实时跳动）；删除消息后调用 `rebuildSessionMetrics` 全量重算。
3. **7 天请求体裁剪（[eventService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/main/eventService.ts)）**：
   - `purgeExpiredEventPayloads()` 在主进程启动时执行（[src/main/index.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/main/index.ts)），**只清理超过 7 天的 `llm_data.request`**（仅观测调试用），**永久保留 `llm_data.response` 与 `tool_data`**，因为它们是下轮历史重建的唯一来源。
   - 注：`llm_data.request` 存的是整包 `{ systemPrompt, messages }` 上下文抓包快照，而非用户的单条原始提问（原始提问独立保存在 `desk_message` 中，详参 `4.4.1`），因此 7 天后置空不丢失任何聊天记录。
4. **历史重建与悬空清理（`sessionService.ts#buildHistory` + [history.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/shared/content/history.ts)）**：
   - 运行时不再从 `desk_message` 读原始 Pi JSON，而是把用户消息 + 附件工作区相对路径块 + 事件表中的 `llm_data.response` / `tool_data` 重新组装成对话历史；`stripUnpairedToolCalls` 会自动剥离进程崩溃留下的“有 `toolCall` 无结果”半截记录，避免上游模型接口报错。

### 5.5 渲染层与观测层共享的「唯一事件解析」：`Step` 模型

`v1.9.0` 最值得学习的设计之一，是用一套纯函数把落库事件转换为前端共用的两层模型（**轮次 → 步骤**）：

```text
desk_message + desk_message_event
       │
       ▼  chat/renderer/utils/turnSteps.ts#buildMessageSteps()   [唯一事件解析入口]
   Step[] (chat/shared/step.ts)
       ├──▶ chat/renderer/store/messageMapping.ts#mapAssistant()  ──▶ 聊天区时间线 (processOnly 过程正文 vs 最终正文严格分离)
       └──▶ toolPanel/observation/.../SessionConversationPanel.vue ──▶ 观测「会话轨迹」Tab (左树右详 + Telemetry)
```

- **标题、图标与参数摘要单一注册表**：统一维护在 [stepView.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/renderer/config/stepView.ts)；MCP 工具通过事件 `toolSource === 'mcp'` 区分并在卡片上展示「服务名 · 工具标题」。
- **为什么观测面板收敛为两 Tab（[ObservationPanel.vue](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/toolPanel/observation/renderer/components/observation/ObservationPanel.vue)）**：
  - **「会话信息」Tab**（`SessionInfoPanel.vue`）：直接读取 `desk_session` 上的设置、统计、Token、上下文与可手动编辑的会话摘要；
  - **「会话轨迹」Tab**（`SessionConversationPanel.vue`）：直接复用 `buildMessageSteps`，按消息倒序分页（每页 10 条 / 首页每 3s 轮询，切走即停），既能看到结构化步骤又能点开每一步模型的 `request / response / tokens / contextWindow`，无需再额外维护一套 `desk_llm_trace` 表与分页列表。

### 5.6 架构 Trade-off 审视

- **收益**：三表同源让聊天回放、底部 Token 状态条、观测轨迹三处数据 100% 一致，彻底根除了旧版“消息成功但 Trace 丢了”的撕裂感。
- **代价/注意点**：因为 `llm_data.response` 与 `tool_data` 承担历史重建而不可清理，长期重度使用的工具大输出会沉淀在 `desk_message_event` 中使单文件 SQLite 增长（虽然 `toolkit.ts#clipToolResult` 在执行期已按 `maxOutput` 裁剪，且 `eventService.ts` 会清 7 天前的 `request`）。此外由于 Desk 不做 DDL 增量迁移，大版本升级跨表结构变更仍会触发旧库备份重建。

---

## 第六章：其余核心域速览矩阵（高密度索引，按需跳转）

除上述两大核心外，Desk v1.9.1 的其余新增与重构模块可按下表快速定位与对照：

| 领域模块 | v1.5.0 → v1.9.1 核心变化 | 云版对标关系 | 关键源码落位（`xxl-ai-desk/src/modules/`） |
|---|---|---|---|
| **定时任务（Schedule）** | 新增整套桌面调度系统：`croner` 引擎 + 单链巡检（30~600s）+ 过期补偿（`ignore`/`runOnce`）+ 阻塞策略（`skip`/`force`）+ `powerSaveBlocker` 防休眠 + 无人值守 `autonomous` 结算 + 非法配置主动落日志 | 云版目前 TODO 规划中（Desk 领先实现） | `schedule/shared/{contracts,rule}.ts`<br>`schedule/main/{taskJob,inspection,keepAwake,runner,runLog,runState}.ts`<br>`harness/main/runtime/interactionPolicy.ts` |
| **HITL 与沙箱 & 发送队列** | `PermissionPanel` / `ChoicePanel` 重构为 `ApprovalPanel`（淡红） / `QuestionPanel`（黄，1~10 题 `1/N`）；状态归一 `answered/allowed/declined/autonomous/cancelled`；`guardPaths` 合并多次越界；新增运行中**会话发送队列** | 云版在 v1.9.1 对齐 HITL 与发送队列 | `harness/shared/interaction.ts`<br>`harness/worker/runtime/{sandbox,hitl}.ts`<br>`chat/renderer/components/interaction/{InteractionPanel,ApprovalPanel,QuestionPanel}.vue`<br>`chat/renderer/store/queue.ts` |
| **长期记忆（Memory）** | 从 `plugin/project` 拆出独立 `plugin/memory` 与 `desk_memory` 表；新增全局开关 `memoryEnabled` 与扩展中心「长期记忆」CRUD 页 | 对齐云版 `xxl_ai_memory` 独立管理 | `plugin/memory/{shared,main,preload,renderer}`<br>`harness/main/memory/trigger.ts`<br>`harness/worker/memory/generate.ts` |
| **会话文件上传与卡片交付** | 对话通过系统对话框上传文件至 `<project>/tmp`（移除自动回收副本），持久化 `desk_message.attachments_json`；`FileCard.vue` 与 `MarkdownBlock` 渲染一致卡片，支持系统默认应用预览与「另存为」下载；`desk-file://` 解析媒体 | 与云版工作区文件预览/下载同步上线 | `common/shared/fileTypes.ts`<br>`toolPanel/file/{shared/upload,main/fsService}.ts`<br>`chat/renderer/components/FileCard.vue`<br>`platform/main/saveFileService.ts` |
| **内置工具目录 & 供应商** | 扩展中心新增只读「内置工具」目录（`fs/shell/browser/interaction`）；9 家预设供应商；浏览器工具新增非前台截图舞台 `browserStage.ts` 与动作可视化 | 对齐云版内置工具在线查看 | `plugin/tool/renderer/{catalog,pages}.ts`<br>`settings/provider/main/providerService.ts`<br>`toolPanel/browser/main/browserStage.ts` |
| **AppCenter（笔记 / 工具箱）** | 应用市场与我的应用共用 `AppCard.vue`；`note` 新增前进/后退状态缓存 `editorStateCache.ts` 与 MarkText 风格主题；**新增离线 `toolbox`（6 款本地工具）** | Desk 桌面工作台特有生态 | `appCenter/appCenter/shared/registry.ts`<br>`appCenter/apps/note/renderer/components/CodeEditor/{editorStateCache,editorThemes}.ts`<br>`appCenter/apps/toolbox/renderer/{config/tools,components/tools/*}.vue` |
| **Bot 助理（v2.0.1）** | 新增常驻型个人助理：`desk_bot*` 三表、独立 `bot/worker/entry.ts` 子进程、`decision.ts` 无工具严格 JSON 规划/验收、`delegation.ts` 委派子会话与 `supervisor.ts` 防死循环巡检 | 云版目前未建 Bot 实体（Desk 领先落地） | `bot/main/{ddl,schema,botService,decision,delegation,supervisor,taskService}.ts`<br>`bot/worker/entry.ts`<br>`bot/renderer/pages/{chat,tasks,config}/index.vue` |
| **本地知识库（v2.0.0）** | 扩展中心新增离线文档解析（`@firecrawl/anydoc`）+ `/embeddings` 向量化 + SQLite `BLOB` 存储 + `desk_agent.kb_ids` 绑定与主进程前置 RAG 检索事件 | 对齐云版 `RagTool` / `DocumentParseTool` / `RagTraceAdvisor` | `plugin/knowledge/{shared,main,preload,renderer}`<br>`plugin/knowledge/main/{documentParse,embedding,retrievalService,knowledgeDocService}.ts`<br>`harness/main/loop/turn.ts` |
| **会话渲染 LRU 隔离（v2.0.0）** | `useRecentSessions.ts`（上限 10）隔离挂载近期会话与工具面板，切走草稿即清理，兼顾切换零卡顿与内存上限 | 对应云版 `useChatDraft` + 会话视图隔离 | `chat/renderer/composables/useRecentSessions.ts`<br>`chat/renderer/components/ChatRegion.vue` |
| **Shell 写意图静解析（v2.0.0）** | `shellPolicy.ts` 按命令语义精确识别写类操作数、重定向与输出长参，过滤 `/dev/null` 与卷根 `df /`，降低审批打扰 | 对齐云版静态安全思路，Desk 精细度更高 | `harness/worker/tool/shellPolicy.ts` |

### 6.1 v1.9.1 → v2.0.1-SNAPSHOT 桌面端四大架构亮点

在合入 `upstream/master`（`4b8a9ba4..c125fa36`）后，桌面端在架构设计上新增了 4 个典型工程亮点：

1. **Bot 助理的“监督者 vs 执行者”职责硬隔离**：
   - 分层明确：Agent 是能力、Session 是一次会话、Schedule 是触发时机、**Bot 是承载独立身份与记忆、对目标拆解与结果验收负长期责任的主体**。
   - [decision.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/bot/main/decision.ts#L1-L87) 的 `planTask` / `reviewStep` 采用无工具单次补全 + 严格 JSON 校验（温度 `0.2`），不让 Bot 直接操作文件系统；执行统一经 [delegation.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/bot/main/delegation.ts#L26-L80) 创建/复用 `triggerType = 'bot'` 标准会话交付 Harness 执行，直接复用整套沙箱与审批守卫，并由 [supervisor.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/bot/main/supervisor.ts#L10-L21) 以 `BOT_MAX_STEPS`、`BOT_MAX_STEP_ATTEMPTS`、`BOT_MAX_REPLANS`、`BOT_MAX_PROGRESS_FAILURES` 多重硬熔断兜底防死循环。
2. **“零外置中间件”的克制本地 RAG 设计**：
   - 桌面端不绑 Milvus / Docker / Qdrant，靠 **`@firecrawl/anydoc` 离线转 Markdown（[documentParse.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/knowledge/main/documentParse.ts)） + SQLite `BLOB` 存 `Float32Array` + 主进程余弦相似度（[retrievalService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/knowledge/main/retrievalService.ts)）** 闭环；支持同模型查询向量缓存与单库异常自动写入 `degraded` 降级。
3. **写意图级静态命令分析（降 HITL 审批噪音）**：
   - [shellPolicy.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L17-L71) 区分全写类命令（`rm/mkdir/chmod/tee`）、末参目标类（`cp/mv/ln/rsync`）、就地改写类（`sed/perl -i`）、`>` 重定向与 `--output` 等长参数，放行读取参数、`/dev/null` 等无害设备与 `df /` 等裸卷根目录，仅在真实写盘或危险命令时弹窗拦截。
4. **会话渲染 LRU 隔离与云本模型同构**：
   - [useRecentSessions.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/chat/renderer/composables/useRecentSessions.ts) 以 36 行代码维护 `RECENT_SESSION_LIMIT = 10` 的保活窗口，兼顾高频切换零卡顿与内存可控；同时 `Message/Step/Event`、`resourcePermission`、知识库事件在云版与 Desk 两边趋同，后续对比学习与双向移植成本显著下降。

### 6.2 对比差异深挖：云版 vs 桌面端三大收敛设计

针对 `v2.0` 中两端表面命名趋同、但底层实现机制截然不同的三块核心能力，直接按源码差异对照：

| 趋同模块 | 相同点（概念与模型同构） | 云版（`xxl-ai-api` / `xxl-ai-ui`）实现差异 | 桌面端（`xxl-ai-desk`）实现差异 | 差异根因与学习提示 |
|---|---|---|---|---|
| **1. `Message / Step / Event`** | 两端统一为 `1 Message → N Step（模型请求+工具） → M StepItem`；共用同构 `turnSteps.ts` 与 `StepTelemetry` 口径，最终正文只取末步模型正文 | 经 Redis Stream + SSE 推送，支持断线重放 `resetLiveTurn`；管理端 [SessionTrace.vue](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-ui/src/modules/business/chat/components/SessionTrace.vue) 与自研 `TraceInspectorDrawer` 并存 | 经 Electron `IPC` 直推；直接落库 Pi-AI 原始多内容块（`text` / 未脱敏 `thinking`），按显式 `turnId` 聚合；观测区复用 `Step[]` | 云版强调无状态断点续传；桌面端直存 SDK 原始块结构 |
| **2. `resourcePermission`** | System Prompt 软约束（[ContentTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/content/ContentTool.java#L145-L154) vs [prompt.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/content/prompt.ts#L94-L105)）+ `READ_ONLY` 下剥离 Shell 与文件写工具 | 挂在 **Agent 级**，仅开放 `0 READ_ONLY` / `1 WORKSPACE_WRITE`（`FULL_ACCESS` 注释预留）；硬裁剪在 [RuntimeToolFactory.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/RuntimeToolFactory.java#L106-L143) 只裁内置 `fs/shell`（外加 Fork `[SEC-002]`），**未按 `readOnlyHint` 过滤写类 MCP 工具** | 挂在 **Session 级**，完整开放 3 档（含 `full-access`）；**四层纵深拦截**：① 内置工具目录过滤（[registry.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/registry.ts#L86)）；② **MCP 按 `readOnlyHint === true` 过滤**（[convert.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/mcp/convert.ts#L106)）；③ `sandbox.ts` 越界拉起 `ApprovalPanel`；④ `shellPolicy.ts` 写意图分析 | 云版替公网访客兜底且无实时运维审批弹窗；桌面端保护本机真实文件系统且有 GUI HITL 承接 |
| **3. 知识库事件（RAG）** | 均建模为 `toolSource = 'rag'` 的工具事件，归属 `Step 1`（首个模型请求前），记录检索词、命中片段与耗时；支持 `doc/docx/ppt/pptx/pdf/txt/md` | **Spring AI AOP 装饰器链**：[RagTraceAdvisor.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/rag/RagTraceAdvisor.java#L29-L89) 包装 `QuestionAnswerAdvisor`，在 `before()` 钩子中按库分别发射 `KnowledgeRetrieval` 事件；向量存储为 `RedisRagTool` / `MilvusRagTool`（Fork 叠加 `RagBm25Tool` 混合 RRF） | **主进程显式前置编排**：[turn.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/main/loop/turn.ts#L110-L163) 在拉起 Worker 前一次查完所有关联知识库，发出聚合 `search_knowledge` 事件（单库失败发 `notice` 降级），手动拼入提示词上下文 | 云版复用 Spring AI Advisor 钩子；桌面端受限于「Worker 不碰 SQLite」铁律，必须在 Main 进程先检索再传参 |

### 6.3 知识库底层拆解：联网/本地 Embedding 接口与扫描版 PDF 拒收 OCR（含云版对比）

很多读者易把“桌面端本地知识库”误解为软件内嵌了离线向量模型和 OCR 引擎。实际入库与解析链路如下：

```text
原文件 (.pdf/.docx/.pptx/.md)
  ──▶ [1] parseDocument()   (@firecrawl/anydoc 离线解析，ocr: 'reject')  ──▶ 清洗后 Markdown 存 desk_knowledge_doc.content
  ──▶ [2] splitContent()    (按 chunkSize / chunkOverlap 切分文本块)     ──▶ string[] chunks
  ──▶ [3] embedTexts()      (POST {baseUrl}/embeddings，每批 16 条)     ──▶ number[][] vectors
  ──▶ [4] encodeVector()    (Float32Array 原始字节流)                    ──▶ SQLite desk_knowledge_chunk.embedding (BLOB)
```

1. **为什么仍依赖“联网 / 本地 Embedding 接口”？（[embedding.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/knowledge/main/embedding.ts)）**
   - `xxl-ai-desk` 安装包**未内嵌任何 Embedding 模型权重或推理引擎**（避免 Electron 包体膨胀数百 MB～GB 级并陷入跨平台显卡兼容泥潭）。
   - `resolveEmbeddingConfig` 校验所选模型类型为 `'embedding'` 后，通过 `fetch` 调用标准 OpenAI 兼容协议 `POST {baseUrl}/embeddings`：
     - **联网路径**：选阿里云百炼、硅基流动、智谱等在线供应商，分片文本出网换取向量（按量计费、断网不可用）；
     - **本地路径**：由用户本机自行运行 **Ollama**（`http://127.0.0.1:11434`，如 `qwen3-embedding:0.6b`）等兼容服务，纯离线请求回环地址。
   - **工程细节与隐患**：`embedBatch` 每批固定 `16` 条、超时 `60s`，按服务端返回的 `index` 重排防乱序，并校验返回数量与批内维度一致；写入时将 `number[]` 转为 `Float32Array` 字节流（1024 维仅 4KB）存 `BLOB` 并记录 `embedding_dim`。**坑点**：检索时 SQL 仅校验 `embedding_dim` 相等，若在同知识库切换“维度相同但模型系列不同”的 Embedding 模型而不重建向量，语义空间不一致会导致检索得分完全失真且无报错。
2. **为什么“不支持扫描版 PDF 的内置 OCR”？（双端源码实证对照）**
   - 文本型 PDF 内含字符编码流可直接抽取；扫描版 PDF 每页本质是一张位图，**无文本层**，必须靠 OCR/视觉模型识别像素。
   - **桌面端**（[documentParse.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/knowledge/main/documentParse.ts#L50-L58)）：`txt/md` 直接读文件，其余格式调用 `@firecrawl/anydoc` 的 **`toMarkdown(path, { ocr: 'reject' })`**，发现缺少文本层的页面立刻抛出 `needsOcr` 与具体页码 `error.pages` 拒绝入库。
   - **云版对比**（[DocumentParseTool.java](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/rag/DocumentParseTool.java#L38-L46) + [pom.xml](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/pom.xml#L107-L111) + [Dockerfile](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-api/Dockerfile)）：云版同样**未实现扫描版 PDF 解析也未使用 OCR**（基础镜像 `eclipse-temurin:17-jre` 无 `tesseract-ocr`，仅靠 `TikaDocumentReader` 抽纯文本，上限 200 万字符；纯空白直接抛 `"未解析出文本内容（扫描版 PDF 需要 OCR，暂不支持）"`）。
   - **混合 PDF 行为差异**：面对“既有文字页又夹杂纯图片扫描页”的混合 PDF，桌面端 `anydoc` 会因部分页缺文本层而**整份拒收**（更严谨不静默丢页）；云版 Tika 因整体非空**不会报错，但会静默丢弃所有图片页文字**（易埋下漏召回盲区）。后续补齐 OCR 相比捆绑传统 Tesseract，更轻量的演进路线是将缺文本层页面转图片交由已配置的 VLM（多模态视觉模型）转 Markdown。

### 6.4 v2.0.1 架构 Trade-off 与生产盲区审视

- **本地 RAG 规模天花板**：[retrievalService.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/plugin/knowledge/main/retrievalService.ts#L58-L91) 在主进程一次性读取目标库全部同维 chunk 做内存遍历计算余弦相似度，无 ANN 索引也无 BM25 词法混合；数千分片内轻量快捷，数万分片以上会阻塞主进程事件循环，且精确报错码/专有名词召回弱于云端混合 RRF。
- **Shell 静态分析防误操作不防恶意绕过**：[shellPolicy.ts](file:///e:/code/spring-ai-project/juejin-gitee/xxl-ai-workbuddy/xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts#L6-L8) 明确不处理 `$VAR` / `$(...)` 动态展开，也不能拦住 `python -c`、`node -e` 等脚本内部写盘；定位是减少常规操作的审批噪音。
- **Bot Token 放大与弱模型阈值**：多步任务会叠加「Plan + 执行轮次 + Review + 重试/重规划 + 总结」的 Token 成本，且 `decision.ts` 依赖纯文本解析 JSON，小模型易触发解析失败；常驻巡检在应用退出后暂停。
- **SQLite 升级数据迁移缺口**：大版本结构变更（如 `v2.0` 新增知识库与 Bot 表）仍会触发旧库备份重建，虽经 `syncProvidersFromBackup` 保住了供应商与 GLM API Key，但旧会话、记忆、知识库与 Bot 数据不会自动迁入新库，后续极需引入版本号驱动的增量 `ALTER TABLE` 迁移。

---

## 第七章：L1 → L4 平滑动手闯关实战手册（v1.9.1 全新命题）

> **实战原则**：不先做破坏性大改。每关严格对照 [SKILL.md](../.agents/skills/xxl-ai-desk/SKILL.md) 的分层约束与落位清单，改动后必须用标准命令过编译与构建门禁。

### 闯关 L1（纯渲染层破冰）：为 `toolbox` 新增第 7 款本地工具

- **学习目标**：熟悉 Vue 3 `<script setup>`、`ToolPane` 公共外壳、Toolbox 目录驱动注册机制与中英文双语 i18n 成对维护，不涉及主进程与 IPC。
- **需求描述**：在「工具箱」的 `data`（或 `text`）分组下新增一款离线工具，例如 **「UUID / 随机串生成器」**（支持批量生成 UUID v4、大小写/去连字符开关、一键复制）或 **「Cron 表达式解析预览器」**。
- **文件落位清单**：
  1. `xxl-ai-desk/src/modules/appCenter/apps/toolbox/renderer/components/tools/UuidTool.vue`（新建组件，复用 `ToolPane.vue` 与 `CopyButton.vue`）
  2. `xxl-ai-desk/src/modules/appCenter/apps/toolbox/renderer/config/tools.ts`（在 `TOOLBOX_TOOLS` 注册新条目）
  3. `xxl-ai-desk/src/modules/appCenter/apps/toolbox/i18n/zh.json` 与 `en.json`（成对补充标题、描述与按钮词条，禁止硬编码中文）
- **通关自检**：
  - 跑 `npm run type-check` 与 `npm run build` 零报错；
  - 启动 `npm run dev`，从「应用市场」启用并打开工具箱，左侧导航可见新工具，切换与复制交互正常，无控制台错误。

### 闯关 L2（Worker 工具与沙箱扩展）：新增受 `guardPath` 保护的只读内置 `AgentTool`

- **学习目标**：掌握 Harness `Tool` 组件的 TypeBox 参数声明（`@earendil-works/pi-schema`）、`guard` 路径沙箱、三档权限过滤、`registry.ts` 输出裁剪以及 `Step` 视图映射。
- **需求描述**：在文件读取工具域新增一个只读工具 `file_stat`（返回指定文件/目录的体积、修改时间、类型与文本行数统计），在 `read-only` / `workspace-write` / `full-access` 三档下均可用，且对敏感目录与外部路径遵循现有 `createGuard` 规则。
- **文件落位清单**：
  1. `xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts`（使用 `obj/str` 定义 `file_stat`，`meta: { group: 'fs', readOnly: true, resourcePermissions: ALL_RESOURCE_PERMISSIONS, requiresApproval: false }`）
  2. `xxl-ai-desk/src/modules/chat/shared/step.ts`（在 `STEP_KINDS` 与 `TOOL_KIND_BY_NAME` 中登记 `file_stat: 'fileStat'`，或归入文件类映射）
  3. `xxl-ai-desk/src/modules/chat/renderer/config/stepView.ts` 与 `xxl-ai-desk/src/modules/chat/i18n/{zh,en}.json`（配置工具展示标题与图标）
  4. `xxl-ai-desk/src/modules/plugin/tool/renderer/catalog.ts`（可选：同步更新内置工具产品目录展示）
- **通关自检**：
  - 在只读模式（`read-only`）下发起对话让 Agent 统计项目内某文件行数，确认调用成功且结果按 `Step` 折叠展示；
  - 尝试指向不存在路径，确认返回工具错误文本而不是导致 Worker 崩溃。

### 闯关 L3（三表事件与统一 `Step` 渲染贯通）：扩展 `desk_message_event` 提示事件闭环

- **学习目标**：吃透 Desk 最核心的跨进程事件流：**Worker `HostEvent` → Main `turn.ts` → `sessionService.ts`（`desk_message_event`）→ `turnSteps.ts` → 聊天时间线 & 会话观测双端消费**。
- **需求描述**：当单轮对话内上下文估算占用超过 `75%`（或工具连续调用次数达到某阈值）时，由运行链路下发一条提示，最终在聊天过程区（`processOnly`）与观测「会话轨迹」树中都能看到对应节点与详情。
- **文件落位清单**：
  1. 排查链路：`harness/shared/event.ts`（`HostEvent` 的 `notice` 事件） → `harness/main/loop/turn.ts`（消费 `usage` 或 `notice` 触发 `store.appendTurnNotice`） → `chat/main/sessionService.ts#appendTurnNotice`
  2. 渲染适配：`chat/renderer/utils/turnSteps.ts#buildMessageSteps` → `chat/renderer/store/messageMapping.ts` → `toolPanel/observation/renderer/components/observation/SessionConversationPanel.vue`
  3. 国际化词条：`harness/i18n/{zh,en}.json`（若由主进程生成提示文本）
- **通关自检**：
  - 验证事件正确写入 `desk_message_event`（`event_type='notice'`）且**不增加** `desk_session.metrics_json.steps` 计数（规则：只有真实模型响应才计步）；
  - 验证提示只出现在过程区与观测轨迹中，不污染助手最终正文 `desk_message.content`。

### 闯关 L4（毕业综合闭环）：按「分组 → 领域」规范落地完整业务子模块

- **学习目标**：完整走通 Desk 的标准模块「6+4 件套」与 5 大显式组合根装配，具备独立新增全栈桌面端业务模块的能力。
- **需求描述**：在 `plugin` 分组下新增一个轻量级业务子模块 `plugin/snippet`（常用提示词片段管理：名称、分类、内容、启用状态、创建时间，支持增删改查与在对话中一键插入或列表检索）。
- **文件落位清单（严格按 `SKILL.md §1.2.1`）**：
  1. **契约层** `modules/plugin/snippet/shared/{contracts,ipc,api,index}.ts`（通道命名 `desk:snippet:*`）
  2. **主进程层** `modules/plugin/snippet/main/{schema,ddl,snippetService,ipc,index}.ts`（定义 `desk_snippet` 表，注意所有非主键字段带 `DEFAULT`，避免破坏结构检查）
  3. **预加载层** `modules/plugin/snippet/preload/index.ts`
  4. **渲染层** `modules/plugin/snippet/renderer/{store.ts,pages/index.vue,components/*,index.ts}`
  5. **国际化层** `modules/plugin/snippet/i18n/{zh,en}.json`
  6. **组合根装配（5 处显式注册）**：
     - `src/main/db.ts`（注入 `SNIPPET_DDL`）
     - `src/main/ipc.ts`（调用 `registerSnippetIpc(ipc)`）
     - `src/preload/index.ts` 与 `src/preload/deskApi.ts`（挂载 `snippet: snippetApi`）
     - `src/renderer/src/shell/config/nav.ts` & `src/renderer/src/shell/router/index.ts`（登记扩展中心菜单与路由）
     - `src/renderer/src/shell/i18n/index.ts`（合并渲染层词条）
- **通关自检**：
  - 完成 CRUD 操作并重启 Desk 验证 SQLite 持久化与 Schema 零冲突；
  - 跑通全量 `type-check`（含 `--noUnusedLocals --noUnusedParameters`）与 `npm run build`。

---

## 第八章：Java 工程师高频“水土不服”十大避坑与验收命令

### 8.1 十大高频思维惯性避坑表

| 常见踩坑 | Java 惯性原因 | 正确做法（Desk 硬约束） |
|---|---|---|
| **1. 在 `renderer` 里 `import fs`** | Java 任何包都能调用 `Files.readString()` | 渲染层无 Node 权限，系统 I/O 一律走 `window.desk`（即 `@modules/common/renderer/api`） |
| **2. 把 `Proxy` / 类实例 / `Error` 传过 IPC** | Java RMI/Jackson 习惯直接传复杂对象或响应式包装 | Electron IPC 走结构化克隆，传 Vue `ref`/数组代理（如上传附件 `attachments`）必报 `An object could not be cloned`，发送前转纯普通对象 |
| **3. 忘记写 `await` 导致异步时序错乱** | Java 阻塞调用习惯按顺序往下写 | 返回 `Promise<T>` 的函数必须显式 `await` 或 `void` 标记，异常在 `try/catch` 内处理 |
| **4. 把单域跨进程 DTO 塞进 `common/shared`** | Java 习惯建大而全的 `common-dto` 包 | 跨进程但只服务单域的 DTO 放 `modules/{domain}/shared`；≥2 域共享且无业务规则才进 `common` |
| **5. 跨模块直接 import 对方内部文件** | Java 习惯直接 `@Resource` 注入任意子包 Service | 跨模块只允许 `import ... from '@modules/{domain}/{shared,main,preload,renderer,worker}'` 公共入口，禁止跳过 `index.ts` |
| **6. 界面或 Worker 报错硬编码中文** | 习惯直接 `throw new BizException("参数错误")` | 所有用户可见文案（含 Worker 工具/运行时错误）必须成对写入 `{zh,en}.json` 并走 `t()` / `translate()` |
| **7. 供应商 `models` 字段传纯字符串数组** | 兼容旧版习惯或简化测试构造 `["glm-5.3"]` | `v1.9.1` `providerService.ts#normalizeModel` 只接受 `{ id, contextWindow, type }` 对象，纯字符串会被静默丢弃 |
| **8. 修改 `ddl.ts` 忘记测试旧库行为** | 云版习惯执行 `ALTER TABLE` 补丁脚本 | Desk 启动做内存 DDL 比对，不兼容时自动备份旧库并**重建空库**；新增列需提供 `DEFAULT` 值，升级测试先备份本机 `%APPDATA%\xxl-ai-desk\xxl-ai-desk.sqlite` |
| **9. `npm install xxx` 带上 `^` 或 `~`** | Maven 写死版本但忽略 npm 默认行为 | `AGENTS.md` 规定 `package.json` 必须精确版本号，新增/升级后手删 `^`/`~` 并同步 `package-lock.json` |
| **10. 在 Windows 原生重构时被 `node-pty` 卡住** | 误以为必须从源码编译所有原生依赖 | `node-pty` `1.1.0` 在缺少 VS Spectre 库时 `install-app-deps` 会报错，但自带 N-API `prebuilds/win32-x64/pty.node`，`electron-builder` 打包 Windows 时使用 `--config.npmRebuild=false` |

### 8.2 提交 PR 前的标准化验收命令

```powershell
Set-Location "xxl-ai-desk"

# 1. 全量类型检查（Node 主进程/Worker + Vue 渲染进程）
npm run type-check

# 2. 未使用变量与参数清理检查（对照 AGENTS.md / SKILL.md 要求）
npx tsc --noEmit -p tsconfig.node.json --composite false --noUnusedLocals --noUnusedParameters
npx vue-tsc --noEmit -p tsconfig.web.json --composite false --noUnusedLocals --noUnusedParameters

# 3. 生产构建校验（验证主进程、Preload 与渲染层打包产物无误）
npm run build

# 4. 启动本地桌面端实测（支持挂载 CDP 端口用于 Playwright 自动化回归）
npx electron-vite dev --remoteDebuggingPort 9333

# 5. 提交物干净度校验（确认未误提交 out / release / node_modules / sqlite 临时文件）
Set-Location ..
git status -s
git diff --stat
```
