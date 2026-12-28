// @vitest-environment jsdom
/*
 * SpaceSelect.vue 与 Pagination/index.vue 单元测试（含 DEFECT-C29 锁定）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('@/utils/scroll-to', () => ({
  scrollTo: vi.fn()
}))

vi.mock('@/modules/business/space/api', () => ({
  spaceApi: { listByUser: vi.fn() }
}))

import { scrollTo } from '@/utils/scroll-to'
import useSpaceStore, { CURRENT_SPACE_KEY } from '@/store/modules/space'
import SpaceSelect from '@/layout/components/Navbar/SpaceSelect.vue'
import Pagination from '@/components/Pagination/index.vue'
import {
  ELEMENT_ICON_STUBS,
  ElDropdownItemStub,
  ElDropdownMenuStub,
  ElDropdownStub,
  ElIconStub,
  ElPaginationStub,
  resetTestI18n,
  setupPinia
} from '../helpers/uiFixtures'

describe('SpaceSelect.vue', () => {
  beforeEach(() => {
    setupPinia()
    localStorage.clear()
    resetTestI18n('zh')
    vi.clearAllMocks()
  })

  /* 无空间占位、当前空间禁用、切换新空间持久化并刷新、同空间/非法值无操作 */
  it('handles empty space state, current item disabled and space switch reload', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })

    const spaceStore = useSpaceStore()
    const empty = mount(SpaceSelect, {
      global: {
        stubs: {
          'el-icon': ElIconStub,
          'el-dropdown': ElDropdownStub,
          'el-dropdown-menu': ElDropdownMenuStub,
          'el-dropdown-item': ElDropdownItemStub,
          ...ELEMENT_ICON_STUBS
        }
      }
    })
    expect(empty.find('.no-space').exists()).toBe(true)
    expect(empty.text()).toContain('未分配空间')

    spaceStore.spaces = [
      { id: 1, name: '默认空间', code: 'default' },
      { id: 2, name: '二号空间', code: 's2' }
    ]
    spaceStore.setCurrentSpace(1)

    const wrapper = mount(SpaceSelect, {
      global: {
        stubs: {
          'el-icon': ElIconStub,
          'el-dropdown': ElDropdownStub,
          'el-dropdown-menu': ElDropdownMenuStub,
          'el-dropdown-item': ElDropdownItemStub,
          ...ELEMENT_ICON_STUBS
        }
      }
    })
    expect(wrapper.text()).toContain('默认空间')
    const items = wrapper.findAll('.el-dropdown-item-stub')
    // 上游 baf77ce3 将当前空间改为 .is-current 高亮而非 disabled 置灰
    expect(items[0].classes()).toContain('is-current')

    // 点击当前空间不刷新
    await items[0].trigger('click')
    expect(reload).not.toHaveBeenCalled()

    // 切换到空间 2：写 Store/localStorage 并调用 location.reload
    await items[1].trigger('click')
    expect(spaceStore.currentSpaceId).toBe(2)
    expect(localStorage.getItem(CURRENT_SPACE_KEY)).toBe('2')
    expect(reload).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})

describe('Pagination/index.vue', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  /* hidden 类、透传 props、current-change 派发 pagination 与 autoScroll */
  it('passes props, handles hidden class, emits pagination and toggles autoScroll', async () => {
    const wrapper = mount(Pagination, {
      props: { total: 100, page: 1, limit: 10, hidden: true, autoScroll: true },
      global: { stubs: { 'el-pagination': ElPaginationStub } }
    })
    expect(wrapper.find('.pagination-container').classes()).toContain('hidden')
    expect(wrapper.find('.el-pagination-stub').attributes('data-total')).toBe('100')

    await wrapper.find('.stub-next-page').trigger('click')
    expect(wrapper.emitted('update:page')?.[0]).toEqual([2])
    expect(wrapper.emitted('pagination')?.[0]).toEqual([{ page: 2, limit: 10 }])
    expect(scrollTo).toHaveBeenCalledWith(0, 800)

    await wrapper.setProps({ autoScroll: false })
    vi.mocked(scrollTo).mockClear()
    await wrapper.find('.stub-next-page').trigger('click')
    expect(scrollTo).not.toHaveBeenCalled()
  })

  /* DEFECT-C29：size-change 越界时 emit 的 pagination.page 仍为旧页码，且公式 off-by-one */
  it.fails('DEFECT-C29: size-change 越界回退第 1 页时 pagination.page 应为 1', async () => {
    const wrapper = mount(Pagination, {
      props: { total: 30, page: 3, limit: 10 },
      global: { stubs: { 'el-pagination': ElPaginationStub } }
    })
    await wrapper.find('.stub-size-50').trigger('click')
    expect(wrapper.emitted('update:page')?.[0]).toEqual([1])
    expect(wrapper.emitted('pagination')?.[0]).toEqual([{ page: 1, limit: 50 }])
  })

  /* DEFECT-C29：total=25, page=2, limit=10->20 第 2 页仍有 5 条有效数据，不应重置到第 1 页 */
  it.fails('DEFECT-C29: total=25, page=2 切换 limit=20 时仍有数据不应重置页码', async () => {
    const wrapper = mount(Pagination, {
      props: { total: 25, page: 2, limit: 10 },
      global: { stubs: { 'el-pagination': ElPaginationStub } }
    })
    await wrapper.find('.stub-size-20').trigger('click')
    expect(wrapper.emitted('update:page')).toBeUndefined()
  })
})
