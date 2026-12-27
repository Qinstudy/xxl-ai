// @vitest-environment jsdom
/*
 * Pinia Stores（user / space / routes / tagsView / app / settings）单元测试（含 DEFECT-C20 锁定）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

vi.mock('@/modules/framework/auth/api', () => ({
  login: vi.fn(),
  getInfo: vi.fn(),
  logout: vi.fn(),
  getMenus: vi.fn(),
  loadBaseConfig: vi.fn()
}))

vi.mock('@/modules/business/space/api', () => ({
  spaceApi: {
    listByUser: vi.fn()
  }
}))

vi.mock('@/router', () => ({
  constantRoutes: [
    { path: '/login', hidden: true },
    { path: '/', children: [{ path: '/dashboard', name: 'Dashboard', meta: { title: '首页' } }] }
  ],
  default: { addRoute: vi.fn(), push: vi.fn() }
}))

vi.mock('@/layout/index.vue', () => ({ default: { name: 'Layout', template: '<div />' } }))
vi.mock('@/layout/components', () => ({
  ParentView: { name: 'ParentView', template: '<div />' },
  InnerLink: { name: 'InnerLink', template: '<div />' }
}))

import * as authApi from '@/modules/framework/auth/api'
import { spaceApi } from '@/modules/business/space/api'
import { getToken, removeToken } from '@/utils/auth'
import { setLang, getLang } from '@/i18n'
import useUserStore from '@/store/modules/user'
import useSpaceStore, { CURRENT_SPACE_KEY } from '@/store/modules/space'
import useRoutesStore from '@/store/modules/routes'
import useTagsViewStore, { type TagView } from '@/store/modules/tagsView'
import useAppStore from '@/store/modules/app'
import useSettingsStore from '@/store/modules/settings'
import { setupPinia } from '../helpers/uiFixtures'

describe('Pinia stores', () => {
  beforeEach(() => {
    setupPinia()
    localStorage.clear()
    sessionStorage.clear()
    removeToken()
    setLang('zh')
    vi.clearAllMocks()
  })

  /* user store：login/getInfo/logout 与权限/角色通配符校验 */
  it('user store manages auth lifecycle and permission/role checks', async () => {
    const store = useUserStore()
    vi.mocked(authApi.login).mockResolvedValue({ code: 200, msg: 'ok', data: 'tok-user-1' } as never)
    await store.login({ username: ' admin ', password: 'fake', rememberMe: true })
    expect(store.token).toBe('tok-user-1')
    expect(getToken()).toBe('tok-user-1')

    vi.mocked(authApi.getInfo).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { userId: '1', userName: 'admin', realName: 'Admin', roleList: ['admin'], permissionList: ['*:*:*'] }
    } as never)
    await store.getInfo()
    expect(store.hasPermi('any:perm')).toBe(true)
    expect(store.hasPermiOr(['a:b', 'c:d'])).toBe(true)
    expect(store.hasPermiAnd(['a:b'])).toBe(true)
    expect(store.checkPermi(['x:y'])).toBe(true)
    expect(store.hasRole('user')).toBe(true)
    expect(store.checkRole(['admin'])).toBe(true)

    vi.mocked(authApi.logout).mockRejectedValue(new Error('network down'))
    await store.logout()
    expect(store.token).toBe('')
    expect(store.roles).toEqual([])
    expect(store.permissions).toEqual([])
  })

  /* space store：loadSpaces 回退首项与 setCurrentSpace 持久化 */
  it('space store loads spaces, persists selection and falls back to first space', async () => {
    const store = useSpaceStore()
    vi.mocked(spaceApi.listByUser).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [
        { id: 1, name: '默认空间', code: 'default' },
        { id: 2, name: '二号空间', code: 's2' }
      ]
    } as never)

    await store.loadSpaces()
    expect(store.currentSpaceId).toBe(1)
    expect(localStorage.getItem(CURRENT_SPACE_KEY)).toBe('1')

    store.setCurrentSpace(2)
    expect(store.currentSpace?.name).toBe('二号空间')
    expect(localStorage.getItem(CURRENT_SPACE_KEY)).toBe('2')

    store.setCurrentSpace(undefined)
    expect(localStorage.getItem(CURRENT_SPACE_KEY)).toBeNull()
  })

  /* routes store：菜单树适配 Layout/ParentView/InnerLink/hidden 与 affix 标记 */
  it('routes store adapts backend menus into route trees', async () => {
    vi.mocked(authApi.getMenus).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [
        { id: 1, parentId: 0, name: '首页', type: 1, url: '/dashboard', visible: 0, children: [] },
        {
          id: 2,
          parentId: 0,
          name: '目录',
          type: 0,
          url: '/dir',
          visible: 0,
          children: [
            { id: 21, parentId: 2, name: '外链', type: 1, url: 'https://example.com', visible: 0, children: [] },
            { id: 22, parentId: 2, name: '隐藏', type: 1, url: '/missing/view', visible: 1, children: [] }
          ]
        }
      ]
    } as never)

    const store = useRoutesStore()
    await store.initRoutes()
    expect(store.dynamicRoutes.length).toBeGreaterThanOrEqual(2)
    expect(store.fullRoutes.length).toBeGreaterThan(store.dynamicRoutes.length)
  })

  /* tagsView store：增删、affix 保留、白名单缓存与持久化过滤 */
  it('tagsView store handles visited/cached/affix views and persistence', async () => {
    const store = useTagsViewStore()
    const dash: TagView = { path: '/dashboard', fullPath: '/dashboard', name: 'Dashboard', meta: { title: '首页', affix: true } }
    const pageA: TagView = { path: '/a', fullPath: '/a', name: 'PageA', meta: { title: 'A' } }
    const pageB: TagView = { path: '/b', fullPath: '/b', name: 'PageB', meta: { title: 'B' } }

    store.addAffixView(dash)
    store.addView(pageA)
    store.addView(pageB)
    expect(store.visitedViews).toHaveLength(3)
    expect(store.cachedViews).not.toContain('PageA')

    await store.delOthersViews(pageA)
    expect(store.visitedViews.map((v) => v.path)).toEqual(['/dashboard', '/a'])

    await store.delAllViews()
    expect(store.visitedViews.map((v) => v.path)).toEqual(['/dashboard'])
  })

  /* DEFECT-C20：delRightTags / delLeftTags 目标不存在时 Promise 永不 settle */
  it.fails('DEFECT-C20: delRightTags 对不存在的 view 应在有限时间内 resolve', async () => {
    const store = useTagsViewStore()
    const outcome = await Promise.race([
      store.delRightTags({ path: '/not-exist', fullPath: '/not-exist', meta: {} }).then(() => 'settled'),
      new Promise<string>((resolve) => setTimeout(() => resolve('hung'), 50))
    ])
    expect(outcome).toBe('settled')
  })

  /* app store：sidebar 折叠/隐藏/mix 模式与尺寸 */
  it('app store controls sidebar, mix scope and size', () => {
    const store = useAppStore()
    store.setSize('small')
    expect(store.size).toBe('small')

    store.hideSideBar(true)
    expect(store.toggleSideBar(false)).toBe(false)

    store.hideSideBar(false)
    store.openSideBar({ withoutAnimation: true })
    expect(store.sidebar.opened).toBe(true)
    store.closeSideBar({ withoutAnimation: true })
    expect(store.sidebar.opened).toBe(false)

    store.syncMixSidebar([], '/dashboard', ['/dashboard'])
    expect(store.sidebar.hide).toBe(true)
  })

  /* settings store：主题切换、保存/重置与 loadBaseConfig 同步语言 */
  it('settings store persists theme, resets defaults and loads base config', async () => {
    const store = useSettingsStore()
    store.toggleTheme()
    await nextTick()
    expect(localStorage.getItem('boot-layout-dark')).toBe('true')
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    store.saveSetting()
    expect(localStorage.getItem('boot-layout-setting')).toContain('tagsView')
    store.resetSetting()
    expect(localStorage.getItem('boot-layout-setting')).toBeNull()

    vi.mocked(authApi.loadBaseConfig).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { language: 'en', captchaEnabled: true }
    } as never)
    await store.loadBaseConfig()
    expect(getLang()).toBe('en')
    expect(store.captchaEnabled).toBe(true)
  })
})
