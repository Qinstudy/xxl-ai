/*
 * buildSystemPrompt 单元测试：系统提示词 9 段固定顺序装配与条件门控。
 *   - 设计意图：SystemPromptSources 是提示词唯一数据源；
 *     顺序固定为：指令 → 记忆 → 摘要 → SKILL → MCP → 资源权限 → 工具约束 → 文件交付 → 人机交互；
 *   - 核心不变量：无任何工具时不注入权限/工具约束/文件交付/交互段落，避免无意义上下文污染。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import { buildSystemPrompt, type SystemPromptSources } from '@modules/harness/main/content/prompt'

function baseSources(overrides: Partial<SystemPromptSources> = {}): SystemPromptSources {
  return {
    language: 'zh',
    agentInstruction: '',
    memory: '',
    summary: '',
    skills: [],
    mcpServers: [],
    resourcePermission: 'workspace-write',
    tools: {
      fileTerminal: false,
      browser: false,
      interaction: false
    },
    ...overrides
  }
}

describe('harness/main/content/prompt', () => {
  it('全部 9 段严格按固定顺序拼接，且 SKILL 描述换行会被折叠为空格', () => {
    const prompt = buildSystemPrompt(
      baseSources({
        agentInstruction: '  你是代码助手  ',
        memory: '记住用户偏好 TS',
        summary: '已完成需求确认',
        skills: [
          {
            id: 'git-helper',
            name: 'Git助手',
            description: '处理分支\n与提交信息\t整理',
            dir: '/skills/git-helper'
          }
        ],
        mcpServers: [
          {
            id: 1,
            name: 'calc',
            transport: 'stdio',
            command: 'node',
            args: [],
            env: {},
            url: '',
            headers: {}
          }
        ],
        resourcePermission: 'workspace-write',
        tools: { fileTerminal: true, browser: false, interaction: true }
      })
    )

    const markers = [
      '你是代码助手',
      '## 长期记忆',
      '## 会话摘要',
      '## 可用技能（SKILL）',
      '## 已关联 MCP 服务',
      '当前权限为「工作区内修改」',
      '## 工具使用约束',
      '## 文件交付',
      '## 人机交互'
    ]
    const indices = markers.map((marker) => prompt.indexOf(marker))
    expect(indices.every((index) => index >= 0)).toBe(true)
    for (let i = 1; i < indices.length; i += 1) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1])
    }
    expect(prompt).toContain('- Git助手：处理分支 与提交信息 整理')
    expect(prompt).not.toContain('处理分支\n与提交信息')
  })

  it('无任何工具（内置全关、无 SKILL、无 MCP）时省略权限/工具约束/文件交付/交互段落', () => {
    const prompt = buildSystemPrompt(baseSources({ agentInstruction: '纯问答' }))
    expect(prompt).toBe('纯问答')
  })

  it('仅有 SKILL 或仅有 MCP 时仍下发权限/工具约束/文件交付，但不下发交互段落', () => {
    const skillOnly = buildSystemPrompt(
      baseSources({
        skills: [{ id: 's1', name: 'S1', description: 'desc', dir: '/s1' }]
      })
    )
    expect(skillOnly).toContain('## 工具使用约束')
    expect(skillOnly).toContain('## 文件交付')
    expect(skillOnly).toContain('当前权限为「工作区内修改」')
    expect(skillOnly).not.toContain('## 人机交互')

    const mcpOnly = buildSystemPrompt(
      baseSources({
        mcpServers: [
          {
            id: 2,
            name: 'demo',
            transport: 'streamable-http',
            command: '',
            args: [],
            env: {},
            url: 'http://localhost:8091/mcp',
            headers: {}
          }
        ]
      })
    )
    expect(mcpOnly).toContain('## 已关联 MCP 服务')
    expect(mcpOnly).toContain('## 工具使用约束')
    expect(mcpOnly).toContain('## 文件交付')
    expect(mcpOnly).not.toContain('## 人机交互')
  })

  it('三档权限文案与 en 语言渲染正确', () => {
    const readOnlyZh = buildSystemPrompt(
      baseSources({ resourcePermission: 'read-only', tools: { fileTerminal: true, browser: false, interaction: false } })
    )
    const fullAccessZh = buildSystemPrompt(
      baseSources({ resourcePermission: 'full-access', tools: { fileTerminal: true, browser: false, interaction: false } })
    )
    const readOnlyEn = buildSystemPrompt(
      baseSources({
        language: 'en',
        resourcePermission: 'read-only',
        tools: { fileTerminal: true, browser: false, interaction: false }
      })
    )

    expect(readOnlyZh).toContain(translate('zh', 'harness.prompt.resourcePermission.readOnly'))
    expect(fullAccessZh).toContain(translate('zh', 'harness.prompt.resourcePermission.fullAccess'))
    expect(readOnlyEn).toContain(translate('en', 'harness.prompt.resourcePermission.readOnly'))
  })
})
