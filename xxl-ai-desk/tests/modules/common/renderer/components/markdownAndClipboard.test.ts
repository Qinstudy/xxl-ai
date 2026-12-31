// @vitest-environment jsdom
/*
 * Markdown 渲染、HTML 消毒、代码块交互、Mermaid 与剪贴板单测：
 *   - 覆盖 sanitizeMarkdown / renderMarkdown / onCodeBlockClick / restoreCodeBlockState / renderMermaidBlocks；
 *   - 覆盖 MarkdownBlock.vue 事件委托、onContentLinkClick、writeClipboard；
 *   - 以 it.fails() 锁定 DEFECT-R05 / R06 / R07 / R10。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { COMMON_STUBS, resetRendererLocale } from '../../../../helpers/rendererFixtures'

/* 独立 hoist Mock：拦截 IPC、ElMessage / ElImageViewer、Mermaid */
const mocks = vi.hoisted(() => ({
  openPath: vi.fn<(path: string) => Promise<void>>(async () => {}),
  openExternal: vi.fn<(url: string) => Promise<void>>(async () => {}),
  saveFile: vi.fn<(path: string, name?: string) => Promise<void>>(async () => {}),
  messageError: vi.fn(),
  mermaidInitialize: vi.fn(),
  mermaidRender: vi.fn<(id: string, code: string) => Promise<{ svg: string }>>()
}))

vi.mock('@modules/common/renderer/api', () => ({
  api: {
    shell: {
      openPath: mocks.openPath,
      openExternal: mocks.openExternal,
      saveFile: mocks.saveFile
    }
  }
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    error: mocks.messageError,
    success: vi.fn()
  },
  ElImageViewer: {
    name: 'ElImageViewer',
    props: ['urlList', 'initialIndex'],
    emits: ['close'],
    template:
      '<div class="el-image-viewer-stub" :data-count="urlList.length" :data-index="initialIndex" @click="$emit(\'close\')" />'
  }
}))

vi.mock('mermaid', () => ({
  default: {
    initialize: mocks.mermaidInitialize,
    render: mocks.mermaidRender
  }
}))

import { sanitizeMarkdown } from '@modules/common/renderer/components/MarkdownBlock/sanitize'
import { renderMarkdown } from '@modules/common/renderer/components/MarkdownBlock/useMarkdown'
import {
  onCodeBlockClick,
  restoreCodeBlockState
} from '@modules/common/renderer/components/MarkdownBlock/useCodeBlock'
import { renderMermaidBlocks } from '@modules/common/renderer/components/MarkdownBlock/useMermaid'
import MarkdownBlock from '@modules/common/renderer/components/MarkdownBlock/index.vue'
import { onContentLinkClick } from '@modules/common/renderer/composables/useContentLink'
import { writeClipboard } from '@modules/common/renderer/utils/clipboard'

/* 构造带 copy/expand/wrap 的代码块 DOM */
function createCodeBlockHtml(code: string, collapsible = false): string {
  return (
    `<div class="code-block${collapsible ? ' is-collapsed' : ''}">` +
    '<div class="code-block-head">' +
    '<span class="code-lang">ts</span>' +
    '<span class="code-actions">' +
    '<button class="code-wrap" type="button" aria-pressed="false">换行</button>' +
    (collapsible
      ? '<button class="code-expand" type="button" aria-expanded="false">展开</button>'
      : '') +
    '<button class="code-copy" type="button" aria-label="复制">' +
    '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M0 0h10v10H0z" /></svg>' +
    '<span class="code-copy-text">复制</span></button>' +
    '</span></div>' +
    `<pre><code>${code}</code></pre>` +
    '</div>'
  )
}

beforeEach(() => {
  resetRendererLocale()
  document.body.innerHTML = ''
  document.documentElement.classList.remove('dark')
  mocks.openPath.mockClear()
  mocks.openExternal.mockClear()
  mocks.saveFile.mockClear()
  mocks.messageError.mockClear()
  mocks.mermaidInitialize.mockClear()
  mocks.mermaidRender.mockReset()
  mocks.mermaidRender.mockResolvedValue({
    svg: '<svg viewBox="0 0 120 60" style="width:999px"><g /></svg>'
  })
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  document.documentElement.classList.remove('dark')
})

describe('sanitizeMarkdown 安全消毒矩阵', () => {
  it('剔除脚本/样式/表单/危险属性，保留只读复选框、表格对齐、desk-file 与合法 KaTeX 样式', () => {
    const dirty = [
      '<script>alert(1)</script>',
      '<style>body{display:none}</style>',
      '<iframe src="https://evil.test"></iframe>',
      '<img src="x" onerror="alert(2)">',
      '<form><textarea>x</textarea><input type="password" value="secret"></form>',
      '<a href="javascript:alert(3)">bad</a>',
      '<video src="desk-file:///a.mp4" autoplay controls></video>',
      '<div style="color:red">plain-style</div>',
      '<input type="checkbox" disabled checked>',
      '<table><tr><th style="text-align: center">H</th><td style="text-align:right; color:red">C</td></tr></table>',
      '<span class="katex"><span style="top: -0.5em;">x</span></span>',
      '<span class="katex" style="position:fixed;z-index:9999">evil</span>'
    ].join('')

    const clean = sanitizeMarkdown(dirty)
    const box = document.createElement('div')
    box.innerHTML = clean

    expect(box.querySelector('script')).toBeNull()
    expect(box.querySelector('style')).toBeNull()
    expect(box.querySelector('iframe')).toBeNull()
    expect(box.querySelector('form')).toBeNull()
    expect(box.querySelector('textarea')).toBeNull()
    expect(box.querySelector('input[type="password"]')).toBeNull()
    expect(box.querySelector('img')?.hasAttribute('onerror')).toBe(false)
    expect(box.querySelector('a')?.hasAttribute('href')).toBe(false)

    const video = box.querySelector('video')
    expect(video?.getAttribute('src')).toBe('desk-file:///a.mp4')
    expect(video?.hasAttribute('autoplay')).toBe(false)

    expect(box.querySelector('div')?.hasAttribute('style')).toBe(false)
    expect(box.querySelector('input[type="checkbox"][disabled]')).not.toBeNull()
    expect(box.querySelector('th')?.getAttribute('style')).toContain('text-align: center')
    /* 混合危险/非白名单样式的 td 被整体剥离 */
    expect(box.querySelector('td')?.hasAttribute('style')).toBe(false)
    /* 合法 KaTeX 排版样式保留，明文 position:fixed / z-index 被拦截 */
    expect(box.querySelector('.katex > span')?.getAttribute('style')).toContain('top: -0.5em')
    expect(box.querySelector('.katex[style]')).toBeNull()
  })

  /*
   * DEFECT-R06：src/modules/common/renderer/components/MarkdownBlock/sanitize.ts#L67, L95
   * 实际缺陷：UNSAFE_STYLE 正则未剥离 CSS 注释，`/*x*\/position:fixed` 可绕过检查，
   * 并在伪造的 .katex 类白名单下保留危险定位声明（注：仅当后续不含明文危险属性如 `;z-index:` 时触发）。
   */
  it.fails('DEFECT-R06：.katex 节点内夹带 CSS 注释的 position:fixed 应被剥离', () => {
    const clean = sanitizeMarkdown(
      '<span class="katex" style="/*x*/position:fixed">spoof</span>'
    )
    const box = document.createElement('div')
    box.innerHTML = clean
    const span = box.querySelector('.katex')
    expect(span?.getAttribute('style') ?? '').not.toMatch(/position\s*:/i)
  })
})

describe('renderMarkdown 规则、原始 HTML 归一与缓存', () => {
  it('渲染表格容器、外链 rel、折叠代码块、独占媒体播放器、工作区文件卡片与 LRU 缓存', () => {
    const longCode = Array.from({ length: 20 }, (_, i) => `const a${i} = ${i}`).join('\n')
    const longLine = `{"k":"${'x'.repeat(1500)}"}`
    const md = [
      '| col |',
      '| --- |',
      '| val |',
      '',
      '[官网](https://example.com)',
      '',
      '```ts',
      longCode,
      '```',
      '',
      '```json',
      longLine,
      '```',
      '',
      '[演示](clip.mp4)',
      '',
      '[音频](bgm.mp3)',
      '',
      '[报表.xlsx](tmp/report.xlsx)',
      '',
      '<video src="demo.mp4" poster="cover.png"></video>'
    ].join('\n')

    const html = renderMarkdown(md, '/workspace/demo')
    /* 命中缓存返回完全相同字符串 */
    expect(renderMarkdown(md, '/workspace/demo')).toBe(html)
    expect(renderMarkdown('')).toBe('')

    const box = document.createElement('div')
    box.innerHTML = html

    expect(box.querySelector('.md-table-wrap table')).not.toBeNull()
    const ext = box.querySelector('a.md-link-external')
    expect(ext?.getAttribute('rel')).toBe('noopener noreferrer')

    const blocks = box.querySelectorAll('.code-block')
    expect(blocks.length).toBe(2)
    expect(blocks[0].classList.contains('is-collapsed')).toBe(true)
    expect(blocks[0].getAttribute('data-md-line')).toBeTruthy()
    expect(blocks[0].getAttribute('data-md-line-end')).toBeTruthy()
    expect(blocks[1].classList.contains('is-collapsed')).toBe(true)

    const videos = box.querySelectorAll('video')
    expect(videos.length).toBe(2)
    expect(videos[0].hasAttribute('controls')).toBe(true)
    expect(videos[0].getAttribute('src')).toContain('desk-file://')
    expect(videos[1].hasAttribute('controls')).toBe(true)
    expect(videos[1].getAttribute('src')).toContain('desk-file://')
    expect(videos[1].getAttribute('poster')).toContain('desk-file://')

    expect(box.querySelector('audio[controls]')).not.toBeNull()

    const card = box.querySelector('.md-file-card') as HTMLElement | null
    expect(card).not.toBeNull()
    expect(card?.dataset.filePath).toBe('/workspace/demo/tmp/report.xlsx')
    expect(card?.dataset.fileName).toBe('report.xlsx')
    expect(card?.querySelector('.md-file-card-badge')?.textContent).toBe('XLSX')
  })

  /*
   * DEFECT-R07：src/modules/common/renderer/components/MarkdownBlock/useMarkdown.ts#L365
   *           + src/modules/common/renderer/components/MarkdownBlock/sanitize.ts#L70
   * 实际缺陷：原始 HTML `<img src="E:/report/chart.png">` 先经 sanitizeMarkdown 消毒，
   * ALLOWED_URI_REGEXP 把 Windows 盘符 `E:` 误判为非法协议并剔除 src，随后的 normalizeWorkspaceHtml 无地址可归一。
   */
  it.fails('DEFECT-R07：原始 HTML Windows 绝对路径图片应归一为 desk-file:// 地址', () => {
    const html = renderMarkdown('<img src="E:/report/chart.png" alt="chart">', 'E:/workspace')
    const box = document.createElement('div')
    box.innerHTML = html
    const src = box.querySelector('img')?.getAttribute('src') ?? ''
    expect(src).toMatch(/^desk-file:\/\//i)
  })
})

describe('writeClipboard 与 onContentLinkClick', () => {
  it('writeClipboard 优先使用 Clipboard API，失败后降级 execCommand 并清理临时 textarea', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    expect(await writeClipboard('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')

    const execCommand = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', {
      value: execCommand,
      configurable: true
    })
    const beforeCount = document.body.querySelectorAll('textarea').length
    expect(await writeClipboard('fallback')).toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(document.body.querySelectorAll('textarea').length).toBe(beforeCount)
  })

  it('onContentLinkClick 放行非链接与页内锚点，拦截 desk-file 与外链', () => {
    document.body.innerHTML = [
      '<p id="plain">text</p>',
      '<a id="anchor" href="#sec-1">anchor</a>',
      '<a id="local" href="desk-file://local/tmp/a.txt">local</a>',
      '<a id="ext" href="https://example.com/doc">ext</a>',
      '<a id="mail" href="mailto:test@example.com">mail</a>'
    ].join('')

    const plainClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('plain')!.dispatchEvent(plainClick)
    expect(onContentLinkClick(plainClick)).toBe(false)

    const anchorClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('anchor')!.dispatchEvent(anchorClick)
    expect(onContentLinkClick(anchorClick)).toBe(false)

    const localClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('local')!.dispatchEvent(localClick)
    expect(onContentLinkClick(localClick)).toBe(true)
    expect(localClick.defaultPrevented).toBe(true)
    expect(mocks.openPath).toHaveBeenCalledWith('/tmp/a.txt')

    const extClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('ext')!.dispatchEvent(extClick)
    expect(onContentLinkClick(extClick)).toBe(true)
    expect(mocks.openExternal).toHaveBeenCalledWith('https://example.com/doc')

    const mailClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('mail')!.dispatchEvent(mailClick)
    expect(onContentLinkClick(mailClick)).toBe(true)
    expect(mocks.openExternal).toHaveBeenCalledWith('mailto:test@example.com')
  })
})

describe('useCodeBlock 与 MarkdownBlock.vue 交互', () => {
  it('点击复制/展开/换行按钮更新状态，未重渲染时 1500ms 后自动还原', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const code = 'const uniqueNormalRevert = 42'
    document.body.innerHTML = createCodeBlockHtml(code, true)

    const copyText = document.querySelector('.code-copy-text') as HTMLElement
    const expandBtn = document.querySelector('.code-expand') as HTMLElement
    const wrapBtn = document.querySelector('.code-wrap') as HTMLElement

    const copyEvent = new MouseEvent('click', { bubbles: true })
    copyText.dispatchEvent(copyEvent)
    expect(onCodeBlockClick(copyEvent)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(writeText).toHaveBeenCalledWith(code)
    expect(document.querySelector('.code-copy')?.classList.contains('copied')).toBe(true)

    const expandEvent = new MouseEvent('click', { bubbles: true })
    expandBtn.dispatchEvent(expandEvent)
    expect(onCodeBlockClick(expandEvent)).toBe(true)
    expect(document.querySelector('.code-block')?.classList.contains('is-expanded')).toBe(true)

    const wrapEvent = new MouseEvent('click', { bubbles: true })
    wrapBtn.dispatchEvent(wrapEvent)
    expect(onCodeBlockClick(wrapEvent)).toBe(true)
    expect(document.querySelector('.code-block')?.classList.contains('is-wrapped')).toBe(true)

    vi.advanceTimersByTime(1600)
    expect(document.querySelector('.code-copy')?.classList.contains('copied')).toBe(false)
  })

  /*
   * DEFECT-R11：src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts#L38-L55
   * 实际缺陷：流式重渲染重建 DOM 后，restoreCodeBlockState 会给新按钮再挂一个 scheduleRevert 定时器；
   * 到期时旧按钮的定时器先触发并执行 copyFeedback.delete(code)，发现 !oldButton.isConnected 直接 return，
   * 随后新按钮的定时器读取 copyFeedback.get(code) 为 undefined 也早退，导致新按钮永久卡死在「已复制」态。
   */
  it.fails('DEFECT-R11：流式重渲染恢复已复制态后，1500ms 到期新按钮仍应还原为未复制态', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const code = 'const uniqueRestoreCheck = 99'
    document.body.innerHTML = createCodeBlockHtml(code, true)

    const copyText = document.querySelector('.code-copy-text') as HTMLElement
    const copyEvent = new MouseEvent('click', { bubbles: true })
    copyText.dispatchEvent(copyEvent)
    expect(onCodeBlockClick(copyEvent)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(document.querySelector('.code-copy')?.classList.contains('copied')).toBe(true)

    /* 模拟流式重渲染重建 DOM，恢复已复制态 */
    document.body.innerHTML = createCodeBlockHtml(code, true)
    restoreCodeBlockState(document.body)
    expect(document.querySelector('.code-copy')?.classList.contains('copied')).toBe(true)

    vi.advanceTimersByTime(1600)
    expect(document.querySelector('.code-copy')?.classList.contains('copied')).toBe(false)
  })

  /*
   * DEFECT-R05：src/modules/common/renderer/components/MarkdownBlock/useCodeBlock.ts#L150
   * 实际缺陷：使用 `target instanceof HTMLElement` 过滤点击目标，点到复制按钮内部 SVG/path
   * （属于 SVGElement 而非 HTMLElement）时直接返回 false，静默放弃复制。
   */
  it.fails('DEFECT-R05：点击复制按钮内嵌 SVG/path 也应命中复制委托', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })
    document.body.innerHTML = createCodeBlockHtml('const svgClickTest = 1')
    const path = document.querySelector('.code-copy svg path') as Element
    const event = new MouseEvent('click', { bubbles: true })
    path.dispatchEvent(event)
    expect(onCodeBlockClick(event)).toBe(true)
  })

  it('MarkdownBlock 承载文件卡片预览/下载、图片预览开启与加载失败占位替换', async () => {
    const wrapper = mount(MarkdownBlock, {
      props: {
        content: '[报告.pdf](docs/report.pdf)\n\n![图表](chart.png)',
        baseDir: '/proj'
      },
      global: { stubs: COMMON_STUBS }
    })

    await wrapper.find('[data-file-action="preview"]').trigger('click')
    expect(mocks.openPath).toHaveBeenCalledWith('/proj/docs/report.pdf')

    await wrapper.find('[data-file-action="download"]').trigger('click')
    expect(mocks.saveFile).toHaveBeenCalledWith('/proj/docs/report.pdf', 'report.pdf')

    await wrapper.find('img.md-image').trigger('click')
    expect(wrapper.find('.el-image-viewer-stub').exists()).toBe(true)
    await wrapper.find('.el-image-viewer-stub').trigger('click')
    expect(wrapper.find('.el-image-viewer-stub').exists()).toBe(false)

    await wrapper.find('img.md-image').trigger('error')
    expect(wrapper.find('.md-image-fallback').text()).toBe('图表')
  })
})

describe('renderMermaidBlocks 图表渲染、缓存与异常清理', () => {
  it('按 viewBox 替换 Mermaid 代码块并复用缓存，失败时保留源码并清理临时节点', async () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<div class="code-block"><pre><code class="language-mermaid">graph TD;A-->B;</code></pre></div>'
    document.body.appendChild(root)

    await renderMermaidBlocks(root)
    expect(mocks.mermaidInitialize).toHaveBeenCalledTimes(1)
    expect(mocks.mermaidRender).toHaveBeenCalledTimes(1)
    const svg = root.querySelector('.mermaid-block svg') as SVGElement | null
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('width')).toBe('120')
    expect(svg?.getAttribute('height')).toBe('60')
    expect(svg?.style.maxWidth).toBe('100%')

    /* 相同源码二次渲染命中缓存 */
    const root2 = document.createElement('div')
    root2.innerHTML =
      '<div class="code-block"><pre><code class="language-mermaid">graph TD;A-->B;</code></pre></div>'
    document.body.appendChild(root2)
    await renderMermaidBlocks(root2)
    expect(mocks.mermaidRender).toHaveBeenCalledTimes(1)
    expect(root2.querySelector('.mermaid-block')).not.toBeNull()

    /* 渲染抛错：保留原代码块并清理临时错误节点 */
    mocks.mermaidRender.mockImplementationOnce(async (id) => {
      const temp = document.createElement('div')
      temp.id = id
      document.body.appendChild(temp)
      throw new Error('syntax error')
    })
    const root3 = document.createElement('div')
    root3.innerHTML =
      '<div class="code-block"><pre><code class="language-mermaid">invalid-syntax-unique</code></pre></div>'
    document.body.appendChild(root3)
    await renderMermaidBlocks(root3)
    expect(root3.querySelector('.code-block')).not.toBeNull()
    expect(document.querySelector('[id^="mermaid-"]')).toBeNull()
  })

  /*
   * DEFECT-R10：src/modules/common/renderer/components/MarkdownBlock/useMermaid.ts#L25-L44, L70
   * 实际缺陷：mermaidLoader 仅在首次加载时按当时 isDark() 初始化一次；之后切换深色模式时，
   * 虽然 cacheKey 切为 `dark\n...`，但未重新调用 mermaid.initialize({ theme: 'dark' })。
   */
  it.fails('DEFECT-R10：切换 html.dark 后渲染新 Mermaid 图应更新主题初始化', async () => {
    vi.resetModules()
    const initSpy = vi.fn()
    const renderSpy = vi.fn(async () => ({ svg: '<svg viewBox="0 0 100 50"></svg>' }))
    vi.doMock('mermaid', () => ({
      default: { initialize: initSpy, render: renderSpy }
    }))

    const { renderMermaidBlocks: freshRender } = await import(
      '@modules/common/renderer/components/MarkdownBlock/useMermaid'
    )
    const lightRoot = document.createElement('div')
    lightRoot.innerHTML =
      '<div class="code-block"><pre><code class="language-mermaid">graph LR;X-->Y;</code></pre></div>'
    document.body.appendChild(lightRoot)
    await freshRender(lightRoot)
    expect(initSpy).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'default' }))

    document.documentElement.classList.add('dark')
    const darkRoot = document.createElement('div')
    darkRoot.innerHTML =
      '<div class="code-block"><pre><code class="language-mermaid">graph LR;M-->N;</code></pre></div>'
    document.body.appendChild(darkRoot)
    await freshRender(darkRoot)
    expect(initSpy).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }))
    vi.doUnmock('mermaid')
  })
})
