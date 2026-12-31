/*
 * appCenter/apps/note/renderer/utils 单元测试：
 *   - outline.ts：parseOutline（ATX 标题、行内格式清洗、跳过标准围栏）、buildOutlineTree 层级嵌套与跳级恢复；
 *   - tree.ts：matchesNoteEntry 递归搜索、去 .md 与大小写无关；
 *   - path.ts：parentDir / baseName / isUnder / relativeNotePath；
 *   - 已锁定缺陷：
 *     - DEFECT-R02（P2）：parseOutline 未校验闭合围栏长度 >= 开启长度且无 info string，4 反引号围栏内嵌 3 反引号会提前退出。
 * @author xxl-ai-desk 2026-12-24
 */

import { describe, expect, it } from 'vitest'
import { buildOutlineTree, parseOutline } from '@modules/appCenter/apps/note/renderer/utils/outline'
import { matchesNoteEntry } from '@modules/appCenter/apps/note/renderer/utils/tree'
import {
  baseName,
  isUnder,
  parentDir,
  relativeNotePath
} from '@modules/appCenter/apps/note/renderer/utils/path'

describe('appCenter/apps/note/renderer/utils（大纲/树/路径）', () => {
  it('outline：标题解析、清洗行内标记、跳过标准围栏与树构建', () => {
    const md = [
      '# **总览** `v1`',
      '```bash',
      '# not a heading',
      '```',
      '~~~md',
      '## also ignored',
      '~~~',
      '### 跳级节点',
      '## [链接](https://a.com) ![图](x.png)',
      '### 子节点'
    ].join('\n')
    const items = parseOutline(md)
    expect(items).toEqual([
      { level: 1, text: '总览 v1', line: 1 },
      { level: 3, text: '跳级节点', line: 8 },
      { level: 2, text: '链接 图', line: 9 },
      { level: 3, text: '子节点', line: 10 }
    ])
    const tree = buildOutlineTree(items)
    expect(tree).toHaveLength(1)
    expect(tree[0].children.map((n) => n.text)).toEqual(['跳级节点', '链接 图'])
    expect(tree[0].children[1].children.map((n) => n.text)).toEqual(['子节点'])
  })

  /*
   * DEFECT-R02（P2）：src/modules/appCenter/apps/note/renderer/utils/outline.ts#L60-L69
   * 实际缺陷：parseOutline 关闭代码围栏时只检查首字符相同，未要求闭合围栏长度 >= 开启长度
   * 且不含 info string，导致 ```` ````markdown ```` 内嵌 ```` ```js ```` 时提前结束围栏。
   */
  it.fails('4 反引号代码围栏内嵌 3 反引号不应提前退出围栏（DEFECT-R02）', () => {
    const md = ['````markdown', '```js', '# code comment', '```', '````'].join('\n')
    expect(parseOutline(md)).toEqual([])
  })

  it('tree 与 path：递归匹配与跨平台路径处理', () => {
    const folder = { name: '工作', path: '/root/work', relativePath: 'work', isDir: true }
    const child = { name: 'Report.md', path: '/root/work/Report.md', relativePath: 'work/Report.md', isDir: false }
    const map = { '/root/work': [child] }

    expect(matchesNoteEntry(folder, 'report', map)).toBe(true)
    expect(matchesNoteEntry(folder, '.md', map)).toBe(false)
    expect(matchesNoteEntry(folder, 'missing', map)).toBe(false)

    expect(parentDir('C:\\notes\\a\\b.md')).toBe('C:\\notes\\a')
    expect(baseName('/root/work/Report.md')).toBe('Report.md')
    expect(isUnder('/root/work/a.md', '/root/work')).toBe(true)
    expect(isUnder('/root/work2/a.md', '/root/work')).toBe(false)
    expect(relativeNotePath('C:\\notes', 'C:\\notes\\sub\\a.md')).toBe('sub/a.md')
    expect(relativeNotePath('C:\\notes', 'D:\\other\\a.md')).toBe('')
  })
})
