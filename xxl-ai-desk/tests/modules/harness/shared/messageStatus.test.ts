/*
 * messageStatus 单元测试：Pi 原始消息到业务 MessageStatus 的统一归一规则。
 *   - 设计意图：状态优先级严格遵循 aborted > error/errorMessage > length(truncated) > 可见片段(success) / 否则 error；
 *   - 核心不变量：纯 thinking 或空内容不视为可见输出，防止静默空回复被标记为成功。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import {
  hasVisiblePart,
  messageStatusOf,
  normalizeMessageStatus
} from '@modules/harness/shared/messageStatus'

describe('harness/shared/messageStatus', () => {
  it('normalizeMessageStatus 仅放行 4 个合法终态，其余归为空串', () => {
    expect(normalizeMessageStatus('success')).toBe('success')
    expect(normalizeMessageStatus('aborted')).toBe('aborted')
    expect(normalizeMessageStatus('error')).toBe('error')
    expect(normalizeMessageStatus('truncated')).toBe('truncated')
    expect(normalizeMessageStatus('running')).toBe('')
    expect(normalizeMessageStatus('unknown')).toBe('')
    expect(normalizeMessageStatus('')).toBe('')
  })

  it('hasVisiblePart 仅把 text 与 toolCall 视为可见内容，纯 thinking 或空数组为 false', () => {
    expect(hasVisiblePart([{ type: 'text', text: 'hello' }])).toBe(true)
    expect(hasVisiblePart([{ type: 'toolCall', id: 'c1', name: 'read' }])).toBe(true)
    expect(hasVisiblePart([{ type: 'thinking', thinking: 'hmm' }])).toBe(false)
    expect(hasVisiblePart([])).toBe(false)
    expect(hasVisiblePart('plain')).toBe(false)
    expect(hasVisiblePart(null)).toBe(false)
  })

  it('非 assistant 消息一律返回空串', () => {
    expect(messageStatusOf({ role: 'user', content: [{ type: 'text', text: 'hi' }] })).toBe('')
    expect(messageStatusOf({ role: 'toolResult', stopReason: 'error' })).toBe('')
    expect(messageStatusOf({})).toBe('')
  })

  it('状态优先级：aborted > error/errorMessage > length(truncated) > 可见片段 > error', () => {
    /* aborted 压过 errorMessage 与 length */
    expect(
      messageStatusOf({
        role: 'assistant',
        stopReason: 'aborted',
        errorMessage: 'boom',
        content: [{ type: 'text', text: 'partial' }]
      })
    ).toBe('aborted')

    /* stopReason=error 或存在 errorMessage 均判 error */
    expect(messageStatusOf({ role: 'assistant', stopReason: 'error' })).toBe('error')
    expect(
      messageStatusOf({
        role: 'assistant',
        stopReason: 'stop',
        errorMessage: 'rate limit',
        content: [{ type: 'text', text: 'ok' }]
      })
    ).toBe('error')

    /* stopReason=length 即使无文本也判 truncated */
    expect(messageStatusOf({ role: 'assistant', stopReason: 'length', content: [] })).toBe(
      'truncated'
    )

    /* 正常停止：有 text 或 toolCall 判 success，纯 thinking 或空内容判 error */
    expect(
      messageStatusOf({
        role: 'assistant',
        stopReason: 'stop',
        content: [{ type: 'text', text: 'done' }]
      })
    ).toBe('success')
    expect(
      messageStatusOf({
        role: 'assistant',
        stopReason: 'stop',
        content: [{ type: 'toolCall', id: '1' }]
      })
    ).toBe('success')
    expect(
      messageStatusOf({
        role: 'assistant',
        stopReason: 'stop',
        content: [{ type: 'thinking', thinking: 'only thought' }]
      })
    ).toBe('error')
    expect(messageStatusOf({ role: 'assistant', stopReason: 'stop', content: [] })).toBe('error')
  })
})
