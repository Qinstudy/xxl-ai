/*
 * pathGuard 单元测试：沙箱路径归一化与越界判定的底层基石。
 *   - 设计意图：canonicalize 对符号链接及未创建的尾部子路径逐级回退解析；
 *     isWithinRoot / assertInside 确保所有文件操作与沙箱判断严格落在根目录内；
 *   - 已锁定缺陷：
 *     - DEFECT-H04a：卷根目录（/、E:\）拼出双斜杠导致 isWithinRoot 恒返回 false；
 *     - DEFECT-H04b：Windows NTFS 大小写不敏感场景下未创建路径比较区分大小写。
 * @author xxl-ai-desk 2026-12-23
 */

import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'fs'
import { join, parse, resolve } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertInside,
  canonicalize,
  isWithinRoot,
  resolveTarget
} from '@modules/common/main/utils/pathGuard'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('common/main/utils/pathGuard', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-pathguard-')
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('根目录自身与目录内文件判定为合法', () => {
    const inside = join(workspace.dir, 'src', 'index.ts')
    expect(isWithinRoot(workspace.dir, workspace.dir)).toBe(true)
    expect(isWithinRoot(workspace.dir, inside)).toBe(true)
    expect(() => assertInside(workspace.dir, inside)).not.toThrow()
  })

  it('兄弟前缀目录（root vs root2）与 .. 越界必须拒绝', () => {
    const root = join(workspace.dir, 'root')
    const sibling = join(workspace.dir, 'root2', 'secret.txt')
    const traversal = join(root, '..', 'outside.txt')
    mkdirSync(root, { recursive: true })

    expect(isWithinRoot(root, sibling)).toBe(false)
    expect(isWithinRoot(root, traversal)).toBe(false)
    expect(() => assertInside(root, traversal)).toThrow('仅可访问项目目录内的文件')
  })

  it('未创建的深层子路径逐级回退到最近已存在祖先归一化', () => {
    const root = join(workspace.dir, 'proj')
    mkdirSync(root, { recursive: true })
    const realRoot = realpathSync.native(root)
    const nested = join(root, 'a', 'b', '..', 'c.txt')

    expect(canonicalize(nested)).toBe(join(realRoot, 'a', 'c.txt'))
  })

  it('resolveTarget 空值返回根目录，相对路径基于根目录解析，绝对路径原样归一化', () => {
    const root = join(workspace.dir, 'proj')
    const abs = join(workspace.dir, 'other', 'dir', '..', 'file.ts')

    expect(resolveTarget(root)).toBe(resolve(root))
    expect(resolveTarget(root, '   ')).toBe(resolve(root))
    expect(resolveTarget(root, 'src/../README.md')).toBe(resolve(root, 'README.md'))
    expect(resolveTarget(root, abs)).toBe(resolve(workspace.dir, 'other', 'file.ts'))
  })

  it('指向根目录外的符号链接会被 canonicalize 识别并拒绝', () => {
    const root = join(workspace.dir, 'proj')
    const outside = join(workspace.dir, 'outside.txt')
    const link = join(root, 'escape-link')
    mkdirSync(root, { recursive: true })
    writeFileSync(outside, 'secret', 'utf-8')

    let linked = false
    try {
      symlinkSync(outside, link, process.platform === 'win32' ? 'file' : undefined)
      linked = true
    } catch {
      /* Windows 无管理员/开发者模式权限时允许跳过软链创建用例 */
    }
    if (!linked) {
      return
    }
    expect(isWithinRoot(root, link)).toBe(false)
  })

  /*
   * DEFECT-H04a：src/modules/common/main/utils/pathGuard.ts#L36
   * 实际缺陷：rootPath 为卷根目录（如 E:\ 或 /）时，rootPath + sep 会拼出双斜杠（E:\\ 或 //），
   * 导致任何位于卷根目录下的路径都不满足 targetPath.startsWith(rootPath + sep)。
   */
  it.fails('卷根目录作为 root 时，其下直系路径应判定为位于根目录内（DEFECT-H04a）', () => {
    const volumeRoot = parse(process.cwd()).root
    expect(isWithinRoot(volumeRoot, join(volumeRoot, 'foo'))).toBe(true)
  })

  /*
   * DEFECT-H04b：src/modules/common/main/utils/pathGuard.ts#L36
   * 实际缺陷：Windows NTFS 文件系统默认大小写不敏感，但对于尚未创建的子目录，
   * realpathSync 无法将其统一为同一大小写，startsWith 直接区分大小写比较导致误判越界。
   */
  it.runIf(process.platform === 'win32').fails(
    'Windows 下未创建目录的大小写变体应判定为同一根目录内（DEFECT-H04b）',
    () => {
      const upper = join(workspace.dir, 'NoSuchDir')
      const lowerChild = join(workspace.dir, 'nosuchdir', 'a.txt')
      expect(isWithinRoot(upper, lowerChild)).toBe(true)
    }
  )
})
