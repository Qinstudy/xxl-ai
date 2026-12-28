# XXL-AI-Desk 自举缺陷修复实战与省 Token 优化复盘

> **文档元信息与导读**
> - **实测与调研基准**：`xxl-ai-desk 2.1.1-SNAPSHOT`（commit `14a870dd`）；PR `#15 / #17 / #18 / #20 / #26` 对应修复均已进入上游 `2.1.1` 正式版（commit `ecad2666`），上游 Issue 核验基线已同步至 `2.1.2-SNAPSHOT`（commit `8494c031`）
> - **沉淀来源**：[Desktop App Feature Analysis](conversation://f15a7864-dba8-4b06-a6f7-d98067f6d7ad) · [Creating Clean Branch And Issue](conversation://65b8118e-c664-4915-98c6-1b5d009ab559)
> - **关联仓库资产**：[全模块单元测试指南与缺陷分析报告](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md) · [全景复盘汇总](./XXL-AI-Desk全景复盘_已确认_已探讨_已纠偏汇总.md) · [待办清单](./XXL-AI-Desk-2.1.1-SNAPSHOT-待办清单.md) · [架构设计文档](./XXL-AI-Desk架构设计文档.md)
> - **一句话核心结论（TL;DR）**：用 `xxl-ai-desk` 对本地 Git 源码仓库做「读码 → 总结/架构文档 → 功能开发 → 修复缺陷」属于核心甜点区，但不能在 `2.1.1-SNAPSHOT` 上“裸奔重度多轮使用”——必须在 **双 Worktree 物理隔离 + 宿主补丁前置（PR `#17` + `#18`）+ 专职精简 Agent/SKILL + 关闭自动长期记忆** 的纪律下运行，才能兼顾稳定闭环与低 Token 成本。

---

## 一、场景可行性评估、7 项诉求拆解与 5 大盲区

### 1.1 总体定性

- **天然契合点**：项目 `1:1` 绑定本地 Git 源码目录；三档权限沙箱（`read-only / workspace-write / full-access`）；右侧内置「文件树 + Git + 终端 PTY + 浏览器 + 会话观测」工作台；SKILL 支持按需懒加载；交付支持原生 Mermaid 图表与相对路径文件卡片。
- **三大现实制约（`2.1.1-SNAPSHOT` 基线）**：
  1. **阻塞性缺陷未合入前不可重度多轮**：台账锁定的 P0 `DEFECT-H14`（`turn.ts` 用 `Math.max(summary.lastMessageId, turnId)` 查 `WHERE id > afterId` 导致多轮历史全量清空）、P1 `DEFECT-H08a/b`（`edit` 遇 `$& / $$` 损坏代码）、Windows 下的 `DEFECT-H01a/b/c` 与 `DEFECT-H02`（`git commit -m "fix reboot"` 被误拦）必须先打补丁再投入实战。
  2. **缺少代码工程轻量只读探索工具**：文件与终端域仅含 `read / write / edit / bash`，无原生 `glob / grep`，导致 `read-only` 模式下连列目录和搜代码都无法完成。
  3. **默认机制存在多处隐形 Token 黑洞**：不加约束时会比预期多烧 2~4 倍费用。

### 1.2 7 项诉求现状、卡点与一一对应优化方案

| # | 诉求域 | `2.1.1-SNAPSHOT` 现状与核心卡点 | 一一对应后续优化思路 | 关键源码落位 |
|---|---|---|---|---|
| **1** | **源码读取与探索** | `read` 支持 `offset / limit` 按行读；无 `glob / grep`，搜代码全靠 `bash`（`read-only` 下禁用）；单次输出上限高达 `50,000` 字符 | ① 新增只读内置工具 `glob / grep`（默认忽略构建目录 + 条数限流）；<br>② `read` 增加缺省分页上限（如 250 行）并修 `DEFECT-H10`；<br>③ 动态大输出改为落盘溢写（Spill-to-Disk），上下文只返首尾预览 + 路径 | [fsRead.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsRead.ts)<br>[shell.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/shell.ts)<br>[toolkit.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/toolkit.ts) |
| **2** | **操作浏览器** | 聚合为 `browser_open / browser_read / browser_operate` 三工具，支持 `snapshot(ref) / screenshot / inspect`；默认读取 `50,000` 字符（上限 `80,000`）；`localhost:3000` 裸地址会被误拒（`DEFECT-BR01`） | ① 收紧 `BROWSER_READ_DEFAULT_CHARS` 至 `8,000~12,000`，`snapshot` 节点压至 `60~80`；<br>② 修复 `DEFECT-BR01` 与 `DEFECT-R08`；<br>③ 非多模态模型调用 `screenshot` 直接拦截提示改用 `snapshot / inspect` | [browser/tools.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/browser/tools.ts)<br>[browser/contracts.ts](../../xxl-ai-desk/src/modules/toolPanel/browser/shared/contracts.ts) |
| **3** | **Git 版本管理** | 右侧面板支持 `status / diff / stage / unstage / commit`（不含 branch / stash / reset / push）；Agent 走 `bash`，且 `shellPolicy.ts` **完全不拦 `git reset --hard / clean -fd / push --force`** | ① 在 `shellPolicy.ts` 补齐破坏性 Git 命令识别并强制转 HITL 审批；<br>② 修复 `DEFECT-H02`（剥离引号内文本防误拦）与 `DEFECT-H01a/b/c`；<br>③ Git 面板补齐轻量切分支/新建分支与单文件丢弃，修复 `DEFECT-G01` | [shellPolicy.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/shellPolicy.ts)<br>[gitService.ts](../../xxl-ai-desk/src/modules/toolPanel/git/main/gitService.ts) |
| **4** | **总结 / 架构文档** | 支持相对路径文件卡片与 Mermaid 图表；单会话吞全仓易爆窗 + `length` 截断；知识库绑即每轮强制预检索贴 `8,000` 字 | ① 作业层沉淀 3 套轻量 SKILL（建仓地图 `REPO_MAP` → 单模块剖析 → 汇总总架构）；<br>② 将每轮强制 RAG 演进为可选「预检索 / 按需 `search_knowledge` 工具」 | [turn.ts](../../xxl-ai-desk/src/modules/harness/main/loop/turn.ts)<br>`{dataDir}/skills/` |
| **5** | **长期记忆 & 摘要** | 项目级 `desk_memory`（2000 字，5 分钟刷新）+ 会话级 `summary`（2000 字、6 维，首轮必压）；二者插在 Prompt 第 2、3 段且复用主模型；记忆过滤掉 `toolCall / toolResult` | ① `PROMPT_SECTIONS` 中动态 `memory / summary` 后置至末尾保前缀缓存；<br>② 取消摘要首轮必压，放宽 `MEMORY_REFRESH_MS`；<br>③ 新增可选独立**辅助模型（Aux Model）**；<br>④ 软硬分离（软 1500 + 硬 3000 + `clipMarkdown` 整行回退）+ 旧 `toolResult` 折叠 | [prompt.ts](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts)<br>[main/session/summary.ts](../../xxl-ai-desk/src/modules/harness/main/session/summary.ts)<br>[trigger.ts](../../xxl-ai-desk/src/modules/harness/main/memory/trigger.ts)<br>[history.ts](../../xxl-ai-desk/src/modules/harness/shared/content/history.ts) |
| **6** | **稳定的执行步骤** | 三条路：SKILL 懒加载 SOP、Bot 总控任务流（每步多出 `plan / review / summarize` 多次调用且 `autonomous` 出错易空转）、预留未实现的 `runMode='goal'` | ① `loop/index.ts` 增加单轮最大工具步数熔断（如 20~25 步暂停询问）；<br>② 落地轻量单会话 `runMode='goal'` Checklist；<br>③ 若用 Bot，合入 `DEFECT-B01/B03/B04` 并配便宜辅助模型 | [loop/index.ts](../../xxl-ai-desk/src/modules/harness/worker/loop/index.ts)<br>[shared/session.ts](../../xxl-ai-desk/src/modules/harness/shared/session.ts) |
| **7** | **开发功能 & 修缺陷** | `read + edit + write + bash` + Git diff + 终端/浏览器闭环完整；但无 LSP、提示词缺 OS/Shell 信息、Windows CRLF `edit` 易失败、双语工具描述冗余 | ① 系统提示词注入 2 行 `OS / Shell / Project Root`；<br>② `describe(zh, en)` 改为按 `language` 单语种下发；<br>③ `fsWrite.ts` 补齐 CRLF/LF 自适应局部匹配（方案 C）与匹配失败上下文提示 | [fsWrite.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts)<br>[toolkit.ts](../../xxl-ai-desk/src/modules/harness/worker/tool/toolkit.ts)<br>[prompt.ts](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts) |

### 1.3 容易忽略的 5 个全盘盲区

1. **隐私与凭据边界（只读不拦敏感文件）**：Desk 沙箱策略是「读取全局放行，仅写入/命令审批」。若仓库目录混入 `.env`、`application-local.yml`、`*.pem` 等凭据，云端模型模式下 `read / bash` 可无弹窗读取外发。敏感仓库务必先隔离凭据或改用本地/内网模型。
2. **本地构建与测试环境是修 Bug 的生死线**：读代码写文档不挑环境，但开发与修缺陷高度依赖编译报错和单测反馈。务必由人先把最小 `build / type-check / test` 跑绿再交接给 Desk，否则 AI 会消耗大量 Token 排查环境问题。
3. **文档 / 记忆与代码演进之间的“事实源漂移”**：架构文档和 `desk_memory` 是静态快照。代码变更后不顺手更新地图文档，过期记忆被注入 System Prompt 后会反向诱导 AI 编造已删除的类和接口。
4. **开发者模式常开导致 SQLite 体积飙升**：开发者模式开启期间，每一步完整请求 JSON（`llm_data.request`）都会落盘。长代码会话跑几天库文件易膨胀数百 MB——仅在观测/排查 Token 时开启，平时保持关闭（关闭时 `eventService` 会自动清空历史请求体）。
5. **模型“注意力退化”远早于“上下文窗口上限”**：即便窗口标称 128K~1M，塞入 50K 以上杂乱源码与日志后定位精度会断崖下跌，引发改错、重读、返工。**省 Token 与高准确率本质是同一件事：主动把单次上下文压在 `< 30K` 甜点区。**

---

## 二、「省 Token」全链路诊断：5 大隐形消耗黑洞与零代码省钱铁律

### 2.1 源码级 5 大隐形 Token 黑洞

1. **黑洞 ①：动态 `memory / summary` 放在 System Prompt 前部，导致 Prompt Cache 雪崩**
   - [prompt.ts](../../xxl-ai-desk/src/modules/harness/main/content/prompt.ts) 的 `PROMPT_SECTIONS` 顺序为 `instruction → memory → summary → skill → mcp → resourcePermission → toolUsage → fileDelivery → interaction`。
   - 一旦 `memory` 或 `summary` 更新，不仅改变 `runtimeFingerprint` 触发重建 Agent，而且位于前缀第 2、3 段，导致后面 6 个静态段落、工具清单与全部历史消息在供应商 Prefix Cache 中**整段失效**，从缓存折扣价瞬间回退为全价 `input`。
2. **黑洞 ②：摘要“首轮必触发” + 记忆“5 分钟高频重刷” + 无便宜辅助模型**
   - `main/session/summary.ts#shouldCompress` 存在 `if (!summary.trim()) return true`——第 1 轮对话刚结束就拉取最高 `60,000` 字符转录生成摘要，紧接着第 2 轮立刻打穿刚建立的前缀缓存。
   - `plugin/memory/shared/contracts.ts` 定义 `MEMORY_REFRESH_MS = 5 * 60 * 1000`，密集编码期每隔 5 分钟重刷一次全项目对话（最高 `60,000` 字符）。
   - 两者均通过 `resolveFallbackTarget` 复用会话主模型；若主模型是昂贵强推理模型，后台压缩也在按高配价狂烧。
3. **黑洞 ③：旧 `toolResult` 不折叠，且 `keepAll=true` 绕过 `120K` 字符上限**
   - 读源码场景中 80% 以上上下文是历史 `read / bash / browser_read` 返回的大段文本。
   - `harness/shared/content/history.ts` 只剔除 `thinking`，原样保留所有历史 `toolResult`；且第 2 轮起有摘要时 `keepAll = true` 会跳过 `HISTORY_MAX_MESSAGES = 50` 与 `HISTORY_MAX_CHARS = 120_000` 裁剪，单轮连调 20 步内部也不会触发压缩。
4. **黑洞 ④：中英双语工具描述 + 无条件全量工具/知识库**
   - `toolkit.ts#describe(zh, en)` 把中英文两份描述同时拼进工具定义，每步都为冗余语种付费。
   - Agent 只要绑定知识库，每轮提问前都会强制检索并注入最多 `8,000` 字符，哪怕只是追问“改第 12 行缩进”。
5. **黑洞 ⑤：Windows 环境下命令语法试错空转**
   - `bash` 在 Windows 默认走 `cmd.exe`，而系统提示词未声明 OS 与 Shell 类型，模型开箱易先发 Linux 专属命令（`grep / sed / head / ls -la`）报错重试 2~3 步，每步都在全上下文重复计费。

### 2.2 零改代码立省 50%~70% Token 的 7 条黄金法则

1. **拆分 3 个专职 Agent，按需挂载工具与知识库**：架构调研 Agent（仅 `fileTerminal`）、开发修复 Agent（`fileTerminal + interaction` + SOP SKILL）、联调验收 Agent（按需开 `browser`，约束 `max_chars <= 8000`、少用 `screenshot`）。
2. **用仓库文档替代高频自动长期记忆**：密集读码/改 Bug 期间关闭全局 `memoryEnabled`，以手写 300~500 字稳定偏好与仓库 `docs/00-repo-map.md` 作为单一事实源（SSOT）。
3. **Agent 指令写入“防刷屏 4 条铁律”**：搜索排除 `.git / node_modules / target / dist / lock` 并限行；大文件 `read` 必带 `offset + limit`（单次 ≤ 150~200 行）；构建/测试只取报错尾部 60 行；禁破坏性 Git 命令。
4. **短会话 + 分治落盘**：一个子目标一个短会话（3~6 轮），产物落盘，下一个子目标开新会话只读产物文档切入，上下文常驻 `< 30K`。
5. **模型分层与推理强度调档**：目录梳理与常规单行修复使用支持 Prompt Cache 的快模型 + `reasoningLevel = default/low`；复杂架构权衡与跨文件竞态才升档。
6. **慎用全仓强制 RAG**：精准修 Bug 时不要把大文档库默认绑在修复 Agent 上，改用按需 `read` 定位文件。
7. **定期用「会话观测」体检**：关注 `cacheRead / (input + cacheRead)` 命中率以及 `system / tool / message` 分项占比，定位耗钱大户后关闭开发者模式。

### 2.3 推荐的 4 阶段实战流水线

```mermaid
flowchart LR
    P0["Phase 0: 环境准备\nclone + 建分支 + 跑绿 build\n关闭自动长期记忆"] --> P1["Phase 1: 廉价建图\n短会话 1 (快模型)\n输出 00-repo-map.md"]
    P1 --> P2["Phase 2: 分模块深读\n短会话 2..N (定向 read)\n汇总总架构与 Mermaid"]
    P2 --> P3["Phase 3: 开发 / 修缺陷\n读地图定位 -> 最小方案确认\n改码 + 定向验证 -> 人工审 diff"]
    P3 -. "结构变更同步更新" .-> P1
```

---

## 三、双 Worktree 自举缺陷修复操作手册（方案 B 完整复现指南）

### 3.1 方案 A vs 方案 B 选型对照

核查仓库分支后发现一个关键事实：**`master` 上没有任何 `xxl-ai-desk/tests/`、`vitest.config.ts`、`npm test` 或 `package-lock.json`**；而 `docs/xxl-ai-desk-requirements` 研究分支上拥有全套 65 套单测、71 个 `it.fails()` 锁定用例与缺陷报告。

| 维度 | 方案 A：基于研究分支开 Worktree | 方案 B：基于 `master` 开 Worktree（本次采用） |
|---|---|---|
| **起点分支** | `docs/xxl-ai-desk-requirements` | `master`（纯净上游基线） |
| **自动化验收** | 现成 71 条 `it.fails()`，红变绿即验收 | 无 `vitest`，依赖 `type-check` + 一次性 `node -e` + 人工肉眼/diff 验收 |
| **上游 PR 纯净度** | 自带文档与测试提交，提上游 PR 需再 `cherry-pick` | **天然纯净**，人工审核 `git commit` 后即可直提上游 PR |
| **最适合考察** | 工程闭环与自动化测试执行力 | **零提示盲测读码定位智商 + 冷启动省 Token 纪律** |

### 3.2 三目录物理隔离架构

> **核心原则**：宿主是「手术刀」，靶子是「病人」，主研究仓全程不动——**永远不要在靶子目录里起宿主改自己，也不要去改宿主目录里的代码**。

```mermaid
flowchart TD
    Host["<host-worktree>\n分支: host/desk-pr17-18\n(master + PR #17 + PR #18)\n角色: 宿主客户端，只用来 npm start"] -->|"读取项目配置与 SQLite"| Data["%APPDATA%\\xxl-ai-desk\n默认数据目录\n(memoryEnabled=false, 挂 SKILL 与 Agent)"]
    Host -->|"Desk 会话绑定的项目根目录"| Target["<target-worktree>\n分支: fix/desk-blind-test\n(纯 master)\n角色: 靶子仓库，Agent 只读改这里"]
    Main["主研究仓\n分支: docs/xxl-ai-desk-requirements\n角色: 保留单测与文档资产，全程不动"]
```

| 目录占位 | 分支 | 角色 | 为什么必须物理隔离 |
|---|---|---|---|
| `<host-worktree>`（如 `E:\code\desk-host-patched`） | `host/desk-pr17-18` | **修复版宿主（手术刀）** | 合入 PR `#17`（`edit` `$&/$$` 与历史裁剪修复）+ PR `#18`（`DEFECT-H14` 多轮不失忆修复），保障宿主自己稳定工作 |
| `<target-worktree>`（如 `E:\code\desk-pr-wt`） | `fix/desk-blind-test` | **纯净靶子（待修源码）** | 基于纯 `master`，无研究文档/PR 补丁污染；修完审 diff 直接提交即可产纯净上游 PR |
| `<main-repo>` | `docs/xxl-ai-desk-requirements` | **主研究仓库** | 隔离实验改动与日常文档/测试资产，避免 Agent 误切分支或冲突 |

### 3.3 环境搭建与 Windows `node-pty` `MSB8040` 绕过命令

在主研究仓根目录的 PowerShell 中执行：

```powershell
# 1. 创建靶子 worktree（基于纯 master）并验证 type-check
git worktree add <target-worktree> -b fix/desk-blind-test master
Push-Location <target-worktree>\xxl-ai-desk
npm install          # master 无 package-lock.json，不能用 npm ci
npm run type-check   # 确认 tsc + vue-tsc 均 exit 0
Pop-Location
```

> **Windows 实测坑点（`postinstall` 报 `MSB8040`）**：`npm install` 会触发 `electron-builder install-app-deps` 从源码重编 `node-pty`，若本机 VS Build Tools 未装 Spectre 缓解库会报 `error MSB8040`。但 `node-pty` 已自带 `prebuilds\win32-x64\*.node`，无需源码重编！搭建**修复版宿主**时按下面 4 步绕过，实测稳定秒通：

```powershell
# 2. 创建修复版宿主 worktree，合入 PR #17 (b75e35a0) 与 PR #18 (d60f9a7a)
git worktree add <host-worktree> -b host/desk-pr17-18 master
git -C <host-worktree> cherry-pick b75e35a0 d60f9a7a

# 3. 绕过 node-pty 源码重编，单独重建 better-sqlite3 并完整构建
Push-Location <host-worktree>\xxl-ai-desk
npm install --ignore-scripts
cmd.exe /d /s /c ".\node_modules\.bin\install-electron.cmd"
cmd.exe /d /s /c ".\node_modules\.bin\electron-rebuild.cmd -v 45.8.2 --only better-sqlite3 --force"
npm run build
Pop-Location

# 4. 校验宿主构建产物已消除 DEFECT-H14（预期输出 False）
Select-String -Path "<host-worktree>\xxl-ai-desk\out\main\index.js" -Pattern 'Math\.max\([^)]*lastMessageId' -Quiet

# 5. 先关闭任何其它 Desk 窗口释放单实例锁，再启动修复版宿主
cd <host-worktree>\xxl-ai-desk
npm start
```

### 3.4 Desk 宿主客户端配置清单

启动前/后核对以下 4 项（数据均落在默认数据目录 `%APPDATA%\xxl-ai-desk`，注意检查是否存在历史遗留的 `xxl-ai-desk-config.json` 指向旧测试目录）：

1. **长期记忆**：在设置中关闭 `memoryEnabled`（`false`），避免每 5 分钟刷缓存与消耗后台 Token；
2. **绑定项目**：新增项目指向 `<target-worktree>` **仓库根目录**（而非子目录 `xxl-ai-desk/`），让 Agent 可按需读取根 `AGENTS.md` 与 `.agents/skills/xxl-ai-desk/SKILL.md`，且执行命令不触发越界审批；
3. **专职 Agent「`Desk 缺陷修复`」**：头像 `coder`；挂载 `desk-bugfix-sop` 技能；内置工具仅开 **`fileTerminal` + `interaction`**，**关闭 `browser`**、不挂 MCP、不挂知识库；
4. **单实例锁纪律**：严禁让 Agent 在靶子目录执行 `npm run dev` 或起第二个 Electron 窗口。

### 3.5 可直接复用的模板全文

#### （1）专职 Agent 系统指令（「`Desk 缺陷修复`」，740 字符精简版）

```markdown
你是专注 XXL-AI-Desk（Electron + Vue3 + TypeScript）的缺陷修复工程师，目标是在纯净上游分支交付最小可行修复。

## 运行环境（必读）
- 操作系统：Windows（`bash` 默认为 cmd.exe，禁止使用 Linux 专属命令如 `grep`/`sed`/`head`/`awk`/`ls -la`，搜索请用 `findstr` 或 `node -e` / `git grep`）。
- 桌面端目录在 `xxl-ai-desk/`，所有 npm 命令加 `--prefix xxl-ai-desk`（`master` 无 vitest，严禁安装新依赖或修改 `package.json` / `package-lock.json`）。

## 省 Token 与安全纪律
1. 禁止扫全仓：先按用户线索用 `git grep -n` 精准定位，再用 `read(path, offset, limit)` 分片读取（单次 `limit <= 150` 行）。
2. 命令输出控制：所有 `bash` 输出限制在 60 行内，严禁输出大段构建成功日志。
3. 严禁执行破坏性或写历史 Git 命令（`reset --hard`、`clean`、`checkout --`、`commit`、`merge`、`push`），只允许只读 `git status / diff / grep`，分支与提交由人工接管。
4. 严禁启动 `npm run dev` / Electron 窗口（避免触发宿主单实例锁）。
5. 严格最小变更：不顺手重构无关代码，修改前先给 5 行内方案摘要（改哪几个文件、改什么、如何验证），等用户确认后再动手。
```

#### （2）配套技能 `%APPDATA%\xxl-ai-desk\skills\desk-bugfix-sop\SKILL.md`

```markdown
---
name: desk-bugfix-sop
description: XXL-AI-Desk 上游 master 分支最小缺陷修复四步闭环 SOP（Windows 环境、省 Token、零依赖污染）。
version: 1.0.0
---

# XXL-AI-Desk 纯净分支缺陷修复 SOP

## Step 1：精准定位（最多 3 次工具调用）
- 先用 `git grep -n` 在 `xxl-ai-desk/src` 定位符号与行号，禁止全目录遍历。
- 用 `read(path, offset, limit)` 仅读取目标函数前后 60~120 行。
- 若涉及架构约束或 i18n，仅按需读取 `.agents/skills/xxl-ai-desk/SKILL.md` 对应章节，勿整篇通读。

## Step 2：给出最小方案并停顿确认
向用户输出简短方案（不超过 8 行）：
- 根因（文件路径 + 行号 + 一句话原因）
- 最小改动点（严格限定目标文件；若新增用户可见文案，需 `zh.json` / `en.json` 成对同步）
- 回归风险与验证方式
得到用户“继续/可以”后再进入 Step 3。

## Step 3：最小改动与零污染验证
- 使用 `edit` 做精确最小修改，保持中文注释与仓库原有代码风格。
- 执行类型检查：`npm --prefix xxl-ai-desk run type-check`（若有错只看报错行并修复）。
- 如为纯函数/独立逻辑，可用一次性 `node -e` 验证修复前后的边界输入输出，严禁留存临时脚本或修改 `package.json`。
- 禁止执行 `git commit / merge / checkout`，改动留在工作区供人工在 Git 面板审核。

## Step 4：精炼交付报告
回复末尾固定输出 4 项：
1. 修改文件列表（项目相对路径）
2. 核心改动说明（≤3 条）
3. `type-check` / 边界验证结果
4. 建议提交信息（如 `fix(desk): ...`）
```

### 3.6 肉眼直观对比的盲测题库推荐表

相比底层工具函数（如 `browser_open` 协议判断或 `envService` 错误返回），下列缺陷修复前后**在界面上肉眼立即可见**：

| 优先级 | 缺陷编号 | 核心文件 | 修复前现象 | 修复后现象 |
|---|---|---|---|---|
| **首测推荐** | **`DEFECT-R05`** | `MarkdownBlock/useCodeBlock.ts` | 代码块复制按钮点边缘/文字能复制，精准点中 SVG 图标线条毫无反应 | 点复制按钮任意像素（含 SVG 图标）立刻变「已复制」 |
| **同文件配对** | **`DEFECT-R11`** | `MarkdownBlock/useCodeBlock.ts` | 流式重渲染期间点击复制，新按钮永久卡死在「已复制」无法恢复 | 到期正常恢复为「复制」态 |
| **状态直观** | **`DEFECT-C01`** | `chat/main/metricsService.ts` | 清空会话全部消息后，底部状态条上下文 Token 占用仍残留旧数字 | 清空消息后上下文占用立刻归零为 `0` |
| **视觉直观** | **`DEFECT-R10`** | `MarkdownBlock/useMermaid.ts` | 浅色启动后切深色主题，新生成 Mermaid 图仍是刺眼白底浅色配色 | 切深/浅色主题后，新渲染图立即自适应当前主题 |
| **功能直观（P1）** | **`DEFECT-R03`** | `renderer/utils/localFileUrl.ts` | Windows 上点助手交付的文件卡片「预览 / 下载」因 `/E:/...` 错拼成 `E:\E:\...` 报错 | 预览正常调用系统默认应用打开、下载正常弹出另存为 |

---

## 四、`DEFECT-R05` 实战盲测全复盘（真实观测账单与排坑实录）

### 4.1 半盲测首轮话术（故意隐去文件名、行号与改法）

```text
请先调用 read_skill 读取 desk-bugfix-sop，再严格按 SOP 排查并修复一个桌面端界面缺陷：

【现象】
聊天区 Markdown 代码块右上角的「复制」按钮，鼠标点在按钮里的文字上可以正常复制，但只要点在按钮左侧的 SVG 小图标上，点击就完全没有反应、不会复制，控制台也没有报错。

【要求】
1. 本轮只执行 Step 1~2：精准定位根因并给出最小修复方案，先停下来等我确认，不要直接修改文件。
2. 注意核查同区域（代码块工具栏其它带图标的按钮）是否存在同类问题。
```

第 2 轮放行话术：`方案可行，请按 Step 3~4 执行最小修复并完成验证。`

### 4.2 两轮执行实况与 Diff

- **第 1 轮（58.7s / 7 步）**：
  - Step 1 自动调用 `read_skill(desk-bugfix-sop)`（`4ms`）；
  - Step 2 连续 2 次 `git grep -n -i`（`513ms` / `277ms`）定向定位（未扫全仓、未发 Linux 专属命令报错）；
  - 精准命中 `useCodeBlock.ts#L147`：`onCodeBlockClick` 使用 `target instanceof HTMLElement`，点击 SVG 图标时 `event.target` 为 `SVGPathElement`（继承 `Element` 而非 `HTMLElement`），直接 `return false` 静默吞掉点击；
  - 主动核查同区域 `useMarkdown.ts#L98-103`，确认 `.code-expand` / `.code-wrap` 当前为纯文字但共用同一委托入口，改为 `Element` 可一次覆盖未来图标扩展；
  - 严格停在 Step 2 等待确认，未提前修改任何文件。
- **第 2 轮（12 步，验证 PR `#18` 多轮不失忆生效）**：
  - 直接承接第 1 轮结论，交付 1 行纯净 Diff（未触碰无关文件、未改 `package.json`）：

```diff
diff --git a/xxl-ai-desk/src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts b/xxl-ai-desk/src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts
index 5f674bbb..3a6bf2bf 100644
--- a/xxl-ai-desk/src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts
+++ b/xxl-ai-desk/src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts
@@ -143,8 +143,9 @@ function applyWrapped(block: HTMLElement, code: string): void {
  * 代码块点击委托：命中复制/换行/展开按钮时执行并返回 true，交由调用方跳过后继处理。
  */
 export function onCodeBlockClick(event: MouseEvent): boolean {
+  /* 命中目标可能是 SVG 元素（如复制按钮图标），须用 Element 而非 HTMLElement 判断 */
   const target = event.target
-  if (!(target instanceof HTMLElement)) {
+  if (!(target instanceof Element)) {
     return false
   }
   const copyButton = target.closest('.code-copy') as HTMLElement | null
```

- **真实捕获到的 2 处 Windows 工具摩擦（直接反哺 P1-3 与 P2-2 优化）**：
  1. **CRLF vs LF 编辑失败**：首次调用 `edit` 传多行 `old_string` 报错（原文件 `195 CRLF / 0 LF`，工具入参为 LF）；Agent 被迫改为两次单行替换，并将新增行产生的 1 处 LF 刷回 `196 CRLF / 0 LF-only`；
  2. **Windows `cmd` 链式重定向失败**：首次 `npm --prefix xxl-ai-desk run type-check > "%TEMP%\xxl-tc.log" 2>&1 && ...` 无输出失败退出，随后改用 `node` 的 `child_process.execSync` 执行并截取错误行，拿到 `TYPECHECK_OK` 与 `node -e` 边界模拟验证通过。

### 4.3 Session 2 真实 Token 与耗时观测账单（来自 SQLite 实测）

- **会话配置**：`glm-5.3-flash`，`reasoningLevel = high`，`memoryEnabled = false`，挂载 `desk-bugfix-sop`
- **汇总指标**：

| 指标 | 实测数值 | 说明 / 优化洞察 |
|---|---|---|
| **轮次 / 模型步数** | `2 轮 / 19 步`（第 1 轮 7 步 + 第 2 轮 12 步） | 多轮上下文连贯（PR `#18` 生效）；第 2 轮多出约 3~4 步耗在 CRLF `edit` 重试与 `cmd` 命令切换 |
| **总模型耗时 / 工具耗时** | `244,870 ms` / `101,105 ms` | 工具耗时主要来自两次 `type-check` / 探测命令（`60,060 ms` + `36,656 ms`） |
| **输入 Token（未缓存 / 缓存命中）** | `73,935` / **`109,120`** | **约 59.6% 输入命中 Prompt Cache**（关闭自动记忆 + 固定前置系统提示词功不可没） |
| **输出 Token（正文 + 思考）** | `12,713`（其中 **`reasoningTokens = 9,656`**） | **思考占总输出的 76%**；简单单行修复若降到 `reasoningLevel = low` 可砍掉半数以上耗时与输出 |
| **总计 Token** | `195,768` | — |
| **峰值上下文** | **`17,533` / `1,000,000`** | 分项：`system = 841` + `tool = 1,382` + `message = 15,310`，稳稳控制在 `< 30K` 甜点区 |
| **单步思考极差** | `msg 8 step 4`：**`3,569 tokens` / `70.6s`**<br>`msg 8 step 12`：**`26 tokens` / `11.7s`** | 同会话同参数下推理方差超 **137 倍**，直接印证 §5.2 摘要 `maxTokens: 3000` 失败机理 |

### 4.4 肉眼验收乌龙排坑 & 当前状态

- **现场现象**：盲测完成后直接在窗口里点复制图标，发现「点图标左下角/右下角能复制，正中线条点不动」。
- **真相排查**：核对运行进程发现窗口仍启动自**未打 R05 补丁的宿主目录** `<host-worktree>`；而 `<target-worktree>` 虽已改完代码，却尚未构建启动！
  - 点图标**角落空白处** → 命中外框 `<button class="code-copy">`（`HTMLElement`），通过旧守卫 → 能复制；
  - 点图标**正中线条** → 命中 `<svg>` / `<rect>` / `<path>`（`SVGElement`），被旧守卫 `return false` 吞掉 → 失灵。
- **正确肉眼验收 3 步**：
  1. 关闭 `<host-worktree>` 宿主窗口（释放 Electron 单实例锁）；
  2. 在 `<target-worktree>\xxl-ai-desk` 执行 `npm run build` 然后 `npm start`；
  3. 打开带代码块的对话精准点击复制图标正中心线条，验证立刻变为「已复制」并写入剪贴板。
- **当前状态**：`DEFECT-R05` 已在靶子 worktree `<target-worktree>`（`fix/desk-blind-test`）完成 1 行修改与 `type-check` 验证，**待人工构建启动靶子客户端肉眼验收与 commit**。

---

## 五、实战衍生的 5 大核心技术专题与参考实现

### 5.1 大工具结果落盘溢写（Spill-to-Disk）+ 历史旧 `toolResult` 折叠

**现状缺陷**：`harness/worker/tool/toolkit.ts#clipToolResult` 为 50,000 字符硬截断——阈值内原样灌爆上下文，超阈值直接 `slice(0, maxOutput)` **永久丢弃后半截**（而 `tsc / vitest / mvn` 的真实报错汇总恰恰在末尾）。

**业界标准两段式设计**：
1. **阶段一 · 实时溢写（工具执行当步，防单步爆表）**：
   - **适用对象**：`bash`、`browser_read`、MCP 返回等**磁盘上本不存在的动态输出**；**不对 `read` 本身溢写**（源码本来就在磁盘上，`read` 只需限制缺省行数如 250 行）。
   - 超过阈值（如 `> 6,000~8,000` 字符或 `> 120` 行）时，完整原文落盘至 `{dataDir}/tmp/tool-outputs/{sessionId}/{toolCallId}.txt`（**切勿写入 `<project>/tmp`**，避免污染靶子 Git 面板），上下文只返回元信息 + **首尾采样（Head + Tail）** + 路径指针：
     ```text
     [输出已落盘：共 46,280 字符 / 1,140 行]
     完整文件路径：<dataDir>/tmp/tool-outputs/session-12/call_xxx.txt
     提示：需要细节请用 read(path, offset, limit) 分段查看，或用 bash 搜索关键字。
     --- 前 25 行 ---
     ...
     --- 后 50 行（关键报错通常在末尾）---
     ...
     ```
   - 天然契合 Desk 沙箱规则：`read` 全局免审放行，模型可随时按需回读任意片段，单步 Token 压低 85%~90% 且零信息丢失。
2. **阶段二 · 历史折叠（回放前，防多步累积爆表）**：
   - 构建发给 LLM 的历史视图时，对**非最近 2~3 步且 > 2,000 字符**的旧 `toolResult` 折叠为单行指针（`read` 指回原路径+行号，`bash / browser` 指回临时落盘路径）；同时修复 `keepAll=true` 绕过 `HISTORY_MAX_CHARS` 的缺口。
   - **审计隔离**：仅压缩送给模型的上下文视图，保留「会话观测」追溯与会话删除/启动时的 TTL 清理。

---

### 5.2 推理模型摘要生成失败根因剖析（44.5s 失败 vs 39.9s 擦线成功）

**实测日志现场（`2026-12-27`，`session=2`，`glm-5.3-flash`，`maxTokens=3000`）**：

```text
11:49:22.487 > [session-summary] 压缩失败 session=2 Error: 会话摘要生成失败
    at maybeCompressSession (<host-worktree>\xxl-ai-desk\out\main\index.js:7697:21)
11:56:31.590 > [session-summary] 会话 2 摘要已更新（2 轮增量）
```

- **直接报错原因**：`Error: 会话摘要生成失败` 抛出于 `main/session/summary.ts` 的 `if (!saved) throw ...`，说明 Worker 并未抛错，而是返回了**空字符串 `""`**。
- **第 1 次失败机理**：`glm-5.3-flash` 为始终思考模型，且 `reasoning` 与正文共享 `maxTokens: 3000`；`11:48:37.954` 第 1 轮结束后耗时 **`44.5s`**（按实测 ~60 tokens/s ≈ 3,000 tokens），思考耗尽全部预算未吐正文即被 `length` 截断；`invoke.ts#textOf` 只取 `text` 块忽略 `thinking` → 拿到 `""`；且旧版 `completeText` 未校验 `stopReason` 静默吞错。
- **为什么第 2 次输入更多反而成功？（3 大叠加原因）**：
  1. **高方差概率过程（Overthinking）**：同会话同参数下 Step 4 思考 `3,569 tokens`，Step 12 思考仅 `26 tokens`，第 2 次未踩进自我复核循环；
  2. **任务结构确定性差异**：第 1 轮结束是零散检索的**半成品态**，模型需反复斟酌怎么填 6 节模板；第 2 轮结束有工整的 Step 4 四段式交付终稿（1,143 字），可直接“按槽归类”，思考阻力大幅降低；
  3. **悬崖边缘擦线过关**：第 2 次耗时 **`39.9s`**（≈ 2,300~2,600 tokens，含 2,000 字中文正文约 1,000 tokens），实际离 3,000 天花板只差几百 token；且因第 1 次失败隔离未推进 `summary_last_message_id`（保持 `0`），第 2 次自动补偿为「2 轮增量」。
- **基线同步**：本地分支 `fix/desk-memory-reasoning-truncation`（`635131d4` / PR `#15`）已移除硬编码 `maxTokens: 3000` 并显式校验 `stopReason`；上游 `2.1.1` 正式版（`ecad2666`，提交 `42adedeb`）已按同思路精简落地（PR `#15` 关闭，9/10 文件沿用修复，仅 `build.ts` 按 `pi-ai` 实际路径做 KISS 裁减）。终极省钱稳态仍是给摘要/记忆配置**独立非思考快模型**。

---

### 5.3 摘要与长期记忆 2000 字符硬截断腰斩治理 —— 方案 1 完整设计与影响评估

**实测腰斩现场**：`session=2` 生成的 2000 字摘要在末尾最关键的 `## 待办与风险` 被直接砍断为：

```markdown
- 回归风险极低：`Element` 是 `HTMLE
```

**4 种方案取舍对比**：

| 方案 | 做法 | 优点 | 代价 / Trade-off | 推荐度 |
|---|---|---|---|---|
| **方案 1：软硬分离 + 按行优雅回退** | Prompt 软目标收紧至 **`1500` 字**；代码硬上限放宽至 **`3000` 字符**；超限时按 `\n` 整行回退并自愈代码围栏与尾部孤立标题 | **0 额外 Token**、改动极小、彻底消灭腰斩与 Markdown 破损 | 极端超 3000 时舍弃末 1~2 条（但句子完整） | **★★★★★ 首选** |
| **方案 2：方案 1 + 章节重排** | 顺序调为 `目标 → 待办与风险 → 关键决策 → 失败与教训 → 背景与约束 → 进展与产物` | 触顶也优先保住核心决策/待办，只舍历史流水 | 与原时间叙事顺序略有差异 | **★★★★☆ 推荐叠加** |
| **方案 3：JSON 分节配额再拼装** | 模型输出 6 字段 JSON，按每节配额独立裁剪 | 杜绝单节挤死其他节 | 弱模型 JSON 易出错，偏离 KISS | ★★★☆☆ |
| **方案 4：超长后二次调模型精简** | 超 2000 字再发 1 次 LLM 压缩到 1500 | 信息保留最全 | **多烧 1 次 Token + 多等 15~40s** | ★★☆☆☆ 不推荐 |

**完整参考实现（拟落位 `xxl-ai-desk/src/modules/common/shared/markdownClip.ts`，并从 `common/shared/index.ts` 导出）**：

````ts
/*
 * Markdown 定长裁剪：超限时优先在完整行边界回退，避免腰斩句子与破坏代码块/末尾孤立标题。
 *
 * @author xuxueli 2026-12-27
 */

/* 按最大字符数安全裁剪 Markdown 文本 */
export function clipMarkdown(raw: string, maxChars: number): string {
  const text = (raw ?? '').trim()
  if (maxChars <= 0) {
    return ''
  }
  if (text.length <= maxChars) {
    return text
  }

  /* 1. 优先回退到最后一个完整换行符；若保留不足一半（如单行超长文本），退化为硬截断保底 */
  const prefix = text.slice(0, maxChars)
  const lastNewline = prefix.lastIndexOf('\n')
  let clipped =
    lastNewline >= Math.floor(maxChars * 0.5)
      ? prefix.slice(0, lastNewline).trimEnd()
      : prefix.trimEnd()

  /* 2. 代码围栏自愈：若残留奇数个 ```，退回至未闭合围栏行之前 */
  const lines = clipped.split('\n')
  let openFenceLine = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*```/.test(lines[index])) {
      openFenceLine = openFenceLine === -1 ? index : -1
    }
  }
  if (openFenceLine > 0) {
    clipped = lines.slice(0, openFenceLine).join('\n').trimEnd()
  }

  /* 3. 剥离尾部没有正文的孤立二级标题（如末尾只剩 `## 待办与风险`） */
  clipped = clipped.replace(/(?:\n## [^\n]+)+\s*$/, '').trimEnd()

  return clipped || prefix
}
````

**精确改动点清单（共 10 个生产文件，零前端改动、零 DDL 改动）**：

| 类别 | 文件 | 具体改动 |
|---|---|---|
| 新增纯函数 | `common/shared/markdownClip.ts` + `common/shared/index.ts` | 新增并导出 `clipMarkdown` |
| 硬上限常量（2 处） | `harness/shared/session.ts`、`plugin/memory/shared/contracts.ts` | `SESSION_SUMMARY_MAX_CHARS = 3000`、`MEMORY_MAX_CHARS = 3000` |
| 自动生成截断（4 处） | `harness/worker/session/summary.ts`、`harness/main/session/summary.ts`、`harness/worker/memory/generate.ts`、`harness/main/memory/trigger.ts` | `.slice(0, *_MAX_CHARS)` 替换为 `clipMarkdown(..., *_MAX_CHARS)` |
| 手动保存兜底（2 处） | `plugin/memory/main/memoryService.ts`、`toolPanel/observation/main/observationService.ts` | 同步替换为 `clipMarkdown(..., *_MAX_CHARS)` |
| 中英 Prompt（2 处） | `harness/i18n/zh.json`、`harness/i18n/en.json` | 软目标改为 `1500` 字以内（每节尽量 ≤ 4 条短句，优先合并淘汰过时细节） |

**影响范围评估**：
- **UI 自动联动**：`SessionInfoPanel.vue` 与 `MemoryDrawer.vue` 均直接绑定 `:maxlength="SESSION_SUMMARY_MAX_CHARS / MEMORY_MAX_CHARS"`，无需改前端代码；
- **DB / IPC 零破坏**：`desk_session.summary` 与 `desk_memory.content` 均为无长限 `TEXT` 列，存量 `<=2000` 字数据 100% 兼容；
- **Token 净收益**：常态长度回落至 `1200~1600` 字，每步系统提示词净省 `200~400` tokens；最坏双双打满 `3000` 也仅占 128K~1M 窗口 `< 1.5%`；
- **单测兼容**：现有 2 套测试（`summaryAndMemoryWorker.test.ts`、`projectAndMemory.test.ts`）均动态引用常量且用无换行字符串，受 `50%` 阈值保底零破坏通过；
- **不受影响模块**：Bot（独立 `BOT_MEMORY_MAX_CHARS = 8000`，可选复用）、知识库、调度、翻译、云版。

> **上游状态**：已提交 [Issue #28](https://github.com/xuxueli/xxl-ai/issues/28)（`OPEN`），待 @xuxueli 老师确认定标与范围后再切纯净分支提 PR。

---

### 5.4 Windows CRLF `edit` 多行匹配失败与行尾污染 —— 方案 C 完整设计与实现

**三层叠加根因**：
1. **磁盘侧**：Windows Git 默认 `core.autocrlf = true`，源码普遍为 `\r\n`（CRLF）；
2. **读取与模型侧**：`fsRead.ts` 用 `.split('\n')` 切行残留不可见 `\r`，大模型 JSON 参数 `old_string / new_string` 几乎 100% 输出 `\n`（LF）；
3. **匹配与写回侧**：`fsWrite.ts#edit` 逐字节 `content.includes(old_string)`——多行替换必然报错重跑（白烧 Token），单行匹配成功但 `new_string` 含 `\n` 时又会把纯 CRLF 文件写脏成混合行尾。

**方案对比**：
- **方案 A（仅靠 Prompt 提醒传 `\r\n`）**：不可靠，模型看不到不可见字符；
- **方案 B（全文件转 LF 替换再全量写回）**：会顺手改脏无关行的行尾，污染 `git diff`；
- **方案 C（推荐 · 原文件行尾感知 + 局部无损匹配对齐）**：零副作用、100% 保持原文件行尾、仅改 `fsWrite.ts`（+ 可选 `fsRead.ts` 1 行）。

**完整参考实现（收敛于 `xxl-ai-desk/src/modules/harness/worker/tool/fsWrite.ts` 内部，零新文件）**：

```ts
/* 检测文件主导行尾：CRLF 数量大于裸 LF 数量时视为 CRLF，否则视为 LF */
function detectEol(content: string): '\r\n' | '\n' {
  let crlf = 0
  let lfOnly = 0
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] !== '\n') {
      continue
    }
    if (index > 0 && content[index - 1] === '\r') {
      crlf += 1
    } else {
      lfOnly += 1
    }
  }
  return crlf > lfOnly ? '\r\n' : '\n'
}

/* 将文本换行符统一转换到目标行尾 */
function convertEol(value: string, eol: '\r\n' | '\n'): string {
  const lf = value.replace(/\r\n/g, '\n')
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf
}

/*
 * 混合行尾块兜底替换：仅当精确匹配与主导行尾匹配均失败时启用。
 * 通过构建 LF 归一化文本与原始下标的映射，在原始 content 上只替换命中区间，
 * 绝对不改动文件其它未匹配行的原有行尾。
 */
function replaceNormalized(
  content: string,
  oldString: string,
  newString: string,
  eol: '\r\n' | '\n',
  replaceAll: boolean
): { updated: string; count: number } | null {
  const needle = oldString.replace(/\r\n/g, '\n')
  if (!needle) {
    return null
  }
  const origIndices: number[] = []
  let lfContent = ''
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '\r' && content[index + 1] === '\n') {
      continue
    }
    origIndices.push(index)
    lfContent += content[index]
  }
  origIndices.push(content.length)

  /* 收集所有非重叠命中区间的原始 [start, end) 下标 */
  const ranges: Array<[number, number]> = []
  let pos = lfContent.indexOf(needle)
  while (pos !== -1) {
    const start = origIndices[pos]
    const endPos = pos + needle.length
    const end =
      endPos < origIndices.length && content[origIndices[endPos] - 1] === '\r'
        ? origIndices[endPos] - 1
        : origIndices[endPos]
    ranges.push([start, end])
    if (!replaceAll) {
      break
    }
    pos = lfContent.indexOf(needle, endPos)
  }
  if (ranges.length === 0) {
    return null
  }

  const replacement = convertEol(newString, eol)
  let updated = ''
  let cursor = 0
  for (const [start, end] of ranges) {
    updated += content.slice(cursor, start) + replacement
    cursor = end
  }
  updated += content.slice(cursor)
  return { updated, count: ranges.length }
}
```

**`edit` 工具三层递进主流程（保留 PR `#17` 函数式替换防 `$& / $$` 回归）**：

```ts
const content = await fs.readFile(checked.abs, 'utf-8')
const eol = detectEol(content)

let targetOld = old_string
let targetNew = new_string
let matched = content.includes(targetOld)

if (matched) {
  /*
   * 精确命中场景（常见于单行 old_string 替换为多行 new_string）：
   * 仅当原文件为 CRLF、调用方未显式传入 CRLF 却写入裸 LF 时，自动对齐为 CRLF。
   */
  if (
    eol === '\r\n' &&
    !old_string.includes('\r\n') &&
    !new_string.includes('\r\n') &&
    new_string.includes('\n')
  ) {
    targetNew = convertEol(new_string, '\r\n')
  }
} else {
  /* 兜底 1：按原文件主导行尾转换后重试（覆盖 99% Windows CRLF 文件的多行替换） */
  const adaptedOld = convertEol(old_string, eol)
  if (adaptedOld !== old_string && content.includes(adaptedOld)) {
    targetOld = adaptedOld
    targetNew = convertEol(new_string, eol)
    matched = true
  }
}

let count = 0
let updated = content
if (matched) {
  if (replace_all) {
    const parts = content.split(targetOld)
    count = parts.length - 1
    updated = parts.join(targetNew)
  } else {
    count = 1
    updated = content.replace(targetOld, () => targetNew)
  }
} else {
  /* 兜底 2：命中区块内部混有 CRLF 与 LF 时，按归一化下标做局部无损替换 */
  const fallback = replaceNormalized(content, old_string, new_string, eol, Boolean(replace_all))
  if (!fallback) {
    return toolError(tr(context, 'runtime.tool.editNotFound'))
  }
  updated = fallback.updated
  count = fallback.count
}

if (updated === content) {
  return toolError(tr(context, 'runtime.tool.editSame'))
}
await fs.writeFile(checked.abs, updated, 'utf-8')
```

**配套 1 行优化（可选）**：`fsRead.ts` 中 `buffer.toString('utf-8').replace(/\r\n/g, '\n').split('\n')`，清理行尾不可见 `\r`。

**7 组必测边界用例**：
1. 纯 CRLF 文件 + LF 多行 `old_string / new_string` → 一次成功，写回 100% CRLF；
2. 纯 CRLF 文件 + 单行 `old_string` + LF 多行 `new_string` → `new_string` 自动对齐 CRLF；
3. 纯 LF 文件 + LF（或 CRLF）入参 → 写回保持 100% LF；
4. 混合行尾文件 → 命中块精准替换，其余未改动行字节 0 变化；
5. `replace_all: true` + CRLF 文件 → 替换次数与正文均准确；
6. `$& / $$ / $1` 原样写入；仅行尾不同且归一后无实质变更返回 `editSame`；
7. 刻意转换行尾（显式传入含 `\r\n` 的 `old_string` 与纯 `\n` 的 `new_string`）→ 精确命中且不强行改回 CRLF。

> **当前状态**：已完成根因分析与方案 C 定稿，待择机向 `xuxueli/xxl-ai` 提交上游 Issue 确认后再提 PR。

---

### 5.5 `bash(git grep)` vs 内置只读 `glob / grep` 架构权衡

本次盲测里 Agent 用 `git grep` 很顺滑，是因为我们手写了指令与 SKILL 兜底；**Desk 源码本身并无内置 `glob / grep`**。两者核心差异与取舍如下：

| 维度 | 现状：`bash` 跑 `git grep` | 新增：内置只读 `glob` + `grep` |
|---|---|---|
| **1. 只读权限可用性** | `bash` 属 `WRITE_RESOURCE_PERMISSIONS`，`read-only` 模式下直接禁用，无法搜代码 | 声明 `readOnly: true` + `ALL_RESOURCE_PERMISSIONS`，纯只读调研零写权畅通 |
| **2. 非 Git 目录与并发** | Zip 下载源码/文档目录直接报错；默认漏搜未跟踪文件；子进程 + 串行（本次 `513ms + 277ms`） | 不依赖 Git，任意目录通用；进程内毫秒级返回且支持并发 |
| **3. 跨平台与防试错** | 依赖 OS / Shell，无提示词时 Windows 极易先发 `grep -rn` 报错空转 | 强类型 JSON 参数，Win/macOS/Linux 100% 一致，零引号与语法试错 |
| **4. 确定性防刷屏** | 高频词易吐出接近 `50K` 上限结果，只能靠 Prompt 祈祷自律 | 代码层硬编码忽略构建目录 + 条数上限（如 `glob` 100 / `grep` 60），并提示总命中数 |
| **5. 可观测审计** | 观测里统一显示为黑盒「执行命令」 | 明确区分「查找文件 / 搜索内容」，结构化展示命中数与 `file:line` |

- **KISS 权衡与拐点判据**：个人极客在 Git 仓库开 `workspace-write` 时，靠 SKILL 约束 `git grep` 已拿到 75%~80% 收益且零增工具 Schema Token；但一旦覆盖 **Windows 通用用户、非 Git 目录、严格 `read-only` 调研、防刷屏下限**，增约 `200~350` tokens/步的静态 Schema 收益远大于成本。
- **两种候选形态**：**方案 A**（独立 `glob` + `grep` 两只读工具，贴合模型训练分布，推荐）vs **方案 B**（单只读工具按 `action: 'glob' | 'grep'` 聚合，更克制工具总数）。

> **上游状态**：已提交 [Issue #30](https://github.com/xuxueli/xxl-ai/issues/30)（`OPEN`），等 @xuxueli 老师确认边界与形态。

---

## 六、P0–P3 后续演进待办全表与上游 Issue 追踪

### 6.1 P0–P3 分级汇总表

> 注：状态标注区分本地调研基准 `2.1.1-SNAPSHOT`（`14a870dd`）、上游 `2.1.1` 正式版（`ecad2666`）与上游 `2.1.2-SNAPSHOT`（`8494c031`）。

#### P0 · 阻断级

| 编号 | 类型 | 问题 / 缺失点 | 相对定位 | 现状与建议动作 |
|---|---|---|---|---|
| **P0-1** | 缺陷 | `DEFECT-H14` 多轮会话历史全量清空 | `harness/main/loop/turn.ts` | PR `#18` 关闭；上游 `2.1.1`（`4e553bf1`）按同思路实现并额外补全外层 `catch` 中止收尾（闭合 `#21`） |
| **P0-2** | 安全 | `bash` 危险策略漏防破坏性 Git 命令（`reset --hard / clean -fd / push --force` 静默直通） | `harness/worker/tool/shellPolicy.ts` | **未修**：需识别并强制转 HITL 审批 |
| **P0-3** | 缺陷 | 推理模型摘要/记忆 `maxTokens: 3000` 耗尽预算返回空正文 + `completeText` 未校验 `stopReason` | `harness/worker/session/summary.ts`、`worker/model/invoke.ts` | PR `#15` 关闭（本地 `635131d4`）；上游 `2.1.1`（`42adedeb`）沿用核心修复并对 `build.ts` 做 KISS 精简落地 |
| **P0-4** | 缺陷 | `DEFECT-B01` Bot 重规划进度串写与跳过执行 | `appCenter/apps/bot/main/taskService.ts` | PR `#20` 已直接 Merge 进上游 `2.1.1`（`da7443b9`，闭合 `#19`），作者紧跟 `38515f37` 顺手完成同文件 DRY 重构 |

#### P1 · 高优先级

| 编号 | 类型 | 问题 / 缺失点 | 相对定位 | 现状与建议动作 |
|---|---|---|---|---|
| **P1-1** | 缺陷 | 摘要与长期记忆 2000 字符硬截断尾部腰斩 | `harness/shared/session.ts`、`plugin/memory/shared/contracts.ts` 等 10 文件 | **已提 [Issue #28](https://github.com/xuxueli/xxl-ai/issues/28)（`OPEN`）**：待确认方案 1 后提 PR |
| **P1-2** | 省 Token | Prompt Cache 前缀雪崩 + 摘要首轮必压 / 记忆 5 分钟重刷 + 复用主模型 | `harness/main/content/prompt.ts`、`main/session/summary.ts`、`memory/contracts.ts` | **已提 [Issue #29](https://github.com/xuxueli/xxl-ai/issues/29)（`OPEN`）**：待确认后提 PR |
| **P1-3** | 缺陷/省 Token | Windows CRLF 文件用 `edit` 多行匹配失败与写回混入 LF | `harness/worker/tool/fsWrite.ts`、`fsRead.ts` | **方案 C 已定稿**（见 §5.4），待择机提上游 Issue；PR `#17` 已直接 Merge 进上游 `2.1.1`（`fbc98a68`），作者紧跟 `0532f282` 将参数校验前置到 `guard()` 审批前并去重 `split` |
| **P1-4** | 省 Token | 历史旧 `toolResult` 无折叠 & `keepAll=true` 绕过 `120K` 上限 | `harness/shared/content/history.ts` | **未修**：非最近 2~3 步大块结果折叠为指针并补安全上限 |
| **P1-5** | 省 Token | 大工具输出 50K 硬截断丢尾部报错 | `harness/worker/tool/toolkit.ts` | **未修**：演进为 Spill-to-Disk 落盘溢写（见 §5.1） |
| **P1-6** | 防失控 | 单轮内无最大工具步数熔断（Loop Guard） | `harness/worker/loop/index.ts` | **未修**：增加上限（如 20~25 步）暂停询问是否继续 |
| **P1-7** | 缺陷 | Windows 沙箱与高危缺陷组：`H01a/b/c`、`H03`、`H05b`、`R03`、`PF01`、`B03/B04`、`C03` | `shellPolicy.ts`、`localFileUrl.ts`、`envService.ts` 等 | **未修**：详见[全模块单元测试指南与缺陷分析报告](./XXL-AI-Desk-全模块单元测试指南与缺陷分析报告.md)，分批拆纯净 PR |

#### P2 · 中优先级

| 编号 | 类型 | 问题 / 缺失点 | 相对定位 | 现状与建议动作 |
|---|---|---|---|---|
| **P2-1** | 功能 | 缺少内置只读工具 `glob / grep` | `harness/worker/tool/fileTerminal.ts`、`fsRead.ts` | **已提 [Issue #30](https://github.com/xuxueli/xxl-ai/issues/30)（`OPEN`）**：待确认边界与形态 |
| **P2-2** | 省 Token | 系统提示词缺 OS / Shell 环境信息 & 工具描述中英双份冗余 | `harness/main/content/prompt.ts`、`worker/tool/toolkit.ts` | **未修**：注入 2 行环境元数据；`describe` 按语言单语种下发 |
| **P2-3** | 省 Token/缺陷 | 浏览器默认读取过大（50K/80K）& `DEFECT-BR01` 误拒 `localhost:3000` & 非多模态调 `screenshot` | `toolPanel/browser/shared/contracts.ts`、`browser/tools.ts` | **未修**：默认降至 `8K~12K`、`snapshot` 60~80 节点；放行 `localhost:<port>` |
| **P2-4** | 省 Token | 知识库（RAG）每轮强制预检索贴 `8,000` 字 | `harness/main/loop/turn.ts` | **未修**：演进为可选预检索 / 按需工具 |
| **P2-5** | 缺陷 | 直观 UI 缺陷组：`DEFECT-R05`、`R11`、`C01`、`R10`、`H02` | `useCodeBlock.ts`、`metricsService.ts`、`useMermaid.ts`、`shellPolicy.ts` | `R05` **已在 `<target-worktree>` 盲测修改完毕，待肉眼验收与 commit**；其余待继续盲测 |
| **P2-6** | 安全 | 只读敏感凭据文件无防护（`.env / *.pem`） | `harness/worker/runtime/sandbox.ts` | **未修**：接入私密仓库用云模型前补充读取保护 |
| **P2-7** | 工程 | Windows `postinstall` 重建 `node-pty` 报 `MSB8040` | `xxl-ai-desk/scripts/postinstall.cjs` | **未修**：跳过已有可用 prebuild 的原生模块 |

#### P3 · 低优先级

| 编号 | 类型 | 问题 / 缺失点 | 相对定位 | 建议动作 |
|---|---|---|---|---|
| **P3-1** | 体验 | 摘要 6 维章节重排（高价值前置） | `harness/i18n/{zh,en}.json` | 将 `目标 / 待办与风险 / 关键决策` 前置，极端截断也保核心 |
| **P3-2** | 功能 | 落地预留的轻量 `runMode = 'goal'` | `harness/shared/session.ts` | 单会话内支持 Checklist 规划 → 确认 → 逐步推进 |
| **P3-3** | 功能/缺陷 | Git 面板补齐切分支/新建分支 & 单文件丢弃，并修 `DEFECT-G01` | `toolPanel/git/main/gitService.ts` | 提升“AI 改码 + 人工控分支审 diff”效率 |
| **P3-4** | 省 Token | `edit` 匹配失败时返回目标附近片段提示 | `harness/worker/tool/fsWrite.ts` | 减少因缩进差一格再花 1 步重 `read` |
| **P3-5** | 流程 | 沉淀源码分析 / 文档反哺 SKILL 套件 | `{dataDir}/skills/` | 解决代码演进与架构文档/记忆的事实源漂移 |

### 6.2 上游 GitHub Issue 追踪表（`xuxueli/xxl-ai`，基线 `2.1.2-SNAPSHOT` / `8494c031`）

| Issue / 事项 | 状态 | 标题 / 内容 | 链接 |
|---|---|---|---|
| **Issue #28** | `OPEN` | 【优化】xxl-ai-desk 会话摘要与长期记忆按 2000 字符硬截断导致 Markdown 破损与尾部章节腰斩 | https://github.com/xuxueli/xxl-ai/issues/28 |
| **Issue #29** | `OPEN` | 【优化】xxl-ai-desk 系统提示词动态段前置导致 Prompt Cache 失效及摘要/记忆后台触发过频优化建议 | https://github.com/xuxueli/xxl-ai/issues/29 |
| **Issue #30** | `OPEN` | 【建议】xxl-ai-desk 文件与终端工具是否考虑补充只读 glob / grep 能力（覆盖 read-only 模式与非 Git 目录探索） | https://github.com/xuxueli/xxl-ai/issues/30 |
| **待提 Issue** | 待办 | Windows CRLF `edit` 多行匹配失败与行尾污染（方案 C 已定稿，见 §5.4） | — |
| **待验 PR** | 待验收 | `DEFECT-R05` 代码块复制按钮点 SVG 图标失灵（已于 `<target-worktree>` 修改完毕，待肉眼验收与 commit） | — |

### 6.3 推荐的 3 期实施排期顺序

1. **近期（止血 & 极小改动高 ROI）**：完成 `DEFECT-R05` 肉眼验收与纯净 PR 提交 → 跟进 `#28`（摘要截断方案 1）与 `#29`（Prompt 后置 + 触发阈值调优）回复落地 → 提交 `Windows CRLF edit` 方案 C Issue。
2. **中期（省 Token 底座 & 安全护栏）**：落地旧 `toolResult` 折叠 + 动态大输出落盘溢写（Spill-to-Disk）+ 单语种工具描述 + OS/Shell 元数据注入 + 破坏性 Git 命令 HITL 拦截 + 单轮步数熔断。
3. **长期（体验与闭环增强）**：按 `#30` 反馈决定只读 `glob / grep` 形态 → 视需要推进轻量 `runMode='goal'`、按需 RAG 工具化与 Git 面板分支管理。

### 6.4 上游 PR（`#15 / #17 / #18 / #20 / #26`）合入差异复盘与设计/提审校验清单

#### 1. 5 笔 PR 上游处置与核心差异速览

| PR | 模块 | 上游处置（均入 `2.1.1` / `ecad2666`） | 你的提交 | 上游提交 | 核心差异点 |
|---|---|---|---|---|---|
| **PR `#17`** | `xxl-ai-desk`（`fsWrite` / `history`） | **直接 Merge + 紧跟精修** | `b75e35a0` | `fbc98a68` + `0532f282` | 逻辑全盘采纳；维护者将纯参数校验前置到 `guard()` 审批前、复用 `split` 结果、放宽 `!= null` 并收紧 `stripThinking` 返回类型 |
| **PR `#20`** | `xxl-ai-desk`（`bot/taskService`） | **直接 Merge + 同文件重构** | `ba1423fb` | `da7443b9` + `38515f37` | `applyReplan` 算法原样保留；维护者紧跟抽出 `readPlan / readProgress / pendingProgress / updateTaskRow` 还清同文件 DRY 债 |
| **PR `#15`** | `xxl-ai-desk`（推理预算 / `build.ts`） | **关闭 PR，另推精简版** | `635131d4` | `42adedeb` | 9/10 文件几乎一致；仅 `build.ts` 按 `pi-ai` 实际路径裁掉未触达的 `qwen` 分支与未调用的 `stream` 包裹，保留 `Promise<Message>` 签名（注：`onPayload` 改为直接覆盖，链式保留更稳） |
| **PR `#18`** | `xxl-ai-desk`（多轮历史 / 中止态） | **关闭 PR，另推增强版** | `d60f9a7a` | `4e553bf1` | 核心修复一致；维护者抽出 `settleAborted()` 并**额外在最外层 `catch` 补齐中止收尾**，堵住主进程阶段异常被误置 `failed` 的缝隙 |
| **PR `#26`** | `xxl-ai-api`（云版超时与竞态） | **关闭 PR，架构级重写** | `693ff3ac` | `9a9d47e5` | 从 JVM 同源时钟 + 入队预写心跳，升维为 **DB 单时钟源 SQL + 条件更新抢占唯一收尾权 + Redis owner 分布式租约 + `TurnExecution` 重构** |

#### 2. 高价值架构设计借鉴（重点沉淀 PR `#26` · `9a9d47e5` 分布式超时与并发收尾范式）

- **DB 单时钟源判定超时（彻底免疫多节点 JVM NTP 时钟漂移）**：在 `SessionMessageMapper.xml` 新增 `countStale` / `markTimeoutIfStale`，于 MySQL 内部直接比对 `add_time <= DATE_SUB(NOW(), INTERVAL #{timeoutSeconds} SECOND)`，替代应用侧 `System.currentTimeMillis() - startedAt/addTime`；既彻底免疫多节点 JVM NTP 时钟漂移，也避免历史空 `started_at` 回退 `add_time` 重踩跨时区坑（代价仅多一次按主键查询）。
- **DB 条件更新抢占唯一收尾权（CAS）**：`SessionTool#timeoutIfStale` 先执行 `UPDATE xxl_ai_session_message SET status = 'error' ... WHERE id = #{id} AND status = 'running' AND add_time <= DATE_SUB(NOW(), INTERVAL #{timeoutSeconds} SECOND)`，仅受影响行数 `> 0` 才继续写超时事件与会话终态；Worker 侧 `saveMessage` 同样校验受影响行数 `> 0`，杜绝“SSE 超时线程 vs Worker 正常结束 / 多路并发续传”双写覆盖终态。*(遗留微边界：`updateStatus` 用户取消分支 SQL 暂未带 `AND status = 'running'`，与超时并发时仍存在极小缝隙。)*
- **无主心跳升级为带 owner 校验的分布式租约**：`ChatAliveTool` 以 `xxl:ai:chat:lease:{msgId}` 存储 Worker `owner`，通过 Redis `WATCH/MULTI/EXEC` 保证仅当前 `owner` 可续期/释放（防旧 Worker 误删接管者租约）；续期职责从 SSE 转发队列归位至 Worker 执行回调，且 `submit()` 不再预写假存活，避免全集群无 Worker 消费导致任务积压超 30min 时被白白续命 15min。

#### 3. 缺陷修复与上游 PR 提审校验清单

- [ ] **校验前置**：纯参数校验放在 `guard()` 权限审批与磁盘 / 网络 IO 之前，避免非法调用白弹审批或产生无效开销（PR `#17` 借鉴）。
- [ ] **极致 KISS**：不为当前依赖/框架未触达的路径预写防御分支，不无故收窄公共函数返回契约（PR `#15` 借鉴；同时对 `onPayload` 这类可扩展回调，酌情以极低成本做链式保留而非直接覆盖）。
- [ ] **异常与中止全覆盖**：涉及取消/中止状态机时，逐层检查运行时分支与最外层 `try/catch`（含主进程读库/检索/落库阶段），确保不会误落 `failed` 终态与错误提示（PR `#18` 借鉴）。
- [ ] **单时钟源 + 原子抢占 + owner 租约**：跨节点/跨时钟域超时与并发终态收尾，优先收敛至 **DB 单时钟源（彻底免疫多节点 JVM NTP 时钟漂移）+ 条件更新抢占唯一收尾权（CAS）+ 带 owner 校验的分布式租约**，不做脆弱的应用层时序补丁（PR `#26` 借鉴）。
- [ ] **最小侵入边界**：外部 PR 聚焦单一缺陷最小改动，避免与同文件大规模 DRY 重构混提，便于维护者快速审合并保留 Contributor 署名（PR `#20` 借鉴）。
- [ ] **纯净基线交付**：基于最新 `upstream/master` 切纯净分支，零测试/文档残留，提交前跑通构建与类型检查。
