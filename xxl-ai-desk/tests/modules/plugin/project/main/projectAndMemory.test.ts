/*
 * plugin/project/main 与 plugin/memory/main 单元测试（真实内存 SQLite）：
 *   - projectService：创建缺省名、defaultWorkspace 识别、重命名保留目录、必填校验与删除；
 *   - memoryService：upsert、8000 字截断、空内容删除、保留游标、实时读项目名、孤儿清理；
 *   - 已锁定缺陷：
 *     - DEFECT-P01（P2）：projectService#createProject 使用原始字符串查重，未复用 normalizePath。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  projectsDir: '',
  skillsDir: ''
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getProjectsDir: () => state.projectsDir,
  getSkillsDir: () => state.skillsDir
}))

import { initDatabase } from '@modules/common/main/db'
import { PROJECT_DDL } from '@modules/plugin/project/main/ddl'
import { MEMORY_DDL } from '@modules/plugin/memory/main/ddl'
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  renameProject
} from '@modules/plugin/project/main/projectService'
import {
  getMemoryState,
  listMemories,
  pruneOrphanMemories,
  saveMemory,
  updateMemoryContent
} from '@modules/plugin/memory/main/memoryService'
import { MEMORY_MAX_CHARS } from '@modules/plugin/memory/shared'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('plugin/project + plugin/memory（项目与长期记忆）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-proj-mem-')
    state.projectsDir = join(workspace.dir, 'projects')
    state.skillsDir = join(workspace.dir, 'skills')
    initDatabase(PROJECT_DDL + '\n' + MEMORY_DDL)
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('projectService：创建缺省名、defaultWorkspace、重命名、校验与删除', () => {
    expect(() => createProject({ path: '   ' })).toThrow()

    const defaultPath = join(state.projectsDir, 'default')
    const def = createProject({ path: defaultPath })
    expect(def.name).toBe('default')
    expect(def.defaultWorkspace).toBe(true)

    const renamed = renameProject(def.id, '默认工作区')
    expect(renamed.name).toBe('默认工作区')
    expect(renamed.path).toBe(defaultPath)
    expect(renamed.defaultWorkspace).toBe(true)

    expect(() => renameProject(def.id, '   ')).toThrow()
    expect(() => renameProject(999, 'x')).toThrow()
    expect(() => createProject({ path: defaultPath })).toThrow()

    const custom = createProject({ path: join(workspace.dir, 'repo-a'), name: '项目A' })
    expect(custom.defaultWorkspace).toBe(false)
    expect(listProjects()).toHaveLength(2)

    deleteProject(custom.id)
    expect(getProject(custom.id)).toBeNull()
  })

  /*
   * DEFECT-P01（P2）：src/modules/plugin/project/main/projectService.ts#L60-L64
   * 实际缺陷：createProject 直接用 eq(projectTable.path, path) 按原始字符串查重，未复用同文件的
   * normalizePath，导致同一目录加尾斜杠或 Windows 大小写不同即可重复建项目，破坏 1:1 强绑定约束。
   */
  it.fails('createProject 应拒绝归一化后相同的重复目录路径（DEFECT-P01）', () => {
    const dir = join(workspace.dir, 'SameDir')
    createProject({ path: dir, name: '第一次' })
    expect(() => createProject({ path: `${dir}\\`, name: '第二次' })).toThrow()
  })

  it('memoryService：upsert、截断、空内容删除、游标保留、实时项目名与孤儿清理', () => {
    const proj = createProject({ path: join(workspace.dir, 'proj-1'), name: '旧名称' })
    expect(getMemoryState(0)).toEqual({ content: '', lastMessageTime: '', updateTime: '' })
    expect(() => saveMemory(999, 'abc', '')).toThrow()

    const longText = 'M'.repeat(MEMORY_MAX_CHARS + 200)
    const saved = saveMemory(proj.id, longText, '2026-12-01T00:00:00.000Z')
    expect(saved.content).toHaveLength(MEMORY_MAX_CHARS)

    /* 项目改名后 listMemories 实时取新名 */
    renameProject(proj.id, '新名称')
    expect(listMemories()[0]?.projectName).toBe('新名称')

    /* 手动编辑保留原游标 */
    updateMemoryContent({ projectId: proj.id, content: '手动编辑记忆' })
    expect(getMemoryState(proj.id)).toMatchObject({
      content: '手动编辑记忆',
      lastMessageTime: '2026-12-01T00:00:00.000Z'
    })

    /* 保存纯空白内容删除记录 */
    saveMemory(proj.id, '   ', '2026-12-02T00:00:00.000Z')
    expect(listMemories()).toEqual([])
    expect(() => updateMemoryContent({ projectId: proj.id, content: '不存在' })).toThrow()

    /* 删除项目后自动清理孤儿记忆 */
    saveMemory(proj.id, '待清理记忆', '2026-12-03T00:00:00.000Z')
    deleteProject(proj.id)
    pruneOrphanMemories()
    expect(getMemoryState(proj.id).content).toBe('')
  })
})
