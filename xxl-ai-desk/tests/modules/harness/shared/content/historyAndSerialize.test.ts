/*
 * history & serialize 单元测试：上下文历史裁剪与消息落库序列化。
 *   - 设计意图：
 *     1. 历史回放剔除 thinking、requestTrace 与悬空 toolCall（防止供应商协议报错）；
 *     2. 无摘要时最多保留 50 条与 120_000 字符（忽略图片 base64 体积），并对齐真实用户轮次；
 *     3. 有摘要时（keepAll=true）保留摘要后的全部增量；
 *   - 已锁定缺陷（本分支零侵入 src/，修复已拆至基于 master 的 PR 分支 fix/desk-harness-edit-history）：
 *     - DEFECT-H06a：buildHistory 遇到损坏 JSON / system 行时，null 传入 stripThinking 抛 TypeError；
 *     - DEFECT-H06b：条数或字符裁剪切断前置 assistant(toolCall) 后残留孤立 toolResult。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import {
  HISTORY_MAX_CHARS,
  HISTORY_MAX_MESSAGES,
  contentBlocks,
  trimHistory,
  type HistoryEntry
} from '@modules/harness/shared/content/history'
import {
  buildHistory,
  contentToText,
  historyEntriesOf,
  messageDisplayTime,
  normalizeHistoryMessage,
  serializeRuntimeMessages
} from '@modules/harness/main/content/serialize'
import type { HistoryMessage } from '@modules/harness/shared/ports'

function userEntry(text: string, source: HistoryEntry['source'] = null): HistoryEntry {
  return {
    message: { role: 'user', content: [{ type: 'text', text }] },
    source
  }
}

function assistantEntry(text: string): HistoryEntry {
  return {
    message: { role: 'assistant', content: [{ type: 'text', text }] },
    source: null
  }
}

function historyRow(id: number, data: string, role = 'user', source: HistoryMessage['source'] = null): HistoryMessage {
  return {
    id,
    sessionId: 1,
    messageId: id,
    role,
    source,
    content: '',
    data,
    addTime: '2026-12-23T00:00:00.000Z'
  }
}

describe('harness/main/content/serialize', () => {
  it('contentBlocks 对非数组 content 返回空数组', () => {
    expect(contentBlocks({ content: [{ type: 'text', text: 'a' }] })).toHaveLength(1)
    expect(contentBlocks({ content: 'str' })).toEqual([])
    expect(contentBlocks({})).toEqual([])
  })

  it('contentToText 只拼接 text 块，忽略 thinking / toolCall / toolResult', () => {
    expect(
      contentToText({
        content: [
          { type: 'thinking', thinking: 'secret' },
          { type: 'text', text: '第一段' },
          { type: 'toolCall', id: '1', name: 'read' },
          { type: 'text', text: '第二段' }
        ]
      })
    ).toBe('第一段第二段')
    expect(contentToText({ content: 'not-array' })).toBe('')
  })

  it('normalizeHistoryMessage 剔除 requestTrace，并过滤 system / 非数组 content / 非对象', () => {
    const normalized = normalizeHistoryMessage({
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      requestTrace: { url: 'https://api.example.com' }
    })
    expect(normalized).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'ok' }] })
    expect(normalizeHistoryMessage({ role: 'system', content: [] })).toBeNull()
    expect(normalizeHistoryMessage({ role: 'user', content: 'string' })).toBeNull()
    expect(normalizeHistoryMessage(null)).toBeNull()
  })

  it('messageDisplayTime 在存在 durationMs 时叠加请求时长', () => {
    expect(messageDisplayTime({ timestamp: 1000, durationMs: 250 })).toBe(1250)
    expect(messageDisplayTime({ timestamp: 1000 })).toBe(1000)
    expect(messageDisplayTime({})).toBeUndefined()
  })

  it('serializeRuntimeMessages 支持跳过首条 user、过滤 system 并剥离顶层 source', () => {
    const rows = serializeRuntimeMessages(
      [
        { role: 'user', content: [{ type: 'text', text: 'prompt' }], timestamp: 1 },
        { role: 'system', content: [{ type: 'text', text: 'sys' }], timestamp: 2 },
        {
          role: 'user',
          source: 'runtime:continue',
          content: [{ type: 'text', text: '继续' }],
          timestamp: 3
        },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 't' },
            { type: 'text', text: 'answer' }
          ],
          timestamp: 10,
          durationMs: 5
        }
      ],
      true
    )

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      role: 'user',
      content: '继续',
      source: 'runtime:continue',
      timestamp: 3
    })
    expect(JSON.parse(rows[0].data)).not.toHaveProperty('source')
    expect(rows[1]).toMatchObject({
      role: 'assistant',
      content: 'answer',
      source: null,
      timestamp: 15
    })
  })
})

describe('harness/shared/content/history', () => {
  it('剔除 thinking 块；纯 thinking 正常轮次转为 thinkingOnlyNote，中止轮次转为 abortNote', () => {
    const result = trimHistory(
      [
        userEntry('q1'),
        {
          message: {
            role: 'assistant',
            stopReason: 'stop',
            content: [
              { type: 'thinking', thinking: 'drop-me' },
              { type: 'text', text: 'keep-me' }
            ]
          },
          source: null
        },
        userEntry('q2'),
        {
          message: {
            role: 'assistant',
            stopReason: 'stop',
            content: [{ type: 'thinking', thinking: 'only-thought' }]
          },
          source: null
        },
        userEntry('q3'),
        {
          message: {
            role: 'assistant',
            stopReason: 'aborted',
            content: [{ type: 'thinking', thinking: 'aborted-thought' }]
          },
          source: null
        }
      ],
      'zh',
      false
    ) as Array<{ role: string; stopReason?: string; errorMessage?: string; content: Array<{ type: string; text?: string }> }>

    expect(result[1].content).toEqual([{ type: 'text', text: 'keep-me' }])
    expect(result[3].stopReason).toBe('error')
    expect(result[3].errorMessage).toBe(translate('zh', 'runtime.thinkingOnlyNote'))
    expect(result[5].errorMessage).toBe(translate('zh', 'runtime.abortNote'))
  })

  it('stripUnpairedToolCalls 保留已配对调用，剔除悬空调用与全悬空 assistant', () => {
    const result = trimHistory(
      [
        userEntry('run'),
        {
          message: {
            role: 'assistant',
            content: [
              { type: 'toolCall', id: 'paired' },
              { type: 'toolCall', id: 'dangling' }
            ]
          },
          source: null
        },
        {
          message: { role: 'toolResult', toolCallId: 'paired', content: [{ type: 'text', text: 'ok' }] },
          source: null
        },
        {
          message: {
            role: 'assistant',
            content: [{ type: 'toolCall', id: 'orphan-only' }]
          },
          source: null
        }
      ],
      'zh',
      false
    ) as Array<{ role: string; content: Array<{ type: string; id?: string }> }>

    expect(result).toHaveLength(3)
    expect(result[1].content).toEqual([{ type: 'toolCall', id: 'paired' }])
  })

  it('超过 HISTORY_MAX_MESSAGES 时裁剪并向后对齐真实用户消息（忽略 runtime:continue）', () => {
    const entries: HistoryEntry[] = []
    for (let i = 0; i < 30; i += 1) {
      entries.push(userEntry(`u${i}`))
      entries.push(assistantEntry(`a${i}`))
    }
    /* 插入 runtime:continue 注入消息验证不会被当成轮次起点 */
    entries.splice(entries.length - 48, 0, userEntry('继续', 'runtime:continue'))

    const trimmed = trimHistory(entries, 'zh', false) as Array<{
      role: string
      content: Array<{ text: string }>
    }>
    expect(trimmed.length).toBeLessThanOrEqual(HISTORY_MAX_MESSAGES)
    expect(trimmed[0].role).toBe('user')
    expect(trimmed[0].content[0].text).not.toBe('继续')

    /* keepAll=true 时保留全部增量 */
    const kept = trimHistory(entries, 'zh', true)
    expect(kept).toHaveLength(entries.length)
  })

  it('超过 HISTORY_MAX_CHARS 按整轮丢弃最旧内容，且忽略 image.data base64 体积', () => {
    /* 第一轮本身超过上限（1.1 * MAX），第二轮含超大 base64 图片但文本很小（忽略图片 data 后不超限） */
    const bigText = 'x'.repeat(Math.ceil(HISTORY_MAX_CHARS * 1.1))
    const entries: HistoryEntry[] = [
      userEntry(bigText),
      assistantEntry('old-answer'),
      {
        message: {
          role: 'user',
          content: [
            { type: 'text', text: 'with-image' },
            { type: 'image', data: 'A'.repeat(HISTORY_MAX_CHARS * 2), mimeType: 'image/png' }
          ]
        },
        source: null
      },
      assistantEntry('latest-answer')
    ]

    const trimmed = trimHistory(entries, 'zh', false) as Array<{
      role: string
      content: Array<{ type: string; text?: string }>
    }>
    expect(trimmed).toHaveLength(2)
    expect(trimmed[0].content[0].text).toBe('with-image')
    expect(trimmed[1].content[0].text).toBe('latest-answer')
  })

  /*
   * DEFECT-H06a：src/modules/harness/shared/content/history.ts#L122-L127
   * 实际缺陷：historyEntriesOf 在损坏 JSON / system / 非数组 content 行时返回 { message: null, source }，
   * 但 trimHistory 在 filter(null) 之前就把 null 传给了 stripThinking，访问 message.role 直接抛 TypeError。
   * （修复已拆分至基于 master 的 PR 分支 fix/desk-harness-edit-history）
   */
  it.fails('buildHistory 遇到损坏 JSON 行、system 行或非法 content 行时应安全跳过（DEFECT-H06a）', () => {
    const rows: HistoryMessage[] = [
      historyRow(1, JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'first' }] }), 'user'),
      historyRow(2, '{invalid json'),
      historyRow(3, JSON.stringify({ role: 'system', content: [{ type: 'text', text: 'sys' }] }), 'system'),
      historyRow(4, JSON.stringify({ role: 'assistant', content: 'not-array' }), 'assistant'),
      historyRow(5, JSON.stringify({ role: 'assistant', content: [{ type: 'text', text: 'reply' }] }), 'assistant')
    ]
    expect(historyEntriesOf(rows)[1].message).toBeNull()
    expect(buildHistory(rows, 'zh', false)).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'first' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'reply' }] }
    ])
  })

  /*
   * DEFECT-H06b：src/modules/harness/shared/content/history.ts#L130-L134
   * 实际缺陷：超 50 条单轮工具调用裁剪后首条消息可能成为孤立 toolResult。
   * （修复已拆分至基于 master 的 PR 分支 fix/desk-harness-edit-history）
   */
  it.fails('超长单轮工具调用裁剪后应清除孤立 toolResult 并保留后续配对（DEFECT-H06b）', () => {
    const entries: HistoryEntry[] = [userEntry('start')]
    for (let i = 0; i < 30; i += 1) {
      const id = `tc-${i}`
      entries.push({
        message: { role: 'assistant', content: [{ type: 'toolCall', id }] },
        source: null
      })
      entries.push({
        message: { role: 'toolResult', toolCallId: id, content: [{ type: 'text', text: 'ok' }] },
        source: null
      })
    }
    /* 追加一条末尾助手文本，使总长 62，slice(-50) 恰好从第 12 项（孤立 toolResult tc-5）开始 */
    entries.push(assistantEntry('done'))
    const trimmed = trimHistory(entries, 'zh', false) as Array<{
      role?: string
      toolCallId?: string
      content?: Array<{ type?: string; id?: string }>
    }>
    expect(trimmed[0]?.role).toBe('assistant')
    expect(trimmed[0]?.content?.[0]?.id).toBe('tc-6')
    expect(trimmed[1]?.role).toBe('toolResult')
    expect(trimmed[1]?.toolCallId).toBe('tc-6')
    expect(trimmed.some((item) => item.toolCallId === 'tc-5')).toBe(false)
  })

  it.fails('字符超限裁剪丢弃前置 assistant(toolCall) 时应同步清理其孤立 toolResult（DEFECT-H06b）', () => {
    const entries: HistoryEntry[] = [
      userEntry('start'),
      {
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: 'x'.repeat(HISTORY_MAX_CHARS) },
            { type: 'toolCall', id: 'big-call' }
          ]
        },
        source: null
      },
      {
        message: {
          role: 'toolResult',
          toolCallId: 'big-call',
          content: [{ type: 'text', text: 'tiny-result' }]
        },
        source: null
      },
      assistantEntry('final-summary')
    ]
    const trimmed = trimHistory(entries, 'zh', false) as Array<{
      role?: string
      toolCallId?: string
      content?: Array<{ text?: string }>
    }>
    expect(trimmed.some((item) => item.role === 'toolResult')).toBe(false)
    expect(trimmed).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'final-summary' }] }
    ])
  })
})
