# XXL-AI-Desk 测试驱动架构闯关手册

- **适用基线**：`docs/xxl-ai-desk-requirements`（`2.1.1-SNAPSHOT`，65 个测试套件 / 340 个用例 / 71 个 `it.fails()` 锁定缺陷）
- **定位人群**：以 Java / Spring / Spring AI 后端架构为主要背景，希望通过**跑单测 → 调边界 → 修缺陷**系统吃透 Electron Agent 桌面端设计的工程师
- **学习主线**：先吃透 **Agent 核心运行时（Harness 9 组件 + Bot 监督器）**，再向外辐射到 **SQLite / RAG / 定时调度 / 桌面安全网关 / 渲染层状态机**
- **配套报告**：完整测试矩阵与 71 项缺陷台账见 [XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)；双轨测试蓝图见 [XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md)

## 文档变更履历

| 版本 | 日期时间 | 变更类型 | 变更摘要 | 基准/提交 |
|---|---|---|---|---|
| `v1.0` | `2026-12-24 14:43` | 新增 | 初版落地：第 0 关 + 7 关架构闯关路线、Java/Spring 类比速查表与精选 `it.fails()` 练手清单 | `6f7e8fb4` |
| `v1.1` | `2026-12-25 14:40` | 同步 | 同步单测报告重命名链接为 `XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md`，并关联 `XXL-AI-Desk-2.1.1-SNAPSHOT-全场景测试大纲.md` | 本次同步（基准 `14a870dd`） |

> [!IMPORTANT]
> 本手册采用 **四步闯关闭环**：① **读架构不变量**（先建心智模型） → ② **跑/调核心单测**（用断点看真实输入输出） → ③ **在实验分支修绿精选 `it.fails()`**（把踩坑刻进肌肉记忆） → ④ **做 2 道思考题**（检验能否迁移到自己的 Agent 项目）。

---

## 一、全局闯关路线图

```mermaid
flowchart LR
  S0["第 0 关\n实验分支与思维切换"] --> S1["第 1 关\n上下文 / 提示词 / 模型"]
  S1 --> S2["第 2 关\n工具 / 沙箱 / HITL"]
  S2 --> S3["第 3 关\n推理循环 / MCP / Skill"]
  S3 --> S4["第 4 关\nMain ↔ Worker 编排"]
  S4 --> S5["第 5 关\nBot 多步监督与重规划"]
  S5 --> S6["第 6 关\nSQLite / RAG / 调度"]
  S6 --> S7["第 7 关\n安全网关 / 浏览器 / 渲染层"]
```

### 7 关进度总表

| 关卡 | 耗时 | 核心问题 | 套件数 | 精选练手 `it.fails()` | 进度 |
|---|---|---|---:|---|---|
| **第 0 关** | 10 min | 如何零风险练手？Java 工程师切 TS/Electron 要防哪些坑？ | — | — | `[ ]` |
| **第 1 关** | 45 min | 一段对话如何被裁剪、拼成 9 段提示词并送给兼容模型？ | 6 | `DEFECT-H06a`、`DEFECT-H06b`、`DEFECT-H09` | `[ ]` |
| **第 2 关** | 60 min | Agent 怎么安全读写文件与执行命令？跨进程审批如何挂起唤醒？ | 7 | `DEFECT-H08a`、`DEFECT-H05b`、`DEFECT-H01b` | `[ ]` |
| **第 3 关** | 60 min | 推理循环如何处理重试、截断续写、MCP 装配预算与 Skill 加载？ | 5 | `DEFECT-H12`、`DEFECT-H13a`、`DEFECT-H13b` | `[ ]` |
| **第 4 关** | 60 min | Main 与 Worker 怎样配合跑完一轮 Turn？为什么会丢历史上下文？ | 4 | **`DEFECT-H14`（P0）**、`DEFECT-H16`、`DEFECT-H18` | `[ ]` |
| **第 5 关** | 60 min | Bot 如何像 Saga 编排器一样规划、委派、巡检与动态重规划？ | 5 | **`DEFECT-B01`（P0）**、`DEFECT-B04`、`DEFECT-B03` | `[ ]` |
| **第 6 关** | 50 min | 嵌入式 SQLite 投影、本地 RAG 分片向量化与 Quartz 调度如何闭环？ | 7 | `DEFECT-C03`、`DEFECT-S01`、`DEFECT-K01` | `[ ]` |
| **第 7 关** | 50 min | 桌面端自定义协议、XSS 消毒、浏览器脚本与 Vue 状态机有哪些脆点？ | 6 | **`DEFECT-PF01`（P1）**、`DEFECT-R06`、`DEFECT-R11`、`DEFECT-R12` | `[ ]` |

---

## 二、第 0 关（10 min）：安全实验环境与 Java → TS/Electron 思维切换

### 2.1 实验分支红线

`docs/xxl-ai-desk-requirements` 分支保持 **`xxl-ai-desk/src/` 零侵入**。当你准备动手修改源码去“修绿”某条 `it.fails()` 时，**先切本地练习分支**：

```powershell
# 创建本地实验分支（不要在 docs 分支直接改源码）
git checkout -b practice/desk-study

# 练完想回退或重置时
git checkout -- .
git checkout docs/xxl-ai-desk-requirements
```

> [!TIP]
> 在 Vitest 中，当你把某个缺陷真正修好后，原有的 `it.fails(...)` 会自动报错 **`Error: Expect test to fail`**。此时把 `it.fails` 改为 `it`，它就立刻升级为一条永久回归测试。

### 2.2 Vitest 精准调试命令（Windows PowerShell 5.1）

```powershell
Set-Location xxl-ai-desk

# 1. 运行单个测试文件（详细输出）
npx vitest run tests/modules/harness/shared/content/historyAndSerialize.test.ts --reporter=verbose

# 2. 按用例名关键字精准运行一条用例
npx vitest run tests/modules/harness/main/loop/turn.test.ts -t "DEFECT-H14"

# 3. 监听模式（边改源码边自动重跑）
npx vitest watch tests/modules/harness/worker/runtime/sandbox.test.ts
```

**VS Code 断点调试要点**：打开 `JavaScript Debug Terminal`（VS Code 内置），直接执行上面的 `npx vitest run ...`，在测试文件或 `src/` 任意行打断点即可单步跟进（无需额外 `launch.json`）。

### 2.3 Java / Spring AI → XXL-AI-Desk 架构类比速查表

| XXL-AI-Desk 概念 | Java / Spring / Spring AI 类比 | 关键差异提醒 |
|---|---|---|
| `HarnessDeps`（端口接口） | 六边形架构 / DDD `Port` 接口 | Worker 与业务域彻底解耦，`configureHarness(deps)` 相当于轻量手动 DI |
| `Main` + `utilityProcess` Worker | 控制面 API 服务 + 隔离计算子进程 RPC | 进程间不共享内存，所有状态通过消息 + `requestId` 配对往返 |
| `better-sqlite3` | 内嵌 H2 / SQLite 单机库 | **同步阻塞执行、无连接池**，没有多线程行锁竞争，但仍有 `await` 跨步竞态 |
| `AbortSignal` | `Future.cancel(true)` / `Thread.interrupt()` | 靠协作式检查（`raceAbort` / 事件监听）终止，不会强杀函数栈 |
| `Pinia` Store + IPC 事件总线 | 响应式前端 ViewModel + `ApplicationEvent` | 深层 `watch` 会把内存里残留的脏键自动回写 `localStorage` |
| `it.fails()` 缺陷锁 | JUnit `@Disabled` 的反向增强版 | **每次都会真实执行**，既防回归也记录“修好即提醒升级” |

### 2.4 Java 工程师在 TS / Node 里最易踩的 5 个坑（均对应 Desk 真实缺陷）

1. **缓存了 rejected 的 `Promise`**：Java 里通常缓存值而非异常对象，JS 把 `Promise` 当值放进 `Map` 后，若未在 `.catch()` 时驱逐，后续所有请求会永久命中同一个失败（见 `DEFECT-H12`）。
2. **单线程不等于无竞态**：Node 虽无多线程内存抢占，但每次 `await` 都会让出事件循环，恢复执行时前置状态（任务是否被取消、项目是否被删除、轮次是否已中止）可能早已变了（见 `DEFECT-H16`、`DEFECT-H18`、`DEFECT-B04`）。
3. **`String.prototype.replace(old, newStr)` 特殊语法**：不像 Java `String.replace` 做纯字面量替换，JS 的第二个参数遇到 `$$`、`$&`、`` $` `` 会做模式展开，必须传回调 `() => newStr`（见 `DEFECT-H08a`）。
4. **弱类型数值与空串陷阱**：`Number(null) === 0`、`Number('') === 0`，且空值合并运算符 `"" ?? fallback` 不会回退到 `fallback`（只有 `null` / `undefined` 会回退）（见 `DEFECT-T01`、`DEFECT-R09`）。
5. **跨平台路径与 URL 细节**：Windows 下 `path.resolve('/tmp')` 会解析为当前盘根目录 `E:\tmp`；`new URL('http://[::1]:11434').hostname` 返回带方括号的 `"[::1]"`；文件系统大小写不敏感；`E:/a.png` 会被 URI 正则误判为未知协议 `e:`（见 `DEFECT-H05b`、`DEFECT-H09`、`DEFECT-N02`、`DEFECT-R03`）。

---

## 三、第 1 关（45 min）：上下文治理、提示词拼装与模型适配

### 1. 架构不变量与 Spring AI 类比
- **类比**：Spring AI 的 `ChatClient` + `MessageChatMemoryAdvisor` + `SystemPromptTemplate`。
- **核心不变量**：
  - **历史裁剪 (`history.ts` + `serialize.ts`)**：送入模型前必须剥离 `thinking`、`requestTrace`、悬空 `toolCall` 与裁剪后孤立的 `toolResult`；窗口受 50 条 / 120k 字符双上限约束，且计算字符数时忽略图片 `base64`。
  - **系统提示词 (`prompt.ts`)**：9 段固定顺序渲染；无可用工具时自动省略权限/工具约束/文件交付/交互段落（遵循「单一数据源」原则）。
  - **模型解析与构建 (`target.ts` + `build.ts` + `invoke.ts`)**：严格模式禁止静默回退；宽松模式按 `会话 → 默认 → 首个 chat 模型` 回退；`build.ts` 是跨应用唯一的 Pi 模型适配出口。
  - **消息状态优先级 (`messageStatus.ts`)**：`aborted > error/errorMessage > length > 可见片段 > error`，纯 `thinking` 不算成功回复。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/harness/shared/content/historyAndSerialize.test.ts `
  tests/modules/harness/main/content/prompt.test.ts `
  tests/modules/harness/main/model/target.test.ts `
  tests/modules/harness/worker/content/token.test.ts `
  tests/modules/harness/worker/model/buildAndInvoke.test.ts `
  tests/modules/harness/shared/messageStatus.test.ts `
  --reporter=verbose
```

### 3. 动手练手：在 `practice/desk-study` 分支修绿以下缺陷
- **`DEFECT-H06a`**（P1）：`src/modules/harness/shared/content/history.ts` —— 损坏 JSON 或 `system` 行产生的 `null` 应在 `stripThinking` 之前过滤掉。（可对照上游 PR `#17`）
- **`DEFECT-H06b`**（P2）：`src/modules/harness/shared/content/history.ts` —— 按条数/字符裁剪切断前置 `assistant(toolCall)` 后，需清理残留的孤立 `toolResult`（否则大模型 API 会直接报协议错误）。
- **`DEFECT-H09`**（P2）：`src/modules/harness/worker/model/build.ts#L70` —— IPv6 本地地址 `http://[::1]:11434` 解析出的 `hostname` 带方括号，导致未自动补 `'not-required'`。

### 4. 自测思考题
1. 为什么 **孤立 `toolResult`** 比普通多余历史消息更致命？它和 OpenAI / Anthropic Messages API 的哪条协议约束冲突？
   - *思考方向*：模型要求每个 `tool` 角色消息前必须有配对 `tool_call_id` 的 `assistant` 调用消息。
2. 为什么估算上下文 token（`token.ts`）要区分 CJK（1 token/字）与非 CJK（4 字符/token），并且忽略图片 base64 长度？
   - *思考方向*：中文与英文的 BPE 分词密度差异大；图片计费按视觉分辨率 tile 计算而非 base64 字符串长度。

---

## 四、第 2 关（60 min）：工具装配、沙箱隔离与人机协同审批（HITL）

### 1. 架构不变量与类比
- **类比**：Spring Security 方法级鉴权 + 跨进程 `CompletableFuture` 挂起/唤醒。
- **核心不变量**：
  - **路径规范化 (`pathGuard.ts`)**：`canonicalize` 解析符号链接与未创建祖先目录；`isWithinRoot` 防止兄弟前缀（如 `/repo` vs `/repo-evil`）与 `..` 穿越。
  - **沙箱策略 (`sandbox.ts`)**：全局读；`read-only` 优先于信任域；敏感路径硬拦截；同一次调用涉及多个越界路径时**合并去重，只弹一次审批**。
  - **Shell 静态分析 (`shellPolicy.ts`)**：危险命令规则拦截；仅识别写入用途的静态路径（忽略只读/heredoc/URL/变量）。
  - **工具注册表 (`toolkit.ts` / `registry.ts` / `assemble.ts`)**：统一做开关与权限过滤、`raceAbort` 终止竞速与 `clipToolResult` 截断。
  - **双端 HITL (`hitl.ts` ↔ `interaction.ts` + `ask_user`)**：`requestId` 严格配对防悬挂；无人值守模式（`schedule` / `bot`）由主进程自动结算 `autonomous`。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/common/main/utils/pathGuard.test.ts `
  tests/modules/harness/worker/runtime/sandbox.test.ts `
  tests/modules/harness/worker/tool/shellPolicy.test.ts `
  tests/modules/harness/worker/tool/fsTools.test.ts `
  tests/modules/harness/worker/tool/toolkitAndRegistry.test.ts `
  tests/modules/harness/main/session/statusAndInteraction.test.ts `
  tests/modules/harness/worker/tool/askUserTool.test.ts `
  --reporter=verbose
```

### 3. 动手练手：修绿 3 个安全与工具坑点
- **`DEFECT-H08a`**（P1）：`src/modules/harness/worker/tool/fsWrite.ts` —— 替换文本包含 `$$` / `$&` 时会被 `String.prototype.replace` 损坏。
- **`DEFECT-H05b`**（P1）：`src/modules/harness/worker/runtime/sandbox.ts#L73-L75` —— Windows 上 `resolve('/tmp')` 会放行整个盘根目录 `\tmp` 免审写入。
- **`DEFECT-H01b`**（P1）：`src/modules/harness/worker/tool/shellPolicy.ts#L311` —— `echo hi > ..\outside.txt` 的反斜杠相对路径逃逸了检查。

### 4. 自测思考题
1. 在 `hitl.ts` ↔ `interaction.ts` 的双端配对里，如果用户在审批框弹出期间直接点击「停止生成」或关闭会话，应该如何避免 Worker 的 `await requestApproval()` 永久挂死？
   - *思考方向*：查阅 `cancelInteractionsOf` 与 `cancelAllInteractions` 怎么给挂起的 Promise settle 出 `{ status: 'declined' }`，并留意 `DEFECT-H07` 导致的会话状态回闪。
2. 静态分析 `shellPolicy.ts` 在 Windows 下连踩了 `H01a / H01b / H01c / H03` 四个洞——这说明“靠正则拦截 Shell 越界”在工程上的固有局限是什么？如果让你重新设计，第一道防线应该放在哪里？
   - *思考方向*：OS 级沙箱（容器 / Restricted Token / AppContainer / Seatbelt）+ 默认白名单而非黑名单。

---

## 五、第 3 关（60 min）：Agent 推理循环、续写重试与 MCP/Skill 装配

### 1. 架构不变量与类比
- **类比**：带退避的重试状态机 + `CompletableFuture.anyOf` 超时预算降级。
- **核心不变量**：
  - **运行时缓存 (`worker/session/runtime.ts`)**：按配置指纹复用/重建 Agent；`activeAgents` 与缓存解耦；`abortedSessions` 覆盖冷启动竞态（还没建完就被中止）。
  - **推理循环 (`worker/loop/index.ts` + `message.ts`)**：最多 5 次连续重试；遇到 `stopReason === 'length'` 清零重试计数并自动续写；图片仅随首轮发送，避免后续轮次重复消耗视觉 token。
  - **MCP 装配预算 (`worker/mcp/runtime.ts`)**：2000ms 装配预算不阻塞首字输出（超时后通过 `late` Promise 延后接入），且单服务故障隔离。
  - **工具命名防冲突 (`worker/mcp/naming.ts`)**：统一 `mcp_{server}_{tool}` 且长度 ≤ 64 字符防模型报错。
  - **Skill 工具 (`worker/skill/tool.ts`)**：无技能时不装配工具；按 `name/id` 忽略大小写匹配；防目录穿越、软链与二进制文件读取。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/harness/worker/session/runtime.test.ts `
  tests/modules/harness/worker/loop/loopAndMessage.test.ts `
  tests/modules/harness/worker/mcp/runtimeAndMainBridge.test.ts `
  tests/modules/harness/worker/skill/skillTool.test.ts `
  tests/modules/harness/worker/mcp/namingAndConvert.test.ts `
  --reporter=verbose
```

### 3. 动手练手：修绿 3 个经典异步状态机缺陷
- **`DEFECT-H12`**（P1）：`src/modules/harness/worker/session/runtime.ts#L25-L37` —— 缓存的 `runtime` Promise 首次 reject 后未自动驱逐，导致同一会话永久瘫痪。
- **`DEFECT-H13a`**（P1）：`src/modules/harness/worker/loop/index.ts#L387-L389` —— 首轮带 `knowledgeContext` 入栈后重试，`hasUserText` 严格比对原始 `text` 返回 `false`，导致 RAG 与图片被重复注入。
- **`DEFECT-H13b`**（P1）：`src/modules/harness/worker/loop/index.ts#L326-L333` —— `lastAssistant(agent)` 扫描未限定 `>= start`，可能把上一轮的 `stop` 误判为本轮已完成。

### 4. 自测思考题
1. 为什么 `worker/mcp/runtime.ts` 要设计 `2000ms 预算 + late Promise`，而不是用 `Promise.all` 等所有 MCP Server 都连接成功再发首字？
   - *思考方向*：区分“硬依赖”与“软增强”；防止一个挂死的第三方 `npx` MCP 服务拖垮整个对话首字延迟（TTFT）。
2. 如果让你把 `DEFECT-H13a` 的“按文本比对判断是否已入上下文”改成更健壮的设计，你会用什么状态来追踪？
   - *思考方向*：显式布尔标记 / 本轮起始消息下标 `start`，而不是对可变拼装字符串做反查。

---

## 六、第 4 关（60 min）：Main ↔ Worker 跨进程编排、Turn 生命周期与记忆摘要

### 1. 架构不变量与类比
- **类比**：控制面（Main，持有 DB / IPC / UI 状态）与计算面（Worker，无状态运行 Pi Agent Loop）分离。
- **核心不变量**：
  - **进程托管 (`main/runtime/host.ts`)**：懒启动与异常退出重拉；同一会话单轮互斥，变更配置时延后 `evict`（不能中断正在跑的轮次）；`disposeRuntime` 优雅关闭。
  - **Turn 编排 (`main/loop/turn.ts`)**：先做 RAG 预检索附着 `stepNo=1` → 3s 草稿节流落库 → 多模态附件与指纹核验 → 调用 Worker → 结算落库并触发压缩/记忆。
  - **摘要与长期记忆 (`main/session/summary.ts` + `main/memory/trigger.ts`)**：压缩三阈值与并发去重；记忆 5 分钟保鲜期与跨会话转录过滤；生成失败必须保留旧值。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/harness/main/runtime/host.test.ts `
  tests/modules/harness/main/loop/turn.test.ts `
  tests/modules/harness/main/session/summaryAndMemoryMain.test.ts `
  tests/modules/harness/worker/session/summaryAndMemoryWorker.test.ts `
  --reporter=verbose
```

### 3. 动手练手：复盘本仓库最具代表性的 P0 缺陷
- **`DEFECT-H14`**（**P0**）：`src/modules/harness/main/loop/turn.ts#L486-L488` —— 把新插入的用户消息 `turnId` 传进 `Math.max(summary.lastMessageId, turnId)` 作为 `WHERE id > afterId` 的下界，**直接把多轮会话全部历史上下文清零**。（可对照上游 Issue `#21` / PR `#18`）
- **`DEFECT-H16`**（P1）：`src/modules/harness/main/loop/turn.ts#L567-L576` —— `abortTurn` 之后若 Worker 仍返回 `{ ok: true }`，`runTurn` 在 `finally` 改为 `aborted` 前仍会先落 `completed` 并误触发摘要/记忆。
- **`DEFECT-H18`**（P2）：`src/modules/harness/main/memory/trigger.ts#L183` —— `await` 模型生成记忆返回后未复核项目是否仍存在，导致写入孤儿记忆。

### 4. 自测思考题
1. 为什么在 `turn.ts` 里，“先插入本轮用户消息拿到 `turnId`，再查历史消息”这个顺序，叠加 `Math.max(summary.lastMessageId, turnId)` 会引发灾难性的全量失忆？画一下自增 ID 时间轴（`id = 1, 2, 3, 4, turnId = 5`）。
   - *思考方向*：区分“摘要水位 `summary.lastMessageId`”与“本轮新消息 ID `turnId`”的语义边界；前者是 `id > lastSummaryId`（排除已摘要旧消息），后者应是 `id < turnId`（排除本轮自身）。
2. 对比 `DEFECT-H16` 与 `DEFECT-H18`，总结一条跨 `await` 异步编程的通用防守准则。
   - *思考方向*：凡是在 `await` 之后准备写库或推进状态机，必须先重新校验取消令牌 / 当前实体最新状态（Double-Check after `await`）。

---

## 七、第 5 关（60 min）：Multi-Agent 自主编排——Bot 监督器与动态重规划

### 1. 架构不变量与类比
- **类比**：分布式工作流 / Saga 编排器 + 定时巡检状态机（Supervisor Pattern）。
- **核心不变量**：
  - **上下文隔离 (`bot/shared/contracts.ts` + `bot/main/prompt.ts`)**：Bot 只读已绑定项目的会话（上限 20），`toChatMessages` 隔离系统同步消息，单条消息保留事件上限 50。
  - **单轮决策与委派 (`decision.ts` + `turn.ts` + `worker/loop/chat.ts`)**：JSON 结构化决策，最多 5 轮工具循环；每步执行对应一个真实项目子会话，可复用同项目会话且正文 12k 截断。
  - **巡检状态机 (`supervisor.ts` + `taskService.ts`)**：周期性巡检 `pending / running` 任务，处理规划、委派、验收（`pass / retry / replan`）、阻塞提示（`waiting-confirm` 单次提醒）与超时失败。
  - **渲染层防乱序 (`bot/renderer/store.ts` + `BotTaskDock.vue`)**：`tasksSeq` 丢弃过期异步响应；后台任务汇总消息不干扰主对话流式态；终态任务闪烁 5s（5600ms 兜底定时器）后再退场。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/appCenter/apps/bot/shared/contractsAndPrompt.test.ts `
  tests/modules/appCenter/apps/bot/main/botServicesAndTasks.test.ts `
  tests/modules/appCenter/apps/bot/main/botTurnAndSupervisor.test.ts `
  tests/modules/appCenter/apps/bot/main/botDelegationMemoryAndStore.test.ts `
  tests/modules/appCenter/apps/bot/renderer/botComponents.test.ts `
  --reporter=verbose
```

### 3. 动手练手：复盘第 2 个 P0 缺陷与状态机竞态
- **`DEFECT-B01`**（**P0**）：`src/modules/appCenter/apps/bot/main/taskService.ts#L285-L295` —— `applyReplan` 重构 `mergedProgress` 时用 `.find(item => ... && keptPlan.some(...))` 而非按步骤号 `no` 一一映射，导致保留 ≥2 个成功步骤时进度与 `sessionId` 串写，甚至把同名新步骤直接标成 `'success'` 跳过执行。（可对照上游 Issue `#19` / PR `#20`）
- **`DEFECT-B04`**（P1）：`src/modules/appCenter/apps/bot/main/supervisor.ts#L273-L289` —— `await planTask(task)` 返回后未重新检查任务状态，已取消的任务会被 `initPlan` 复活为 `running`。
- **`DEFECT-B03`**（P1）：`src/modules/appCenter/apps/bot/main/supervisor.ts#L261-L271` —— 任务超时仅标 `failed`，未调用 `abortTurn(sessionId)` 中止仍在烧 token 的子会话。

### 4. 自测思考题
1. 如果你要给 `Bot` 的“动态重规划”设计不可变的数据契约，为什么应该给每个规划步骤分配稳定唯一标识（或严格按 `no` 索引），而不是按 `(projectId, title)` 模糊匹配？
   - *思考方向*：业务上允许同一项目先后执行两个同名步骤（如“重新跑单测”），标题不是主键。
2. `bot/renderer/store.ts` 里为什么专门用了一个自增 `tasksSeq`？去掉它会出什么问题？
   - *思考方向*：经典的前端异步竞态（旧请求晚于新请求返回时覆盖最新任务状态）。

---

## 八、第 6 关（50 min）：外延①——SQLite 持久化、指标投影、本地 RAG 与定时调度

### 1. 架构不变量与类比
- **类比**：CQRS 写事件+读指标投影 / Spring AI `VectorStore` + `TokenTextSplitter` / Quartz 7 段调度器。
- **核心不变量**：
  - **SQLite 自愈 (`common/main/db/index.ts`)**：`INCREMENTAL` / `WAL` 初始化与幂等种子；缺列/旧必填列/损坏库自动备份并重建，额外扩展列兼容不重建。
  - **会话与指标投影 (`sessionService.ts` + `metricsService.ts` + `eventService.ts`)**：增量聚合 token/步数指标，水位失配时自动全量重建；`developerMode` 关闭时仅剥离 `llm_data.request`，保留响应与工具结果。
  - **本地 RAG (`chunk.ts` + `embedding.ts` + `retrievalService.ts`)**：段落优先分片与 overlap；16 条分批嵌入与乱序 `index` 重排；`Float32` 余弦排序；`topK` 变更保留向量，嵌入/分片参数变更清空重算。
  - **定时调度 (`rule.ts` + `scheduleRuntime` + `taskJob.ts` + `scheduler.ts`)**：Quartz 7 段式转 `croner` 且**日/周取交集**；部分唯一索引幂等防重跑；休眠暂停/唤醒按水位只补最近一次错过；`keepAwake` 幂等。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/common/main/db/db.test.ts `
  tests/modules/chat/main/sessionService.test.ts `
  tests/modules/chat/main/metricsAndEventService.test.ts `
  tests/modules/plugin/knowledge/main/chunkAndEmbedding.test.ts `
  tests/modules/plugin/knowledge/main/knowledgeServices.test.ts `
  tests/modules/schedule/main/scheduleRuntime.test.ts `
  tests/modules/schedule/main/schedulerAndTaskJob.test.ts `
  --reporter=verbose
```

### 3. 动手练手
- **`DEFECT-C03`**（P1）：`src/modules/chat/main/sessionService.ts#L819-L826` —— 截断续写对应的 `'truncated'` 状态被误映射成 `'error'`，导致指标漏计且观测页误标红。
- **`DEFECT-S01`**（P1）：`src/modules/schedule/main/runner.ts#L97-L110` —— 只监听 `error` 事件而忽略 `aborted`，导致超时中止的定时任务被误结算为 `'success'`。
- **`DEFECT-K01`**（P2）：`src/modules/plugin/knowledge/main/embedding.ts#L104-L115` —— 未校验 `Number.isFinite`，接口返回 `null` 或字符串会静默写入 `NaN` 污染向量库。

### 4. 自测思考题
1. `metricsService.ts` 为什么同时维护“增量投影”和“水位失配自动全量重建”两套机制？在你的后端项目里还有哪些场景适合这种设计？
   - *思考方向*：性能（增量写 O(1)）与最终一致性自愈（防历史修补/异常中断后漂移）的经典权衡。
2. 为什么 `schedule/shared/rule.ts` 强调“日/周同时指定时取交集”，而传统 Unix Cron 取并集？
   - *思考方向*：如果用户配“每月 15 日且周一 09:00”，并集语义会变成每周一外加每月 15 日高频误触发。

---

## 九、第 7 关（50 min）：外延②——桌面安全边界、浏览器 Agent 与渲染层状态机

### 1. 架构不变量与类比
- **类比**：自定义静态文件网关（含 Range） / 服务端 XSS 消毒网关 / 浏览器自动化脚本 / 前端响应式状态一致性。
- **核心不变量**：
  - **特权协议与运行环境 (`platform/main/*`)**：`desk-file://` 校验根目录白名单并返回 `400/403/200/206/416`；`envService` 管理内置 Node shim 与 MCP 专用 PATH（优先系统 Node，避免额外 Dock 图标）。
  - **PTY 终端服务 (`terminalService.ts`)**：单会话 4 / 全局 16 上限、256KB 环形缓冲、草稿态转真实会话时 `reassignTerminals` 迁移归属。
  - **Markdown 渲染与消毒 (`MarkdownBlock/*`)**：因为开启了 `html: true`，所有输出必须经 DOMPurify 钩子做标签/属性/内联样式白名单；代码块交互使用事件委托并在流式重渲染后恢复状态。
  - **浏览器注入脚本与 Store (`browserScripts.ts` + `toolPanelAndBrowserStores.test.ts`)**：穿透开放 Shadow DOM 与同源 iframe、维护稳定 `e1/e2` 元素 `ref`、表单填写派发 `input+change`；`toolPanelStore` 与 `browserSessionStore` 持久化时剔除运行时字段。

### 2. 必跑单测

```powershell
npx vitest run `
  tests/modules/platform/main/platformServices.test.ts `
  tests/modules/platform/main/envOpenWithAndDiscover.test.ts `
  tests/modules/toolPanel/terminal/main/terminalService.test.ts `
  tests/modules/common/renderer/components/markdownAndClipboard.test.ts `
  tests/modules/toolPanel/browser/renderer/browserScripts.test.ts `
  tests/modules/toolPanel/toolPanel/renderer/toolPanelAndBrowserStores.test.ts `
  --reporter=verbose
```

### 3. 动手练手
- **`DEFECT-PF01`**（**P1**）：`src/modules/platform/main/envService.ts#L215-L221` —— `execVersion` 忽略 `execFile` 的 `error`，只要 `stderr` 有错误文字就误报 `{ ok: true }`。
- **`DEFECT-R06`**（**P1**）：`src/modules/common/renderer/components/MarkdownBlock/sanitize.ts#L67, L95` —— `<span class="katex" style="/*x*/position:fixed">spoof</span>` 利用 CSS 注释绕过 `UNSAFE_STYLE` 正则。
- **`DEFECT-R11`**（P2）：`src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts#L38-L55` —— 流式重渲染挂上第二个定时器后，旧定时器先删 `copyFeedback` 并因 `!oldButton.isConnected` 早退，导致新按钮永久卡死在「已复制」态。
- **`DEFECT-R12`**（P2）：`src/modules/toolPanel/browser/renderer/store.ts#L142-L149, L196-L198` —— `cleanup` 只删 `localStorage` 不删内存 `sessions.value`，后续修改任意会话触发深层 `watch` 会把已删会话重新复活落盘。

### 4. 自测思考题
1. 为什么本仓库的 `MarkdownBlock` 测试特意把环境从 `happy-dom` 换成了 `jsdom@29.1.1`？这对你平时评估“快 Mock vs 真实语义测试环境”有什么启发？
   - *思考方向*：安全消毒器（DOMPurify）强依赖标准 DOM 原型 getter 与实时 `NodeIterator`，用不兼容的仿真环境会得出“假绿”或失真结论。
2. 对比 `DEFECT-R06`（消毒正则绕过）与 `DEFECT-R07`（先消毒后归一导致 Windows `E:` 路径被剥离），为什么安全流水线的**处理顺序**和**解析器 vs 正则**同样关键？
   - *思考方向*：归一化/解码必须在安全检查前完成（避免 TOCTOU 或误杀合法输入），安全白名单应面向结构化解析结果而非脆弱正则。

---

## 十、通关检验与进阶建议

### 通关自检清单（能独立回答即算吃透）
- [ ] 能用 3 分钟画出「用户发一句话 → `ChatStore` → `IPC` → `runTurn` → `host` → `worker loop` → `SQLite` → 流式渲染」的完整数据流。
- [ ] 能在不查文档的情况下，说清 `sandbox.ts`、`shellPolicy.ts` 与 `hitl.ts` 各自防什么、各自在哪里失效。
- [ ] 能在 `practice/desk-study` 分支独立把 **第 1–5 关至少 5 条 `it.fails()` 改为绿灯 `it()`**，并通过 `npm test`。
- [ ] 能总结出 3 条自己以后写 Agent 后端或 Spring AI 应用时可以直接复用的设计原则（如：`Port` 隔离、跨 `await` 双重校验、事件驱动投影 + 失配重建）。

### 从练手升级为上游开源贡献
如果某关练手时你顺手把某个高价值缺陷修得很漂亮，想提 PR 给上游：
1. **不要**从 `practice/desk-study` 或 `docs/xxl-ai-desk-requirements` 直接提 PR（包含无关测试/文档）。
2. 从 `upstream/master` 新切纯净分支（如 `fix/desk-<module>-<issue>`），只带入最小生产代码改动 + 对应回归测试，按 `xuxueli/xxl-ai#10` 风格补充 `## 版本` 信息提交。

### 如何开始陪跑？
随时在对话里回复：**「开启第 1 关」**（或任意指定关卡），我会按本手册节奏带你读源码关键行、解释 Java/Spring 类比、陪你调试 `it.fails()` 并复核你的思考题答案。
