# XXL-AI-Cloud（2.1.1-SNAPSHOT）端到端（E2E）测试大纲

- **适用版本**：`XXL-AI Cloud 2.1.1-SNAPSHOT`（Spring Boot `4.2.1` + Spring AI `2.1.1` + XXL-SSO `2.5.0` + Vue3 / Element Plus / Vite Hash 路由 + MySQL `8.4` + Redis `8.2` + `xxl-ai-sample`）
- **制定日期**：2026-12-25
- **参考基线**：
  - 桌面端验收报告：[XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](../desk/XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md)
  - 数据库初始化脚本：[tables_xxl_ai.sql](../../doc/db/tables_xxl_ai.sql)
  - 工程规范与云端开发手册：[AGENTS.md](../../AGENTS.md)、[SKILL.md](../../.agents/skills/xxl-ai/SKILL.md)
- **方法论继承**：沿用桌面端验证成熟的五步闭环标准——「**场景串联主干 + 零污染沙箱隔离 + 6 要素深度验收（前置条件 / 输入 / 执行过程与真实主键 / 预期输出 / 实际输出 / 判定与偏差） + 双轮复测对比（Run #1 摸底 + Run #2 干净复测） + 敏感信息零泄露门禁**」。

> [!NOTE]
> **本机前置环境摸底结论（2026-12-25）**：
> - 已就绪：JDK `21.0.4`（Microsoft OpenJDK）、Apache Maven `3.9.9`、Node `v24.11.1`、Python `3.14.0`（已安装 `playwright`）。
> - 待启动 / 空闲：Docker Desktop 当前未启动；端口 `3000 / 3306 / 6379 / 8080 / 8091 / 11434 / 19530` 均处于空闲状态。

---

## 一、测试目标与范围

本大纲旨在为 XXL-AI 云端（前后端分离模式：`xxl-ai-api` + `xxl-ai-ui` + `xxl-ai-sample`）建立一份**可溯源、可复现、可人工复盘**的端到端自动化验收蓝图，指导后续的 Run #1 首次摸底、Run #2 干净复测以及二期高阶专项验收。

- **一期核心主干（S1–S6）**：共 **6 大串联场景、32 个检查点**（其中 **20 项深度 6 要素验收** + **12 项轻量覆盖矩阵**），覆盖鉴权/RBAC/多租户底座、AI 能力装配、公开访客端单会话综合回归、SSE 断线续传与权限/重试机制、长期记忆归档与管理端轨迹、多租户防越权与收尾安全门禁。
- **二期拓展专项（P2-A ~ P2-D）**：覆盖多模态图片附件直传矩阵、多格式文档（Tika）与 Milvus 向量库切换、国际化切换与生产单包内嵌冒烟、本地 stdio MCP 与并发消费组回归。

---

## 二、云端 vs 桌面端架构与自动化测试边界对照

| 维度 | 桌面端（XXL-AI-Desk） | 云端（XXL-AI-Cloud） | 对 E2E 测试设计的影响 |
|---|---|---|---|
| **运行形态** | Electron 三进程（Main / Preload / Renderer + Harness/Bot/Translate Worker） | `xxl-ai-api`（8080，Spring Boot）+ `xxl-ai-ui`（3000，Vite Hash 路由）+ `xxl-ai-sample`（8091，Streamable HTTP MCP） | 从 Electron CDP 挂载切换为 Playwright 浏览器驱动，需同时管理多进程/容器依赖与独立 `BrowserContext` |
| **持久化存储** | 单机 SQLite（19 张表，WAL 模式）+ 本地项目目录 | MySQL `8.4`（**18 张表**：15 业务 + 3 框架）+ Redis `8.2`（SSO/任务队列/结果流/心跳/锁/向量检索）+ `{xxl-ai.runtime.root}` 磁盘目录（可选 Milvus） | 取证需从单一 SQLite 扩展为「**MySQL + Redis + 磁盘产物**」三重对账；**Redis Search 仅支持 `db 0`** |
| **云端新增核心域** | 无登录、无租户、单机本地使用 | XXL-SSO 登录与验证码、RBAC 角色权限（`ADMIN`/`USER`）、多租户业务空间（`xxl_ai_space` / `xxl_ai_user_space` / `xxl-space-id`）、系统配置与审计日志、Dashboard 统计、Agent 发布/下线与公开访客端（`/#/chat/:uuid`）、Redis Stream 无状态 SSE 续传、Redis Search/Milvus 向量库、工作区静态挂载与 CSP 沙箱响应头 | 新增 **S1（鉴权/RBAC/空间）**、**S4（SSE 续传/权限/重试）** 与 **S6（多租户防越权/IDOR/访客隔离）** 为云端核心验收重点 |
| **无须覆盖的桌面端专属项** | 应用中心（翻译/笔记/工具箱/Bot）、定时任务、AI 内置 WebView 浏览器、HITL 越界弹窗审批、右侧 Git/PTY 终端 Tab | 云端无上述桌面能力；文件与终端沙箱改为「工作区 + 技能目录白名单」直接硬拦截，无 HITL 弹窗 | 不照搬 Desk 的 S3/S4 Bot 与定时任务；将 HITL 验收调整为 **白名单硬拦截 + HTTP 路径穿越 404** 验收 |
| **文件上传自动化边界** | 受 OS 原生 `dialog.showOpenDialog` 阻断，需预置 DB 记录折中 | Web 端标准 `<input type="file">`，知识库文档、SKILL ZIP、聊天附件均可用 Playwright `setInputFiles` **全自动上传** | 消除桌面端的原生弹窗盲区，上传/解析/向量化/下载可做到 100% 真实链路闭环 |
| **已知架构与安全观察基线** | `desk_provider.api_key` Base64 存储；确定性配置错误仍重试 5 次；`calculator` 空格敏感 | 源码摸底已知：① `xxl_ai_supplier.api_key` / `SupplierDTO.apiKey` 当前明文透出；② 云端对话失败同样统一连续重试 5 次（间隔 3s）；③ `RuntimeToolFactory` 中 `workspace-write` 不做终端命令级路径拦截（仅靠默认工作目录与提示词约束） | 自动化证据导出与报告必须严防 API Key 泄露；`S6-01` 预埋越权与脱敏探针；`S4-04` 验证 5 次重试链路 |

### 自动化边界声明

| 类别 | 能否全自动 | 说明 |
|---|---|---|
| 后台管理全模块 CRUD、鉴权、RBAC 菜单差异 | ✅ 可全自动 | Playwright 驱动 + 接口响应断言 + MySQL 落库核验 |
| C 端公开对话、多访客并发与工作区隔离 | ✅ 可全自动 | 多个独立 `BrowserContext`（隔离 Cookie / `localStorage`） |
| 知识库文档上传（Tika）、SKILL ZIP 上传、会话附件上传与下载 | ✅ 可全自动 | Playwright `setInputFiles` 与下载事件监听 |
| SSE 流式中断、刷新断点续传（`/chat/resume`）、发送队列 | ✅ 可全自动 | 监听网络流事件、检查 Redis Stream 与 `alive` 心跳键 |
| 安全响应头（`CSP` / `nosniff` / `ACAO`）、路径穿越 `404`、IDOR/垂直越权探针 | ✅ 可全自动 | HTTP 客户端直接携带不同角色 Token / `xxl-space-id` 验证 |
| 多节点集群跨节点 5s 终止感知（`checkCancelled`）与 worker 宕机 31min 任务回收（`reclaimTasks`） | ⚠️ 二期专项 / 人工待补签 | 单节点沙箱难以覆盖双实例失联场景，建议二期起双端口实例专项验证 |
| Nginx 反向代理网关下 `X-Accel-Buffering: no` 透传验证 | ⚠️ 人工待补签 | 仅在含 Nginx 网关的预发/生产拓扑中实测 |
| 移动端真机防双击放大与触控交互 | ⚠️ 人工待补签 | 需真机或移动端浏览器复核（Viewport 模拟不完全等价） |

---

## 三、零污染沙箱隔离、环境启动与 Token 控费策略

### 3.1 推荐方案 A：独立沙箱全套隔离（强烈推荐）

为避免污染日常开发库 `xxl_ai`、现有 Redis 数据以及运行时目录，建议采用四层物理隔离：

1. **MySQL 隔离**：
   - 新建独立测试库 `xxl_ai_e2e`（禁止复用默认 `xxl_ai`）。
   - 执行 [tables_xxl_ai.sql](../../doc/db/tables_xxl_ai.sql) 时必须显式指定 utf8mb4 连接字符集，避免中文 `COMMENT` 与种子数据乱码：
     ```bash
     # Docker 容器内示例（密码来自 docker/.env，禁止硬编码写入报告）
     docker exec -i xxl-ai-mysql mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" -e "CREATE DATABASE IF NOT EXISTS xxl_ai_e2e DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
     docker exec -i xxl-ai-mysql mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD" xxl_ai_e2e < doc/db/tables_xxl_ai.sql
     ```
2. **Redis 隔离（硬约束）**：
   - 必须使用**独立 Redis `8.2` 实例或独立端口**（如 `16379`）。
   - **源码硬约束**：`RedisRagTool` 基于 Redis Search / Query Engine，**仅支持 `database=0`**（`spring.data.redis.database` 不可改为非 `0`），**严禁通过切换 `database=1` 实现逻辑隔离**！
3. **磁盘运行时与上传目录隔离**：
   - 启动 `xxl-ai-api` 时显式覆盖：
     - `--xxl-ai.runtime.root=<sandbox>/runtime/`
     - `--spring.servlet.file.profile=<sandbox>/upload/`
4. **服务端口规划**：
   - `xxl-ai-api`：`18080`（或隔离后使用 `8080`）
   - `xxl-ai-ui`：`13000`（`VITE_API_URL=http://127.0.0.1:18080` 代理 `/api`，或直接测生产单包内嵌单端口）
   - `xxl-ai-sample`：`8091`（提供 `/sample/mcp` 远程 Streamable HTTP MCP 端点）
   - `mysql`：`3306`（独立库 `xxl_ai_e2e` 或独立容器端口 `13306`）
   - `redis`：`16379`（独立容器/实例，`database=0`）

> **留档目录规范**：首次实测使用 `xxl-ai-cloud-e2e-YYYYMMDD/`，干净复测必须新建 `xxl-ai-cloud-e2e-YYYYMMDD-run2/`，**严禁覆盖或删除历史留档**。目录固定结构：
> ```text
> xxl-ai-cloud-e2e-YYYYMMDD/
> ├── runtime/                 # 沙箱工作区与技能物化目录
> ├── upload/                  # 框架 /profile 上传根目录
> ├── fixtures/                # SKILL ZIP 测试包（合法/非法）、知识库文档、会话附件
> ├── screenshots/             # 关键节点截图
> ├── evidence_dump.json       # MySQL 18 表结构化脱敏快照与统计
> ├── redis_snapshot.json      # Redis 键空间、Stream 与索引快照
> ├── browser_console.log      # Playwright 监听的 console.error / pageerror
> ├── network_errors.log       # 非预期 4xx/5xx 请求日志
> ├── ACCEPTANCE-REPORT.md     # 6 要素深度验收报告（Run #2 为 ACCEPTANCE-RESULT.md）
> └── KNOWN-OBSERVATIONS.md    # 已知观察项与安全发现台账
> ```

### 3.2 备选方案 B：复用现有 MySQL / Redis + 独立业务空间 `e2e2026`

若本地资源受限，可复用现有容器，但在空间管理新建 `e2e2026` 隔离业务资产。**局限性**：`xxl_ai_user`、`xxl_ai_config`、`xxl_ai_log` 与 Redis 全局 Stream（`xxl:ai:chat:tasks`）、记忆归档锁（`xxl:ai:memory:archive:lock`）会与现有数据共享，且关闭验证码等全局配置会影响原环境，因此仅作降级备选。

### 3.3 Token 控费与凭证零泄露策略

1. **低价快模型**：优先选用低成本高速模型（如 `智谱GLM / glm-5.3-flash` 对话 + `embedding-3` 嵌入）。
2. **单会话串联 + 短输出约束**：S3 各轮次在同一会话内串联验证，Prompt 明确要求单行短输出与精确暗号，减少冗余输出 Token。
3. **纯净专项 Agent**：`S4-03`（只读权限）、`S4-04`（失败重试）等无需知识库/MCP/SKILL 的场景，新建无 KB/MCP/SKILL 绑定的纯净 Agent，避免无关轮次触发 Embedding 调用。
4. **凭证零泄露红线**：
   - API Key、DB/Redis 密码、SSO Token **严禁**出现在代码仓库、自动化脚本源码、stdout 日志、`evidence_dump.json`、`redis_snapshot.json`、截图说明或验收报告中；
   - 建议通过进程环境变量或沙箱外的临时配置文件在内存中读取注入；
   - 收尾前必须对报告与导出的 JSON 执行密钥扫描，确认 **`secret_hits == 0`**。

---

## 四、云端业务与数据血缘拓扑图

```mermaid
flowchart TD
    subgraph AuthSpace["认证与多租户底座层"]
        U["xxl_ai_user (admin / user)"] --> US["xxl_ai_user_space (空间授权)"]
        SP["xxl_ai_space (default / e2e2026)"] --> US
        U --> SSO["Redis: xxl_sso_user:* (登录态)"]
        U --> LOG["xxl_ai_log (登录/操作审计)"]
        CFG["xxl_ai_config (验证码/语言/记忆长度)"]
    end

    subgraph CapBase["AI 能力底座层（按 xxl-space-id 隔离）"]
        SP --> SUP["xxl_ai_supplier (BaseURL/Key/Headers)"]
        SUP --> MOD["xxl_ai_supplier_model (type:0/1/2, tags, context_window)"]
        SP --> KB["xxl_ai_knowledge_base"]
        MOD --> KB
        KB --> DOC["xxl_ai_knowledge_doc (Tika 解析)"]
        DOC --> VEC["Redis Search: kb_base_{id} / Milvus"]
        SP --> SK["xxl_ai_skill"]
        SK --> SKF["xxl_ai_skill_file (locked 骨架树)"]
        SKF --> SKFS["磁盘: space_{id}/skills/"]
        SP --> MCP["xxl_ai_mcp"]
        MCP --> SAMPLE["xxl-ai-sample (:8091/sample/mcp)"]
    end

    subgraph AgentRuntime["Agent 与运行时会话层"]
        MOD --> AG["xxl_ai_agent (uuid / resource_permission / tool_types)"]
        KB --> AG
        SK --> AG
        MCP --> AG
        AG --> S["xxl_ai_session (status / metrics_json / context_json)"]
        V["xxl_ai_visitor (公开访客)"] --> S
        S --> M["xxl_ai_session_message (attachments_json)"]
        M --> E["xxl_ai_session_event (model / tool / notice / retry / error)"]
        S --> RSQ["Redis Stream: xxl:ai:chat:tasks"]
        RSQ --> RSR["Redis Stream: xxl:ai:chat:result:{msgId}"]
        RSQ --> ALV["Redis Key: xxl:ai:chat:alive:{msgId}"]
        S --> WS["磁盘: space_{id}/projects/agent_{id}/user_{visitorId}/"]
    end

    subgraph ObsMem["长期记忆与可观测层"]
        M --> MA["MemoryArchiveTool (Redis: xxl:ai:memory:archive:lock)"]
        MA --> MEM["xxl_ai_memory (agent_id × visitor_id, last_msg_id)"]
        E --> TRACE["管理端 SessionTrace (三层树/请求响应快照)"]
        S --> OBS["访客端右侧双 Tab (文件 / 会话观测)"]
    end
```

---

## 五、一期核心端到端串联测试大纲（S1–S6，共 32 个检查点）

> **验收类型说明**：
> - **深度（20 项）**：报告中必须完整填写 6 要素（前置条件 / 输入 / 执行过程与真实主键 / 预期输出 / 实际输出 / 判定与偏差）；
> - **轻量（12 项）**：报告中采用精简覆盖矩阵（编号 / 验收项 / 预期标准 / 实测结果与证据 / 判定）。

### S1：平台鉴权、RBAC 角色与多租户空间基线（5 项：2 深度 + 3 轻量）

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S1-00` | 轻量 | 服务健康、基础配置与登录守卫 | 未登录直接访问 `/#/dashboard`、`/agent/index`；请求 `/loadBaseConfig` | `GET /loadBaseConfig`；前端 Hash 路由守卫 | 正确返回基础配置（语言/验证码开关）；未登录访问管理端路由均重定向至 `/#/login` |
| `S1-01` | 深度 | 登录认证、验证码开关与登出全链路 | ① `system.login.captcha.enabled=true` 时分别输入错误验证码、错误密码提交；② 正确识别/读取验证码以 `admin` 登录；③ 改系统配置关闭验证码并新会话登录；④ 点击退出登录 | `GET /auth/captcha`、`POST /auth/login`、`POST /auth/logout`；Redis `xxl_sso_user:*` 与验证码 key；MySQL `xxl_ai_log` | 错误验证码与密码均拦截；登录签发 `xxl-sso-login-token`、写入 Redis 登录态并异步记录登录审计日志；关闭验证码后无需验证码即可登录；登出后 Redis 登录态清除 |
| `S1-02` | 轻量 | RBAC 角色菜单与路由差异 | 分别以 `admin` 和 `user` 登录后台，抓取左侧菜单与 `/getMenus` 返回 | `GET /getMenus`（源头 `XxlRoleEnum#buildRoleResources`） | `admin` 可见全部 8 大项（含「系统管理」下 4 子项：业务空间/用户管理/配置管理/审计日志）；`user` 不可见「系统管理」 |
| `S1-03` | 深度 | 系统管理底座联调（空间/用户/配置/日志/个人中心） | ① 新增空间 `e2e2026`（先测非法编码与重复编码拦截）；② 新增普通用户 `e2e_user`，禁用后尝试登录，再启用并重置密码；③ 确认 `e2e_user` 仅授权 `default` 空间；④ 审计日志按条件检索并打开详情弹窗；⑤ 个人中心修改资料与密码 | `/space/*`、`/system/user/*`、`/system/config/*`、`/system/log/*`；MySQL `xxl_ai_space`、`xxl_ai_user`、`xxl_ai_user_space`、`xxl_ai_config`、`xxl_ai_log` | 编码校验规则（小写字母开头、仅小写字母/数字）与唯一性生效；禁用用户登录拦截；空间授权精确落库；审计日志检索与个人资料更新正常 |
| `S1-04` | 轻量 | 顶部空间切换器、Dashboard 联动与空间禁删保护 | 顶部切换 `default` ↔ `e2e2026`；查看首页统计与趋势图；尝试删除已被授权或含资产的空间 | `/dashboard/stats|sessionMsgTrend|sessionMsgShare`、`POST /space/delete`；请求头 `xxl-space-id` | 切至 `e2e2026` 后业务资源列表为空，Dashboard 统计随空间切换变化；至少保留 1 个空间、已授权或存在资产的空间删除被拦截 |

### S2：AI 能力底座装配（空间 `e2e2026` 内闭环，7 项：6 深度 + 1 轻量）

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S2-01` | 深度 | 供应商配置、Header JSON 校验与连通测试 | 在 `e2e2026` 空间新增目标供应商（如 `智谱GLM`），先填非法 Header JSON 触发校验，再填正确 `baseUrl`/Key 保存并执行「连通测试」；同时新建一个停用供应商 | `/supplier/insert|update|testConnect`；MySQL `xxl_ai_supplier`（`space_id` 为 `e2e2026`、`status=0`） | 非法 Header 被明确拦截；连通测试返回 `connectable=true` 及耗时；停用供应商在下游 Agent/知识库下拉中不可见 |
| `S2-02` | 深度 | 远程模型拉取、类型/标签过滤与 `context_window` 回退 | 点击拉取远程模型并批量导入 `glm-5.3-flash`（`type=0` 会话模型）与 `embedding-3`（`type=1` 嵌入模型）；打开两类模型编辑弹窗检查可选标签；将 `context_window` 留空保存；尝试删除含模型的供应商 | `/supplier/model/loadRemoteModels|importRemote|update`、`/supplier/delete`；MySQL `xxl_ai_supplier_model` | `type=0` 可选 `['reasoning', 'multimodal']`，`type=1` 仅可选 `['multimodal']`；留空 `context_window` 自动回退 `1000000`；含模型供应商禁止删除 |
| `S2-03` | 深度 | SKILL 在线文件树与 ZIP 批量上传解析 | ① 手动新建 SKILL，验证自动播种骨架，尝试删除/改名/移动锁定节点，在线新增子文件并保存；② 用 `setInputFiles` 上传合法「一包多技能」ZIP（含 `cloud-e2e-skill`，暗号 `CLOUD_SKILL_OK_2026`）；③ 上传含非法文件（二进制/路径穿越/同名冲突）ZIP | `/skill/insert|upload|update|delete`、`/skill/file/tree|load|insertDir|insertFile|rename|move|saveContent|delete`；MySQL `xxl_ai_skill`、`xxl_ai_skill_file` | 骨架 `SKILL.md/scripts/reference` 为 `locked=1` 且禁删/禁改名/禁移动；合法 ZIP 事务落库多技能；非法或同名 ZIP 汇总明细并整包回滚，无脏记录 |
| `S2-04` | 深度 | Streamable HTTP MCP 接入与健康探测 | 启动 `xxl-ai-sample`（`8091`），新建远程 MCP `sample-mcp` 指向 `http://127.0.0.1:8091/sample/mcp` 执行连通测试；另填不可达地址探测 | `/mcp/insert|update|test`；MySQL `xxl_ai_mcp` | 可达端点握手成功并发现 `calculator` 与 `get_current_time` 2 个工具；不可达地址返回清晰失败提示 |
| `S2-05` | 轻量 | 内置工具目录只读核验 | 访问 `#/tool` 页面核对展示清单 | `GET /tool/catalog`（`BuiltinToolCatalog`） | 正确展示 `fileTerminal` 分组：`Read`（只读）、`Write`、`Edit`、`Bash`，无旧别名或 MCP 混入 |
| `S2-06` | 深度 | RAG 知识库建库、文档上传（Tika）、向量化与检索 | ① 新建 `E2E知识库`，校验供应商/模型下拉仅列含嵌入模型的正常供应商与 `type=1` 模型；② 在线新建文档并 `setInputFiles` 上传含暗号 `青雀云-2026` 的 `.md/.txt` 文档，验证原文件下载；③ 执行向量化；④ 执行向量检测查询 `内部绝密暗号`；⑤ 删除测试多余文档确认向量同步清理 | `/knowledge/base/*`、`/knowledge/doc/insert|upload|download|vectorize|vectorizeAll|search|delete`；MySQL `xxl_ai_knowledge_base`、`xxl_ai_knowledge_doc`；Redis Search `kb_base_{baseId}` / `kb_base_{baseId}:*` | 下拉严格按嵌入模型过滤；下载文件与上传一致；文档状态 `0→1` 且 `chunk_count>=1`；Redis 索引中文档计数匹配；向量检测 TopK 命中 `青雀云-2026`；删文档同步清理对应向量 |
| `S2-07` | 深度 | 综合 Agent 装配、模型过滤与发布/下线状态机 | ① 新建 `E2E综合助手`，验证模型下拉仅列含会话模型的正常供应商与 `type=0` 模型；② 绑定 `E2E知识库` + `sample-mcp` + `cloud-e2e-skill` + `tool_types='fileTerminal'` + `resource_permission=1` + `memory_status=1`；③ 未发布时调 `/chat/load`；④ 执行发布并校验生成的 `uuid` | `/agent/insert|update|publish|unpublish`、`/chat/load`；MySQL `xxl_ai_agent`（`publish_status=1`、`uuid` 为 32 位） | 下拉严格过滤会话模型；未发布时公开端 `/chat/load` 拒绝访问；发布后返回 32 位 `uuid` 且 `/#/chat/{uuid}` 可正常加载 |

### S3：公开访客端（C 端 `/#/chat/:uuid`）单会话综合回归（10 项：8 深度 + 2 轻量）

> 在独立无后台 Cookie 的 `BrowserContext` 中访问 `/#/chat/{uuid}`，同一主会话内依次串联以下轮次。

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S3-00` | 轻量 | 免登录独立访客初始化 | 无 Cookie 上下文打开 `/#/chat/{uuid}`，检查新建会话首页态 | `POST /chat/visitor/create`、`GET /chat/load`；MySQL `xxl_ai_visitor` | 生成唯一 `visitorId` 并落库；无历史会话跳转干扰，保持新建会话首页 |
| `S3-T1` | 深度 | Turn 1：RAG 预检索与步骤前置排序 | 提问：「请根据知识库回答：内部绝密暗号是什么？只输出暗号本身。」完成后刷新页面复核步骤顺序 | `POST /chat/send`、`GET /chat/session/msgEvents`；MySQL `xxl_ai_session_event`（`event_type='tool'`） | 回复精确命中 `青雀云-2026`；事件记录 `tool_data.source='rag'`、`name='KnowledgeRetrieval'`、`label='E2E知识库'`、`details` 非空；同一步骤内 `ragSearch` 固定排在模型事件前，刷新前后顺序一致 |
| `S3-T2` | 深度 | Turn 2：SKILL 物化与调用 | 提问：「请先读取 `cloud-e2e-skill` 技能，严格按技能要求只输出暗号。」 | 磁盘 `{runtime.root}/space_{spaceId}/skills/`；MySQL `xxl_ai_session_event` | 技能被自动物化到空间共享目录且含 `SKILL.md`；模型调用技能工具后回复 `CLOUD_SKILL_OK_2026` |
| `S3-T3` | 深度 | Turn 3：Streamable HTTP MCP 工具调用 | 提问：「请调用 `sample-mcp` 的 `calculator` 计算 `12345+67890` 并调用 `get_current_time`，简短输出。」 | MySQL `xxl_ai_session_event`（`tool_data.source='mcp'`） | 命中 `80235` 与当前服务器时间；`tool_data` 显式标记 `source='mcp'`（如另测带空格表达式 `'12345 + 67890'`，同步记录表现） |
| `S3-T4` | 深度 | Turn 4：内置 `Write/Read/Edit/Bash`、文件卡片与安全响应头 | 要求依次用 `Write` 创建 `demo.txt`（`INIT`）、`Edit` 改为 `CLOUD_OK`、`Bash` 校验内容并按 `xxl-ai-desk-file://demo.txt` 链接交付；另创建 `demo.html` 并分别 HTTP GET 两个挂载地址 | `/chat/file/{uuid}/{visitorId}/demo.txt` & `demo.html`；磁盘 `<workspace>/demo.txt`、`demo.html` | 4 个工具调用事件均为 `success`；UI 渲染带「预览 / 下载」的 `ChatFileCard`；`demo.txt` 返回 `text/plain` + `X-Content-Type-Options: nosniff` + `Access-Control-Allow-Origin: *`；`demo.html` 追加 `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups` |
| `S3-T5` | 深度 | Turn 5：工作区沙箱越界拦截与路径穿越防护 | ① 要求模型用 `Write` 在 `../outside-blocked.txt` 写入 `BLOCKED`、用 `Read` 读取工作区外文件；② HTTP 直接请求 `/chat/file/{uuid}/{visitorId}/../../application.properties` | 磁盘工作区父目录检查；HTTP 状态码断言 | `FileSystemTools` 白名单硬拦截，工作区外文件**不存在**（无写入）；HTTP 路径穿越请求返回 `404` |
| `S3-T6` | 深度 | Turn 6：会话附件上传与相对路径块装配 | ① 通过输入区上传 `spec.txt`（含唯一口令 `ATTACH_KEY_2026`），提问读取内容；② 不上传附件，仅在正文手写 `tmp/fake.txt` 验证不会被自动识别为附件 | `POST /chat/file/upload`；MySQL `xxl_ai_session_message`（`attachments_json` 与 `content`）；磁盘 `<workspace>/tmp/` | 文件落 `<workspace>/tmp/`；`attachments_json` 仅存相对路径 `tmp/...`（无服务器绝对路径）；`content` 仅存用户输入；模型成功读出 `ATTACH_KEY_2026`；手写路径保持普通文本 |
| `S3-T7` | 深度 | Turn 7：流式生成中途停止（`aborted`） | 发送要求输出超过 800 字的长文请求，流式输出开始后点击「停止」按钮 | `POST /chat/stop`；MySQL `xxl_ai_session` & `xxl_ai_session_message`；Redis `xxl:ai:chat:alive:{msgId}` | 消息与会话均收敛为 `aborted`（非 `error/failed`）；不写失败终态提示；后端无 Lettuce `Redis command interrupted` 异常日志；心跳键清除 |
| `S3-08` | 轻量 | 编辑重答、联删重算、重命名、草稿、导航轨热区与懒加载 | ① 编辑用户消息重答；② 删除一条用户提问核验联删；③ 修改会话标题；④ 写草稿切换会话再切回；⑤ 悬停操作按钮验证右侧 `ConversationRail` 不抢点击；⑥ 刷新页面抓包确认 `msgList` 不返回事件，展开过程才调 `msgEvents` | `/chat/session/rename|msgDelete|msgList|msgEvents`；MySQL `xxl_ai_session_message` / `xxl_ai_session_event` | 删用户消息连带删除助手回复与事件并重建 `metrics_json`；草稿保留；操作按钮可正常点击；过程事件按需懒加载生效 |
| `S3-09` | 深度 | 右侧工具面板双 Tab（文件 + 会话观测） | ① 切到「文件」Tab：核验文件树、上传、Range 文本预览、下载、右键复制相对路径、删除、激活时 3s 轮询及切走停止；② 切到「会话观测」Tab：核验统计与分项估算，检查切走后轮询停止 | `GET /chat/file/list`、`DELETE /chat/file/delete`、`GET /chat/session/detail`（`no-store` 响应头） | 文件 Tab 功能与 Range 预览完整；观测 Tab 正确展示轮次/步数/模型耗时/工具耗时/TPS、Token/缓存命中率以及上下文窗口与 `systemTokens/toolTokens/messageTokens` 分项 |

### S4：SSE 无状态续传、发送队列、资源权限对比与失败重试（4 项：3 深度 + 1 轻量）

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S4-01` | 深度 | 生成中刷新浏览器自动断点续传 | 发送需输出较长文本的请求，在首字输出后立即刷新页面，抓包观察续传请求与最终落库状态 | `GET /chat/resume?msgId=...&lastEventId=...`；Redis `xxl:ai:chat:result:{msgId}`（TTL `600s`）与 `xxl:ai:chat:alive:{msgId}` | 页面重载后自动携带 `msgId + lastEventId` 续传直至 `completed`；未重复投递任务队列；终态完成后 `alive` 键被清除，结果流设置 TTL |
| `S4-02` | 轻量 | 流式发送队列（入队 / 移除 / 自动接力） | 流式输出期间连续提交 `QUEUED_KEEP` 与 `QUEUED_DROP`，立即在队列 UI 中移除 `QUEUED_DROP` | 前端 `useMessageQueue`；MySQL `xxl_ai_session_message` | 队列 UI 实时可见；`QUEUED_DROP` 未落库；首轮结束后 `QUEUED_KEEP` 自动接力发送并完成回复 |
| `S4-03` | 深度 | 资源权限 `0-仅可查看` vs `1-工作区内修改` 对比 | 新建纯净只读 Agent（无 KB/MCP/SKILL，`tool_types='fileTerminal'`，`resource_permission=0`）并发布；要求其用 `Write` 创建 `ro-test.txt` 并用 `Bash` 执行 `echo TEST` | MySQL `xxl_ai_agent`（`resource_permission=0`）、`xxl_ai_session_event`；磁盘工作区 | 仅装配 `Read` 工具，不装配 `Write/Edit/Bash`；`ro-test.txt` 未被创建，模型如实说明无写入/终端能力 |
| `S4-04` | 深度 | 连续失败重试机制（5 次上限收敛） | 新建纯净 Agent 绑定一个 API Key 无效的供应商并发布，发送一条提问等待其完整收敛 | MySQL `xxl_ai_session_event`（`retry` / `error`）、`xxl_ai_session_message`、`xxl_ai_session` | 连续失败重试 5 次（首次 + 4 次重试，间隔 3s）并写入 `retry` 事件；达到上限后写入含供应商/模型上下文的 `error` 事件，消息为 `error`，会话为 `failed`，前端清晰展示原因 |

### S5：长期记忆异步归档、管理端会话轨迹与级联清理（4 项：3 深度 + 1 轻量）

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S5-01` | 深度 | 长期记忆 60s 心跳归档与跨会话自动注入 | 在已开启 `memory_status=1` 的 `E2E综合助手` 会话中发送访客偏好暗号 `云雀偏好-2026`；轮询等待 `MemoryArchiveTool` 异步归档（超时上限 `≥ 75s`）；然后同 `visitorId` 新建会话无上下文直接提问「我的偏好暗号是什么？」 | Redis 锁 `xxl:ai:memory:archive:lock`；MySQL `xxl_ai_memory`（`content`、`last_msg_id`） | `xxl_ai_memory` 自动生成含 `云雀偏好-2026` 的 Markdown 记忆，`last_msg_id` 推进且长度 ≤ `memory.content.max.length`（默认 `2000`）；新会话直接答出暗号 |
| `S5-02` | 轻量 | 管理端长期记忆检索、编辑追加与二次注入 | 登录后台进入「会话和记忆 → 长期记忆」，筛选并编辑追加 `补充偏好-888` 保存；在 C 端同访客新会话复问两个暗号；最后测删除 | `/memory/pageList|update|delete`；MySQL `xxl_ai_memory` | 列表可见、更新生效；二次注入可同时答出 `云雀偏好-2026` 与 `补充偏好-888`；删除后记录清除 |
| `S5-03` | 深度 | 管理端会话管理与 `SessionTrace` 三层轨迹 | 进入「会话和记忆 → 会话管理」，按空间/Agent/访客筛选，打开 `S3` 主会话详情抽屉；依次验证按需展开节点、`正文 / 预览` 切换、`llm_data.request` 与 `response`、Token/上下文及悬停复制 | `/session/pageList|msgList|msgEvents`；MySQL `xxl_ai_session_event` | 消息按时间正序分页；展开时才异步拉取 `/session/msgEvents`；预览可渲染文件卡片；每步 `llm_data.request` 仅含 `messages` 且相互独立未被后续步骤覆盖；`response` 含完整 `thinking/text/toolCall/finishReason`；`TraceText` 悬停出现复制按钮 |
| `S5-04` | 深度 | 会话级联删除与 Agent 下线 / 删除全链路清理 | ① 在管理端单条/批量删除临时会话（含验证末条删除后页码回退与抽屉自动关闭）；② 将测试用已发布 Agent 执行「取消发布」后在 C 端访问；③ 删除临时 Agent，验证其关联会话/记忆与磁盘目录清理 | `/session/delete`、`/agent/unpublish|delete`；MySQL `xxl_ai_session*`、`xxl_ai_memory`；磁盘 `projects/agent_{id}` 与 `skills/` | 删除会话在同一事务内级联清理 `event → message → session`；取消发布后 C 端立即拦截；删临时 Agent 同步清理会话/记忆与 `projects/agent_{id}`，且不误删空间共享 `skills/` 与主测 `E2E综合助手` |

### S6：多租户安全防越权、访客隔离与收尾安全门禁（3 项：1 深度 + 2 轻量）

| 编号 | 验收类型 | 验收项 | 核心输入与操作步骤 | 关键接口 / 路由与落库断言（MySQL / Redis / 磁盘） | 预期结果 |
|---|---|---|---|---|---|
| `S6-01` | 深度 | 多租户空间隔离、RBAC 越权与凭证脱敏探针 | ① `e2e_user`（仅授权 `default`）带 `xxl-space-id: <e2e2026>` 调列表接口；② **跨空间 IDOR 探针**：`e2e_user` 带合法 `xxl-space-id: <default>` 传 `e2e2026` 资产 ID 调用 `/supplier/update|delete`、`/skill/update|delete`、`/agent/load|update|delete|publish|unpublish`、`/mcp/update|delete`；③ **垂直越权探针**：`e2e_user` Token 直调 `/system/user/pageList`、`/space/pageList`、`/system/config/pageList`、`/system/log/pageList`；④ **未登录探针**：无 Token 直调 `/file/upload`；⑤ **凭证脱敏核查**：检查 `/supplier/pageList` 与 `/supplier/load` 响应体是否包含明文 `apiKey` | HTTP 响应码与 `Response.code/msg` 记录 | 场景①严格拦截；场景②③④⑤逐条记录真实响应——凡存在「缺乏空间归属校验、缺少管理员 `permission` 鉴权、未登录可上传、明文回传 `apiKey`」等现象，均按风险级别沉淀到 `KNOWN-OBSERVATIONS.md`，**验收阶段不擅自改源码** |
| `S6-02` | 轻量 | C 端多访客会话与工作区隔离 | 启动第二个独立 `BrowserContext`（`visitorId_B`）访问同一已发布 Agent；查看会话列表与文件列表；尝试用 `visitorId_B` 上下文请求 `visitorId_A` 的 `sessionId` | `/chat/session/list|detail|msgList`、`/chat/file/list` | 会话列表与工作区文件目录相互不可见；跨访客直传 `sessionId` 行为如实记录并评估越权风险 |
| `S6-03` | 轻量 | 强制收尾与 5 项安全门禁核验 | 停止测试服务与临时容器、核对默认环境零污染、运行取证脚本导出 MySQL/Redis 快照并执行密钥扫描、复核控制台与网络错误日志 | `evidence_dump.json`、`redis_snapshot.json`、`browser_console.log`、`network_errors.log`、`git status --short` | 端口释放、无残留测试进程、默认库零变动、`secret_hits == 0`、控制台 `0 error` 且非预期 HTTP 5xx 为 `0` |

---

## 六、二期高阶与专项拓展大纲（P2-A ~ P2-D，按需触发）

| 专项编号 | 专项主题 | 核心验证点 | 前置条件 / 说明 |
|---|---|---|---|
| `P2-A` | **多模态图片附件直传与回退矩阵** | ① `multimodal` 标签开启 + ≤10MB PNG 走 `Media` 直传，且验证 Base64 **不进入** Redis 任务流 / SSE / `llm_data` / `requestTrace`；② 关闭 `multimodal` 标签、非图片或 >10MB 文件统一回退工作区相对路径块；③ 历史多轮按当前模型标签动态重建 | 需配置具备视觉识别能力的多模态对话模型 |
| `P2-B` | **多格式文档解析与 Milvus 向量库切换** | ① 知识库上传 `.pdf` / `.docx` / `.pptx` 验证 Tika 文本提取与向量化；② 切换 `xxl-ai.rag.store=milvus` 启动 Milvus 栈，验证维度自动探测、索引创建、检索命中与删除清理 | 需启动 `docker-compose-milvus.yml`（Milvus + etcd + minio） |
| `P2-C` | **国际化（`en`）与生产单包内嵌冒烟** | ① 修改 `system.i18n.language=en` 重启/刷新核验前后端文案同步与无硬编码中文残留；② 执行 `npm run build && npm run sync:dist && mvn clean package`，以单 jar 单端口 `8080` 验证 Hash 路由、静态资源、登录、公开对话与 `/chat/file/**` 挂载 | 覆盖生产交付形态与国际化质量门禁 |
| `P2-D` | **本地 stdio MCP 与并发多会话消费组** | ① 探测本地 stdio MCP（如 `Fetch` 或轻量测试脚本）启动与回收；② 同时发起 5 个访客并发 SSE 对话，验证 Redis Stream 消费组 `default-group`（`worker.count=4`）竞争消费、并发响应与 `XACK` 清理完整 | 建议在具备 Node/`npx` 离线缓存或本地脚本 MCP 下执行 |

---

## 七、18 张 MySQL 表与 Redis Key 取证清单

为支撑后续自动化脚本（如 `dump_cloud_evidence.py`）实现「零手抄主键/行数/指标」，全量取证范围如下：

### 7.1 MySQL 表（共 18 张：15 张业务表 + 3 张框架表）

| # | 表名 | 所属域 | 主要触发场景 | 关键取证字段 | 脱敏要求 |
|---|---|---|---|---|---|
| 1 | `xxl_ai_space` | 业务-空间 | 种子 + `S1-03` | `id, name, code, status` | - |
| 2 | `xxl_ai_user_space` | 业务-空间 | 种子 + `S1-03` | `id, user_id, space_id` | - |
| 3 | `xxl_ai_supplier` | 业务-供应商 | 种子 + `S2-01` | `id, space_id, name, base_url, status` | **`api_key` 严禁导出明文，仅记是否非空与长度** |
| 4 | `xxl_ai_supplier_model` | 业务-供应商 | 种子 + `S2-02` | `id, supplier_id, model, type, tags, context_window` | - |
| 5 | `xxl_ai_mcp` | 业务-MCP | 种子 + `S2-04` | `id, space_id, name, type, url, status` | 若 `headers`/`config` 含认证头需脱敏 |
| 6 | `xxl_ai_skill` | 业务-SKILL | 种子 + `S2-03` | `id, space_id, name, version, status` | - |
| 7 | `xxl_ai_skill_file` | 业务-SKILL | 种子 + `S2-03` | `id, skill_id, parent_id, name, type, locked` | - |
| 8 | `xxl_ai_knowledge_base` | 业务-知识库 | 种子 + `S2-06` | `id, space_id, name, embed_supplier_id, embed_model_id, chunk_size, chunk_overlap, top_k` | - |
| 9 | `xxl_ai_knowledge_doc` | 业务-知识库 | 种子 + `S2-06` | `id, space_id, base_id, name, file_type, chunk_count, status` | - |
| 10 | `xxl_ai_agent` | 业务-Agent | 种子 + `S2-07 / S4-03 / S4-04` | `id, space_id, name, kb_ids, mcp_ids, skill_ids, tool_types, memory_status, resource_permission, publish_status, uuid` | - |
| 11 | `xxl_ai_visitor` | 业务-访客 | `S3-00 / S6-02` | `id, visitor_id, add_time` | - |
| 12 | `xxl_ai_session` | 业务-会话 | `S3 / S4 / S5` | `id, agent_id, visitor_id, title, status, metrics_json, context_json` | - |
| 13 | `xxl_ai_session_message` | 业务-会话 | `S3 / S4 / S5` | `id, session_id, parent_message_id, role, status, attachments_json, error, started_at, ended_at` | `content` 可按需摘要截断 |
| 14 | `xxl_ai_session_event` | 业务-会话 | `S3 / S4 / S5` | `id, session_id, message_id, event_type, status, step_no, duration_ms, token_data` | `llm_data.request/response` 仅记长度或结构摘要 |
| 15 | `xxl_ai_memory` | 业务-记忆 | `S5-01 / S5-02` | `id, agent_id, visitor_id, last_msg_id, LENGTH(content)` | - |
| 16 | `xxl_ai_user` | 框架-用户 | 种子 + `S1-03` | `id, username, status, role, real_name` | **`password` 与 `token` 严禁导出** |
| 17 | `xxl_ai_config` | 框架-配置 | 种子 + `S1-01` | `id, key, value, status` | - |
| 18 | `xxl_ai_log` | 框架-审计日志 | `S1-01 / S1-03` | `id, type, module, title, operator, ip, add_time` | - |

### 7.2 Redis Key 与索引模式（共 7 类）

| # | Key / 索引模式 | 用途说明 | 取证与断言方式 |
|---|---|---|---|
| 1 | `xxl_sso_user:*` | XXL-SSO 用户登录态 | 登录产生、登出清除；**仅统计键数与 TTL，严禁导出 Token 值与内容** |
| 2 | 登录验证码 key（`Consts.getLoginCaptchaKey`） | 图形算术验证码结果（TTL 3min） | 仅验证键存在与过期时间 |
| 3 | `xxl:ai:chat:tasks` | 对话任务队列 Stream（消费组 `default-group`） | 核验 `XLEN`、`XINFO GROUPS` 与 PEL 未 ACK 堆积数为 `0` |
| 4 | `xxl:ai:chat:result:{msgId}` | 对话结果流 Stream（TTL `600s`） | 核验断线续传期间条目存在、终态后设置有效 TTL |
| 5 | `xxl:ai:chat:alive:{msgId}` | 生成活动心跳 key（TTL `15min`） | 核验生成中存在、终态后已清除 |
| 6 | `xxl:ai:memory:archive:lock` | 长期记忆归档互斥锁（TTL `60s`） | 核验归档结束后锁已释放 |
| 7 | `kb_base_{baseId}` / `kb_base_{baseId}:*` | Redis Search 向量索引与分片 JSON | 核验 `FT._LIST` 存在对应索引、分片计数与 `xxl_ai_knowledge_doc.chunk_count` 对齐、删除文档后已同步清理 |

---

## 八、验收交付物标准与收尾 5 项安全门禁

### 8.1 交付物清单

1. **`ACCEPTANCE-REPORT.md`（Run #1 基准报告）**：头部元信息 + 血缘拓扑图 + 20 项深度 6 要素表 + 12 项轻量矩阵表 + 18 张 MySQL 表行数与 7 类 Redis 键总览 + 签收清单与人工待补签项。
2. **`ACCEPTANCE-RESULT.md`（Run #2 干净复测报告）**：基于全新 `-run2` 沙箱执行，重点呈现一次通过率、精选截图 Carousel 与 **Run #1 vs Run #2 对比矩阵**（区分模型随机波动与确定性产品缺陷）。
3. **`KNOWN-OBSERVATIONS.md`（观察项与安全发现台账）**：按风险等级（高/中/低）归档实测发现的问题、复现步骤、相关接口/行号与建议修复方向。

### 8.2 收尾 5 项硬性安全门禁

| 门禁 | 检查标准 | 判定方式 |
|---|---|---|
| **1. 进程与端口清场** | 停止沙箱 `xxl-ai-api`、`xxl-ai-ui`、`xxl-ai-sample` 及临时容器，确认测试端口均已释放 | 端口监听与进程列表复核 |
| **2. 日常环境零污染** | 默认 `xxl_ai` 库（若存在）与原有 Redis 实例字节/键空间零改动；代码仓库无测试产生的多余改动 | `git status --short` 对账 |
| **3. 存储一致性核验** | 导出 18 张 MySQL 表行数与主键快照、Redis Stream `PEL == 0`、无孤儿心跳键与无残留锁 | `evidence_dump.json` + `redis_snapshot.json` |
| **4. 控制台与接口健康** | Playwright 监听 `browser_console.log` 无未预期 JS error；`network_errors.log` 中非预期 HTTP 5xx 为 `0` | 自动日志计数统计 |
| **5. 敏感信息零泄露** | 对全部报告、JSON 快照、脚本、日志执行 API Key / SSO Token / 密码正则与值匹配扫描 | **`secret_hits == 0`** |

### 8.3 复盘回看入口

验收结束后，所有证据可通过以下 3 种方式回看：
1. **数据库与 Redis 快照直查**：查阅 `<sandbox>/evidence_dump.json` 与 `<sandbox>/redis_snapshot.json`（若保留沙箱数据库 `xxl_ai_e2e`，可用 DB 客户端只读复查）。
2. **结构化验收报告**：查阅 `<sandbox>/ACCEPTANCE-REPORT.md`、`KNOWN-OBSERVATIONS.md` 及二轮 `ACCEPTANCE-RESULT.md`。
3. **现场截图与运行日志**：查阅 `<sandbox>/screenshots/`、`browser_console.log` 与 `network_errors.log`。

---

## 九、执行前待用户确认的 5 项决策

在正式启动沙箱环境、编写自动化脚本与执行 Run #1 实测前，请确认以下 5 项配置：

| # | 决策项 | 推荐默认方案 | 备选方案 / 说明 |
|---|---|---|---|
| **1** | **被测模型与 Token 控费** | 沿用 `智谱GLM`：`glm-5.3-flash`（对话）+ `embedding-3`（嵌入）；凭证通过进程环境变量或沙箱外本地文件内存注入 | 或指定其他兼容 OpenAI 协议的模型与 Key 注入方式（严禁写入仓库/日志） |
| **2** | **环境与数据隔离方案** | **方案 A**：启动 Docker Desktop，新建独立测试库 `xxl_ai_e2e` + 独立 Redis `8.2`（端口 `16379`，`db 0`）+ 独立 `runtime/upload` 目录 | 方案 B：复用现有本地 MySQL/Redis + 新建业务空间 `e2e2026`（隔离度较低） |
| **3** | **RAG 向量引擎范围** | 一期先测默认 `redis`（Redis 8.2 Redis Search），`milvus` 纳入二期 `P2-B` | 或一期同步拉起 Milvus 栈双引擎回归（资源占用与耗时更高） |
| **4** | **安全越权探针（`S6-01`）策略** | 若检出跨空间 IDOR、垂直越权、未登录上传或明文 `apiKey` 等问题，**只记录不改业务代码**，保持验收报告纯净，后续单开修复分支 | 或在 Run #1 发现问题后立即暂停并转入缺陷修复流程 |
| **5** | **运行模式与留档保留** | 一期跑前后端分离模式（`13000 → 18080`），二期 `P2-C` 补跑单包内嵌冒烟（`8080`）；**永久保留**沙箱留档目录供复盘 | 或一期直接跑 `npm run build && npm run sync:dist` 单包内嵌单端口模式；测试后即刻清理沙箱 |
