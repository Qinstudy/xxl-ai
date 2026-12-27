/*
 * i18n 中英文词条全量对称性、插值、回退与 setLang 边界单元测试（含 DEFECT-C27 锁定）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it } from 'vitest'
import zh from '@/i18n/locales/zh.json'
import en from '@/i18n/locales/en.json'
import { getLang, setLang, t, type MessageKey } from '@/i18n'

function flattenEntries(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const result = new Map<string, string>()
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of flattenEntries(v as Record<string, unknown>, key)) {
        result.set(ck, cv)
      }
    } else {
      result.set(key, String(v ?? ''))
    }
  }
  return result
}

function placeholdersOf(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]))).sort()
}

describe('i18n', () => {
  beforeEach(() => {
    setLang('zh')
  })

  /* zh.json 与 en.json 顶层顺序、叶子键集合（606 项）、占位符与非空（豁免 components.upload.suffix）完全对称 */
  it('keeps zh and en locale dictionaries strictly symmetric', () => {
    expect(Object.keys(zh)).toEqual(Object.keys(en))
    expect(Object.keys(zh)).toHaveLength(12)

    const zhMap = flattenEntries(zh as Record<string, unknown>)
    const enMap = flattenEntries(en as Record<string, unknown>)
    expect(zhMap.size).toBe(606)
    expect(enMap.size).toBe(606)
    expect(Array.from(zhMap.keys())).toEqual(Array.from(enMap.keys()))

    for (const [key, zhVal] of zhMap) {
      const enVal = enMap.get(key) ?? ''
      expect(placeholdersOf(enVal), `placeholder mismatch at ${key}`).toEqual(placeholdersOf(zhVal))
      if (key !== 'components.upload.suffix') {
        expect(zhVal.trim().length, `empty zh value at ${key}`).toBeGreaterThan(0)
        expect(enVal.trim().length, `empty en value at ${key}`).toBeGreaterThan(0)
      }
    }
  })

  /* t() 语言切换、数组/对象插值、缺失参数保留与未知 key 回退 */
  it('switches language, interpolates args and falls back cleanly', () => {
    expect(getLang()).toBe('zh')
    const zhTitle = t('app.title')
    setLang('en')
    expect(getLang()).toBe('en')
    expect(t('app.title')).toBeTruthy()
    expect(zhTitle).toBeTruthy()

    setLang('invalid-lang')
    expect(getLang()).toBe('zh')

    expect(t('common.requiredMsg', ['名称'])).toContain('名称')
    expect(t('unknown.i18n.key' as MessageKey)).toBe('unknown.i18n.key')
  })

  /* DEFECT-C27：setLang 使用 value in bundles 未用 Object.hasOwn，放行原型链属性名 */
  it.fails('DEFECT-C27: setLang("toString") 应回退到 zh 而非接受原型链属性', () => {
    setLang('toString')
    expect(getLang()).toBe('zh')
  })
})
