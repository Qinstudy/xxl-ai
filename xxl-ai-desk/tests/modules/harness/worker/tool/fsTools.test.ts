/*
 * fsRead & fsWrite 单元测试：read / write / edit 文件工具核心行为与边界。
 *   - 设计意图：所有操作经统一沙箱闸门；read 支持按行切片与图片 base64 内联；
 *     write 自动建父目录；edit 精确字符串替换；
 *   - 已锁定缺陷（本分支零侵入 src/，修复已拆至基于 master 的 PR 分支 fix/desk-harness-edit-history）：
 *     - DEFECT-H08a：edit 默认 replace_all=false 使用 String.prototype.replace，
 *       new_string 含 $$ / $& / $' / $` / $1 等特殊符号时会损坏替换文本；
 *     - DEFECT-H08b：edit 未校验 old_string 为空串，导致 replace_all 在字符间插入文本；
 *     - DEFECT-H10：read 对非空文件传入超界 offset 时误报「文件为空」且 startLine > endLine。
 * @author xxl-ai-desk 2026-12-23
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFsReadTools } from '@modules/harness/worker/tool/fsRead'
import { createFsWriteTools } from '@modules/harness/worker/tool/fsWrite'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'
import { createToolContext } from '../../../../helpers/harnessFixtures'
import { translate } from '@modules/common/shared/i18n'

describe('harness/worker/tool/fsRead & fsWrite', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-fs-')
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('read 按行号返回文本切片、支持空文件提示、图片 base64 内联与非图片二进制拦截', async () => {
    const textFile = join(workspace.dir, 'demo.txt')
    const emptyFile = join(workspace.dir, 'empty.txt')
    const pngFile = join(workspace.dir, 'pixel.png')
    const binFile = join(workspace.dir, 'blob.bin')

    writeFileSync(textFile, 'line1\nline2\nline3\nline4', 'utf-8')
    writeFileSync(emptyFile, '', 'utf-8')
    /* 含 NUL 字节的最小 PNG 头，验证图片识别分支 */
    writeFileSync(pngFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]))
    writeFileSync(binFile, Buffer.from([0x01, 0x02, 0x00, 0x03]))

    const [readEntry] = await createFsReadTools(createToolContext({ rootDir: workspace.dir }))
    const readTool = readEntry.tool

    const slice = await readTool.execute('c1', { path: 'demo.txt', offset: 2, limit: 2 })
    expect(slice.content[0]).toEqual({ type: 'text', text: '2\tline2\n3\tline3' })
    expect(slice.details).toMatchObject({ path: 'demo.txt', totalLines: 4, startLine: 2, endLine: 3 })

    const empty = await readTool.execute('c2', { path: 'empty.txt' })
    expect(empty.content[0]).toEqual({ type: 'text', text: '1\t' })

    const image = await readTool.execute('c3', { path: 'pixel.png' })
    expect(image.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' })

    const bin = await readTool.execute('c4', { path: 'blob.bin' })
    expect((bin as { isError?: boolean }).isError).toBe(true)

    const missing = await readTool.execute('c5', { path: 'missing.txt' })
    expect((missing as { isError?: boolean }).isError).toBe(true)
  })

  it('write 自动创建嵌套父目录；read-only 权限拒绝写入', async () => {
    const [writeEntry] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir }))
    const ok = await writeEntry.tool.execute('w1', {
      path: 'nested/dir/hello.txt',
      content: '你好世界'
    })
    expect((ok as { isError?: boolean }).isError).toBeUndefined()
    expect(readFileSync(join(workspace.dir, 'nested/dir/hello.txt'), 'utf-8')).toBe('你好世界')

    const [roWrite] = await createFsWriteTools(
      createToolContext({ rootDir: workspace.dir, resourcePermission: 'read-only' })
    )
    const blocked = await roWrite.tool.execute('w2', { path: 'blocked.txt', content: 'x' })
    expect((blocked as { isError?: boolean }).isError).toBe(true)
  })

  it('edit 支持首个替换、replace_all 全量替换及错误校验', async () => {
    const file = join(workspace.dir, 'code.txt')
    writeFileSync(file, 'foo bar foo baz foo', 'utf-8')

    const [, editEntry] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir }))
    const editTool = editEntry.tool

    const sameErr = await editTool.execute('e1', {
      path: 'code.txt',
      old_string: 'foo',
      new_string: 'foo'
    })
    expect((sameErr as { isError?: boolean }).isError).toBe(true)

    const missErr = await editTool.execute('e2', {
      path: 'code.txt',
      old_string: 'nope',
      new_string: 'x'
    })
    expect((missErr as { isError?: boolean }).isError).toBe(true)

    const single = await editTool.execute('e3', {
      path: 'code.txt',
      old_string: 'foo',
      new_string: 'ONE'
    })
    expect(single.details).toMatchObject({ replaced: 1 })
    expect(readFileSync(file, 'utf-8')).toBe('ONE bar foo baz foo')

    const all = await editTool.execute('e4', {
      path: 'code.txt',
      old_string: 'foo',
      new_string: 'ALL',
      replace_all: true
    })
    expect(all.details).toMatchObject({ replaced: 2 })
    expect(readFileSync(file, 'utf-8')).toBe('ONE bar ALL baz ALL')
  })

  /*
   * DEFECT-H08a：src/modules/harness/worker/tool/fsWrite.ts#L104
   * 实际缺陷：replace_all=false 使用 String.prototype.replace(old, new)，
   * 当 new_string 含有 "$$" / "$&" / "$'" / "$`" / "$1" 时会被 JS 当成特殊替换模式解释，写坏文件内容。
   * （修复已拆分至基于 master 的 PR 分支 fix/desk-harness-edit-history）
   */
  it.fails('edit 单次替换含特殊 $ 序列的文本时应按字面量写入且仅替换首个（DEFECT-H08a）', async () => {
    const file = join(workspace.dir, 'price.txt')
    const replacement = "price: $$50 $& $' $` $1"
    writeFileSync(file, 'TOKEN and TOKEN', 'utf-8')
    const [, editEntry] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir }))

    const res = await editEntry.tool.execute('e-dollar', {
      path: 'price.txt',
      old_string: 'TOKEN',
      new_string: replacement
    })
    expect((res as { isError?: boolean }).isError).toBeUndefined()
    expect(readFileSync(file, 'utf-8')).toBe(`${replacement} and TOKEN`)
  })

  /*
   * DEFECT-H08b：src/modules/harness/worker/tool/fsWrite.ts#L93-L105
   * 实际缺陷：未拦截 old_string === ''，导致 content.includes('') 恒为真，
   * replace_all=true 时会在每个字符之间插入 new_string，破坏文件。
   * （修复已拆分至基于 master 的 PR 分支 fix/desk-harness-edit-history）
   */
  it.fails('edit 传入空 old_string 时应返回错误且不改写文件（DEFECT-H08b）', async () => {
    const file = join(workspace.dir, 'abc.txt')
    writeFileSync(file, 'abc  def', 'utf-8')
    const [, editEntryZh] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir, language: 'zh' }))
    const [, editEntryEn] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir, language: 'en' }))

    for (const replaceAll of [true, false]) {
      const res = await editEntryZh.tool.execute(`e-empty-${replaceAll}`, {
        path: 'abc.txt',
        old_string: '',
        new_string: 'X',
        replace_all: replaceAll
      })
      expect((res as { isError?: boolean }).isError).toBe(true)
      expect((res.content[0] as { text?: string }).text).toBe(
        translate('zh', 'runtime.tool.editEmptyOldString')
      )
    }

    const resEn = await editEntryEn.tool.execute('e-empty-en', {
      path: 'abc.txt',
      old_string: '',
      new_string: 'X'
    })
    expect((resEn as { isError?: boolean }).isError).toBe(true)
    expect((resEn.content[0] as { text?: string }).text).toBe(
      translate('en', 'runtime.tool.editEmptyOldString')
    )
    expect(readFileSync(file, 'utf-8')).toBe('abc  def')
  })

  it('edit 支持纯空白 old_string 缩进替换', async () => {
    const file = join(workspace.dir, 'indent.txt')
    writeFileSync(file, 'abc  def', 'utf-8')
    const [, editEntry] = await createFsWriteTools(createToolContext({ rootDir: workspace.dir }))

    const wsRes = await editEntry.tool.execute('e-ws', {
      path: 'indent.txt',
      old_string: '  ',
      new_string: '    '
    })
    expect((wsRes as { isError?: boolean }).isError).toBeUndefined()
    expect(readFileSync(file, 'utf-8')).toBe('abc    def')
  })

  /*
   * DEFECT-H10：src/modules/harness/worker/tool/fsRead.ts#L89-L98
   * 实际缺陷：非空 3 行文件传入 offset=100 时，slice 为空串导致误报「文件为空」，
   * 同时返回矛盾的元数据 startLine: 100, endLine: 3。
   */
  it.fails('read 对非空文件传入超界 offset 时不应误报为空文件或返回 startLine > endLine（DEFECT-H10）', async () => {
    const file = join(workspace.dir, 'short.txt')
    writeFileSync(file, 'a\nb\nc', 'utf-8')
    const [readEntry] = await createFsReadTools(createToolContext({ rootDir: workspace.dir }))

    const res = await readEntry.tool.execute('r-oob', { path: 'short.txt', offset: 100 })
    const textBlock = (res.content[0] as { text?: string }).text ?? ''
    const details = res.details as { startLine: number; endLine: number }
    expect(textBlock).not.toBe(translate('zh', 'runtime.tool.emptyFile'))
    expect(details.startLine).toBeLessThanOrEqual(details.endLine)
  })
})
