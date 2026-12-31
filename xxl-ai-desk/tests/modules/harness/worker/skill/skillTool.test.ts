/*
 * read_skill 工具单元测试：技能查找、附属文件读取与目录穿越/二进制防护。
 *   - 设计意图：Agent 未绑定技能时不装配 read_skill；按 name / id 忽略大小写查找；
 *     所有路径经 realpath 校验限制在技能目录内，阻止 ../ 与越界软链；含 NUL 字节拒绝读取。
 * @author xxl-ai-desk 2026-12-23
 */

import { mkdirSync, symlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSkillTools } from '@modules/harness/worker/skill/tool'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'
import { createToolContext } from '../../../../helpers/harnessFixtures'

describe('harness/worker/skill/tool (read_skill)', () => {
  let workspace: TempWorkspace
  let skillDir: string
  let outsideFile: string

  beforeEach(() => {
    workspace = createTempDir('desk-skill-')
    skillDir = join(workspace.dir, 'skills', 'code-review')
    mkdirSync(join(skillDir, 'refs'), { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), '# Code Review\nchecklist', 'utf-8')
    writeFileSync(join(skillDir, 'refs', 'guide.md'), 'detail guide', 'utf-8')
    writeFileSync(join(skillDir, 'refs', 'bin.dat'), Buffer.from([0x00, 0x01, 0x02]))

    outsideFile = join(workspace.dir, 'secret.txt')
    writeFileSync(outsideFile, 'TOP SECRET', 'utf-8')
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('未配置技能时不装配 read_skill', async () => {
    const tools = await createSkillTools(createToolContext({ skills: [] }))
    expect(tools).toEqual([])
  })

  it('支持按 id / name 忽略大小写读取 SKILL.md 与附属文件；未知技能给出可用列表', async () => {
    const [entry] = await createSkillTools(
      createToolContext({
        skills: [
          {
            id: 'code-review',
            name: '代码审查',
            description: '审查 PR',
            dir: skillDir
          }
        ]
      })
    )
    const tool = entry.tool

    const byId = await tool.execute('s1', { name: 'CODE-REVIEW' })
    expect((byId.content[0] as { text: string }).text).toContain('# Code Review')

    const sub = await tool.execute('s2', { name: '代码审查', path: 'refs/guide.md' })
    expect((sub.content[0] as { text: string }).text).toContain('detail guide')

    const notFound = await tool.execute('s3', { name: 'unknown' })
    expect((notFound as { isError?: boolean }).isError).toBe(true)
    expect((notFound.content[0] as { text: string }).text).toContain('代码审查')
  })

  it('阻止 ../ 目录穿越、二进制读取与越界软链', async () => {
    const [entry] = await createSkillTools(
      createToolContext({
        skills: [
          {
            id: 'code-review',
            name: '代码审查',
            description: '审查 PR',
            dir: skillDir
          }
        ]
      })
    )
    const tool = entry.tool

    const traversal = await tool.execute('s1', { name: 'code-review', path: '../../secret.txt' })
    expect((traversal as { isError?: boolean }).isError).toBe(true)

    const binary = await tool.execute('s2', { name: 'code-review', path: 'refs/bin.dat' })
    expect((binary as { isError?: boolean }).isError).toBe(true)

    const escapeLink = join(skillDir, 'refs', 'escape.txt')
    let linked = false
    try {
      symlinkSync(outsideFile, escapeLink, process.platform === 'win32' ? 'file' : undefined)
      linked = true
    } catch {
      /* Windows 无权限创建符号链接时跳过 */
    }
    if (linked) {
      const symlinkRes = await tool.execute('s3', { name: 'code-review', path: 'refs/escape.txt' })
      expect((symlinkRes as { isError?: boolean }).isError).toBe(true)
    }
  })
})
