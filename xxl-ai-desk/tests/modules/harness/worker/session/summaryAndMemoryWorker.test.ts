/*
 * worker/session/summary & worker/memory/generate 单元测试：
 *   - 设计意图：低温度(0.2)无工具补全生成定长摘要(6维)与长期记忆(4维)，
 *     空旧内容回退 empty 占位文案，输出严格截断至 2000 字符上限。
 * @author xxl-ai-desk 2026-12-23
 */

import type { Message } from '@earendil-works/pi-ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import { SESSION_SUMMARY_MAX_CHARS } from '@modules/harness/shared/session'
import { MEMORY_MAX_CHARS } from '@modules/plugin/memory/shared'
import { createProviderConfig } from '../../../../helpers/harnessFixtures'

const invokeMock = vi.hoisted(() => ({
  completeText: vi.fn()
}))

vi.mock('@modules/harness/worker/model/invoke', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@modules/harness/worker/model/invoke')>()
  return {
    ...actual,
    completeText: invokeMock.completeText
  }
})

import { generateSessionSummaryContent } from '@modules/harness/worker/session/summary'
import { generateMemoryContent } from '@modules/harness/worker/memory/generate'

describe('harness/worker/session/summary & worker/memory/generate', () => {
  beforeEach(() => {
    invokeMock.completeText.mockReset()
  })

  it('generateSessionSummaryContent 按中英文组装 6 维提示词、透传 sessionId 并截断至 2000 字', async () => {
    invokeMock.completeText.mockResolvedValueOnce({
      role: 'assistant',
      content: [{ type: 'text', text: 'S'.repeat(SESSION_SUMMARY_MAX_CHARS + 500) }],
      timestamp: 0
    } as Message)

    const result = await generateSessionSummaryContent({
      requestId: 'req-1',
      sessionId: 42,
      provider: createProviderConfig(),
      modelId: 'chat-basic',
      language: 'zh',
      oldSummary: '   ',
      transcript: 'user: hi\nassistant: hello'
    })

    expect(result).toHaveLength(SESSION_SUMMARY_MAX_CHARS)
    const call = invokeMock.completeText.mock.calls[0][0]
    expect(call.provider.sessionId).toBe(42)
    expect(call.temperature).toBe(0.2)
    /* 上游 42adedeb 移除默认 maxTokens，避免推理模型思考耗尽输出预算 */
    expect(call.maxTokens).toBeUndefined()
    expect(call.timeoutMs).toBe(120_000)
    expect(call.systemPrompt).toContain(translate('zh', 'harness.summaryDim.background'))
    expect(call.systemPrompt).toContain(translate('zh', 'harness.summaryDim.todo'))
    expect(call.userContent).toContain(translate('zh', 'harness.summaryGen.empty'))
  })

  it('generateMemoryContent 按语言组装 4 维提示词，保留非空旧记忆并截断至 2000 字', async () => {
    invokeMock.completeText.mockResolvedValueOnce({
      role: 'assistant',
      content: [{ type: 'text', text: 'M'.repeat(MEMORY_MAX_CHARS + 300) }],
      timestamp: 0
    } as Message)

    const result = await generateMemoryContent({
      requestId: 'req-2',
      sessionId: 7,
      provider: createProviderConfig(),
      modelId: 'chat-basic',
      language: 'en',
      oldMemory: 'existing memory',
      transcript: 'user: prefer vitest'
    })

    expect(result).toHaveLength(MEMORY_MAX_CHARS)
    const call = invokeMock.completeText.mock.calls[0][0]
    expect(call.provider.sessionId).toBe(7)
    expect(call.systemPrompt).toContain(translate('en', 'harness.memoryDim.preference'))
    expect(call.systemPrompt).toContain(translate('en', 'harness.memoryDim.decision'))
    expect(call.userContent).toContain('existing memory')
    expect(call.userContent).not.toContain(translate('en', 'harness.memoryGen.empty'))
  })
})
