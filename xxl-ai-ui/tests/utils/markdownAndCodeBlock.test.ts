// @vitest-environment jsdom
/*
 * markdown.ts / codeBlock.ts / clipboard.ts 单元测试（含 DEFECT-C24/C25/C26 锁定）
 * @author xxl-ai 2026-12-25
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/modal', () => ({
  default: {
    msgError: vi.fn(),
    msgSuccess: vi.fn(),
    msgWarning: vi.fn()
  }
}))

import modal from '@/utils/modal'
import { renderMarkdown } from '@/utils/markdown'
import { copyText } from '@/utils/clipboard'
import { onCodeBlockClick, restoreCodeBlockState } from '@/utils/codeBlock'

describe('markdown.ts', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /* 通过公开入口 renderMarkdown 间接验证代码块 HTML 转义与语言别名归一（escapeHtml/normalizeLanguage 已收口为内部函数） */
  it('escapes html and normalizes language aliases via renderMarkdown', () => {
    const html = renderMarkdown([
      '```js',
      `<a href="x">'&</a>`,
      '```',
      '',
      '```tsx',
      'const n: number = 1',
      '```',
      '',
      '```vue',
      '<div />',
      '```',
      '',
      '```sh',
      'echo hi',
      '```',
      '',
      '```plaintext',
      '<b>raw</b>',
      '```',
      '',
      '```Rust',
      'fn main() {}',
      '```'
    ].join('\n'))
    expect(html).toContain('language-javascript')
    expect(html).toContain('language-typescript')
    expect(html).toContain('language-xml')
    expect(html).toContain('language-bash')
    expect(html).toContain('language-rust')
    expect(html).toContain('&lt;b&gt;raw&lt;/b&gt;')
    expect(html).not.toContain('<b>raw</b>')
  })

  /* GFM 表格、KaTeX 公式、外链属性与长代码块折叠 */
  it('renders tables, math, external links and collapsible code blocks', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `const a${i} = ${i}`).join('\n')
    const md = [
      '| h1 | h2 |',
      '|---|---|',
      '| v1 | v2 |',
      '',
      '公式 $E=mc^2$',
      '',
      '[官网](https://example.com)',
      '',
      '```ts',
      lines,
      '```'
    ].join('\n')

    const html = renderMarkdown(md)
    expect(html).toContain('md-table-wrap')
    expect(html).toContain('katex')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('is-collapsed')
    expect(html).toContain('code-expand')
  })

  /* XSS 消毒与 iframe 白名单 */
  it('sanitizes XSS payloads and restricts iframe embeds to allowlist', () => {
    const dirty = [
      '<script>alert(1)</script>',
      '<img src="x" onerror="alert(2)">',
      '<a href="javascript:alert(3)">bad</a>',
      '<iframe src="https://evil.example/embed"></iframe>',
      '<iframe src="https://player.bilibili.com/player.html?bvid=BV1xx"></iframe>',
      '<video src="https://example.com/a.mp4" autoplay></video>'
    ].join('\n')

    const html = renderMarkdown(dirty)
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror=')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('evil.example')
    expect(html).not.toContain('autoplay')
    expect(html).toContain('player.bilibili.com')
    expect(html).toContain('sandbox=')
  })

  /* xxl-ai-desk-file:// 逐段编码（禁 %2F）、文件卡片双入口与原始 HTML 属性重写 */
  it('rewrites workspace file prefix segment-by-segment without %2F and blocks traversal', () => {
    const base = '/chat/file/uuid1/vis1/'
    const md = [
      '[报表.xlsx](xxl-ai-desk-file://tmp/子目录/报表%201.xlsx)',
      '![图](xxl-ai-desk-file://tmp/a/b.png)',
      '[越界](xxl-ai-desk-file://../../etc/passwd)',
      '<img src="xxl-ai-desk-file://dir/pic.png" />',
      '<video poster="xxl-ai-desk-file://dir/cover.jpg" src="xxl-ai-desk-file://dir/v.mp4"></video>'
    ].join('\n\n')

    const html = renderMarkdown(md, { fileLinkBase: base })
    expect(html).toContain('md-file-card')
    expect(html).toContain('XLSX')
    expect(html).toContain('/chat/file/uuid1/vis1/tmp/%E5%AD%90%E7%9B%AE%E5%BD%95/%E6%8A%A5%E8%A1%A8%201.xlsx')
    expect(html).not.toContain('%2F')
    expect(html).not.toContain('/etc/passwd')
    expect(html).toContain('download=')
  })

  /* 音视频原生识别与 HLS .m3u8 挂载 */
  it('renders native video/audio when supported and m3u8 hls element', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const html = renderMarkdown(
      '[视频](https://cdn.example.com/a.mp4)\n\n[音频](https://cdn.example.com/b.mp3)\n\n[直播](https://cdn.example.com/c.m3u8)'
    )
    expect(html).toContain('<video')
    expect(html).toContain('<audio')
    expect(html).toContain('md-hls')
    expect(html).toContain('data-src="https://cdn.example.com/c.m3u8"')
  })

  /* DEFECT-C26：路径带 .do 后缀短路跳过 query 中的 filename=demo.mp4 */
  it.fails('DEFECT-C26: 带非媒体路径后缀但 query 含 mp4 文件名时应识别为视频', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const html = renderMarkdown('[下载视频](https://example.com/download.do?filename=demo.mp4)')
    expect(html).toContain('<video')
  })
})

describe('clipboard.ts & codeBlock.ts', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  /* copyText：优先 navigator.clipboard，异常回退 execCommand */
  it('copies via navigator.clipboard and falls back to execCommand', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    expect(await copyText('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
    })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn().mockReturnValue(true) })
    expect(await copyText('fallback-text')).toBe(true)
  })

  /* DEFECT-C25：fallbackCopy 未包 try/catch/finally，execCommand 抛错时 reject 且泄漏 textarea */
  it.fails('DEFECT-C25: execCommand 抛异常时 copyText 应返回 false 且不泄漏 textarea', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => {
        throw new Error('execCommand unsupported')
      })
    })
    const beforeCount = document.body.querySelectorAll('textarea').length
    const ok = await copyText('boom')
    expect(ok).toBe(false)
    expect(document.body.querySelectorAll('textarea').length).toBe(beforeCount)
  })

  /* onCodeBlockClick：展开、换行、点击文本复制与 1500ms 还原 */
  it('handles expand, wrap and copy click delegation with state restoration', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    const wrap = document.createElement('div')
    wrap.innerHTML = renderMarkdown('```js\n' + Array.from({ length: 20 }, (_, i) => `let x${i}=${i}`).join('\n') + '\n```')
    document.body.appendChild(wrap)

    const expandBtn = wrap.querySelector('.code-expand') as HTMLButtonElement
    expect(onCodeBlockClick({ target: expandBtn } as unknown as MouseEvent)).toBe(true)
    expect(wrap.querySelector('.code-block')?.classList.contains('is-expanded')).toBe(true)

    const wrapBtn = wrap.querySelector('.code-wrap') as HTMLButtonElement
    expect(onCodeBlockClick({ target: wrapBtn } as unknown as MouseEvent)).toBe(true)
    expect(wrap.querySelector('.code-block')?.classList.contains('is-wrapped')).toBe(true)

    const copyTextEl = wrap.querySelector('.code-copy-text') as HTMLElement
    expect(onCodeBlockClick({ target: copyTextEl } as unknown as MouseEvent)).toBe(true)
    await vi.advanceTimersByTimeAsync(10)
    expect(writeText).toHaveBeenCalled()
    expect(wrap.querySelector('.code-copy')?.classList.contains('copied')).toBe(true)

    restoreCodeBlockState(wrap)
    await vi.advanceTimersByTimeAsync(1600)
    expect(wrap.querySelector('.code-copy')?.classList.contains('copied')).toBe(false)
    expect(modal.msgError).not.toHaveBeenCalled()
  })

  /* DEFECT-C24：点击 .code-copy 内部 SVGElement（svg/path）被 instanceof HTMLElement 忽略 */
  it.fails('DEFECT-C24: 点击 .code-copy 内 SVG 图标应触发复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const wrap = document.createElement('div')
    wrap.innerHTML = renderMarkdown('```js\nconsole.log("svg-copy-test")\n```')
    document.body.appendChild(wrap)

    const svg = wrap.querySelector('.code-copy svg') as SVGElement
    expect(svg).not.toBeNull()
    expect(onCodeBlockClick({ target: svg } as unknown as MouseEvent)).toBe(true)
    await vi.advanceTimersByTimeAsync(10)
    expect(writeText).toHaveBeenCalled()
  })

  /* DEFECT-C24：流式重渲染后旧按钮定时器先到期清除 copyFeedback，导致新按钮永久卡在 .copied */
  it.fails('DEFECT-C24: 流式重渲染后新代码块复制按钮应在 1500ms 后自动还原', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

    const codeMd = '```js\nconsole.log("stream-revert-bug")\n```'
    const container = document.createElement('div')
    container.innerHTML = renderMarkdown(codeMd)
    document.body.appendChild(container)

    const copyBtn = container.querySelector('.code-copy') as HTMLButtonElement
    onCodeBlockClick({ target: copyBtn } as unknown as MouseEvent)
    await vi.advanceTimersByTimeAsync(10)
    expect(copyBtn.classList.contains('copied')).toBe(true)

    // 模拟 500ms 后流式更新重渲染 DOM
    await vi.advanceTimersByTimeAsync(500)
    container.innerHTML = renderMarkdown(codeMd)
    restoreCodeBlockState(container)
    const newBtn = container.querySelector('.code-copy') as HTMLButtonElement
    expect(newBtn.classList.contains('copied')).toBe(true)

    await vi.advanceTimersByTimeAsync(2000)
    expect(newBtn.classList.contains('copied')).toBe(false)
  })
})
