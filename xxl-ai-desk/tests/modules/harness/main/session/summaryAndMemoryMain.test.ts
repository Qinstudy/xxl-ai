/*
 * main/session/summary & main/memory/trigger 单元测试：
 *   - 设计意图：
 *     1. maybeCompressSession：满足无摘要 / 轮次>=20 / 上下文>=80% 触发压缩，同会话并发去重，
 *        生成期间会话删除则丢弃结果，失败保留旧摘要与游标；
 *     2. maybeGenerateMemory：全局开关开启 + 无记忆或超 5 分钟保鲜期 + 有新消息时触发，
 *        过滤注入消息/工具结果/error/aborted 消息，同项目并发去重；
 *   - 已锁定缺陷：
 *     - DEFECT-H18：maybeGenerateMemory 在异步等待模型返回期间未复核项目是否仍存在，
 *       项目已删除时仍会调用 store.saveMemory 写入孤儿记忆。
 * @author xxl-ai-desk 2026-12-23
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MEMORY_REFRESH_MS } from '@modules/plugin/memory/shared'
import { configureHarness } from '@modules/harness/main/wiring'
import type { HistoryMessage, ProjectMessages } from '@modules/harness/shared/ports'
import {
  createFakeHarnessDeps,
  createHarnessSettings,
  createSessionSnapshot
} from '../../../../helpers/harnessFixtures'

const hostMock = vi.hoisted(() => ({
  requestWorker: vi.fn()
}))

vi.mock('@modules/harness/main/runtime/host', () => ({
  GENERATE_REQUEST_TIMEOUT: 180000,
  requestWorker: hostMock.requestWorker
}))

import { maybeCompressSession } from '@modules/harness/main/session/summary'
import { maybeGenerateMemory } from '@modules/harness/main/memory/trigger'

function msgRow(overrides: Partial<HistoryMessage> = {}): HistoryMessage {
  return {
    id: 1,
    sessionId: 1,
    messageId: 1,
    role: 'user',
    source: null,
    content: 'hi',
    data: JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'hi' }] }),
    addTime: '2026-12-23T00:00:00.000Z',
    ...overrides
  }
}

describe('harness/main/session/summary (maybeCompressSession)', () => {
  beforeEach(() => {
    hostMock.requestWorker.mockReset()
  })

  it('已有摘要且轮次<20、使用率<80%时跳过；达到80%或轮次>=20触发并推进游标', async () => {
    const deps = createFakeHarnessDeps()
    configureHarness(deps)
    vi.mocked(deps.store.getSessionSummary).mockReturnValue({ summary: '旧摘要', lastMessageId: 5 })
    vi.mocked(deps.store.listHistoryMessagesAfter).mockReturnValue([
      msgRow({ messageId: 8, role: 'user', content: 'q', data: JSON.stringify({ content: [{ type: 'text', text: 'q' }] }) }),
      msgRow({
        messageId: 9,
        role: 'assistant',
        data: JSON.stringify({
          content: [
            { type: 'text', text: 'a' },
            { type: 'toolCall', name: 'read', arguments: { path: 'a.ts' } }
          ]
        })
      }),
      msgRow({
        messageId: 9,
        role: 'toolResult',
        content: 'R'.repeat(600),
        data: JSON.stringify({ content: [{ type: 'text', text: 'R'.repeat(600) }] })
      }),
      msgRow({ messageId: 10, role: 'user', source: 'runtime:continue', content: '继续' })
    ])
    vi.mocked(deps.store.countTurnsAfter).mockReturnValue(3)

    /* 不满足阈值：跳过 */
    await maybeCompressSession({ sessionId: 1, usage: { used: 50, window: 100 } })
    expect(hostMock.requestWorker).not.toHaveBeenCalled()

    /* 上下文 >= 80%：触发并检查转录过滤与 toolResult 截断 */
    hostMock.requestWorker.mockResolvedValueOnce('新摘要内容')
    await maybeCompressSession({ sessionId: 1, usage: { used: 80, window: 100 } })

    const [buildFn] = hostMock.requestWorker.mock.calls[0]
    const req = buildFn('r1')
    expect(req.input.transcript).toContain('tool_call: read')
    expect(req.input.transcript).toContain('…')
    expect(req.input.transcript).not.toContain('继续')
    expect(deps.store.saveSessionSummary).toHaveBeenCalledWith(1, '新摘要内容', 10)
  })

  it('生成期间会话已删除则丢弃结果；并发去重与空结果失败隔离', async () => {
    const deps = createFakeHarnessDeps()
    configureHarness(deps)
    vi.mocked(deps.store.getSessionSummary).mockReturnValue({ summary: '', lastMessageId: 0 })
    vi.mocked(deps.store.listHistoryMessagesAfter).mockReturnValue([msgRow({ messageId: 2 })])

    let resolveWorker!: (text: string) => void
    hostMock.requestWorker.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveWorker = resolve
        })
    )

    const p1 = maybeCompressSession({ sessionId: 2, usage: null })
    const p2 = maybeCompressSession({ sessionId: 2, usage: null })
    expect(hostMock.requestWorker).toHaveBeenCalledTimes(1)

    vi.mocked(deps.store.isSessionActive).mockReturnValue(false)
    resolveWorker('should-drop')
    await Promise.all([p1, p2])
    expect(deps.store.saveSessionSummary).not.toHaveBeenCalled()

    /* 锁已释放，返回空串应失败隔离不写库 */
    vi.mocked(deps.store.isSessionActive).mockReturnValue(true)
    hostMock.requestWorker.mockResolvedValueOnce('   ')
    await maybeCompressSession({ sessionId: 2, usage: null })
    expect(deps.store.saveSessionSummary).not.toHaveBeenCalled()
  })
})

describe('harness/main/memory/trigger (maybeGenerateMemory)', () => {
  beforeEach(() => {
    hostMock.requestWorker.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('开关关闭或 5 分钟保鲜期内跳过；满足条件过滤 error/aborted/toolResult 后保存并推进游标', async () => {
    const deps = createFakeHarnessDeps()
    configureHarness(deps)
    const session = createSessionSnapshot({ id: 5, projectId: 10 })

    /* 全局关闭 */
    vi.mocked(deps.data.getSettings).mockReturnValue(createHarnessSettings({ memoryEnabled: false }))
    await maybeGenerateMemory(session)
    expect(hostMock.requestWorker).not.toHaveBeenCalled()

    /* 开启但在 5 分钟保鲜期内 */
    vi.mocked(deps.data.getSettings).mockReturnValue(createHarnessSettings({ memoryEnabled: true }))
    vi.mocked(deps.data.getProject).mockReturnValue({ id: 10, path: '/proj' })
    vi.mocked(deps.data.getMemoryState).mockReturnValue({
      content: '已有记忆',
      lastMessageTime: '2026-12-23T00:00:00.000Z',
      updateTime: new Date(Date.now() - MEMORY_REFRESH_MS + 10_000).toISOString()
    })
    await maybeGenerateMemory(session)
    expect(hostMock.requestWorker).not.toHaveBeenCalled()

    /* 超过保鲜期：触发并验证转录过滤 */
    vi.mocked(deps.data.getMemoryState).mockReturnValue({
      content: '旧记忆',
      lastMessageTime: '2026-12-22T00:00:00.000Z',
      updateTime: new Date(Date.now() - MEMORY_REFRESH_MS - 10_000).toISOString()
    })
    const pending: ProjectMessages = {
      total: 4,
      lastMessageTime: '2026-12-23T05:00:00.000Z',
      sessions: [
        {
          sessionId: 5,
          title: '需求讨论',
          messages: [
            msgRow({ role: 'user', content: '使用 vitest', data: JSON.stringify({ content: [{ type: 'text', text: '使用 vitest' }] }) }),
            msgRow({ role: 'assistant', data: JSON.stringify({ stopReason: 'error', content: [{ type: 'text', text: '报错了' }] }) }),
            msgRow({ role: 'assistant', data: JSON.stringify({ stopReason: 'aborted', content: [{ type: 'text', text: '已终止' }] }) }),
            msgRow({ role: 'toolResult', content: 'tool-out', data: JSON.stringify({ content: [{ type: 'text', text: 'tool-out' }] }) })
          ]
        }
      ]
    }
    vi.mocked(deps.store.listNewProjectMessages).mockReturnValue(pending)
    hostMock.requestWorker.mockResolvedValueOnce('新记忆正文')

    await maybeGenerateMemory(session)
    const [buildFn] = hostMock.requestWorker.mock.calls[0]
    const req = buildFn('mem-1')
    expect(req.input.transcript).toContain('使用 vitest')
    expect(req.input.transcript).not.toContain('报错了')
    expect(req.input.transcript).not.toContain('已终止')
    expect(req.input.transcript).not.toContain('tool-out')
    expect(deps.store.saveMemory).toHaveBeenCalledWith(10, '新记忆正文', '2026-12-23T05:00:00.000Z')
  })

  /*
   * DEFECT-H18：src/modules/harness/main/memory/trigger.ts#L183
   * 实际缺陷：异步调用 worker 生成记忆返回后未再次校验项目是否仍存在（getProject），
   * 若生成期间项目被删除，仍会调用 store.saveMemory 写入孤儿记忆。
   */
  it.fails('生成记忆期间项目被删除时应丢弃结果，不再写入孤儿记忆（DEFECT-H18）', async () => {
    const deps = createFakeHarnessDeps()
    configureHarness(deps)
    const session = createSessionSnapshot({ id: 8, projectId: 20 })
    vi.mocked(deps.data.getProject).mockReturnValue({ id: 20, path: '/proj2' })
    vi.mocked(deps.data.getMemoryState).mockReturnValue({ content: '', lastMessageTime: '', updateTime: '' })
    vi.mocked(deps.store.listNewProjectMessages).mockReturnValue({
      total: 1,
      lastMessageTime: '2026-12-23T06:00:00.000Z',
      sessions: [{ sessionId: 8, title: '', messages: [msgRow()] }]
    })

    let resolveWorker!: (text: string) => void
    hostMock.requestWorker.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveWorker = resolve
        })
    )

    const p = maybeGenerateMemory(session)
    /* 模拟异步返回前项目已被删除 */
    vi.mocked(deps.data.getProject).mockReturnValue(null)
    resolveWorker('orphan-memory')
    await p

    expect(deps.store.saveMemory).not.toHaveBeenCalled()
  })
})
