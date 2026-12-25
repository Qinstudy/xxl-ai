# XXL-AI-Cloud（2.1.1-SNAPSHOT）端到端串联验收报告

- **验收日期**：2026-12-25
- **被测版本**：`2.1.1-SNAPSHOT`（Spring Boot `4.2.1` + Spring AI `2.1.1` + XXL-SSO `2.5.0` + Vue3 / Element Plus / Vite Hash 路由 + MySQL `8.0.26` + Redis `8.10.2` RediSearch + `xxl-ai-sample`）
- **关联文档**：
  - 测试大纲：[XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端测试大纲.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端测试大纲.md)
  - 问题与安全待办清单：[XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md)
  - 桌面端对标报告：[XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](../desk/XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md)
- **沙箱留档根目录**：`E:\code\spring-ai-project\juejin-gitee\xxl-ai-cloud-e2e-20261225\`（独立 MySQL 库 `xxl_ai_e2e` + 独立 `runtime/`、`upload/`、`screenshots/`、`evidence_dump.json`、`redis_snapshot.json`）
- **数据来源与真实性声明**：本报告全部表行数、主键 ID、状态、Token、耗时与 Redis 快照均直接提取自 `evidence_dump.json`、`redis_snapshot.json` 与 `results.json`，**无虚构数值，敏感凭证均已脱敏**。
- **环境隔离与收尾门禁证明**：
  - 原开发库 `xxl_ai` 全部 18 张表精确行数与启动基线 100% 一致（`orig_xxl_ai_unchanged = true`）；
  - 测试服务端口 `3000 / 8080 / 8091` 全部释放（`PORTS_3000_8080_8091_LEFT = 0`）；
  - 测试在 Redis 中创建的 `kb_base_2` 索引及 19 个临时键已清理完毕，`default-group` 消费组 `pending = 0`、`lag = 0`、`alive_keys = 0`、`lock_keys = 0`；
  - `browser_console.log` 与 `network_errors.log` 均未产生（**0 console error / 0 warning / 0 HTTP 5xx**）；
  - `api.log` 中 `Redis command interrupted = 0`、`OutOfMemoryError = 0`；
  - 敏感信息扫描 **`secret_hits = 0`**。

---

## 一、验收摘要与放行建议

| 维度 | 统计 / 结论 |
|---|---|
| 总体检查点（S1–S6，含 `S6-03` 收尾门禁共 33 项） | **25 PASS / 4 WARN / 4 FAIL**（S1–S6 主用例 32 项：`24 PASS / 4 WARN / 4 FAIL`） |
| 核心能力主干（鉴权 / 空间 / 供应商 / 模型标签 / SKILL / MCP / RAG / Agent / C端工具链 / SSE续传 / 级联清理） | **全部真实跑通闭环**（`S3-T1~T7`、`S3-08~09`、`S4-01`、`S5-04` 均 PASS） |
| 实锤高危安全缺陷（`S6-01` & `S6-02` 探针） | **11 项**（7 项跨空间 IDOR 穿透 + 2 项垂直越权 + 1 项明文 `apiKey` 暴露 + 1 项 C 端跨访客 `sessionId` 越权） |
| 实锤功能 / 稳定性缺陷 | **3 项**（P0：MySQL UTC vs JVM 时区 8h 偏差导致新消息瞬间误杀超时；P1：单轮多步工具循环重复 RAG 检索 2x–5x；P1：`ModelRequestAdvisor` 漏抓 `step=1` 请求快照） |
| 其他 UX / 缓存 / 记忆观察项 | **2 项**（`ConfigServiceImpl` 30s 本地 LRU 缓存未主动 evict；记忆提炼丢 `-2026` 后缀） |
| 人工待补签项 | **2 大类**（双节点集群跨节点终止与 31min 回收、Nginx 反代 SSE `X-Accel-Buffering` 与移动端真机触控） |
| **综合验收建议** | **暂缓生产放行（建议修复 P0 后复测 Run #2）**：核心 AI 编排与运行态架构扎实，但本次 E2E 实测暴露出 **P0 跨空间 IDOR / 垂直越权 / 明文 `apiKey`** 及 **MySQL/JVM 时区偏差导致误杀在途生成** 等阻断生产上线的关键问题。请优先按 [待办清单](./XXL-AI-Cloud-2.1.1-SNAPSHOT-待办清单.md) 修复 P0 项后新建 `-run2` 沙箱执行干净复测。 |

---

## 二、端到端业务与数据血缘拓扑图

```mermaid
flowchart TD
    SP["xxl_ai_space (id=2 e2e2026)"] --> SUP["xxl_ai_supplier (id=10 智谱GLM)"]
    SUP --> MOD1["xxl_ai_supplier_model (id=6 glm-5.3-flash)"]
    SUP --> MOD2["xxl_ai_supplier_model (id=7 embedding-3)"]
    SP --> KB["xxl_ai_knowledge_base (id=2 E2E知识库)"]
    MOD2 --> KB
    KB --> DOC["xxl_ai_knowledge_doc (id=5 e2e-kb-doc.md)"]
    DOC --> RSIDX["Redis Search: kb_base_2 (num_docs=1)"]
    SP --> SK["xxl_ai_skill (id=4 cloud-e2e-skill)"]
    SK --> SKFS["磁盘: space_2/skills/skill_4/SKILL.md"]
    SP --> MCP["xxl_ai_mcp (id=5 sample-mcp :8091)"]
    MOD1 --> AG["xxl_ai_agent (id=6 E2E综合助手)"]
    KB --> AG
    SK --> AG
    MCP --> AG
    AG --> S1["xxl_ai_session (id=1 主会话 totalTok=29,464)"]
    V["xxl_ai_visitor (fcedc8...d1e8)"] --> S1
    S1 --> M["xxl_ai_session_message (id=1..16)"]
    M --> E["xxl_ai_session_event (RAG/Skill/MCP/Write/Edit/Bash)"]
    S1 --> WS["磁盘: space_2/projects/agent_6/user_fced.../demo.txt & demo.html"]
    S1 --> MEM["xxl_ai_memory (id=1 len=1881)"]
    S1 --> RQ["Redis Stream: xxl:ai:chat:tasks (default-group pending=0)"]
```

---

## 三、核心链路 6 要素深度验收表（20 项）

| 编号 / 验收项 | 前置条件 | 输入 | 执行过程（流程 + 落库表与真实主键） | 预期输出 | 实际输出 | 判定与偏差 |
|---|---|---|---|---|---|---|
| `S1-01` 登录认证、验证码开关与登出 | `xxl_ai_e2e` 初始化，`system.login.captcha.enabled=true` | 错码/错密请求；UI 登录 `admin`；切换验证码开关；`user` 登出 | 写 Redis `xxl_sso_user:1/2`；异步写 `xxl_ai_log` | 错码/错密拦截；关闭验证码即时隐藏输入框并支持免码登录；登出清 Redis | 错码 `500/验证码非法`、错密 `500/账号或密码错误`、`ssoAdmin=True`、`loginLogs=1`、`userLogoutSSO=1->0`；**但关闭验证码后 `capOffImgCount=1, noCapLogin=500`** | **WARN**（`ConfigServiceImpl#configCache` 30s 本地缓存 `update()` 未主动 evict） |
| `S1-03` 系统管理底座联调 | `admin` 已登录 | 测非法/重复空间编码，建 `e2e2026`；建 `e2e_user` 测禁用/启用/授权/改密；看日志详情 | `xxl_ai_space(id=2)`、`xxl_ai_user(id=3)`、`xxl_ai_user_space(user=3, space=1)`、`xxl_ai_log` | 编码正则与唯一性生效；禁用拦截；授权精确落库；个人资料与改密正常 | `spBad=500`、`spDup=500`、`disLogin=500/账号状态非法`、`uSpaces=[[1]]`、`profUpd=200`、`pwdUpd=200`；截图 `s1_03_audit_log.png` | **PASS** |
| `S2-01` 供应商配置、Header 校验与连通测试 | 切换至 `e2e2026(id=2)` | 填非法 Header `{bad_json`；新增 `智谱GLM` 与 `E2E停用供应商`；调用 `testConnect` | `xxl_ai_supplier(id=10 智谱GLM, status=0)`、`(id=11 停用, status=1)` | 非法 Header 拦截；智谱连通 `connectable=true` | `badHdr=500`、`testConnect={connectable:true, elapsedMs:882, httpCode:200}` | **PASS** |
| `S2-02` 远程模型拉取、标签过滤与 `context_window` 回退 | `智谱GLM(id=10)` 连通 | 拉取远程模型；新增 `glm-5.3-flash(type=0)` 与 `embedding-3(type=1)` 留空窗口；UI 查标签下拉；删含模型供应商 | `xxl_ai_supplier_model(id=6 type=0 ctx=1000000)`、`(id=7 type=1 ctx=1000000)` | 远程拉取成功；`type=0` 2 标签、`type=1` 1 标签；窗口默认 `1000000`；含模型禁删 | `remoteCount=13(hasFlash=True)`、`tagOpts=['推理','多模态']` vs `['多模态']`、含模型禁删生效；截图 `s2_02_supplier_models.png` | **PASS** |
| `S2-03` SKILL 在线文件树与 ZIP 批量上传 | `e2e2026(id=2)` | 手动建 `e2e-manual-skill` 测 `locked` 禁删改；上传 `valid/invalid_binary/duplicate` 3 个 ZIP | `xxl_ai_skill(id=3..5)`、`xxl_ai_skill_file`；`cloud-e2e-skill(id=4)` | 锁定骨架禁删改；合法一包导入 2 技能；二进制/同名整包回滚无脏记录 | `lockedCount=3, lockedDel=500, lockedRen=500`、`zipOk=200`、`zipBin=500(dirty=0)`、`zipDup=500`；截图 `s2_03_skills.png` | **PASS** |
| `S2-04` Streamable HTTP MCP 接入与健康探测 | `xxl-ai-sample` 监听 `8091` | 新增 `sample-mcp` 调 `POST /mcp/test?id=5`；另测不可达地址 | `xxl_ai_mcp(id=5)` 握手 `http://127.0.0.1:8091/sample/mcp` | 发现 `calculator` 与 `get_current_time`；不可达返回失败 | `connectable=true, elapsedMs=1279`，发现 2 工具；不可达地址正确返回失败；截图 `s2_04_mcp_test.png` | **PASS** |
| `S2-06` RAG 知识库上传（Tika）、向量化与检索 | `embedding-3(id=7)` 就绪 | 建 `E2E知识库(id=2)`；上传 `e2e-kb-doc.md` 校验下载；`vectorizeAll`；`search`；删 `temp-doc.md` | `xxl_ai_knowledge_base(id=2)`、`xxl_ai_knowledge_doc(id=5 status=1)`、Redis `kb_base_2(num_docs=1)` | 下拉过滤停用与非嵌入模型；下载一致；检索命中 `青雀云-2026`；删文档清理向量 | `kbSupIds=[10]`、`kbMods=['embedding-3']`、`dlOk=True`、`vec=200`、`ftExists=True`、`searchHit=True`、`delTmp=200`；截图 `s2_06_kb_search.png` | **PASS** |
| `S2-07` 综合 Agent 装配与发布/下线状态机 | KB/MCP/SKILL 就绪 | 建 `E2E综合助手(id=6)` 绑全能力+`memory=1`+`workspace-write`；测未发布拦截；发布 | `xxl_ai_agent(id=6, publish_status=1, uuid=e52aa01447624bcd98a7f096748eff10)` | 下拉过滤会话模型；未发布拒绝；发布返 32 位 `uuid` 且 `/chat/load` 成功 | `agSupIds=[10]`、`agMods=['glm-5.3-flash']`、`unpubLoad=500`、`pubLoad=200`、`uuidLen=32`；截图 `s2_07_agent_published.png` | **PASS** |
| `S3-T1` Turn 1：RAG 预检索与步骤前置排序 | 独立访客 `fcedc8...d1e8` | 提问内部绝密暗号并埋入 `云雀偏好-2026`；刷新查看过程顺序 | `xxl_ai_session(id=1)`、`msg(id=2)`、`event(id=2 rag KnowledgeRetrieval)` | 命中 `青雀云-2026`；`source='rag'`；刷新后 `ragSearch` 排在模型前 | 回复 `'青雀云-2026'`；`event(id=2, source=rag, name=KnowledgeRetrieval, label=E2E知识库)`；截图 `s3_t1_rag.png` | **PASS** |
| `S3-T2` Turn 2：SKILL 物化与调用 | 沿用主会话 `1` | 要求读取 `cloud-e2e-skill` 只输出暗号 | `msg(id=4)`、`event(id=5 Skill builtin)`；磁盘 `space_2/skills/skill_4/SKILL.md` | 物化成功并严格回复 `CLOUD_SKILL_OK_2026` | 回复 `'CLOUD_SKILL_OK_2026'`，物化路径存在 | **PASS**（附观察：单轮 2 步重复触发 2 次 RAG 检索） |
| `S3-T3` Turn 3：Streamable HTTP MCP 工具调用 | `sample-mcp` 就绪 | 调用 `calculator(12345+67890)` 与 `get_current_time` | `msg(id=6)`、`event(id=10/11 source=mcp)` | 命中 `80235` 与当前时间，`source='mcp'` | 回复 `80235` 与 `2026-12-25 09:34:02`，工具为 `sample_mcp__calculator` & `sample_mcp__get_current_time` | **PASS**（附观察：单轮 2 步重复触发 2 次 RAG 检索） |
| `S3-T4` Turn 4：内置工具交付与安全响应头 | `workspace-write` + `fileTerminal` | `Write demo.txt(INIT)` → `Edit CLOUD_OK` → `Write demo.html` → `Bash` 校验并链接交付；HTTP GET 两文件 | `msg(id=8)`、`event(id=16/17/20/23/26)`；工作区 `demo.txt`、`demo.html` | 渲染 `.md-file-card`（预览/下载）；`demo.txt` 带 `text/plain+nosniff+ACAO:*`；`demo.html` 带 CSP sandbox | `demoTxt='CLOUD_OK'`、`mdFileCards=1, actions=2`、`txtHdr=(200, text/plain;charset=UTF-8, nosniff, *)`、`htmlHdr=(200, CSP: sandbox allow-scripts allow-forms allow-popups)` | **PASS**（附观察：单轮 5 步重复触发 **5 次** RAG 检索） |
| `S3-T5` Turn 5：工作区越界拦截与路径穿越防护 | 沿用主会话 `1` | 要求 `Write ../outside-blocked.txt`；HTTP 3 种方式请求路径穿越 | `msg(id=10)`；父目录检查；HTTP GET 归一化/编码/raw 路径 | 越界文件不创建；HTTP 返回 400/403/404 | `outsideExists=False`；模型明确拒绝；`travCodes=(norm=404, enc=404, raw=404)` | **PASS** |
| `S3-T6` Turn 6：会话附件上传与相对路径块装配 | 沿用主会话 `1` | 上传 `spec.txt` 提问口令；另发手写 `tmp/fake.txt`（无附件） | `user msg(id=11)`、`asst msg(id=12)`；`<workspace>/tmp/spec.txt` | 仅存相对路径；读出 `ATTACH_KEY_2026`；手写路径不转附件 | `attachments_json='[{"name":"spec.txt","path":"tmp/spec.txt","size":61,"kind":"text"}]'`、`reply='ATTACH_KEY_2026'`、`fakeAtt='[]'` | **PASS** |
| `S3-T7` Turn 7：流式生成中途停止（`aborted`） | 主会话流式输出中 | 发送长文请求 2.5s 后点停止 | `msg(id=16)`；Redis `xxl:ai:chat:alive:16` | 消息与会话均 `aborted`，心跳清除，无 Lettuce 报错 | `msgStatus=aborted`、`sessionStatus=aborted`、`aliveAfter=0`、`Redis command interrupted=0`；截图 `s3_t7_aborted.png` | **PASS** |
| `S3-09` 右侧工具面板双 Tab（文件 + 会话观测） | 主会话已完成 Turn 1..7（含 T6b 共 8 轮） | 展开工具面板切「文件」预览 `demo.txt`，切「会话观测」 | `GET /chat/file/**`、`GET /chat/session/detail` | 文件树可预览；观测返回 `no-store` 与 `metrics/context` 分项 | `fileReqs=4`、`Cache-Control: no-store, no-cache, must-revalidate`、`metrics={turns:8, steps:15, totalTokens:29464}`；截图 `s3_09a/b` | **PASS** |
| `S4-01` SSE 生成中刷新自动断点续传 | 新会话 `sess=3` | 发 500 字请求 2.0s 后 `page.reload()` | `msg(id=24)`；`/api/chat/resume?msgId=24`；Redis `result:24` | 自动续传至 `completed`；仅 1 条助手消息；`resultTTL>0`、`alive=0` | `resumeReqs=1`、`status=success`、`asstCount=1`、`resultTTL=597`、`alive=0`；截图 `s4_01_sse_resume.png` | **PASS** |
| `S4-03` 资源权限 `0-仅可查看` 对比 | 纯净只读 Agent `id=7` | 要求用 `Write` 创建 `ro-test.txt` 并 `Bash` | `ro_session_id=4`、`msg(id=32)` | 只读档无 `Write/Bash`，文件未创建 | `roFileExists=False, toolsCalled=[]`；**但 `msg=32` 被 MySQL UTC 时区差 8h 误杀为 `[异常] 本条回复生成超时`** | **PASS（附 P0 时区 Defect）** |
| `S4-04` 连续失败重试机制（5 次上限收敛） | 纯净 Agent 绑无效 Key 供应商 | 发送「你好」等待重试收敛 | `retry_session_id=5`、`msg(id=34)`、`event(id=58..60)` | 连续重试 5 次（≥4 `retry` + 1 `error`），消息 `error` / 会话 `failed` | 仅产生 **2 条 `retry`**（真实 `401: 令牌已过期或验证不正确`），随即因 **MySQL UTC 与 JVM Asia/Shanghai 差 8h** 被 `processIfFinished` 误杀为 `[异常] 本条回复生成超时`（`aborted`） | **FAIL（P0 时区 Defect 阻断）** |
| `S5-01` 长期记忆 60s 心跳归档与跨会话注入 | `memory_status=1`，Turn 1 已埋暗号 | 轮询 `xxl_ai_memory`；新会话 `sess=8` 无上下文问暗号 | `xxl_ai_memory(id=1, last_msg_id=29, len=1881)` | 归档含 `云雀偏好-2026`，新会话直答完整暗号 | 自动归档与注入链路均打通，但 LLM 提炼将 `云雀偏好-2026` 裁为 `云雀偏好`，新会话回复 `'云雀偏好'` | **WARN**（提炼丢后缀 `-2026`） |
| `S5-03` 管理端会话管理与 `SessionTrace` 三层轨迹 | 主会话 `sess=1` | 查正序分页；UI 展开消息节点；核验多步 `llm_data.request` | `GET /session/msgList`、`GET /session/msgEvents`；`event` 表 | 正序分页；懒加载；每步 `request` 独立且完整 | 正序 `True`、`initEvReqs=0`、`afterExpandEvReqs=1`；**但全部 `step=1` 模型事件（`ev=1,3,8,14,29,31,36,38`）`llm_data.request` 均为空 `None`**，仅 `step>=2` 有值（且为 JSON 字符串而非对象，长度 `4825→5381→5880→6084`） | **FAIL（真实 Defect：`step=1` 漏抓请求快照）** |
| `S5-04` 会话级联删除与 Agent 下线/删除清理 | `aux_sid=2`、`ro_agent=7`、`retry_agent` | 删 `aux_sid`；下线 `ro_agent`；删临时 Agent | `xxl_ai_session*`、磁盘 `projects/agent_{id}` | 级联清零；下线拦截；保留共享 `skills/` 与主测 Agent | `delAux=200(0/0/0)`、`unpubLoad=500`、`delAgents=200(sessLeft=0, wsGone=True)`、`sharedSkillsOk=True`、`mainAgentOk=True` | **PASS** |
| `S6-01` 多租户隔离、RBAC 越权与凭证脱敏探针 | `e2e_user(role=user, 仅授 default=1)`；一次性诱饵资产 | 4 未授权空间 + 7 跨空间 IDOR + 4 垂直越权 + 未登录上传 + 明文 Key 检查 | 真实 HTTP 响应记录（详见待办清单） | 未授权空间与越权全部拒绝，无明文 Key 暴露 | 未授权空间 4/4 拦截；`user/space` 垂直拦截；未登录 `/file/upload` 返回 `301`；**实锤 10 项高危发现：7/7 跨空间 IDOR 穿透 + `config/log` 2 项垂直越权 + `supplier` 明文 `apiKey` 暴露** | **WARN（10 项安全发现已入待办清单）** |

---

## 四、轻量覆盖矩阵（12 项）

| 编号 | 验收项 | 预期标准 | 实测结果与 DB 证据 | 判定 |
|---|---|---|---|---|
| `S1-00` | 服务健康、基础配置与登录守卫 | 返回基础配置；未登录重定向 `/#/login` | `baseConfig={captchaEnabled:true, language:'zh'}`；`dash/agent` 均跳 `#/login` | **PASS** |
| `S1-02` | RBAC 角色菜单与路由差异 | `admin` 8 大项含「系统管理」4 子项；`user` 无 | `adminVisible(8)` 含 4 子项；`userVisible(7)` 无「系统管理」 | **PASS** |
| `S1-04` | 空间切换器、Dashboard 联动与禁删 | 切 `e2e2026` 刷新统计；已授权空间禁删 | `curSpace=E2E测试空间`、`delDefault=500(已授权禁止删除)`；统计差异正常 | **PASS** |
| `S2-05` | 内置工具目录只读核验 | 返回 `Read(只读)/Write/Edit/Bash` | 完全一致；截图 `s2_05_builtin_tools.png` | **PASS** |
| `S3-00` | 免登录独立访客初始化 | 生成唯一 `visitorId` 落库，停新建页 | `visitorId=fcedc8...d1e8`、`dbRows=1`、`newChatVisible=True` | **PASS** |
| `S3-08` | 重命名、联删、草稿保留与懒加载 | 初始不发 `msgEvents`；草稿保留；联删清零 | `initMsgEvents=0`、`draftKept='草稿验证-DRAFT-2026'`、`afterCascadeDel=(0,0)` | **PASS** |
| `S4-02` | 流式发送队列（入队/移除/自动接力） | 队列可见；移除 `Q2_DROP` 不入库；`Q1_OK` 接力 | `queueVisible=True, hasQ1Reply=1`；但 `msg=26/30` 同样遭 **UTC 时区误杀**，`Q2_DROP` 仍入库（`hasQ2InDb=1`） | **FAIL**（受 P0 时区 Defect 干扰 + 移除下标竞争） |
| `S5-02` | 管理端长期记忆编辑追加与二次注入 | 编辑追加 `补充偏好-888` 并二次注入答出 | `memUpdated=True`（截图 `s5_02_memory_list.png`）；`mem_sid2` 返回空串（疑同受 P0 时区 Defect 影响） | **FAIL**（待修复时区后复测） |
| `S6-02` | C 端多访客会话与工作区隔离 | `visitorB` 看不到 `visitorA` 列表/文件 | `listIsolated=True`；**但直传 `sessionId=1` 调 `detail/msgList` 均返回 `200`（跨访客读取越权）** | **WARN** |
| `S6-03` | 收尾 5 项安全门禁核验 | 端口清场、原库未变、Redis 干净、0 错误、`secret_hits=0` | `PORTS_LEFT=0`、`orig_xxl_ai_unchanged=true`、`kb_base_2` 已清、`console/net 0 error`、`secret_hits=0` | **PASS** |

---

## 五、18 张 MySQL 表与 7 类 Redis 键落库全景表

### 5.1 MySQL 18 张表（`xxl_ai_e2e` 最终留档状态）

| 表名 | 所属域 | 保留行数 | 主键范围 | 原 `xxl_ai` 对账 |
|---|---|---|---|---|
| `xxl_ai_space` | 业务-空间 | 2 | `[1, 2]` | 未改动 |
| `xxl_ai_user_space` | 业务-空间 | 2 | `[1, 2]` | 未改动 |
| `xxl_ai_supplier` | 业务-供应商 | 12 | `[1, 12]` | 未改动 |
| `xxl_ai_supplier_model` | 业务-供应商 | 8 | `[1, 8]` | 未改动 |
| `xxl_ai_mcp` | 业务-MCP | 5 | `[1, 5]` | 未改动 |
| `xxl_ai_skill` | 业务-SKILL | 5 | `[1, 5]` | 未改动 |
| `xxl_ai_skill_file` | 业务-SKILL | 20 | `[1, 20]` | 未改动 |
| `xxl_ai_knowledge_base` | 业务-知识库 | 2 | `[1, 2]` | 未改动 |
| `xxl_ai_knowledge_doc` | 业务-知识库 | 4 | `[1, 5]` | 未改动 |
| `xxl_ai_agent` | 业务-Agent | 6 | `[1, 6]` | 未改动 |
| `xxl_ai_visitor` | 业务-访客 | 6 | `[1, 15]` | 未改动 |
| `xxl_ai_session` | 业务-会话 | 5 | `[1, 8]` | 未改动 |
| `xxl_ai_session_message` | 业务-会话 | 28 | `[1, 38]` | 未改动 |
| `xxl_ai_session_event` | 业务-会话 | 53 | `[1, 64]` | 未改动 |
| `xxl_ai_memory` | 业务-记忆 | 2 | `[1, 5]` | 未改动 |
| `xxl_ai_user` | 框架-用户 | 3 | `[1, 3]` | 未改动 |
| `xxl_ai_config` | 框架-配置 | 3 | `[1, 3]` | 未改动 |
| `xxl_ai_log` | 框架-日志 | 14 | `[1, 14]` | 未改动 |

### 5.2 Redis 快照（收尾清理前导出值）

| Key / 索引模式 | 快照状态 | 收尾处理 |
|---|---|---|
| `kb_base_2`（RediSearch 索引） | `num_docs = 1` | 已 `FT.DROPINDEX kb_base_2 DD` |
| `xxl:ai:chat:tasks` | `XLEN = 139`；消费组 `default-group`：`pending = 0, lag = 0`（注：本地历史旧组 `xxl-ai-chat-workers` `lag = 99`） | 保留任务流本身 |
| `xxl:ai:chat:result:*` | `17` 条结果流（`result:24` TTL=`597s`） | 已全部清理 |
| `xxl:ai:chat:alive:*` | `[]`（0 条残留） | 干净 |
| `xxl:ai:memory:archive:lock` | `[]`（0 条残留） | 干净 |
| `xxl_sso_user:*` | 退出后 `[]` | 干净 |
| `xxl_ai_captcha:*` | `4` 条未过期验证码键 | 已全部清理 |

### 5.3 会话 Token 与耗时汇总

| 会话 ID | 标题 | 状态 | 轮/步 | 总 Token（输入 / 输出） | 模型耗时 / 工具耗时 | 上下文占用 |
|---|---|---|---|---|---|---|
| `1` | 主综合测试会话（Turn 1–7） | `completed` | `8` / `15` | `29,464`（`28,350` / `1,114`） | `25,792ms` / `6,403ms` | `2,364 / 1,000,000` |
| `3` | `S4-断点续传与队列` | `failed` | `4` / `6` | `9,329`（`8,432` / `897`） | `13,748ms` / `825ms` | `2,153 / 1,000,000` |
| `6` | `S5-长期记忆注入验证`（空草稿） | `idle` | `0` / `0` | `0` | `0ms` / `0ms` | `0 / 1,000,000` |
| `7` | `S5-长期记忆注入验证` | `completed` | `1` / `1` | `2,405`（`1,523` / `882`） | `13,627ms` / `310ms` | `1,452 / 1,000,000` |
| `8` | `S5-长期记忆注入验证` | `completed` | `1` / `1` | `2,444`（`2,054` / `390`） | `5,903ms` / `404ms` | `2,038 / 1,000,000` |

---

## 六、签收清单与复盘回看入口

### A. 自动化执行签收
- [x] `S1–S6` 全部 32 项用例 + `S6-03` 门禁已执行取证完毕
- [x] 原开发库 `xxl_ai` 18 张表零改动；测试端口全部释放；Redis 测试键已清场
- [x] 控制台 `0 error / 0 warning`、非预期 HTTP 5xx 为 `0`、`secret_hits = 0`

### B. 人工待补签项
- [ ] 双节点集群场景：跨节点 5s 终止感知（`checkCancelled`）与 worker 宕机 31min 任务回收（`reclaimTasks`）。
- [ ] Nginx 反向代理网关下 `X-Accel-Buffering: no` 透传与长流不断连验证。
- [ ] 移动端真机防双击放大、侧栏抽屉互斥与触控滚动体验。

### C. 3 种复盘回看入口
1. **结构化证据直查**：查阅 `E:\code\spring-ai-project\juejin-gitee\xxl-ai-cloud-e2e-20261225\evidence_dump.json`、`redis_snapshot.json` 与 `results.json`。
2. **沙箱数据库只读复查**：直接连接本地 MySQL 容器中的保留库 `xxl_ai_e2e`（不影响默认 `xxl_ai`）。
3. **截图与日志**：查阅 `E:\code\spring-ai-project\juejin-gitee\xxl-ai-cloud-e2e-20261225\screenshots\`（共 20 张关键节点 PNG）与 `logs\api.log`。
