// @vitest-environment jsdom
/*
 * 定时规则文案、时间边界、会话选项、命令面板状态与 ShortcutInput 组件单测。
 * @author xxl-ai-desk 2026-12-24
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { resetRendererLocale } from '../../../helpers/rendererFixtures'
import {
  describeScheduleExpression,
  describeScheduleField
} from '@modules/schedule/renderer/utils/ruleText'
import { dayRangeBounds } from '@modules/schedule/renderer/utils/time'
import {
  reasoningLevelOptions,
  resourcePermissionOptions
} from '@modules/common/renderer/utils/sessionOptions'
import { useCommandPalette } from '@modules/chat/renderer/composables/useCommandPalette'
import { STATUS_LABEL_KEYS } from '@modules/chat/renderer/utils/sessionLabels'
import { SESSION_STATUSES } from '@modules/chat/shared'
import { t } from '@modules/common/renderer/i18n'
import ShortcutInput from '@modules/settings/settings/renderer/components/ShortcutInput.vue'

beforeEach(() => {
  resetRendererLocale()
})

describe('schedule/renderer/utils/ruleText 与 time', () => {
  it('describeScheduleExpression 与 describeScheduleField 覆盖常用规则与边界', () => {
    expect(describeScheduleExpression('bad expr')).toBe(t('schedule.rule.invalid'))
    expect(describeScheduleExpression('0 0 9 * * * *')).toContain('09:00:00')
    expect(describeScheduleExpression('0 */5 * * * * *')).toBeTruthy()
    expect(describeScheduleExpression('0 0 */2 * * * *')).toBeTruthy()
    expect(describeScheduleExpression('* * * * * * *')).toBeTruthy()
    expect(describeScheduleExpression('0 * * * * * *')).toBeTruthy()
    expect(describeScheduleExpression('0 0 9 L * * *')).toContain(t('schedule.rule.dayLast'))
    expect(describeScheduleExpression('0 0 9 * * 1 *')).toContain('09:00:00')
    expect(describeScheduleExpression('0 0 9 15 * 1 *')).toContain('09:00:00')
    expect(describeScheduleExpression('0 0 9 1 6 1 2026')).toContain('2026')

    const base = { values: [] as number[], from: 0, to: 0, step: 1 }
    expect(describeScheduleField({ ...base, mode: 'any' }, 'hour')).toBe('')
    expect(describeScheduleField({ ...base, mode: 'range', from: 1, to: 5 }, 'hour')).toBeTruthy()
    expect(describeScheduleField({ ...base, mode: 'step', from: 0, step: 15 }, 'minute')).toBeTruthy()
    expect(describeScheduleField({ ...base, mode: 'values', values: [0, 12] }, 'hour')).toContain(
      '00'
    )
  })

  it('dayRangeBounds 生成 [start 00:00, nextDay 00:00) 并正确跨月', () => {
    expect(dayRangeBounds(null)).toEqual({})
    const bounds = dayRangeBounds(['2026-01-31', '2026-01-31'])
    const start = new Date(bounds.startTime!)
    const end = new Date(bounds.endTime!)
    expect(start.getFullYear()).toBe(2026)
    expect(start.getMonth()).toBe(0)
    expect(start.getDate()).toBe(31)
    expect(end.getFullYear()).toBe(2026)
    expect(end.getMonth()).toBe(1)
    expect(end.getDate()).toBe(1)
  })
})

describe('sessionOptions、useCommandPalette 与 STATUS_LABEL_KEYS', () => {
  it('覆盖全部推理等级、资源权限、命令面板单例与全部会话状态文案', () => {
    expect(reasoningLevelOptions().length).toBeGreaterThanOrEqual(4)
    expect(resourcePermissionOptions().length).toBe(3)

    const a = useCommandPalette()
    const b = useCommandPalette()
    a.openPalette()
    expect(b.visible.value).toBe(true)
    b.closePalette()
    expect(a.visible.value).toBe(false)

    for (const status of SESSION_STATUSES) {
      expect(STATUS_LABEL_KEYS[status]).toBeTruthy()
      expect(t(STATUS_LABEL_KEYS[status])).not.toBe(STATUS_LABEL_KEYS[status])
    }
  })
})

describe('ShortcutInput.vue', () => {
  it('聚焦录制、忽略纯修饰键、回传组合键、Esc 退出与展示已绑定快捷键', async () => {
    const wrapper = mount(ShortcutInput, {
      props: { modelValue: '' }
    })
    expect(wrapper.find('.shortcut-placeholder').text()).toBe(t('settings.shortcutEmpty'))

    await wrapper.find('.shortcut-input').trigger('focus')
    expect(wrapper.classes()).toContain('recording')
    expect(wrapper.find('.shortcut-placeholder').text()).toBe(t('settings.shortcutRecording'))

    await wrapper.find('.shortcut-input').trigger('keydown', { key: 'Control', ctrlKey: true })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    await wrapper.find('.shortcut-input').trigger('keydown', { key: 'k', ctrlKey: true })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['mod+k'])

    await wrapper.find('.shortcut-input').trigger('keydown', { key: 'Escape' })
    await wrapper.find('.shortcut-input').trigger('blur')
    expect(wrapper.classes()).not.toContain('recording')

    await wrapper.setProps({ modelValue: 'mod+k' })
    expect(wrapper.find('.shortcut-value').text()).toBeTruthy()
  })
})
