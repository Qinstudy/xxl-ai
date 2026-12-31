/*
 * model build & invoke 单元测试：供应商配置到 Pi Models 的唯一适配实现。
 *   - 设计意图：
 *     1. BaseURL 归一化（去尾斜杠、裸地址补 /v1）；
 *     2. 请求头统一覆盖 User-Agent=XXL-AI-Desk，{session} 按会话 ID 替换，无 sessionId 时跳过；
 *     3. reasoning / multimodal 标签决定 Pi 推理参数与 input 数组；
 *     4. 本地/内网地址空 apiKey 自动补 not-required；
 *   - 已锁定缺陷：
 *     - DEFECT-H09：IPv6 回环 http://[::1]:11434 在 Node URL.hostname 返回 "[::1]"，
 *       代码比对 "::1" 导致未命中本地免 Key 兜底。
 * @author xxl-ai-desk 2026-12-23
 */

import type { Message } from '@earendil-works/pi-ai'
import { describe, expect, it } from 'vitest'
import { CONTEXT_WINDOW_DEFAULT } from '@modules/common/shared/model'
import { USER_AGENT } from '@modules/common/shared/providerUrl'
import { translate } from '@modules/common/shared/i18n'
import { buildModels } from '@modules/harness/worker/model/build'
import { resolveModel, textOf } from '@modules/harness/worker/model/invoke'
import { createProviderConfig } from '../../../../helpers/harnessFixtures'

describe('harness/worker/model/build', () => {
  it('BaseURL 归一化、User-Agent 强制覆盖与 {session} 请求头替换/跳过', async () => {
    const withSession = createProviderConfig({
      id: 10,
      baseUrl: 'http://localhost:11434/',
      headers: {
        'X-Session': 'sess-{session}',
        'X-Custom': 'v1',
        'User-Agent': 'override-me',
        '   ': 'ignored'
      },
      sessionId: 42
    })
    const withoutSession = createProviderConfig({
      id: 11,
      baseUrl: 'https://api.example.com/custom/',
      headers: {
        'X-Session': 'sess-{session}',
        'X-Custom': 'v2'
      },
      sessionId: undefined
    })

    const models = await buildModels([withSession, withoutSession])
    const m1 = models.getModel('10', 'chat-basic')
    const m2 = models.getModel('11', 'chat-basic')

    expect(m1?.baseUrl).toBe('http://localhost:11434/v1')
    expect(m1?.headers).toEqual({
      'X-Session': 'sess-42',
      'X-Custom': 'v1',
      'User-Agent': USER_AGENT
    })

    expect(m2?.baseUrl).toBe('https://api.example.com/custom')
    expect(m2?.headers).toEqual({
      'X-Custom': 'v2',
      'User-Agent': USER_AGENT
    })
  })

  it('reasoning / multimodal 标签与默认上下文窗口正确映射到 Pi Model', async () => {
    const provider = createProviderConfig({
      models: [
        { id: 'plain', contextWindow: 0, type: 'chat', tags: [] },
        { id: 'think', contextWindow: 32000, type: 'chat', tags: ['reasoning'] },
        { id: 'vision', contextWindow: 64000, type: 'chat', tags: ['multimodal'] }
      ]
    })
    const models = await buildModels([provider])

    const plain = models.getModel('1', 'plain')
    expect(plain?.reasoning).toBe(false)
    expect(plain?.input).toEqual(['text'])
    expect(plain?.contextWindow).toBe(CONTEXT_WINDOW_DEFAULT)
    expect(plain?.thinkingLevelMap).toBeUndefined()

    const think = models.getModel('1', 'think')
    expect(think?.reasoning).toBe(true)
    expect(think?.thinkingLevelMap).toEqual({ off: null })
    expect(think?.input).toEqual(['text'])

    const vision = models.getModel('1', 'vision')
    expect(vision?.reasoning).toBe(false)
    expect(vision?.input).toEqual(['text', 'image'])
  })

  it('本地/内网地址空 apiKey 自动补 not-required，公网地址保持空串', async () => {
    const urls = [
      { id: 1, url: 'http://localhost:11434', expected: 'not-required' },
      { id: 2, url: 'http://127.0.0.1:8080', expected: 'not-required' },
      { id: 3, url: 'http://192.168.1.10:11434', expected: 'not-required' },
      { id: 4, url: 'http://10.0.0.1:11434', expected: 'not-required' },
      { id: 5, url: 'http://172.16.0.1:11434', expected: 'not-required' },
      { id: 6, url: 'http://ollama.local:11434', expected: 'not-required' },
      { id: 7, url: 'https://api.openai.com/v1', expected: '' }
    ]

    const configs = urls.map((item) =>
      createProviderConfig({ id: item.id, baseUrl: item.url, apiKey: '' })
    )
    const models = await buildModels(configs)

    for (const item of urls) {
      const provider = models.getProvider(String(item.id))
      expect(provider).toBeDefined()
      const resolved = await provider!.auth!.apiKey!.resolve({
        providerId: String(item.id),
        method: 'apiKey'
      } as never)
      expect(resolved?.auth?.apiKey).toBe(item.expected)
    }
  })

  /*
   * DEFECT-H09：src/modules/harness/worker/model/build.ts#L70
   * 实际缺陷：Node 中 new URL('http://[::1]:11434').hostname 返回 "[::1]"（含方括号），
   * 而 isLocalBaseUrl 比对的是 "::1"，导致 IPv6 回环地址空 apiKey 未能自动补 "not-required"。
   */
  it.fails('IPv6 回环地址 http://[::1]:11434 空 apiKey 应自动补 not-required（DEFECT-H09）', async () => {
    const config = createProviderConfig({
      id: 99,
      baseUrl: 'http://[::1]:11434',
      apiKey: ''
    })
    const models = await buildModels([config])
    const provider = models.getProvider('99')
    expect(provider).toBeDefined()
    const resolved = await provider!.auth!.apiKey!.resolve({
      providerId: '99',
      method: 'apiKey'
    } as never)
    expect(resolved?.auth?.apiKey).toBe('not-required')
  })
})

describe('harness/worker/model/invoke', () => {
  it('resolveModel 找不到模型时按语言抛出 runtime.error.modelNotFound', async () => {
    const provider = createProviderConfig({ id: 3 })
    await expect(resolveModel(provider, 'no-such-model', 'zh')).rejects.toThrow(
      translate('zh', 'runtime.error.modelNotFound', [3, 'no-such-model'])
    )
    await expect(resolveModel(provider, 'no-such-model', 'en')).rejects.toThrow(
      translate('en', 'runtime.error.modelNotFound', [3, 'no-such-model'])
    )
  })

  it('textOf 支持纯字符串或内容块数组，仅拼接 text 块并 trim', () => {
    expect(textOf({ role: 'user', content: '  hi  ', timestamp: 0 } as Message)).toBe('hi')
    expect(
      textOf({
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'ignored' },
          { type: 'text', text: '  hello ' },
          { type: 'toolCall', id: '1', name: 'read', arguments: {} },
          { type: 'text', text: 'world  ' }
        ],
        timestamp: 0
      } as unknown as Message)
    ).toBe('hello world')
  })
})
