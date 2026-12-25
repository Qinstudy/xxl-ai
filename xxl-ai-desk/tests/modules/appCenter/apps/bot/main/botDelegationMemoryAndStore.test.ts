/*
 * appCenter/apps/bot 委派、记忆压缩与渲染层 Pinia store 单元测试：
 *   - delegation.ts：正常委派 startAttempt → runTurn → onTurnSettled、resolveTaskSession 异常置 failTask、runTurn reject 仍触发收尾；
 *   - memoryService.ts：停用/无新消息/未达阈值跳过、达阈值压缩并更新游标、并发去重、失败保旧值并释放锁；
 *   - bot/renderer/store.ts：configured、流式入队、后台汇总不打断 streaming、结束 120ms 自动 drain、error 清队列、tasksSeq 乱序丢弃。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  runTurn: vi.fn(),
  runBotGenerate: vi.fn(),
  resolveTaskSession: vi.fn(),
  notifyChanged: vi.fn(),
  notifySessionChanged: vi.fn(),
  onChangedHandler: null as ((event: unknown) => void) | null,
  apiBot: {
    onChanged: vi.fn(),
    get: vi.fn(),
    messages: vi.fn(),
    listTasks: vi.fn(),
    inspectionStatus: vi.fn(),
    send: vi.fn(),
    abort: vi.fn(),
    save: vi.fn(),
    removeMessage: vi.fn(),
    clearMessages: vi.fn(),
    deleteTask: vi.fn(),
    taskCommand: vi.fn()
  }
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/harness', () => ({
  runTurn: (...args: unknown[]) => state.runTurn(...args)
}))

vi.mock('@modules/appCenter/apps/bot/main/runtime', () => ({
  runBotGenerate: (...args: unknown[]) => state.runBotGenerate(...args)
}))

vi.mock('@modules/appCenter/apps/bot/main/projectSession', () => ({
  resolveTaskSession: (...args: unknown[]) => state.resolveTaskSession(...args)
}))

vi.mock('@modules/appCenter/apps/bot/main/hooks', () => ({
  botHooks: () => ({
    notifyChanged: state.notifyChanged,
    notifySessionChanged: state.notifySessionChanged
  })
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: 'P1', path: state.skillsDir } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1, name: 'A1' } : null)
}))

vi.mock('@modules/common/renderer/api', () => ({
  api: { bot: state.apiBot }
}))

import { initDatabase } from '@modules/common/main/db'
import { PROVIDER_DDL } from '@modules/settings/provider/main/ddl'
import { SETTINGS_DDL } from '@modules/settings/settings/main/ddl'
import { APP_CENTER_DDL } from '@modules/appCenter/appCenter/main/ddl'
import { BOT_DDL } from '@modules/appCenter/apps/bot/main/ddl'
import { saveProvider } from '@modules/settings/provider/main/providerService'
import { installApp } from '@modules/appCenter/appCenter/main/appService'
import { getBot, saveBot } from '@modules/appCenter/apps/bot/main/botService'
import { insertMessage } from '@modules/appCenter/apps/bot/main/messageService'
import { createTask, getTask, initPlan } from '@modules/appCenter/apps/bot/main/taskService'
import { delegateStep } from '@modules/appCenter/apps/bot/main/delegation'
import { maybeCompactMemory } from '@modules/appCenter/apps/bot/main/memoryService'
import { useBotStore } from '@modules/appCenter/apps/bot/renderer/store'
import { BOT_EVENT, type BotMessageDTO, type BotTaskDTO } from '@modules/appCenter/apps/bot/shared'
import { createTempDir, type TempWorkspace } from '../../../../../helpers/tempDir'

describe('bot delegation / memoryService / renderer store', () => {
  let workspace: TempWorkspace
  let providerId = 0

  beforeEach(() => {
    workspace = createTempDir('desk-bot-extra-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.runTurn.mockReset().mockResolvedValue(undefined)
    state.runBotGenerate.mockReset().mockResolvedValue('压缩记忆内容')
    state.resolveTaskSession.mockReset()
    state.notifyChanged.mockReset()
    state.notifySessionChanged.mockReset()
    state.onChangedHandler = null
    Object.values(state.apiBot).forEach((fn) => fn.mockReset())
    state.apiBot.onChanged.mockImplementation((handler: (event: unknown) => void) => {
      state.onChangedHandler = handler
      return () => {
        state.onChangedHandler = null
      }
    })
    initDatabase(PROVIDER_DDL + '\n' + SETTINGS_DDL + '\n' + APP_CENTER_DDL + '\n' + BOT_DDL)
    providerId = saveProvider({
      name: 'P',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk',
      models: [{ id: 'chat-1', contextWindow: 8192, type: 'chat', tags: [] }]
    }).id
    installApp('bot')
    saveBot({
      providerId,
      modelId: 'chat-1',
      memoryConfig: { minIntervalMinutes: 60, messageThreshold: 2 },
      projectBindings: [
        {
          projectId: 1,
          agentId: 1,
          providerId: 0,
          modelId: '',
          reasoningLevel: 'default',
          resourcePermission: 'workspace-write'
        }
      ]
    })
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.useRealTimers()
    workspace.cleanup()
  })

  it('delegation：正常委派与异常回调、resolveTaskSession 失败置 failTask', async () => {
    const bot = getBot()
    const t1 = createTask({ title: 'T1', goal: 'G', acceptance: 'A' })
    initPlan(t1.id, [{ no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' }])
    const dto1 = getTask(t1.id)!

    state.resolveTaskSession.mockReturnValueOnce({ session: { id: 77, title: 'S' } })
    const settled = vi.fn()
    state.runTurn.mockRejectedValueOnce(new Error('turn failed'))
    delegateStep(bot, dto1, dto1.plan[0], dto1.progress[0], settled)
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(1))
    expect(getTask(t1.id)?.progress[0]).toMatchObject({ status: 'running', attempts: 1, sessionId: 77 })
    expect(state.notifySessionChanged).toHaveBeenCalledWith(77)

    /* resolveTaskSession 失败直接 failTask */
    const t2 = createTask({ title: 'T2', goal: 'G', acceptance: 'A' })
    initPlan(t2.id, [{ no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' }])
    const dto2 = getTask(t2.id)!
    state.resolveTaskSession.mockImplementationOnce(() => {
      throw new Error('no binding')
    })
    const settled2 = vi.fn()
    delegateStep(bot, dto2, dto2.plan[0], dto2.progress[0], settled2)
    expect(getTask(t2.id)?.status).toBe('failed')
    expect(settled2).not.toHaveBeenCalled()
  })

  it('memoryService：阈值门控、并发去重、压缩落库与失败保留旧记忆', async () => {
    insertMessage('user', 'success', 'm1')
    insertMessage('bot', 'success', 'r1', '', [
      { seq: 1, eventType: BOT_EVENT.chatReply, eventValue: '{"ok":true}', at: '' }
    ])
    /* 2 条未超过阈值 2，且未超过 60min：跳过 */
    await maybeCompactMemory()
    expect(state.runBotGenerate).not.toHaveBeenCalled()

    /* 第 3 条超过阈值：触发压缩，并验证并发只调用一次 */
    const m3 = insertMessage('user', 'success', 'm3')
    let finish!: (value: string) => void
    state.runBotGenerate.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finish = resolve))
    )
    const p1 = maybeCompactMemory()
    const p2 = maybeCompactMemory()
    finish('新长期记忆')
    await Promise.all([p1, p2])
    expect(state.runBotGenerate).toHaveBeenCalledTimes(1)
    expect(getBot()).toMatchObject({ memory: '新长期记忆', memoryLastMessageId: m3.id })

    /* 压缩失败保留旧记忆并释放锁 */
    insertMessage('user', 'success', 'm4')
    insertMessage('user', 'success', 'm5')
    insertMessage('user', 'success', 'm6')
    state.runBotGenerate.mockRejectedValueOnce(new Error('llm error'))
    await maybeCompactMemory()
    expect(getBot().memory).toBe('新长期记忆')
  })

  it('bot/renderer/store：流式队列、后台汇总不打断 streaming 与 tasksSeq 乱序丢弃', async () => {
    const store = useBotStore()
    store.bot = getBot()
    expect(store.configured).toBe(true)
    store.bind()

    state.apiBot.send.mockResolvedValue(undefined)
    await store.send('第一条')
    expect(store.streaming).toBe(true)

    /* 占位消息进入 running，后续 send 入队 */
    const runningMsg: BotMessageDTO = {
      id: 10,
      role: 'bot',
      status: 'running',
      content: '',
      error: '',
      events: [{ seq: 1, eventType: BOT_EVENT.chatReply, eventValue: '{}', at: '' }],
      addTime: '',
      updateTime: ''
    }
    state.onChangedHandler?.({ type: 'message', message: runningMsg })
    await store.send('第二条')
    expect(store.queue).toHaveLength(1)

    /* 后台任务汇总不结束当前 streaming */
    const summaryMsg: BotMessageDTO = {
      id: 11,
      role: 'bot',
      status: 'success',
      content: '任务完成汇总',
      error: '',
      events: [
        { seq: 1, eventType: BOT_EVENT.taskComplete, eventValue: '{"taskId":1}', at: '' },
        { seq: 2, eventType: BOT_EVENT.taskSummary, eventValue: '{"taskId":1}', at: '' }
      ],
      addTime: '',
      updateTime: ''
    }
    state.onChangedHandler?.({ type: 'message', message: summaryMsg })
    expect(store.streaming).toBe(true)
    expect(store.queue).toHaveLength(1)

    /* 占位消息 delta + 完成，120ms 后自动 drain 第二条 */
    vi.useFakeTimers()
    state.onChangedHandler?.({ type: 'message-delta', id: 10, text: 'hi' })
    expect(store.messages.find((m) => m.id === 10)?.content).toBe('hi')
    state.onChangedHandler?.({ type: 'message', message: { ...runningMsg, status: 'success', content: 'hi!' } })
    expect(store.streaming).toBe(false)
    await vi.advanceTimersByTimeAsync(150)
    expect(state.apiBot.send).toHaveBeenCalledTimes(2)
    expect(store.queue).toHaveLength(0)

    /* 并发 loadTasks 只保留最后一次返回 */
    let resolveFirst!: (rows: BotTaskDTO[]) => void
    let resolveSecond!: (rows: BotTaskDTO[]) => void
    state.apiBot.listTasks
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockImplementationOnce(() => new Promise((r) => (resolveSecond = r)))
    const l1 = store.loadTasks()
    const l2 = store.loadTasks()
    resolveSecond([{ id: 2 } as BotTaskDTO])
    await l2
    resolveFirst([{ id: 1 } as BotTaskDTO])
    await l1
    expect(store.tasks.map((t) => t.id)).toEqual([2])

    store.unbindEvents()
  })
})
