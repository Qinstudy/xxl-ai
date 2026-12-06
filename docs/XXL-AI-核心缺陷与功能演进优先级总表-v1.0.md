# XXL-AI 核心缺陷与功能演进优先级总表 v1.7

> **状态**：持续演进中（已融合用户 8 处评审意见、源码深度审计纠偏、Harness 4 项微创手术；于 2026-12-01 补录 HITL `[FEAT-016]`、第 7~9 篇进阶缺口及并发缺陷；并于 **2026-12-06** 完成 `feat/hitl-ask-and-guard` 合入 `dev-cloud`、`[FEAT-016]` 阶段一单测与 AGY 内置浏览器 E2E-1 实测，以及 RAG/Workflow/SubAgent/Eval 源码复盘并补录 `[SUBAGENT-001]` 与 `[EVAL-001]`）
> **评估基准**：基于 XXL-AI `dev-cloud` 分支源码、`docs/` 沉淀文档、26 个后端/示例单元与安全测试类（`xxl-ai-api` 25 个 + `xxl-ai-sample` 1 个）、`vue-tsc` 类型检查及浏览器页面 E2E 实测结果
> **归档位置**：`docs/XXL-AI-核心缺陷与功能演进优先级总表-v1.0.md`  

---

## 零、 评估背景与评审变更说明

本文档基于 `docs/` 体系中核心文档深度提炼，融合用户第一轮评审提出的 **8 处明确意见**，并进一步对标 Java 开发者完整的 AI Agent 构建与管理方案（涵盖 **Agent 引擎、Workflow 可视化编排、RAG 知识库、AI 扩展体系、评测体系、全链路可观测** 6 大核心支柱）进行了全景核对与补齐。

### 0.1 用户 8 处评审意见变更追踪
1. **`[SEC-001]` 公开端免登录越权 (IDOR)**：从 P0 调整至 **P2 级别**（在当前本地与私有化研发验证场景中，公网越权不作为首要阻断项）。
2. **`[SEC-002]` Skill 宿主机裸奔导致公网 RCE**：从 P0 调整至 **P2 级别**（目前开发环境默认由受信管理员操作，暂不阻塞核心链路）。
3. **`[DATA-001]` 任务流堆积静默裁剪丢弃**：从 P0 调整至 **P2 级别**（归入并发与容灾长效加固范畴）。
4. **`[RUN-001]` PEL 故障接管无幂等重复计费**：从 P0 调整至 **P2 级别**（归入运行时运维与重试防重加固范畴）。
5. **`[RAG-CORE-002]` 检索无相似度阈值（垃圾注入）**：从 P1 提升至 **P0 致命级别**（严重破坏模型回答准确性，用户闲聊强行注入无关分块导致模型严重幻觉，直接影响现阶段测试效果，必须立即止血）。
6. **`[LLM-001]` 模型底层调用受限于 OkHttp 60s 隐式超时**：从 P1 调整至 **P2 级别**（【已完成-261107】）。
7. **`[TOOL-001]` 超长 ToolCall 输出导致 SSE 转发通道超时**：从 P1 调整至 **P2 级别**（【已完成-261103】）。
8. **供应商/模型配置热更新机制归属纠偏**：**彻底移出“功能项”清单**！配置修改后后台持久化成功但内存缓存不淘汰属于典型的**缓存与持久化状态不一致缺陷**，正式定性为 **`[CACHE-001] 供应商与模型缓存未驱逐（热修失效）`**（**【源码核对：已修复】**——当前主干已落实 `configSignature` 配置指纹与 `evictSupplier/evictModel` + `RagTool#vectorStore` 模型身份哈希失效）。

### 0.2 基于源码深度审计的现状纠偏（2026-11-08 核对）
1. **`[FEAT-002]` 大模型生成主动终止 (Stop)**：在单机维度**已经全链路实现**（前端 Stop 按钮 + 后端 `/chat/stop` + 线程中断 + Skill 进程回收闭环），故不再作为从零开发的 P1 功能；仅在 P2 容灾缺陷中登记 `[RUN-002] 多实例集群部署下 /stop 跨节点终止失效`。
2. **`[FEAT-011]` 知识库检索测试台 (Playground)**：`doc.vue` 与 `/knowledge/doc/search` 中已内置向量检索测试弹窗，演进重心纠偏为“在弹窗中补充文档名 `docName` 回显、临时参数调节及新增 QA 问答对”。
3. **`[CACHE-001]` 连环缓存死锁与 `[SPACE-CORE-001]` 看板跨租户泄露（均已修复）**：
   - `LlmModelFactory` 已在缓存条目保存 `configSignature(baseUrl, runtime)` 并由 `SupplierServiceImpl` / `SupplierModelServiceImpl` 在增删改时显式调用 `evictSupplier` / `evictModel`，`RagTool#vectorStore` 已将 Key 升级为 `baseId + ":" + System.identityHashCode(embeddingModel)` 并在未命中或知识库变更时调用 `evict(baseId)`；
   - `DashboardController` 的 `/stats`、`/sessionMsgTrend`、`/sessionMsgShare` 已强制经 `spaceService.checkSpace` 校验后调用 `countBySpaceId` / `SessionMsgMapper#trendListBySpace` / `agentShareBySpace` 按 `space_id` 隔离。

---

## 一、 演进现状核查总览（已做 vs 未做）

```mermaid
flowchart TD
    subgraph Done["当前主干已落地核心能力（持续演进落地）"]
        D1["Agent 长期记忆 + 会话体系解耦 (xxl_ai_memory / xxl_ai_session)"]
        D2["双级配置指纹自失效 + 看板租户隔离 (CACHE-001 / SPACE-CORE-001)"]
        D3["全链路可观测 + 工具证据链 + 产物沙箱 (FEAT-001 / FEAT-003 / FEAT-007 / FEAT-012 / FEAT-005)"]
        D4["RAG 深度治理：阈值拦截 + 语义分块 + 多路RRF + 测试台与QA对 (RAG-CORE-002 / RAG-CORE-001 / FEAT-004 / FEAT-011)"]
        D5["上下文治理：Token预算滑动窗口裁剪 + 后置拼装保前缀缓存 (CTX-001 / CTX-002)"]
        D6["推理超参数动态配置 + Prompt槽位变量 + SubAgents多智能体委派 (FEAT-006 / FEAT-010 / FEAT-013)"]
        D7["公开端免登录水平越权防御 (HMAC VisitorToken + DB归属强校验 SEC-001)"]
        D8["Skill 宿主机 RCE 深度防御 (公网剥离Shell特权 + 环境脱敏 + 防穿越 SEC-002)"]
        D9["AI 应用与 RAG 质量量化评测体系 (FEAT-014)"]
        D10["Workflow 轻量 DAG 拓扑执行引擎与基础节点 (FEAT-009 阶段一)"]
        D11["HITL 阶段一：意图澄清 AskUserTool(P0) + 免登高危物理直拒守卫(P0.5) (FEAT-016 阶段一)"]
    end

    subgraph StillGaps["当前依然待办或完成一半的缺陷与功能缺口"]
        G1["【完成一半】HITL 阶段二/三 ConfirmNode 与异体代批 (FEAT-016) · Workflow 路线 B 双出口 (FEAT-009 & OPEN-005) · 自动化测试 CI 化 (TEST-001)"]
        G2["【P1/P2 新补录缺陷】SubAgent 写MCP权限隔离与路由纠偏加固 (SUBAGENT-001) · Eval 裁判解耦与标准答案接入 (EVAL-001 & OPEN-001)"]
        G3["【P2/P4 未开始】Stream 任务超限熔断 (DATA-001) · PEL 防重锁 (RUN-001) · 记忆锁/Skill 并发隔离 (CONC-001/002) · 集群停止广播 (RUN-002)"]
        G4["【P2~P3 演进功能】RAG 后半程 Rerank/查询改写/富文档ETL (FEAT-017) · ACI 工具自愈 (FEAT-018) · 动态工具路由 (FEAT-008/TOOL-002) · Trace回流 (FEAT-019) · 图谱 (FEAT-015)"]
    end

    Done -.-> StillGaps
```

---

## 二、 【已修复复盘】为什么“供应商与模型缓存未驱逐”曾是 P0 双级死锁？

> **核对状态：已在主干修复（保留本文用于技术复盘）** —— 目前 [`LlmModelFactory.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/llm/LlmModelFactory.java)、[`SupplierServiceImpl.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/supplier/service/impl/SupplierServiceImpl.java)、[`SupplierModelServiceImpl.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/supplier/service/impl/SupplierModelServiceImpl.java) 与 [`RagTool.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/rag/RagTool.java) 已完整落地“配置指纹自失效（主）+ 写后显式驱逐（辅）”。

### 2.1 缺陷本质定性：从“需求”到“Bug”
在常规 Web 系统的认知中，“热更新”有时被视作高级功能，但在 XXL-AI 的业务场景下，这属于**破坏数据一致性的严重 Bug**：
1. **符合用户心智的黄金定律**：在管理后台点击“保存”按钮并提示“修改成功”后，后续一切业务调用必须基于最新生效的数据。
2. **早期双级连环死锁原理**：
   - **第一级模型死锁（`LlmModelFactory.java`）**：早期缓存 Key 仅为 `supplierId + ":" + modelId`，未比对配置指纹，更新 API Key / URL 后旧实例长期滞留 LRU 缓存。
   - **第二级向量库死锁（`RagTool.java`）**：`vectorStoreCache` 曾以纯 `baseId` 为 Key 缓存 `MilvusVectorStore`（强引用构造时的旧 `EmbeddingModel`），即便第一级模型重建也会被第二级缓存截留并继续抛出 `401 Unauthorized`。

### 2.2 自愈方案落地情况：配置指纹自失效（主）+ 显式驱逐（辅）
1. **`LlmModelFactory` 配置指纹比对**：在 `ChatModelEntry` / `EmbeddingModelEntry` 中记录 `configSignature(baseUrl, runtime)`（散列 `baseUrl`、`apiKey`、`modelName`、`headers`），命中缓存时比对签名，不一致即自动重建，支持集群所有节点感知。
2. **`RagTool` 模型引用指纹**：`vectorStoreCache` 的 Key 拼入 `baseId + ":" + System.identityHashCode(embeddingModel)` 并在未命中时调用 `evict(baseId)` 清理旧实例。
3. **写侧显式驱逐兜底**：`SupplierServiceImpl`（`evictSupplier`）、`SupplierModelServiceImpl`（`evictModel`/`evictSupplier`）与 `KnowledgeBaseServiceImpl`（`ragTool.evict`）在更新/删除后立即清理本地缓存。

---

## 三、 【缺陷事项全景清单】与优先级划分 (Defects)

### 3.1 评级准则
- **P0（致命/核心止血与精度命脉）**：破坏系统核心可用性、导致后台配置热改失效、RAG 检索无阈值灌入垃圾切片导致模型严重幻觉、跨租户敏感数据穿透。
- **P1（高优/核心算法质量与上下文治理）**：RAG 字符分块暴力腰斩代码/单词、固定条数截断打爆上下文 Token 限制、动态 RAG 切片拼入头部 `SystemMessage` 击穿多轮前缀缓存（Prefix KV Cache）。
- **P2（中优/公网防御、并发容灾与长任务稳定性）**：公开端免登录水平越权遍历 (IDOR)、Skill 宿主机裸奔公网 RCE、任务流超限丢弃、PEL 接管无幂等、OkHttp 60s 隐式超时、流式中断 Token 统计漏记、超长 ToolCall 超时、RAG 静默黑盒、61 工具中间迷失、自动化测试不足。
- **P3（低优/规范与协议边缘判定）**：MCP `/sse` 字符串误判等边缘代码异味。
- **P4（远期/极端多实例集群低频运维）**：多实例集群部署下 `/stop` 跨节点终止失效（单机已闭环，集群广播依赖分布式 Pub/Sub，归入远期增强）。

---

### 3.2 缺陷分类总表 (Defect Matrix)

| 级别 | 缺陷编号 | 缺陷分类 | 缺陷名称与源码证据位置 | 影响与危害表现 | 修复状态 / 改造建议 |
|---|---|---|---|---|---|
| **P0** | **[CACHE-001]** | 元数据一致性 | **供应商与模型缓存未驱逐（双级连环死锁）**<br>`LlmModelFactory.java#L79-85,L145-174`<br>`RagTool.java#L143-149,L474-482` | 早期改 Key/URL 后对话与向量化继续复用旧实例报错 401，非重启不可恢复。 | **【已完成】** 已采用双级指纹自失效（配置哈希 + `identityHashCode`）+ `evictSupplier/evictModel/evict` 显式驱逐闭环。 |
| **P0** | **[RAG-CORE-002]** | 算法精度 | **检索无相似度阈值（硬取 Top-K 垃圾注入）**<br>`RagTool.java#L209-212`<br>`KnowledgeBase.java` | `SearchRequest` 未配置 `similarityThreshold`。用户问无关闲聊也会强行将低相关切片喂给大模型，**诱发严重幻觉**。 | **【已完成】** 知识库配置增加 `similarity_threshold`（默认 0.40），底座向量检索与多路融合后置均已实现阈值过滤拦截。 |
| **P0** | **[SPACE-CORE-001]** | 租户安全 | **首页看板统计跨租户全量泄露**<br>`DashboardController.java#L48-98`<br>`SessionMsgMapper.xml#L143-164` | 早期图表与统计 SQL 缺少 `space_id` 过滤，可透视全平台消息量与他租户 Agent 名称。 | **【已完成】** `/stats`、`/sessionMsgTrend`、`/sessionMsgShare` 均已校验 `spaceService.checkSpace` 并隔离至 `countBySpaceId`、`trendListBySpace`、`agentShareBySpace`。 |
| **P1** | **[RAG-CORE-001]** | 算法精度 | **字符暴力截断导致的破词与断句**<br>`RagTool.java#L530-548` | `split()` 纯按字符长度 `substring` 截断，长单词与代码行被腰斩，破坏语义原子性导致召回率骤降。 | **【已完成】** 引入 `RagTextSplitter` 递归语义分块器（段落 -> 句子 -> 空格逐级切分），并保护 QA 问答对原子切分。 |
| **P1** | **[CTX-001]** | 上下文治理 | **历史上下文按固定条数截断易爆 Token**<br>`ChatStreamTool.java#L151,L914`<br>`ChatContextWindowTool.java` | 历史消息固定取最近 `historyLimit` 条（默认 50 条）。遇到长代码或长文档总结易打穿模型 Context Window 触发 HTTP 400。 | **【已完成（261114 页面实测通过）】** 引入 `ChatContextWindowTool`（基于 JTokkit `cl100k_base` 编码），按 Token 预算倒序滑动窗口裁剪，确保 user 起始轮次完整并在 Trace 记录裁剪日志（注：单轮 `content` 数据库字段为 `TEXT` 约 64KB 上限）。 |
| **P1** | **[CTX-002]** | 上下文治理 | **动态 RAG 切片拼入 `SystemMessage` 击穿多轮前缀缓存**<br>`RagTool.java#L496-520`<br>`ChatStreamTool.java#L911` | `RagTool#injectContextPrompt` 仍将每轮动态检索到的切片直接拼入头部 `SystemMessage`，导致多轮追问时历史消息的 Prefix KV Cache 全量失效，推高 TTFT 与输入成本。 | **【已完成（261114 页面实测通过）】** 遵循“静态前置、动态后置”原则：采用 `RagTool#buildContextualQuestion` 将动态检索上下文拼在队尾**当前 `UserMessage`** 上（保住前缀缓存，且不污染数据库用户原话与前端提问气泡）。 |
| **P2** | **[SEC-001]** | 安全越权 | **公开端免登录接口越权遍历 (IDOR)**<br>`ChatController.java`<br>`ChatSessionController.java`<br>`VisitorSecurityTool.java` | 接口免登录，仅凭客户端入参遍历或伪造 `visitorId`/`sessionId`，存在越权读取或删除其他访客会话风险。 | **【已完成（261114 页面+跨访客 IDOR API 实测通过）】** 签发基于 HMAC-SHA256 签名的 `X-Visitor-Token`，前后端双向刷新流转；Session/Chat 接口对会话归属做 DB 强校验与阻断（多实例密钥一致性见 `OPEN-003`）。 |
| **P2** | **[SEC-002]** | 安全隔离 | **Skill 执行器宿主机公网 RCE**<br>`SkillToolFactory.java`<br>`SkillShellTracker.java`<br>`ChatStreamTool.java` | 仅限定 `workingDirectory`/`allowedDirectory`，公网免登录端通过 Prompt 注入直接调用 `ShellTools` 执行系统级 Bash 命令。 | **【已完成（页面已测公网剥离 ShellTools；底层隔离由 `SkillSecurityTest` 覆盖）】** 公网发布态自动剥离 `ShellTools` 执行特权；环境变量收敛为最小权限白名单（见 `OPEN-004`）；物化阶段强防路径穿越校验；命令执行 120s 强制超时熔断。 |
| **P2** | **[DATA-001]** | 运行时容灾 | **任务流堆积超限导致静默丢弃任务**<br>`ChatStreamTool.java#L103,L383` | 积压超过 5000 条时 Redis `approximateTrimming` 会静默丢弃旧任务，用户端可能无异常反馈。 | **【未开始】** 入队前尚无 `XLEN` 预检，仍依赖 `.maxlen(5000)` 裁剪；待补齐超限主动熔断与友好错误返回。 |
| **P2** | **[RUN-001]** | 资产损耗 | **PEL 故障接管无幂等导致重复计费**<br>`ChatStreamTool.java#L400-451` | Worker 故障认领未确认任务后直接重新执行，若前节点已部分调用模型，可能引发二次计费。 | **【未开始】** 尚无 `xxl:ai:run:lock:{msgId}` 分布式防重执行锁。 |
| **P4** | **[RUN-002]** | 运行时容灾 | **多实例集群部署下 `/stop` 跨节点终止失效**<br>`ChatStreamTool.java#L158,L333` | `runContexts` 保存在单机 JVM 内存中，集群节点 `/stop` 路由到非执行节点时无法中断流。 | **【未开始（已降级至 P4 远期支持）】** 待多实例集群时引入 Redis Pub/Sub 广播终止事件或 Redis 取消标记位。 |
| **P2** | **[LLM-001]** | 运行时故障 | **模型底层调用受限于 OkHttp 60s 隐式超时**<br>`LlmModelFactory.java#L54-56,L98`<br>`application.properties#L76-79` | 推理模型长思考或长文输出超过 60s 被默认 Socket 超时强制掐断。 | **【已完成-261107】** 工厂构建 `OpenAiChatOptions` 时显式设置 `.timeout(Duration.ofMillis(streamTimeout))`；当前 `application.properties` 已配置 `xxl-ai.chat.stream.timeout=300000`（300s，工厂 `@Value` 兜底默认 180s），并新增 `xxl-ai.subagent.timeout-seconds=180`。 |
| **P2** | **[LLM-002]** | 可观测盲区 | **流式中断/异常终止时 Token 账单漏记（归零缺失）**<br>`LlmChatTool.java#L184-203`<br>`ChatStreamTool.java#L540-570` | 流式协议仅在尾帧下发 `usage`。当流中途异常断流（`FAILED`）或主动停止（`CANCELLED`）时未收到尾帧，导致 `tokenUsage` 落库为 `0`。 | **【已完成-261110（含 `TokenEstimationFallbackTest`，待补页面 Stop/断流专项验收）】** 尾帧精确值优先 + 中断/异常或未收到尾帧时采用 JTokkit 本地分词器估算兜底并打标 `estimated: true`。 |
| **P2** | **[TOOL-001]** | 运行时故障 | **超长 ToolCall 输出导致 SSE 转发通道超时**<br>`ObservableToolCallback.java`<br>`ChatStreamTool.java#L824,L914` | 超大工具调用期间无事件写入，易使流式通道静默超时断开。 | **【已完成-261103】** 通过 `ObservableToolCallback` 装饰器实时下发 `RUNNING/SUCCESS/ERROR` `tool` 帧保活结果流并截断保护（模型侧 16000 字符、Trace 侧 1000 字符）。 |
| **P2** | **[RAG-003]** | 交互体验 | **RAG 静默黑盒模式（分块与来源元数据丢失）**<br>`RagTool.java#L282-353`<br>`ChatStreamTool.java#L834-840` | 早期依赖默认 Advisor 吞噬切片来源，前端无法感知命中哪篇文档及相似度得分。 | **【已完成-261103】** 已改造为 `RagTool#retrieveForChat` 显式前置检索管线，随 SSE 推送 `reference` 帧并在前端折叠展示来源卡片。 |
| **P2** | **[TOOL-002]** | 提示词工程 | **单 Agent 挂载多工具导致的“中间迷失”踩踏**<br>*(来源: 实战排雷卷)* | 绑定大量 MCP/Skill 工具后全量注入 Schema，消耗大量上下文且易引发工具选择退化。 | **【未开始】** 拟随 `[FEAT-008]` 引入动态工具路由（Tool Retrieval），按用户意图检索最相关工具注入上下文。 |
| **P2** | **[PROT-001]** | 协议判定 | **MCP 服务 `/sse` 判定采用粗暴字符串包含**<br>`McpClientTool.java#L197` | `config.url.contains("/sse")` 易将包含 `sse` 子串的非 SSE 地址误判为 SSE 传输模式。 | **【已完成-261110（含 `McpClientTransportTest`）】** 新增 `isSseEndpoint(url)`，使用 `URI.create(url).getRawPath()` 精确判定路径是否以 `/sse` 结尾（去除末尾斜杠）。 |
| **P2** | **[TEST-001]** | 工程质量 | **默认跳过自动化测试且核心覆盖不足**<br>`pom.xml#L26` | `pom.xml#L26` 仍声明 `<maven.test.skip>true</maven.test.skip>`；默认构建不会执行测试。 | **【完成一半 / 进行中】** 全仓已补齐 **26 个单元/安全测试类**（`xxl-ai-api` 25 个含 HITL 3 个单测类 + `xxl-ai-sample` `LegacyErpMcpAdapterTest` 1 个）；但仍需评估放开默认跳过配置、并补齐真实中间件/SSE 端到端集成测试。 |
| **P2** | **[CONC-001]** | 并发与状态窗口 | **长期记忆归档锁无持有者校验且水位线未过滤生成中消息**<br>`MemoryArchiveTool.java#L123-133`<br>`SessionMsgMapper.xml#L106-111` | `stringRedisTemplate.delete(LOCK_KEY)` 在锁过期后易误删他节点锁；`maxIdByAgentVisitor` 未加 `status=1` 过滤，并发生成时水位线推进可能跳号漏归档。 | **【未开始】** 改用 Lua 脚本按 `instanceId` 原子校验删锁，并在 `maxIdByAgentVisitor` 补充 `status=1` 终态条件。 |
| **P2** | **[CONC-002]** | 并发隔离 | **Skill 运行期按 Agent 共享工作目录导致并发基线串扰**<br>`SkillToolFactory.java`<br>`SkillArtifactTool.java` | 同一启用 Skill 的 Agent 被多会话并发触发时共用 `agent_{agentId}` 运行目录，可能相互污染交付物基线差分快照。 | **【未开始】** 待重构为「只读技能模板目录 + Run/Session 级临时工作区」隔离执行并随 Run 清理。 |
| **P1** | **[SUBAGENT-001]** | 安全与路由准确性 | **SubAgent 瞬态专家无条件继承写 MCP 与模式 C 路由纠偏脆弱**<br>`SubAgentTool.java#L434-471,L873` | 1. 模式 B/C 动态裂变出最多 4 个并行瞬态专家无条件继承主 Agent 全部 MCP，缺乏只读/写操作策略拦截，存在并发重复写入外部系统的副作用风险；<br>2. `isRoleOverlapped` 入参 `task` 与 `staticIntro` 完全闲置，仅靠字面包含 + Bigram Dice `>=0.50`，易发生短词（如`安全`）误劫持与同义词漏劫持。 | **【未开始】** 见 [XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md](./XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md)：P0 新增 `SubAgentToolPolicy` 拦截写 MCP、重修 `isRoleOverlapped` 并为混合 Schema 增补 `dispatchType`。 |
| **P2** | **[EVAL-001]** | 评测科学性 | **RAG 评测存在“选手兼裁判”同源偏差且 `groundTruth` 未接入裁判**<br>`EvalExperimentServiceImpl.java#L301`<br>`EvalEngineTool.java#L128-211` | 1. RAG 模式强制 `targetRuntime = judgeRuntime`，同模型自产自评忠实度/相关性易偏高；<br>2. 样本集收集了 `groundTruth`，但 3 个裁判 Prompt 均未传入标准答案对照，仅作盲评。 | **【未开始】** 在 RAG 实验表单解耦“生成模型”与“裁判模型”两个下拉框，并在 `EvalEngineTool` 接入基于 `groundTruth` 的正确率判定。 |

---

## 四、 【功能点全景清单】与优先级划分 (Features)

### 4.1 功能演进总表

| 级别 | 功能编号 | 归属核心能力域 | 功能名称 | 标杆项目借鉴与价值 | 详细功能设计 | 落地状态/可行性 |
|---|---|---|---|---|---|---|
| **-** | **[FEAT-002]** | Agent 引擎 | **大模型生成的主动终止 (Stop)** | 对齐主流体验 | 前端 Stop 按钮 ➔ 后端 `/chat/stop` ➔ 标记 `cancelled` ➔ 线程 `interrupt()` ➔ 强杀 Skill 子进程 ➔ 回填终止正文。 | **已完成（单机闭环）**<br>*(仅保留集群缺陷 RUN-002)* |
| **P1** | **[FEAT-001]** | 全链路可观测 | **内聚式 Run 运行实例与 Trace 机制** | 借鉴 `LightBot` 核心理念 | **无需新建 `chat_run` 表**！直接复用 `xxl_ai_session_msg` 助手占位行作为 Run 实体，扩充 `ext_json` 字段沉淀 `runMeta` / `tokenUsage` / `spans` / `references` / `toolTraces` / `logs`。 | **已完成。高（B 级轻量化方案）** |
| **P2** | **[FEAT-003]** | RAG 知识库 | **RAG 引用来源卡片与元数据可视化** | 借鉴 `LightBot` 的 `QueryKnowledgeResult` | 1. `RagTool#retrieveForChat` 显式检索捕获切片，前置推送 `event: reference`；<br>2. `ext_json` 存储切片快照；<br>3. 前端在气泡上方展示折叠引用卡片与相似度得分。 | **已完成。高（B 级）** |
| **P2** | **[FEAT-004]** | RAG 知识库 | **向量+BM25多路召回与 RRF 融合** | 借鉴 `AiAgentDemo` 算法漏斗 | **零新增中间件**：基于轻量内存 BM25 倒排索引 + Milvus 向量双路召回，通过加权 RRF（倒数排名融合，QA 享受 1.15x 加成）合并，解决专有名词搜不到问题（后续演进见 [XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md](./XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md)）。 | **已完成 (2026-11-10，261114 页面实测通过)。高（B 级克制方案）** |
| **P2** | **[FEAT-005]** | AI 扩展体系 | **Agent 交付物产物沙箱 (Artifacts)** | 增强 Agent 生产力形态 | 1. Run 前对启用 Skill 的 `agent_{agentId}` 工作目录采集文件基线（含大小/mtime/CRC32）；Run 收尾通过 `SkillArtifactTool` 差异提取 `.sql`/`.html`/`.csv`/`.md` 复制归档至隔离产物区（`session_{sessionId}/run_{msgId}`，支持同目录重名去重与防穿越校验；显式排除 `SKILL.md` 元定义文件）；<br>2. 经 SSE `event: artifact` 与 `ext_json.artifacts` 同步前后端；<br>3. C 端对话页与 B 端对话管理均支持高亮卡片、HTML 沙箱隔离预览 / CSV 结构化表格 / MD 净化渲染 / SQL 源码查看及一键下载，并随会话/Agent 删除级联清理。 | **已完成 (2026-11-08，支持扩展至 .md)。中高（B 级）** |
| **P2** | **[FEAT-006]** | Agent 引擎 | **大模型推理超参数动态配置 (Options)** | 精准控制生成稳定性 | 在 Agent 编辑页开放 `Temperature`、`Top_P`、`Max_Tokens`，在 `LlmModelFactory` / `ChatStreamTool` 动态注入对应的 `OpenAiChatOptions`。 | **已完成 (2026-11-10，261113 页面实测通过)。极高（B 级）** |
| **P2** | **[FEAT-007]** | 全链路可观测 | **工具调用证据链与 Trace 回放** | 解决模型决策路径黑盒问题 | 基于 `ObservableToolCallback` 装饰器记录 Tool 类型、名字、入参摘要、结果摘要与耗时，前端以状态胶囊与抽屉时间线展开回放。 | **已完成。极高（B 级）** |
| **P2** | **[FEAT-010]** | Agent 引擎 | **Prompt 动态变量注入与表单槽位** | 增强 Prompt 动态适应能力 | 支持在系统提示词中定义 `{{input}}`、`{{user_role:default}}` 槽位，C 端会话进入与开始前渲染槽位表单，支持 session 级持久化与 Trace 注入快照。 | **已完成 (2026-11-10，261114 UI 修复并页面回归通过)。极高（B 级）** |
| **P2** | **[FEAT-011]** | RAG 知识库 | **检索测试台增强 (Playground) 与问答对 (FAQ)** | 对标 LightBot 检索测试 | 1. **测试台多维透视**：在 `doc.vue` 检索测试台中回显文档名 `docName`，支持 HYBRID / VECTOR / BM25 检索模式切换与临时阈值调优；<br>2. **QA 问答对管理**：支持手动录入精细化问答对，自动原子分块，享 1.15x 融合权重。 | **已完成 (2026-11-10，261114 页面实测通过)。高（B 级）** |
| **P2** | **[FEAT-012]** | 全链路可观测 | **全链路 LLM Trace 监控与实时日志流** | 对标 Langfuse / LightBot Trace | 基于 `TraceCollector` 捕获 `runMeta`（状态机/TTFT/总耗时/Worker 节点）、多轮累加 `tokenUsage`、阶段 `spans` 时延瀑布图、`toolTraces`（入出参 1000 字符摘要）、`references` 与 `logs` 实时日志流；前端提供 `TraceInspectorDrawer` 抽屉式回放（注：当前记录结构化指标与入出参摘要，暂未存储模型原始 HTTP Request/Response 全报文）。 | **已完成。中高（B 级）** |
| **P3** | **[FEAT-008]** | AI 扩展体系 | **动态工具路由与检索 (Tool Retrieval)** | 解决 `[TOOL-002]` 61 工具踩踏 | 根据用户提问，先检索出最相关的 3~5 个工具 Schema 喂给模型，避免塞爆 Prompt 并降低幻觉。 | **未开始。中（C 级）** |
| **P3** | **[FEAT-009]** | Workflow 编排 | **Workflow 可视化工作流编排 (DAG 画布)** | 借鉴 `LightBot` 18 节点工作流 | **分阶段演进**：<br>- 阶段一：6 类核心基础节点（开始、LLM、知识检索、工具调用、条件分支、结束）轻量 DAG 执行引擎与试跑调试抽屉；<br>- 阶段二：按路线 B 双出口方案（[XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md](./XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md)）推进 P0 `Workflow-as-a-Tool` + `OPEN-005` 收敛、P1 `HttpNodeHandler` + OpenAPI Token、P2 发布态快照与 Vue Flow 拖拽画布/Confirm 集成。 | **完成一半（阶段一 2026-11-12 完成并 261114 页面回归通过；阶段二待推进）。中（C 级）** |
| **P3** | **[FEAT-013]** | AI 扩展体系 | **SubAgents 多智能体协作体系** | 借鉴 LightBot SubAgent 协作 | **自适应单门面 + 并行调度模式**：按配置暴露 `delegate_specialist` / `decompose_and_spawn` / `dispatch_subagents`，支持预置专家与动态裂变混合并行（单批上限 4、Depth=1 隔离、180s 超时、级联取消与全链路 Trace/Token 汇聚；生产加固见 `[SUBAGENT-001]`）。 | **已完成 (2026-11-10，261113/14 页面回归 & 261206 源码复盘 + 浏览器联调；加固项见 `SUBAGENT-001`)。高（C 级）** |
| **P3** | **[FEAT-014]** | 评测体系 | **AI 应用与 RAG 质量量化评测体系** | 对标 LightBot 评测集与实验 | 上传 Benchmark 评测集（Question + Ground Truth），内置 RAG 评估器（HitRate@K/MRR/忠实度/相关性）与 Agent 任务达成率评估，输出批量对比实验报告。 | **已完成 (2026-11-12，261114 页面实测通过；偏差与工具链边界见 `EVAL-001` 与 `OPEN-001`)。中（C 级）** |
| **P3** | **[FEAT-015]** | RAG 知识库 | **知识图谱与 GraphRAG 增强** | 借鉴 LightBot 图谱检索 | 结合轻量图存储，实现文档实体与关系三元组抽取、图谱可视化与全局图检索，解决跨多文档关联推理难题。（**克制引入，不作核心依赖**） | **未开始。低（视资源选配）** |
| **P1** | **[FEAT-016]** | HITL 人工介入 | **云版 HITL 人工介入与免登高危阻断四阶段体系** | 借鉴 `LightBot` + `XXL-AI-Desk` 并按免登域收敛 | 见 [XXL-AI-云版HITL人工介入演进与待办落地清单-v1.0.md](./XXL-AI-云版HITL人工介入演进与待办落地清单-v1.0.md)：P0 `AskUserTool` 意图澄清（`ask_user` + `returnDirect=true` + `ChatInteractionCard.vue`）、P0.5 `ToolApprovalGuard` 免登高危物理直拒、P1 DAG `ConfirmNode` 24h 快照挂起恢复、P2 后台异体代批/SSO 票据。 | **完成一半（阶段一 P0+P0.5 已于 2026-12-06 合入 `dev-cloud` `f87070a6`，通过 8 项单测、`vue-tsc` 及 AGY 浏览器 E2E-1 实测；P1/P2 待推进）。高** |
| **P2** | **[FEAT-017]** | RAG 知识库 | **RAG 高阶后半程：Rerank 精排、多轮查询改写与富文档 ETL** | 补全第 7 篇四级漏斗后半程 | 突破当前 `.txt/.md` 限制，扩展 PDF/Word/Excel 富文档 ETL 解析、多轮上下文查询改写（Query Rewrite）及 Cross-Encoder `/rerank` 重排模型接入。 | **未开始。高（B 级）** |
| **P2** | **[FEAT-018]** | AI 扩展体系 | **ACI 工具失败结构化自愈协议** | 承接第 9 篇工具自愈设计 | 在 `ObservableToolCallback` 中将工具执行异常结构化为 `{errorCode, reason, suggestedAction, example}`，引导大模型在工具出错时自我纠偏重试而非直接放弃或瞎猜。 | **未开始。高（B 级）** |
| **P3** | **[FEAT-019]** | 评测体系 | **线上 Trace 一键转存评测样本（Bad Case 回流）** | 闭环第 6 篇 Trace ➔ 第 8 篇 Eval | 在 `TraceInspectorDrawer` 或后台「对话管理」页支持一键将线上典型问答、标准答案修订及引用上下文追加写入 `xxl_ai_eval_dataset`。 | **未开始。中（B 级）** |

---

## 五、 推荐实施路线图（三阶段攻坚）

```text
【阶段一：核心止血与精度筑基】（P0 致命级攻坚）
  1. [已完成] 修复 [CACHE-001]：LlmModelFactory 引入配置哈希指纹，RagTool 引入模型引用指纹，写后显式驱逐彻底根治双级死锁；
  2. [已完成] 修复 [RAG-CORE-002]：在知识库配置中引入 similarity_threshold（默认 0.40），并在底座向量与多路检索底层过滤拦截，杜绝模型闲聊幻觉；
  3. [已完成] 修复 [SPACE-CORE-001]：DashboardController 与对应 Mapper 强制追加 space_id 隔离，堵死租户全量看板数据泄露。

【阶段二：算法深化、交互跃迁与可观测】（P1 缺陷 + P2 核心功能）
  1. [已完成] 修复 [RAG-CORE-001]：将 RagTool 的字符暴力截断重构为递归语义分块（RagTextSplitter 按段落 -> 句子 -> 空格逐级切分，防断词断句）；
  2. [已完成] 治理 [CTX-001] & [CTX-002]：引入 ChatContextWindowTool（JTokkit cl100k_base 编码）按上下文预算动态滑动窗口装配提示词与历史；并将 RagTool#buildContextualQuestion 改为后置拼装在队尾当前 UserMessage 上（不动头部 SystemMessage），保住 SystemMessage + 全部历史对话 100% 命中前缀缓存；
  3. [已完成-261103] 架构落地【手术 1 & 2】：重构 RAG 为显式前置检索管线，上线 [FEAT-003] 引用来源卡片与 [FEAT-001]/[FEAT-012] 内聚式 Run/Trace 消息模型；
  4. [已完成-261103] 架构落地【手术 3】：引入 ObservableToolCallback 装饰器，上线 [FEAT-007] 工具证据链 Trace，并根治 [TOOL-001] 长任务超时；
  5. [已完成-261108] 落地 [FEAT-005]：上线 Agent 交付物产物沙箱（.sql/.html/.csv/.md 基线差异归档、HTML/CSV/MD/SQL 实时预览、一键下载与会话级清理）；
  6. [已完成-261110] 落地 [FEAT-006]：实现大模型推理超参数动态配置（Temperature / Top_P / Max_Tokens 动态注入与边界校验）；
  7. [已完成-261110] 落地 [FEAT-010]：Prompt 动态变量注入与表单槽位；
  8. [已完成-261110] 落地 [FEAT-011]：增强现有检索测试弹窗（回显文档名/支持 HYBRID·VECTOR·BM25 多模式与临时阈值打分透视）并支持 QA 问答对原子切分与录入；
  9. [已完成-261110] 落地 [FEAT-004]：基于轻量内存 BM25 倒排索引 + Milvus 向量实现分片级多路召回与加权 RRF 融合重排（QA 享受 1.15x 加成）。

【阶段三：工业级中台与前沿算法演进】（P2 容灾/安全缺陷 + P3 体系功能）
  1. [已完成-261110] 架构落地【手术 4】：以 Agent-as-a-Tool 模式上线 [FEAT-013] SubAgents 多智能体委派体系（单层委派、同空间隔离、Trace/Token 并入主会话、多选关联与自适应拆解）；
  2. [完成一半] 落地 [FEAT-009]：阶段一轻量 Workflow DAG 执行引擎（6 类节点 + 调试试跑）已于 261112 落地并完成 261114 页面回归；阶段二（Vue Flow 拖拽画布、18 节点及 OPEN-005 收敛）待后续推进；
  3. [已完成-261112] 落地 [FEAT-014]：构建 AI 应用与 RAG 质量量化评测体系（HitRate@K / MRR / LLM 忠实度与相关性 / 目标达成率，内聚 2 表闭环）；
  4. [部分完成] 加固 P2 级容灾并发与公网安全：[已完成-SEC-001] IDOR 鉴权、[已完成-SEC-002] Skill 深度防御、[未开始-DATA-001] 队列超限熔断、[未开始-RUN-001] 防重锁、[完成一半-TEST-001] 26 类单元测试已就绪；[RUN-002] 集群停止广播降至 P4 远期支持；
  5. [完成一半-261206] 落地 HITL 阶段一 [FEAT-016]：P0 AskUserTool 意图澄清与 P0.5 ToolApprovalGuard 免登高危物理直拒已合入 dev-cloud 并完成单测、vue-tsc 与 AGY 浏览器 E2E-1 联调；阶段二/三（ConfirmNode 与后台异体代批）待建；
  6. [未开始] 第二阶段深水区优化与补齐：SubAgent 写MCP隔离与路由修复 [SUBAGENT-001]、Eval 裁判解耦 [EVAL-001]、Workflow 路线 B 融合、RAG 后半程 [FEAT-017]、ACI 工具自愈 [FEAT-018]、Trace 回流评测 [FEAT-019] 及并发缺陷 [CONC-001/002]。
```

---

## 六、 工业级 Java AI Agent 平台（对标 LightBot 体系）6 大核心能力覆盖核对总表

| 核心能力域 | 期望核心指标与能力范围 | XXL-AI 当前源码现状（2026-12-06） | 当前总表覆盖情况与编号 | 判定结论与演进对齐方案 |
|---|---|---|---|---|
| **1. Agent 引擎** | 支持系统提示词、变量注入、多模型切换、海量模型自定义参数配置 | • 提示词：静态已有<br>• 模型切换：已有（指纹自失效缓存已闭环）<br>• 自定义参数：已有（`[FEAT-006]` 已完成）<br>• 变量注入：已有（`[FEAT-010]` 已完成） | • `[FEAT-006]` (P2) 大模型推理超参数动态配置（已完成）<br>• `[FEAT-010]` (P2) Prompt 动态变量注入与表单槽位（已完成） | **已全面闭环**。<br>超参数与动态变量模板槽位均已完成闭环支持。 |
| **2. Workflow 可视化编排** | 基于 DAG 的工作流引擎，18 种节点类型，拖拽式编排 | 阶段一轻量 DAG 引擎（`START`/`LLM`/`KB_RETRIEVAL`/`TOOL`/`CONDITION`/`END`）、JSON 拓扑编排、调试抽屉与执行记录已落地并页面通过；阶段二融合路线 B（`Workflow-as-a-Tool` + HTTP 节点 + OpenAPI + 拖拽画布）已出设计方案待建 | • `[FEAT-009]` (P3) Workflow 工作流编排（阶段一已完成 / 阶段二未开始） | **完成一半（阶段一闭环，核心痛点为业务与 Agent 出口断链）**。<br>优先按路线 B 补齐 `Workflow-as-a-Tool`、`HttpNodeHandler` 与 `OPEN-005` 发布态 `allowMock=false` 收敛。 |
| **3. RAG 知识库** | 文档上传 → 分块 → 向量化 → 检索 → 生成，完整 Pipeline，并支持高级检索测试、知识图谱、问答对等 | • 基础 Pipeline + 引用卡片：已有（`[FEAT-003]` 已完成）<br>• 嵌入模型缓存指纹失效：已修复（`[CACHE-001]`）<br>• 语义断句、相似度拦截、上下文后置：已完成（`[RAG-CORE-001]`、`[RAG-CORE-002]`、`[CTX-002]`）<br>• 向量+BM25多路召回与加权RRF重排：已完成（`[FEAT-004]`）<br>• 检索测试台增强与QA问答对：已完成（`[FEAT-011]`）<br>• 富文档 ETL、多轮查询改写、Rerank 精排：尚无 | • `[CACHE-001]` (P0) 嵌入模型指纹自失效（已完成）<br>• `[RAG-CORE-002]` (P0) 检索相似度阈值拦截（已完成）<br>• `[RAG-CORE-001]` (P1) 递归语义分块断句（已完成）<br>• `[CTX-002]` (P1) 动态 RAG 后置拼入当前 `UserMessage` 保前缀缓存（已完成）<br>• `[FEAT-003]` (P2) 引用来源卡片（已完成）<br>• `[FEAT-004]` (P2) 向量+BM25多路召回与 RRF 融合（**已完成-261110**）<br>• `[FEAT-011]` (P2) 检索测试台增强与 QA 问答对（**已完成-261110**）<br>• `[FEAT-017]` (P2) Rerank 精排、查询改写与富文档 ETL（**未开始**）<br>• `[FEAT-015]` (P3) 知识图谱与 GraphRAG 增强 | **基础检索与 BM25/RRF 已闭环，待补后半程精排与富文档 ETL**。<br>当前仅支持 `.txt/.md`，后续按 `[FEAT-017]` 补齐 PDF/Word/Excel 解析、查询改写与 Rerank（并发优化见 RAG 优化方案），按需推进图谱增强。 |
| **4. AI 扩展体系** | 工具 、 MCP、Skill、SubAgents、HITL 与工具治理 | • 内置执行工具 & Skill：已有（含 `xxl-ai-sample` 老 ERP 防腐适配层）<br>• MCP：已有客户端<br>• Agent 交付物产物沙箱：已完成（`[FEAT-005]`）<br>• SubAgents 自适应单门面 3 模式协同：已完成（`[FEAT-013]`，待加固写 MCP 与路由精度 `[SUBAGENT-001]`）<br>• HITL 阶段一（`AskUserTool` + `ToolApprovalGuard`）：**已合入 `dev-cloud` 并完成单测 + E2E-1**；P1/P2 待推进 | • `[FEAT-005]` (P2) Agent 交付物产物沙箱（**已完成-261108**）<br>• `[SEC-002]` (P2) Skill 宿主机深度防御（**已完成-261111**）<br>• `[FEAT-013]` (P3) SubAgents 多智能体协作体系（**已完成**，含 `[SUBAGENT-001]` 待加固）<br>• `[FEAT-016]` (P1) HITL 人工介入与免登高危阻断（**阶段一已完成-261206 / P1~P2 待推进**）<br>• `[FEAT-018]` (P2) ACI 工具失败结构化自愈（**未开始**）<br>• `[TOOL-002]` (P2) / `[FEAT-008]` (P3) 多工具中间迷失与动态路由 | **HITL 阶段一与多智能体已合入联调，下一步聚焦安全与鲁棒性收口**。<br>先补 E2E-4/5 免登高危 SQL 拦截实测，随后推进 `[SUBAGENT-001]`、`[FEAT-018]` 及 Workflow/HITL P1 集成。 |
| **5. 评测体系** | 数据集 + 评估器 + 实验，量化 AI 应用质量 | • 已落地微创 2 表架构（`xxl_ai_eval_dataset` + `xxl_ai_eval_experiment`），支持 HitRate@K/MRR 检索指标、LLM Judge 忠实度与答案相关性、Agent 达成率评估及抽屉式明细报告<br>• 已知短板：RAG 生成与裁判未解耦、未传 `groundTruth`（`[EVAL-001]`），`AGENT` 未挂工具链（`OPEN-001`）<br>• 线上 Trace 一键转存评测样本：尚无 | • `[FEAT-014]` (P3) AI 应用与 RAG 质量量化评测体系（**已完成-261112**）<br>• `[EVAL-001]` (P2) RAG 同源偏差与 `groundTruth` 缺失（**未开始**）<br>• `[FEAT-019]` (P3) 线上 Trace 一键转存评测样本（**未开始**） | **基础评测闭环，待补裁判解耦与 Bad Case 回流**。<br>已用 2 张内聚表实现全流程跑批对比；后续补齐 `[EVAL-001]`、`[FEAT-019]` Trace 回流并收敛 `OPEN-001` 工具链挂载取舍。 |
| **6. 全链路可观测** | LLM Trace、工具调用日志、实时日志流 | • 已基于 `xxl_ai_session_msg.ext_json` 完整落地 Run 状态机、TTFT/总耗时、多轮 Token 统计、时延瀑布图、工具入出参摘要证据链、实时 SSE 日志流抽屉，以及流式中断/异常本地 Token 估算兜底（`[LLM-002]` 已于 261110 完成） | • `[FEAT-001]` (P1) 内聚式 Run 实体与状态机（已完成）<br>• `[FEAT-007]` (P2) 工具证据链与 Trace 回放（已完成）<br>• `[FEAT-012]` (P2) 全链路 LLM Trace 监控与实时日志流（已完成）<br>• `[LLM-002]` (P2) 流式中断 Token 估算兜底（已完成-261110） | **已全面闭环**。<br>后续可按需补充 `[LLM-002]` 异常断流/主动终止时的页面专项回归验证。 |

---

## 七、 XXL-AI 核心架构评估与 4 项微创解耦施工蓝图

### 7.1 宏观架构研判：坚决守住 Monorepo 单体与双层正交铁律
1. **不拆多 Maven 子模块**：坚持 `xxl-ai-api` 单体工程，坚决不照搬 `LightBot` 拆分成 9 个子工程，保持单包打包部署、单端口对外、高内聚低依赖的绝对优势。
2. **不引入重型外部中间件**：中间件严格限制在 `MySQL + Redis + Milvus`，坚决不引入 Neo4j 或 Elasticsearch，BM25 混合检索基于 MySQL 全文/内存算法实现。
3. **严格遵守两条分层铁律**：`business/{module}` 负责业务编排与全部对外 Controller 入口；`business/harness` 承载无 Controller 的底层支撑引擎。

---

### 7.2 微观架构施工蓝图：Harness 内部 4 项微创手术

```mermaid
flowchart TD
    subgraph S1["手术 1：RAG 显式前置检索管线与前缀缓存保护【已完成】"]
        A1["ChatStreamTool 消费任务"] --> A2["RagTool.retrieveForChat(...) 显式检索 + 阈值拦截(RAG-CORE-002)"]
        A2 -->|命中切片| A3["appendResult(msgId, 'reference', json) 实时推前端卡片"]
        A2 -->|格式化切片| A4["RagTool.buildContextualQuestion(CTX-002) 拼入当前 UserMessage 尾部"]
        A4 --> A5["ChatContextWindowTool 滑动窗口 Token 预算裁剪(CTX-001)"]
        A5 --> A6["LlmChatTool.chat(...) 发起流式推理 (保 SystemPrompt + 历史前缀缓存)"]
    end

    subgraph S2["手术 2：内聚式 Run 实体与多模态 SSE 协议升级【已完成】"]
        B1["复用 xxl_ai_session_msg 助手占位行 (msgId 天然就是 Run ID)"]
        B2["session_msg 表 ext_json 存储 references, toolTraces, tokenUsage, spans, logs, artifacts"]
        B3["Redis 结果流支持 reference / tool / usage / artifact / trace 事件帧"]
    end

    subgraph S3["手术 3：ObservableToolCallback 统一工具装饰器【已完成】"]
        C1["ChatStreamTool#buildObservableTools 构建时统一外包装饰器"]
        C2["工具执行前：下发 tool 开始帧并刷新 Redis 结果流 (根除长任务超时 TOOL-001)"]
        C3["工具执行后：记录耗时、入参与结果摘要，写入当前对话的 ToolTrace 集合"]
    end

    subgraph S4["手术 4：Agent-as-a-Tool 模式实现 SubAgents 协作【已完成-FEAT-013】"]
        D1["xxl_ai_agent 表新增 sub_agent_ids (风格与 mcp_ids/skill_ids 一致)"]
        D2["在 buildTools 中将子 Agent 包装为 FunctionToolCallback"]
        D3["主 Agent 通过标准 Function Call 委派子 Agent，零执行引擎改造"]
    end
```

#### 详细施工设计：

* **手术 1（RAG 显式前置检索管线与前缀缓存演进）**：【已完成-261103，并在 261110 增强多路 RRF 与测试台】
  - 在 [`RagTool.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/rag/RagTool.java) 中已实现 `retrieveForChat(...)`，并全面落实 `similarity_threshold`（`[RAG-CORE-002]`，已完成）过滤拦截；
  - 在 [`ChatStreamTool.java#L904`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java#L904) 已前置调用 `retrieveForChat`：
    1. 命中切片非空时，立即 `appendResult(msgId, EVENT_REFERENCE, ...)`，前端即时展示引用卡片（**已完成**）；
    2. **前缀缓存保护演进（对应 `[CTX-002]`，已完成）**：采用 `RagTool#buildContextualQuestion` 将动态检索上下文拼在队尾的**当前 `UserMessage`** 上（不动头部的 `SystemMessage`，且不污染落库的用户原话），让前面的 `SystemMessage + 全部历史对话` 100% 命中前缀缓存；
    3. **Token 滑动窗口预算裁剪（对应 `[CTX-001]`，已完成）**：通过 `ChatContextWindowTool`（JTokkit `cl100k_base` 编码）按全局预算倒序保留完整 user-assistant 对话轮次，防止长文本打穿 Context Window。

* **手术 2（内聚式 Run 实体与多模态 SSE 协议）**：【已完成-261103，并在 261108 扩展 `artifact`】
  - 避免创建冗余的 `xxl_ai_chat_run` 表，复用 `xxl_ai_session_msg.ext_json`；
  - [`ChatStreamTool.java`](../xxl-ai-api/src/main/java/com/xxl/ai/api/business/harness/chat/ChatStreamTool.java) 的 Redis 结果流与 SSE 事件支持：`reference`、`tool`、`usage`、`artifact`、`trace`；
  - `saveAssistant` 结束时将运行快照统一写入 `ext_json`，前端刷新后回读与流式推送 100% 保持一致。

* **手术 3（`ObservableToolCallback` 装饰器）**：【已完成-261103】
  - 在 `com.xxl.ai.api.business.harness.chat` 下落地 `ObservableToolCallback implements ToolCallback`；
  - 在 `call()` / POJO `@Tool` 代理内部加入环绕拦截：前置写事件保活 Redis 结果流，后置收集耗时 `elapsedMs` 与入参出参摘要（1000 字符截断；返回大模型侧 16000 字符截断），同时解决工具 Trace 回放与长 ToolCall 超时断流问题。

* **手术 4（`Agent-as-a-Tool` 模式落地 SubAgents）**：【已完成-FEAT-013】
  - `xxl_ai_agent` 表增加 `sub_agent_ids VARCHAR(500)` 与 `auto_decompose_status`；
  - 早期按 `agent__{subAgentId}` 逐个注册，后续已演进升级为 `SubAgentTool` 自适应单门面 3 模式（`delegate_specialist` / `decompose_and_spawn` / `dispatch_subagents`）+ 4 路线程池并行调度；
  - 零侵入复用现有 ToolCalling 架构，实现父子智能体委派协作与全链路观测透传。

---

## 八、 待决策事项与架构权衡记录（Uncertain / Open Items）

> 记录近期代码审查与缺陷修复过程中识别出的架构分叉与产品取舍事项；以下各项涉及策略选择或跨阶段演进，暂保持现状并在本表沉淀结论后按排期推进。

| 优先级 | 编号 | 关联能力/缺陷 | 待定事项描述 | 当前暂定策略与已落实兜底 | 可选演进路线（利弊权衡） |
|---|---|---|---|---|---|
| **P3** | **OPEN-001** | `[FEAT-014]` Eval 评测 | **Eval Agent 模式是否挂载真实 MCP / Skill / RAG 工具链** | 当前 `EvalEngineTool#runAgentCase` 仅装配 `systemPrompt` + 单轮 `LLM` 生成（传入空工具数组），只验证基础指令遵循与直接问答能力。 | **路线 A（保持轻量）**：零工具执行风险，并发压测成本低；缺陷是无法真实衡量 Skill / MCP / RAG / SubAgent 工具调用链指标。<br>**路线 B（完整引擎接入）**：从 `ChatStreamTool#buildObservableTools` 抽离公共装配器，但必须同步配套只读工具白名单、逐 Case 临时沙箱清理与步骤/超时上限，防止批量异步评测打爆线程池或触发宿主机危险操作。 |
| **P3** | **OPEN-002** | `[FEAT-014]` Eval 评测 | **平台级“空间默认模型”概念缺失 vs 裁判模型必填取舍** | `xxl_ai_supplier_model` 表与模型管理暂无 `is_default` 或空间默认模型配置；当前创建实验前先校验前端指定 `judgeModelId`（强制归属当前空间）或自动回退至同空间首个可用聊天模型（并结合 Agent 目标自带模型），无任何可用模型时快速失败提示。 | **路线 A（显式选择 + 启用兜底）**：零表结构改动，行为可预期。<br>**路线 B（引入空间默认模型）**：在 `xxl_ai_space` / `xxl_ai_supplier_model` 新增默认 Chat / Embedding 模型配置，可同时简化 Eval 裁判模型、Workflow LLM 节点与检索测试台选择交互。 |
| **P2** | **OPEN-003** | `[SEC-001]` 访客鉴权 | **存量旧浏览器无 Token 兼容取舍 & 多实例分布式签名密钥一致性** | 修复“无 Token 时免验签放行”与“硬编码缺省密钥”高危漏洞：`/chat/load` 作为唯一握手入口，当客户端未携带有效签名 `X-Visitor-Token` 时**忽略不可信的客户端 `visitorId`** 并由服务端重发全新 UUID 与签名；未配置 `xxl-ai.chat.visitor.secret` 时改为启动生成 `SecureRandom` 32 字节密钥并输出 `WARN` 日志。 | **权衡影响**：<br>1. 升级前仅缓存了旧 `visitorId` 且无 Token 的存量浏览器首次打开会生成全新访客身份（无法在 C 端继承升级前无凭证的历史会话，管理后台仍可审计保留）；<br>2. 多实例/集群或重启需保持访客会话连续性时，运维**必须**显式在各节点统一配置 `xxl-ai.chat.visitor.secret`，或后续升级为 Redis 集中存储访客令牌。 |
| **P2** | **OPEN-004** | `[SEC-002]` Skill 安全 | **Skill 环境变量严格白名单对三方脚本运行时变量的扩展诉求** | `SkillToolFactory#buildSafeEnvironment` 由黑名单模式（仅屏蔽 `PASS/SECRET/...`）收紧为最小权限白名单模式（仅保留 `PATH/HOME/USER/LOGNAME/SHELL/LANG/LC_ALL/LC_CTYPE/TZ/TMPDIR/TEMP/TMP/TERM/PYTHONIOENCODING/PYTHONUNBUFFERED/VIRTUAL_ENV/CONDA_PREFIX/NODE_ENV`），阻断 `DATABASE_URL`、`AWS_*`、`REDIS_*` 等任意命名凭据泄露。 | **权衡影响**：第三方自定义 Skill 脚本若依赖特定环境变量（如 `HTTP_PROXY`、`JAVA_HOME`、自定义 `PYTHONPATH`）将无法直接读取；后续可按需增加配置项 `xxl-ai.skill.env.allowlist` 或在技能元数据中声明允许透传的变量白名单。 |
| **P3** | **OPEN-005** | `[FEAT-009]` Workflow | **阶段二发布态 Mock 开关收敛、人工节点及权限边界** | 阶段一调试试跑（`WorkflowServiceImpl#run`）默认启用 `allowMock=true`，方便未接入全部外部依赖时验证拓扑编排与变量传递逻辑。 | **阶段二强制收敛**：面向公网 API / 定时触发 / 已发布态执行必须强制关闭 `allowMock=false`；同时需补齐节点输入 Schema 校验、外部工具/HTTP SSRF 防护、单节点/全图超时与 Token 预算控制，以及分类器/代码沙箱/嵌套子流/人工审批挂起恢复能力。 |

---

## 九、 截至 2026-12-06 完成度盘点与未完成明细清单

> 基于第 3、4 节全量 **22 项缺陷** + **19 项功能**（合计 41 项）与当前 `dev-cloud`（含 `f87070a6` 合并 `feat/hitl-ask-and-guard`）源码、测试及设计文档对账核验：

### 9.1 已完成（25 项，含 13 项缺陷 + 12 项功能）

- **已完成缺陷（13 项）**：
  - **P0（3/3）**：`[CACHE-001]`、`[RAG-CORE-002]`、`[SPACE-CORE-001]`
  - **P1（3/3）**：`[RAG-CORE-001]`、`[CTX-001]` *(261114 页面实测)*、`[CTX-002]` *(261114 页面实测)*
  - **P2（7 项）**：`[SEC-001]` *(261114 页面+跨访客 IDOR API 实测)*、`[SEC-002]` *(261114 页面实测公网剥离 ShellTools + 单测覆盖)*、`[LLM-001]` *(300s 配置 + 180s 兜底)*、`[LLM-002]`、`[TOOL-001]`、`[RAG-003]`、`[PROT-001]`
- **已完成功能（12 项）**：
  - `[FEAT-001]`、`[FEAT-002]` *(单机闭环)*、`[FEAT-003]`、`[FEAT-004]` *(261114 页面实测)*、`[FEAT-005]`、`[FEAT-006]` *(261113 页面实测)*、`[FEAT-007]`、`[FEAT-010]` *(261114 修复+回归实测)*、`[FEAT-011]` *(261114 页面实测)*、`[FEAT-012]`、`[FEAT-013]` *(261113/14 回归 + 261206 复盘与浏览器联调；加固项见 `SUBAGENT-001`)*、`[FEAT-014]` *(261114 页面实测；偏差与工具链边界见 `EVAL-001` 与 `OPEN-001`)*。

### 9.2 完成一半 / 阶段性推进（3 项：1 缺陷 + 2 功能）& 关联待决策架构取舍（按优先级排序）

| 优先级 | 编号 | 类型 | 已完成 / 已兜底部分 | 未完成 / 待决策核心项 |
|---|---|---|---|---|
| **P1** | **`[FEAT-016]`** | 核心功能（阶段一完成） | **阶段一（P0 + P0.5）已于 2026-12-06 合入 `dev-cloud`（`f87070a6`）**：`AskUserTool`（`returnDirect=true`）+ `ChatInteractionCard.vue` + `ToolApprovalGuard`（含 `SUBAGENT_MCP`）；通过 8 项单测、`vue-tsc` 及 AGY 浏览器 **E2E-1**（意图澄清触发、卡片锁定与子专家续答） | 待补 **E2E-4/5**（免登高危 SQL 物理直拒）与 **E2E-3**（`F5` 刷新）专项浏览器验收；**P1** DAG `ConfirmNode` 挂起恢复与 **P2** 后台异体代批待推进 |
| **P2** | **`[TEST-001]`** | 工程质量（完成一半） | 全仓已补齐 **26 个单元/安全测试类**（`xxl-ai-api` 25 个含 HITL 3 个单测类 + `xxl-ai-sample` `LegacyErpMcpAdapterTest` 1 个，覆盖 RAG/RRF/QA、VisitorToken、Skill 隔离、DAG、Eval、SubAgent、HITL、Prompt 变量、推理超参数、流式 Token 兜底、MCP `/sse`、老 ERP MCP 适配） | `pom.xml#L26` 仍声明 `<maven.test.skip>true</maven.test.skip>`；需放开默认跳过配置并补全真实中间件/SSE 全链路集成测试 |
| **P2** | **`OPEN-003`** | 架构取舍（`[SEC-001]`） | 单机已彻底移除无 Token 放行与硬编码密钥，改为 `SecureRandom` 生成 | 生产多实例/集群或重启延续访客会话前，决定统一配置 `xxl-ai.chat.visitor.secret` 或改为 Redis 集中态存储 |
| **P2** | **`OPEN-004`** | 架构取舍（`[SEC-002]`） | 已从环境变量黑名单收紧为最小权限白名单，阻断凭据泄露 | 按三方自定义 Skill 依赖诉求，决定是否开放 `xxl-ai.skill.env.allowlist` 或技能级变量白名单声明 |
| **P3** | **`[FEAT-009]`** | 体系演进（完成一半） | **阶段一已完成（261114 页面回归通过）**：6 类基础节点 DAG 引擎、拓扑/租户校验、JSON 编辑、调试抽屉与执行记录；并已完成路线 B 双出口设计方案沉淀 | **阶段二待推进**：按 [XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md](./XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md) 落地 `Workflow-as-a-Tool`、HTTP 节点、OpenAPI Token 与 Vue Flow 拖拽画布/Confirm 集成 |
| **P3** | **`OPEN-005`** | 架构取舍（`[FEAT-009]`） | 阶段一调试试跑默认启用 `allowMock=true` 验证拓扑编排 | 进入阶段二发布态/公网 API/定时触发前，强制收敛 `allowMock=false` 并补全 Schema、SSRF 与超时/Token 预算防护 |
| **P3** | **`OPEN-001`** | 架构取舍（`[FEAT-014]`） | `EvalEngineTool#runAgentCase` 当前仅单轮 Prompt 推理，安全零副作用 | 决定保持轻量或接入完整工具链（若接入需配套只读白名单、逐 Case 临时沙箱清理与超时上限） |
| **P3** | **`OPEN-002`** | 架构取舍（`[FEAT-014]`） | 裁判模型未传时校验同空间归属并回退至目标 Agent / 空间首个启用聊天模型 | 决定维持显式选择+回退策略，还是在表结构引入平台级“空间默认 Chat/Embedding 模型”配置 |

### 9.3 尚未开始（13 项：8 项缺陷 + 5 项功能，按优先级排序）

1. **`[SUBAGENT-001]`（P1 缺陷 · 2026-12-06 补录）**：`SubAgentTool` 瞬态专家无条件继承写 MCP 与模式 C `isRoleOverlapped` 路由纠偏脆弱（见 [XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md](./XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md)）。
2. **`[EVAL-001]`（P2 缺陷 · 2026-12-06 补录）**：RAG 评测“选手兼裁判”同源偏差，且 `groundTruth` 未接入裁判打分。
3. **`[FEAT-017]`（P2 功能）**：RAG 高阶后半程（PDF/Word/Excel 富文档 ETL 解析、多轮查询改写 Query Rewrite、Cross-Encoder `/rerank` 重排；并发/检索优化参考 [XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md](./XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md)）。
4. **`[FEAT-018]`（P2 功能）**：ACI 工具失败结构化自愈协议（`{errorCode, reason, suggestedAction, example}`）。
5. **`[CONC-001]`（P2 缺陷）**：`MemoryArchiveTool` Lua 原子校验删锁与 `SessionMsgMapper#maxIdByAgentVisitor` 补充 `status=1` 过滤。
6. **`[CONC-002]`（P2 缺陷）**：Skill 运行期工作区按 Run/Session 临时隔离，消除多会话并发写 `agent_{agentId}` 导致的基线串扰。
7. **`[DATA-001]`（P2 缺陷）**：Redis Stream 任务流堆积超过 5000 条时入队前 `XLEN` 预检与主动熔断（当前仍直接 `.maxlen(5000)` 静默裁剪）。
8. **`[RUN-001]`（P2 缺陷）**：PEL 故障接管分布式防重执行锁（`SETNX xxl:ai:run:lock:{msgId}`），防 Worker 崩溃重启重复调用大模型计费。
9. **`[TOOL-002]`（P2 缺陷）& `[FEAT-008]`（P3 功能）**：多工具场景“中间迷失”治理与动态工具检索路由（Tool Retrieval，按意图筛选 Top-K 工具 Schema）。
10. **`[FEAT-019]`（P3 功能）**：线上 Trace 一键转存评测样本（Bad Case 回流至 `xxl_ai_eval_dataset`）。
11. **`[FEAT-015]`（P3 功能）**：知识图谱与 GraphRAG 增强（三元组抽取、图谱可视化与全局图检索，克制引入、按资源选配）。
12. **`[RUN-002]`（P4 缺陷）**：多实例集群部署下 `/stop` 跨节点终止广播（单机已闭环，已降级 P4 远期支持）。

### 9.4 近期页面测试覆盖边界备忘（避免误判“全仓均已 UI 回归”）

- **2026-12-06 AGY 内置浏览器实测记录（`dev-cloud` 合并 `feat/hitl-ask-and-guard` 后）**：
  - **`[FEAT-016]` 阶段一 E2E-1 + `[FEAT-013]` 多智能体联动通过**：在 `HITL-E2E-主控测试助手` 免登页触发 `ask_user` 生成 2 题单选卡，SSE 正常收敛、`TraceInspectorDrawer` 记录 `INTERACTION ask_user (50ms)` 与 `[interaction] 发起意图澄清追问（2 题）`；点选提交后卡片立即锁定为 `已确认 / 已失效`，并在第 2 轮自动触发委派 `HITL-E2E-DB子专家` 连续执行 `SUBAGENT_MCP` 查询。
  - **待补专项浏览器验收项**：`[FEAT-016]` 的 **E2E-3**（`F5` 刷新还原/防幽灵锁定）与 **E2E-4/5**（免登高危 SQL 物理直拒守卫、`SUBAGENT_MCP` 拦截、只读字面量防误杀）目前仅由 8 项单元测试覆盖，尚未跑真实浏览器 E2E。
- **2026-11-13 ~ 2026-11-14 已完成完整浏览器实测的模块**：`[FEAT-006]`、`[FEAT-013]`、`[FEAT-010]`、`[FEAT-011]`、`[FEAT-004]`、`[FEAT-014]`、`[FEAT-009 阶段一]`、`[SEC-001]`（含跨访客 API 实测）、`[SEC-002]`（公网剥离 `ShellTools`）、`[CTX-001]`（含 32KB×2 轮超预算裁剪）、`[CTX-002]`（多轮后置 RAG 与防污染校验）。
- **本轮未逐项跑页面专项回归的历史基线项**（依赖早先验证与单元测试）：`[CACHE-001]`（运行期热改 API Key 失效）、`[SPACE-CORE-001]`（跨空间切换看板校验）、`[FEAT-005]`（产物沙箱 `.sql/.html/.csv/.md` 预览/下载/删除级联）、`[LLM-002]`（主动 Stop/断流估算 Token）、`[PROT-001]`（MCP `/sse` 边界配置）、`[SEC-002]` 底层路径穿越/白名单极端攻击面。
- **2026-12-06 新增专项优化方案与策划文档索引**：
  - [XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md](./XXL-AI-RAG多路召回RRF与QA加权优化方案-v1.0.md)
  - [XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md](./XXL-AI-Workflow与Agent及业务融合优化方案-v1.0.md)
  - [XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md](./XXL-AI-SubAgent多智能体协作复盘纠偏与生产级优化方案-v1.0.md)
  - [2026-12-06-知识库上线就胡编？手写SpringAI-RAG量化评测中心｜Agent平台(八)-待办蓝图.md](./wechat/2026-12-06-知识库上线就胡编？手写SpringAI-RAG量化评测中心｜Agent平台(八)-待办蓝图.md)
- **补充实测边界说明**：当前 `xxl_ai_session_msg.content` 为 MySQL `TEXT`（上限 65,535 字节，`ext_json` 已为 `MEDIUMTEXT`）；常规及 32KB 长文本对话正常，若未来需直接粘贴超 65KB 原文输入，需评估将 `content` 同步升级为 `MEDIUMTEXT`。

