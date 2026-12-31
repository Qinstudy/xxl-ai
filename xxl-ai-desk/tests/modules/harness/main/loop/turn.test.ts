/*
 * main/loop/turn 单元测试：一轮对话主控编排（装配 → 预检索 → 流式草稿 → 结算 → 丢弃）。
 *   - 设计意图：
 *     1. 单轮互斥（isTurnRunning）；空标题自动取前 24 字/附件名；
 *     2. RAG 预检索附着 stepNo=1 且不进入系统提示词与装配指纹；
 *     3. delta/thinking 3s 节流草稿落库；checkpoint 清草稿并覆盖；usage 写上下文分项；
 *     4. onSessionRuntimeDiscard 阻止回写并清理 abort/evict/permissions；
 *   - 回归用例（原锁定缺陷，已于上游 4e553bf1 / Issue #21 修复）：
 *     - DEFECT-H14（P0）：多轮会话按开区间 (afterId, beforeId) 加载历史，排除本轮新插入消息；
 *     - DEFECT-H15（P1）：fail() 下发的 error 事件文案不再被 describeError 嵌套包装两次；
 *     - DEFECT-H16（P1）：运行期间 abortTurn 后不再落库 completed 或触发压缩与记忆。
 * @author xxl-ai-desk 2026-12-23
 */

import { writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import { configureHarness } from '@modules/harness/main/wiring'
import type { HarnessEventPayload, HostEvent, RunAgentInput } from '@modules/harness/shared/protocol'
import type { HarnessAgentSnapshot } from '@modules/harness/shared/ports'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'
import {
  createFakeHarnessDeps,
  createProviderConfig,
  createSessionSnapshot
} from '../../../../helpers/harnessFixtures'

const turnMocks = vi.hoisted(() => ({
  abortAgent: vi.fn(),
  clearSessionPermissions: vi.fn(),
  evictAgent: vi.fn(),
  isTurnRunning: vi.fn(() => false),
  prepareRuntime: vi.fn(async () => undefined),
  runTurnRuntime: vi.fn(),
  maybeCompressSession: vi.fn(async () => undefined),
  maybeGenerateMemory: vi.fn(async () => undefined)
}))

vi.mock('@modules/harness/main/runtime/host', () => ({
  abortAgent: turnMocks.abortAgent,
  clearSessionPermissions: turnMocks.clearSessionPermissions,
  evictAgent: turnMocks.evictAgent,
  isTurnRunning: turnMocks.isTurnRunning,
  prepareRuntime: turnMocks.prepareRuntime,
  runTurnRuntime: turnMocks.runTurnRuntime
}))

vi.mock('@modules/harness/main/session/summary', () => ({
  maybeCompressSession: turnMocks.maybeCompressSession
}))

vi.mock('@modules/harness/main/memory/trigger', () => ({
  maybeGenerateMemory: turnMocks.maybeGenerateMemory
}))

import { abortTurn, onSessionRuntimeDiscard, runTurn } from '@modules/harness/main/loop/turn'

function createAgentSnapshot(overrides: Partial<HarnessAgentSnapshot> = {}): HarnessAgentSnapshot {
  return {
    id: 1,
    name: '默认助手',
    systemPrompt: '你是助手',
    skillIds: [],
    mcpIds: [],
    kbIds: [],
    tools: { fileTerminal: true, browser: false, interaction: true },
    ...overrides
  }
}

describe('harness/main/loop/turn', () => {
  let workspace: TempWorkspace
  let deps = createFakeHarnessDeps()

  beforeEach(() => {
    workspace = createTempDir('desk-turn-')
    deps = createFakeHarnessDeps()
    configureHarness(deps)
    vi.mocked(deps.data.getProject).mockReturnValue({ id: 1, path: workspace.dir })
    vi.mocked(deps.data.getAgent).mockReturnValue(createAgentSnapshot())
    vi.mocked(deps.data.getProvider).mockReturnValue(createProviderConfig())
    vi.mocked(deps.data.getSession).mockReturnValue(createSessionSnapshot({ title: '' }))
    vi.mocked(deps.store.beginTurn).mockReturnValue(10)

    turnMocks.isTurnRunning.mockReset().mockReturnValue(false)
    turnMocks.prepareRuntime.mockReset().mockResolvedValue(undefined)
    turnMocks.runTurnRuntime.mockReset().mockResolvedValue({ ok: true, messages: [] })
    turnMocks.abortAgent.mockReset()
    turnMocks.evictAgent.mockReset()
    turnMocks.clearSessionPermissions.mockReset()
    turnMocks.maybeCompressSession.mockReset().mockResolvedValue(undefined)
    turnMocks.maybeGenerateMemory.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    workspace.cleanup()
  })

  it('会话忙直接下发 sessionBusy 不落库；会话缺失/供应商停用/项目缺失/Agent 缺失给出可读错误', async () => {
    const events: HarnessEventPayload[] = []
    turnMocks.isTurnRunning.mockReturnValueOnce(true)
    await runTurn({ sessionId: 1, text: 'hi' }, (e) => events.push(e))
    expect(events[0]).toEqual({
      sessionId: 1,
      type: 'error',
      message: translate('zh', 'runtime.sessionBusy')
    })
    expect(deps.store.beginTurn).not.toHaveBeenCalled()

    /* 会话缺失 */
    const missingEvents: HarnessEventPayload[] = []
    vi.mocked(deps.data.getSession).mockReturnValueOnce(null)
    await runTurn({ sessionId: 1, text: 'hi' }, (e) => missingEvents.push(e))
    expect(missingEvents[0]).toMatchObject({
      type: 'error',
      message: translate('zh', 'runtime.sessionMissing')
    })

    /* 项目缺失 */
    vi.mocked(deps.data.getProject).mockReturnValueOnce(null)
    await runTurn({ sessionId: 1, text: 'hi' })
    expect(deps.store.updateSessionStatus).toHaveBeenLastCalledWith(1, 'failed')

    /* Agent 缺失 */
    vi.mocked(deps.data.getAgent).mockReturnValueOnce(null)
    await runTurn({ sessionId: 1, text: 'hi' })
    expect(deps.store.updateSessionStatus).toHaveBeenLastCalledWith(1, 'failed')
  })

  it('空标题首次提问自动取前 24 字；RAG 预检索附着 stepNo=1 且单库失败只降级提示', async () => {
    vi.mocked(deps.data.getAgent).mockReturnValue(createAgentSnapshot({ kbIds: [1, 2] }))
    vi.mocked(deps.data.retrieveKnowledge).mockResolvedValueOnce({
      hits: [
        { baseId: 1, baseName: '规范库', docId: 1, docName: '代码规范', chunkIndex: 0, score: 0.9, text: '使用精确版本' }
      ],
      degraded: [{ baseName: '备用库', message: 'timeout' }]
    })

    const observed: HarnessEventPayload[] = []
    await runTurn({ sessionId: 1, text: '一二三四五六七八九十一二三四五六七八九十甲乙丙丁戊己' }, (e) =>
      observed.push(e)
    )

    expect(deps.store.updateSessionTitle).toHaveBeenCalledWith(1, '一二三四五六七八九十一二三四五六七八九十甲乙丙丁')
    expect(deps.store.appendTurnToolEvent).toHaveBeenCalledWith(
      1,
      10,
      expect.objectContaining({
        toolName: 'search_knowledge',
        toolSource: 'rag',
        isError: false,
        stepNo: 1
      })
    )
    expect(observed.some((e) => e.type === 'notice' && e.message.includes('备用库'))).toBe(true)
    const runInput = turnMocks.runTurnRuntime.mock.calls[0][0] as RunAgentInput
    expect(runInput.knowledgeContext).toContain('使用精确版本')
    expect(runInput.systemPrompt).not.toContain('使用精确版本')
  })

  it('delta/thinking 3s 节流草稿落库，checkpoint 清空草稿，usage 写入上下文分项，interrupted 写中断备注', async () => {
    vi.useFakeTimers()
    turnMocks.runTurnRuntime.mockImplementationOnce(
      async (_input: RunAgentInput, onEvent: (e: HostEvent) => void) => {
        onEvent({ type: 'thinking', text: 'think-' })
        onEvent({ type: 'delta', text: 'hel' })
        onEvent({ type: 'delta', text: 'lo' })
        await vi.advanceTimersByTimeAsync(3000)
        onEvent({ type: 'usage', used: 100, window: 1000, systemTokens: 20, toolTokens: 10, messageTokens: 70 })
        onEvent({ type: 'retry', message: 'retrying' })
        onEvent({ type: 'checkpoint', messages: [{ role: 'assistant', content: [{ type: 'text', text: 'done' }] }] })
        return { ok: false, message: 'exited', interrupted: true }
      }
    )

    await runTurn({ sessionId: 1, text: 'stream' })

    /* 3s 草稿落库 + checkpoint 落库 */
    expect(deps.store.replaceTurnMessages).toHaveBeenCalledTimes(2)
    expect(deps.store.saveContextUsage).toHaveBeenCalledWith(1, 100, 1000, {
      systemTokens: 20,
      toolTokens: 10,
      messageTokens: 70
    })
    expect(deps.store.appendTurnNotice).toHaveBeenCalledWith(1, 10, 'retrying', 'retry', 'success')
    expect(deps.store.appendTurnMessages).toHaveBeenCalledWith(
      1,
      10,
      expect.arrayContaining([
        expect.objectContaining({ content: translate('zh', 'runtime.interruptedNote') })
      ])
    )
    expect(deps.store.updateSessionStatus).toHaveBeenLastCalledWith(1, 'failed')
  })

  it('多模态模型内联图片附件，非多模态回退为相对路径块；仅 text 变化不影响 runtimeFingerprint', async () => {
    const imgPath = join(workspace.dir, 'pic.png')
    writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]))
    const attachment = { name: 'pic.png', path: imgPath, size: 5, kind: 'image' as const }

    /* 多模态 */
    vi.mocked(deps.data.getSession).mockReturnValue(
      createSessionSnapshot({ title: 't', modelId: 'chat-vision' })
    )
    await runTurn({ sessionId: 1, text: '看图', attachments: [attachment] })
    const visionInput = turnMocks.runTurnRuntime.mock.calls[0][0] as RunAgentInput
    expect(visionInput.images).toHaveLength(1)
    expect(visionInput.text).toBe('看图')

    /* 同配置不同 text：指纹一致 */
    await runTurn({ sessionId: 1, text: '另一句', attachments: [attachment] })
    const visionInput2 = turnMocks.runTurnRuntime.mock.calls[1][0] as RunAgentInput
    expect(visionInput2.runtimeFingerprint).toBe(visionInput.runtimeFingerprint)

    /* 非多模态：回退路径块 */
    vi.mocked(deps.data.getSession).mockReturnValue(
      createSessionSnapshot({ title: 't', modelId: 'chat-basic' })
    )
    await runTurn({ sessionId: 1, text: '看图', attachments: [attachment] })
    const textInput = turnMocks.runTurnRuntime.mock.calls[2][0] as RunAgentInput
    expect(textInput.images).toEqual([])
    expect(textInput.text).toContain('pic.png')
    expect(textInput.runtimeFingerprint).not.toBe(visionInput.runtimeFingerprint)
  })

  it('onSessionRuntimeDiscard 阻止最终落库并调用 abortAgent / evictAgent / clearSessionPermissions', async () => {
    let resolveRun!: (value: { ok: true; messages: unknown[] }) => void
    turnMocks.runTurnRuntime.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRun = resolve
        })
    )

    const p = runTurn({ sessionId: 1, text: 'long' })
    await Promise.resolve()
    await onSessionRuntimeDiscard(1)
    resolveRun({ ok: true, messages: [{ role: 'assistant', content: [{ type: 'text', text: 'late' }] }] })
    await p

    expect(turnMocks.abortAgent).toHaveBeenCalledWith(1)
    expect(turnMocks.evictAgent).toHaveBeenCalledWith(1)
    expect(turnMocks.clearSessionPermissions).toHaveBeenCalledWith(1)
    expect(deps.store.replaceTurnMessages).not.toHaveBeenCalled()
  })

  /*
   * DEFECT-H14（P0，已于上游 4e553bf1 / Issue #21 修复，升级为永久回归用例）
   * 同步按上游新增的第 4 参数 beforeId 实现开区间 (afterId, beforeId) 过滤。
   */
  it('多轮会话应加载 summary.lastMessageId 与本轮 turnId 之间的历史消息（DEFECT-H14）', async () => {
    vi.mocked(deps.data.getSessionSummary).mockReturnValue({ summary: '旧摘要', lastMessageId: 2 })
    vi.mocked(deps.store.beginTurn).mockReturnValue(10)
    vi.mocked(deps.store.listHistoryMessagesAfter).mockImplementation((_sid, afterId, _multimodal, beforeId = 0) => {
      const all = [
        { id: 1, sessionId: 1, messageId: 1, role: 'user', source: null, content: 'turn1', data: JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'turn1' }] }), addTime: '' },
        { id: 5, sessionId: 1, messageId: 5, role: 'user', source: null, content: 'turn2', data: JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'turn2' }] }), addTime: '' },
        { id: 10, sessionId: 1, messageId: 10, role: 'user', source: null, content: 'turn3', data: JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'turn3' }] }), addTime: '' }
      ]
      return all.filter((row) => row.messageId > afterId && (beforeId <= 0 || row.messageId < beforeId))
    })

    await runTurn({ sessionId: 1, text: 'turn3' })
    const runInput = turnMocks.runTurnRuntime.mock.calls[0][0] as RunAgentInput
    expect(runInput.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'turn2' }] }
    ])
  })

  /*
   * DEFECT-H15（P1，已于上游 4e553bf1 / Issue #21 修复，升级为永久回归用例）
   */
  it('fail() 下发的 error 事件文案不应被 describeError 嵌套包装两次（DEFECT-H15）', async () => {
    turnMocks.runTurnRuntime.mockResolvedValueOnce({ ok: false, message: 'connection refused' })
    const events: HarnessEventPayload[] = []

    await runTurn({ sessionId: 1, text: 'hi' }, (e) => events.push(e))
    const errEvent = events.find((e) => e.type === 'error')
    const persistedCalls = vi.mocked(deps.store.appendTurnMessages).mock.calls
    const persistedText = persistedCalls[0][2][0].content

    expect(errEvent && 'message' in errEvent ? errEvent.message : '').toBe(persistedText)
  })

  /*
   * DEFECT-H16（P1，已于上游 4e553bf1 / Issue #21 修复，升级为永久回归用例）
   */
  it('用户 abortTurn 后即使 worker 返回 ok:true 也不应落库 completed 或触发摘要/记忆（DEFECT-H16）', async () => {
    let resolveRun!: (value: { ok: true; messages: unknown[] }) => void
    turnMocks.runTurnRuntime.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRun = resolve
        })
    )

    const p = runTurn({ sessionId: 1, text: 'hi' })
    await Promise.resolve()
    await abortTurn(1)
    resolveRun({ ok: true, messages: [] })
    await p

    expect(deps.store.updateSessionStatus).not.toHaveBeenCalledWith(1, 'completed')
    expect(turnMocks.maybeCompressSession).not.toHaveBeenCalled()
    expect(turnMocks.maybeGenerateMemory).not.toHaveBeenCalled()
  })
})
