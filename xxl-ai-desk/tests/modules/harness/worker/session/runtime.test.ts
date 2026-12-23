/*
 * worker/session/runtime 单元测试：Agent 缓存复用、指纹失效与终止解耦机制。
 *   - 设计意图：
 *     1. acquireAgent 按 sessionId + fingerprint 复用 Promise<Agent>，指纹变化自动重建；
 *     2. activeAgents 与缓存解耦：即使已 evictAgent，abortAgent 仍能命中当前运行；
 *     3. abortedSessions 覆盖 Agent 尚未创建完成时就点击终止的竞态；
 *   - 已锁定缺陷：
 *     - DEFECT-H12：create() 失败被 reject 后，缓存永久保留失败 Promise，导致相同指纹后续调用永久失败。
 * @author xxl-ai-desk 2026-12-23
 */

import type { Agent } from '@earendil-works/pi-agent-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  abortAgent,
  acquireAgent,
  clearSessionAbort,
  evictAgent,
  isSessionAborted,
  markActiveAgent,
  unmarkActiveAgent
} from '@modules/harness/worker/session/runtime'

function createFakeAgent() {
  return { abort: vi.fn() } as unknown as Agent & { abort: ReturnType<typeof vi.fn> }
}

describe('harness/worker/session/runtime', () => {
  const usedIds: number[] = []

  function allocSession(id: number): number {
    usedIds.push(id)
    return id
  }

  afterEach(() => {
    while (usedIds.length > 0) {
      const id = usedIds.pop()!
      unmarkActiveAgent(id)
      evictAgent(id)
      clearSessionAbort(id)
    }
  })

  it('acquireAgent 在指纹一致时复用同一 Promise，指纹变化或 evictAgent 后重建', async () => {
    const sid = allocSession(901)
    const a1 = createFakeAgent()
    const a2 = createFakeAgent()
    const a3 = createFakeAgent()
    const create = vi
      .fn<() => Promise<Agent>>()
      .mockResolvedValueOnce(a1)
      .mockResolvedValueOnce(a2)
      .mockResolvedValueOnce(a3)

    const p1 = acquireAgent(sid, 'fp-1', create)
    const p2 = acquireAgent(sid, 'fp-1', create)
    expect(p1).toBe(p2)
    expect(await p1).toBe(a1)
    expect(create).toHaveBeenCalledTimes(1)

    /* 指纹变化自动重建 */
    expect(await acquireAgent(sid, 'fp-2', create)).toBe(a2)
    expect(create).toHaveBeenCalledTimes(2)

    /* evictAgent 后同指纹重建 */
    evictAgent(sid)
    expect(await acquireAgent(sid, 'fp-2', create)).toBe(a3)
    expect(create).toHaveBeenCalledTimes(3)
  })

  it('abortAgent 提前登记 abortedSessions，clearSessionAbort 可清除', async () => {
    const sid = allocSession(902)
    expect(isSessionAborted(sid)).toBe(false)

    await abortAgent(sid)
    expect(isSessionAborted(sid)).toBe(true)

    clearSessionAbort(sid)
    expect(isSessionAborted(sid)).toBe(false)
  })

  it('abortAgent 优先命中 activeAgents（即使缓存已 evict），否则等待缓存就绪后 abort', async () => {
    const sid1 = allocSession(903)
    const active = createFakeAgent()
    const staleCached = createFakeAgent()
    await acquireAgent(sid1, 'fp', async () => staleCached)
    markActiveAgent(sid1, active)
    evictAgent(sid1)

    await abortAgent(sid1)
    expect(active.abort).toHaveBeenCalledTimes(1)
    expect(staleCached.abort).not.toHaveBeenCalled()

    const sid2 = allocSession(904)
    const cached = createFakeAgent()
    let resolveCreate!: (value: Agent) => void
    void acquireAgent(
      sid2,
      'fp',
      () =>
        new Promise<Agent>((resolve) => {
          resolveCreate = resolve
        })
    )
    const abortPromise = abortAgent(sid2)
    resolveCreate(cached)
    await abortPromise
    expect(cached.abort).toHaveBeenCalledTimes(1)
  })

  it('缓存的 create() reject 时 abortAgent 吞掉异常不向外抛出', async () => {
    const sid = allocSession(905)
    const failedPromise = acquireAgent(sid, 'fp', async () => {
      throw new Error('model not found')
    })
    await expect(failedPromise).rejects.toThrow('model not found')
    await expect(abortAgent(sid)).resolves.toBeUndefined()
    expect(isSessionAborted(sid)).toBe(true)
  })

  /*
   * DEFECT-H12：src/modules/harness/worker/session/runtime.ts#L25-L37
   * 实际缺陷：acquireAgent 把 create() 返回的 Promise 直接存入 runtimes 且未挂 catch 清理，
   * 首次构建失败后（如临时网络抖动/模型暂缺），相同 sessionId + fingerprint 会永久命中已 rejected Promise。
   */
  it.fails('acquireAgent 首次 create() reject 后，相同指纹再次调用应重新尝试创建（DEFECT-H12）', async () => {
    const sid = allocSession(906)
    const recovered = createFakeAgent()
    const create = vi
      .fn<() => Promise<Agent>>()
      .mockRejectedValueOnce(new Error('transient error'))
      .mockResolvedValueOnce(recovered)

    await expect(acquireAgent(sid, 'fp-same', create)).rejects.toThrow('transient error')
    await expect(acquireAgent(sid, 'fp-same', create)).resolves.toBe(recovered)
    expect(create).toHaveBeenCalledTimes(2)
  })
})
