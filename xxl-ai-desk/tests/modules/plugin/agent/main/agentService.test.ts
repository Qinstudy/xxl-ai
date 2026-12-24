/*
 * plugin/agent/main 单元测试（真实内存 SQLite）：
 *   - seedDefaultAgent 写入 3 个预设 Agent（首个 builtin）且二次执行幂等；
 *   - saveAgent 名称校验/唯一性、默认工具开关、更新回落、过滤已删 kbIds；
 *   - listAgents 自然排序、引用计数与 deleteAgent 保护内置 Agent。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  kbIds: [1, 2] as number[]
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/plugin/knowledge/main', () => ({
  listKnowledgeBaseIds: () => state.kbIds
}))

import { initDatabase } from '@modules/common/main/db'
import { SETTINGS_DDL } from '@modules/settings/settings/main/ddl'
import { AGENT_DDL } from '@modules/plugin/agent/main/ddl'
import { seedDefaultAgent } from '@modules/plugin/agent/main/seed'
import {
  countAgentsByMcpId,
  countAgentsBySkillId,
  deleteAgent,
  getAgentById,
  listAgents,
  saveAgent
} from '@modules/plugin/agent/main/agentService'
import { AGENT_NAME_MAX_CHARS, DEFAULT_AGENT_TOOLS } from '@modules/plugin/agent/shared'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('plugin/agent/main（Agent 配置与内置种子）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-agent-test-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.kbIds = [1, 2]
    initDatabase(SETTINGS_DDL + '\n' + AGENT_DDL, [seedDefaultAgent])
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('seedDefaultAgent：写入 3 个预设 Agent（首个 builtin）且二次运行幂等', () => {
    const initial = listAgents()
    expect(initial).toHaveLength(3)
    const builtins = initial.filter((item) => item.builtin)
    expect(builtins).toHaveLength(1)
    expect(getAgentById(0)).toBeNull()

    /* 再次执行种子不应重复插入 */
    initDatabase(SETTINGS_DDL + '\n' + AGENT_DDL, [seedDefaultAgent])
    expect(listAgents()).toHaveLength(3)
  })

  it('saveAgent：名称必填/超长/重名拦截，默认开关与更新回落，过滤无效 kbIds', () => {
    expect(() => saveAgent({ name: '   ' })).toThrow()
    expect(() => saveAgent({ name: 'a'.repeat(AGENT_NAME_MAX_CHARS + 1) })).toThrow()

    const created = saveAgent({
      name: 'Agent 10',
      description: 'desc',
      skillIds: ['skill-a', 'skill-a', '  '],
      mcpIds: [3, 3, -1, 0, 1.5],
      kbIds: [2, 999, 2, 0]
    })
    expect(created.tools).toEqual(DEFAULT_AGENT_TOOLS)
    expect(created.skillIds).toEqual(['skill-a'])
    expect(created.mcpIds).toEqual([3])
    expect(created.kbIds).toEqual([2])

    expect(() => saveAgent({ name: 'Agent 10' })).toThrow()

    /* 更新缺省字段应保留原值 */
    const updated = saveAgent({ id: created.id, description: 'new-desc' })
    expect(updated.name).toBe('Agent 10')
    expect(updated.description).toBe('new-desc')
    expect(updated.skillIds).toEqual(['skill-a'])
    expect(updated.kbIds).toEqual([2])

    /* 知识库被删除后再次保存自动剔除脏引用 */
    state.kbIds = [1]
    const pruned = saveAgent({ id: created.id, description: 'after-kb-del' })
    expect(pruned.kbIds).toEqual([])
  })

  it('listAgents 自然排序、引用计数与 deleteAgent 保护内置 Agent', () => {
    const a10 = saveAgent({ name: 'Agent 10', skillIds: ['s1'], mcpIds: [7] })
    const a2 = saveAgent({ name: 'Agent 2', skillIds: ['s1', 's2'], mcpIds: [7, 8] })
    const names = listAgents()
      .filter((item) => item.name.startsWith('Agent '))
      .map((item) => item.name)
    expect(names).toEqual(['Agent 2', 'Agent 10'])

    expect(countAgentsBySkillId('s1')).toBe(2)
    expect(countAgentsBySkillId('s2')).toBe(1)
    expect(countAgentsBySkillId('')).toBe(0)
    expect(countAgentsByMcpId(7)).toBe(2)
    expect(countAgentsByMcpId(0)).toBe(0)

    const builtin = listAgents().find((item) => item.builtin)!
    expect(() => deleteAgent(builtin.id)).toThrow()

    deleteAgent(a10.id)
    deleteAgent(a2.id)
    expect(getAgentById(a10.id)).toBeNull()
  })
})
