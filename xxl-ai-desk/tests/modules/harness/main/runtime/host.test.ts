/*
 * main/runtime/host 单元测试：utilityProcess 生命周期、请求关联、延后 evict 与异常结算。
 *   - 设计意图：
 *     1. 懒启动与复用；未 spawn 即退出拒绝启动 Promise 且允许下次重拉；
 *     2. 同会话单轮互斥；运行期间 evictAgent 暂存到 pendingEvictions，run-done 后补发；
 *     3. 进程异常退出统一结算全部 pendingRuns / pendingRequests 并清理交互，杜绝永久挂起；
 *     4. disposeRuntime 发送 shutdown 并在退出时按 interrupted=true 结算；超时强杀；
 *   - 已锁定缺陷：
 *     - DEFECT-H17a：runTurnRuntime busy 文案与进程非退出态崩溃文案硬编码中文，未走 t()；
 *     - DEFECT-H17b：browser-action 未校验 sessionActiveResolver 且缺少 .catch() 兜底回包。
 * @author xxl-ai-desk 2026-12-23
 */

import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMainLanguage } from '@modules/common/main/i18n'
import { t } from '@modules/common/main/i18n'
import type { RunAgentInput, WorkerMessage } from '@modules/harness/shared/protocol'

/* Fake utilityProcess 进程句柄 */
class FakeUtilityProcess extends EventEmitter {
  pid = 4321
  postMessage = vi.fn()
  kill = vi.fn(() => {
    this.emit('exit', 1)
  })
}

const hostMocks = vi.hoisted(() => ({
  fork: vi.fn(),
  requestBrowserAction: vi.fn(),
  openInteraction: vi.fn(),
  cancelInteraction: vi.fn(),
  clearInteractions: vi.fn()
}))

vi.mock('electron', () => ({
  utilityProcess: {
    fork: hostMocks.fork
  }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getLogDir: () => '/tmp/desk-ut-logs'
}))

vi.mock('@modules/toolPanel/browser/main', () => ({
  requestBrowserAction: hostMocks.requestBrowserAction
}))

vi.mock('@modules/harness/main/runtime/interaction', () => ({
  openInteraction: hostMocks.openInteraction,
  cancelInteraction: hostMocks.cancelInteraction,
  clearInteractions: hostMocks.clearInteractions
}))

function createRunInput(sessionId = 1): RunAgentInput {
  return {
    sessionId,
    turnId: 1,
    provider: {
      id: 1,
      name: 'P',
      baseUrl: 'https://api.example.com',
      apiKey: 'sk',
      headers: {},
      models: []
    },
    modelId: 'chat-basic',
    reasoningLevel: 'default',
    systemPrompt: '',
    messages: [],
    language: 'zh',
    resourcePermission: 'workspace-write',
    rootDir: '/proj',
    runtimeFingerprint: 'fp',
    runtimePath: '',
    mcpRuntimePath: '',
    mcpServers: [],
    skills: [],
    skillsDir: '',
    tools: { fileTerminal: true, browser: false, interaction: true },
    knowledgeContext: '',
    text: 'hi',
    images: []
  }
}

async function loadFreshHost() {
  vi.resetModules()
  const procs: FakeUtilityProcess[] = []
  hostMocks.fork.mockImplementation(() => {
    const proc = new FakeUtilityProcess()
    procs.push(proc)
    return proc
  })
  const host = await import('@modules/harness/main/runtime/host')
  return { host, procs }
}

describe('harness/main/runtime/host', () => {
  beforeEach(() => {
    setMainLanguage('zh')
    hostMocks.fork.mockReset()
    hostMocks.requestBrowserAction.mockReset()
    hostMocks.openInteraction.mockReset()
    hostMocks.cancelInteraction.mockReset()
    hostMocks.clearInteractions.mockReset()
  })

  afterEach(() => {
    setMainLanguage('zh')
    vi.useRealTimers()
  })

  it('懒启动复用；未 spawn 即 exit 时拒绝启动且允许下次重新拉起', async () => {
    const { host, procs } = await loadFreshHost()

    const firstPrepare = host.prepareRuntime()
    expect(procs).toHaveLength(1)
    procs[0].emit('exit', 1)
    await expect(firstPrepare).rejects.toThrow(t('runtime.error.runtimeProcessStartFailed'))

    const secondPrepare = host.prepareRuntime()
    expect(procs).toHaveLength(2)
    procs[1].emit('spawn')
    await expect(secondPrepare).resolves.toBeUndefined()

    /* 已就绪时复用同一个进程 */
    await host.prepareRuntime()
    expect(procs).toHaveLength(2)
  })

  it('runTurnRuntime 转发活跃会话事件、丢弃已删会话事件、支持延后 evict 与并发拒绝', async () => {
    const { host, procs } = await loadFreshHost()
    host.setSessionActiveResolver((sid) => sid !== 999)

    const prep = host.prepareRuntime()
    procs[0].emit('spawn')
    await prep

    const events: unknown[] = []
    const runPromise = host.runTurnRuntime(createRunInput(10), (e) => events.push(e))
    /* runTurnRuntime 内部先 await ensureWorker()，需让出一个微任务才会登记 pendingRuns */
    await Promise.resolve()
    expect(host.isTurnRunning(10)).toBe(true)

    /* 同会话并发直接拒绝 */
    const dup = await host.runTurnRuntime(createRunInput(10), () => undefined)
    expect(dup.ok).toBe(false)

    /* 运行期间 evict 应暂存不立即发送 */
    host.evictAgent(10)
    expect(procs[0].postMessage).not.toHaveBeenCalledWith({ type: 'evict', sessionId: 10 })

    /* 正常事件转发 */
    procs[0].emit('message', {
      type: 'event',
      sessionId: 10,
      event: { type: 'delta', text: 'hi' }
    } satisfies WorkerMessage)
    expect(events).toEqual([{ type: 'delta', text: 'hi' }])

    /* run-done 结算并补发暂存的 evict */
    procs[0].emit('message', {
      type: 'run-done',
      sessionId: 10,
      messages: [{ role: 'assistant' }]
    } satisfies WorkerMessage)
    await expect(runPromise).resolves.toEqual({ ok: true, messages: [{ role: 'assistant' }] })
    expect(host.isTurnRunning(10)).toBe(false)
    expect(procs[0].postMessage).toHaveBeenCalledWith({ type: 'evict', sessionId: 10 })

    /* 已删会话交互请求直接回 cancelled，不调用 openInteraction */
    procs[0].emit('message', {
      type: 'interaction-request',
      requestId: 'ia-del',
      sessionId: 999,
      request: {
        type: 'approval',
        title: 't',
        permission: { tool: 'write', action: 'write', paths: ['/x'], root: '/p' }
      }
    } satisfies WorkerMessage)
    expect(hostMocks.openInteraction).not.toHaveBeenCalled()
    expect(procs[0].postMessage).toHaveBeenCalledWith({
      type: 'interaction-response',
      requestId: 'ia-del',
      result: { status: 'cancelled' }
    })

    /* 空闲会话 evict 立即发送 */
    host.evictAgent(20)
    expect(procs[0].postMessage).toHaveBeenCalledWith({ type: 'evict', sessionId: 20 })
  })

  it('requestWorker 支持成功/失败结算与超时 reject', async () => {
    vi.useFakeTimers()
    const { host, procs } = await loadFreshHost()

    const prep = host.prepareRuntime()
    procs[0].emit('spawn')
    await prep

    const okPromise = host.requestWorker<string>(
      (requestId) => ({
        type: 'summary-generate',
        input: {
          requestId,
          sessionId: 1,
          provider: createRunInput().provider,
          modelId: 'm',
          language: 'zh',
          oldSummary: '',
          transcript: 'hi'
        }
      }),
      5000,
      'timeout!'
    )
    await Promise.resolve()
    const sentCall = procs[0].postMessage.mock.calls.find(
      (call) => call[0]?.type === 'summary-generate'
    )
    const reqId = sentCall![0].input.requestId as string
    procs[0].emit('message', {
      type: 'summary-result',
      requestId: reqId,
      ok: true,
      content: '摘要文本'
    } satisfies WorkerMessage)
    await expect(okPromise).resolves.toBe('摘要文本')

    const timeoutPromise = host.requestWorker<string>(
      (requestId) => ({
        type: 'memory-generate',
        input: {
          requestId,
          sessionId: 1,
          provider: createRunInput().provider,
          modelId: 'm',
          language: 'zh',
          oldMemory: '',
          transcript: 'hi'
        }
      }),
      100,
      'memory timeout'
    )
    const assertion = expect(timeoutPromise).rejects.toThrow('memory timeout')
    await vi.advanceTimersByTimeAsync(150)
    await assertion
  })

  it('进程异常退出统一结算全部运行与请求并清理交互；disposeRuntime 按 interrupted 结算', async () => {
    const { host, procs } = await loadFreshHost()
    const prep = host.prepareRuntime()
    procs[0].emit('spawn')
    await prep

    const crashRun = host.runTurnRuntime(createRunInput(1), () => undefined)
    const crashReq = host.requestWorker<string>(
      (requestId) => ({
        type: 'mcp-tools',
        requestId,
        server: {
          id: 1,
          name: 's',
          transport: 'streamable-http',
          command: '',
          args: [],
          env: {},
          url: 'http://localhost',
          headers: {}
        },
        runtimePath: '',
        language: 'zh'
      }),
      5000,
      'timeout'
    )
    /* 让出微任务确保 pendingRuns / pendingRequests 已完成登记 */
    await Promise.resolve()
    procs[0].emit('exit', 1)

    await expect(crashRun).resolves.toMatchObject({ ok: false })
    await expect(crashReq).rejects.toThrow(t('runtime.error.runtimeProcessExited'))
    expect(hostMocks.clearInteractions).toHaveBeenCalledTimes(1)

    /* 重新拉起并执行 disposeRuntime（优雅退出按 interrupted=true 结算） */
    const prep2 = host.prepareRuntime()
    procs[1].emit('spawn')
    await prep2

    const disposeRun = host.runTurnRuntime(createRunInput(2), () => undefined)
    await Promise.resolve()
    const disposePromise = host.disposeRuntime(1000)
    expect(procs[1].postMessage).toHaveBeenCalledWith({ type: 'shutdown' })
    procs[1].emit('exit', 0)
    await disposePromise
    await expect(disposeRun).resolves.toMatchObject({ ok: false, interrupted: true })
  })

  /*
   * DEFECT-H17a：src/modules/harness/main/runtime/host.ts#L115 & #L216
   * 实际缺陷：runTurnRuntime 的 busy 提示与非退出态进程异常退出提示直接硬编码中文，
   * 未通过 t('runtime.sessionBusy') / t('runtime.error.runtimeProcessExited') 国际化。
   */
  it.fails('英文主进程环境下 runTurnRuntime busy 与崩溃提示应走 i18n（DEFECT-H17a）', async () => {
    setMainLanguage('en')
    const { host, procs } = await loadFreshHost()
    const prep = host.prepareRuntime()
    procs[0].emit('spawn')
    await prep

    const first = host.runTurnRuntime(createRunInput(1), () => undefined)
    await Promise.resolve()
    const busy = await host.runTurnRuntime(createRunInput(1), () => undefined)
    procs[0].emit('exit', 1)
    const crashed = await first

    expect(busy).toEqual({ ok: false, message: t('runtime.sessionBusy') })
    expect(crashed).toEqual({ ok: false, message: t('runtime.error.runtimeProcessExited') })
  })

  /*
   * DEFECT-H17b：src/modules/harness/main/runtime/host.ts#L137-L145
   * 实际缺陷：处理 browser-action 时未校验 sessionActiveResolver（且缺少 .catch() 兜底回包）；
   * 会话已删除仍会驱动渲染层执行页面动作，且若 requestBrowserAction reject 会导致 Unhandled Rejection 与 worker 悬挂。
   */
  it.fails('browser-action 对已删会话不应执行动作并应兜底回传失败（DEFECT-H17b）', async () => {
    const { host, procs } = await loadFreshHost()
    host.setSessionActiveResolver((sid) => sid !== 888)
    const prep = host.prepareRuntime()
    procs[0].emit('spawn')
    await prep

    hostMocks.requestBrowserAction.mockResolvedValueOnce({ ok: true })
    procs[0].emit('message', {
      type: 'browser-action',
      requestId: 'ba-del',
      sessionId: 888,
      action: { type: 'read' }
    } satisfies WorkerMessage)
    await Promise.resolve()
    await Promise.resolve()

    expect(hostMocks.requestBrowserAction).not.toHaveBeenCalled()
  })
})
