# XXL-AI RAG 多路召回 RRF 与 QA 加权优化方案（v1.0）

> 文档状态：待实施 ｜ 适用模块：`xxl-ai-api`（`harness/rag`） ｜ 目标特性：`[FEAT-004]` 多路召回融合、`[FEAT-011]` 检索测试台与 QA 切分

---

## 一、优化背景与现状调用拓扑

当前 XXL-AI 已经在主链路实现了「**Milvus 向量召回 + 内存 Okapi BM25 稀疏检索 + 加权 RRF 融合重排**」，并且该能力**并非仅停留在管理后台测试台**，而是已接入线上全部检索入口：

```mermaid
flowchart LR
    Chat["ChatStreamTool（公开/后台对话）"] -->|"retrieveForChat()"| RagTool["RagTool#search()"]
    Sub["SubAgentTool（子智能体）"] -->|"retrieveForChat()"| RagTool
    Eval["EvalEngineTool（评测引擎）"] -->|"retrieveForChat()"| RagTool
    Node["RetrievalNodeHandler（工作流节点）"] -->|"search()"| RagTool
    Probe["KnowledgeDocServiceImpl（向量检索测试台）"] -->|"searchForTest()"| TestProbe["RagTool#searchForTest()"]

    RagTool -->|"HYBRID / isTestMode=false"| RRF["RagBm25Tool#fuseWithRrf()"]
    TestProbe -->|"HYBRID/VECTOR/BM25 / isTestMode=true"| RRF
```

在实际代码走查与数学定量复核中，发现现有实现存在 **2 处真实代码 Bug**、**3 处参数与多库排序盲区** 以及 **1 处展示与遗留入口口径问题**。本方案按 **P0 → P1 → P2** 分阶段收敛，供后续排期实施。

---

## 二、现状核查与核心问题清单

### 2.1 问题总览

| 编号 | 优先级 | 问题分类 | 核心现象与源码位置 | 影响面 |
| :--- | :--- | :--- | :--- | :--- |
| **Q1** | **P0** | 代码 Bug | 纯向量命中的 `[QA]` 片段丢失 `qaChunk` 标记，拿不到 QA 加权（`RagTool#buildDocument`、`RagBm25Tool#fuseWithRrf`） | 同义改写提问仅向量命中时，QA 优先策略失效 |
| **Q2** | **P0** | 代码 Bug | `RagTool#retrieveForChat` 在嵌入运行时为空时直接 `continue` 跳过，短路了 `search()` 内置的 BM25 降级 | 未配嵌入模型或嵌入供应商异常时，对话无法降级 BM25 |
| **Q3** | **P1** | 参数盲区 | `RRF_K = 60` + `0.6 : 0.4` 下，纯 BM25 第 1 名得分低于向量第 10 名；小候选池分差被过度压扁 | 精确错误码 / 单号常被挤出 `topK = 5`，削弱关键词救援 |
| **Q4** | **P1** | 参数盲区 | `QA_BOOST_MULTIPLIER = 1.15` 在 `k = 60` 平坦曲线下等效跳升约 9 名，且无相关性前置门槛 | 弱相关 QA 片段容易反超双路第 1 名正文，造成霸榜误召回 |
| **Q5** | **P1** | 多库盲区 | `RagTool#retrieveForChat` 遍历绑定知识库后按库顺序直接 `add`，无跨库重排与全局 Top-K 截断 | 绑定多个知识库时低分前库片段压过高质量后库片段，上下文膨胀 |
| **Q6** | **P2** | 口径与遗留 | 排序依据 `rrfScore`，对外 `score` 却是另一套 `finalScore`；`RagTool#buildAdvisor` 仍保留旧纯向量实现 | 测试台易出现“排名第 1 分数反而低于第 2”的视觉倒挂 |

### 2.2 关键数学定量证明（`RagBm25Tool` 当前常量）

当前 `RagBm25Tool` 核心常量为 `RRF_K = 60.0d`、`WEIGHT_VECTOR = 0.6d`、`WEIGHT_BM25 = 0.4d`、`QA_BOOST_MULTIPLIER = 1.15d`：

$$\text{RRF}(d) = \left(\frac{0.6}{60 + r_{\text{vec}}(d)} + \frac{0.4}{60 + r_{\text{bm25}}(d)}\right) \times \beta_{\text{qa}}$$

1. **纯 BM25 第 1 名打不过向量第 10 名**：
   - 纯 BM25 第 1 名：$\frac{0.4}{60 + 1} \approx 0.00656$
   - 纯向量第 10 名：$\frac{0.6}{60 + 10} \approx 0.00857 > 0.00656$（甚至向量第 31 名 $\frac{0.6}{91} \approx 0.00659$ 仍更高）
   - 当向量路拉回 10 条候选且足够多片段过阈值时，纯 BM25 命中的精确工单号/错误码在 `topK = 5` 阶段会被截掉。
2. **`1.15x` 在 `k = 60` 下产生跨 9 名的跃迁**：
   - 普通正文双路第 1 名：$\frac{0.6 + 0.4}{60 + 1} \approx 0.01639$
   - `[QA]` 片段双路仅排第 9 名：$\frac{0.6 + 0.4}{60 + 9} \times 1.15 \approx 0.01667 > 0.01639$
   - 原本设计意图为“微调加权 15%”，但在分母 `k = 60` 压扁前 10 名分差（第 1 名与第 10 名仅差约 `14.7%`）的情况下，`1.15x` 直接跨越整个 Top-10 梯队。

---

## 三、分阶段优化方案

### 阶段 P0：修复真实代码 Bug（零破坏性、无需重建 Milvus 向量）

#### P0-1：修复纯向量命中 QA 片段 `qaChunk` 漏标 Bug

- **现状根因**：
  - `RagTool#buildDocument(long docId, int chunkIndex, String text)` 写入 Milvus 的元数据仅包含 `docId` 与 `chunkIndex`，未写入 `qaChunk`；
  - `RagBm25Tool#fuseWithRrf` 在注入向量候选时读取 `vHit.get("qaChunk")`，实际永远为 `null`；只有该片段同时被 BM25 命中时才会从 `Bm25Hit.qaChunk` 标回 `true`；
  - 现有单测 `RagHybridSearchAndQaTest#testQaChunkBoost` 因手工构造 `vQa.put("qaChunk", true)` 掩盖了该问题。
- **方案设计（零迁移优先）**：
  1. **利用内存索引做 O(1) 反查**：`RagBm25Tool.Bm25Index` 在 `buildIndex` 时已经计算过 `isQaDoc(doc.getName(), doc.getContent()) || RagTextSplitter.isQaFormatted(chunkText)`，新增 `Map<String, Boolean> chunkQaFlags`（`key = docId + "#" + chunkIndex`）及查询方法 `isQaChunk(long docId, int chunkIndex)`；
  2. **融合前统一补标**：在 `RagTool#search` 与 `RagTool#searchForTest` 收集 `vectorHits` 后（或将 `baseId` / `Bm25Index` 传入融合逻辑），按 `docId + "#" + chunkIndex` 从内存索引反查 `qaChunk`，兜底再用 `RagTextSplitter.isQaFormatted(text)` 判一次；
  3. **增量写入 Milvus 元数据**：同步改造 `RagTool#buildDocument`，支持传入 `boolean qaChunk` 写入元数据（供新向量化文档直接携带；**存量 Milvus 集合不依赖重建即可由步骤 1~2 立即生效**）。
- **Trade-off**：每知识库内存仅增加一个最多 10,000 条（受 `MAX_INDEXED_CHUNKS_PER_BASE` 限制）的布尔 Map，无迁移成本、完全向后兼容。

#### P0-2：打通对话侧向量不可用时的 BM25 降级通路

- **现状根因**：`RagTool#retrieveForChat` 在调用 `search()` 之前先执行 `SupplierRuntime runtime = loadEmbeddingRuntime(kb); if (runtime == null) continue;`，直接跳过了整个知识库，导致 `RagTool#search` 内部预留的“向量异常降级至 BM25 检索”永远无法在未配置/失效嵌入模型的库上触发。
- **方案设计**：
  1. 移除 `RagTool#retrieveForChat` 前置的 `loadEmbeddingRuntime(kb) == null` 短路 `continue`，统一进入 `search(kb, query, kb.getTopK())`；
  2. 仅当 `search()` 内判定 **向量不可用且 BM25 索引也为空** 时抛出异常，并由 `retrieveForChat` 捕获写入 `degradeNotices` 与 `TraceCollector` Span；
  3. 当向量异常但 BM25 成功兜底返回结果时，在 `RagTool#retrieveForChat` 的 Trace Span / Log 中显式补充降级说明（如「向量不可用，已降级 BM25 检索」），便于运维排查。
- **Trade-off**：Embedding 供应商临时欠费、限流或未配置时，已入库文档仍可由内存 BM25 保底召回；需注意提醒配置人员在未配向量模型时纯语义泛化能力会退化为关键词匹配。

---

### 阶段 P1：排序参数调优与多库全局重排

#### P1-1：收紧 QA 权重并增加相关性前置门控

- **涉及位置**：`RagBm25Tool` 常量 `QA_BOOST_MULTIPLIER` 与 `fuseWithRrf` 融合计分循环。
- **方案设计**：
  1. 将 `QA_BOOST_MULTIPLIER` 从 `1.15d` 收敛为 **`1.05d`**（在 `k = 25~30` 时等效提权约 1~2 名，符合“同档优先”初衷；若维持 `k = 60` 则建议 `1.03d`）；
  2. 增加**相关性前置门槛**，禁止弱相关 QA 无条件翻身：
     ```java
     double minQaThreshold = Math.max(0.60d, similarityThresh);
     boolean qaQualified = (cand.hasVector && cand.vectorScore >= minQaThreshold)
             || (cand.hasBm25 && cand.bm25NormScore >= 0.60d);
     if (cand.qaChunk && qaQualified) {
         rrfTotal *= QA_BOOST_MULTIPLIER;
     }
     ```
- **Trade-off**：
  - 优点：高相关 `[QA]` 依旧稳居同档正文之前，同时根除“半相关 QA 霸榜”；
  - 代价：用户提问与 QA 问法语义距离较远（向量分在 `0.45~0.59` 且无强关键词命中）时，QA 将按普通分片参与排序。

#### P1-2：下调小候选池 `RRF_K` 与关键词救援权重

- **涉及位置**：`RagBm25Tool` 常量 `RRF_K`、`WEIGHT_VECTOR`、`WEIGHT_BM25` 及 `fuseWithRrf`。
- **方案设计**（分两档推进）：

| 档位 | 参数配置 | 数值效果验证 | 适用场景与代价 |
| :--- | :--- | :--- | :--- |
| **轻量静态档（推荐先落）** | `RRF_K = 25.0d`<br>`WEIGHT_VECTOR = 0.55d`<br>`WEIGHT_BM25 = 0.45d` | 纯 BM25 第 1 名得分 $0.45/26 = 0.01731$，可压过纯向量第 7 名 $0.55/32 = 0.01719$，大幅提升精确错误码进 Top-5 的概率 | 仅改 3 个常量，零心智负担与性能开销；通用问答略微提高字面匹配敏感度 |
| **进阶动态权重档（按需）** | 透传 `query` 进 `fuseWithRrf`；命中高信噪比代码/单号特征时切 `0.40 : 0.60`，其余保持 `0.60 : 0.40` | 查 `ERR_SSO_401` / `TK2026112401` 时纯 BM25 第 1 名压过纯向量第 2 名；自然语言提问不损失语义权重 | 需严格限定标识符正则（如含下划线 `_` 或连续 4 位以上数字字母混合），防 `Spring 3` 等普通词误触发 |

#### P1-3：补齐 `retrieveForChat` 多知识库跨库重排与全局截断

- **涉及位置**：`RagTool#retrieveForChat`
- **关键避坑**：**严禁跨库直接拿各自的 `rrfScore` 比大小**——因为单库 `rrfScore` 是基于“该库内部局部排名”计算的，低相关库（最高相似度 `0.42`）的第 1 名与高相关库（相似度 `0.89`）的第 1 名拥有完全相同的局部 `rank = 1`，直接比 `rrfScore` 会出现严重误排。
- **方案设计**：
  1. 对所有绑定 `kbIds` 完成各自单库检索并封装 `TraceCollector.RagReference`；
  2. 当 `kbIds.size() > 1` 时，按绝对相关性参考分 **`ref.getScore()` 降序重排**（同分再保留原知识库绑定顺序）；
  3. 计算全局注入上限 `int globalTopK = Math.min(maxKbTopK * 2, 10)`（或后续从 Agent 配置读取）做统一截断，防止多库拼接撑爆模型有效注意力窗口。
- **Trade-off**：按绝对分跨库重排无需外部调用、成本为零；若同一 Agent 绑定的不同知识库使用了**不同厂家的 Embedding 模型**（分数分布区间存在天然偏移），彻底对齐需依赖 P2-2 的 Cross-Encoder Rerank。

---

### 阶段 P2：口径透明化与 Rerank 精排演进

#### P2-1：统一排序分 / 展示分认知与清理遗留入口

1. **测试台与日志展示分透明化**：
   - 保留 `rrfScore` 作为排序核心依据，同时在管理后台【向量检索】测试台卡片主位置优先展示 `融合排序分（RRF）`，将 `向量分`、`BM25 原始分/归一化分`、`finalScore` 并列为明细标签，避免测试人员看到“第 1 名 `score = 0.62` 低于第 2 名 `0.78`”误判为排序 Bug；
   - 在 `TraceCollector.RagReference`（可选扩展字段）或检索 Trace 日志中记录 `matchType`（`HYBRID` / `VECTOR` / `BM25`），方便排查线上问答究竟是哪条路召回。
2. **清理遗留 pure-vector Advisor**：
   - 全仓确认无业务引用 `RagTool#buildAdvisor(KnowledgeBase kb)` 后，为其添加 `@Deprecated(forRemoval = true)` 注解并计划下个版本移除，防止二开误调回纯向量检索。

#### P2-2：RRF 粗排 + 可选 Cross-Encoder Rerank 精排架构

- **演进定位**：RRF 仅依赖名次，属于无监督启发式融合，无法真正理解“查询意图与分片内容是否答非所问”，也无法对齐跨 Embedding 模型的分值尺度。在并发与算力允许时，建议升级为两阶段检索：

```
用户提问 ─┬─▶ Milvus 向量召回 (Top-15) ─┐
          └─▶ BM25 稀疏召回 (Top-15)  ─┴─▶ 加权 RRF 粗排去重 (Top-15)
                                                   │
                 ┌─── 未配 Rerank / 超时(>1.5s) ───┴─── 已配 Rerank 模型 ───┐
                 ▼                                                          ▼
          直接用 RRF Top-K                                    Cross-Encoder 精排打分 (0~1)
                                                                            │
                                                            QA 极小加分 (+0.03) + 阈值过滤 ➔ Top-5
```

- **降级兜底**：Rerank HTTP 请求超时（建议上限 `1500ms`）或返回异常时，自动回退 P1 调优后的 RRF Top-K 结果，确保主对话链路可用性不受精排服务波动影响。

---

## 四、单测回归与端到端验收清单

### 4.1 单元测试补齐清单（`RagHybridSearchAndQaTest.java`）

| 用例名 | 覆盖范围 | 预期断言 |
| :--- | :--- | :--- |
| `testVectorOnlyQaBoostViaIndexLookup` | 构造 **不显式带 `qaChunk` 键** 的向量命中，关联 `Bm25Index` 元数据反查 | 纯向量命中的 QA 片段仍可识别为 `qaChunk = true` 并获得加成 |
| `testWeakQaCannotHijackTopRank` | 普通正文双路第 1 名 vs `vectorScore = 0.45` 的第 9 名 QA 分片 | 未达前置相关性门槛，普通正文稳居首位 |
| `testExactErrorCodeRescueIntoTopK` | 向量返回 10 条高分普通正文，BM25 第 1 名为纯关键词命中 `ERR_SSO_401`（`normScore >= 0.70`） | `RRF_K = 25` + `0.55/0.45` 下，`topK = 5` 仍能将该错误码分片召回进结果 |
| `testMultiKbGlobalRerankAndFallback` | `retrieveForChat` 绑定 2 个知识库（库 A 返回 `0.45`，库 B 返回 `0.88`；另测库嵌入配置为空） | 跨库输出按相关性降序且受全局 Top-K 限制；无嵌入模型时不跳过、能走 BM25 降级 |

离线回归命令（PowerShell）：

```powershell
mvn -f xxl-ai-api/pom.xml test "-Dmaven.test.skip=false" "-Dtest=RagHybridSearchAndQaTest,RagTextSplitterTest"
```

### 4.2 页面端到端人工验收清单

1. **文档管理【向量检索】测试台**：
   - 上传同一批制度正文 + `[QA]` 问答对后，用**纯同义词**（不带原问题关键字）检索，确认触发纯向量命中时 QA 分片依然带有 `QA` 加权标记与有效排序提升；
   - 输入精确单号/错误码（如 `TK2026112401` / `ERR_SSO_401`），确认 `HYBRID` 模式下 Top-5 内稳定召回 `BM25` 救援片段。
2. **公开/后台 Agent 对话页**：
   - 为同一 Agent 绑定 2 个以上知识库提问，打开「**全链路追踪**」确认各库检索耗时、降级告警与最终 `buildContextualQuestion` 注入条数符合全局 Top-K 控制。

---

## 五、建议实施批次（Rollout Roadmap）

| 实施批次 | 包含项 | 改动文件范围 | 是否需重建索引/改表 | 风险评估 |
| :--- | :--- | :--- | :--- | :--- |
| **Batch 1（止血修复）** | **P0-1**（QA 零迁移反查补标）<br>**P0-2**（BM25 降级通路）<br>**P1-1**（QA 权重降为 `1.05` + 门槛）<br>**P1-2 轻量档**（`k=25`, `0.55/0.45`） | `RagTool.java`<br>`RagBm25Tool.java`<br>`RagHybridSearchAndQaTest.java` | **不需要**（存量 Milvus 立即生效） | 低风险，纯后端检索策略与单测回归 |
| **Batch 2（多库与体验）** | **P1-3**（多库跨库重排与全局截断）<br>**P2-1**（测试台 `rrfScore` 主展示、`buildAdvisor` 废弃标识） | `RagTool.java`、`KnowledgeDoc` 前端测试弹窗（如调主展示分） | **不需要** | 中低风险，重点验证多库排序与前端测试台显示 |
| **Batch 3（精度演进）** | **P1-2 进阶档**（按需，标识符动态权重）<br>**P2-2**（Cross-Encoder Rerank 接入与超时降级） | `KnowledgeBase` 实体/配置（如增加 Rerank 开关）、`SupplierService`、`RagTool` | **需评估 DB 字段扩充**（Rerank 模型选择） | 中风险，需联调外部 Rerank API 与耗时压测 |
