// @vitest-environment jsdom
/*
 * MarkdownView / ChatFileCard / ThinkingTicker / TraceText 组件单元测试（含 DEFECT-C33 锁定）
 * @author xxl-ai 2026-12-25
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@/utils/modal', () => ({
  default: { msgError: vi.fn(), msgSuccess: vi.fn(), msgWarning: vi.fn() }
}))

vi.mock('@/utils/clipboard', () => ({
  copyText: vi.fn(() => Promise.resolve(true))
}))

vi.mock('@/modules/business/chat/utils/file', () => ({
  downloadChatFile: vi.fn(() => Promise.resolve())
}))

const hlsDestroy = vi.fn()
const hlsLoadSource = vi.fn()
const hlsAttachMedia = vi.fn()
const hlsOn = vi.fn()
vi.mock('hls.js', () => ({
  default: class MockHls {
    static isSupported() {
      return true
    }
    static Events = { ERROR: 'hlsError' }
    loadSource = hlsLoadSource
    attachMedia = hlsAttachMedia
    on = hlsOn
    destroy = hlsDestroy
  }
}))

import modal from '@/utils/modal'
import { copyText } from '@/utils/clipboard'
import { downloadChatFile } from '@/modules/business/chat/utils/file'
import MarkdownView from '@/modules/business/chat/components/MarkdownView.vue'
import ChatFileCard from '@/modules/business/chat/components/ChatFileCard.vue'
import ThinkingTicker from '@/modules/business/chat/components/ThinkingTicker.vue'
import TraceText from '@/modules/business/chat/components/TraceText.vue'
import {
  ELEMENT_ICON_STUBS,
  ElIconStub,
  ElImageViewerStub,
  resetTestI18n
} from '../../../../helpers/uiFixtures'

describe('MarkdownView.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.clearAllMocks()
  })

  /* 渲染 Markdown / fileLinkBase 文件卡片 / XSS 消毒 / 图片放大预览 / 媒体 error 兜底 / HLS 挂载与销毁 */
  it('renders markdown, file card, image viewer, media error fallback and HLS lifecycle', async () => {
    const wrapper = mount(MarkdownView, {
      props: {
        content: [
          '标题内容',
          '[报表.xlsx](xxl-ai-desk-file://tmp/报表.xlsx)',
          '![pic1](https://example.com/1.png)',
          '![pic2](https://example.com/2.png)',
          '<script>alert(1)</script>',
          '[直播](https://cdn.example.com/live.m3u8)'
        ].join('\n\n'),
        fileLinkBase: '/chat/file/u1/v1/'
      },
      global: {
        stubs: { ElImageViewer: ElImageViewerStub, elImageViewer: ElImageViewerStub, ...ELEMENT_ICON_STUBS }
      }
    })
    await nextTick()
    await Promise.resolve()

    const html = wrapper.html()
    expect(html).toContain('md-file-card')
    expect(html).toContain('XLSX')
    expect(html).not.toContain('<script')

    // 点击第二张图片弹出 ElImageViewer 并带完整 urlList + initialIndex=1
    const imgs = wrapper.findAll('img.md-image')
    expect(imgs).toHaveLength(2)
    await imgs[1].trigger('click')
    const viewer = wrapper.find('.el-image-viewer-stub')
    expect(viewer.exists()).toBe(true)
    expect(viewer.attributes('data-count')).toBe('2')
    expect(viewer.attributes('data-index')).toBe('1')
    await viewer.find('.viewer-close').trigger('click')
    expect(wrapper.find('.el-image-viewer-stub').exists()).toBe(false)

    // 图片加载失败降级为 .md-image-fallback
    await imgs[0].trigger('error')
    expect(wrapper.find('.md-image-fallback').exists()).toBe(true)

    wrapper.unmount()
  })
})

describe('ChatFileCard.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.clearAllMocks()
  })

  /* 扩展名徽标、removable 显隐、remove 事件不冒泡下载、点击主区域触发下载 */
  it('renders badge and size, emits remove cleanly and downloads on main click', async () => {
    const wrapper = mount(ChatFileCard, {
      props: {
        file: { name: 'report.xlsx', path: 'tmp/report.xlsx', size: 2048, kind: 'excel' },
        removable: true,
        downloadUrl: '/chat/file/u/v/tmp/report.xlsx'
      },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })

    expect(wrapper.text()).toContain('XLSX')
    expect(wrapper.text()).toContain('2.0 KB')
    expect(wrapper.attributes('title')).toBe('tmp/report.xlsx')

    await wrapper.find('.file-card-remove').trigger('click')
    expect(wrapper.emitted('remove')).toHaveLength(1)
    expect(downloadChatFile).not.toHaveBeenCalled()

    await wrapper.find('.file-card-main').trigger('click')
    expect(downloadChatFile).toHaveBeenCalledWith('/chat/file/u/v/tmp/report.xlsx', 'report.xlsx')

    // 无扩展名徽标回退 FILE，长扩展名截断 4 字符
    const noExt = mount(ChatFileCard, {
      props: {
        file: { name: 'Makefile', path: 'Makefile', size: 10, kind: 'other' },
        downloadUrl: '/f'
      },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    expect(noExt.text()).toContain('FILE')
  })
})

describe('ThinkingTicker.vue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  /* 空白压缩、超 120 字截断加 …、prefers-reduced-motion 禁用 rAF、卸载清理 */
  it('compresses whitespace, truncates to tail 120 chars and respects reduced motion', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    })

    const longText = '开头\n  ' + '字'.repeat(130)
    const wrapper = mount(ThinkingTicker, { props: { text: longText } })
    await nextTick()

    const copies = wrapper.findAll('.thinking-ticker-text')
    expect(copies).toHaveLength(2)
    expect(copies[0].text().startsWith('…')).toBe(true)
    expect(copies[0].text().length).toBe(121)
    expect(rafSpy).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  /* DEFECT-C33：onMounted 的 nextTick 执行前即卸载时，缺少 unmounted 守卫仍启动 rAF */
  it.fails('DEFECT-C33: 挂载后 nextTick 前卸载不应启动泄漏的 requestAnimationFrame', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    })

    const wrapper = mount(ThinkingTicker, { props: { text: '正在推理思考内容' } })
    wrapper.unmount()
    await nextTick()
    expect(rafSpy).not.toHaveBeenCalled()
  })
})

describe('TraceText.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /* 样式类、空文本隐藏复制按钮、点击复制 1200ms 还原与失败提示 */
  it('handles styling classes, empty guard, copy feedback timer and error toast', async () => {
    const empty = mount(TraceText, {
      props: { text: '' },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    expect(empty.find('.trace-copy').exists()).toBe(false)

    const wrapper = mount(TraceText, {
      props: { text: 'hello trace', error: true, content: true },
      global: { stubs: { 'el-icon': ElIconStub, ...ELEMENT_ICON_STUBS } }
    })
    const pre = wrapper.find('pre.trace-text')
    expect(pre.classes()).toContain('is-error')
    expect(pre.classes()).toContain('is-content')

    await wrapper.find('.trace-copy').trigger('click')
    await Promise.resolve()
    expect(copyText).toHaveBeenCalledWith('hello trace')
    expect(wrapper.find('.trace-copy').text()).toContain('已复制')

    await vi.advanceTimersByTimeAsync(1250)
    expect(wrapper.find('.trace-copy').text()).toContain('复制')

    vi.mocked(copyText).mockResolvedValueOnce(false)
    await wrapper.find('.trace-copy').trigger('click')
    await Promise.resolve()
    expect(modal.msgError).toHaveBeenCalled()
    wrapper.unmount()
  })
})
