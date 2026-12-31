/*
 * chat/renderer 消息映射、流式状态机、发送队列与最近会话 LRU 单元测试：
 *   - 设计意图：
 *     1. messageMapping：按需加载、连续 retry 不合并、processOnly 不进正文、隐藏 error/中止 notice；
 *     2. createChatStream：80ms 节流、tool_start 标 processOnly、tool_end 回填、多会话隔离与 discard；
 *     3. createChatQueue：会话隔离 FIFO、空队列删键、prune 清理无效会话；
 *     4. useRecentSessions：置顶去重、上限 10 淘汰、离开草稿移除 draft key；
 *   - 已锁定缺陷：
 *     - DEFECT-C05（P2）：aborted / 无 error 失败兜底提示在 refreshContent 之后追加，导致 message.content 为空；
 *     - DEFECT-C06（P2）：失败轮次 record.content 非空时无条件跳过 lastAnswerId，丢失失败前的尝试正文。
 * @author xxl-ai-desk 2026-12-23
 */

import { nextTick, ref } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@modules/toolPanel/toolPanel/renderer', () => ({
  DRAFT_SESSION_KEY: 'draft'
}))

import zhCommon from '@modules/common/shared/i18n/locales/zh.json'
import enCommon from '@modules/common/shared/i18n/locales/en.json'
import zhChat from '@modules/chat/i18n/zh.json'
import enChat from '@modules/chat/i18n/en.json'
import zhHarness from '@modules/harness/i18n/zh.json'
import enHarness from '@modules/harness/i18n/en.json'
import { registerMessages, t } from '@modules/common/renderer/i18n'
import {
  appendPart,
  mapAssistantEvents,
  mapConversation,
  refreshContent
} from '@modules/chat/renderer/store/messageMapping'
import { createChatStream } from '@modules/chat/renderer/store/stream'
import { createChatQueue } from '@modules/chat/renderer/store/queue'
import { useRecentSessions } from '@modules/chat/renderer/composables/useRecentSessions'
import type { UiMessage } from '@modules/chat/renderer/types'
import { makeStoredEvent, makeStoredMessage } from '../../../helpers/sqlite'

describe('chat/renderer/messageMapping, stream, queue & recentSessions', () => {
  beforeAll(() => {
    registerMessages({
      zh: { ...zhCommon, ...zhChat, ...zhHarness },
      en: { ...enCommon, ...enChat, ...enHarness }
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('messageMapping：忽略隐藏消息、按需置 processLoaded=false、连续 retry 不合并、隐藏终态 error/aborted 过程提示', () => {
    const conv = mapConversation({
      messages: [
        makeStoredMessage({ id: 1, role: 'user', parentMessageId: 0, content: '问', visible: true }),
        makeStoredMessage({ id: 2, role: 'user', parentMessageId: 0, content: '隐藏', visible: false }),
        makeStoredMessage({ id: 3, role: 'assistant', parentMessageId: 1, content: '答', status: 'success' })
      ]
    })
    expect(conv).toHaveLength(2)
    expect(conv[1].processLoaded).toBe(false)
    expect(conv[1].content).toBe('答')

    const msg: UiMessage = { id: 1, role: 'assistant', content: '', parts: [], attachments: [], addTime: '' }
    appendPart(msg, { type: 'text', text: 'A' })
    appendPart(msg, { type: 'text', text: 'B' })
    appendPart(msg, { type: 'text', text: 'r1', retry: true, processOnly: true })
    appendPart(msg, { type: 'text', text: 'r2', retry: true, processOnly: true })
    refreshContent(msg)
    expect(msg.parts).toHaveLength(3)
    expect(msg.content).toBe('AB')

    /* mapAssistantEvents 隐藏 error 与 aborted notice，去重同源最终正文 */
    const mapped = mapAssistantEvents(
      makeStoredMessage({ id: 3, parentMessageId: 1, content: '最终正文', status: 'success' }),
      [
        makeStoredEvent({
          eventType: 'model',
          stepNo: 1,
          llmData: JSON.stringify({
            response: JSON.stringify({
              content: [
                { type: 'thinking', thinking: '思考' },
                { type: 'text', text: '最终正文' }
              ]
            })
          })
        }),
        makeStoredEvent({ id: 2, eventType: 'notice', status: 'aborted', stepNo: 1, notice: '已停止' }),
        makeStoredEvent({ id: 3, eventType: 'error', status: 'error', stepNo: 2, error: 'err' })
      ]
    )
    expect(mapped.processLoaded).toBe(true)
    expect(mapped.parts.map((p) => p.type)).toEqual(['thinking', 'text'])
    expect(mapped.content).toBe('最终正文')

    /* 失败且无正文：回退 record.error */
    const fallbackErr = mapConversation({
      messages: [
        makeStoredMessage({ id: 4, role: 'assistant', parentMessageId: 1, content: '', error: '网络超时', status: 'error' })
      ]
    })[0]
    expect(fallbackErr.content).toBe('网络超时')
  })

  /*
   * DEFECT-C05（P2）：src/modules/chat/renderer/store/messageMapping.ts#L135-L147
   * 实际缺陷：appendFinalContent 在调用 markFailedPart / appendPart(abortNote) 之前执行了
   * refreshContent(message)，导致兜底写入的提示文本未同步到 message.content。
   */
  it.fails('aborted 与无 error 失败轮次的兜底提示应同步写入 message.content（DEFECT-C05）', () => {
    const aborted = mapConversation({
      messages: [makeStoredMessage({ id: 1, role: 'assistant', status: 'aborted', content: '', error: '' })]
    })[0]
    const thinkingOnly = mapConversation({
      messages: [makeStoredMessage({ id: 2, role: 'assistant', status: 'error', content: '', error: '' })]
    })[0]
    expect(aborted.content).toBe(t('runtime.abortNote'))
    expect(thinkingOnly.content).toBe(t('runtime.thinkingOnlyNote'))
  })

  /*
   * DEFECT-C06（P2）：src/modules/chat/renderer/store/messageMapping.ts#L180
   * 实际缺陷：只要 record.content 非空就无条件跳过 lastAnswerId，导致失败轮次（record.content
   * 已被覆写为错误提示）丢失此前步骤的尝试正文。
   */
  it.fails('失败轮次 record.content 与最后事件正文不同源时应保留尝试正文（DEFECT-C06）', () => {
    const mapped = mapAssistantEvents(
      makeStoredMessage({ id: 5, role: 'assistant', status: 'error', content: '调用失败：timeout' }),
      [
        makeStoredEvent({
          eventType: 'model',
          stepNo: 1,
          llmData: JSON.stringify({
            response: JSON.stringify({
              content: [{ type: 'text', text: '已读取 config.ts' }]
            })
          })
        })
      ]
    )
    expect(mapped.parts.some((p) => p.type === 'text' && p.processOnly && p.text === '已读取 config.ts')).toBe(true)
  })

  it('createChatStream：80ms 节流合批、tool_start 标 processOnly、多会话并发隔离、completeRound 与 discard', () => {
    vi.useFakeTimers()
    const store = new Map<number, UiMessage[]>()
    const a1: UiMessage = { id: -1, role: 'assistant', content: '', parts: [], attachments: [], addTime: '', pending: true }
    const a2: UiMessage = { id: -2, role: 'assistant', content: '', parts: [], attachments: [], addTime: '', pending: true }
    store.set(1, [a1])
    store.set(2, [a2])
    const streamingIds = ref<Record<number, boolean>>({ 1: true, 2: true })
    const stream = createChatStream({
      messagesOf: (sid) => store.get(sid) ?? [],
      streamingIds
    })

    stream.beginRound(1, -1)
    stream.beginRound(2, -2)

    stream.handleEvent({ sessionId: 1, type: 'thinking', text: '想' })
    stream.handleEvent({ sessionId: 1, type: 'delta', text: '中' })
    stream.handleEvent({ sessionId: 2, type: 'delta', text: '会话2' })
    expect(a1.content).toBe('')
    vi.advanceTimersByTime(80)
    expect(a1.parts.map((p) => p.type)).toEqual(['thinking', 'text'])
    expect(a1.content).toBe('中')
    expect(a2.content).toBe('会话2')

    /* tool_start 将此前正文标记 processOnly */
    stream.handleEvent({ sessionId: 1, type: 'tool_start', toolCallId: 't1', toolName: 'read', toolSource: 'builtin', args: { path: 'a.ts' } })
    expect(a1.content).toBe('')
    stream.handleEvent({ sessionId: 1, type: 'tool_end', toolCallId: 't1', toolName: 'read', isError: false, result: 'ok', durationMs: 12 })
    stream.handleEvent({ sessionId: 1, type: 'retry', message: '重试1' })
    stream.handleEvent({ sessionId: 1, type: 'notice', message: '提示', status: 'success' })
    stream.handleEvent({ sessionId: 1, type: 'delta', text: '最终' })
    stream.handleEvent({ sessionId: 1, type: 'done' })
    expect(a1.content).toBe('最终')
    expect(a1.pending).toBe(false)
    expect(streamingIds.value[1]).toBeUndefined()

    /* error 结算会话 2 */
    stream.handleEvent({ sessionId: 2, type: 'error', message: '炸了' })
    expect(a2.error).toBe(true)
    expect(a2.content).toContain('炸了')
    expect(streamingIds.value[2]).toBeUndefined()

    /* completeRound 防误删新轮次；discard 清理定时器 */
    expect(stream.completeRound(1, -999)).toBe(false)
    expect(stream.completeRound(1, -1)).toBe(true)
    stream.beginRound(1, -10)
    stream.handleEvent({ sessionId: 1, type: 'delta', text: '未冲刷' })
    stream.discard(1)
    vi.advanceTimersByTime(200)
    expect(stream.targetIdOf(1)).toBeUndefined()
  })

  it('createChatQueue 与 useRecentSessions：队列 FIFO/删空键/prune 与最近会话 LRU 淘汰', async () => {
    const currentId = ref(1)
    const queue = createChatQueue({ currentId })
    queue.enqueue(1, 'm1')
    queue.enqueue(1, 'm2')
    queue.enqueue(2, 'other')
    expect(queue.currentQueue.value.map((q) => q.text)).toEqual(['m1', 'm2'])

    const first = queue.shift(1)
    expect(first?.text).toBe('m1')
    queue.remove(queue.currentQueue.value[0].id)
    expect(queue.currentQueue.value).toEqual([])

    queue.prune([99])
    expect(queue.shift(2)).toBeUndefined()
    queue.enqueue(1, 'tmp')
    queue.clear(1)
    expect(queue.shift(1)).toBeUndefined()

    const currentKey = ref('draft')
    const { recentKeys } = useRecentSessions(currentKey)
    expect(recentKeys.value).toEqual(['draft'])

    currentKey.value = 's1'
    await nextTick()
    expect(recentKeys.value).toEqual(['s1'])

    for (let i = 2; i <= 12; i += 1) {
      currentKey.value = `s${i}`
      await nextTick()
    }
    expect(recentKeys.value).toHaveLength(10)
    expect(recentKeys.value[0]).toBe('s12')
    expect(recentKeys.value).not.toContain('s1')
    expect(recentKeys.value).not.toContain('s2')

    /* 切回已有会话置顶去重 */
    currentKey.value = 's5'
    await nextTick()
    expect(recentKeys.value[0]).toBe('s5')
    expect(recentKeys.value).toHaveLength(10)
  })
})
