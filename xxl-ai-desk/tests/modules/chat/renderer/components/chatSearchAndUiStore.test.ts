// @vitest-environment jsdom
/*
 * 会话内搜索与 UI 持久化状态单测：
 *   - 覆盖 ChatSearchBox.vue 快捷键、TreeWalker 检索、防抖、循环切换与高亮清理；
 *   - 覆盖 useChatUiStore 与 createSessionScopedStorage 的防抖、校验、钳位与失效清理。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { COMMON_STUBS, resetRendererLocale } from '../../../../helpers/rendererFixtures'
import ChatSearchBox from '@modules/chat/renderer/components/ChatSearchBox.vue'
import { useChatUiStore } from '@modules/chat/renderer/store/ui'
import { createSessionScopedStorage } from '@modules/common/renderer/utils/sessionScopedStorage'
import { SESSION_STORAGE_PREFIXES } from '@modules/common/renderer/config/storageKeys'
import type { UiMessage } from '@modules/chat/renderer/types'

/* 构造消息容器 DOM（含 data-message-id） */
function createMessageContainer(): HTMLElement {
  const container = document.createElement('div')
  container.innerHTML = [
    '<div data-message-id="1">Hello world from Desk</div>',
    '<div data-message-id="2">Another HELLO line</div>',
    '<div data-message-id="3">hello again</div>'
  ].join('')
  container.scrollTo = vi.fn()
  document.body.appendChild(container)
  return container
}

function makeMessages(count: number): UiMessage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    role: 'assistant',
    content: `msg-${i + 1}`,
    parts: [],
    attachments: [],
    addTime: '2026-12-24T00:00:00.000Z'
  }))
}

let highlightMap: Map<string, { ranges: Range[] }>
let origCSS: unknown
let origHighlight: unknown
let origRangeRect: PropertyDescriptor | undefined

beforeEach(() => {
  resetRendererLocale()
  localStorage.clear()
  setActivePinia(createPinia())
  document.body.innerHTML = ''

  /* jsdom 未实现 Range.prototype.getBoundingClientRect，scrollToActive 需要该几何接口 */
  origRangeRect = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
  if (!origRangeRect) {
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        top: 0,
        left: 0,
        right: 10,
        bottom: 16,
        width: 10,
        height: 16,
        x: 0,
        y: 0,
        toJSON: () => ({})
      })
    })
  }

  highlightMap = new Map()
  origCSS = (globalThis as Record<string, unknown>).CSS
  origHighlight = (window as unknown as Record<string, unknown>).Highlight

  Object.defineProperty(globalThis, 'CSS', {
    configurable: true,
    value: { highlights: highlightMap }
  })
  Object.defineProperty(window, 'Highlight', {
    configurable: true,
    value: class FakeHighlight {
      ranges: Range[]
      constructor(...ranges: Range[]) {
        this.ranges = ranges
      }
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  if (!origRangeRect) {
    delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
  }
  Object.defineProperty(globalThis, 'CSS', { configurable: true, value: origCSS })
  Object.defineProperty(window, 'Highlight', { configurable: true, value: origHighlight })
})

describe('ChatSearchBox.vue', () => {
  it('非激活或事件已消费时不响应 Ctrl+F；激活后检索、循环切换与关闭清理高亮', async () => {
    vi.useFakeTimers()
    const container = createMessageContainer()
    const messages = makeMessages(3)

    const inactive = mount(ChatSearchBox, {
      props: { messages, container, active: false },
      global: { stubs: COMMON_STUBS }
    })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }))
    await nextTick()
    expect(inactive.find('.chat-search').exists()).toBe(false)
    inactive.unmount()

    const wrapper = mount(ChatSearchBox, {
      props: { messages, container, active: true },
      global: { stubs: COMMON_STUBS }
    })

    /* 已被编辑器消费的事件不抢占 */
    const prevented = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true })
    prevented.preventDefault()
    window.dispatchEvent(prevented)
    await nextTick()
    expect(wrapper.find('.chat-search').exists()).toBe(false)

    /* 正常唤起 */
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }))
    await nextTick()
    expect(wrapper.find('.chat-search').exists()).toBe(true)

    const input = wrapper.find('.search-input')
    await input.setValue('hello')
    await input.trigger('input')
    vi.advanceTimersByTime(150)
    await nextTick()

    expect(wrapper.find('.search-count').text()).toBe('1/3')
    expect(highlightMap.get('chat-search')?.ranges.length).toBe(3)
    expect(highlightMap.get('chat-search-active')?.ranges.length).toBe(1)

    /* Enter 下一处循环 */
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('.search-count').text()).toBe('2/3')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('.search-count').text()).toBe('3/3')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('.search-count').text()).toBe('1/3')

    /* Shift+Enter 上一处循环 */
    await input.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(wrapper.find('.search-count').text()).toBe('3/3')

    /* 无结果禁用上下按钮 */
    await input.setValue('no-such-token')
    await input.trigger('input')
    vi.advanceTimersByTime(150)
    await nextTick()
    const actions = wrapper.findAll('button.search-action')
    expect(actions[0].attributes('disabled')).toBeDefined()
    expect(actions[1].attributes('disabled')).toBeDefined()
    expect(highlightMap.size).toBe(0)

    /* Esc 关闭 */
    await input.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('.chat-search').exists()).toBe(false)

    /* 再次打开后切走 active=false 自动关闭并清理高亮 */
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }))
    await nextTick()
    await wrapper.find('.search-input').setValue('hello')
    await wrapper.find('.search-input').trigger('input')
    vi.advanceTimersByTime(150)
    await nextTick()
    expect(highlightMap.size).toBe(2)

    await wrapper.setProps({ active: false })
    await nextTick()
    expect(wrapper.find('.chat-search').exists()).toBe(false)
    expect(highlightMap.size).toBe(0)
  })
})

describe('useChatUiStore 与 createSessionScopedStorage', () => {
  it('防抖合并写入、版本不符回退、过滤非法附件、滚动位置钳位与失效清理', () => {
    vi.useFakeTimers()
    const keyS1 = SESSION_STORAGE_PREFIXES.chatUi + 's1'
    const keyS2 = SESSION_STORAGE_PREFIXES.chatUi + 's2'
    const keyOld = SESSION_STORAGE_PREFIXES.chatUi + 'old'

    /* 版本不符的数据应被忽略 */
    localStorage.setItem(keyOld, JSON.stringify({ version: 99, draft: 'stale' }))
    /* 混入非法附件项 */
    localStorage.setItem(
      keyS1,
      JSON.stringify({
        version: 1,
        draft: 'restored',
        attachments: [
          { name: 'ok.txt', path: '/a/ok.txt', size: 12, kind: 'document' },
          { name: 'bad', size: 'nan' }
        ],
        scrollTop: 55.4,
        updateTime: 100
      })
    )

    const store = useChatUiStore()
    expect(store.ensure('old').draft).toBe('')

    const s1 = store.ensure('s1')
    expect(s1.draft).toBe('restored')
    expect(s1.attachments).toEqual([{ name: 'ok.txt', path: '/a/ok.txt', size: 12, kind: 'document' }])

    /* 连续写入防抖合并 */
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    store.setDraft('s1', 'a')
    store.setDraft('s1', 'ab')
    store.setScrollTop('s1', -12.6)
    expect(store.sliceOf('s1').scrollTop).toBe(0)
    store.setScrollTop('s1', 123.6)
    expect(store.sliceOf('s1').scrollTop).toBe(124)
    expect(setItemSpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(320)
    expect(setItemSpy).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(keyS1) ?? '{}').draft).toBe('ab')

    /* remove 取消待写定时器并删除键 */
    store.setDraft('s2', 'temp')
    store.remove('s2')
    vi.advanceTimersByTime(320)
    expect(localStorage.getItem(keyS2)).toBeNull()

    /* cleanup 仅保留有效会话 */
    localStorage.setItem(SESSION_STORAGE_PREFIXES.chatUi + 'stale', JSON.stringify({ version: 1 }))
    store.cleanup(['s1'])
    expect(localStorage.getItem(keyS1)).not.toBeNull()
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.chatUi + 'stale')).toBeNull()
  })

  it('createSessionScopedStorage 对损坏 JSON 返回 null 且 cleanup 取消过期定时器', () => {
    vi.useFakeTimers()
    localStorage.setItem('test:scope:bad', '{invalid-json')
    const storage = createSessionScopedStorage<{ value: string; version: number }>({
      prefix: 'test:scope:',
      version: 1,
      toStored: (s) => s,
      fromStored: (raw) => raw as { value: string; version: number }
    })
    expect(storage.read('bad')).toBeNull()

    storage.schedule('gone', () => ({ value: 'late', version: 1 }))
    storage.cleanup(['keep'])
    vi.advanceTimersByTime(400)
    expect(localStorage.getItem('test:scope:gone')).toBeNull()
  })
})
