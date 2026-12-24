/*
 * appCenter/apps/note/main 单元测试（真实临时目录 + 真实内存 SQLite）：
 *   - notePath / saveNoteSettings：默认目录、合法自定义目录、相对路径拒绝；
 *   - noteService：文件夹/笔记增删改移复制、隐藏点文件与 resource、图片落盘与校验；
 *   - 已锁定缺陷：
 *     - DEFECT-N01（P2）：createNote(undefined, '.md') 剥后缀后生成空 stem 点文件 `.md` 并被 listNotes 隐藏；
 *     - DEFECT-N02（P1）：assertNotResource 区分大小写，Windows 上可用 Resource/ 绕过 resource 保护区。
 * @author xxl-ai-desk 2026-12-24
 */

import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  notesDir: '',
  skillsDir: '',
  trashItem: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  shell: { trashItem: (...args: unknown[]) => state.trashItem(...args) }
}))

vi.mock('@modules/common/main/config/paths', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@modules/common/main/config/paths')>()
  return {
    ...actual,
    getDbFile: () => ':memory:',
    getNotesDir: () => state.notesDir,
    getSkillsDir: () => state.skillsDir
  }
})

import { initDatabase } from '@modules/common/main/db'
import { APP_CENTER_DDL } from '@modules/appCenter/appCenter/main/ddl'
import { resolveNoteRoot } from '@modules/appCenter/apps/note/main/notePath'
import {
  copyNote,
  createFolder,
  createNote,
  getNoteSettings,
  listNoteDirs,
  listNotes,
  moveNote,
  readNote,
  renameNote,
  saveImage,
  saveNoteSettings,
  trashNote,
  writeNote
} from '@modules/appCenter/apps/note/main/noteService'
import { createTempDir, type TempWorkspace } from '../../../../../helpers/tempDir'

describe('appCenter/apps/note/main（笔记服务与路径沙箱）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-note-test-')
    state.notesDir = join(workspace.dir, 'notes')
    state.skillsDir = join(workspace.dir, 'skills')
    state.trashItem.mockReset().mockResolvedValue(undefined)
    initDatabase(APP_CENTER_DDL)
    saveNoteSettings({ storageDir: '' })
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('notePath 与 saveNoteSettings：默认目录、自定义目录切换与非法路径拒绝', () => {
    expect(resolveNoteRoot('').root).toBe(state.notesDir)
    expect(() => resolveNoteRoot('relative/dir')).toThrow()
    expect(() => saveNoteSettings({ storageDir: 'relative/dir' })).toThrow()

    const customDir = join(workspace.dir, 'custom-notes')
    const settings = saveNoteSettings({ storageDir: customDir })
    expect(settings.resolvedStorageDir).toBe(customDir)
    expect(getNoteSettings().imageDir).toBe(join(customDir, 'resource', 'image'))
  })

  it('noteService：增删改移复制、隐藏点文件/resource、图片落盘与边界校验', async () => {
    const folder = createFolder(undefined, '工作/笔记')
    expect(folder.isDir).toBe(true)

    const n1 = createNote(undefined, '周报')
    const n2 = createNote(undefined, '周报')
    expect(n1.name).toBe('周报.md')
    expect(n2.name).toBe('周报-1.md')

    writeNote(n1.path, '# hello')
    expect(readNote(n1.path).content).toBe('# hello')

    /* 非 .md 拒绝读取 */
    const txt = join(state.notesDir, 'plain.txt')
    writeFileSync(txt, 'x', 'utf-8')
    expect(() => readNote(txt)).toThrow()

    /* 保存图片写入 resource/image 且 listNotes 隐藏 resource */
    const img = saveImage(n1.path, new Uint8Array([1, 2, 3, 4]), '.png')
    expect(existsSync(img.path)).toBe(true)
    expect(img.markdown).toContain('resource/image/')
    expect(() => saveImage(n1.path, new Uint8Array([1]), '.exe')).toThrow()

    /* 列表：目录在前、隐藏点文件与 resource */
    writeFileSync(join(state.notesDir, '.hidden.md'), 'secret', 'utf-8')
    const entries = listNotes()
    expect(entries[0].isDir).toBe(true)
    expect(entries.some((e) => e.name === 'resource' || e.name.startsWith('.'))).toBe(false)
    expect(listNoteDirs()).toHaveLength(2)

    /* 重命名、移动（防移入自身/禁移根）、复制、删除 */
    const renamed = renameNote(n2.path, '月报')
    const moved = moveNote(renamed.path, folder.path)
    expect(moved.relativePath).toContain('月报.md')
    expect(() => moveNote(state.notesDir, folder.path)).toThrow()
    expect(() => moveNote(folder.path, folder.path)).toThrow()
    await expect(trashNote(state.notesDir)).rejects.toThrow()

    const copied = copyNote(moved.path)
    expect(existsSync(copied.path)).toBe(true)
    await trashNote(copied.path)
    expect(state.trashItem).toHaveBeenCalledWith(copied.path)
  })

  /*
   * DEFECT-N01（P2）：src/modules/appCenter/apps/note/main/noteService.ts#L232-L236
   * 实际缺陷：createNote(undefined, '.md') 在 sanitizeName 后才剥离 .md，导致 stem === ''，
   * 最终写入名为 '.md' 的点文件，随后被 listNotes 的 !item.name.startsWith('.') 过滤隐藏。
   */
  it.fails('createNote 传入 ".md" 时不应生成隐藏点文件（DEFECT-N01）', () => {
    const created = createNote(undefined, '.md')
    expect(created.name).not.toBe('.md')
    expect(listNotes().some((item) => item.path === created.path)).toBe(true)
  })

  /*
   * DEFECT-N02（P1）：src/modules/appCenter/apps/note/main/noteService.ts#L101-L106
   * 实际缺陷：assertNotResource 使用区分大小写的 first === 'resource'，
   * 在 Windows 大小写不敏感文件系统上，使用 'Resource/...' 可绕过 resource 保护区限制。
   */
  it.fails('assertNotResource 在 Windows 上应拦截大小写变体 Resource/ 访问（DEFECT-N02）', () => {
    const resDir = join(state.notesDir, 'resource')
    mkdirSync(resDir, { recursive: true })
    writeFileSync(join(resDir, 'secret.md'), 'private', 'utf-8')
    expect(() => readNote(join(state.notesDir, 'Resource', 'secret.md'))).toThrow()
  })
})
