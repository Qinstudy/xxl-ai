/*
 * worker/loop 单元测试：运行时消息辅助函数与 runPrompt 控制流状态机。
 *   - 设计意图：
 *     1. 连续异常最多 5 次（间隔 3s），正常返回（含 length 截断）清零计数；
 *     2. length 截断使用 runtime.continuePrompt 续写并标记 source='runtime:continue'；
 *     3. 终止判定仅认 abortedSessions 标记，避免普通错误文本含 aborted 被误判为用户终止；
 *     4. 多模态 images 仅随首轮提问发送；
 *   - 已锁定缺陷：
 *     - DEFECT-H13a：携带 knowledgeContext 的首轮提问入上下文后抛错，hasUserText 严格比对原 text 返回 false，
 *       导致重试复位 first=true 重复注入 RAG 与图片；
 *     - DEFECT-H13b：上下文已有上一轮 assistant(stop) 时，本轮未产出新助手消息即返回，
 *       lastAssistant(agent) 忽略 start 误判为 done。
 * @author xxl-ai-desk 2026-12-23
 */

import type { Agent, AgentEvent } from '@earendil-works/pi-agent-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import type { HostEvent } from '@modules/harness/shared/protocol'
import {
  appendAbortNote,
  appendAssistantNote,
  contextTokensOf,
  hasUserText,
  lastAssistant,
  markRuntimePrompt,
  toolResultText,
  type RuntimeMessage
} from '@modules/harness/worker/loop/message'
import { applyRunMessages, runPrompt } from '@modules/harness/worker/loop'
import { MAX_CONSECUTIVE_FAILURES, RETRY_DELAY_MS } from '@modules/harness/worker/loop/retry'
import { abortAgent, clearSessionAbort } from '@modules/harness/worker/session/runtime'

interface PromptCall {
  text: string
  images?: unknown[]
}

/* 构造确定性 Fake Pi Agent */
function createFakeAgent(
  initialMessages: RuntimeMessage[],
  onPrompt: (
    ctx: {
      agent: Agent
      emit: (event: AgentEvent) => void
      calls: PromptCall[]
    },
    text: string,
    images?: unknown[]
  ) => Promise<void> | void
) {
  const listeners = new Set<(event: AgentEvent) => void>()
  const calls: PromptCall[] = []
  const agent = {
    state: {
      systemPrompt: 'sys',
      model: { contextWindow: 10000 },
      tools: [{ name: 'read', label: '读取文件' }],
      messages: [...initialMessages]
    },
    subscribe(listener: (event: AgentEvent) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async prompt(text: string, images?: unknown[]) {
      calls.push({ text, images })
      const emit = (event: AgentEvent) => {
        for (const listener of listeners) {
          listener(event)
        }
      }
      await onPrompt({ agent: agent as unknown as Agent, emit, calls }, text, images)
    },
    abort: vi.fn()
  }
  return { agent: agent as unknown as Agent, calls }
}

describe('harness/worker/loop/message', () => {
  it('contextTokensOf 仅统计 assistant 消息；toolResultText 兼容字符串与块数组', () => {
    expect(contextTokensOf({ role: 'user', usage: { totalTokens: 50 } })).toBe(0)
    expect(contextTokensOf({ role: 'assistant', usage: { input: 10, output: 5 } })).toBe(15)
    expect(toolResultText({ content: 'raw text' })).toBe('raw text')
    expect(
      toolResultText({
        content: [
          'head',
          { type: 'text', text: 'body' },
          { type: 'image', data: 'QUJD' },
          { type: 'text', text: '' }
        ]
      })
    ).toBe('head\nbody')
    expect(toolResultText(undefined)).toBe('')
  })

  it('hasUserText / markRuntimePrompt / lastAssistant / appendAbortNote / appendAssistantNote 语义准确', () => {
    const { agent } = createFakeAgent(
      [
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'hi' }], stopReason: 'stop' }
      ],
      () => undefined
    )

    expect(hasUserText(agent, 'hello')).toBe(true)
    expect(hasUserText(agent, 'missing')).toBe(false)
    expect(lastAssistant(agent)?.stopReason).toBe('stop')

    const from = (agent.state.messages as RuntimeMessage[]).length
    ;(agent.state.messages as RuntimeMessage[]).push({
      role: 'user',
      content: [{ type: 'text', text: 'continue' }]
    })
    markRuntimePrompt(agent, from, 'runtime:continue')
    expect((agent.state.messages as RuntimeMessage[])[from].source).toBe('runtime:continue')

    /* 本轮无新 assistant 时 appendAbortNote 新推一条 */
    appendAbortNote(agent, from, 'ABORTED')
    expect(lastAssistant(agent)?.stopReason).toBe('aborted')
    expect((agent.state.messages as RuntimeMessage[]).length).toBe(from + 2)

    /* 追加到已有 assistant 并同步终态 */
    appendAssistantNote(agent, 'ERR', true, 'error')
    expect(lastAssistant(agent)?.stopReason).toBe('error')
    expect((lastAssistant(agent)?.content as unknown[]).length).toBe(2)
  })
})

describe('harness/worker/loop (applyRunMessages & runPrompt)', () => {
  afterEach(() => {
    vi.useRealTimers()
    clearSessionAbort(701)
    clearSessionAbort(702)
    clearSessionAbort(703)
    clearSessionAbort(704)
    clearSessionAbort(705)
    clearSessionAbort(706)
  })

  it('applyRunMessages 保留全部 system 消息并替换历史消息', () => {
    const { agent } = createFakeAgent(
      [
        { role: 'user', content: [{ type: 'text', text: 'old' }] },
        { role: 'system', content: [{ type: 'text', text: 'sys-rule' }] }
      ],
      () => undefined
    )

    applyRunMessages(agent, [{ role: 'user', content: [{ type: 'text', text: 'new' }] }])
    expect((agent.state.messages as RuntimeMessage[]).map((m) => m.role)).toEqual(['system', 'user'])
  })

  it('正常 stop 轮次转发 delta/thinking/tool_start/tool_end/usage/checkpoint/done', async () => {
    const events: HostEvent[] = []
    const { agent } = createFakeAgent([], ({ agent: current, emit }, text) => {
      const userMsg: RuntimeMessage = { role: 'user', content: [{ type: 'text', text }] }
      const assistantMsg: RuntimeMessage = {
        role: 'assistant',
        content: [{ type: 'text', text: '完成' }],
        stopReason: 'stop',
        usage: { input: 10, output: 20, totalTokens: 30 }
      }
      ;(current.state.messages as RuntimeMessage[]).push(userMsg, assistantMsg)
      emit({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: '思考' } } as AgentEvent)
      emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '完成' } } as AgentEvent)
      emit({
        type: 'tool_execution_start',
        toolCallId: 'tc-1',
        toolName: 'read',
        args: { path: 'a.ts' }
      } as AgentEvent)
      emit({
        type: 'tool_execution_end',
        toolCallId: 'tc-1',
        toolName: 'read',
        isError: false,
        result: { content: [{ type: 'text', text: 'ok' }], details: { lines: 1 } },
        durationMs: 12
      } as unknown as AgentEvent)
      emit({ type: 'message_end', message: assistantMsg } as AgentEvent)
    })

    const added = await runPrompt({
      agent,
      text: '你好',
      sink: (event) => events.push(event)
    })

    expect(added).toHaveLength(2)
    expect(events.map((e) => e.type)).toEqual([
      'thinking',
      'delta',
      'tool_start',
      'tool_end',
      'usage',
      'checkpoint',
      'done'
    ])
    const toolStart = events.find((e) => e.type === 'tool_start')
    expect(toolStart).toMatchObject({ toolLabel: '读取文件', toolSource: 'builtin' })
  })

  it('连续失败 4 次后第 5 次成功：发送 4 次 retry 并以 done 结束；连续 5 次失败发送 error', async () => {
    vi.useFakeTimers()

    /* 4 次失败 + 第 5 次成功 */
    let attempt = 0
    const retryEvents: HostEvent[] = []
    const { agent: recoverAgent } = createFakeAgent([], ({ agent: current }, text) => {
      attempt += 1
      if (attempt === 1) {
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'user',
          content: [{ type: 'text', text }]
        })
      }
      if (attempt < MAX_CONSECUTIVE_FAILURES) {
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: `fail-${attempt}`
        })
      } else {
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [{ type: 'text', text: 'recovered' }],
          stopReason: 'stop'
        })
      }
    })

    const run1 = runPrompt({
      agent: recoverAgent,
      text: 'test-recover',
      images: [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }],
      sink: (event) => retryEvents.push(event)
    })
    for (let i = 0; i < MAX_CONSECUTIVE_FAILURES - 1; i += 1) {
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    await run1

    expect(retryEvents.filter((e) => e.type === 'retry')).toHaveLength(4)
    expect(retryEvents[retryEvents.length - 1]).toEqual({ type: 'done' })

    /* 连续 5 次失败（且报错文案含 "aborted" 但未标记终止时仍按重试处理） */
    const failEvents: HostEvent[] = []
    const { agent: failAgent, calls } = createFakeAgent([], () => {
      throw new Error('upstream aborted connection')
    })

    const run2 = runPrompt({
      agent: failAgent,
      text: 'test-fail',
      sessionId: 701,
      sink: (event) => failEvents.push(event)
    })
    for (let i = 0; i < MAX_CONSECUTIVE_FAILURES - 1; i += 1) {
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    await run2

    expect(calls).toHaveLength(MAX_CONSECUTIVE_FAILURES)
    expect(failEvents.filter((e) => e.type === 'retry')).toHaveLength(4)
    expect(failEvents[failEvents.length - 1].type).toBe('error')
  })

  it('length 截断清零连续失败计数并以 runtime:continue 续写；图片仅随首轮发送', async () => {
    vi.useFakeTimers()
    const events: HostEvent[] = []
    let step = 0
    const { agent, calls } = createFakeAgent([], ({ agent: current }, text) => {
      step += 1
      if (step === 1) {
        ;(current.state.messages as RuntimeMessage[]).push({ role: 'user', content: [{ type: 'text', text }] })
      }
      if (step <= 3) {
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: 'transient'
        })
      } else if (step === 4) {
        /* 截断：应清零前面 3 次失败 */
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [{ type: 'text', text: 'part1' }],
          stopReason: 'length'
        })
      } else if (step <= 8) {
        /* 截断后又连续失败 4 次（若未清零则会提前终止） */
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: 'after-length'
        })
      } else {
        ;(current.state.messages as RuntimeMessage[]).push({
          role: 'assistant',
          content: [{ type: 'text', text: 'part2' }],
          stopReason: 'stop'
        })
      }
    })

    const promise = runPrompt({
      agent,
      text: 'long-task',
      images: [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }],
      sink: (event) => events.push(event)
    })
    for (let i = 0; i < 8; i += 1) {
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    await promise

    expect(events[events.length - 1]).toEqual({ type: 'done' })
    expect(calls[0].images).toHaveLength(1)
    expect(calls[1].text).toBe(translate('zh', 'runtime.continuePrompt'))
    expect(calls[1].images).toBeUndefined()
  })

  it('进入循环前已标记终止：不调用 prompt，直接写终止备注并发送 notice(aborted)+done', async () => {
    const events: HostEvent[] = []
    const { agent, calls } = createFakeAgent([], () => undefined)
    await abortAgent(702)

    await runPrompt({
      agent,
      text: 'cancelled',
      sessionId: 702,
      sink: (event) => events.push(event)
    })

    expect(calls).toHaveLength(0)
    expect(events).toEqual([
      { type: 'notice', message: translate('zh', 'runtime.abortNote'), status: 'aborted' },
      { type: 'done' }
    ])
  })

  /*
   * DEFECT-H13a：src/modules/harness/worker/loop/index.ts#L387-L389
   * 实际缺陷：首轮传入 knowledgeContext 时，agent.state.messages 中保存的用户消息文本是
   * `${knowledgeContext}\n\n${text}`；后续抛异常时 hasUserText(agent, text) 严格比对原 text 返回 false，
   * 导致 first 被错误复位为 true，重试时重复注入 knowledgeContext 与多模态 images。
   */
  it.fails('带 knowledgeContext 的首轮已入上下文后抛错重试不应重复注入 RAG 与图片（DEFECT-H13a）', async () => {
    vi.useFakeTimers()
    let step = 0
    const { agent, calls } = createFakeAgent([], ({ agent: current }, text) => {
      step += 1
      if (step === 1) {
        ;(current.state.messages as RuntimeMessage[]).push({ role: 'user', content: [{ type: 'text', text }] })
        throw new Error('network hiccup')
      }
      ;(current.state.messages as RuntimeMessage[]).push({
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        stopReason: 'stop'
      })
    })

    const promise = runPrompt({
      agent,
      text: '问题正文',
      knowledgeContext: '## 知识库检索结果\n参考片段',
      images: [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }],
      sessionId: 705,
      sink: () => undefined
    })
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    await promise

    expect(calls[1].text).toBe(translate('zh', 'runtime.continuePrompt'))
    expect(calls[1].images).toBeUndefined()
  })

  /*
   * DEFECT-H13b：src/modules/harness/worker/loop/index.ts#L326-L333
   * 实际缺陷：lastAssistant(agent) 从消息列表末尾扫描但不限定 >= start；
   * 上下文已有上一轮 assistant(stop) 且本轮 prompt 未生成新助手消息时，会误把上一轮 stop 当成本轮成功。
   */
  it.fails('上一轮已有 assistant(stop) 时，本轮未产出新助手消息不应误判为 done（DEFECT-H13b）', async () => {
    vi.useFakeTimers()
    const events: HostEvent[] = []
    const { agent } = createFakeAgent(
      [
        { role: 'user', content: [{ type: 'text', text: 'prev' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'prev-ok' }], stopReason: 'stop' }
      ],
      () => {
        /* 模拟异常静默返回：没有追加新的 assistant 消息 */
      }
    )

    const promise = runPrompt({
      agent,
      text: 'new-turn',
      sessionId: 706,
      sink: (event) => events.push(event)
    })
    for (let i = 0; i < MAX_CONSECUTIVE_FAILURES; i += 1) {
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS)
    }
    await promise

    expect(events[events.length - 1].type).toBe('error')
  })
})
