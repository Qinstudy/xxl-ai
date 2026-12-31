// @vitest-environment jsdom
/*
 * 应用外壳与通用 UI 组件单测：
 *   - 覆盖 nav.ts 路由归属与菜单高亮；
 *   - 覆盖 createPersistedWidth / useLayoutStore 宽度防抖与折叠持久化；
 *   - 覆盖 useQuickAction 8 项快捷动作；
 *   - 覆盖 DeskEmpty 与 PageHeading 公共组件插槽与属性。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { COMMON_STUBS } from '../../helpers/rendererFixtures'

const shellMocks = vi.hoisted(() => ({
  push: vi.fn(),
  startNewChat: vi.fn(),
  currentId: null as number | null,
  openTerminal: vi.fn(),
  openTab: vi.fn()
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: shellMocks.push })
}))

vi.mock('@modules/chat/renderer', () => ({
  useChatStore: () => ({
    get currentId() {
      return shellMocks.currentId
    },
    startNewChat: shellMocks.startNewChat
  })
}))

vi.mock('@modules/toolPanel/toolPanel/renderer', () => ({
  sessionKeyOf: (id: number | null) => (id === null ? 'draft' : String(id)),
  useToolPanelStore: () => ({
    openTerminal: shellMocks.openTerminal,
    openTab: shellMocks.openTab
  })
}))

import { navItemKey, sectionOfPath } from '@renderer/shell/config/nav'
import { createPersistedWidth } from '@renderer/shell/layout/utils/persistedWidth'
import { useLayoutStore } from '@renderer/shell/stores/layout'
import { useQuickAction } from '@renderer/shell/composables/useQuickAction'
import { STORAGE_KEYS } from '@modules/common/renderer/config/storageKeys'
import { LAYOUT } from '@modules/common/renderer/config/layout'
import DeskEmpty from '@modules/common/renderer/components/DeskEmpty/index.vue'
import PageHeading from '@modules/common/renderer/components/PageHeading/index.vue'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  shellMocks.push.mockClear()
  shellMocks.startNewChat.mockClear()
  shellMocks.openTerminal.mockClear()
  shellMocks.openTab.mockClear()
  shellMocks.currentId = null
})

afterEach(() => {
  vi.useRealTimers()
})

describe('shell/config/nav 路由归属与子菜单匹配', () => {
  it('sectionOfPath 正确识别 4 大板块与默认首页', () => {
    expect(sectionOfPath('/')).toBe('home')
    expect(sectionOfPath('/chat/12')).toBe('home')
    expect(sectionOfPath('/schedule/logs')).toBe('schedule')
    expect(sectionOfPath('/plugin/mcp')).toBe('plugin')
    expect(sectionOfPath('/apps/bot')).toBe('apps')
    expect(sectionOfPath('/settings')).toBe('settings')
  })

  it('navItemKey 精确命中，非 apps 板块回落首项，apps 子应用返回空串避免误高亮', () => {
    expect(navItemKey('schedule', '/schedule/logs')).toBe('logs')
    expect(navItemKey('schedule', '/schedule/unknown')).toBe('tasks')
    expect(navItemKey('plugin', '/plugin/skill')).toBe('skill')
    expect(navItemKey('apps', '/apps/market')).toBe('market')
    expect(navItemKey('apps', '/apps/bot')).toBe('')
  })
})

describe('persistedWidth 与 useLayoutStore', () => {
  it('读取越界值回落默认，setWidth 夹取并 150ms 防抖写入', () => {
    vi.useFakeTimers()
    localStorage.setItem('test:width', '9999')
    const invalid = createPersistedWidth('test:width', { default: 240, min: 150, max: 400 })
    expect(invalid.width.value).toBe(240)

    localStorage.setItem('test:width', '300')
    const valid = createPersistedWidth('test:width', { default: 240, min: 150, max: 400 })
    expect(valid.width.value).toBe(300)

    valid.setWidth(100)
    expect(valid.width.value).toBe(150)
    valid.setWidth(520.6)
    expect(valid.width.value).toBe(400)
    expect(localStorage.getItem('test:width')).toBe('300')

    vi.advanceTimersByTime(160)
    expect(localStorage.getItem('test:width')).toBe('400')
  })

  it('toggleChatSidebar 切换折叠态并同步 localStorage', () => {
    const layout = useLayoutStore()
    expect(layout.sidebarWidth).toBe(LAYOUT.sidebar.default)
    expect(layout.chatSidebarCollapsed).toBe(false)

    layout.toggleChatSidebar()
    expect(layout.chatSidebarCollapsed).toBe(true)
    expect(localStorage.getItem(STORAGE_KEYS.chatSidebarCollapsed)).toBe('1')

    layout.toggleChatSidebar()
    expect(layout.chatSidebarCollapsed).toBe(false)
    expect(localStorage.getItem(STORAGE_KEYS.chatSidebarCollapsed)).toBe('0')
  })
})

describe('useQuickAction 8 项快捷动作', () => {
  it('在草稿态与已有会话态分别调用正确的路由与面板动作', () => {
    let run!: ReturnType<typeof useQuickAction>
    const Host = defineComponent({
      setup() {
        run = useQuickAction()
        return {}
      },
      template: '<div />'
    })
    mount(Host)

    run('newChat')
    expect(shellMocks.startNewChat).toHaveBeenCalledTimes(1)
    expect(shellMocks.push).toHaveBeenLastCalledWith('/')

    run('agent')
    expect(shellMocks.push).toHaveBeenLastCalledWith('/plugin/agent')
    run('mcp')
    expect(shellMocks.push).toHaveBeenLastCalledWith('/plugin/mcp')
    run('skill')
    expect(shellMocks.push).toHaveBeenLastCalledWith('/plugin/skill')
    run('settings')
    expect(shellMocks.push).toHaveBeenLastCalledWith('/settings')

    run('terminal')
    expect(shellMocks.openTerminal).toHaveBeenLastCalledWith('draft')

    shellMocks.currentId = 42
    run('files')
    expect(shellMocks.openTab).toHaveBeenLastCalledWith('42', 'files')
    run('browser')
    expect(shellMocks.openTab).toHaveBeenLastCalledWith('42', 'browser')
  })
})

describe('DeskEmpty 与 PageHeading 公共组件', () => {
  it('DeskEmpty 渲染描述、提示、自定义尺寸与默认动作插槽', () => {
    const wrapper = mount(DeskEmpty, {
      props: { description: '暂无数据', tip: '请先创建', size: 64 },
      slots: { default: '<button class="act">新建</button>' },
      global: { stubs: COMMON_STUBS }
    })

    const empty = wrapper.find('.el-empty-stub')
    expect(empty.attributes('data-description')).toBe('暂无数据')
    expect(empty.attributes('data-image-size')).toBe('64')
    expect(wrapper.find('.desk-empty-tip').text()).toBe('请先创建')
    expect(wrapper.find('.desk-empty-actions .act').text()).toBe('新建')
  })

  it('PageHeading 支持默认标题、#title 插槽、描述与 inset 开关', () => {
    const defaultWrap = mount(PageHeading, {
      props: { title: 'MCP 管理', description: '管理服务' }
    })
    expect(defaultWrap.classes()).toContain('page-heading-inset')
    expect(defaultWrap.find('.page-heading-title').text()).toBe('MCP 管理')
    expect(defaultWrap.find('.page-heading-desc').text()).toBe('管理服务')

    const slotWrap = mount(PageHeading, {
      props: { inset: false },
      slots: { title: '<span class="custom-tab">自定义页签</span>' }
    })
    expect(slotWrap.classes()).not.toContain('page-heading-inset')
    expect(slotWrap.find('.custom-tab').text()).toBe('自定义页签')
    expect(slotWrap.find('.page-heading-desc').exists()).toBe(false)
  })
})
