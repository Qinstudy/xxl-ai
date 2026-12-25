# XXL-AI-Cloud（2.1.1-SNAPSHOT）E2E 实测问题与安全待办清单

- **来源**：2026-12-25 云端 Run #1 端到端串联验收（详见 [XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Cloud-2.1.1-SNAPSHOT-端到端串联验收报告.md)）
- **原则**：验收阶段严守“只记录不改源码”，以下全部项均附真实实测证据、涉及代码落位与建议修复方案，供后续按优先级开分支修复并在 Run #2（`-run2` 沙箱）复测闭环。

---

## P0（阻断生产上线：安全漏洞与稳定性缺陷）

### 1. 【安全 / 高危】7 项跨空间 IDOR 水平越权穿透（`S6-01`）
- **现象**：普通用户 `e2e_user`（仅授权 `default=1` 空间）在请求头携带合法的 `xxl-space-id: 1` 时，传入 `e2e2026(spaceId=2)` 空间的一次性诱饵资产 ID，以下 7 个接口全部返回 **`HTTP 200 / code=200 Success`**：
  - `GET /agent/load?id={decoyAgentId}`
  - `POST /agent/publish`（body `{"id": decoyAgentId}`）
  - `POST /agent/delete`（body `[decoyAgentId]`）
  - `GET /supplier/load?id={decoySupplierId}`（**同时泄露该供应商明文 `apiKey`**）
  - `POST /supplier/delete`（body `[decoySupplierId]`）
  - `POST /mcp/delete`（body `[decoyMcpId]`）
  - `POST /skill/delete`（body `[decoySkillId]`）
- **根因**：Controller 仅调用 `spaceService.checkSpace(request, spaceId)` 校验请求头里的 `xxl-space-id`，但 `ServiceImpl` 按主键 `id` 读写/删除/发布时未复核目标记录的 `space_id == spaceContext.getSpaceId()`（`AgentController#load` 甚至未接收 `xxl-space-id`）。
- **建议修复**：所有按 `id` / `ids` 查询、更新、删除、发布/下线的业务 Service 方法统一强制传入 `spaceId` 并在 SQL `WHERE` 或内存校验 `record.getSpaceId() == spaceId`；`deleteByIds` 遇到跨空间 ID 整批拒绝或过滤校验。

### 2. 【安全 / 高危】2 项系统管理垂直越权穿透（`S6-01`）
- **现象**：普通用户 `e2e_user`（`role=user`，无「系统管理」菜单权限）直接调用以下管理员接口返回 **`code=200 Success`**：
  - `GET /system/config/pageList`
  - `GET /system/log/pageList`
  （对比：`GET /system/user/pageList` 与 `GET /space/pageList` 均已正确被 `XxlSsoException` 拦截。）
- **根因**：`ConfigController`、`LogController`（以及可能的其他方法）仅标注了 `@XxlSso`，缺少 `permission = "system:config"` / `permission = "system:log"`。
- **建议修复**：补全 `ConfigController` 全方法 `@XxlSso(permission = "system:config")` 与 `LogController` 全方法 `@XxlSso(permission = "system:log")`。

### 3. 【安全 / 高危】供应商 `apiKey` 明文回传未脱敏（`S6-01`）
- **现象**：`GET /supplier/load` 与 `GET /supplier/pageList` 响应体均直接包含智谱 GLM **明文 `apiKey`**（`load_plaintext_exposed = true`、`pageList_plaintext_exposed = true`）；叠加跨空间 IDOR 后，任何普通用户可窃取全平台所有空间的模型密钥。
- **根因**：`SupplierAdaptor#adapt2dto` 与 `SupplierServiceImpl#load` 未做脱敏处理。
- **建议修复**：列表与详情接口返回脱敏掩码（如 `sk-****xxxx`），仅在提交 `apiKey` 非空且非掩码占位符时覆盖更新；进一步评估数据库静态加密（AES-GCM）落盘。

### 4. 【稳定性 / 严重】MySQL UTC 时区 vs JVM `Asia/Shanghai` 差 8h，导致新消息被瞬间误杀超时（`S4-02 / S4-03 / S4-04 / S5-02`）
- **上游状态**：已修复并提交 Issue [#25](https://github.com/xuxueli/xxl-ai/issues/25) 与 PR [#26](https://github.com/xuxueli/xxl-ai/pull/26)（分支 `fix/chat-timeout-timezone-race`，Commit `693ff3ac`；单测 9/9 通过，真实 UTC MySQL + `worker.count=1` 并发排队与 5 次重试全通过，`生成超时收尾 = 0`）。
- **现象**：实测 `xxl_ai_session_message` 记录：
  - `add_time` = `2026-12-25 01:40:32`（MySQL `NOW()`，容器系统时区 UTC）
  - `started_at` = `2026-12-25 09:40:32`（Java `new Date()`，宿主机 `Asia/Shanghai`）
  二者相差 **8 小时（480 分钟）**，直接大于 `ChatAliveTool.STALE_GENERATION_MILLIS = 30min`！
  导致 `msg=26 / 30 / 32 / 34` 在刚创建不到 1–4 秒、worker 尚未完成 `markAlive(msgId)` 写入的竞态窗口内，被 `ChatSseMessageQueueTool#processIfFinished` 误判为「超过 30min 且无活动心跳」，直接写 `error` 事件 **`[异常] 本条回复生成超时`** 并触发 `终止会话生成, reason=DB 状态已终止`！连带打断了 `S4-04` 的 5 次重试链路（仅完成 2 次重试就被杀掉）与 `S4-03` 的正常回复。
- **涉及代码**：
  - `xxl-ai-api/.../harness/loop/ChatSseMessageQueueTool.java#processIfFinished`（异源时钟比对：`System.currentTimeMillis()` 减去 MySQL `NOW()` 写入的 `add_time`）
  - `xxl-ai-api/.../harness/loop/ChatTool.java#submit`（入队 `addTask` 前未预先 `markAlive`，存在排队竞态窗口）
  - `xxl-ai-api/.../harness/loop/ChatAliveTool.java`
- **最终修复方案（PR #26 已落地）**：
  1. **代码根治（必做）**：
     - `ChatSseMessageQueueTool#isStale` 改为优先使用与 JVM 同源的 `started_at`（历史空值回退 `add_time`），消除任意 MySQL/JVM 时区差异引发的异源时钟误判；
     - `ChatTool#submit` 在 `addTask` 入队前先调用 `chatAliveTool.markAlive(msgId)`（入队异常时回滚 `clearAlive`），关闭任务排队期间的无心跳竞态窗口。
  2. **不采纳“仅改容器时区”的原因**：开源项目无法控制云 RDS、公司共享库或本地既有 MySQL 的时区配置（`docker/docker-compose.yml` 虽已设 `TZ: Asia/Shanghai` 但仍易因镜像/自定义配置/非 Compose 部署失配），且改容器时区无法解决队列无心跳竞态；容器时区对齐仅影响 `add_time`/`update_time` 审计字段的展示口径，不作为缺陷修复方案。

### 5. 【安全 / 中高】C 端公开会话接口缺少 `visitorId` 归属校验（`S6-02`）
- **现象**：独立访客 `visitor_B`（`c1c22bfb6442433f96f15cc98e5ffec5`）虽然在列表与文件树里看不到 `visitor_A` 数据，但仅凭递增整数 `sessionId=1` 直调 `GET /chat/session/detail?sessionId=1` 和 `GET /chat/session/msgList?sessionId=1` 均返回 **`code=200`**，可直接读取其他访客完整对话记录。
- **涉及代码**：`xxl-ai-api/.../business/chat/controller/ChatSessionController.java`
- **建议修复**：为公开端 `/chat/session/detail|msgList|msgEvents|rename|delete|msgDelete` 强制要求并校验 `uuid + visitorId` 与目标会话归属一致（或改为不可枚举的会话随机令牌）。

---

## P1（性能、观测完整性与缓存一致性）

### 6. 【性能与成本】单轮多步工具循环重复执行相同 RAG 检索 2x–5x（`S3-T2 / T3 / T4 / T6`）
- **现象**：`xxl_ai_session_event` 实测统计：
  - `msg=4`（SKILL，2 步）：`rag_calls = 2`
  - `msg=6`（MCP，2 步）：`rag_calls = 2`
  - `msg=8`（文件终端，5 步）：**`rag_calls = 5`**（完全相同的 `query` 在一轮内重复调用 Embedding API 并检索 5 次！）
  - `msg=12`（附件读取，2 步）：`rag_calls = 2`
- **根因**：`QuestionAnswerAdvisor` 挂在 `ChatClient` 上，Spring AI 内部每次工具回调后的下一轮模型请求都会再次触发 Advisor。
- **建议修复**：在 `RagTraceAdvisor` 中按「本轮助手 `messageId` + `query`」做轮次级结果缓存复用，仅在首步真正调用向量检索并写 1 次 `rag` 事件，后续工具轮次直接复用首步上下文。

### 7. 【可观测性】`ModelRequestAdvisor` 漏抓每轮 `step=1` 的 `llm_data.request` 快照（`S5-03`）
- **现象**：检查主会话 `sess=1` 全部 15 条 `model` 事件：
  - 全部 8 条 `step=1` 事件（`ev=1, 3, 8, 14, 29, 31, 36, 38`）的 `llm_data.request` 均为 **`None`**；
  - 仅 7 条 `step>=2` 事件（`ev=7, 13, 19, 22, 25, 28, 35`）记录了 `request`（且序列化为 JSON 字符串 `str` 而非 JSON 对象，长度随工具结果递进 `4825→5381→5880→6084`）。
- **建议修复**：排查 `ChatTool` / `LlmChatTool` 中 `StepBuffer` 初始化与 `ModelRequestAdvisor#onModelRequest` 回调的先后时序，确保 `step=1` 请求快照不丢失，并统一 `llm_data.request` 的 JSON 对象结构。

### 8. 【一致性】`ConfigServiceImpl` 更新配置后未主动驱逐 30s 本地 LRU 缓存（`S1-01`）
- **现象**：管理端将 `system.login.captcha.enabled` 改为 `false` 后，立即请求 `/loadBaseConfig` 仍返回 `captchaEnabled: true`，登录页仍展示验证码框且免码登录返回 `500`。
- **根因**：`ConfigServiceImpl.java` 第 34–36 行定义了 30s `configCache`，但 `update()` 与 `delete()` 未调用缓存失效。
- **建议修复**：在 `update()` / `delete()` 成功后立即 `configCache.remove(key)`（多节点部署可配合 Redis Pub/Sub 广播失效）。

---

## P2（体验与数据口径优化）

### 9. 【记忆质量】长期记忆 LLM 提炼丢失精确暗号后缀（`S5-01`）
- **现象**：用户输入 `云雀偏好-2026`，`MemoryArchiveTool` 自动归档至 `xxl_ai_memory(id=1)` 的内容为 `用户专属访客偏好暗号：云雀偏好`（丢掉了 `-2026` 后缀），且单轮综合测试后已占 `1881 / 2000` 字符（接近截断阈值）。
- **建议修复**：在记忆生成系统提示词中强调保留用户显式声明的编码/编号/版本号等精确值，并精简无价值的寒暄/过程描述以延长可用记忆空间。

### 10. 【基础设施清理】本地 Redis 存在历史遗留消费组 `xxl-ai-chat-workers`（`S6-03`）
- **现象**：`XINFO GROUPS xxl:ai:chat:tasks` 中除当前版本 `default-group`（`pending=0, lag=0`）外，还存在历史旧组 `xxl-ai-chat-workers`（`lag=99`）。仅影响本地复用环境，不影响新部署。
