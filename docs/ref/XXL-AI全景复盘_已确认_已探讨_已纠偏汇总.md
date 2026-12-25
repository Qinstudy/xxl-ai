# XXL-AI（云端）全景复盘汇总：已确认、已探讨与人机双向纠偏全景透视

> **复盘背景与跨对话索引**：
> 本文由早期两阶段复盘全面升级至 `xxl-ai` 云端（`xxl-ai-api` + `xxl-ai-ui`）全周期演进版本（`v1.0 → v1.5 → v1.8.1 / v1.9.1 → v2.1.1-SNAPSHOT`，当前基准提交 `14a870dd`），深度穿透并系统整合了以下 **四阶段共 15 段核心实战对话**：
> - **第一阶段（架构解剖与一线实测）**：[项目分析与汇总报告](conversation://7cf7fd1e-c824-4850-8589-3916879c8fb3) · [XXL-AI 实测（Docker Redis / 高德 MCP / Issue）](conversation://7fd0bd2b-c711-47e2-a16b-6989fd83a4e9) · [访客隔离、看板越权与 RAG 阈值剖析](conversation://40ee883b-a854-4978-ae40-d87c38c4e1bd)
> - **第二阶段（模型/缓存/大版本升级与可观测落地）**：[端云架构与模型/供应商 Trade-off](conversation://fe40ca05-f2af-45ea-8812-5c7394e7537f) · [PR #5/#6、DB 迁移、MCP 生态与可观测落地](conversation://e57ff46b-20b2-465d-8526-54de61c70ab2) · [RAG 治理、调试探针与 SubAgent 演进方案](conversation://1ccc9a0b-3fdf-4494-b247-1ef3234116ae)
> - **第三阶段（二期特性页面 E2E、PR 拆分与认知校准）**：[旧库增量升级、SubAgent/动态变量/工作流/评测实测](conversation://8c41425a-2cf6-40cc-91f5-b693202aa0fa) · [主子 Agent 与 aiagentdemo 对比](conversation://e3a1be9d-d154-4137-9022-8bf276696ad3) · [PR 拆分、三梯队分支与 Fork Issue 治理](conversation://ccab61d1-ac75-48c1-8c82-baa9972c3afb) · [Agent 知识验证与工程规范手册沉淀](conversation://049d2931-baa2-45d3-b6ea-c9126c6e0eee) · [上下文公众号文章对照与云端角色核验](conversation://90ec3267-c510-4298-9ad5-98f137b4774b)
> - **第四阶段（HITL 落地、上游 1.8~2.1 融合与时区排雷）**：[HITL P0/P0.5 落地与二期 E2E](conversation://3d7f310c-d927-4a62-88d7-2e647780c4af) · [PR #8 解冲突、PR #7 关闭与 1.8~1.9 融合/时区排雷](conversation://5268d276-aed3-41e6-a290-0ebc7e8c8ac2) · [双端对比、原版 ToolTraceCallback 与 2.0.1 融合](conversation://f3e271be-3236-4750-bcd2-14835e341b9e) · [2.1.1 合并与新旧 MySQL 归档回填](conversation://860c1862-9856-4234-8819-2f0db9412a8d)
>
> **关联已落盘核心资产**：
> - [07-XXL-AI设计原则_架构思想与可迁移工程规范手册.md](./07-XXL-AI设计原则_架构思想与可迁移工程规范手册.md) · [XXL-AI-Desk对比差异学习与实践手册-v2.0.md](./XXL-AI-Desk对比差异学习与实践手册-v2.0.md)
> - [XXL-AI-Desk全景复盘_已确认_已探讨_已纠偏汇总.md](../desk/XXL-AI-Desk全景复盘_已确认_已探讨_已纠偏汇总.md)
> - 第一梯队待发 PR 草稿（本地隔离目录 `docs/pr-drafts/tier1/`）：[01-fix-mcp-windows-stdio.md](../pr-drafts/tier1/01-fix-mcp-windows-stdio.md) · [02-feat-rag-text-splitter.md](../pr-drafts/tier1/02-feat-rag-text-splitter.md) · [03-fix-security-skill-sandbox.md](../pr-drafts/tier1/03-fix-security-skill-sandbox.md) · [04-fix-security-visitor-hmac.md](../pr-drafts/tier1/04-fix-security-visitor-hmac.md) · [05-feat-agent-model-options.md](../pr-drafts/tier1/05-feat-agent-model-options.md)
>
> 全文按照 **【已确认的】**、**【已探讨的】** 与 **【已纠偏的（AI 纠偏用户 vs 用户反向纠偏 AI）】** 三大维度进行全景式结构化归纳。

---

## 模块一：【已确认的】（Confirmed Facts & Architectural Pillars）

经过全链路源码审计、工位真实部署、单元测试验证、页面 E2E 回归与上游 PR 闭环，已经 **100% 确立的 12 大云端技术真相、设计基石与落地方案**：

### 1. 并发流式基石：Redis Stream 双流解耦、活动心跳与无损续传
* **确立事实**：请求节点不与大模型保持长连接阻塞，仅在 MySQL 插入占位记录后将任务投递至任务流（`xxl:ai:chat:task`）；后台 Worker 消费组并发调度 LLM，增量写入结果流 `xxl:ai:chat:result:{msgId}`（当前主干收口于 [ChatTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatTool.java)、[ChatTaskQueueTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatTaskQueueTool.java)、[ChatSseMessageQueueTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatSseMessageQueueTool.java)）。
* **确立事实**：网关任意节点均可通过 `XREAD` 转发 SSE；刷新或断线时携带 `lastEventId` 请求 `/chat/resume` 从断点重放，不丢内容、不重复消耗 Token。
* **v2.1 演进强化**：上游新增生成活动心跳（[ChatAliveTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/loop/ChatAliveTool.java)），过程事件节流续期、终态清除，超时收尾与未确认任务认领均跳过有心跳的在途任务，彻底解决长程任务 `30min` 误判超时与 `31min` 被重复认领问题；前端 SSE 自动续传且不再误杀后端生成；并调大 Spring AI 工具调用限额，突破 `Tool call limit (40)` 中断瓶颈。

### 2. 框架分层双铁律：`business` 完备 CRUD 与 `harness` 9 组件标准化
* **确立事实**：`business/{module}` 囊括全部 Controller、Service、Mapper、Model，所有对外操作入口一律由 Controller 暴露并校验空间归属；`business/harness` 为纯运行时支撑底座，**不定义任何 Controller、不做空间归属校验**，业务层单向依赖 `harness`。
* **v1.8+ 标准化收口**：上游将 `harness` 统一整理为固定 **9 个组件包**（`loop / content / session / tool / runtime / model / memory / mcp / skill`）；内置文件及终端工具收敛为 `read / write / edit / bash` 精简集合；上游原版在 `LlmChatTool` 内使用 123 行的 [ToolTraceCallback.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolTraceCallback.java) 配合 [ToolBinding.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/tool/ToolBinding.java) 归一化套壳 3 类 Spring AI 工具形态（`ToolCallback` / `ToolCallbackProvider` / `@Tool` POJO）。

### 3. 统一三表模型与零冗余 `Step / StepItem` 视图
* **确立事实**：上游 `v1.9+` 将会话与轨迹模型收敛为 **`xxl_ai_session` / `xxl_ai_session_message` / `xxl_ai_session_event`** 三表（与桌面端同构，见 [tables_xxl_ai.sql](../../doc/db/tables_xxl_ai.sql)）；消息表仅存 `user` / `assistant` 两角色，无协议级 `role = tool` 行。
* **确立事实**：前端不建冗余 `step` 表，统一由 [turnSteps.ts](../../xxl-ai-ui/src/modules/business/chat/utils/turnSteps.ts) 与 [step.ts](../../xxl-ai-ui/src/modules/business/chat/types/step.ts) 实时构建 **`1 Message → N Step → M StepItem`** 模型，供聊天过程区与会话轨迹观测共用；自研分支（`feature/web-trace` / `dev-cloud`）则验证了复用 `xxl_ai_session_msg.ext_json` 承载 Run 状态机（控制面）与 `TraceCollector`（观测面）的微创方案。

### 4. 技能与工具本质 & 公网防 RCE 纵深防线
* **确立事实**：`xxl-ai` 未将 Prompt 伪造成 Tool 套娃；数据库存储 `SKILL.md` 与脚本文件树（`xxl_ai_skill` / `xxl_ai_skill_file`），包装给大模型的是物理工具（如 [FileTerminalTools.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/FileTerminalTools.java)），由 [SkillShellTracker.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/runtime/SkillShellTracker.java) 登记子进程并在结束/异常/`/chat/stop` 时统一回收。
* **确立事实**：云端属多租户「监狱模型」，纯净分支 `fix/security-skill-sandbox`（`[SEC-002]`）已确立公网发布态默认剥离宿主机 `ShellTools`、子进程环境变量最小权限白名单脱敏与物化防路径穿越纵深防御。

### 5. 多租户 `space_id` 隔离与公开访客 HMAC 防 IDOR
* **确立事实**：全库核心业务表均包含 `space_id` 物理列，前端 Axios 拦截器自动携带 `xxl-space-id`，业务 Service 统一校验归属；此前首页 `DashboardController` 硬编码 `countAll()` 导致的跨空间数据越权已修复并 **正式合入上游 PR #5**（`fix/dashboard-space-isolation`）。
* **确立事实**：Agent 一键发布生成唯一公开 `uuid`（固定代表 Agent 实体）；外部访客访问 `/chat/{uuid}` 无需登录，浏览器通过 `localStorage` 静默生成并携带 `visitorId` 隔离会话；纯净分支 `fix/security-visitor-hmac`（`[SEC-001]`）落地 `X-Visitor-Token` 签名令牌与服务端会话归属强校验，阻断跨访客 IDOR 水平越权。

### 6. 约定优于配置：零路由零 SQL 动态 RBAC 与枚举字典自动扫描
* **确立事实**：平台菜单由后端枚举 [XxlRoleEnum.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/framework/constant/enums/XxlRoleEnum.java) 集中声明，下线资源表与菜单 SQL；前端由 `loadView` 按路径自动寻址组件，新增页面零路由改动；业务枚举实现 `IEnum` 后自动扫描供前端 `useEnumOption` 拉取下拉字典。

### 7. 多模型工厂、双保险缓存失效与长文超时穿透
* **确立事实**：禁用 Spring AI 自动装配，由 [LlmModelFactory.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/model/LlmModelFactory.java) 统一按 OpenAI 兼容协议动态构建与缓存，支持 `{session}` 动态 Header 宏与会话 LRU；`v2.1` 上游进一步补齐 Milvus 嵌入模型维度显式探测与默认兜底。
* **确立事实**：针对多级缓存（`SupplierRuntime → EmbeddingModel → MilvusVectorStore`）死锁，确立**「配置指纹自失效（主）+ 写侧显式驱逐（辅）」**双保险模式，通过解耦依赖消除 Spring 循环依赖，并 **正式合入上游 PR #6**（`fix/milvus-vectorstore-model-evict`）。
* **确立事实**：Spring AI 源码 `AbstractOpenAiProperties.DEFAULT_TIMEOUT` 硬编码为 `60s`，导致长文/深度思考被腰斩；显式配置透传超时（`fix/llm-stream-http-timeout`）的 **PR #8** 已适配上游 Harness 9 组件目录迁移并通过 CI 检查。

### 8. RAG 治理闭环、调试探针解耦与真源/投影分离
* **确立事实**：
  * **递归分块防断句（`RAG-CORE-001`）**：`feat/rag-text-splitter` 以语义优先级（段落→换行→句号→空格→字符）按代码点切分，替代固定下标硬切；
  * **阈值可配与探针解耦（`RAG-CORE-002`）**：相似度阈值按知识库配置（默认 `0.40`，禁止 Java 硬编码），同时拆分生产对话态过滤与管理端 `searchForTest` 调试探针（透出真实余弦得分）；
  * **真源与投影分离（`CTX-001 / CTX-002`）**：数据库仅存原始对话事实，动态 RAG 切片仅在当轮推理前拼入末尾 `UserMessage`（保护 Prefix KV Cache，不回写历史），搭配 JTokkit Token 预算滑窗裁剪；
  * **混合检索与格式边界**：`dev-cloud` 实证 MySQL 为真源 + `RagBm25Tool` 读穿内存缓存 + 加权 RRF 融合 + QA 问答对（`FEAT-004 / FEAT-011`）；确认云端基于 Apache Tika / PDFBox 纯文本提取，**无 OCR、不支持扫描版 PDF**。

### 9. Windows STDIO 与 MCP 兼容性及双类分工
* **确立事实**：Windows 下 `npx` / `uvx` 实为批处理文件，`ProcessBuilder` 必须经 `cmd.exe /c` 包装且 `/tmp` 回退至 `java.io.tmpdir`（已拆分纯净分支 `fix/mcp-windows-stdio` 并附单测）；`v2.1` 上游修复了 MCP URL query 参数丢失问题（ISSUE-11）。
* **确立事实**：明确 [McpClientTool.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpClientTool.java)（底层协议通信客户端，测连通/拉列表）与 [McpToolFactory.java](../../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/mcp/McpToolFactory.java)（适配包装为 Spring AI `ToolCallback`）的职责边界。

### 10. 二期扩展特性工程实证与「失效拐点」纪律（`dev-cloud`）
* **确立事实**：已在 `dev-cloud` 完成页面 E2E 与离线单测验证并按独立分支拆分的特性包括：Artifacts CRC32 基线差分沙箱与在线预览抽屉（`feat/web-artifacts`）、SubAgent 单门面并发委派 `delegate_specialist`（Depth=1 + 取消信号透传，`feat/agent-subagents`）、HITL P0 `AskUserTool` + P0.5 免登高危 SQL 物理直拒三轮串联闭环（`feat/hitl-ask-and-guard`，**与 Workflow 零耦合**）、Prompt 动态变量（`FEAT-010`）、轻量 Workflow DAG（`FEAT-009`）与量化评测（`FEAT-014`）。
* **确立事实**：所有轻量克制方案均已显式登记「失效拐点」（如 `ext_json` 跨会话 SQL 聚合拐点、内存 BM25 万级分片拐点、Depth=1 多轮追问拐点、`TEXT` 64KB 拐点），沉淀入 [07-设计原则与工程规范手册](./07-XXL-AI设计原则_架构思想与可迁移工程规范手册.md)。

### 11. MySQL 字符集与 Docker 时区确定性铁律
* **确立事实**：所有 `.sql` 脚本首行必须显式声明 `SET NAMES utf8mb4;`，容器 CLI 导入中文 SQL 必须加 `--default-character-set=utf8mb4`，防止 `latin1` 导致永久乱码。
* **确立事实**：Docker MySQL 默认 `@@global.time_zone = SYSTEM`（UTC），而 JDBC 配置 `serverTimezone=Asia/Shanghai` 若缺少 `&forceConnectionTimeZoneToSession=true`，会导致 `NOW()` 写入早 8 小时、`ChatStreamTool` 秒判 SSE 生成超时（`1.4s` 断流）；强制会话时区对齐后彻底根治。

### 12. 开源 PR 三梯队治理体系与大版本 DB 平滑迁移 SOP
* **确立事实**：向官方提 PR 严守「纯净单一职责特性分支 + `git worktree` 物理隔离 + 剔除内部文档与编号（如 `[CACHE-001]`）+ `--force-with-lease` 维护纯净主干」；PR 文案草稿按梯队存于 `.git/info/exclude` 忽略的 `docs/pr-drafts/tier1/`，配合 Fork 仓库 Issue #1 追踪路线图。截至复盘：**PR #5（看板隔离）、PR #6（Milvus 缓存驱逐）已合入主干；PR #7（`feature/web-trace`）因与上游 1.8+ 架构撞车主动关闭；PR #8（HTTP 超时穿透）已解冲突通过 CI**。
* **确立事实**：面对官方破坏性表结构升级，统一执行「下划线备份旧库（如 `xxl_ai_old_261207` / `xxl_ai_fork_old_261220`）+ 官方全量重建 + 精准回填供应商 API Key + 清理残留 Redis Stream 任务队列」SOP。

---

## 模块二：【已探讨的】（Explored Concepts & Evolutionary Directions）

双方深入探讨、进行正反权衡与源码推导，但属于 **中长期架构演进、阶段性折中或尚未合入主干课题** 的 **8 大议题**：

### 1. RAG 从切面管道向 Agentic Tool + 四级漏斗演进（`[FEAT-017]`）
* **探讨内容**：现有 `QuestionAnswerAdvisor` 是切面强触发（闲聊也查库）；演进设想将其封装为 `kb_{id}_search(query)` 按需工具，并权衡引入多轮查询改写（Contextual Query Rewriting）、Cross-Encoder Rerank（端到端增加 `300~800ms`）与富文档 OCR/ETL 的收益与延迟代价。

### 2. Token 滑窗（`CTX-001`）与 Prefix KV Cache 的深层冲突及云端摘要缺口
* **探讨内容**：`CTX-002`（RAG 切片后置）保住了 `SystemMessage`，但 `CTX-001` 触顶后每轮逐条剔除最旧轮次仍会前移历史前缀、击穿后续 KV Cache；中长期需演进为「批量段落淘汰」或「锚点摘要替换」。此外，对比许雪里上下文文章证实**云端仍缺失会话摘要压缩**，且长期记忆与桌面端同源存在 `2000` 字硬截断尾部缺失风险。

### 3. 公网高并发 Skill 沙箱 Inode 防爆炸 & 集群 Redis Stream 幂等红线
* **探讨内容**：沙箱按 `agent_{id}` 划分在多访客并发写时存在竞态覆盖，粗暴按 `convId` 划分又会引发 Inode 爆炸——演进方向为「技能模板全局只读 + 访客空工作区软链接 + 2 小时 TTL 有界工作区池」。
* **集群红线**：多节点分布式部署下，任务入队前需增加 `XLEN` 预检熔断防止 `maxlen` 静默裁剪丢任务；PEL 超时认领必须结合**数据库持久化终态幂等校验**（已非生成中则直接 `XACK` 跳过），根绝二次计费。

### 4. Artifacts 第三阶段：云原生 MinIO / S3 异步解耦
* **探讨内容**：第一阶段（安全下载 API 与内联卡片）与第二阶段（右侧可折叠代码高亮抽屉）已在 `feat/web-artifacts` 落地验证；第三阶段规划脱离本地磁盘、直传 MinIO/S3 并以时效签名 URL 分发，适配 K8s 多节点集群。

### 5. 范式对比：Skill 注入、思考循环与 SubAgent 三大流派
* **探讨内容**：对比 Claude Code 的 `user` 角色消息热注入 vs XXL-AI 物理沙箱挂载；对比 ReAct 单步循环 vs Plan-and-Solve vs ReWOO DAG（节约约 70% Token）；对比 SubAgent 三大流派——单门面批处理无状态（XXL-AI / Claude Code / LightBot）、三工具生命周期有状态（`aiagentdemo`）与多轮对话式团队网络，权衡简单性与多轮追问能力。

### 6. HITL 后续阶段（P1 / P2）与 Prompt 动态变量边界
* **探讨内容**：P0（`AskUserTool`）与 P0.5（免登高危 SQL 物理直拒）已闭环；后续 **P1（Workflow DAG `Confirm` 暂停/恢复检查点）** 与 **P2（高危工具执行前挂起确认）** 待排期；同时确认动态提示词槽位（`FEAT-010`）解决的是确定性前置边界，不能被概率性的 HITL 反问替代。

### 7. 量化评测（`FEAT-014`）的 `OPEN-001` 局限
* **探讨内容**：源码实证当前 `evalType = RAG` 与 `AGENT` 为互斥分支（**无法合体端到端评测 RAG Agent**），且 `runAgentCase` 为轻量权衡传入空工具集 `new Object[0]`；若未来扩展带工具 Agent 评测，必须配套白名单/Mock、逐 Case 沙箱清理与 `ToolTrace` 轨迹校验，不能仅靠文本终态打分。

### 8. 模型缓存粒度收敛与动态 JSONB 超参数治理
* **探讨内容**：探讨通过 OkHttp 动态拦截器延迟替换 `{session}` Header 占位符，把 `LlmModelFactory` 复合缓存 Key（`supplierId:modelId:sessionKey`）收敛为 `supplierId` 以提升连接池复用；以及借鉴 LightBot 的「数据库 JSONB `config` + 前端 Schema 驱动 + 后端策略解析」消除新增 `top_p / penalty` 等超参数带来的 DDL 膨胀。

---

## 模块三：【已纠偏的】（Mutual Corrections & Breakthroughs）

全周期最具含金量的 **20 项人机双向纠偏**（AI 破除用户直觉误区 10 项 + 用户现场抓包/源码证伪 AI 假设 10 项）：

### 维度 A：AI 帮用户纠偏（破除直觉误区与概念偏差，10 项）

| # | 用户初始直觉 / 疑问 | 底层物理真相与工程纠偏 |
|---|---|---|
| **1** | WSL2 跑容器，本地调试不方便？ | 基础设施（MySQL / Redis / Milvus）下沉容器，业务代码宿主 IDEA 运行，`127.0.0.1` 直连毫秒级断点调试。 |
| **2** | 本地 MySQL MCP 怎么生效的？`McpClientTool` 与 `McpToolFactory` 有何区别？ | 非 Controller 拦截，而是经 stdio 跨进程管道转译进工具池；`McpClientTool` 是底层 MCP 协议客户端（不认识 Spring AI），`McpToolFactory` 是适配器工厂（转成 `ToolCallback`）。 |
| **3** | 只要配 `topK` 就能精准检索？问“你好”没被切片带偏是不是说明没查库？`RagBm25Tool` 重启会丢索引吗？ | 无阈值会强凑低分切片污染上下文；大模型未带偏属于**注意力抑制抗噪涌现**；`RagBm25Tool` 以 MySQL 为唯一真源、内存只是懒加载读穿缓存，重启自动重建不丢数据。 |
| **4** | 提 PR 需网页建分支？GitHub `Draft PR` 能否用来“私下暂存”？ | 须基于 `upstream/master` 本地切纯净特性分支推 `origin`；**`Draft PR` 依然会立刻通知维护者并公开挂载**，私下暂存草稿只能放本地 `.git/info/exclude` 忽略的 `docs/pr-drafts/`。 |
| **5** | Run 状态机和 Trace 啥关系？上一轮 RAG 切片会拼进下一轮吗？ | Run 是控制面生命周期骨架，Trace 是观测面黑匣子（1 Run : 1 Trace）；RAG 切片属运行期临时投影，**不回写历史消息表、不会污染下一轮**（短代词追问需依赖查询改写）。 |
| **6** | 模式 A 委派两位专家为何只显示 1 次 `delegate_specialist`？`aiagentdemo` 是三工具加主提示词透传？ | 单次 `delegate_specialist` 入参是 **`tasks` 数组**，内部线程池并发两位专家后汇总返回；`aiagentdemo` 在提示词来源、子 Agent 工具能力、并发方式上有 3 处偏差。 |
| **7** | HITL 能替代动态提示词（`FEAT-010`）吗？当前 HITL 是否依赖 Workflow？ | 动态变量是**确定性前置约束**，HITL 反问是**概率性触发**（90% 模型不会主动问），两者互补非替代；当前已落地的 HITL P0/P0.5 全在对话链路，**与 Workflow 零耦合**。 |
| **8** | 云端上下文与长期记忆完全按许雪里公众号实现？数据库存了 `tool_calls` 吗？ | 公众号文章核心落地载体实为 **Desk 本地版**（云端仅 70% 理念同构且无 `summary` 压缩）；云端消息表只存 `user / assistant` 两纯文本角色，无协议级 `role = tool`。 |
| **9** | 强串行联调能用 `swarm` 提速吗？备份库能叫 `xxl-ai-old-261207` 吗？Spring AI 配置文件能写两个聊天模型吗？ | 共享单空间/单进程/同组 Agent 强串行，`swarm` 只会引发数据串台且耗配额；MySQL 库名禁连字符改用下划线 `xxl_ai_old_261207`；`spring.ai.openai.chat.options.model` 为单值，多模型须走动态工厂。 |
| **10** | `feature/web-trace`（PR #7）冲突可直接强解？`dev-cloud` 几十个提交能直接逐个 `cherry-pick`？ | PR #7 属架构路线与上游 1.8+ 正面撞车，不可强解须主动关闭并拆分增量；`dev-cloud` 存在跨功能混合提交与多轮修复，须用 `git worktree` 按三梯队解耦重拆。 |

---

### 维度 B：用户反向纠偏 AI & 现场抓包证伪 AI 假设（10 项硬核实证）

| # | AI 初始假设 / 漏洞 | 用户现场抓包 / 反向推动与物理真相 |
|---|---|---|
| **1** | **OkHttp 60s 硬编码截断**：AI 初判为前端超时或 `max_tokens` 限制 | 深入 Spring AI 源码抓出 `AbstractOpenAiProperties.DEFAULT_TIMEOUT = 60s`；显式配置透传超时解决长文截断（已推进至 **PR #8**）。 |
| **2** | **`msgId=74` 对话流转发超时**：AI 初判为网络慢 | 用户指出“磁盘根本没生成 md 文档！” → 挖出大模型试图单次生成 10000+ 字 `writeFile` 超长 JSON 参数，耗尽 3 分钟等待上限被掐死。 |
| **3** | **高德 MCP 只是偶尔慢**：AI 未排查整体工具负载 | 用户推动地毯式排查 → 测出高德握手耗时 `16.8s` 击穿 `10s` 超时，且 Agent 7（SQL 调优）绑定 5 个 MCP 导致单轮强塞 **61 个工具 Schema** 引发注意力涣散。 |
| **4** | **Windows 环境变量标准**：AI 假定 `ProcessBuilder` 可直接跑 `npx` | 现场抛出 `CreateProcess error=2` → 查出 Windows 下 `npx / uvx` 实为 `.cmd` 批处理须经 `cmd.exe /c` 包装，`/tmp` 须回退 `java.io.tmpdir`。 |
| **5** | **SSE 判定建议翻车**：AI 随口建议用 `!"http".equals(transport) && url.contains("/sse")` | 深入前端 `index.vue` 抓出**页面无 SSE 选项、全部写死默认 `http`**（按 AI 建议将致所有 SSE 瘫痪！），且 `url.contains("/sse")` 会误伤 `http://sse.example.com/mcp` → 最终改用 `URI.getRawPath()` 精准判定。 |
| **6** | **首页 Dashboard 跨空间数据越权**：未纳入原排查清单 | 用户切换“研发中心”发现仍展示全平台 8 个 Agent → 抓出 `DashboardController` 硬编码 `countAll()` 漏洞，修复后**合入上游 PR #5**。 |
| **7** | **RAG 阈值写死与调试弹窗“睁眼瞎”**：测试“叶文洁”返回空列表 | 用户质疑“阈值不能在代码写死”及“调试弹窗带阈值过滤没法测得分” → 探针抓出真实得分 `0.4276 < 0.50` 被拦，推动阈值库级可配并拆出 `RagTool#searchForTest` 调试探针。 |
| **8** | **改 Key 仍报 401 & 循环依赖炸容器**：以为上游 1.3 已解决缓存问题 | 用户追问证据并现场贴出 Spring 循环依赖栈 → 挖出 `MilvusVectorStore` 持有不可变旧 `EmbeddingModel` 的二级缓存死锁；解耦重构并按用户要求剔除内部 `[CACHE-001]` 标签后**合入上游 PR #6**。 |
| **9** | **SubAgent 超时重调 & 混淆自研/原版**：`Run #74` 显示两次调用；AI 误拿 `ObservableToolCallback` 解释许雪丽原版 | 用户截图质疑两次 `delegate_specialist` → 挖出 `60s` 超时触发主模型自主重试及取消信号未透传；用户又识破自研扩展类，迫使回溯上游 `5c802364` 还原许雪丽 123 行 `ToolTraceCallback.java`。 |
| **10** | **DB 重建后 Redis 残留、时区错位秒断 & 纪律纠偏**：升级后未发消息即报错；合并 `1.8.1` 后 1.4s 报超时 | 用户精准猜中 Redis `xxl:ai:chat:tasks` 残留旧任务；E2E 回归抓出 Docker MySQL UTC 与 JDBC `Asia/Shanghai` 错位（补 `&forceConnectionTimeZoneToSession=true` 根治）；用户更明确立下**「去迎合、讲 Trade-off、源码举证」**协作铁律。 |

---

## 总结：XXL-AI（云端）全周期复盘总表

| 模块类别 | 数量 | 核心成果与技术沉淀一句话收束 |
| :--- | :---: | :--- |
| **已确认的** | **12 大支柱** | Redis Stream 双流+心跳续传、Harness 9 组件+`ToolTraceCallback`、三表+零冗余 `Step/StepItem`、Skill 监狱模型防 RCE、`space_id`+HMAC 防 IDOR、动态枚举 RBAC、多模型工厂+双保险缓存+60s 超时穿透、RAG 分块/阈值/探针/`CTX-002`/BM25-RRF、Win STDIO 与 MCP 双类分工、二期特性与失效拐点、SQL `utf8mb4`+JDBC 时区铁律、三梯队 PR（#5/#6 已合入）与 DB 平滑迁移 SOP |
| **已探讨的** | **8 大课题** | Agentic RAG 与 Rerank 代价、滑窗与 KV Cache 冲突及摘要缺口、Skill 高并发 Inode 与集群 Stream 幂等、Artifacts MinIO/S3 解耦、Skill/思考/SubAgent 流派对比、HITL P1/P2 与动态变量边界、评测 `OPEN-001` 互斥/空工具局限、OkHttp 拦截器收敛缓存 Key 与 JSONB 超参数 |
| **已纠偏的** | **20 项双向排雷** | **AI 纠偏用户（10 项）**：WSL2/IDEA、MCP 双类分工、RAG 抗噪/BM25 真源、Draft PR 公开通知、Run vs Trace 与投影隔离、SubAgent 数组并发、HITL vs 动态变量、文章载体与双角色、串行/库名/单值配置、PR #7 与 `worktree` 拆分。<br>**用户反向纠偏 AI（10 项）**：OkHttp 60s（PR #8）、`msgId=74` 万字 ToolCall、高德 16.8s/61 工具、Win `cmd.exe /c`、SSE `URI.getRawPath()`、Dashboard `countAll`（PR #5）、`0.4276` 探针解耦、Milvus 二级缓存与循环依赖（PR #6）、`Run #74` 取消与原版 `ToolTraceCallback`、Redis 残留/时区错位与 Trade-off 纪律 |
