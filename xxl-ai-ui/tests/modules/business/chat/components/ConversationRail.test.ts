// @vitest-environment jsdom
/*
 * ConversationRail.vue 轮次导航轨单元测试（隐显阈值/分桶聚合/键盘导航/卸载清理）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ConversationRail from '@/modules/business/chat/components/ConversationRail.vue'
import type { ChatMessage } from '@/modules/business/chat/types'
import { resetTestI18n } from '../../../../helpers/uiFixtures'

function makeUsers(count: number, longText = false): ChatMessage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    role: 'user',
    status: 'completed',
    content: longText ? `第${i + 1}轮 ` + '内'.repeat(110) : `问题 ${i + 1}`,
    steps: []
  }))
}

describe('ConversationRail.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    if (typeof HTMLElement.prototype.scrollTo !== 'function') {
      HTMLElement.prototype.scrollTo = vi.fn()
    }
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0)
      return 1
    })
  })

  /* 少于 2 轮不渲染；>=2 轮显示；超 48 轮分桶聚合为 <=48 刻度 */
  it('hides under 2 turns, renders ticks for >=2 turns and buckets over 48 turns', async () => {
    const scrollEl = document.createElement('div')
    const scrollToSpy = vi.spyOn(scrollEl, 'scrollTo').mockImplementation(() => {})

    const one = mount(ConversationRail, {
      props: { messages: makeUsers(1), scrollEl, formatTime: () => '10:00' }
    })
    expect(one.find('.conversation-rail').exists()).toBe(false)
    one.unmount()

    const normal = mount(ConversationRail, {
      props: { messages: makeUsers(3, true), scrollEl, formatTime: () => '10:00' }
    })
    await nextTick()
    expect(normal.find('.conversation-rail').exists()).toBe(true)
    expect(normal.findAll('.rail-tick')).toHaveLength(3)

    // 键盘导航 ArrowDown / End / Home
    await normal.find('.rail-track').trigger('keydown', { key: 'ArrowDown' })
    expect(scrollToSpy).toHaveBeenCalled()
    await normal.find('.rail-track').trigger('keydown', { key: 'End' })
    await normal.find('.rail-track').trigger('keydown', { key: 'Home' })
    normal.unmount()

    // 96 轮分桶聚合 -> 48 个刻度
    const many = mount(ConversationRail, {
      props: { messages: makeUsers(96), scrollEl, formatTime: () => '10:00' }
    })
    await nextTick()
    expect(many.findAll('.rail-tick').length).toBeLessThanOrEqual(48)
    many.unmount()
  })
})
