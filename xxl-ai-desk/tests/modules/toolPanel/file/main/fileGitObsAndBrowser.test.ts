/*
 * toolPanel（file / git / observation / browser）单元测试：
 *   - file/fsService + upload：扩展名白名单、目录/文件读写、二进制判定、禁删根、上传重名追加 (1)；
 *   - git/gitService（真实临时 git 仓库）：非仓库、status/diff/stage/unstage（无 HEAD 回退）/commit/重命名配对/引用计数监听；
 *   - observation/observationService（真实内存 SQLite）：摘要查询/手动保存保留游标与 turnsAfter；
 *   - browser/browserUrl：地址归一化与中文关键词回退 Bing；
 *   - 已锁定缺陷：
 *     - DEFECT-G01（P2）：gitService#getGitDiff 对已提交无修改的已跟踪文件误走 untrackedDiff 伪造 new file diff。
 * @author xxl-ai-desk 2026-12-24
 */

import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  projectDir: '',
  skillsDir: '',
  openDialog: vi.fn(),
  trashItem: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  dialog: { showOpenDialog: (...args: unknown[]) => state.openDialog(...args) },
  shell: { trashItem: (...args: unknown[]) => state.trashItem(...args) }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) =>
    id === 1 ? { id: 1, name: 'TestProj', path: state.projectDir } : null
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1, name: 'Agent1' } : null)
}))

vi.mock('@modules/platform/main', () => ({
  buildRuntimePath: () => process.env.PATH ?? ''
}))

vi.mock('@modules/toolPanel/terminal/main', () => ({
  disposeTerminalsBySession: vi.fn()
}))

import { initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { createSession, saveSessionSummary, startTurn } from '@modules/chat/main/sessionService'
import { isUploadExtension } from '@modules/toolPanel/file/shared/upload'
import { listDir, readFile, trashFile, uploadToProject, writeFile } from '@modules/toolPanel/file/main/fsService'
import {
  commitGit,
  disposeAllGitWatch,
  getGitDiff,
  getGitStatus,
  stageGit,
  unstageGit,
  unwatchGitProject,
  watchGitProject
} from '@modules/toolPanel/git/main/gitService'
import {
  getSessionSummaryInfo,
  saveSessionSummaryInfo
} from '@modules/toolPanel/observation/main/observationService'
import { normalizeBrowserUrl } from '@modules/toolPanel/browser/shared/browserUrl'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

function runGitCmd(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, windowsHide: true, stdio: 'pipe' })
}

describe('toolPanel（file / git / observation / browser）', () => {
  let workspace: TempWorkspace
  let uploadSrc: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-toolpanel-')
    uploadSrc = createTempDir('desk-upload-src-')
    state.projectDir = workspace.dir
    state.skillsDir = join(uploadSrc.dir, '.skills')
    state.openDialog.mockReset()
    state.trashItem.mockReset().mockResolvedValue(undefined)
    initDatabase(CHAT_DDL)
  })

  afterEach(() => {
    disposeAllGitWatch()
    workspace.cleanup()
    uploadSrc.cleanup()
  })

  it('file/fsService + upload：读写、二进制判定、越界与上传去重不覆盖', async () => {
    expect(isUploadExtension('a.MD')).toBe(true)
    expect(isUploadExtension('a.exe')).toBe(false)

    const sub = join(workspace.dir, 'sub')
    mkdirSync(sub)
    const txt = join(workspace.dir, 'hello.txt')
    const bin = join(workspace.dir, 'data.bin')
    writeFileSync(txt, 'hi', 'utf-8')
    writeFileSync(bin, Buffer.from([0x01, 0x00, 0x02]))

    const list = await listDir(1, workspace.dir)
    expect(list[0]).toMatchObject({ name: 'sub', isDir: true })
    expect(await listDir(1, join(workspace.dir, 'not-exist'))).toEqual([])

    expect((await readFile(1, txt)).content).toBe('hi')
    expect((await readFile(1, bin)).binary).toBe(true)
    await writeFile(1, txt, 'updated')
    expect(readFileSync(txt, 'utf-8')).toBe('updated')
    await expect(trashFile(1, workspace.dir)).rejects.toThrow()
    await expect(readFile(1, join(uploadSrc.dir, 'outside.txt'))).rejects.toThrow()

    /* uploadToProject：过滤非法扩展名，同名文件追加 (1) */
    const srcOk = join(uploadSrc.dir, 'doc.md')
    const srcBad = join(uploadSrc.dir, 'virus.exe')
    writeFileSync(srcOk, 'v1', 'utf-8')
    writeFileSync(srcBad, 'bad', 'utf-8')
    state.openDialog.mockResolvedValue({ canceled: false, filePaths: [srcOk, srcBad] })

    const first = await uploadToProject(1)
    expect(first).toHaveLength(1)
    expect(first[0].name).toBe('doc.md')
    const second = await uploadToProject(1)
    expect(second[0].name).toBe('doc (1).md')
    expect(existsSync(second[0].path)).toBe(true)
  })

  it('git/gitService：真实仓库 status/diff/stage/unstage/commit/rename 配对与监听引用计数', async () => {
    expect((await getGitStatus(1)).isRepo).toBe(false)

    runGitCmd(workspace.dir, ['init'])
    runGitCmd(workspace.dir, ['config', 'user.name', 'Test User'])
    runGitCmd(workspace.dir, ['config', 'user.email', 'test@example.com'])

    const fileA = join(workspace.dir, 'a.txt')
    writeFileSync(fileA, 'hello git line\n', 'utf-8')
    const status1 = await getGitStatus(1)
    expect(status1.isRepo).toBe(true)
    expect(status1.changes[0]).toMatchObject({ path: 'a.txt', status: 'untracked', staged: false })

    const pseudoDiff = await getGitDiff({ projectId: 1, path: 'a.txt', staged: false })
    expect(pseudoDiff.diff).toContain('+hello git line')

    /* 无 HEAD 时 stage / unstage（回退 rm --cached） */
    await stageGit(1, 'a.txt')
    await unstageGit(1, 'a.txt')
    expect((await getGitStatus(1)).changes[0].staged).toBe(false)

    await stageGit(1, 'a.txt')
    await expect(commitGit({ projectId: 1, message: '   ' })).rejects.toThrow()
    const committed = await commitGit({ projectId: 1, message: 'init commit' })
    expect(committed.hash.length).toBeGreaterThanOrEqual(4)

    /* 工作区移动同名同大小文件 → mergeUnstagedRenames */
    mkdirSync(join(workspace.dir, 'moved'))
    renameSync(fileA, join(workspace.dir, 'moved', 'a.txt'))
    const renamedStatus = await getGitStatus(1)
    expect(renamedStatus.changes).toHaveLength(1)
    expect(renamedStatus.changes[0]).toMatchObject({
      status: 'renamed',
      oldPath: 'a.txt',
      path: 'moved/a.txt'
    })

    /* 监听引用计数：两次 watch、两次 unwatch；等待异步 repoRootOf 完成再释放，防高并发下 Windows 锁目录 */
    watchGitProject(1)
    watchGitProject(1)
    await new Promise((r) => setTimeout(r, 1200))
    unwatchGitProject(1)
    unwatchGitProject(1)
  }, 25_000)

  /*
   * DEFECT-G01（P2）：src/modules/toolPanel/git/main/gitService.ts#L386-L398
   * 实际缺陷：getGitDiff 在 staged=false 且 git diff stdout 为空时直接调用 untrackedDiff，
   * 导致对已提交且无修改的已跟踪文件也返回伪造的 'new file mode 100644' diff。
   */
  it.fails('getGitDiff 对已提交无修改的已跟踪文件应返回空 diff（DEFECT-G01）', async () => {
    runGitCmd(workspace.dir, ['init'])
    runGitCmd(workspace.dir, ['config', 'user.name', 'Test User'])
    runGitCmd(workspace.dir, ['config', 'user.email', 'test@example.com'])
    writeFileSync(join(workspace.dir, 'tracked.txt'), 'clean\n', 'utf-8')
    await stageGit(1, 'tracked.txt')
    await commitGit({ projectId: 1, message: 'add tracked' })

    const res = await getGitDiff({ projectId: 1, path: 'tracked.txt', staged: false })
    expect(res.diff).toBe('')
  })

  it('observationService：摘要查询、手动保存保留游标与 turnsAfter 计数', () => {
    expect(getSessionSummaryInfo(0)).toEqual({
      content: '',
      lastMessageId: 0,
      updateTime: '',
      turnsAfter: 0
    })

    const session = createSession({ projectId: 1, agentId: 1 })
    const t1 = startTurn(session.id, 'q1', [], 1_700_000_000_000)
    saveSessionSummary(session.id, 'old summary', t1)
    startTurn(session.id, 'q2', [], 1_700_000_001_000)

    const info = getSessionSummaryInfo(session.id)
    expect(info).toMatchObject({ content: 'old summary', lastMessageId: t1, turnsAfter: 1 })

    const updated = saveSessionSummaryInfo(session.id, '  edited summary  ')
    expect(updated).toMatchObject({ content: 'edited summary', lastMessageId: t1, turnsAfter: 1 })
  })

  it('browserUrl：URL 归一化与非 http(s) 安全回退搜索引擎', () => {
    expect(normalizeBrowserUrl('')).toBe('')
    expect(normalizeBrowserUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(normalizeBrowserUrl('localhost:3000/test')).toBe('http://localhost:3000/test')
    expect(normalizeBrowserUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(normalizeBrowserUrl('example.com')).toBe('https://example.com')
    expect(normalizeBrowserUrl('中文搜索')).toBe(
      `https://www.bing.com/search?q=${encodeURIComponent('中文搜索')}`
    )
    expect(normalizeBrowserUrl('javascript:alert(1)')).toContain('https://www.bing.com/search?q=')
  })
})
