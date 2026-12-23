/*
 * token 单元测试：上下文 token 粗略估算与分项拆解。
 *   - 设计意图：CJK 字符按 1 token/字估算，其余字符按 4 字符/token 估算并向上取整；
 *     contextBreakdownOf 将系统提示词与工具定义扣除后剩余归入对话消息，且钳位不低于 0。
 * @author xxl-ai-desk 2026-12-23
 */

import type { Agent } from '@earendil-works/pi-agent-core'
import { describe, expect, it } from 'vitest'
import { contextBreakdownOf, estimateTokens } from '@modules/harness/worker/content/token'

describe('harness/worker/content/token', () => {
  it('estimateTokens 按 CJK 1 token/字、非 CJK 4 字符/token 向上取整估算', () => {
    expect(estimateTokens('')).toBe(0)
    expect(estimateTokens('abcd')).toBe(1)
    expect(estimateTokens('abcde')).toBe(2)
    expect(estimateTokens('你好世界')).toBe(4)
    /* 2 个 CJK + 5 个 ASCII => ceil(2 + 5/4) = 4 */
    expect(estimateTokens('你好hello')).toBe(4)
  })

  it('contextBreakdownOf 拆解系统/工具/消息分项，used 不足时 messageTokens 钳位为 0', () => {
    const fakeAgent = {
      state: {
        systemPrompt: '系统提示', /* 4 tokens */
        tools: [{ name: 'read' }]
      }
    } as unknown as Agent

    const toolTokens = estimateTokens(JSON.stringify(fakeAgent.state.tools))
    expect(contextBreakdownOf(fakeAgent, 100)).toEqual({
      systemTokens: 4,
      toolTokens,
      messageTokens: 100 - 4 - toolTokens
    })

    expect(contextBreakdownOf(fakeAgent, 2)).toEqual({
      systemTokens: 4,
      toolTokens,
      messageTokens: 0
    })
  })
})
