/*
 * schedule/main 单元测试（真实内存 SQLite）：
 *   - 设计意图：
 *     1. scheduledTaskService CRUD、自然排序、引用校验、配置变更重置复用会话与水位、删除级联日志；
 *     2. runLog 部分唯一索引幂等、finishRunLog 仅更新 running 行、分页过滤与中断结算；
 *     3. runner 会话阻塞策略（skip / force）、全局并发限制、复用 vs 新建、forceFinishRun / stopScheduledRun；
 *     4. inspection 单链计时、超时先 abort 后 forceFinishRun 与看护自愈；
 *   - 已锁定缺陷：
 *     - DEFECT-S01（P1）：runner#executeRun 忽略 harness 的 aborted 事件，将中止运行误结算为 success。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  projectDir: '',
  maxConcurrency: 2,
  watchdogInterval: 60
}))

const harnessMocks = vi.hoisted(() => ({
  runTurn: vi.fn(),
  abortTurn: vi.fn(async () => undefined),
  isTurnRunning: vi.fn(() => false),
  disposeTerminalsBySession: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/toolPanel/terminal/main', () => ({
  disposeTerminalsBySession: harnessMocks.disposeTerminalsBySession
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: '项目A', path: state.projectDir } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1, name: 'AgentA' } : null)
}))

vi.mock('@modules/settings/provider/main', () => ({
  getProvider: (id: number) =>
    id === 1
      ? {
          id: 1,
          name: 'OpenAI',
          enabled: true,
          models: [
            { id: 'chat-1', contextWindow: 8192, type: 'chat', tags: [] },
            { id: 'embed-1', contextWindow: 8192, type: 'embedding', tags: [] }
          ]
        }
      : null
}))

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({
    language: 'zh',
    scheduleKeepAwake: false,
    scheduleMaxConcurrency: state.maxConcurrency,
    scheduleWatchdogInterval: state.watchdogInterval
  })
}))

vi.mock('@modules/harness', () => ({
  runTurn: harnessMocks.runTurn,
  abortTurn: harnessMocks.abortTurn,
  isTurnRunning: harnessMocks.isTurnRunning
}))

import { initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { getSession } from '@modules/chat/main/sessionService'
import { SCHEDULE_DDL } from '@modules/schedule/main/ddl'
import {
  deleteScheduledTask,
  getScheduledTask,
  listScheduledTasks,
  saveScheduledTask,
  setScheduledTaskEnabled
} from '@modules/schedule/main/scheduledTaskService'
import {
  clearRunLogs,
  finishRunLog,
  hasRunLog,
  listRunLogs,
  markInterruptedLogs,
  startRunLog
} from '@modules/schedule/main/runLog'
import {
  clearRunState,
  countRunningTasks,
  isTaskRunning
} from '@modules/schedule/main/runState'
import {
  configureScheduleRuntime,
  forceFinishRun,
  startScheduledRun,
  stopScheduledRun
} from '@modules/schedule/main/runner'
import {
  disposeInspection,
  getWatchdogStatus,
  resyncWatchdog,
  startInspection
} from '@modules/schedule/main/inspection'
import { clearTaskJobs } from '@modules/schedule/main/taskJob'
import { createTempDir, type TempWorkspace } from '../../../helpers/tempDir'

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25))
}

function makeTaskInput(
  overrides: Partial<Parameters<typeof saveScheduledTask>[0]> = {}
): Parameters<typeof saveScheduledTask>[0] {
  return {
    name: '任务1',
    handlePrompt: '执行每日检查',
    handleProjectId: 1,
    handleAgentId: 1,
    handleProviderId: 1,
    handleModelId: 'chat-1',
    handleReasoningLevel: 'default',
    handleResourcePermission: 'workspace-write',
    triggerExpression: '0 0 9 * * * *',
    handleSessionMode: 'reuse',
    handleSessionBlockPolicy: 'skip',
    triggerExpiredPolicy: 'ignore',
    handleTimeoutMinutes: 0,
    triggerEnabled: true,
    ...overrides
  }
}

describe('schedule/main（内存 SQLite）', () => {
  let workspace: TempWorkspace
  const notifyScheduleChanged = vi.fn()
  const notifySessionChanged = vi.fn()

  beforeEach(() => {
    workspace = createTempDir('desk-schedule-')
    state.projectDir = workspace.dir
    state.skillsDir = join(workspace.dir, 'skills')
    state.maxConcurrency = 2
    state.watchdogInterval = 60
    notifyScheduleChanged.mockReset()
    notifySessionChanged.mockReset()
    harnessMocks.runTurn.mockReset().mockResolvedValue(undefined)
    harnessMocks.abortTurn.mockReset().mockResolvedValue(undefined)
    harnessMocks.isTurnRunning.mockReset().mockReturnValue(false)
    initDatabase(CHAT_DDL + '\n' + SCHEDULE_DDL)
    configureScheduleRuntime({ notifyScheduleChanged, notifySessionChanged })
  })

  afterEach(() => {
    disposeInspection()
    clearTaskJobs()
    vi.useRealTimers()
    for (let id = 1; id <= 20; id += 1) {
      clearRunState(id)
    }
    workspace.cleanup()
  })

  it('scheduledTaskService：自然排序、模型校验、new 模式强制 skip、配置变更清复用指针、删除级联日志', () => {
    /* 非 chat 模型拒绝保存 */
    expect(() => saveScheduledTask(makeTaskInput({ handleModelId: 'embed-1' }))).toThrow()
    expect(() => saveScheduledTask(makeTaskInput({ handleProjectId: 99 }))).toThrow()

    const t10 = saveScheduledTask(makeTaskInput({ name: '任务10' }))
    const t2 = saveScheduledTask(
      makeTaskInput({ name: '任务2', handleSessionMode: 'new', handleSessionBlockPolicy: 'force' })
    )
    expect(t2.handleSessionBlockPolicy).toBe('skip')
    expect(listScheduledTasks().map((item) => item.name)).toEqual(['任务2', '任务10'])

    /* 模拟已有复用会话，更换模型后指针应被清空 */
    const { sessionId } = startScheduledRun(t10.id, 'manual')
    expect(sessionId).toBeGreaterThan(0)
    const updated = saveScheduledTask(
      makeTaskInput({ id: t10.id, name: '任务10', handleProviderId: 1, handleModelId: 'chat-1', handleResourcePermission: 'read-only' })
    )
    expect(updated.handleLastSessionId).toBe(0)

    setScheduledTaskEnabled(t10.id, false)
    expect(getScheduledTask(t10.id)?.triggerEnabled).toBe(false)
    expect(getScheduledTask(t10.id)?.triggerNextAt).toBeNull()

    deleteScheduledTask(t10.id)
    expect(getScheduledTask(t10.id)).toBeNull()
    expect(listRunLogs({ taskId: t10.id, page: 1, pageSize: 10 }).total).toBe(0)
  })

  it('runLog：部分唯一索引幂等、空 slotAt 允许重复、finishRunLog 保护终态、markInterruptedLogs 结算', () => {
    const task = saveScheduledTask(makeTaskInput())
    const slot = '2026-12-24T09:00:00.000Z'

    const log1 = startRunLog({ taskId: task.id, triggerType: 'schedule', slotAt: slot, sessionId: 1 })
    const logDup = startRunLog({ taskId: task.id, triggerType: 'schedule', slotAt: slot, sessionId: 2 })
    expect(log1).toBeGreaterThan(0)
    expect(logDup).toBe(0)
    expect(hasRunLog(task.id, slot)).toBe(true)

    /* 空 slotAt（手动运行）允许多条并行插入 */
    const m1 = startRunLog({ taskId: task.id, triggerType: 'manual', slotAt: '', sessionId: 1 })
    const m2 = startRunLog({ taskId: task.id, triggerType: 'manual', slotAt: '', sessionId: 1 })
    expect(m1).toBeGreaterThan(0)
    expect(m2).toBeGreaterThan(m1)

    /* finishRunLog 仅更新仍处于 running 的行 */
    finishRunLog(log1, 'failed', 'timeout')
    finishRunLog(log1, 'success', '')
    const page = listRunLogs({ taskId: task.id, page: 1, pageSize: 10 })
    expect(page.items.find((i) => i.id === log1)?.status).toBe('failed')

    markInterruptedLogs()
    expect(listRunLogs({ taskId: task.id, page: 1, pageSize: 10 }).items.filter((i) => i.status === 'failed')).toHaveLength(3)
    expect(clearRunLogs({ taskId: task.id })).toBe(3)
  })

  it('runner：停用拦截、并发上限、复用会话、skip/force 阻塞策略、forceFinishRun 与 stopScheduledRun', async () => {
    const disabled = saveScheduledTask(makeTaskInput({ name: '停用', triggerEnabled: false }))
    expect(startScheduledRun(disabled.id, 'schedule', '2026-12-24T01:00:00.000Z')).toEqual({ sessionId: 0 })

    /* 正常触发并复用同一会话 */
    const t1 = saveScheduledTask(makeTaskInput({ name: '复用任务' }))
    const first = startScheduledRun(t1.id, 'manual')
    expect(getSession(first.sessionId)?.triggerType).toBe('schedule')
    await flushAsync()
    const second = startScheduledRun(t1.id, 'manual')
    expect(second.sessionId).toBe(first.sessionId)
    await flushAsync()

    /* 并发上限拦截 */
    state.maxConcurrency = 1
    let resolveHold!: () => void
    harnessMocks.runTurn.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveHold = resolve })
    )
    const holder = startScheduledRun(t1.id, 'manual')
    expect(isTaskRunning(t1.id)).toBe(true)
    expect(countRunningTasks()).toBe(1)

    const t2 = saveScheduledTask(makeTaskInput({ name: '被限流' }))
    expect(() => startScheduledRun(t2.id, 'manual')).toThrow()
    expect(startScheduledRun(t2.id, 'schedule', '2026-12-24T02:00:00.000Z')).toEqual({ sessionId: 0 })

    /* forceFinishRun 强制结算后恢复 */
    harnessMocks.isTurnRunning.mockReturnValue(true)
    await stopScheduledRun(t1.id)
    expect(harnessMocks.abortTurn).toHaveBeenCalledWith(holder.sessionId)
    forceFinishRun(t1.id, 'stale')
    expect(isTaskRunning(t1.id)).toBe(false)
    resolveHold()
    await flushAsync()

    /* force 阻塞策略：终止旧轮次并补跑（模拟 abortTurn 完成后 isTurnRunning 恢复 false） */
    const tf = saveScheduledTask(makeTaskInput({ name: '强制', handleSessionBlockPolicy: 'force' }))
    harnessMocks.runTurn.mockClear()
    let resolveOld!: () => void
    harnessMocks.runTurn
      .mockImplementationOnce(() => new Promise<void>((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce(undefined)
    harnessMocks.abortTurn.mockImplementation(async () => {
      harnessMocks.isTurnRunning.mockReturnValue(false)
    })
    const oldRun = startScheduledRun(tf.id, 'schedule', '2026-12-24T03:00:00.000Z')
    harnessMocks.isTurnRunning.mockReturnValue(true)
    startScheduledRun(tf.id, 'schedule', '2026-12-24T04:00:00.000Z')
    await flushAsync()
    expect(harnessMocks.abortTurn).toHaveBeenCalledWith(oldRun.sessionId)
    resolveOld()
    await flushAsync()
    expect(harnessMocks.runTurn).toHaveBeenCalledTimes(2)
  })

  /*
   * DEFECT-S01（P1）：src/modules/schedule/main/runner.ts#L97-L110
   * 实际缺陷：executeRun 只监听 payload.type === 'error'，未处理 payload.type === 'aborted'；
   * 任务超时中止或人工停止会话时，运行日志与 handleLastStatus 仍会被误结算为 'success'。
   */
  it.fails('runTurn 发出 aborted 事件时运行日志与任务状态应结算为 failed 而非 success（DEFECT-S01）', async () => {
    const task = saveScheduledTask(makeTaskInput({ name: '中止任务' }))
    harnessMocks.runTurn.mockImplementationOnce(
      async (input: { sessionId: number }, observer?: (payload: { sessionId: number; type: string }) => void) => {
        observer?.({ sessionId: input.sessionId, type: 'aborted' })
      }
    )
    startScheduledRun(task.id, 'manual')
    await flushAsync()

    const latestLog = listRunLogs({ taskId: task.id, page: 1, pageSize: 1 }).items[0]
    expect(latestLog.status).toBe('failed')
    expect(getScheduledTask(task.id)?.handleLastStatus).toBe('failed')
  })

  it('inspection：单链巡检、resyncWatchdog 状态更新、超时先 abort 后 forceFinishRun', async () => {
    vi.useFakeTimers()
    const task = saveScheduledTask(makeTaskInput({ name: '超时任务', handleTimeoutMinutes: 1 }))
    harnessMocks.runTurn.mockImplementationOnce(() => new Promise<void>(() => undefined))
    const run = startScheduledRun(task.id, 'manual')
    harnessMocks.isTurnRunning.mockReturnValue(true)

    startInspection()
    const status = getWatchdogStatus()
    expect(status.interval).toBe(60)
    expect(status.lastRunAt).not.toBe('')
    expect(status.nextRunAt).not.toBe('')

    /* 推进 1 分钟触发首次超时 abort */
    await vi.advanceTimersByTimeAsync(60_000)
    expect(harnessMocks.abortTurn).toHaveBeenCalledWith(run.sessionId)
    expect(isTaskRunning(task.id)).toBe(true)

    /* 再推进 5 分钟触发 forceFinishRun 强制结算 */
    resyncWatchdog()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(isTaskRunning(task.id)).toBe(false)
    expect(getScheduledTask(task.id)?.handleLastStatus).toBe('failed')
  })
})
