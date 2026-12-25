// @vitest-environment jsdom
/*
 * 笔记 Markdown 命令、编辑器缓存、代码高亮与哈希工具单测：
 *   - 覆盖 markdownCommands / editorStateCache / useHighlight / hashText；
 *   - 以 it.fails() 锁定 DEFECT-N03。
 * @author xxl-ai-desk 2026-12-24
 */

import { webcrypto } from 'crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildDiagram,
  buildTable,
  resolveActiveFormats,
  runMarkdownAction,
  type MermaidKind
} from '@modules/appCenter/apps/note/renderer/utils/markdownCommands'
import {
  readCachedState,
  writeCachedState
} from '@modules/common/renderer/components/CodeEditor/editorStateCache'
import {
  escapeHtml,
  highlightAuto,
  highlightCode,
  normalizeLanguage
} from '@modules/common/renderer/composables/useHighlight'
import { HASH_ALGORITHMS, hashText } from '@modules/appCenter/apps/toolbox/renderer/utils/hash'
import type { EditorSelection } from '@modules/common/renderer/components/CodeEditor/types'

function sel(
  lineText: string,
  from = 0,
  to = from,
  lineFrom = 0
): EditorSelection {
  return {
    from,
    to,
    text: lineText.slice(from - lineFrom, to - lineFrom),
    lineFrom,
    lineTo: lineFrom + lineText.length,
    lineText
  }
}

function apply(doc: string, cmd: ReturnType<typeof runMarkdownAction>): string {
  if (!cmd) return doc
  return doc.slice(0, cmd.from) + cmd.text + doc.slice(cmd.to)
}

let origCrypto: PropertyDescriptor | undefined

beforeEach(() => {
  origCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
  }
})

afterEach(() => {
  if (origCrypto && !globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', origCrypto)
  }
})

describe('note/renderer/utils/markdownCommands', () => {
  it('行内包裹与取消（bold/italic/strike/inlineCode）及标题 h1-h6 切换', () => {
    expect(apply('hello', runMarkdownAction('bold', sel('hello', 0, 5)))).toBe('**hello**')
    expect(apply('**hello**', runMarkdownAction('bold', sel('**hello**', 0, 9)))).toBe('hello')
    /* 光标位于标记内部时取消 */
    expect(apply('**hello**', runMarkdownAction('bold', sel('**hello**', 4, 4)))).toBe('hello')
    /* 空标记保持原样 */
    expect(runMarkdownAction('bold', sel('****', 2, 2))).toBeNull()
    /* 斜体排除 ** 与 ~~ */
    expect(apply('**hello**', runMarkdownAction('italic', sel('**hello**', 0, 9)))).toBe(
      '***hello***'
    )
    expect(apply('abc', runMarkdownAction('strike', sel('abc', 0, 3)))).toBe('~~abc~~')
    expect(apply('code', runMarkdownAction('inlineCode', sel('code', 0, 4)))).toBe('`code`')

    /* 标题设置、切换与同级取消 */
    expect(apply('title', runMarkdownAction('h2', sel('title')))).toBe('## title')
    expect(apply('## title', runMarkdownAction('h3', sel('## title')))).toBe('### title')
    expect(apply('## title', runMarkdownAction('h2', sel('## title')))).toBe('title')
  })

  it('行级与块级命令（列表/引用/表格/链接/代码/公式/10 种 Mermaid）与激活态解析', () => {
    const multi = 'a\n\nb'
    expect(apply(multi, runMarkdownAction('bulletList', sel(multi)))).toBe('- a\n\n- b')
    expect(apply(multi, runMarkdownAction('orderedList', sel(multi)))).toBe('1. a\n\n2. b')
    expect(apply(multi, runMarkdownAction('taskList', sel(multi)))).toBe('- [ ] a\n\n- [ ] b')
    expect(apply('', runMarkdownAction('quote', sel('')))).toBe('> ')
    expect(apply('> item', runMarkdownAction('bulletList', sel('> item')))).toBe('> - item')

    expect(apply('doc', runMarkdownAction('link', sel('doc', 0, 3)))).toBe('[doc](url)')
    expect(apply('x', runMarkdownAction('codeBlock', sel('x', 0, 1)))).toContain('```\nx\n```')
    expect(apply('f', runMarkdownAction('formula', sel('f', 0, 1)))).toBe('$f$')
    expect(apply('', runMarkdownAction('formulaBlock', sel('')))).toContain('$$')
    expect(apply('', runMarkdownAction('divider', sel('')))).toContain('---')

    const tbl = buildTable(sel(''), 0, 12)
    expect(tbl.text.split('|').length - 1).toBeGreaterThanOrEqual(9)

    const kinds: MermaidKind[] = [
      'flow',
      'sequence',
      'class',
      'state',
      'er',
      'journey',
      'gantt',
      'pie',
      'mindmap',
      'timeline'
    ]
    for (const kind of kinds) {
      expect(buildDiagram(sel(''), kind).text).toContain('```mermaid')
    }

    expect(resolveActiveFormats(sel('## **hi**', 3, 9))).toEqual(['h2', 'bold'])
    expect(resolveActiveFormats(sel('> item'))).toEqual(['quote'])
    expect(resolveActiveFormats(sel('- [x] done'))).toEqual(['taskList'])
  })

  /*
   * DEFECT-N03：src/modules/appCenter/apps/note/renderer/utils/markdownCommands.ts#L75-L103
   * 实际缺陷：findWrappedRange 未校验包裹标记的奇偶配对，在 '**one** plain **two**' 中选中
   * 'plain' 执行加粗时，误把前一个闭合 ** 与后一个开启 ** 当成外侧标记剥离，破坏整行格式。
   */
  it.fails('DEFECT-N03：在相邻加粗片段间选中普通文本加粗时不应误剥离相邻标记', () => {
    const line = '**one** plain **two**'
    const from = line.indexOf('plain')
    const to = from + 'plain'.length
    const cmd = runMarkdownAction('bold', sel(line, from, to))
    expect(apply(line, cmd)).toBe('**one** **plain** **two**')
  })
})

describe('editorStateCache、useHighlight 与 hashText', () => {
  it('editorStateCache 保持 10 条写入序淘汰且读取不刷新顺序', () => {
    for (let i = 0; i < 10; i += 1) {
      writeCachedState(`/note/${i}.md`, { json: { i }, scrollTop: i })
    }
    /* 读取最早条目不应延长其生命周期 */
    expect(readCachedState('/note/0.md')?.scrollTop).toBe(0)
    /* 再次写入 /note/1.md 将其移到末尾 */
    writeCachedState('/note/1.md', { json: { i: 1 }, scrollTop: 99 })
    /* 写入第 11 条后应淘汰 /note/0.md */
    writeCachedState('/note/10.md', { json: { i: 10 }, scrollTop: 10 })
    expect(readCachedState('/note/0.md')).toBeNull()
    expect(readCachedState('/note/1.md')?.scrollTop).toBe(99)
    expect(readCachedState('/note/10.md')?.scrollTop).toBe(10)
  })

  it('useHighlight 转义、别名、dockerfile 与超长自动识别降级；hashText 计算标准摘要', async () => {
    expect(escapeHtml(`<a href="x">'&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;')
    expect(normalizeLanguage('tsx')).toBe('typescript')
    expect(normalizeLanguage('vue')).toBe('xml')
    expect(highlightCode('FROM node:24', 'dockerfile')).toContain('hljs')
    expect(highlightCode('<b>', 'unknown-lang-xyz')).toBe('&lt;b&gt;')
    expect(highlightAuto('const a = 1;')).toContain('hljs')
    expect(highlightAuto(`<${'x'.repeat(4005)}>`)).toContain('&lt;')

    expect(HASH_ALGORITHMS).toEqual(['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'])
    expect(await hashText('hello', 'SHA-1')).toBe('aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d')
    expect(await hashText('hello', 'SHA-256')).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
    )
  })
})
