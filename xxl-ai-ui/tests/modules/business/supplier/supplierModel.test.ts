/*
 * supplierModel.ts 模型常量、类型与标签适用性/归一化单元测试
 * @author xxl-ai 2026-12-25
 */

import { describe, expect, it } from 'vitest'
import {
  CONTEXT_WINDOW_DEFAULT,
  MODEL_TAGS,
  MODEL_TAG_TYPES,
  isChatModelType,
  isModelTagApplicable,
  normalizeModelTags
} from '@/modules/business/supplier/types/supplierModel'

describe('supplierModel.ts', () => {
  /* 默认上下文窗口、模型类型判定与标签适用性/顺序归一 */
  it('validates context window default, chat predicate and tag applicability/normalization', () => {
    expect(CONTEXT_WINDOW_DEFAULT).toBe(1_000_000)
    expect(MODEL_TAGS).toEqual(['reasoning', 'multimodal'])
    expect(MODEL_TAG_TYPES.reasoning).toEqual([0])
    expect(MODEL_TAG_TYPES.multimodal).toEqual([0, 1, 2])

    expect(isChatModelType(0)).toBe(true)
    expect(isChatModelType(1)).toBe(false)
    expect(isChatModelType(undefined)).toBe(false)

    expect(isModelTagApplicable('reasoning', 0)).toBe(true)
    expect(isModelTagApplicable('reasoning', 1)).toBe(false)
    expect(isModelTagApplicable('reasoning', undefined)).toBe(false)
    expect(isModelTagApplicable('multimodal', 1)).toBe(true)
    expect(isModelTagApplicable('multimodal', undefined)).toBe(true)

    expect(normalizeModelTags(['multimodal', 'unknown', 'reasoning', 'reasoning'], 0)).toEqual([
      'reasoning',
      'multimodal'
    ])
    // 切换至 EMBEDDING(1) 时自动剔除 reasoning
    expect(normalizeModelTags(['reasoning', 'multimodal'], 1)).toEqual(['multimodal'])
    expect(normalizeModelTags(undefined, 0)).toEqual([])
  })
})
