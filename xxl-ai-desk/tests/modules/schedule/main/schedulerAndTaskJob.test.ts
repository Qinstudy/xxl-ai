/*
 * 定时任务调度编排单测：
 *   - 覆盖 keepAwake、runState、taskJob、scheduler；
 *   - 隔离 electron (powerMonitor / powerSaveBlocker)、croner 与下层服务。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScheduledTaskDTO } from '@modules/schedule/shared'

interface FakeCronInstance {
  pattern: string
  options: Record<string, unknown>
  callback: () => void
  nextAt: Date | null
  prevAt: Date | null
  stopped: boolean
  paused: boolean
  stop: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
}

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, Array<() => void>>()
  const pm = {
    on: (event: string, fn: () => void) => {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
    },
    removeListener: (event: string, fn: () => void) => {
      const list = listeners.get(event)
      if (!list) return
      listeners.set(
        event,
        list.filter((item) => item !== fn)
      )
    },
    emit: (event: string) => {
      for (const fn of [...(listeners.get(event) ?? [])]) {
        fn()
      }
    },
    listenerCount: (event: string) => listeners.get(event)?.length ?? 0
  }
  return {
    powerMonitor: pm,
    blockerSeq: 0,
    blockerStart: vi.fn(),
    blockerStop: vi.fn(),
    keepAwake: false,
    crons: [] as FakeCronInstance[],
    nextCronFactory: null as ((pattern: string) => { nextAt: Date | null; prevAt: Date | null }) | null,
    tasks: new Map<number, ScheduledTaskDTO>(),
    listScheduledTasks: vi.fn<() => ScheduledTaskDTO[]>(() => []),
    getScheduledTask: vi.fn<(id: number) => ScheduledTaskDTO | null>(() => null),
    markScheduledRun: vi.fn((..._args: unknown[]) => undefined),
    startScheduledRun: vi.fn((..._args: unknown[]) => ({ sessionId: 101 })),
    skipRunLog: vi.fn((..._args: unknown[]) => undefined),
    markInterruptedLogs: vi.fn(),
    startInspection: vi.fn(),
    disposeInspection: vi.fn(),
    resyncWatchdog: vi.fn()
  }
})

vi.mock('electron', () => ({
  powerMonitor: mocks.powerMonitor,
  powerSaveBlocker: {
    start: (type: string) => {
      mocks.blockerStart(type)
      return ++mocks.blockerSeq
    },
    stop: (id: number) => mocks.blockerStop(id)
  }
}))

vi.mock('croner', () => ({
  Cron: class FakeCron {
    pattern: string
    options: Record<string, unknown>
    callback: () => void
    nextAt: Date | null
    prevAt: Date | null
    stopped = false
    paused = false
    stop = vi.fn(() => {
      this.stopped = true
    })
    pause = vi.fn(() => {
      this.paused = true
    })

    constructor(pattern: string, options: Record<string, unknown>, callback: () => void) {
      this.pattern = pattern
      this.options = options
      this.callback = callback
      const custom = mocks.nextCronFactory?.(pattern)
      this.nextAt = custom ? custom.nextAt : new Date(Date.now() + 60_000)
      this.prevAt = custom ? custom.prevAt : null
      mocks.crons.push(this)
    }

    nextRun() {
      return this.nextAt
    }

    previousRuns() {
      return this.prevAt ? [this.prevAt] : []
    }

    isStopped() {
      return this.stopped
    }
  }
}))

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({ scheduleKeepAwake: mocks.keepAwake })
}))

vi.mock('@modules/schedule/main/scheduledTaskService', () => ({
  listScheduledTasks: () => mocks.listScheduledTasks(),
  getScheduledTask: (id: number) => mocks.getScheduledTask(id),
  markScheduledRun: (...args: unknown[]) => mocks.markScheduledRun(...args)
}))

vi.mock('@modules/schedule/main/runner', () => ({
  startScheduledRun: (...args: unknown[]) => mocks.startScheduledRun(...args)
}))

vi.mock('@modules/schedule/main/runLog', () => ({
  skipRunLog: (...args: unknown[]) => mocks.skipRunLog(...args),
  markInterruptedLogs: () => mocks.markInterruptedLogs()
}))

vi.mock('@modules/schedule/main/inspection', () => ({
  startInspection: () => mocks.startInspection(),
  disposeInspection: () => mocks.disposeInspection(),
  resyncWatchdog: () => mocks.resyncWatchdog(),
  getWatchdogStatus: () => ({ running: true })
}))

import { disposeKeepAwake, syncKeepAwake } from '@modules/schedule/main/keepAwake'
import {
  clearRunState,
  countRunningTasks,
  getTaskRunningSince,
  isTaskRunning,
  markTaskRunning,
  setActiveRunLog,
  setPendingForce,
  takeActiveRunLog,
  takePendingForce
} from '@modules/schedule/main/runState'
import {
  clearTaskJobs,
  pauseTaskJobs,
  pruneTaskJobs,
  reconcileTaskJob,
  removeTaskJob,
  syncTaskJob
} from '@modules/schedule/main/taskJob'
import {
  disposeScheduleScheduler,
  rescheduleTask,
  startScheduleScheduler
} from '@modules/schedule/main/scheduler'

function makeTask(overrides: Partial<ScheduledTaskDTO> & { id: number }): ScheduledTaskDTO {
  return {
    name: `task-${overrides.id}`,
    triggerEnabled: true,
    triggerExpression: '0 0 9 * * * *',
    triggerNextAt: new Date(Date.now() + 60_000).toISOString(),
    triggerLastAt: '',
    triggerExpiredPolicy: 'ignore',
    handleInvalidReason: '',
    addTime: new Date(Date.now() - 10_000).toISOString(),
    ...overrides
  } as ScheduledTaskDTO
}

beforeEach(() => {
  mocks.blockerSeq = 0
  mocks.blockerStart.mockClear()
  mocks.blockerStop.mockClear()
  mocks.keepAwake = false
  mocks.crons.length = 0
  mocks.nextCronFactory = null
  mocks.tasks.clear()
  mocks.listScheduledTasks.mockImplementation(() => [...mocks.tasks.values()])
  mocks.getScheduledTask.mockImplementation((id) => mocks.tasks.get(id) ?? null)
  mocks.markScheduledRun.mockClear()
  mocks.startScheduledRun.mockClear()
  mocks.skipRunLog.mockClear()
  mocks.markInterruptedLogs.mockReset()
  mocks.startInspection.mockReset()
  mocks.disposeInspection.mockClear()
  mocks.resyncWatchdog.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  disposeScheduleScheduler()
  clearTaskJobs()
  disposeKeepAwake()
  clearRunState(1)
  clearRunState(2)
})

describe('schedule/main/keepAwake 与 runState', () => {
  it('syncKeepAwake 与 disposeKeepAwake 保持幂等', () => {
    mocks.keepAwake = true
    syncKeepAwake()
    syncKeepAwake()
    expect(mocks.blockerStart).toHaveBeenCalledTimes(1)
    expect(mocks.blockerStart).toHaveBeenCalledWith('prevent-app-suspension')

    mocks.keepAwake = false
    syncKeepAwake()
    syncKeepAwake()
    expect(mocks.blockerStop).toHaveBeenCalledTimes(1)
    expect(mocks.blockerStop).toHaveBeenCalledWith(1)

    mocks.keepAwake = true
    syncKeepAwake()
    disposeKeepAwake()
    disposeKeepAwake()
    expect(mocks.blockerStop).toHaveBeenCalledTimes(2)
  })

  it('runState 记录运行状态、一次性消费日志与强制调度请求并支持 clearRunState', () => {
    markTaskRunning(1, true)
    expect(isTaskRunning(1)).toBe(true)
    expect(getTaskRunningSince(1)).toBeGreaterThan(0)
    expect(countRunningTasks()).toBe(1)

    setActiveRunLog(1, 55)
    expect(takeActiveRunLog(1)).toBe(55)
    expect(takeActiveRunLog(1)).toBe(0)

    setPendingForce(1, '2026-12-24T00:00:00.000Z', 'manual')
    expect(takePendingForce(1)).toEqual({ slotAt: '2026-12-24T00:00:00.000Z', source: 'manual' })
    expect(takePendingForce(1)).toBeNull()

    setActiveRunLog(1, 66)
    setPendingForce(1, '', 'schedule')
    clearRunState(1)
    expect(isTaskRunning(1)).toBe(false)
    expect(takeActiveRunLog(1)).toBe(0)
    expect(takePendingForce(1)).toBeNull()
  })
})

describe('schedule/main/taskJob', () => {
  it('syncTaskJob 按签名复用/重建，停用移除，并正确处理 missed run（runOnce / ignore / invalid）', () => {
    const task = makeTask({ id: 1 })
    mocks.tasks.set(1, task)

    syncTaskJob(task)
    expect(mocks.crons.length).toBe(1)
    /* 签名未变复用 */
    syncTaskJob(task)
    expect(mocks.crons.length).toBe(1)

    /* 表达式变更触发停旧建新 */
    const changed = makeTask({ id: 1, triggerExpression: '0 30 9 * * * *' })
    mocks.tasks.set(1, changed)
    syncTaskJob(changed)
    expect(mocks.crons[0].stop).toHaveBeenCalledTimes(1)
    expect(mocks.crons.length).toBe(2)

    /* 停用即移除 */
    syncTaskJob(makeTask({ id: 1, triggerEnabled: false }))
    expect(mocks.crons[1].stop).toHaveBeenCalledTimes(1)

    /* 错过触发：runOnce 立即补跑 */
    const now = Date.now()
    mocks.nextCronFactory = () => ({
      nextAt: new Date(now + 60_000),
      prevAt: new Date(now - 5_000)
    })
    const missedRunOnce = makeTask({
      id: 2,
      triggerLastAt: new Date(now - 120_000).toISOString(),
      triggerExpiredPolicy: 'runOnce'
    })
    mocks.tasks.set(2, missedRunOnce)
    syncTaskJob(missedRunOnce)
    expect(mocks.startScheduledRun).toHaveBeenCalledWith(2, 'expired', new Date(now - 5_000).toISOString())

    /* 错过触发：ignore 且引用失效时按 failed 记账并推进水位 */
    const missedInvalid = makeTask({
      id: 3,
      triggerLastAt: new Date(now - 120_000).toISOString(),
      triggerExpiredPolicy: 'ignore',
      handleInvalidReason: 'agent missing'
    })
    mocks.tasks.set(3, missedInvalid)
    syncTaskJob(missedInvalid)
    expect(mocks.skipRunLog).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: 3, status: 'failed', error: 'agent missing' })
    )
    expect(mocks.markScheduledRun).toHaveBeenCalledWith(
      3,
      expect.objectContaining({ handleLastStatus: 'failed', handleLastError: 'agent missing' })
    )
  })

  it('onTaskTick、reconcileTaskJob、pruneTaskJobs 与 pauseTaskJobs 按阈值处理', () => {
    vi.useFakeTimers()
    const base = new Date('2026-12-24T01:00:00.000Z').getTime()
    vi.setSystemTime(base)

    mocks.nextCronFactory = () => ({
      nextAt: new Date(base + 30_000),
      prevAt: null
    })
    const task = makeTask({ id: 1, triggerNextAt: new Date(base + 30_000).toISOString() })
    mocks.tasks.set(1, task)
    syncTaskJob(task)
    const job1 = mocks.crons[0]

    /* 正常触发（60s 内） */
    job1.callback()
    expect(mocks.startScheduledRun).toHaveBeenCalledWith(1, 'schedule', new Date(base + 30_000).toISOString())

    /* 漂移超过 5s → reconcileTaskJob 重建 */
    job1.nextAt = new Date(base + 50_000)
    reconcileTaskJob(task, base)
    expect(job1.stop).toHaveBeenCalledTimes(1)
    expect(mocks.crons.length).toBe(2)

    /* 暂停与清理已删除任务 */
    pauseTaskJobs()
    expect(mocks.crons[1].pause).toHaveBeenCalledTimes(1)
    pruneTaskJobs(new Set())
    expect(mocks.crons[1].stop).toHaveBeenCalledTimes(1)

    removeTaskJob(999)
  })
})

describe('schedule/main/scheduler', () => {
  it('启动幂等、单步异常隔离、休眠/唤醒编排与 rescheduleTask', () => {
    const task = makeTask({ id: 1 })
    mocks.tasks.set(1, task)
    mocks.markInterruptedLogs.mockImplementationOnce(() => {
      throw new Error('log fail')
    })
    mocks.startInspection.mockImplementationOnce(() => {
      throw new Error('inspect fail')
    })
    mocks.keepAwake = true

    startScheduleScheduler()
    startScheduleScheduler()
    expect(mocks.markInterruptedLogs).toHaveBeenCalledTimes(1)
    expect(mocks.blockerStart).toHaveBeenCalledTimes(1)
    expect(mocks.crons.length).toBe(1)

    /* 休眠暂停，唤醒重排并恢复巡检与休眠策略 */
    mocks.powerMonitor.emit('suspend')
    expect(mocks.crons[0].paused).toBe(true)

    mocks.powerMonitor.emit('resume')
    expect(mocks.resyncWatchdog).toHaveBeenCalledTimes(1)
    expect(mocks.startInspection).toHaveBeenCalledTimes(2)
    expect(mocks.crons.length).toBe(2)

    /* 任务删除后 rescheduleTask 停止对应调度器 */
    mocks.tasks.delete(1)
    rescheduleTask(1)
    expect(mocks.crons[1].stop).toHaveBeenCalledTimes(1)

    disposeScheduleScheduler()
    expect(mocks.disposeInspection).toHaveBeenCalledTimes(1)
    expect(mocks.blockerStop).toHaveBeenCalledTimes(1)
    expect(mocks.powerMonitor.listenerCount('suspend')).toBe(0)
    expect(mocks.powerMonitor.listenerCount('resume')).toBe(0)
  })
})
