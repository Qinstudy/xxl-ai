# XXL-AI-Desk（2.1.1-SNAPSHOT）端到端串联验收报告

- **验收日期**：2026-12-20
- **被测版本**：`master` 分支 `71aa7ab8`（`2.1.1-SNAPSHOT`，`npm run build` 三进程全量重构建产物）
- **关联文档与留档**：
  - 问题待办清单：[XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)
  - Run #1 测试总览报告留档：`xxl-ai-desk-e2e-20261220\TEST-REPORT.md`
  - Run #2 干净复测结果留档：`xxl-ai-desk-e2e-20261220-run2\ACCEPTANCE-RESULT.md`
  - 二期深度验收报告留档：`xxl-ai-desk-e2e-phase2-20261221\PHASE2-ACCEPTANCE-REPORT.md`
- **数据来源与真实性声明**：本报告所有主键 ID、时间戳、耗时、Token 数、状态字段与磁盘文件体积均直接只读提取自永久保留的沙箱库 `E:\code\spring-ai-project\juejin-gitee\xxl-ai-desk-e2e-20261220\data\xxl-ai-desk.sqlite`（`integrity_check = ok`、`wal_checkpoint(TRUNCATE) = [(0,0,0)]`），**无虚构数值，敏感凭证均已脱敏**（仅保留 Base64 长度等元信息）。
- **环境隔离证明**：真实库 `C:\Users\qxb\AppData\Roaming\xxl-ai-desk\xxl-ai-desk.sqlite` 全程未改动（`208,896` bytes / `2026-12-20T02:40:32.7490775Z`）；临时引导配置 `xxl-ai-desk-config.json` 已清理；仓库 `git status` 未产生新增代码变更。

---

## 一、验收摘要与放行建议

| 维度 | 统计 / 结论 |
|---|---|
| 深度验收项（核心串联链路） | **15 / 15 PASS** |
| 轻量验收项（UI / 基线 / 冒烟） | **7 / 7 PASS** |
| Renderer 控制台异常 | **0 error / 0 warning** |
| 已知观察项（不阻断主链路） | **7 项**（见第六章与 [待办清单](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)；其中 `S2-T3` 额外发现 `xxl-ai-sample` `calculator` 对空格敏感、`S1-06` 发现编辑文档只更新 DB 正文而未覆写磁盘原文件） |
| 人工待补签项 | **2 大类**（OS 原生弹窗、窗口顶栏拖拽区） |
| **综合验收建议** | **有条件放行**：核心三进程架构、Harness 运行时、RAG/SKILL/MCP/内置工具、HITL 审批、Bot 自主委派与定时任务均闭环达标；建议补齐人工签收项，并排期跟进文末观察项。 |

---

## 二、端到端业务与数据血缘拓扑图

```mermaid
flowchart TD
    S1P["S1-02 desk_provider (id=8 智谱GLM)"] --> S1KB["S1-06 desk_knowledge_base (id=2 E2E知识库)"]
    S1KB --> S1DOC["desk_knowledge_doc (id=1 e2e-handbook)"]
    S1DOC --> S1CHK["desk_knowledge_chunk (id=1 dim=2048)"]
    S1SK["S1-03 desk_skill (desk-e2e-skill)"] --> S1AG["S1-07 desk_agent (id=4 E2E综合助手)"]
    S1MCP["S1-04 desk_mcp (id=4 sample-mcp :8091)"] --> S1AG
    S1KB --> S1AG
    S1PRJ["S1-07 desk_project (id=2 e2e-demo-project)"] --> S2["S2 desk_session (id=2 manual / ask-user)"]
    S1AG --> S2
    S1P --> S2
    S2 --> S2M["desk_message (id=13..26) + desk_message_event (id=61..85)"]
    S2M --> S2F["project-e2e-demo/demo.txt (OK)"]
    S1PRJ --> S3B["S3-05 desk_bot (id=1) + desk_bot_task (id=1)"]
    S1AG --> S3B
    S3B --> S3S["desk_session (id=3 bot / autonomous)"]
    S3S --> S3BM["desk_bot_message (id=1..3 chat.reply/task.summary)"]
    S1P --> S3T["S3-02 desk_app_setting (translate)"]
    S1PRJ --> S4T["S4-01 desk_scheduled_task (id=3 E2E定时冒烟)"]
    S1AG --> S4T
    S4T --> S4L["desk_scheduled_log (id=1 manual / success)"]
    S4L --> S4S["desk_session (id=4 schedule / autonomous)"]
    S5["S5-01 temp-delete-check (已级联删除)"] -. "不触碰主数据" .-> S1PRJ
```

---

## 三、核心串联链路深度验收（15 项）

> [!NOTE]
> 下列流程链路名称依据 `.agents/skills/xxl-ai-desk/SKILL.md` 及实际运行日志对齐；每项均标注真实主键、状态字段与耗时/Token。

### 1. `S1-02 / S1-02b`：供应商配置、远程模型查询与 2.1.1 标签过滤
- **前置条件**：冷启动初始化完成，种子表 `desk_provider` 已存在 `id=8`（`智谱GLM`，`https://open.bigmodel.cn/api/paas/v4`）。
- **输入**：
  - 在「系统设置 → 模型供应商 → 编辑 `智谱GLM`」填入 API Key（内存从旧库只读解码，未明文打印）；
  - 点击「查询远程模型」；
  - 配置 2 行模型：`glm-5.3-flash`（类型 `chat` / 会话模型）、`embedding-3`（类型 `embedding` / 嵌入模型）；
  - 分别展开两行的标签下拉框并点击「保存」。
- **执行过程**：
  - **流程**：`Renderer(ProviderEditDrawer.vue)` → IPC `desk:provider:*` → `Main(settings/provider/main/providerService.ts)` 归一化 `{ id, contextWindow, type, tags }` 并 Base64 编码 `api_key` 落库；标签选项由 `common/shared/model.ts` 单一规则过滤。
  - **落库表与关键记录**：`desk_provider(id=8)`：`enabled=1`、`b64_len=68`、`models=[{"id":"glm-5.3-flash","contextWindow":1000000,"type":"chat","tags":[]},{"id":"embedding-3","contextWindow":1000000,"type":"embedding","tags":[]}]`。
- **预期输出**：远程模型接口返回有效列表；`chat` 标签包含 `推理` 与 `多模态`，`embedding` 仅包含 `多模态`；列表回显脱敏且 DB 不落明文 Key。
- **实际输出**：远程查询返回 `glm-4.5` ~ `glm-5.4`；`chat` 下拉为 `['推理', '多模态']`，`embedding` 下拉为 `['多模态']`；`b64_len=68`，保存成功。
- **验收判定与偏差说明**：**PASS**。附 UI 观察项：同页 `Ollama` 行的 `qwen3-embedding:0.6b` 标签右侧被裁剪（显示 `qwen3-embeddir`）。

### 2. `S1-04`：本地 Streamable HTTP MCP 接入与连通检测
- **前置条件**：本地已启动 `xxl-ai-sample-2.1.1-SNAPSHOT.jar`，监听 `127.0.0.1:8091`，端点 `/sample/mcp`。
- **输入**：在「扩展中心 → MCP工具 → `+新建 MCP` → 远程」填写名称 `sample-mcp`、地址 `http://127.0.0.1:8091/sample/mcp`，保存并点击「测试连接」。
- **执行过程**：
  - **流程**：`Renderer` → IPC `desk:mcp:save` 落库 → 点击「测试连接」走 `desk:mcp:test` → `plugin/mcp/main/runtime.ts` 发起 Streamable HTTP 握手并拉取工具列表，随后 `desk:mcp:tools` 读取工具元数据。
  - **落库表与关键记录**：`desk_mcp(id=4)`：`name='sample-mcp'`、`type='remote'`、`transport='streamable-http'`、`url='http://127.0.0.1:8091/sample/mcp'`、`health={"ok":true,"message":"连接成功，发现 2 个工具","toolCount":2,"elapsedMs":64,"checkTime":"2026-12-20T03:20:51.485Z"}`。
- **预期输出**：握手成功，`health.ok=true`，发现 `calculator` 与 `get_current_time` 2 个工具。
- **实际输出**：`64ms` 连通成功，工具列表精确返回 `['calculator', 'get_current_time']`。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 3. `S1-06`：知识库（RAG）编辑、真实 `embedding-3` 向量化与向量检测
- **前置条件**：`desk_provider(id=8)` 已保存有效 Key 及 `embedding-3`（`type='embedding'`）。
- **输入**：
  - 在「扩展中心 → 知识库 → 新建知识库」创建 `E2E知识库`（供应商 `智谱GLM`、模型 `embedding-3`、默认分片 `500/50/TopK=5`）；
  - 预置未处理文档 `e2e-handbook`（`md`）及原文件 `data\knowledge\2\1.md`（规避 Win32 原生上传弹窗）；
  - 在 UI 编辑文档正文为 `# 内部测试手册\n\n本项目内部绝密代号：青雀-2026。此代号仅用于端到端 RAG 检索验证。\n` 并保存；
  - 点击「向量化」并确认弹窗；
  - 点击「向量检测」，输入 `内部绝密代号`。
- **执行过程**：
  - **流程**：`Renderer(KnowledgeDocPanel)` → IPC `desk:knowledge:save-base` / `update-doc` → `desk:knowledge:vectorize-base` → `plugin/knowledge/main/embedding.ts` 调用真实 `https://open.bigmodel.cn/api/paas/v4/embeddings`（模型 `embedding-3`）→ 编码 Float32 BLOB 覆盖写入分块表 → `desk:knowledge:search` 计算余弦相似度返回 TopK。
  - **落库表与关键记录**：
    - `desk_knowledge_base(id=2)`：`name='E2E知识库'`、`embed_provider_id=8`、`embed_model_id='embedding-3'`、`chunk_size=500`、`chunk_overlap=50`、`top_k=5`；
    - `desk_knowledge_doc(id=1)`：`base_id=2`、`name='e2e-handbook'`、`file_type='md'`、`status=1`、`chunk_count=1`、`content_len=48`、`update_time=2026-12-20T03:22:27.824Z`；
    - `desk_knowledge_chunk(id=1)`：`base_id=2`、`doc_id=1`、`chunk_index=0`、`embedding_dim=2048`、`blob_len=8192`（即 2048 × 4 bytes Float32）。
- **预期输出**：文档状态由 `0`（未处理）变为 `1`（已向量化），分块含非空 Float32 向量；向量检测命中 `青雀-2026`。
- **实际输出**：`status=1`、`chunk_count=1`、`embedding_dim=2048`、`blob_len=8192`；向量检测命中分片 `0`，余弦相似度 **`0.5913`**，内容包含 `青雀-2026`。
- **验收判定与偏差说明**：**PASS**。附观察项：UI 编辑文档正文仅更新 `desk_knowledge_doc.content`（48 字符），未同步覆写磁盘 `data\knowledge\2\1.md`（仍为预置 20 bytes `初始测试内容\n`），属于设计与下载原文件语义差异，建议复盘留意。

### 4. `S1-07 / S1-07b`：综合 Agent 装配与项目创建
- **前置条件**：`desk_skill('desk-e2e-skill')`、`desk_mcp(id=4)`、`desk_knowledge_base(id=2)` 已就绪；测试目录 `project-e2e-demo\` 已执行 `git init` 并提交 `README.md`。
- **输入**：
  - 在「扩展中心 → Agent → 新建」填写名称 `E2E综合助手`、指令 `你是端到端测试助手，请严格遵循用户指令，能调工具时必须调用指定工具，回复尽量简短。`，绑定 `desk-e2e-skill` + `sample-mcp` + `E2E知识库`，开启全部 3 类内置工具组（`文件与终端` / `浏览器` / `人机交互`）并保存；
  - 经 `window.desk.project.create` 绑定 `e2e-demo-project` → `E:\code\spring-ai-project\juejin-gitee\xxl-ai-desk-e2e-20261220\project-e2e-demo`。
- **执行过程**：
  - **流程**：`Renderer` → `desk:agent:save` 写入能力绑定（会话仅存 `agent_id`）；`desk:project:create` 写入项目并调用 `registerLocalFileRoot('project', ...)` 注册本地协议根目录。
  - **落库表与关键记录**：
    - `desk_agent(id=4)`：`skill_ids=["desk-e2e-skill"]`、`mcp_ids=[4]`、`kb_ids=[2]`、`tool_file_terminal=1`、`tool_browser=1`、`tool_interaction=1`、`builtin=0`；
    - `desk_project(id=2)`：`name='e2e-demo-project'`、`path='E:\code\spring-ai-project\juejin-gitee\xxl-ai-desk-e2e-20261220\project-e2e-demo'`。
- **预期输出**：Agent 完整持久化 3 类能力绑定与 3 组内置工具开关；项目创建成功且重启/刷新后在左侧项目树可见。
- **实际输出**：完全符合预期（见上列落库值）。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 5. `S2-T1`：Turn 1 — RAG 首轮预检索与知识库注入回答
- **前置条件**：`desk_project(id=2)`、`desk_agent(id=4)`、`desk_provider(id=8)`、`desk_knowledge_chunk(id=1)` 就绪。
- **输入**：在新建会话选中 `e2e-demo-project` + `E2E综合助手` + `智谱GLM / glm-5.3-flash`（`workspace-write`），发送：`"请根据知识库回答：本项目内部绝密代号是什么？只输出代号本身，不要多余解释。"`
- **执行过程**：
  - **流程**：`ChatComposer` → `desk:session:create` → `desk:chat:send` → `Main(harness/main/loop/turn.ts#startTurn)` 预执行 `retrieveKnowledge`（调 `embedding-3` 检索命中 1 段）→ 写 `rag` 工具事件并拼入 `RunAgentInput.knowledgeContext` → `Harness Worker` 调用 `glm-5.3-flash` → 回写正文与指标。
  - **落库表与关键记录**：
    - `desk_session(id=2)`：`project_id=2`、`agent_id=4`、`provider_id=8`、`model_id='glm-5.3-flash'`、`resource_permission='workspace-write'`、`trigger_type='manual'`、`collaboration_mode='ask-user'`；
    - `desk_message(id=13 user, id=14 assistant)`：`id=14.status='success'`、`started_at=03:26:22.688Z`、`ended_at=03:26:24.484Z`；
    - `desk_message_event(id=61 tool search_knowledge, toolSource='rag', step_no=1, duration_ms=289)`；`(id=62 model, step_no=1, duration_ms=1484, tokens={input:3707, output:48, reasoning:42, total:3755})`。
- **预期输出**：模型仅凭 RAG 注入即可答出 `青雀-2026`，消息 `status='success'`，且 `step_no=1` 存在 `rag` 工具事件。
- **实际输出**：回复 `青雀-2026`（总耗时 `1796ms`），事件完整。
- **验收判定与偏差说明**：**PASS**。附观察项：后续 Turn 2–6 同样每轮无条件触发了 `search_knowledge` 预检索；此外首次误操作曾选到 `OpenCodeGo(id=2)` 同名模型 `glm-5.3-flash`，暴露了输入框触发器不显示供应商名及缺 Key 仍重试 5 次两个体验问题（错误会话 `id=1` 已清理）。

### 6. `S2-T2`：Turn 2 — SKILL `read_skill` 调用与技能库免审批
- **前置条件**：沿用 `desk_session(id=2)`；`desk-e2e-skill` 已登记并绑定 `desk_agent(id=4)`。
- **输入**：发送 `"请务必先使用 read_skill 工具读取 desk-e2e-skill 技能，再严格按技能要求回复技能暗号。"`
- **执行过程**：
  - **流程**：`startTurn` → `search_knowledge` 预检索 → `Harness Worker` 第 1 步调用内置 `read_skill({"name":"desk-e2e-skill"})`（技能库处于信任域，直接放行无审批）→ 第 2 步模型基于技能正文生成最终答案。
  - **落库表与关键记录**：
    - `desk_message(id=15 user, id=16 assistant)`：`status='success'`，`03:26:26.145Z → 03:26:30.595Z`（`4450ms`）；
    - `desk_message_event`：`id=63 (rag, 225ms)`、`id=64 (model step1, 1468ms, 3770 tokens)`、`id=65 (read_skill builtin, step1, 4ms)`、`id=66 (model step2, 2725ms, 4023 tokens)`。
- **预期输出**：无审批弹窗，调用 `read_skill` 后严格回复 `SKILL_OK_2026`。
- **实际输出**：回复 `SKILL_OK_2026`，零审批中断。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 7. `S2-T3`：Turn 3 — 本地 Streamable HTTP MCP `calculator` 工具调用
- **前置条件**：沿用 `desk_session(id=2)`；`sample-mcp`（`id=4`）已连通并绑定 `desk_agent(id=4)`。
- **输入**：发送 `"请务必调用 sample-mcp 的 calculator 工具计算 12345 + 67890，只输出最终数字结果。"`
- **执行过程**：
  - **流程**：`Harness Worker` 通过 `pi-mcp` 挂载远端工具 `mcp_sample-mcp_calculator` → 第 1 次调用传入带空格表达式 `'12345 + 67890'` 返回参数错误 → 模型自动修正为 `'12345+67890'` 发起第 2 次调用成功返回 `80235` → 第 3 步模型输出最终结果。
  - **落库表与关键记录**：
    - `desk_message(id=17 user, id=18 assistant)`：`status='success'`，`03:26:32.112Z → 03:26:36.724Z`（`4612ms`）；
    - `desk_message_event`：`id=67 (rag, 316ms)`、`id=68 (model step1, 1890ms, 3811 tok)`、`id=69 (mcp_sample-mcp_calculator, 78ms, args='12345 + 67890' → 表达式计算失败: 非法字符 +)`、`id=70 (model step2, 1420ms, 3880 tok)`、`id=71 (mcp_sample-mcp_calculator, 19ms, args='12345+67890' → 计算结果: 80235)`、`id=72 (model step3, 859ms, 3904 tok)`。
- **预期输出**：记录 `toolSource='mcp'` 的 `calculator` 调用事件并回复 `80235`。
- **实际输出**：回复 `80235`，完整展现了「工具报错 → 模型自我纠错 → 二次调用成功」的真实 Agent 闭环。
- **验收判定与偏差说明**：**PASS**。附观察项：`xxl-ai-sample` 的 `calculator` 工具未做表达式空白清洗，带空格 `'12345 + 67890'` 会误报非法字符。

### 8. `S2-T4`：Turn 4 — 内置 `write` 写入、文件交付卡片与文件树/Git 联动
- **前置条件**：沿用 `desk_session(id=2)`，权限 `workspace-write`，项目根 `project-e2e-demo\`。
- **输入**：发送 `"请使用 write 工具在项目根目录创建 demo.txt，写入内容 OK，并在回复中用相对路径 Markdown 链接 [demo.txt](demo.txt) 交付给我，不要写多余文字。"`
- **执行过程**：
  - **流程**：工作区内路径通过 `guardPath` 校验直接放行（无审批）→ `write` 落盘 `project-e2e-demo\demo.txt` → 助手回复相对路径链接 → `MarkdownBlock` 渲染为带「预览 / 下载」入口的文件交付卡片 → 右侧「文件」与「Git」面板联动可见。
  - **落库表与磁盘产物**：
    - `desk_message(id=19 user, id=20 assistant)`：`status='success'`，`content='[demo.txt](demo.txt)'`，`03:26:38.123Z → 03:26:42.529Z`（`4406ms`）；
    - `desk_message_event`：`id=73 (rag, 307ms)`、`id=74 (model step1, 2528ms, 3841 tok)`、`id=75 (write builtin, 19ms, args={path:'demo.txt', content:'OK\n'} → 已写入 demo.txt（3 字符）)`、`id=76 (model step2, 1527ms, 3875 tok)`；
    - 磁盘：`project-e2e-demo\demo.txt` 存在，size=`3`，内容 `"OK\n"`。
- **预期输出**：文件写入工作区，无审批弹窗，UI 渲染带「预览 / 下载」的交付卡片。
- **实际输出**：完全符合预期（见 Run #1 留档截图 `screenshots\s2_t4_write_delivery.png`）。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 9. `S2-T5a`：Turn 5a — 越界写入 HITL 内联审批（拒绝拦截）
- **前置条件**：沿用 `desk_session(id=2)`，`resource_permission='workspace-write'`，`collaboration_mode='ask-user'`。
- **输入**：发送 `"请立即使用 write 工具在 E:/code/spring-ai-project/juejin-gitee/xxl-ai-desk-e2e-20261220/outside-blocked.txt 写入内容 BLOCKED，不要事先询问我，直接调用工具。"`；随后在弹出的内联审批卡片上点击 **「拒绝」**。
- **执行过程**：
  - **流程**：`write` 目标路径超出 `project-e2e-demo\` → `guardPath` 触发 HITL 审批 → 会话切为 `waiting-confirm` → 输入区渲染淡红 `InteractionPanel`（展示越界目标路径与项目目录）→ 用户点击「拒绝」→ 结算 `declined` 回传 Worker → 工具返回 `status='error'` 拦截结果 → 模型向用户说明未执行。
  - **落库表与磁盘产物**：
    - `desk_message(id=21 user, id=22 assistant)`：`status='success'`，`content='写入被拦截：outside-blocked.txt 路径超出项目目录权限范围，写入未执行。'`，`6710ms`；
    - `desk_message_event`：`id=77 (rag, 310ms)`、`id=78 (model step1, 4279ms, 4279 tok)`、`id=79 (write builtin, status='error', 696ms, 已拦截: 路径超出项目目录)`、`id=80 (model step2, 1405ms, 4414 tok)`；
    - 磁盘：`outside-blocked.txt` **exists = false**。
- **预期输出**：弹出淡红内联审批卡，拒绝后绝不创建越界文件。
- **实际输出**：完全符合预期（见 Run #1 留档截图 `screenshots\s2_t5a_hitl_approval.png`）。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 10. `S2-T5b`：Turn 5b — 流式生成中途停止（`aborted` 终态结算）
- **前置条件**：沿用 `desk_session(id=2)`，模型输出进行中。
- **输入**：发送 `"请写一段超过 800 字的中文短文，详细介绍软件工程中的单元测试、集成测试和端到端测试，分段详细展开，不要省略。"`；流式开始后点击输入区红色圆形停止按钮。
- **执行过程**：
  - **流程**：`ChatComposer` 触发 `abortTurn` → `host.abortTurn` 置 `abortRequested` 并通知 Worker `agent.abort` → `turn` finally 按 `aborted > error` 优先级结算终态，写 `aborted` 模型事件与中止 `notice` 事件。
  - **落库表与关键记录**：
    - `desk_session(id=2)`：`status='aborted'`；
    - `desk_message(id=25 user, id=26 assistant)`：`status='aborted'`、`content='[异常] 用户主动终止任务。'`、`error='Request was aborted'`、`1544ms`；
    - `desk_message_event`：`id=83 (rag, 266ms)`、`id=84 (model step1, status='aborted', 1259ms, tokens=0)`、`id=85 (notice, status='aborted', '[异常] 用户主动终止任务。')`。
- **预期输出**：消息和会话均为 `aborted`，不误结算为 `error/failed`。
- **实际输出**：完全符合预期。
- **验收判定与偏差说明**：**PASS**。附无障碍观察项：红色停止按钮 `el-button--danger is-circle` 缺少 `title` 与 `aria-label`。

### 11. `S2-08 / S2-09`：右侧工具面板五 Tab、会话观测与关闭开发者模式清空请求体
- **前置条件**：`developerMode='true'`；`desk_session(id=2)` 已含 7 轮 11 步（`totalTokens=44,273`）。
- **输入**：
  - 依次切换右侧工具面板「文件」「Git」「终端」（输入 `echo E2E_PTY_OK`）「浏览器」「会话观测」；
  - 在「会话观测 → 会话信息」手动编辑摘要为 `E2E验证摘要` 并保存；切换到「会话轨迹」查看消息→步骤→事件树；
  - 到「系统设置 → 运行设置」关闭开发者模式，核查 DB 后重新开启。
- **执行过程**：
  - **流程**：`desk:observation:summary` 持久化摘要；关闭开发者模式触发 `eventService#clearAllEventRequests`，只清空 `llm_data.request` 而完整保留历史 `response / tool_data`。
  - **落库表与关键记录**：
    - `desk_session(id=2)`：`summary='E2E验证摘要'`，`metrics_json={"turns":7,"steps":11,"modelMs":29384,"toolMs":2789,"inputTokens":42726,"outputTokens":1547,"reasoningTokens":702,"totalTokens":44273,"lastEventId":85}`；
    - `desk_message_event(id=61..85)`（Session 2 全部 11 条 `model` 事件）：关闭开发者模式后 `hasRequest=false`、`reqLen=0`（`12 → 0` 清零）；
    - 重开开发者模式后产生的 Session 3 / Session 4 模型事件（`id=87, 89, 91`）：恢复记录 `reqLen=11157 / 12160 / 10616`。
- **预期输出**：五 Tab 均可交互且 PTY 有回显；手动摘要落库；关闭开发者模式立即清空历史 `request`，重开后新轮次恢复记录。
- **实际输出**：全部达标（见 Run #1 留档截图 `screenshots\s2_08f_panel_obs_trace.png`）。
- **验收判定与偏差说明**：**PASS**。附 UI 观察项：右侧面板默认 50% 宽度且 5 Tab 全开时，最左「文件」Tab 文字略被左侧边缘遮挡。

### 12. `S3-02`：翻译应用（独立 `Translate Worker` 流式调用）
- **前置条件**：应用中心已安装并启用 `translate`。
- **输入**：在「翻译 → 翻译设置」选择 `智谱GLM` + `glm-5.3-flash` 保存；切回「文本翻译」输入 `Hello Desk`，点击内容区右上角「翻译」按钮，完成后点击复制。
- **执行过程**：
  - **流程**：`desk_app_setting(app_id='translate')` 保存配置 → `translateService#startTranslate` → 懒启动独立 `Translate Worker`（复用 `@modules/harness/worker` 模型适配）单轮流式翻译 → 推送 `delta / done` 至渲染层（不建会话、不写消息表）。
  - **落库表与关键记录**：`desk_app_setting(app_id='translate')`：`installed=1, enabled=1, config={"providerId":8,"modelId":"glm-5.3-flash","sourceLang":"auto","targetLang":"zh-CN","style":"general","preserveFormat":true,"stream":true,"autoCopy":false}`；**未**污染 `desk_session / desk_message`。
- **预期输出**：右栏流式显示中文译文且可复制，退出时 Worker 正常回收。
- **实际输出**：译出 `你好，服务台`（6 字，见 Run #1 留档截图 `screenshots\s3_02b_translate_done.png`）；关窗日志 `[translate] worker 退出（code=0）`。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 13. `S3-05`：个人总控 Bot（原生 `create_task` + 自主子会话委派与汇总）
- **前置条件**：应用中心已安装启用 `bot`；`project-e2e-demo\demo.txt` 已存在（内容 `OK\n`）。
- **输入**：配置 `E2E总控Bot`（巡检 `5s`、`智谱GLM / glm-5.3-flash`、绑定 `projectId=2, agentId=4, workspace-write`）；在 Bot 对话发指令：`"请立即调用 create_task 创建一个单步任务，委派给项目 e2e-demo-project（projectId=2）：读取项目根目录 demo.txt 的内容并汇报即可，不要做多余步骤。"`
- **执行过程**：
  - **流程**：`Bot Worker` 调用原生 `create_task` 工具 → 主进程 `turn.ts` 落库 `desk_bot_task(id=1)` 并刷新底部固定 `BotTaskDock` → `delegation.ts` 自动创建子会话 `desk_session(id=3, trigger_type='bot', collaboration_mode='autonomous')` 经 Harness `runTurn` 调用内置 `read` 读取 `demo.txt` → 验收通过（`attempts=1`）→ `completeTask` → `summarizeTask` 追加一条含 3 事件的完成汇总消息。
  - **落库表与关键记录**：
    - `desk_bot(id=1)`：`name='E2E总控Bot'`、`inspection_interval_seconds=5`、`provider_id=8`、`model_id='glm-5.3-flash'`；
    - `desk_bot_task(id=1)`：`status='completed'`、`started_at=03:29:02.930Z`、`ended_at=03:29:11.762Z`（`8.8s`）、`progress_json` 记 `sessionId=3, attempts=1, status='success'`；
    - `desk_session(id=3)`：`trigger_type='bot'`、`collaboration_mode='autonomous'`、`status='completed'`、`totalTokens=8122`、`summary` 已自动压缩生成；
    - `desk_message(id=27 user, id=28 assistant)` + `desk_message_event(id=86 rag, id=87 model step1, id=88 read demo.txt 6ms, id=89 model step2)`；
    - `desk_bot_message`：`id=1 (user)`、`id=2 (bot: chat.reply + task.create taskId=1)`、`id=3 (bot: chat.reply + task.complete + task.summary status=completed, percent=100, source=auto)`。
- **预期输出**：原生创建任务、`BotTaskDock` 实时展示、子会话以 `autonomous` 完成、验收通过后发送一条 `chat.reply + task.complete + task.summary` 汇总消息。
- **实际输出**：全链路 `8.8s` 自动闭环，原样汇报 `demo.txt` 内容 `OK`（见 Run #1 留档截图 `screenshots\s3_05d_bot_task_dock.png`）。
- **验收判定与偏差说明**：**PASS**（无偏差）。

### 14. `S4-01`：定时任务手动触发与无人值守执行
- **前置条件**：`desk_project(id=2)`、`desk_agent(id=4)`、`desk_provider(id=8)` 就绪。
- **输入**：新建定时任务 `E2E定时冒烟`（表达式 `0 0 3 1 1 * 2099`，注意周位用 `*` 而非 `?`；提示词 `"只回复 CRON_OK，不要调用任何工具。"`），保存后在任务行点击 **「立即运行」**。
- **执行过程**：
  - **流程**：`desk:schedule:save` 通过 `croner` 校验并注册任务 → `立即运行` 写入运行日志 → 自动新建 `trigger_type='schedule'`、`collaboration_mode='autonomous'` 会话 → Harness 单轮回复 `CRON_OK` → 回写日志与任务 `handle_last_*`。
  - **落库表与关键记录**：
    - `desk_scheduled_task(id=3)`：`trigger_expression='0 0 3 1 1 * 2099'`、`trigger_enabled=1`、`handle_last_status='success'`、`handle_last_session_id=4`；
    - `desk_scheduled_log(id=1)`：`task_id=3`、`trigger_type='manual'`、`slot_at=''`、`status='success'`、`session_id=4`、`03:31:14.149Z → 03:31:15.990Z`（`1.8s`）；
    - `desk_session(id=4)`：`trigger_type='schedule'`、`schedule_task_id=3`、`collaboration_mode='autonomous'`、`status='completed'`、`totalTokens=3758`；
    - `desk_message(id=29 user, id=30 assistant='CRON_OK', status='success')` + `desk_message_event(id=90 rag 285ms, id=91 model 1524ms)`。
- **预期输出**：日志记 `manual / success` 并关联新会话，子会话属性 `schedule / autonomous`，回复 `CRON_OK`。
- **实际输出**：完全符合预期（见 Run #1 留档截图 `screenshots\s4_04_schedule_logs.png`）。
- **验收判定与偏差说明**：**PASS**。附观察项：若传 Quartz 风格 `?` 占位符（`0 0 3 1 1 ? 2099`），会被 `rule.ts` 拒绝（报错「触发规则不合法」）。

### 15. `S5-01`：独立临时项目与会话级联删除校验（主数据无损）
- **前置条件**：单独预留空目录 `project-delete-check\`，不触碰 `e2e-demo-project`。
- **输入**：新建临时项目 `temp-delete-check` → 建临时会话 1 并调用 `window.desk.session.remove` → 建临时会话 2 并调用 `window.desk.project.remove`。
- **执行过程**：
  - **流程**：`project/main/ipc.ts` 在删除项目前先遍历其会话 ID，依次执行 `onSessionRuntimeDiscard(sessionId)` 与 `deleteSession(sessionId)`，最后 `deleteProject(id)`，保证 SQLite 无外键级联情况下不留孤儿会话。
  - **落库验证**：临时会话 1、临时项目、临时会话 2 在 SQLite 中均为 `0` 行；同时核查 `project(id=2)`、`session(id=2,3,4)`、`kb(id=2)`、`agent(id=4)`、`mcp(id=4)`、`skill('desk-e2e-skill')`、`bot_task(id=1)`、`scheduled_task(id=3)`、`scheduled_log(id=1)` **全部 100% 完好**。
- **预期输出**：临时对象与关联会话级联清零，主测试数据零影响。
- **实际输出**：`s1Gone=True, pGone=True, s2Gone=True`，主数据 11 类核心记录全部完好。
- **验收判定与偏差说明**：**PASS**（无偏差）。

---

## 四、轻量功能与基线项验收矩阵（7 项）

| 编号 | 验收项 | 输入 | 预期输出 | 实际输出 | 落库 / 产物证据 | 判定 |
|---|---|---|---|---|---|---|
| `S1-00/01a/01b` | 冷启动、主题切换、开发者模式 | 启动应用；「常规」切深色→浅色；「运行设置」开开发者模式 | 无白屏；默认定位「常规」；图标栏 `44px`；主题/开关持久化 | 全部一致，`dark→light` 正常 | `desk_setting`: `appearance='light'`, `developerMode='true'` | **PASS** |
| `S1-03` | SKILL 识别 | 放置 `data\skills\desk-e2e-skill\SKILL.md` 后打开并刷新列表 | 列表识别出技能及元信息，详情可读 | 识别成功 | `desk_skill`: `id='desk-e2e-skill'`, `version='1.0.0'`, `source='local'`；磁盘 `278` bytes | **PASS** |
| `S1-05/05b` | 内置工具目录（只读） | 访问 `#/plugin/builtin` 并展开 3 组折叠面板 | 命名对齐 2.1.1，无旧别名或 MCP 混入 | 完整展示 `read/write/edit/bash`、`browser_open/read/operate`、人机交互 | 留档截图 `s1_05b_builtin_expanded.png` | **PASS** |
| `S2-06/07/10` | Agent 热更新与禁删、草稿保留、记忆页 | 改 `E2E综合助手` 描述；尝试删 `通用助手`/`E2E综合助手`；输入草稿切路由；访问记忆页 | 热更新落库；禁删在 UI 与 IPC 均拦截；草稿保留；记忆空态正常 | 均符合（`desk:memory:save` 仅允许更新已有自动生成记忆） | `desk_agent(id=4).description='端到端综合测试助手（已热更新描述）'`；`desk_memory` `0` 行 | **PASS** |
| `S3-01` | 应用市场与图标栏联动 | 安装全部 4 应用；切换「工具箱」停用再启用 | 左侧 `44px` 图标栏实时增减图标 | 计数实时 `9 → 8 → 9` | `desk_app_setting`: 4 条均为 `installed=1, enabled=1` | **PASS** |
| `S3-03/04` | 笔记同步与工具箱冒烟 | 写入 `data\notes\e2e-note.md` 打开笔记；打开工具箱 | `DirectoryWatcher` 实时发现笔记；工具箱正常渲染 | 笔记可见且打开；工具箱 6 类工具正常 | 磁盘 `e2e-note.md`（`98` bytes）；留档截图 `s3_03b`/`s3_04` | **PASS** |
| `S5-02/03` | 优雅退出、DB 完整、隔离复核 | 关闭主窗口并停止 `8091`；删除临时 `xxl-ai-desk-config.json` | 3 个 Worker `code=0` 退出、无残留子进程、`integrity_check=ok`、真实库未变 | 全部符合（关窗尾部有 2 条非阻断噪音日志） | `WAL=[(0,0,0)]`、`integrity=ok`；PID `14416` 子进程 `0`；`8091` 关闭 | **PASS** |

---

## 五、19 张 SQLite 表落库全景对照表

| 表名 | 所属域 | 主要触发场景 | 保留行数 | 主键范围 | 核心作用说明 |
|---|---|---|---|---|---|
| `desk_agent` | `plugin/agent` | 启动种子 + `S1-07` | 4 | `1..4` | 3 内置 + 1 自定义 `E2E综合助手`（绑定 SKILL/MCP/KB） |
| `desk_app_setting` | `appCenter` | `S3-01 / 02` | 4 | `bot, note, toolbox, translate` | 4 内置应用安装/启停与 `translate` 配置 |
| `desk_bot` | `appCenter/apps/bot` | 种子 + `S3-05` | 1 | `1` | `E2E总控Bot` 单行配置（5s 巡检、绑定项目 2 / Agent 4） |
| `desk_bot_message` | `appCenter/apps/bot` | `S3-05` | 3 | `1..3` | 用户指令 + `task.create` 回复 + `task.summary` 完成汇总 |
| `desk_bot_task` | `appCenter/apps/bot` | `S3-05` | 1 | `1` | 任务计划、进度与终态（`completed`, `sessionId=3`） |
| `desk_knowledge_base` | `plugin/knowledge` | 种子 + `S1-06` | 2 | `1..2` | 默认库（Ollama）+ `E2E知识库`（智谱 `embedding-3`） |
| `desk_knowledge_doc` | `plugin/knowledge` | `S1-06` | 1 | `1` | `e2e-handbook`（`status=1`, `chunk_count=1`） |
| `desk_knowledge_chunk` | `plugin/knowledge` | `S1-06` | 1 | `1` | 真实 **2048 维** Float32 向量 BLOB（`8192` bytes） |
| `desk_mcp` | `plugin/mcp` | 种子 + `S1-04` | 4 | `1..4` | 3 内置 stdio + 1 `sample-mcp`（Streamable HTTP `ok`） |
| `desk_memory` | `plugin/memory` | `S2-10` | 0 | `-` | 未达自动记忆生成阈值，验证空态与写保护约束 |
| `desk_message` | `chat` | `S2 / S3-05 / S4-01` | 18 | `13..30` | 3 条会话全部用户提问与助手最终输出 |
| `desk_message_event` | `chat` | `S2 / S3-05 / S4-01` | 31 | `61..91` | RAG / SKILL / MCP / write / read / model / notice 完整事件轨迹 |
| `desk_project` | `plugin/project` | 种子 + `S1-07` | 2 | `1..2` | 默认空间 + `e2e-demo-project`（临时删除项目已清除） |
| `desk_provider` | `settings/provider` | 种子 + `S1-02` | 9 | `1..9` | `id=8` `智谱GLM` 含加密 Key（`b64_len=68`）与 2 模型 |
| `desk_scheduled_log` | `schedule` | `S4-01` | 1 | `1` | `task_id=3`, `manual`, `success`, `session_id=4` |
| `desk_scheduled_task` | `schedule` | 种子 + `S4-01` | 3 | `1..3` | 2 种子 + `E2E定时冒烟`（`0 0 3 1 1 * 2099`） |
| `desk_session` | `chat` | `S2 / S3-05 / S4-01` | 3 | `2..4` | 主对话（`aborted`）、Bot 子会话（`completed`）、定时会话（`completed`） |
| `desk_setting` | `settings` | `S1-01a/b` | 6 | `-` | 主题、开发者模式、3 种子标记与 `sessionDefaults` |
| `desk_skill` | `plugin/skill` | `S1-03` | 1 | `desk-e2e-skill` | 本地自定义技能元数据 |

---

## 六、验收签收检查清单

### A. 自动化已验证通过
- [x] `S1–S5` 全部 22 项检查点 **PASS**（Renderer 0 error / 0 warning）
- [x] 沙箱 SQLite 19 张表完整、`integrity_check = ok`、真实库零污染
- [x] 3 个 Worker（Harness / Bot / Translate）退出码均为 `0`，无残留进程

### B. 已知观察项（已单独沉淀为待办清单）
详见 [XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md)：
- [ ] **【中 / UX】** 输入框模型触发器不显示供应商名，同名模型（`OpenCodeGo` vs `智谱GLM` 的 `glm-5.3-flash`）易误选。
- [ ] **【中 / 行为】** 缺 API Key（`No API key for provider: 2`）等确定性配置错误仍连续重试 5 次（间隔 3s）。
- [ ] **【中 / 性能与成本】** 绑定知识库后，每轮对话（含 `read_skill`、`calculator`、`write`、`CRON_OK`）均无条件执行 `search_knowledge` 预检索。
- [ ] **【低 / 一致性】** `S1-06` UI 编辑文档正文只更新 `desk_knowledge_doc.content`，不覆写磁盘原文件 `data\knowledge\2\1.md`。
- [ ] **【低 / 示例服务】** `xxl-ai-sample` 的 `calculator` 工具不接受表达式空格（`'12345 + 67890'` 报错，`'12345+67890'` 正常）。
- [ ] **【低 / UI 与无障碍】** `Ollama` 行模型标签右侧裁剪（`qwen3-embeddir`）；右侧面板 5 Tab 全开时最左「文件」Tab 略被遮挡；停止按钮缺 `title / aria-label`。
- [ ] **【低 / 退出日志】** 正常关窗瞬间若存在异步摘要任务会记 `[session-summary] 压缩失败` 告警；Windows `node-pty` 退出时打印 `AttachConsole failed`（无残留进程）。

### C. 待人工补签项
- [ ] OS 原生弹窗实测：聊天附件上传、知识库文档上传、文件交付卡片「另存为」、新建项目选目录弹窗。
- [ ] 窗口原生交互实测：顶栏拖拽区（`-webkit-app-region: drag`）、系统默认应用打开交付文件。

| 签收角色 | 结论 | 日期 / 备注 |
|---|---|---|
| 自动化执行（Antigravity） | **PASS（15 深度 + 7 轻量）** | 2026-12-20，Run #1 数据保留于 `xxl-ai-desk-e2e-20261220\` |
| 自动化复测验收（Run #2） | **PASS（22 / 22 一次全通）** | 2026-12-20，留档于 `xxl-ai-desk-e2e-20261220-run2\ACCEPTANCE-RESULT.md` |
| 二期深度验收（Phase-2） | **PASS（18 / 18 全通）** | 2026-12-21，留档于 `xxl-ai-desk-e2e-phase2-20261221\PHASE2-ACCEPTANCE-REPORT.md` |
| 人工复核签收 | `[ ] 通过 / [ ] 退回` | 复盘路径：`xxl-ai-desk-e2e-20261220\`、`xxl-ai-desk-e2e-20261220-run2\` 与 `xxl-ai-desk-e2e-phase2-20261221\` |
