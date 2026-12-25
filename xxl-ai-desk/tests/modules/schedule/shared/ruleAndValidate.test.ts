/*
 * schedule/shared 单元测试：Quartz 7 段表达式解析、格式化、Croner 转换、触发间隔与字段校验。
 * @author xxl-ai-desk 2026-12-24
 */

import { describe, expect, it } from 'vitest'
import {
  SCHEDULE_DEFAULT_EXPRESSION,
  formatScheduleExpression,
  isValidScheduleExpression,
  minimumScheduleGapSeconds,
  nextRunTimes,
  normalizeScheduleExpression,
  parseScheduleExpression,
  toCronerExpression
} from '@modules/schedule/shared/rule'
import { validateScheduleFields } from '@modules/schedule/shared/validate'

describe('schedule/shared/rule & validate', () => {
  it('默认表达式、区间/步长、区间+步长展开与日期位 L 归一互为逆运算', () => {
    const def = parseScheduleExpression(SCHEDULE_DEFAULT_EXPRESSION)
    expect(def).not.toBeNull()
    expect(formatScheduleExpression(def!)).toBe('0 0 9 * * * *')
    expect(isValidScheduleExpression(SCHEDULE_DEFAULT_EXPRESSION)).toBe(true)

    /* 区间 + 步长展开为指定值 */
    expect(normalizeScheduleExpression('0 1-10/2 * * * * *')).toBe('0 1,3,5,7,9 * * * * *')
    /* 日期位 L 固定置于列表末尾 */
    expect(normalizeScheduleExpression('0 0 8 L,1,15 * * *')).toBe('0 0 8 1,15,L * * *')
    /* 列表含 * 归一为 * */
    expect(normalizeScheduleExpression('0 1,*,5 * * * * *')).toBe('0 * * * * * *')
    /* 步长从 min 开始归一为 * / step */
    expect(normalizeScheduleExpression('0 0/5 * * * * *')).toBe('0 */5 * * * * *')
  })

  it('非法段数、越界、重复步长与混合字段返回 null / 空串', () => {
    expect(parseScheduleExpression('0 0 9 * * *')).toBeNull()
    expect(parseScheduleExpression('0 60 9 * * * *')).toBeNull()
    expect(parseScheduleExpression('0 0 24 * * * *')).toBeNull()
    expect(parseScheduleExpression('0 0 9 10-5 * * *')).toBeNull()
    expect(parseScheduleExpression('0 0/5,1/10 * * * * *')).toBeNull()
    expect(parseScheduleExpression('0 1,2/5 * * * * *')).toBeNull()
    expect(parseScheduleExpression('0 0 9 * * 0 *')).toBeNull()
    expect(normalizeScheduleExpression('bad expr')).toBe('')
  })

  it('toCronerExpression 与 nextRunTimes 正确处理日/周交集、过期年份与数量钳位', () => {
    expect(toCronerExpression('0 0 9 1-3 * 1 *')).toBe('0 0 9 1,2,3 * 1 *')
    expect(toCronerExpression('0 0 9 L * * *')).toBe('0 0 9 L * * *')
    expect(toCronerExpression('invalid')).toBeNull()

    /* 固定基准时间：2026-01-01 00:00:00 本地时间 */
    const base = new Date(2026, 0, 1, 0, 0, 0).getTime()
    const runs = nextRunTimes('0 0 9 * * * *', 3, base)
    expect(runs).toHaveLength(3)
    expect(new Date(runs[0]).getHours()).toBe(9)
    expect(new Date(runs[1]).getTime() - new Date(runs[0]).getTime()).toBe(24 * 60 * 60 * 1000)

    /* 日 / 周同时指定取交集（domAndDow: true）：仅命中既是 1 号又是周一的日期 */
    const intersect = nextRunTimes('0 0 9 1 * 1 *', 2, base)
    for (const iso of intersect) {
      const date = new Date(iso)
      expect(date.getDate()).toBe(1)
      expect(date.getDay()).toBe(1)
    }

    /* 过期年份无未来触发 */
    expect(nextRunTimes('0 0 9 * * * 2000', 3, base)).toEqual([])
    /* count 钳位 1..50 */
    expect(nextRunTimes('0 0 9 * * * *', 100, base)).toHaveLength(50)
  })

  it('minimumScheduleGapSeconds 与 validateScheduleFields 拦截空字段/非法规则/过密间隔', () => {
    expect(minimumScheduleGapSeconds('0/30 * * * * * *')).toBe(30)
    expect(minimumScheduleGapSeconds('0 0 9 * * * 2000')).toBe(Number.POSITIVE_INFINITY)

    expect(
      validateScheduleFields({ name: '  ', handlePrompt: 'go', triggerExpression: SCHEDULE_DEFAULT_EXPRESSION })
    ).toBe('scheduleNameRequired')
    expect(
      validateScheduleFields({ name: 't', handlePrompt: ' ', triggerExpression: SCHEDULE_DEFAULT_EXPRESSION })
    ).toBe('schedulePromptRequired')
    expect(
      validateScheduleFields({ name: 't', handlePrompt: 'go', triggerExpression: 'bad' })
    ).toBe('scheduleRuleInvalid')
    expect(
      validateScheduleFields({ name: 't', handlePrompt: 'go', triggerExpression: '0/30 * * * * * *' })
    ).toBe('scheduleIntervalTooShort')
    expect(
      validateScheduleFields({ name: 't', handlePrompt: 'go', triggerExpression: SCHEDULE_DEFAULT_EXPRESSION })
    ).toBe('')
  })
})
