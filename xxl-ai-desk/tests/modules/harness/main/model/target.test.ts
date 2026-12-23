/*
 * target 单元测试：会话运行模型目标解析（严格模式 vs 宽松后台回退模式）。
 *   - 设计意图：主对话禁止静默回退到默认模型，缺供应商/停用/非 chat 模型必须给出明确 i18n 错误；
 *     摘要与记忆等后台任务允许宽松回退到首个可用 chat 模型，找不到返回 null 跳过。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import { resolveFallbackTarget, resolveRuntimeTarget } from '@modules/harness/main/model/target'
import {
  createHarnessSettings,
  createProviderConfig,
  createSessionSnapshot
} from '../../../../helpers/harnessFixtures'

describe('harness/main/model/target', () => {
  describe('resolveRuntimeTarget（严格模式）', () => {
    it('合法供应商与 chat 模型返回目标对象', () => {
      const provider = createProviderConfig()
      const session = createSessionSnapshot({ modelId: 'chat-reasoning' })
      expect(resolveRuntimeTarget(session, provider, 'zh')).toEqual({
        provider,
        modelId: 'chat-reasoning'
      })
    })

    it('缺供应商、停用、未选模型、模型不存在、非 chat 模型均返回明确错误文案', () => {
      const provider = createProviderConfig()

      expect(resolveRuntimeTarget(createSessionSnapshot(), null, 'zh')).toEqual({
        error: translate('zh', 'runtime.providerMissing')
      })

      expect(
        resolveRuntimeTarget(createSessionSnapshot(), createProviderConfig({ enabled: false }), 'zh')
      ).toEqual({
        error: translate('zh', 'runtime.providerDisabled', [provider.name])
      })

      expect(resolveRuntimeTarget(createSessionSnapshot({ modelId: '' }), provider, 'zh')).toEqual({
        error: translate('zh', 'runtime.modelRequired')
      })

      expect(
        resolveRuntimeTarget(createSessionSnapshot({ modelId: 'ghost-model' }), provider, 'en')
      ).toEqual({
        error: translate('en', 'runtime.modelMissing', ['ghost-model'])
      })

      expect(
        resolveRuntimeTarget(createSessionSnapshot({ modelId: 'embed-model' }), provider, 'zh')
      ).toEqual({
        error: translate('zh', 'runtime.modelNotChat', ['embed-model'])
      })
    })
  })

  describe('resolveFallbackTarget（宽松回退模式）', () => {
    it('供应商缺失或停用时返回 null', () => {
      const session = createSessionSnapshot()
      const settings = createHarnessSettings()
      expect(resolveFallbackTarget(session, settings, null)).toBeNull()
      expect(
        resolveFallbackTarget(session, settings, createProviderConfig({ enabled: false }))
      ).toBeNull()
    })

    it('优先会话模型，其次设置默认模型，最后供应商首个 chat 模型（跳过 embedding）', () => {
      const provider = createProviderConfig({
        models: [
          { id: 'embed-only', contextWindow: 8192, type: 'embedding', tags: [] },
          { id: 'chat-first', contextWindow: 32000, type: 'chat', tags: [] },
          { id: 'chat-second', contextWindow: 32000, type: 'chat', tags: [] }
        ]
      })

      /* 会话模型命中 */
      expect(
        resolveFallbackTarget(
          createSessionSnapshot({ modelId: 'chat-second' }),
          createHarnessSettings({ sessionDefaults: { providerId: 1, modelId: 'chat-first' } }),
          provider
        )?.modelId
      ).toBe('chat-second')

      /* 会话未指定时回退到 settings.sessionDefaults.modelId */
      expect(
        resolveFallbackTarget(
          createSessionSnapshot({ modelId: '' }),
          createHarnessSettings({ sessionDefaults: { providerId: 1, modelId: 'chat-second' } }),
          provider
        )?.modelId
      ).toBe('chat-second')

      /* 期望模型不可用时回退供应商首个 chat 模型 */
      expect(
        resolveFallbackTarget(
          createSessionSnapshot({ modelId: 'missing' }),
          createHarnessSettings({ sessionDefaults: { providerId: 1, modelId: 'missing' } }),
          provider
        )?.modelId
      ).toBe('chat-first')
    })

    it('供应商没有任何 chat 模型时返回 null', () => {
      const provider = createProviderConfig({
        models: [{ id: 'embed-only', contextWindow: 8192, type: 'embedding', tags: [] }]
      })
      expect(resolveFallbackTarget(createSessionSnapshot(), createHarnessSettings(), provider)).toBeNull()
    })
  })
})
