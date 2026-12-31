// @vitest-environment jsdom
/*
 * 工具面板 SFC（SessionObservationPanel / WorkspaceFileViewer / WorkspaceFilePanel + WorkspaceFileNode）
 * 单元测试（含 DEFECT-C31 / DEFECT-C32 锁定）
 * @author xxl-ai 2026-12-25
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@/modules/business/chat/api', () => ({
  chatApi: {
    loadSessionDetail: vi.fn(),
    listWorkspaceFiles: vi.fn(),
    workspaceFileUrl: vi.fn((u: string, v: string, p: string) => `/chat/file/${u}/${v}/${p}`),
    deleteFile: vi.fn()
  }
}))

vi.mock('@/modules/business/chat/utils/file', () => ({
  downloadChatFile: vi.fn(() => Promise.resolve())
}))

vi.mock('@/utils/clipboard', () => ({
  copyText: vi.fn(() => Promise.resolve(true))
}))

vi.mock('@/utils/modal', () => ({
  default: {
    msgError: vi.fn(),
    msgSuccess: vi.fn(),
    msgWarning: vi.fn(),
    confirm: vi.fn(() => Promise.resolve())
  }
}))

import { chatApi } from '@/modules/business/chat/api'
import { downloadChatFile } from '@/modules/business/chat/utils/file'
import { copyText } from '@/utils/clipboard'
import modal from '@/utils/modal'
import SessionObservationPanel from '@/modules/business/chat/components/toolPanel/SessionObservationPanel.vue'
import WorkspaceFileViewer from '@/modules/business/chat/components/toolPanel/WorkspaceFileViewer.vue'
import WorkspaceFilePanel from '@/modules/business/chat/components/toolPanel/WorkspaceFilePanel.vue'
import { ELEMENT_ICON_STUBS, ElIconStub, resetTestI18n, vLoadingDirective } from '../../../../helpers/uiFixtures'

describe('SessionObservationPanel.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /* 无 sessionId 提示；TPS / 缓存命中率 / 上下文分项与 3s 轮询启停 */
  it('renders empty state, calculates TPS/cache/context metrics and toggles 3s polling', async () => {
    const empty = mount(SessionObservationPanel, {
      props: { sessionId: undefined, active: true },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    expect(empty.text()).toContain('请选择会话')
    expect(chatApi.loadSessionDetail).not.toHaveBeenCalled()

    vi.mocked(chatApi.loadSessionDetail).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: {
        metrics: {
          turns: 2,
          steps: 3,
          modelMs: 2000,
          toolMs: 500,
          inputTokens: 400,
          cacheReadTokens: 600,
          cacheWriteTokens: 0,
          outputTokens: 100,
          totalTokens: 1100
        },
        context: {
          used: 75000,
          window: 100000,
          breakdown: {
            systemTokens: 10000,
            toolTokens: 5000,
            messageTokens: 60000
          }
        }
      }
    } as never)

    const wrapper = mount(SessionObservationPanel, {
      props: { sessionId: 1, active: true },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    await Promise.resolve()
    await nextTick()

    // TPS = 100 / (2000/1000) = 50 token/s; cache hit = 600 / 1000 = 60%
    expect(wrapper.text()).toContain('50 token/s')
    expect(wrapper.text()).toContain('60%')
    expect(wrapper.text()).toContain('75%')
    expect(chatApi.loadSessionDetail).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(3000)
    expect(chatApi.loadSessionDetail).toHaveBeenCalledTimes(2)

    // active=false 停止轮询
    await wrapper.setProps({ active: false })
    await vi.advanceTimersByTimeAsync(6000)
    expect(chatApi.loadSessionDetail).toHaveBeenCalledTimes(2)

    wrapper.unmount()
  })

  /* DEFECT-C31：旧会话请求飞行中切换 sessionId，polling 锁吞掉新会话首次请求 */
  it.fails('DEFECT-C31: 旧会话请求未完成时切换 sessionId 应立即请求新会话', async () => {
    let resolveOld!: (v: unknown) => void
    const oldPromise = new Promise((resolve) => {
      resolveOld = resolve
    })
    vi.mocked(chatApi.loadSessionDetail)
      .mockReturnValueOnce(oldPromise as never)
      .mockResolvedValue({ code: 200, msg: 'ok', data: { metrics: {}, context: {} } } as never)

    const wrapper = mount(SessionObservationPanel, {
      props: { sessionId: 1, active: true },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    expect(chatApi.loadSessionDetail).toHaveBeenCalledWith(1)

    await wrapper.setProps({ sessionId: 2 })
    expect(chatApi.loadSessionDetail).toHaveBeenCalledWith(2)
    resolveOld({ code: 200, msg: 'ok', data: { metrics: {}, context: {} } })
    wrapper.unmount()
  })
})

describe('WorkspaceFileViewer.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
  })

  /* 空态、图片带 version、纯文本 truncated 横幅、binary 提示、office 降级 */
  it('renders empty, versioned media, truncated text, binary and unsupported office states', () => {
    const empty = mount(WorkspaceFileViewer, {
      props: { uuid: 'u', visitorId: 'v', loading: false, error: '', imagePaths: [] },
      global: { stubs: { 'el-icon': ElIconStub, MarkdownView: true, ...ELEMENT_ICON_STUBS } }
    })
    expect(empty.text()).toContain('选择左侧文件')

    const img = mount(WorkspaceFileViewer, {
      props: {
        uuid: 'u',
        visitorId: 'v',
        file: { name: 'a.png', path: 'a.png', isDir: false, size: 10 },
        loading: false,
        error: '',
        version: 3,
        imagePaths: ['a.png']
      },
      global: { stubs: { 'el-icon': ElIconStub, MarkdownView: true, ...ELEMENT_ICON_STUBS } }
    })
    expect(img.find('img').attributes('src')).toBe('/chat/file/u/v/a.png?v=3')

    const trunc = mount(WorkspaceFileViewer, {
      props: {
        uuid: 'u',
        visitorId: 'v',
        file: { name: 'big.txt', path: 'big.txt', isDir: false, size: 12_000_000 },
        content: { name: 'big.txt', path: 'big.txt', size: 12_000_000, content: 'head', truncated: true, binary: false },
        loading: false,
        error: '',
        imagePaths: []
      },
      global: { stubs: { 'el-icon': ElIconStub, MarkdownView: true, ...ELEMENT_ICON_STUBS } }
    })
    expect(trunc.find('.viewer-banner').exists()).toBe(true)
    expect(trunc.find('pre').text()).toBe('head')

    const office = mount(WorkspaceFileViewer, {
      props: {
        uuid: 'u',
        visitorId: 'v',
        file: { name: 'r.xlsx', path: 'r.xlsx', isDir: false, size: 100 },
        loading: false,
        error: '',
        imagePaths: []
      },
      global: { stubs: { 'el-icon': ElIconStub, MarkdownView: true, ...ELEMENT_ICON_STUBS } }
    })
    expect(office.text()).toContain('暂不支持预览')
  })
})

describe('WorkspaceFilePanel.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    localStorage.clear()
    document.body.innerHTML = ''
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  /* 3s 静默刷新、Range 10MB 预览、新页打开/降级警告、下载、右键复制相对路径与删除确认 */
  it('loads workspace tree, previews >10MB text with Range header, copies relative path and guards previewable open', async () => {
    const entries = [
      { name: 'small.txt', path: 'small.txt', isDir: false, size: 10 },
      { name: 'huge.txt', path: 'huge.txt', isDir: false, size: 12 * 1024 * 1024 },
      { name: 'sheet.xlsx', path: 'sheet.xlsx', isDir: false, size: 500 }
    ]
    vi.mocked(chatApi.listWorkspaceFiles).mockResolvedValue({ code: 200, msg: 'ok', data: entries } as never)
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => 'file-body', headers: new Headers() }))
    vi.stubGlobal('fetch', fetchMock)
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)

    const wrapper = mount(WorkspaceFilePanel, {
      props: { uuid: 'u1', visitorId: 'v1', active: true },
      global: {
        directives: { loading: vLoadingDirective },
        stubs: {
          'el-icon': ElIconStub,
          MarkdownView: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' },
          ...ELEMENT_ICON_STUBS
        }
      },
      attachTo: document.body
    })
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(chatApi.listWorkspaceFiles).toHaveBeenCalledTimes(1)
    const nodes = wrapper.findAll('.tree-row')
    expect(nodes).toHaveLength(3)

    // 选中 >10MB 文件必须携带 Range: bytes=0-10485759
    await nodes[1].trigger('click')
    await Promise.resolve()
    await nextTick()
    expect(fetchMock).toHaveBeenCalledWith(
      '/chat/file/u1/v1/huge.txt',
      expect.objectContaining({ headers: expect.objectContaining({ Range: 'bytes=0-10485759' }) })
    )

    // 选中 xlsx 点击新页打开应提示警告而非 window.open；下载按钮始终可用
    await nodes[2].trigger('click')
    await nextTick()
    const btns = wrapper.findAll('.toolbar-icon')
    await btns[btns.length - 2].trigger('click')
    expect(openSpy).not.toHaveBeenCalled()
    expect(modal.msgWarning).toHaveBeenCalled()

    await btns[btns.length - 1].trigger('click')
    expect(downloadChatFile).toHaveBeenCalledWith('/chat/file/u1/v1/sheet.xlsx', 'sheet.xlsx')

    // 右键菜单复制相对路径
    await nodes[0].trigger('contextmenu', { clientX: 20, clientY: 20 })
    await nextTick()
    const menuItems = document.body.querySelectorAll('.file-context-menu .file-context-item')
    expect(menuItems.length).toBeGreaterThanOrEqual(2)
    ;(menuItems[0] as HTMLElement).click()
    await Promise.resolve()
    expect(copyText).toHaveBeenCalledWith('small.txt')

    // active=false 停止 3s 轮询
    const callsBefore = vi.mocked(chatApi.listWorkspaceFiles).mock.calls.length
    await wrapper.setProps({ active: false })
    await vi.advanceTimersByTimeAsync(6000)
    expect(vi.mocked(chatApi.listWorkspaceFiles).mock.calls.length).toBe(callsBefore)

    wrapper.unmount()
  })

  /* DEFECT-C32：selectFile 缺少过期校验，慢文件 A 的迟到响应会覆盖快文件 B */
  it.fails('DEFECT-C32: 从慢文件 A 快速切换到文件 B 后 A 的响应不应覆盖 B', async () => {
    const entries = [
      { name: 'slow.txt', path: 'slow.txt', isDir: false, size: 10 },
      { name: 'fast.txt', path: 'fast.txt', isDir: false, size: 10 }
    ]
    vi.mocked(chatApi.listWorkspaceFiles).mockResolvedValue({ code: 200, msg: 'ok', data: entries } as never)

    let resolveSlow!: (v: unknown) => void
    const slowFetch = new Promise((resolve) => {
      resolveSlow = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('slow.txt')
          ? slowFetch
          : Promise.resolve({ ok: true, text: async () => 'CONTENT_B', headers: new Headers() })
      )
    )

    const wrapper = mount(WorkspaceFilePanel, {
      props: { uuid: 'u1', visitorId: 'v1', active: true },
      global: {
        directives: { loading: vLoadingDirective },
        stubs: { 'el-icon': ElIconStub, MarkdownView: true, ...ELEMENT_ICON_STUBS }
      }
    })
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()

    const nodes = wrapper.findAll('.tree-row')
    await nodes[0].trigger('click')
    await nodes[1].trigger('click')
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(wrapper.text()).toContain('CONTENT_B')
    resolveSlow({ ok: true, text: async () => 'STALE_A', headers: new Headers() })
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
    await nextTick()

    expect(wrapper.text()).toContain('CONTENT_B')
    expect(wrapper.text()).not.toContain('STALE_A')
    wrapper.unmount()
  })
})
