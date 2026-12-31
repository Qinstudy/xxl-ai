# XXL-AI 设计原则、架构思想与可迁移工程规范手册

> **文档定位**：基于 `xxl-ai`（Spring Boot + Spring AI + Vue3 云版平台及 `dev-cloud` v1.5 演进实践）沉淀的可直接迁移至新项目的工程宪法。覆盖**顶层设计原则、6 大可迁移架构范式、研发与编码硬规范、AI 原生仓库协同三件套及新项目落地清单**。
> **适用范围**：企业级 Java（Spring Boot / Spring AI）+ Vue3（TypeScript / Element Plus）前后端分离业务系统与 AI Agent 开发平台（不含桌面端 `xxl-ai-desk`）。

---

## 一、 顶层设计原则（4 条元原则）

### 1. KISS 优先与「第三次再抽象」（Rule of Three）
* **规则出处**：[AGENTS.md](../AGENTS.md)
* **核心做法**：
  * 优先编写最直接、可读性最高的实现，能删就删；
  * 同一段逻辑出现**第三次**时再抽取公共 helper 或抽象类；两处相似但业务边界不同的代码允许暂时保留；
  * **严禁为“假想的未来复用”预建抽象层**（如只有单个实现类的 Service 接口之外再包一层无意义 Factory/Delegate/Manager）。

### 2. 单一职责与纵向业务切片（Vertical Slice）
* **核心做法**：一个文件、函数、组件只承担**一个变更理由**；渲染、校验、交互、状态与底层 SDK 调用混在一起时立即拆分。
* **目录落位哲学**：业务模块按领域**纵向自包含**（后端 `business/{module}` 聚合 `controller/service/mapper/model/enums`，前端 `modules/business/{module}` 聚合 `pages/api/types`），修改单一需求时无需在数十个水平分层目录中来回跳转。

### 3. 克制中间件与单包单端口交付（Pragmatic Monolith）
* **核心做法**：
  * **拒绝过度拆包**：不盲目拆分成 8~9 个 Maven 子模块，保持 `xxl-ai-api` 高内聚单体，靠包边界与规则约束替代物理拆库成本；
  * **克制外部依赖**：将基础设施严格锁定在 `MySQL + Redis + Milvus` 最小集合，不因局部特性轻易引入 Elasticsearch、Neo4j 或重型分布式编排引擎；
  * **双态一体交付**：开发期前后端分离独立启停（API `8080` + UI `3000`），部署期通过 `sync:dist` 将前端产物内嵌至 `classpath:/static/` 配合 **Hash 路由**，免除 Nginx SPA 回退配置，实现单 Jar 单端口开箱交付。

### 4. 微创演进与「失效拐点」意识
* **核心做法**：优先复用已有表结构、协议通道与工具抽象做微创扩展（例如复用 `xxl_ai_session_msg.ext_json` 承载 Run 状态机与 Trace；把 SubAgent 包装成 `FunctionToolCallback` 零侵入复用 ToolCalling 循环；用 2 张内聚表完成 Eval 评测闭环）。
* **工程纪律**：每一个轻量级克制方案，在上线前都必须明确写清它的**失效拐点（Inflection Point）**，避免后续团队把阶段性折中误当成永久方案：

| 克制设计方案 | 现阶段工程收益 | 失效拐点（越过即须重构演进） |
| :--- | :--- | :--- |
| **`xxl_ai_session_msg.ext_json` 内聚 Run** | 零新建 `chat_run` 表，历史回显一次查出 | 需要按 `toolName` / `subAgent` 做跨会话 SQL 聚合账单，或工作流进入长程多步挂起恢复 |
| **`RagBm25Tool` 读穿内存缓存（`dev-cloud`）** | 零外部搜索引擎，MySQL 为真源，重启自动懒重建 | 单库超出 `10000` 分片截断上限、多实例集群要求秒级删密同步，或需要词组级中文分词 |
| **`SubAgentTool` 单门面并行无状态（`dev-cloud`）** | 零状态泄漏，线程池真并发提速，Depth=1 防循环死锁 | 子任务需要主/子 Agent 多轮反复追问修正，或接入小参数模型难以稳定输出嵌套 JSON Schema |
| **消息正文 `content` 沿用 MySQL `TEXT`（64KB）** | 兼容旧表结构，零表迁移成本 | 业务放开超 65KB 大段源码/日志直接粘贴进单轮对话 |

---

## 二、 6 大可迁移核心架构范式

### 范式 1：`Business`（业务编排）与 `Harness`（运行时底座）正交双铁律

```mermaid
flowchart LR
    UI["前端业务模块 (modules/business/*)"] --> API["业务控制与编排层 (business/{module})"]
    API --> Harness["运行时支撑底座 (business/harness/*)"]
    Harness --> Ext["底层 SDK 与中间件 (Spring AI / Milvus / Redis / MCP)"]
    Harness -. "按 ID 只读配置元数据" .-> Mapper["业务 Mapper / Service"]
```

* **层职责界定**（详见 [xxl-ai SKILL](../.agents/skills/xxl-ai/SKILL.md)）：
  * **`business/{module}`**：承接全部 `@RestController` 对外入口、多租户空间校验（`space_id`）、参数合法性校验、业务状态持久化与 DTO 组装。**严禁**直接依赖 Spring AI / Milvus / MCP SDK / Redis 原生客户端。
  * **`business/harness`**：承接 LLM 模型工厂、对话流与队列、RAG 向量化/检索、MCP 连接、Skill 沙箱、供应商探测等纯运行时支撑（命名优先 `XxxTool / XxxFactory / XxxClient`）。**严禁定义任何 `@RestController`**、不耦合租户权限校验、不私建业务元数据表。
* **判定口诀**：管「谁能看、改什么状态、怎么暴露接口」放 `business`；管「怎么调模型、怎么连协议、怎么管流和沙箱」放 `harness`。

---

### 范式 2：「连接生命周期」与「生成生命周期」双流异步解耦

* **核心痛点**：传统单体 Agent 将 HTTP/SSE 线程直接绑定在模型 `Flux` 推理流上，刷新页面、移动端息屏或网关超时会瞬间掐断推理，造成**已生成 Token 丢失 + 重复触发计费**。
* **可迁移方案**（参考 [ChatStreamTool.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java)）：
  1. **任务投递与结果消费分离**：请求线程将任务 `XADD` 写入任务队列后立即返回或打开无状态 SSE 转发器；后台 Worker 消费组（`XREADGROUP`）驱动 LLM 与多轮工具调用。
  2. **带 TTL 的增量结果流**：Worker 产出的多模态事件帧（`thinking` / `message` / `reference` / `tool` / `usage` / `artifact` / `trace` / `done` / `error`）全部写入按 `msgId` 隔离的结果流并持续刷新 TTL，**禁止生成完结后立即 `XDEL`**。
  3. **无状态断点续传**：前端断线重连携带 `lastEventId` 访问 `/chat/resume`，转发器直接从结果流断点之后 `XREAD` 补推，零重复调用模型。
  4. **分布式演进红线**（多节点集群必补）：任务入队前需做 `XLEN` 预检熔断防止 `maxlen` 静默裁剪丢任务；PEL 超时认领不能只依赖临时互斥锁，必须结合**数据库持久化终态幂等校验**（已非生成中状态直接 `XACK` 跳过），根绝崩溃接管导致的二次计费。

---

### 范式 3：「持久化真源（Persisted Truth）」与「模型输入投影（Prompt Projection）」分离

```mermaid
flowchart TD
    DB["数据库真源 (xxl_ai_session_msg 原文 + ext_json 快照)"] --> Proj["运行期上下文投影装配"]
    Sys["静态前置: SystemPrompt + 变量 + 长期记忆"] --> Proj
    Hist["中部历史: JTokkit 预算裁剪后的历史原文"] --> Proj
    Rag["动态后置: 当轮 RAG 检索片段拼接至末尾 UserMessage"] --> Proj
    Proj --> LLM["发往大模型的临时投影 (保护 Prefix KV Cache)"]
```

* **分离原则**：
  * **持久化真源**：数据库只记录不可篡改的原始对话事实（用户原话、助手正文、工具证据与 Trace 快照），**严禁把运行期临时拼装的 RAG 检索资料写回用户原话或历史消息列**。
  * **模型输入投影**：每次推理前动态装配上下文，遵循**「静态前置、动态后置」**：
    * 头部放稳定的 `SystemMessage`（角色指令 + 动态变量槽位 + 长期记忆）；
    * 中部放经分词器（如 [ChatContextWindowTool.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatContextWindowTool.java) 采用 JTokkit `cl100k_base`）预算裁剪后的完整 `user-assistant` 历史原文；
    * 尾部将当轮动态召回的 RAG 切片通过 `RagTool#buildContextualQuestion` 拼入当前 `UserMessage`（[RagTool.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/rag/RagTool.java)），保护前序历史与系统前缀的 **Prefix KV Cache**。
* **配套边界认知**：
  * **滑窗失效权衡**：逐轮剔除最旧 1 轮的滑动窗口一旦触顶，剩余历史前缀每轮都在前移仍会导致历史缓存失效；超长会话需进一步演进为“批量段落淘汰”或“锚点摘要替换”。
  * **跨轮指代边界**：因上一轮 RAG 切片不带入下一轮，短代词追问（如“它的重试次数是多少？”）依赖检索前的**多轮查询改写（Contextual Query Rewriting）**。
* **Run 状态机与 Trace 关系建模**：

| 维度 | Run 状态机（控制面） | Trace 链路追踪（观测面） |
| :--- | :--- | :--- |
| **职责** | 管控单次执行的生命周期与终态收敛（`RUNNING` ➔ `COMPLETED` / `FAILED` / `CANCELLED`） | 记录执行黑盒全貌（`spans` 瀑布图、`toolTraces`、`references`、`tokenUsage`、`logs`、`artifacts`） |
| **联动方式** | 复用助手占位消息主键 `msgId` 充当 `runId`，前端停止、队列防重都看状态机 | [TraceCollector.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/TraceCollector.java) 随 Run 生命周期同步采集，终态一并序列化落入 `ext_json` |

---

### 范式 4：「配置指纹自失效（主）+ 写后显式驱逐（辅）」双保险缓存

* **问题根因**：AI 平台存在多级强引用缓存链路（`SupplierRuntime` ➔ `ChatModel/EmbeddingModel` ➔ `MilvusVectorStore`、`McpSyncClient`、磁盘物化 `Skill` 目录）。只靠写操作后清一级缓存，极易被二级缓存截留导致改完 API Key 或模型 URL 后继续报 401（双级缓存死锁）。
* **可迁移双保险模式**（参考 [LlmModelFactory.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/llm/LlmModelFactory.java)、[SkillToolFactory.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillToolFactory.java)）：
  1. **读侧配置指纹自失效（主防线）**：在缓存条目上绑定不可变签名（如 `configSignature(baseUrl, apiKey, modelName, headers)`、`.fingerprint` 文件或 `System.identityHashCode(embeddingModel)`）；命中缓存时先比对指纹，不一致立即销毁重建——**天然支持多节点集群感知**。
  2. **写侧显式驱逐（辅防线）**：业务 Service 在修改或删除供应商、模型、知识库、MCP 或 Skill 后，同步调用对应 `harness` 工具的 `evict(...)` 立即清除本机缓存。

---

### 范式 5：统一装饰器拦截与沙箱基线差分（Decorator & Baseline-Diff）

1. **统一工具装饰器**（[ObservableToolCallback.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ObservableToolCallback.java)）：
   * 用一个实现了 `ToolCallback` 的装饰器统一包装 `@Tool` POJO（经 `ToolCallbacks.from`）、MCP 工具、Skill 工具与 SubAgent 工具，集中收口 4 件事：
     * **执行前推帧保活**：向结果流推送 `RUNNING` 状态帧，避免长耗时工具期间前端 SSE 与结果流静默超时；
     * **耗时与异常埋点**：自动记录入参/出参摘要（1000 字符）与毫秒耗时写入 `TraceCollector`；
     * **输出截断保护**：返回给大模型上下文的结果统一截断（如 16000 字符），防单个工具输出撑爆上下文窗口；
     * **统一错误透传**：捕获异常并转化为模型可读的提示，支撑模型自愈或优雅降级。
2. **沙箱基线差分归档**（[SkillArtifactTool.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/skill/SkillArtifactTool.java)）：
   * **Run 前**：同步完工作沙箱后采集交付物基线指纹（文件大小 + 修改时间 + CRC32），避免把技能自带文件误判为新产出；
   * **Run 后**：对比基线筛选新增或修改的交付物，**拷贝**（不移动，保留现场供追问续改）到会话隔离目录 `session_{sessionId}/run_{msgId}`；全程禁跟符号链接并校验规范路径边界，防目录穿越。

---

### 范式 6：约定优于配置（枚举驱动零路由 RBAC & 动态枚举字典）

* **菜单与权限代码化**（[XxlRoleEnum.java](../xxl-ai-api/src/main/java/com/xxl/ai/api/framework/constant/enums/XxlRoleEnum.java)）：下线繁琐的菜单表与角色关联表，在角色枚举 `buildRoleResources` 中集中装配菜单 `url` 与权限标识；前端 `loadView` 按 `url` 自动寻址组件。**新增业务模块无需修改前端路由表，也无需跑菜单初始化 SQL**，所有权限变更均为清晰可 Review 的 Git Diff。
* **枚举字典自动扫描**：业务枚举实现统一接口 `IEnum(getCode, getTitle)`，后端一次扫描缓存对外提供 `/system/dict/loadEnumItem`，前端通过 `useEnumOption('XxxEnum')` 自动渲染下拉选项，避免为每个状态枚举建字典表或重复硬编码数组。

---

## 三、 研发流程与编码硬规范（可直接迁入团队规范）

### 1. 需求落盘与方案先行规范（Spec-Driven）
* 动代码前，在 `xxl-ai-spec/{yyyyMMdd}-{business}/` 下建立需求目录，至少沉淀：
  * `方案.md`：包含「需求相关、数据库设计、菜单/授权、后端改造、前端改造、验证结果/变更记录」6 大块；**需求未确认不写代码，验证完成后回填验收结果**；
  * `{business}-table.sql` / `{business}-init.sql`：需求级 DDL 与初始化脚本。

### 2. 依赖锁定与字符集确定性规范
* **依赖版本绝对精确**：`pom.xml` 与 `package.json` 一律写精确版本号（如 `1.1.0`、`2.9.1`），**禁止使用 `^`、`~`、`*` 或版本区间**；用到关键传递依赖（如 `jtokkit`）时必须显式声明固定版本。
* **SQL 防乱码硬约束**：所有 `.sql` 脚本首行必须包含 `SET NAMES utf8mb4;`；无论是通过 Docker 容器 CLI 还是宿主机客户端导入中文 SQL，必须显式带上 `--default-character-set=utf8mb4`，防止 `latin1` 默认连接字符集导致中文注释与种子数据永久乱码。

### 3. 后端开发 6 件套与编码约定
* **标准 6 件套落位**：`Entity`、`DTO + Adaptor`、`Mapper.java`、`Mapper.xml`、`Service + ServiceImpl`、`Controller`，业务接口方法序统一为 `pageList / load / insert / delete / update`。
* **参数通道与返回约定**：
  * 简单标量、分页（`offset` 默认 0、`pagesize` 默认 10）及查询条件走 URL 参数（`@RequestParam`）；
  * 实体新建/修改 DTO 与批量删除 `List<Long>` 一律走 JSON 请求体（`@RequestBody`）；
  * 统一返回 `Response<T>`，业务校验失败返回 `Response.ofFail("可读提示")`；所有管理端接口强制加 `@XxlSso` 鉴权。
* **注释与命名规范**：类名大驼峰、变量/方法小驼峰、常量全大写下划线、布尔属性禁止 `isXxx` 前缀；文件顶部一行功能说明 + 空行 + `@author 作者 yyyy-MM-dd`；方法用 `/* xxx */`、属性注释在右侧垂直对齐。

### 4. 前端 3 件套与 Vue3 编码约定
* **同模块三件套**：`src/modules/business/{module}/` 下严格收拢 `types/index.ts`（实体 + `Query` + `ListQuery`）、`api/index.ts`、`pages/index.vue`，不向外暴露多余 barrel。
* **三段式 `<script setup>`**：按 `ref data` ➔ `fun` ➔ `page init` 分区组织（分隔线 `/* --- 区域 --- */`）；**一律使用 `ref`**（禁用 `reactive` 与 `toRefs` 解构）；页面状态统一收敛为 `queryParams`、`table`、`formState` 三大对象；分页查询统一走 `usePageParams` 转 `offset/pagesize`。

### 5. 国际化（i18n）铁律
* 所有用户可见文案（提示、按钮、表头、校验语、错误返回）必须经 `t('key')` 引用，**禁止硬编码中文**（代码注释除外）。
* 词条在 `zh.json` 与 `en.json` **成对维护**；通用词复用 `common.*`，模块特有词按 `{domain}.{module}.*` 组织；带参数文案使用 `t('key', [v])` 或 `t('key', { name })` 插值，禁止字符串拼接。

### 6. 安全隔离与运行时资源回收底线
* **多租户全链路隔离**：业务资产表与看板聚合统计 SQL 强制带 `space_id` 过滤，入口校验空间归属。
* **公开端防越权与防 RCE**：免登录公开接口严禁信任明文 `visitorId`/`sessionId`，需配合签名令牌（如 HMAC `X-Visitor-Token`）与服务端归属强校验；公网发布态 Agent 默认剥离宿主机 `ShellTools` 执行能力，并对子进程环境变量实行**最小权限白名单过滤**（而非脆弱的黑名单屏蔽）。
* **子进程与连接回收**：外部 Shell 进程通过 `SkillShellTracker` 登记注册，在对话结束、异常或用户点击 `/chat/stop` 时统一强杀回收，杜绝僵尸进程泄漏；流式底层调用显式绑定超时时间（如对齐 `streamTimeout`），不被 HTTP Client 默认 60s 静默掐断。

---

## 四、 AI 原生仓库协同三件套与新项目迁移清单

在人机协同开发 `xxl-ai` 的过程中，形成了一套可零成本复制到任何新项目的 **AI-Native 代码库文档结构**：

| 层级 | 文件位置 | 职责边界 | 设计目的 |
| :--- | :--- | :--- | :--- |
| **第一层：全局总纲** | `AGENTS.md` | 仅放跨项目/跨模块通用设计原则、命名注释约定、i18n 铁律与 Skill 索引 | **极简常驻**，避免把冗长脚手架细节塞进每轮对话基础上下文 |
| **第二层：领域技能** | `.agents/skills/{mode}/SKILL.md` | 收录该技术栈的目录树、分层边界、代码骨架、运行命令与验收 Checklist | **按需加载**，让 AI 动手改代码前精准对齐项目规范并直生等价代码 |
| **第三层：需求留痕** | `{project}-spec/{yyyyMMdd}-{biz}/` | 存放单次需求的 `方案.md`（先确认后编码）与专属 SQL 脚本 | **过程可溯**，使每次架构取舍、DDL 变更与验证结果均有据可查 |

### 新项目迁移落地 10 项快速检查表

- [ ] 建立极简根目录 `AGENTS.md`，写明设计原则、依赖精确锁定、i18n 与注释规范
- [ ] 为核心技术栈编写专属 `SKILL.md`（固化分层边界、后端/前端文件骨架与验收清单）
- [ ] 建立 `spec/{yyyyMMdd}-{biz}/` 机制，强制执行「先对齐方案与 SQL ➔ 再编码 ➔ 再回填验证」
- [ ] 划定 `business` 与 `harness` 正交边界，保证 AI/LLM SDK 不渗透进业务 Service 与 Controller
- [ ] 对话流采用「任务队列 + 结果流 + 断点续传」，不将 HTTP 请求线程物理锁死在模型推理上
- [ ] 落库对话原话（真源）与发送给模型的上下文（投影）彻底解耦，并按「静态前置、动态后置」保住前缀缓存
- [ ] 所有外部模型、向量库、MCP 与技能缓存均自带配置指纹校验与写侧 `evict`
- [ ] 通过统一工具装饰器收口保活推帧、耗时 Trace、结果截断（防爆窗）与异常封装
- [ ] 确定性工程逻辑（分块、Token 预算、融合排序、鉴权、路径防穿越）100% 覆盖无需真实模型的快速单测并接入 CI
- [ ] 对每个轻量克制方案提前记录「失效拐点」与多实例/高并发下的后续演进触发条件
