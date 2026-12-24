/*
 * appCenter/apps/toolbox/renderer/utils 全套纯函数单元测试：
 *   - diff.ts：LCS 差异行号、空输入、超 DIFF_MAX_LINES 返回 null、pairDiff、toUnifiedText；
 *   - encoding.ts：Base64（UTF-8/非法失败）、URL、HTML 实体、Unicode 代理对与 \u{XXXXX}；
 *   - json.ts：format/minify/parse/行列定位/超限/escape/unescape；
 *   - text.ts：6 种行级操作与 Unicode 统计；
 *   - timestamp.ts：秒/毫秒解析、格式化与非法输入；
 *   - 已锁定缺陷：
 *     - DEFECT-R04（P3）：unescapeJson('\\user') 命中 case 'u' 后 String.fromCharCode(NaN) 产出 NUL 字节。
 * @author xxl-ai-desk 2026-12-24
 */

import { describe, expect, it } from 'vitest'
import {
  DIFF_MAX_LINES,
  diffText,
  pairDiff,
  toUnifiedText
} from '@modules/appCenter/apps/toolbox/renderer/utils/diff'
import { transformEncoding } from '@modules/appCenter/apps/toolbox/renderer/utils/encoding'
import {
  escapeJson,
  formatJson,
  JSON_MAX_CHARS,
  minifyJson,
  parseJson,
  unescapeJson
} from '@modules/appCenter/apps/toolbox/renderer/utils/json'
import { applyTextOperation, textStats } from '@modules/appCenter/apps/toolbox/renderer/utils/text'
import {
  parseTimestamp,
  timestampInfo,
  timestampOf
} from '@modules/appCenter/apps/toolbox/renderer/utils/timestamp'

describe('appCenter/apps/toolbox/renderer/utils（纯函数工具箱）', () => {
  it('diff：行级 LCS、并排对齐、统一文本与行数上限保护', () => {
    expect(diffText('', '')).toEqual({ lines: [], added: 0, removed: 0 })
    const res = diffText('a\nb\nc', 'a\nx\nc\nd')!
    expect(res.added).toBe(2)
    expect(res.removed).toBe(1)
    const pairs = pairDiff(res.lines)
    expect(pairs[1].left?.text).toBe('b')
    expect(pairs[1].right?.text).toBe('x')
    expect(toUnifiedText(res.lines)).toContain('-b\n+x')

    const tooMany = Array(DIFF_MAX_LINES + 1).fill('x').join('\n')
    expect(diffText(tooMany, 'a')).toBeNull()
  })

  it('encoding：Base64 / URL / HTML / Unicode 往返与非法输入处理', () => {
    const b64 = transformEncoding('base64-encode', '你好世界')
    expect(b64.failed).toBe(false)
    expect(transformEncoding('base64-decode', b64.text)).toEqual({ text: '你好世界', failed: false })
    expect(transformEncoding('base64-decode', '!!!invalid!!!').failed).toBe(true)

    expect(transformEncoding('url-decode', transformEncoding('url-encode', 'a b&c=中').text).text).toBe(
      'a b&c=中'
    )
    expect(transformEncoding('html-encode', '<a href="x">&\'').text).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
    expect(transformEncoding('html-decode', '&lt;&#65;&#x42;&#x999999;&unknown;').text).toBe(
      '<AB&#x999999;&unknown;'
    )
    expect(transformEncoding('unicode-decode', transformEncoding('unicode-encode', '中文A').text).text).toBe(
      '中文A'
    )
    expect(transformEncoding('unicode-decode', '\\u{1F600}').text).toBe('😀')
  })

  it('json：格式化、压缩、超限、错误定位与转义往返', () => {
    expect(formatJson('{"a":1}', 2).value).toBe('{\n  "a": 1\n}')
    expect(minifyJson('{\n  "a": 1\n}').value).toBe('{"a":1}')
    expect(parseJson('   ')).toEqual({})
    expect(parseJson('a'.repeat(JSON_MAX_CHARS + 1)).error?.tooLarge).toBe(true)
    expect(parseJson('{\n"bad": }').error?.message).toBeTruthy()
    expect(unescapeJson(escapeJson('line1\nline2\t"ok"'))).toBe('line1\nline2\t"ok"')
  })

  /*
   * DEFECT-R04（P3）：src/modules/appCenter/apps/toolbox/renderer/utils/json.ts#L103-L115
   * 实际缺陷：unescapeJson 遇到 '\\user' 时正则仅捕获 'u'，命中 case 'u' 后
   * String.fromCharCode(parseInt('', 16)) 返回 NUL 字节 '\u0000'，变成 '\u0000ser'。
   */
  it.fails('unescapeJson 遇到非法的 \\u 转义不应产出 NUL 字节（DEFECT-R04）', () => {
    expect(unescapeJson('\\user')).not.toContain('\u0000')
  })

  it('text 与 timestamp：6 种文本操作、统计与时间戳互转', () => {
    expect(applyTextOperation('  a  \n  b  ', 'trim')).toBe('a\nb')
    expect(applyTextOperation('a\n\nb', 'removeEmpty')).toBe('a\nb')
    expect(applyTextOperation('b\na\nb', 'dedupe')).toBe('b\na')
    expect(applyTextOperation('c\na\nb', 'sort')).toBe('a\nb\nc')
    expect(applyTextOperation('1\n2\n3', 'reverse')).toBe('3\n2\n1')
    expect(applyTextOperation('a\nb', 'numbering')).toBe('1  a\n2  b')
    expect(textStats('hi 中文\n😀')).toEqual({ chars: 7, charsNoSpace: 5, words: 3, lines: 2 })

    expect(parseTimestamp('', 'seconds')).toBeNull()
    expect(parseTimestamp('abc', 'milliseconds')).toBeNull()
    const d = parseTimestamp('1700000000', 'seconds')!
    expect(timestampOf(d, 'seconds')).toBe('1700000000')
    expect(timestampOf(d, 'milliseconds')).toBe('1700000000000')
    const info = timestampInfo(d)
    expect(info.iso).toBe('2023-11-14T22:13:20.000Z')
    expect(info.utc).toBe('2023-11-14 22:13:20 UTC')
    expect(info.local).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})
