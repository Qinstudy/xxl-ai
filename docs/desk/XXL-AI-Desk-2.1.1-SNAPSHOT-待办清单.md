# XXL-AI-Desk（2.1.1-SNAPSHOT）问题与优化待办清单

- **基线版本**：`master` 分支 `71aa7ab8`（`2.1.1-SNAPSHOT`）
- **整理日期**：2026-12-22
- **上游同步状态（`2026-12-28`）**：已合并上游 `master` 至 `baf77ce3`（`2.1.2-SNAPSHOT`）；`TODO-11` 第 1 项已修复（`42adedeb`），其余项仍待处理。
- **问题来源**：
  - 一期 Run #1 端到端摸底（2026-12-20，6 条核心发现，见 `xxl-ai-desk-e2e-20261220\TEST-REPORT.md`）
  - 一期 Run #2 干净复测验收（2026-12-20，复现确认 + 新增 Windows `bash` 编码问题，见 `xxl-ai-desk-e2e-20261220-run2\ACCEPTANCE-RESULT.md`）
  - 二期深度验收（2026-12-21，18/18 PASS，新增浏览器首调与超短会话摘要等发现，见 `xxl-ai-desk-e2e-phase2-20261221\PHASE2-ACCEPTANCE-REPORT.md`）
- **关联验收报告**：[XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md](./XXL-AI-Desk-2.1.1-SNAPSHOT-端到端串联验收报告.md)

> [!NOTE]
> 本文档仅记录已实测证实、且暂未修改源码的缺陷与体验优化项；修复时请遵守 `AGENTS.md` 与 `.agents/skills/xxl-ai-desk/SKILL.md` 的最小变更、单向依赖与中英文 i18n 成对约定。

---

## 一、待办总览

| 编号 | 优先级 | 分类 | 问题摘要 | 复现轮次 | 对应模块 / 文件 | 状态 |
|---|---|---|---|---|---|---|
| `TODO-01` | **P1（中）** | UX | 输入框模型选择器不显示供应商名，同名模型易误选 | Run #1 | `ChatComposer.vue` | 待处理 |
| `TODO-02` | **P1（中）** | 行为 | 缺 API Key / 401 等确定性配置错误仍连续重试 5 次 | Run #1 | `harness/worker/loop/retry.ts` | 待处理 |
| `TODO-03` | **P1（中）** | 性能与成本 | 绑定知识库后每轮对话无条件执行 `search_knowledge` 预检索 | Run #1、Run #2（8/8 轮） | `harness/main/loop/turn.ts` | 待处理 |
| `TODO-04` | **P1（中）** | 稳定性 | 右侧浏览器面板未预挂载时，首次 `browser_open` 报「WebView 未就绪」 | Phase-2 | `browserBridge.ts` / `BrowserHost.vue` | 待处理 |
| `TODO-05` | P2（低） | UI 布局 | `Ollama` 模型标签右侧裁剪；右侧 5 Tab 全开时最左「文件」Tab 微裁 | Run #1、Run #2 | `ProviderSettings.vue` / `ToolPanel.vue` | 待处理 |
| `TODO-06` | P2（低） | 无障碍 | 聊天输入框停止按钮缺少 `title` 与 `aria-label` | Run #1 | `ChatComposer.vue` | 待处理 |
| `TODO-07` | P2（低） | 性能与日志 | 活跃 PTY 关窗耗时 ~23s 且伴随 `AttachConsole`；关窗尾部异步摘要报错噪音 | Run #1、Run #2（Phase-2 对照） | `terminalService.ts` / `session/summary.ts` | 待处理 |
| `TODO-08` | P2（低） | 数据一致性 | 知识库 UI 编辑文档正文仅更新 DB，未回写磁盘原文件 | Run #1、Run #2 | `knowledgeDocService.ts` | 待处理 |
| `TODO-09` | P2（低） | 示例服务 | `xxl-ai-sample` 的 `calculator` 未清洗表达式空格 | Run #1 | `SampleMcpTool.java` | 待处理 |
| `TODO-10` | P2（低） | Windows 兼容 | Windows `bash` 工具底层走 `cmd.exe`，执行 Unix 命令 stderr 中文乱码 | Run #2 | `harness/worker/tool/shell.ts` | 待处理（上游 `0686dc56` 仅改云端 `RuntimeToolFactory`） |
| `TODO-11` | P2（低） | 稳定性 / 易用性 | 超短会话自动摘要失败（已修复）、`readConfig()` 静默回退、`fs:write` 仅支持覆盖 | Phase-2 | `worker/session/summary.ts` / `paths.ts` / `fsService.ts` | 部分解决（1/3 已修复） |

---

## 二、P1 中优先级待办（优先排期，4 项）

- [ ] **`TODO-01`【UX】输入框模型选择器不显示供应商名**
  - **来源与复现状态**：Run #1 实测发现。
  - **现象与实测证据**：`OpenCodeGo` 与 `智谱GLM` 均包含同名模型 `glm-5.3-flash`，输入框触发器只显示 `glm-5.3-flash`，易误选未配置 Key 的供应商（Run #1 曾误选 `OpenCodeGo` `id=2`）。
  - **关联源码**：`xxl-ai-desk/src/modules/chat/renderer/components/ChatComposer.vue`
  - **建议修复方向**：在模型选择器触发器或 hover tooltip 中补充供应商简称；若存在跨供应商同名模型，优先保证区分度。
  - **修复验收点**：同存在两个供应商的 `glm-5.3-flash` 时，无需展开浮层即可辨认当前选中的供应商。

- [ ] **`TODO-02`【行为】确定性配置错误仍执行 5 次重试**
  - **来源与复现状态**：Run #1 实测发现。
  - **现象与实测证据**：选中未配置 Key 的 `OpenCodeGo`（报 `No API key for provider: 2`）时，Harness 仍按 3s 间隔连续重试 5 次（单轮空等 ~15s），并连带触发 6 次摘要压缩失败告警。
  - **关联源码**：`xxl-ai-desk/src/modules/harness/worker/loop/retry.ts`
  - **建议修复方向**：对明确的缺 API Key、鉴权失败（`401` / `403`）或配置错误直接快速失败，向用户返回清晰提示与配置入口指引，同时避免在途摘要任务重复刷屏报错。
  - **修复验收点**：使用无 Key 供应商发起对话，单次请求立即失败并给出可读提示，不产生 5 次重试等待与多条摘要告警。

- [ ] **`TODO-03`【性能与成本】绑定知识库后每轮对话无条件执行 RAG 预检索**
  - **来源与复现状态**：Run #1 发现，Run #2 复现确认（`sess=1: 6/6`、`sess=2: 1/1`、`sess=3: 1/1`，共 8/8 轮必现）。
  - **现象与实测证据**：即使用户请求是 `read_skill`、`calculator`、`write` 或定时冒烟 `CRON_OK`，每轮仍在 `step_no=1` 用原始用户消息调用 `search_knowledge`（触发真实 `embedding-3` API 调用 + 上下文注入），增加延迟与 Token 消耗。
  - **关联源码**：`xxl-ai-desk/src/modules/harness/main/loop/turn.ts`
  - **建议修复方向**：结合 `.agents/skills/xxl-ai-desk/SKILL.md` 既有设计语义评估门控策略（如相关性阈值过滤、仅特定轮次触发，或将其改为按需调用工具 / 增加开关），避免无关指令无意义调用 Embedding。
  - **修复验收点**：绑定知识库后，知识问答类轮次正常命中 RAG；明显与知识库无关的指令显著降低无效 Embedding 调用或不再误注入无关分片。

- [ ] **`TODO-04`【稳定性】右侧浏览器面板未预挂载时，首次 `browser_open` 报「WebView 未就绪」**
  - **来源与复现状态**：Phase-2（`P2-08`）实测发现。
  - **现象与实测证据**：在 `sess=9` 首次调用 `browser_open`（`event=75`）打开 `http://127.0.0.1:18923/index.html` 时报错「WebView 未就绪」，模型自动重试一次（`event=77`）后才成功打开页面，白耗 1 步模型调用。
  - **关联源码**：
    - `xxl-ai-desk/src/modules/toolPanel/browser/main/browserBridge.ts`
    - `xxl-ai-desk/src/modules/toolPanel/toolPanel/renderer/components/hosts/BrowserHost.vue`
  - **建议修复方向**：首次导航请求触发面板展开后，在桥接层自动等待 WebView `dom-ready`（带超时）再下发导航动作。
  - **修复验收点**：新开会话且右侧工具面板折叠态下，首次调用 `browser_open(goto, url)` 一次性成功，不再产生前置报错事件。

---

## 三、P2 低优先级待办（体验、一致性与健壮性，7 项）

- [ ] **`TODO-05`【UI 布局】两处轻微裁剪**
  - **来源与复现状态**：Run #1 发现，Run #2 复现确认右侧面板「文件」Tab 左缘微裁。
  - **现象与实测证据**：
    1. `设置 → 模型供应商` 中 `Ollama` 行的 `qwen3-embedding:0.6b` 标签右侧被裁剪（显示为 `qwen3-embeddir`）；
    2. 右侧工具面板默认 50% 宽度且 5 个 Tab 全开时，最左 `文件` Tab 文字略被左边缘遮挡。
  - **关联源码**：
    - `xxl-ai-desk/src/modules/settings/provider/renderer/components/ProviderSettings.vue`
    - `xxl-ai-desk/src/modules/toolPanel/toolPanel/renderer/components/ToolPanel.vue`
  - **建议修复方向**：供应商模型列表标签启用换行或弹性缩略 + tooltip；右侧工具面板 Tab 栏调整 `flex-shrink` / 内边距或允许横向无裁切滚动。
  - **修复验收点**：`1440×900` 默认窗口下，长模型 ID 标签完整可读，右侧 5 Tab 全开时「文件」文字无遮挡。

- [ ] **`TODO-06`【无障碍】聊天输入框运行态停止按钮缺少语义标签**
  - **来源与复现状态**：Run #1（`S2-T5b`）实测发现。
  - **现象与实测证据**：运行态出现的红色圆形停止按钮（`el-button--danger is-circle`）没有 `title` 与 `aria-label`，不利于读屏器识别与自动化定位。
  - **关联源码**：`xxl-ai-desk/src/modules/chat/renderer/components/ChatComposer.vue`
  - **建议修复方向**：复用现有 i18n 文案（`zh` / `en` 成对）为停止按钮补充 `title` 与 `aria-label`。
  - **修复验收点**：运行态检查按钮 DOM 属性，同时包含本地化 `title` 与 `aria-label`。

- [ ] **`TODO-07`【退出性能与日志噪音】Windows 活跃 PTY 关窗延迟及尾部噪音日志**
  - **来源与复现状态**：Run #1、Run #2 均复现；Phase-2（`P2-17`）完成对比验证。
  - **现象与实测证据**：
    1. Run #2 带着活跃 PTY 关窗耗时约 **23s**，伴随 `node-pty` 打印 `conpty_console_list_agent.js: Error: AttachConsole failed`（未残留进程）；而 Phase-2 主动关闭终端标签后再关窗，耗时仅 **<1s**（`code=0`）；
    2. 关窗瞬间若存在异步摘要任务在跑，主进程日志会记录 `[session-summary] 压缩失败 ... Agent 运行时进程异常退出`。
  - **关联源码**：
    - `xxl-ai-desk/src/modules/toolPanel/terminal/main/terminalService.ts`
    - `xxl-ai-desk/src/modules/harness/main/session/summary.ts`
  - **建议修复方向**：在主窗口 `close` / `before-quit` 阶段主动快速销毁 PTY 子进程树（设置短超时兜底），并对「应用正在退出」取消的摘要任务降级为 `info` 或跳过错误日志。
  - **修复验收点**：打开终端并执行命令后直接关闭 Desk 窗口，Windows 退出耗时显著低于 23s（目标 `<3s`）且无误导性异常告警日志。

- [ ] **`TODO-08`【数据一致性】知识库 UI 编辑文档正文未回写磁盘原文件**
  - **来源与复现状态**：Run #1（`S1-06`）发现，Run #2 复现确认。
  - **现象与实测证据**：在 UI 编辑 `e2e-handbook` 并重新向量化后，`desk_knowledge_doc.content`（48 字符）及分块向量均已更新，但磁盘原文件 `data/knowledge/2/1.md` 仍停留在预置的 `20` bytes（`初始测试内容\n`）。
  - **关联源码**：`xxl-ai-desk/src/modules/plugin/knowledge/main/knowledgeDocService.ts`
  - **建议修复方向**：确认产品语义：若 UI 编辑应当同步源文件，则在保存 `.md/.txt` 等纯文本文档时回写磁盘；若刻意保留原始上传件，则在 UI 提示「仅修改索引正文」。
  - **修复验收点**：UI 编辑文本类文档后，磁盘文件与 DB 正文一致（或界面已明确提示二者语义边界）。

- [ ] **`TODO-09`【示例 MCP】`xxl-ai-sample` 的 `calculator` 不接受表达式空格**
  - **来源与复现状态**：Run #1（`S2-T3`）实测发现（Run #2 因模型直接传无空格表达式未触发）。
  - **现象与实测证据**：传入 `'12345 + 67890'` 时返回 `表达式计算失败: 非法字符 +`；模型自我纠错改为 `'12345+67890'` 后返回 `80235`。
  - **关联源码**：`xxl-ai-sample/src/main/java/com/xxl/ai/api/sample/mcp/SampleMcpTool.java`
  - **建议修复方向**：计算前对入参做空白字符清洗（如去除空白符），降低示例 MCP 的无谓工具重试。
  - **修复验收点**：调用 `calculator("12345 + 67890")` 一次返回 `80235`。

- [ ] **`TODO-10`【Windows 兼容】`bash` 工具底层走 `cmd.exe`，Unix 命令 stderr 中文乱码**
  - **来源与复现状态**：Run #2（Bot 子会话 `id=2`）实测发现。
  - **现象与实测证据**：模型在 Windows 上尝试执行 `ls -la && find . -name "demo.txt"` 时，底层经 `cmd.exe` 返回报错，stderr 中文存在编码乱码。**（注：上游 `0686dc56` 仅将云端 `xxl-ai-api` 的 `RuntimeToolFactory` 改为优先使用 Git Bash，Desk 端 `shell.ts` 尚未修复。）**
  - **关联源码**：`xxl-ai-desk/src/modules/harness/worker/tool/shell.ts`
  - **建议修复方向**：Windows 下子进程执行时统一解码（如按系统代码页/GBK 转 UTF-8 或注入 UTF-8 代码页 `chcp 65001`），并在工具说明/系统提示中明确 Windows 使用原生命令（如 `dir` / PowerShell）。
  - **修复验收点**：Windows 下 `bash` 触发命令不存在报错时，返回可读中文错误信息无乱码。

- [ ] **`TODO-11`【稳定性与易用性】二期补充的 3 项小改进**
  - **来源与复现状态**：Phase-2 实测发现。
  - **现象与实测证据**：
    1. **超短会话自动摘要失败（已于上游 `42adedeb` 修复）**：`2026-12-21.log` 记录 `sess=12` 连续两次触发 `[session-summary] 压缩失败 ... 会话摘要生成失败`（而 `sess=6~11` 均成功），疑似极短回复配合推理模型返回空正文；上游 `42adedeb` 已移除默认 `maxTokens` 限制、补齐异常/截断终态处理并兼容推理模型默认思考参数（及失败诊断日志）；
    2. **引导配置静默回退**：`paths.ts#readConfig()` 在 `xxl-ai-desk-config.json` 解析失败（如 PowerShell 5.1 写入带 UTF-8 BOM）时静默回退默认库且无告警日志；
    3. **`desk:fs:write` 仅支持覆盖已存在文件**：`fsService.ts#writeFile` 先调用 `stat(file)` 且传相对路径时直接报错 `仅可访问项目目录内的文件`。
  - **关联源码**：
    - `xxl-ai-desk/src/modules/harness/worker/session/summary.ts`
    - `xxl-ai-desk/src/modules/common/main/config/paths.ts`
    - `xxl-ai-desk/src/modules/toolPanel/file/main/fsService.ts`
  - **建议修复方向**：摘要生成增加空正文兼容与合理跳过阈值；`readConfig()` 去除 UTF-8 BOM 并在解析失败时输出 `log.warn`；`fsService.ts` 在契约注释/报错信息中明确绝对路径与覆盖语义。
  - **修复验收点**：超短会话不反复刷摘要失败告警；带 BOM 配置文件可正常解析或打印明确告警；`fs:write` 错误信息清晰可读。

---

## 四、人工待补签与构建注意事项

### 1. 待人工补签项（CDP 无法覆盖）
- [ ] OS 原生弹窗实测：聊天附件上传、知识库文档上传、文件交付卡片「另存为」、新建项目选目录弹窗。
- [ ] 窗口原生交互实测：顶栏拖拽区（`-webkit-app-region: drag`）、系统默认应用打开交付文件。
- [ ] 多模态能力实测：图片附件上传识别与 `browser_read(screenshot)`（Phase-2 因模型未配多模态标签按约定跳过）。

### 2. 环境与构建陷阱提醒
- **严禁仅凭 `electron-vite dev` 产物直接跑端到端验收**：`dev` 模式不刷新 `xxl-ai-desk/out/renderer/index.html`，可能残留旧版本前端产物（Run #1 初期曾踩中残留 `2.0.1` 旧页面）。版本验收/打包前请执行全量 `npm run build` 并确认 `out/{main,preload,renderer}` 时间戳一致。
- **Windows 自动化写入 `xxl-ai-desk-config.json` 须避免 UTF-8 BOM**：PowerShell 5.1 的 `Set-Content -Encoding UTF8` 默认写入 BOM，在 `TODO-11` 修复前建议统一用 Python 无 BOM 写入。
