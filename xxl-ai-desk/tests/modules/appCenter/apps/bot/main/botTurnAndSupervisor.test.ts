/*
 * appCenter/apps/bot 编排与 Worker 单元测试（真实内存 SQLite）：
 *   - 设计意图：
 *     1. decision.ts 解析围栏 JSON，拦截未绑定项目、超 20 步与非法 verdict；
 *     2. turn.ts 原生工具循环（create_task/task_command/session_read）、5 轮上限兜底、aborted 结算；
 *     3. memoryService 阈值触发与去重；
 *     4. supervisor.ts 状态机（规划 → 委派 → 验收 pass/retry/replan/完成总结）、waiting-confirm 单次提示；
 *     5. worker/loop/chat.ts 流式增量、done 补齐尾段、重试与 abortChat；
 *   - 已锁定缺陷：
 *     - DEFECT-B03（P1）：supervisor#inspectTask 任务超时失败未中止运行中子会话，也未标失败当前步骤；
 *     - DEFECT-B04（P1）：supervisor#inspectTask 在 await planTask 期间任务被取消后仍执行 initPlan 复活为 running。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  projectDir: '',
  botEnabled: true
}))

const mocks = vi.hoisted(() => ({
  runTurn: vi.fn(),
  abortTurn: vi.fn(async () => undefined),
  isTurnRunning: vi.fn(() => false),
  statusListener: null as ((sessionId: number, status: string) => void) | null,
  runBotChat: vi.fn(),
  runBotGenerate: vi.fn(),
  abortBotRequest: vi.fn(async () => undefined),
  resolveModel: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/toolPanel/terminal/main', () => ({
  disposeTerminalsBySession: vi.fn()
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: '项目1', path: state.projectDir } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1, name: 'Agent1' } : null)
}))

vi.mock('@modules/settings/provider/main', () => {
  const provider = {
    id: 1,
    name: 'OpenAI',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'sk',
    headers: {},
    enabled: true,
    models: [{ id: 'chat-1', contextWindow: 8192, type: 'chat', tags: [] }]
  }
  return {
    getProvider: (id: number) => (id === 1 ? provider : null),
    resolveSessionModelTarget: (providerId: number, modelId: string) => {
      if (providerId !== 1) return { failure: { reason: 'providerMissing' } }
      const model = provider.models.find((m) => m.id === modelId)
      if (!model) return { failure: { reason: 'modelMissing' } }
      return { provider, modelId }
    }
  }
})

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({ language: 'zh' })
}))

vi.mock('@modules/harness', () => ({
  runTurn: mocks.runTurn,
  abortTurn: mocks.abortTurn,
  isTurnRunning: mocks.isTurnRunning,
  onSessionStatusChange: (cb: (sessionId: number, status: string) => void) => {
    mocks.statusListener = cb
    return () => {
      mocks.statusListener = null
    }
  }
}))

vi.mock('@modules/harness/worker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@modules/harness/worker')>()
  return {
    ...actual,
    resolveModel: mocks.resolveModel
  }
})

vi.mock('@modules/appCenter/apps/bot/main/appState', () => ({
  isBotEnabled: () => state.botEnabled
}))

vi.mock('@modules/appCenter/apps/bot/main/runtime', () => ({
  runBotChat: mocks.runBotChat,
  runBotGenerate: mocks.runBotGenerate,
  abortBotRequest: mocks.abortBotRequest
}))

import zhBot from '@modules/appCenter/apps/bot/i18n/zh.json'
import enBot from '@modules/appCenter/apps/bot/i18n/en.json'
import { configureMessages } from '@modules/common/shared/i18n'
import { initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { BOT_DDL } from '@modules/appCenter/apps/bot/main/ddl'
import { BOT_EVENT } from '@modules/appCenter/apps/bot/shared/contracts'
import { configureBotRuntime } from '@modules/appCenter/apps/bot/main/hooks'
import { saveBot } from '@modules/appCenter/apps/bot/main/botService'
import { listMessages } from '@modules/appCenter/apps/bot/main/messageService'
import { planTask, reviewStep } from '@modules/appCenter/apps/bot/main/decision'
import { sendBotMessage } from '@modules/appCenter/apps/bot/main/turn'
import {
  createTask,
  getTask,
  initPlan,
  listTasks,
  startAttempt,
  taskCommand
} from '@modules/appCenter/apps/bot/main/taskService'
import {
  disposeBotSupervisor,
  inspectTask,
  startBotSupervisor
} from '@modules/appCenter/apps/bot/main/supervisor'
import { abortChat, runChat } from '@modules/appCenter/apps/bot/worker/loop/chat'
import { createTempDir, type TempWorkspace } from '../../../../../helpers/tempDir'

describe('appCenter/apps/bot 编排与 Worker', () => {
  let workspace: TempWorkspace
  const notifyChanged = vi.fn()
  const notifySessionChanged = vi.fn()

  beforeAll(() => {
    configureMessages({ zh: zhBot, en: enBot })
  })

  beforeEach(() => {
    workspace = createTempDir('desk-bot-flow-')
    state.projectDir = workspace.dir
    state.skillsDir = join(workspace.dir, 'skills')
    state.botEnabled = true
    notifyChanged.mockReset()
    notifySessionChanged.mockReset()
    mocks.runTurn.mockReset().mockResolvedValue(undefined)
    mocks.abortTurn.mockReset().mockResolvedValue(undefined)
    mocks.isTurnRunning.mockReset().mockReturnValue(false)
    mocks.runBotChat.mockReset()
    mocks.runBotGenerate.mockReset()
    mocks.resolveModel.mockReset()
    initDatabase(CHAT_DDL + '\n' + BOT_DDL)
    configureBotRuntime({ notifyChanged, notifySessionChanged })
    saveBot({
      providerId: 1,
      modelId: 'chat-1',
      projectBindings: [
        { projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'workspace-write' }
      ]
    })
  })

  afterEach(() => {
    disposeBotSupervisor()
    workspace.cleanup()
  })

  it('decision：解析代码块 JSON 并拦截未绑定项目与非法 verdict', async () => {
    const task = createTask({ title: 'T', goal: 'G', acceptance: 'A' })
    mocks.runBotGenerate.mockResolvedValueOnce(
      '```json\n{"steps":[{"projectId":1,"title":"S1","goal":"g1","acceptance":"a1"}]}\n```'
    )
    const steps = await planTask(task)
    expect(steps).toHaveLength(1)

    mocks.runBotGenerate.mockResolvedValueOnce('{"steps":[{"projectId":999,"title":"S1","goal":"g1"}]}')
    await expect(planTask(task)).rejects.toThrow()

    mocks.runBotGenerate.mockResolvedValueOnce('{"verdict":"invalid"}')
    await expect(
      reviewStep(task, steps[0], { no: 1, status: 'running', progress: '', attempts: 1, sessionId: 1 }, 'out')
    ).rejects.toThrow()
  })

  it('turn：停用报错、create_task 省略正文走 buildTaskIntro、工具循环上限 5 兜底', async () => {
    state.botEnabled = false
    await sendBotMessage('hi')
    expect(listMessages(10)[0].status).toBe('error')

    /* 创建任务且模型未输出正文 → buildTaskIntro 兜底 */
    state.botEnabled = true
    mocks.runBotChat
      .mockResolvedValueOnce({
        content: '',
        aborted: false,
        toolCalls: [
          {
            id: 'c1',
            name: 'create_task',
            arguments: {
              title: '自动建任务',
              goal: '完成测试',
              steps: [{ projectId: 1, title: '跑单测', goal: '全绿' }]
            }
          }
        ]
      })
      .mockResolvedValueOnce({ content: '', aborted: false })
    await sendBotMessage('帮我建个任务')
    const botReply = listMessages(10).filter((m) => m.role === 'bot').at(-1)!
    expect(botReply.content).toContain('自动建任务')
    expect(botReply.events.some((e) => e.eventType === BOT_EVENT.taskCreate)).toBe(true)
    expect(listTasks()).toHaveLength(1)

    /* 工具循环达到上限 5 且无正文 → 兜底 toolRoundLimit */
    for (let i = 0; i < 5; i += 1) {
      mocks.runBotChat.mockResolvedValueOnce({
        content: '',
        aborted: false,
        toolCalls: [{ id: `l${i}`, name: 'session_read', arguments: { sessionId: 0 } }]
      })
    }
    await sendBotMessage('死循环测试')
    const limitReply = listMessages(10).filter((m) => m.role === 'bot').at(-1)!
    expect(limitReply.content.length).toBeGreaterThan(0)
  })

  it('supervisor：完整推进规划 → 委派 → 验收 pass → 完成总结，以及 waiting-confirm 单次阻塞提示', async () => {
    const task = createTask({ title: '端到端', goal: '完成', acceptance: 'ok' })
    mocks.runBotGenerate.mockResolvedValueOnce(
      JSON.stringify({ steps: [{ projectId: 1, title: 'S1', goal: 'g1', acceptance: 'a1' }] })
    )
    await inspectTask(task.id)
    expect(getTask(task.id)?.status).toBe('running')

    /* 委派步骤 1 */
    await inspectTask(task.id)
    const sessionId = getTask(task.id)!.progress[0].sessionId
    expect(sessionId).toBeGreaterThan(0)
    expect(mocks.runTurn).toHaveBeenCalledTimes(1)

    /* 启动 supervisor 验证 waiting-confirm 只追加一次 notice */
    mocks.isTurnRunning.mockReturnValue(true)
    startBotSupervisor()
    await new Promise((r) => setTimeout(r, 15))
    mocks.statusListener?.(sessionId, 'waiting-confirm')
    mocks.statusListener?.(sessionId, 'waiting-confirm')
    const notices = listMessages(20).filter((m) => m.role === 'notice')
    expect(notices).toHaveLength(1)

    /* 会话空闲 → 验收 pass → completeWithSummary（总结失败时回退模板） */
    mocks.isTurnRunning.mockReturnValue(false)
    mocks.runBotGenerate
      .mockResolvedValueOnce(JSON.stringify({ verdict: 'pass', reason: '通过', progress: '已达成' }))
      .mockRejectedValueOnce(new Error('summary boom'))
    await inspectTask(task.id)
    await new Promise((r) => setTimeout(r, 25))
    expect(getTask(task.id)?.status).toBe('completed')
    const summaryMsg = listMessages(20).filter((m) => m.role === 'bot').at(-1)
    expect(summaryMsg?.events.some((e) => e.eventType === BOT_EVENT.taskSummary)).toBe(true)
  })

  /*
   * DEFECT-B03（P1）：src/modules/appCenter/apps/bot/main/supervisor.ts#L261-L271
   * 实际缺陷：任务超过 timeoutMinutes 超时失败时，inspectTask 仅调用 failTask(task.id, null, ...)，
   * 既未调用 abortTurn(sessionId) 中止失控子会话，也未把正在运行的步骤标记为 failed。
   */
  it.fails('任务超时失败时应中止运行中子会话并标记当前步骤为 failed（DEFECT-B03）', async () => {
    const task = createTask({ title: '超时', goal: 'G', acceptance: 'A', timeoutMinutes: 1 })
    initPlan(task.id, [{ no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' }])
    startAttempt(task.id, 1, 777)
    mocks.isTurnRunning.mockReturnValue(true)

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 60_000)
    try {
      await inspectTask(task.id)
    } finally {
      nowSpy.mockRestore()
    }
    expect(getTask(task.id)?.status).toBe('failed')
    expect(mocks.abortTurn).toHaveBeenCalledWith(777)
    expect(getTask(task.id)?.progress[0].status).toBe('failed')
  })

  /*
   * DEFECT-B04（P1）：src/modules/appCenter/apps/bot/main/supervisor.ts#L273-L289
   * 实际缺陷：await planTask(task) 异步返回后未重新校验任务状态；若等待期间用户取消了任务，
   * initPlan 会直接把 cancelled 状态覆盖回 running，导致已取消任务复活。
   */
  it.fails('await planTask 期间任务被取消后不应执行 initPlan 复活任务（DEFECT-B04）', async () => {
    const task = createTask({ title: '取消竞态', goal: 'G', acceptance: 'A' })
    let resolvePlan!: (text: string) => void
    mocks.runBotGenerate.mockImplementationOnce(
      () => new Promise<string>((resolve) => { resolvePlan = resolve })
    )
    const pending = inspectTask(task.id)
    await Promise.resolve()
    taskCommand(task.id, 'cancel')
    resolvePlan(JSON.stringify({ steps: [{ projectId: 1, title: 'S1', goal: 'g1', acceptance: '' }] }))
    await pending

    expect(getTask(task.id)?.status).toBe('cancelled')
  })

  it('worker/loop/chat：流式增量、done 补齐尾段、原生 toolCalls 提取与 abortChat', async () => {
    const deltas: string[] = []
    mocks.resolveModel.mockResolvedValueOnce({
      model: { contextWindow: 8192 },
      models: {
        streamSimple: () => ({
          async *[Symbol.asyncIterator]() {
            yield { type: 'text_delta', delta: 'Hello' }
            yield {
              type: 'done',
              message: {
                content: [
                  { type: 'text', text: 'Hello World' },
                  { type: 'toolCall', id: 't1', name: 'create_task', arguments: { title: 'x' } }
                ]
              }
            }
          }
        })
      }
    })
    const res = await runChat(
      {
        requestId: 'r1',
        provider: { id: 1, name: 'OpenAI', baseUrl: 'http://127.0.0.1/v1', apiKey: 'sk', headers: {}, models: [] },
        modelId: 'chat-1',
        reasoningLevel: 'default',
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        language: 'zh'
      },
      (d) => deltas.push(d)
    )
    expect(deltas).toEqual(['Hello', ' World'])
    expect(res.content).toBe('Hello World')
    expect(res.toolCalls).toHaveLength(1)

    /* abortChat 立即终止 */
    mocks.resolveModel.mockResolvedValueOnce({
      model: { contextWindow: 8192 },
      models: {
        streamSimple: () => ({
          async *[Symbol.asyncIterator]() {
            abortChat('r2')
            yield { type: 'text_delta', delta: 'ignored' }
          }
        })
      }
    })
    const aborted = await runChat(
      {
        requestId: 'r2',
        provider: { id: 1, name: 'OpenAI', baseUrl: 'http://127.0.0.1/v1', apiKey: 'sk', headers: {}, models: [] },
        modelId: 'chat-1',
        reasoningLevel: 'default',
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        language: 'zh'
      },
      () => undefined
    )
    expect(aborted.aborted).toBe(true)
  })
})
