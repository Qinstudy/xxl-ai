/*
 * status + interaction + hitl 单元测试：会话状态机出口、无人值守策略与双端人机交互桥。
 *   - 设计意图：
 *     1. setSessionStatus 统一落库与事件通知，忽略已删除会话的迟到状态；
 *     2. autonomous 模式下审批自动拒绝（declined）、提问交回模型（autonomous）；
 *     3. main/interaction 与 worker/hitl 通过 requestId 配对，确保首到者生效、无悬挂 Promise；
 *   - 已锁定缺陷：
 *     - DEFECT-H07：cancelInteractionsOf 取消会话挂起交互时误把状态回写为 running。
 * @author xxl-ai-desk 2026-12-23
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configureHarness } from '@modules/harness/main/wiring'
import { onSessionStatusChange, setSessionStatus } from '@modules/harness/main/session/status'
import { resolveUnattendedInteraction } from '@modules/harness/main/runtime/interactionPolicy'
import {
  cancelInteraction,
  cancelInteractionsOf,
  clearInteractions,
  openInteraction,
  resolveInteraction,
  setInteractionAutoResolver
} from '@modules/harness/main/runtime/interaction'
import {
  cancelAllInteractions,
  cancelSessionInteractions,
  requestInteraction,
  respondInteraction,
  setInteractionSender
} from '@modules/harness/worker/runtime/hitl'
import type { ChatInteractionPrompt, InteractionRequest, WorkerMessage } from '@modules/harness/shared'
import { createFakeHarnessDeps } from '../../../../helpers/harnessFixtures'

const approvalRequest: InteractionRequest = {
  type: 'approval',
  title: '权限审批申请',
  permission: {
    tool: 'write',
    action: 'write',
    paths: ['/outside/a.txt'],
    root: '/project'
  }
}

const questionRequest: InteractionRequest = {
  type: 'question',
  title: '选择框架',
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' }
  ],
  multiple: false,
  allowOther: true
}

function makePrompt(requestId: string, sessionId = 1): ChatInteractionPrompt {
  return { requestId, sessionId, request: approvalRequest }
}

describe('harness/main/session/status', () => {
  let deps = createFakeHarnessDeps()

  beforeEach(() => {
    deps = createFakeHarnessDeps()
    configureHarness(deps)
  })

  it('sessionId=0 或会话已删除时不落库不下发', () => {
    const listener = vi.fn()
    const off = onSessionStatusChange(listener)

    setSessionStatus(0, 'running')
    vi.mocked(deps.store.isSessionActive).mockReturnValueOnce(false)
    setSessionStatus(9, 'running')

    expect(deps.store.updateSessionStatus).not.toHaveBeenCalled()
    expect(deps.events.event).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
    off()
  })

  it('活跃会话同时写库、发事件并通知订阅者，取消订阅后不再收到通知', () => {
    const listenerA = vi.fn()
    const listenerB = vi.fn()
    const offA = onSessionStatusChange(listenerA)
    const offB = onSessionStatusChange(listenerB)

    setSessionStatus(7, 'running')
    offA()
    setSessionStatus(7, 'completed')

    expect(deps.store.updateSessionStatus).toHaveBeenNthCalledWith(1, 7, 'running')
    expect(deps.store.updateSessionStatus).toHaveBeenNthCalledWith(2, 7, 'completed')
    expect(deps.events.event).toHaveBeenCalledTimes(2)
    expect(listenerA).toHaveBeenCalledTimes(1)
    expect(listenerB).toHaveBeenCalledTimes(2)
    offB()
  })
})

describe('harness/main/runtime/interactionPolicy', () => {
  it('ask-user 返回 null；autonomous 下审批自动 declined，提问返回 autonomous', () => {
    expect(resolveUnattendedInteraction('ask-user', approvalRequest)).toBeNull()
    expect(resolveUnattendedInteraction('ask-user', questionRequest)).toBeNull()
    expect(resolveUnattendedInteraction('autonomous', approvalRequest)).toEqual({
      status: 'declined'
    })
    expect(resolveUnattendedInteraction('autonomous', questionRequest)).toEqual({
      status: 'autonomous'
    })
  })
})

describe('harness/main/runtime/interaction', () => {
  let deps = createFakeHarnessDeps()

  beforeEach(() => {
    deps = createFakeHarnessDeps()
    configureHarness(deps)
    setInteractionAutoResolver(null)
    clearInteractions()
    vi.mocked(deps.store.updateSessionStatus).mockClear()
    vi.mocked(deps.events.event).mockClear()
    vi.mocked(deps.events.interactionCancel).mockClear()
  })

  afterEach(() => {
    setInteractionAutoResolver(null)
    clearInteractions()
  })

  it('无人值守自动结算器优先执行，不推送渲染层且不切 waiting-confirm', () => {
    const respond = vi.fn()
    setInteractionAutoResolver((_sid, req) => resolveUnattendedInteraction('autonomous', req))

    openInteraction(makePrompt('req-auto', 1), respond)

    expect(respond).toHaveBeenCalledWith('req-auto', { status: 'declined' })
    expect(deps.events.interactionRequest).not.toHaveBeenCalled()
    expect(deps.store.updateSessionStatus).not.toHaveBeenCalled()
  })

  it('渲染层返回 false 时立即按 cancelled 结算', () => {
    const respond = vi.fn()
    vi.mocked(deps.events.interactionRequest).mockReturnValueOnce(false)

    openInteraction(makePrompt('req-no-win', 1), respond)

    expect(respond).toHaveBeenCalledWith('req-no-win', { status: 'cancelled' })
  })

  it('多并发请求仅首个置 waiting-confirm，全部结算后恢复 running，重复应答幂等返回 false', () => {
    const respond1 = vi.fn()
    const respond2 = vi.fn()

    openInteraction(makePrompt('r1', 10), respond1)
    openInteraction(makePrompt('r2', 10), respond2)
    expect(deps.store.updateSessionStatus).toHaveBeenCalledTimes(1)
    expect(deps.store.updateSessionStatus).toHaveBeenCalledWith(10, 'waiting-confirm')

    expect(resolveInteraction('r1', { status: 'allowed' })).toBe(true)
    expect(resolveInteraction('r1', { status: 'declined' })).toBe(false)
    expect(deps.store.updateSessionStatus).toHaveBeenCalledTimes(1)

    expect(resolveInteraction('r2', { status: 'declined' })).toBe(true)
    expect(deps.store.updateSessionStatus).toHaveBeenCalledTimes(2)
    expect(deps.store.updateSessionStatus).toHaveBeenLastCalledWith(10, 'running')
    expect(respond1).toHaveBeenCalledWith('r1', { status: 'allowed' })
    expect(respond2).toHaveBeenCalledWith('r2', { status: 'declined' })
  })

  it('cancelInteraction 主动取消时通知渲染层收起面板', () => {
    openInteraction(makePrompt('r-cancel', 3), vi.fn())
    cancelInteraction('r-cancel')
    expect(deps.events.interactionCancel).toHaveBeenCalledWith('r-cancel')
  })

  /*
   * DEFECT-H07：src/modules/harness/main/runtime/interaction.ts#L114-L120
   * 实际缺陷：cancelInteractionsOf 在会话中止/删除清理挂起交互时直接复用 releasePrompt，
   * 当 pendingCount 归零时无条件调用 setSessionStatus(sessionId, 'running')，造成状态回闪为运行中。
   */
  it.fails('cancelInteractionsOf 取消会话交互时不应把状态回写为 running（DEFECT-H07）', () => {
    openInteraction(makePrompt('r-abort', 99), vi.fn())
    vi.mocked(deps.store.updateSessionStatus).mockClear()

    cancelInteractionsOf(99)

    expect(deps.events.interactionCancel).toHaveBeenCalledWith('r-abort')
    expect(deps.store.updateSessionStatus).not.toHaveBeenCalledWith(99, 'running')
  })
})

describe('harness/worker/runtime/hitl', () => {
  afterEach(() => {
    cancelAllInteractions()
    setInteractionSender(null)
  })

  it('未注册 sender 或 signal 已中止时直接返回 cancelled', async () => {
    setInteractionSender(null)
    await expect(requestInteraction(1, approvalRequest)).resolves.toEqual({ status: 'cancelled' })

    const send = vi.fn()
    setInteractionSender(send)
    const controller = new AbortController()
    controller.abort()
    await expect(requestInteraction(1, approvalRequest, controller.signal)).resolves.toEqual({
      status: 'cancelled'
    })
    expect(send).not.toHaveBeenCalled()
  })

  it('正常配对 requestInteraction ↔ respondInteraction 且重复结算被忽略', async () => {
    const sent: WorkerMessage[] = []
    setInteractionSender((message) => sent.push(message))

    const promise = requestInteraction(5, approvalRequest)
    expect(sent).toHaveLength(1)
    const req = sent[0]
    expect(req.type).toBe('interaction-request')
    if (req.type !== 'interaction-request') {
      throw new Error('unexpected message type')
    }

    respondInteraction(req.requestId, { status: 'allowed', remember: true })
    respondInteraction(req.requestId, { status: 'declined' })
    await expect(promise).resolves.toEqual({ status: 'allowed', remember: true })
  })

  it('signal 中止时结算 cancelled 并发送 interaction-cancel；cancelSessionInteractions 仅影响目标会话', async () => {
    const sent: WorkerMessage[] = []
    setInteractionSender((message) => sent.push(message))

    const controller = new AbortController()
    const abortedPromise = requestInteraction(1, approvalRequest, controller.signal)
    controller.abort()
    await expect(abortedPromise).resolves.toEqual({ status: 'cancelled' })
    expect(sent.some((item) => item.type === 'interaction-cancel')).toBe(true)

    const p1 = requestInteraction(1, approvalRequest)
    const p2 = requestInteraction(2, approvalRequest)
    cancelSessionInteractions(1)
    await expect(p1).resolves.toEqual({ status: 'cancelled' })

    /* 会话 2 的请求不受影响，仍可正常应答 */
    const req2 = sent.find(
      (item): item is Extract<WorkerMessage, { type: 'interaction-request' }> =>
        item.type === 'interaction-request' && item.sessionId === 2
    )
    expect(req2).toBeDefined()
    respondInteraction(req2!.requestId, { status: 'allowed' })
    await expect(p2).resolves.toEqual({ status: 'allowed' })
  })
})
