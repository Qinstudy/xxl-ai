/*
 * appCenter/apps/bot/main 服务与任务状态机单元测试（真实内存 SQLite）：
 *   - 设计意图：
 *     1. botService 懒创建 id=1、长度/阈值/巡检间隔/绑定必填校验；
 *     2. messageService 正序/上限、listMessagesAfter 隔离同步消息、appendChatReply 挂载事件；
 *     3. projectSession 按优先级复用会话、readBoundSessionTranscript 校验绑定与 12000 字符截断；
 *     4. taskService 完整生命周期（create/initPlan/startAttempt/settlePass/settleRetry/fail/complete/delete/command）；
 *   - 已锁定缺陷：
 *     - DEFECT-B01（P0）：taskService#applyReplan 未按 item.no 匹配旧进度，会串写 Step 2 进度并误标新追加同名步骤为 success；
 *     - DEFECT-B02（P2）：botService#saveBot 未校验模型类型为 chat，允许保存 embedding 作为对话模型；
 *     - DEFECT-B05（P2）：taskService#taskCommand('retry') 对运行中任务始终返回 0，未返回待中止的子会话 ID。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  projectDir: ''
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
  getProject: (id: number) =>
    id === 1
      ? { id: 1, name: '项目1', path: state.projectDir }
      : id === 2
        ? { id: 2, name: '未绑定项目', path: state.projectDir }
        : null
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
    models: [
      { id: 'chat-1', contextWindow: 8192, type: 'chat', tags: [] },
      { id: 'embed-1', contextWindow: 8192, type: 'embedding', tags: [] }
    ]
  }
  return {
    getProvider: (id: number) => (id === 1 ? provider : null),
    resolveSessionModelTarget: (providerId: number, modelId: string) => {
      if (providerId !== 1) return { failure: { reason: 'providerMissing' } }
      const model = provider.models.find((m) => m.id === modelId)
      if (!model) return { failure: { reason: 'modelMissing' } }
      if (model.type !== 'chat') return { failure: { reason: 'modelNotChat', modelId } }
      return { provider, modelId }
    }
  }
})

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({ language: 'zh' })
}))

import zhBot from '@modules/appCenter/apps/bot/i18n/zh.json'
import enBot from '@modules/appCenter/apps/bot/i18n/en.json'
import { configureMessages } from '@modules/common/shared/i18n'
import { initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { createSession, replaceTurnMessages, startTurn } from '@modules/chat/main/sessionService'
import { BOT_DDL } from '@modules/appCenter/apps/bot/main/ddl'
import { BOT_EVENT, BOT_SESSION_READ_MAX_CHARS } from '@modules/appCenter/apps/bot/shared/contracts'
import { getBot, saveBot, saveMemory } from '@modules/appCenter/apps/bot/main/botService'
import {
  appendChatReply,
  appendNotice,
  clearMessages,
  deleteMessages,
  insertMessage,
  listMessages,
  listMessagesAfter
} from '@modules/appCenter/apps/bot/main/messageService'
import {
  readBoundSessionTranscript,
  resolveTaskSession
} from '@modules/appCenter/apps/bot/main/projectSession'
import {
  applyReplan,
  completeTask,
  countProgressFail,
  createTask,
  currentStepOf,
  deleteTask,
  failTask,
  getTask,
  initPlan,
  listRunnableTasks,
  settlePass,
  settleRetry,
  startAttempt,
  taskCommand
} from '@modules/appCenter/apps/bot/main/taskService'
import { createTempDir, type TempWorkspace } from '../../../../../helpers/tempDir'
import { makeAssistantTurnInput } from '../../../../../helpers/sqlite'

describe('appCenter/apps/bot/main（服务与任务状态机）', () => {
  let workspace: TempWorkspace

  beforeAll(() => {
    configureMessages({ zh: zhBot, en: enBot })
  })

  beforeEach(() => {
    workspace = createTempDir('desk-bot-svc-')
    state.projectDir = workspace.dir
    state.skillsDir = join(workspace.dir, 'skills')
    initDatabase(CHAT_DDL + '\n' + BOT_DDL)
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('botService：懒创建、参数边界校验、绑定去重与 saveMemory', () => {
    const initial = getBot()
    expect(initial.id).toBe(1)

    expect(() =>
      saveBot({ providerId: 1, modelId: 'chat-1', projectBindings: [] })
    ).toThrow()
    expect(() =>
      saveBot({
        providerId: 1,
        modelId: 'chat-1',
        inspectionIntervalSeconds: 2,
        projectBindings: [{ projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'workspace-write' }]
      })
    ).toThrow()

    const saved = saveBot({
      name: '小助手',
      providerId: 1,
      modelId: 'chat-1',
      inspectionIntervalSeconds: 15,
      projectBindings: [
        { projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'workspace-write' },
        { projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'read-only' }
      ]
    })
    expect(saved.projectBindings).toHaveLength(1)
    saveMemory('长期记忆', 42)
    expect(getBot()).toMatchObject({ memory: '长期记忆', memoryLastMessageId: 42 })
  })

  /*
   * DEFECT-B02（P2）：src/modules/appCenter/apps/bot/main/botService.ts#L204-L215
   * 实际缺陷：saveBot 仅检查 provider.models.some(id === modelId)，未复用 isSessionModel 拒绝
   * embedding 类型模型，导致配置页可保存非法主对话模型，运行时才报 modelNotChat。
   */
  it.fails('saveBot 应拒绝非 chat 类型模型作为 Bot 对话模型（DEFECT-B02）', () => {
    expect(() =>
      saveBot({
        providerId: 1,
        modelId: 'embed-1',
        projectBindings: [
          { projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'workspace-write' }
        ]
      })
    ).toThrow()
  })

  it('messageService：历史隔离、appendChatReply、删除与清空', () => {
    const u = insertMessage('user', 'success', 'hi')
    appendNotice('阻塞提示')
    insertMessage('bot', 'success', '纯同步', '', [
      { seq: 1, eventType: BOT_EVENT.taskComplete, eventValue: '{"taskId":1}', at: '' }
    ])
    const reply = appendChatReply('完成汇总', [
      { eventType: BOT_EVENT.taskSummary, eventValue: { taskId: 1 } }
    ])

    expect(listMessages(10)).toHaveLength(4)
    expect(listMessagesAfter(0).map((m) => m.id)).toEqual([u.id, reply.id])
    deleteMessages([u.id])
    expect(listMessages(10)).toHaveLength(3)
    clearMessages()
    expect(listMessages(10)).toEqual([])
  })

  it('projectSession：会话复用优先级、triggerType=bot 与 12000 字符尾部截断', () => {
    const bot = saveBot({
      providerId: 1,
      modelId: 'chat-1',
      projectBindings: [
        { projectId: 1, agentId: 1, providerId: 0, modelId: '', reasoningLevel: 'default', resourcePermission: 'workspace-write' }
      ]
    })
    const task = createTask({ title: 'T', goal: 'G', acceptance: 'A' })
    initPlan(task.id, [
      { no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' },
      { no: 2, projectId: 1, title: 'S2', goal: 'g2', acceptance: '' }
    ])
    const created = resolveTaskSession(bot, getTask(task.id)!, getTask(task.id)!.plan[0], getTask(task.id)!.progress[0])
    expect(created.session.triggerType).toBe('bot')
    startAttempt(task.id, 1, created.session.id)
    settlePass(task.id, 1, 'done')

    /* 步骤 2 同项目同 Agent：自动复用步骤 1 的会话 */
    const reused = resolveTaskSession(bot, getTask(task.id)!, getTask(task.id)!.plan[1], getTask(task.id)!.progress[1])
    expect(reused.session.id).toBe(created.session.id)

    /* 未绑定项目会话禁止读取 */
    const unbound = createSession({ projectId: 2, agentId: 1 })
    expect(() => readBoundSessionTranscript(bot, unbound.id)).toThrow()

    /* 超长正文截断保留最近 12000 字符 */
    const longText = `${'A'.repeat(BOT_SESSION_READ_MAX_CHARS + 500)}TAIL_MARKER`
    const turn = startTurn(created.session.id, longText, [], 1_700_000_000_000)
    replaceTurnMessages(created.session.id, turn, [
      makeAssistantTurnInput({ text: 'ok', stopReason: 'stop', durationMs: 10 })
    ])
    const transcript = readBoundSessionTranscript(bot, created.session.id)
    expect(transcript).toContain('TAIL_MARKER')
    expect(transcript.length).toBeLessThan(BOT_SESSION_READ_MAX_CHARS + 200)
  })

  it('taskService：完整生命周期、replanned 保留重规划计数、cancel 与 deleteTask', () => {
    const task = createTask({ title: '任务A', goal: '目标A', acceptance: '验收A' })
    expect(listRunnableTasks()).toHaveLength(1)
    initPlan(task.id, [
      { no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' },
      { no: 2, projectId: 1, title: 'S2', goal: 'g2', acceptance: '' }
    ])
    expect(currentStepOf(getTask(task.id)!)?.plan.no).toBe(1)

    startAttempt(task.id, 1, 101)
    settleRetry(task.id, 1, '再试')
    expect(getTask(task.id)?.progress[0]).toMatchObject({ status: 'pending', attempts: 1 })

    startAttempt(task.id, 1, 101)
    settlePass(task.id, 1, 'ok')
    expect(getTask(task.id)?.progressPercent).toBe(50)

    expect(countProgressFail(task.id)).toBe(1)
    expect(applyReplan(task.id, [{ no: 1, projectId: 1, title: '新S2', goal: 'g2b', acceptance: '' }])).toBe(1)
    expect(getTask(task.id)?.replanCount).toBe(1)

    startAttempt(task.id, 2, 102)
    expect(taskCommand(task.id, 'cancel')).toBe(102)
    expect(getTask(task.id)?.status).toBe('cancelled')

    expect(taskCommand(task.id, 'retry')).toBe(0)
    expect(getTask(task.id)?.status).toBe('pending')

    completeTask(task.id)
    expect(getTask(task.id)?.status).toBe('completed')

    failTask(task.id, 1, 'boom')
    expect(getTask(task.id)?.status).toBe('failed')
    expect(deleteTask(task.id)).toBe(0)
    expect(getTask(task.id)).toBeNull()
  })

  /*
   * DEFECT-B01（P0）：src/modules/appCenter/apps/bot/main/taskService.ts#L285-L295
   * 实际缺陷：applyReplan 构造 mergedProgress 时使用 `progress.find(item => item.status === 'success' && keptPlan.some(...))`，
   * 未把 item 与 keptPlan 按步骤号 no 关联。导致：
   *   1) 保留 ≥2 个已成功步骤时，Step 2 会错误覆盖为 Step 1 的 progress 与 sessionId；
   *   2) 当重规划追加的新步骤与已成功步骤同 (projectId, title) 时，新步骤会被直接标成 'success' 而跳过执行。
   */
  it.fails('applyReplan 应保留各成功步骤自身进度/会话，且新追加同名步骤保持 pending（DEFECT-B01）', () => {
    const task = createTask({ title: '重规划P0', goal: 'G', acceptance: 'A' })
    initPlan(task.id, [
      { no: 1, projectId: 1, title: '准备', goal: 'g1', acceptance: '' },
      { no: 2, projectId: 1, title: '构建', goal: 'g2', acceptance: '' }
    ])
    startAttempt(task.id, 1, 11)
    settlePass(task.id, 1, 'step1-done')
    startAttempt(task.id, 2, 22)
    settlePass(task.id, 2, 'step2-done')

    applyReplan(task.id, [{ no: 1, projectId: 1, title: '准备', goal: '重新准备', acceptance: '' }])
    const after = getTask(task.id)!
    expect(after.plan).toHaveLength(3)
    expect(after.progress[1]).toMatchObject({ no: 2, status: 'success', progress: 'step2-done', sessionId: 22 })
    expect(after.progress[2]).toMatchObject({ no: 3, status: 'pending', progress: '', attempts: 0, sessionId: 0 })
  })

  /*
   * DEFECT-B05（P2）：src/modules/appCenter/apps/bot/main/taskService.ts#L480-L497
   * 实际缺陷：taskCommand('retry') 对仍在运行的任务直接重置 progress 并返回 0，
   * 导致调用方（turn.ts#applyTaskCommand）不会中止旧的子会话，可能产生双会话并发冲突。
   */
  it.fails('taskCommand(retry) 对运行中任务应返回待中止的子会话 ID（DEFECT-B05）', () => {
    const task = createTask({ title: '重试并发', goal: 'G', acceptance: 'A' })
    initPlan(task.id, [{ no: 1, projectId: 1, title: 'S1', goal: 'g1', acceptance: '' }])
    startAttempt(task.id, 1, 555)
    expect(taskCommand(task.id, 'retry')).toBe(555)
  })
})
