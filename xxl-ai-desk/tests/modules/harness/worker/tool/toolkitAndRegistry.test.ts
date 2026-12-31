/*
 * toolkit & registry & assemble 单元测试：工具元信息裁剪、开关/权限装配、终止信号竞速与工具指南。
 *   - 设计意图：
 *     1. 注册表统一负责按开关与资源权限过滤，禁止工具工厂各自判断；
 *     2. 注册表统一包裹 raceAbort 与 clipToolResult（按 meta.maxOutput 裁剪）；
 *     3. read-only 仅装配只读工具，写类/命令/browser_operate 自动剔除。
 * @author xxl-ai-desk 2026-12-23
 */

import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import { describe, expect, it } from 'vitest'
import { translate } from '@modules/common/shared/i18n'
import { clipToolResult, displayPath } from '@modules/harness/worker/tool/toolkit'
import { buildToolGuide } from '@modules/harness/worker/tool/registry'
import { assembleBuiltinTools } from '@modules/harness/worker/tool/assemble'
import { createToolContext } from '../../../../helpers/harnessFixtures'
import { join } from 'path'

describe('harness/worker/tool/toolkit', () => {
  it('clipToolResult 仅截断超过 maxOutput 的 text 块，保留 image 与 details', () => {
    const result: AgentToolResult<{ ok: boolean }> = {
      content: [
        { type: 'text', text: 'abcdefghij' },
        { type: 'image', data: 'QUJD', mimeType: 'image/png' }
      ],
      details: { ok: true }
    }
    const clipped = clipToolResult(result, 4)
    expect(clipped.content[0]).toEqual({ type: 'text', text: 'abcd\n...(已截断)' })
    expect(clipped.content[1]).toEqual({ type: 'image', data: 'QUJD', mimeType: 'image/png' })
    expect(clipped.details).toEqual({ ok: true })

    /* 未超限保持原样 */
    expect(clipToolResult(result, 20).content[0]).toEqual({ type: 'text', text: 'abcdefghij' })
  })

  it('displayPath 统一输出 POSIX 相对路径', () => {
    const root = join(process.cwd(), 'proj')
    expect(displayPath(root, join(root, 'src', 'index.ts'))).toBe('src/index.ts')
    expect(displayPath(root, root)).toBe('proj')
  })
})

describe('harness/worker/tool/registry & assemble', () => {
  it('按 AgentToolSwitches 与 resourcePermission 装配工具，并生成工具指南', async () => {
    const skillItem = {
      id: 'demo-skill',
      name: 'Demo',
      description: '示例',
      dir: '/skills/demo'
    }

    /* read-only + 全开关 + 有技能：仅保留只读工具 */
    const ro = await assembleBuiltinTools(
      createToolContext({
        resourcePermission: 'read-only',
        skills: [skillItem],
        tools: { fileTerminal: true, browser: true, interaction: true }
      })
    )
    expect(ro.tools.map((t) => t.name)).toEqual([
      'read',
      'browser_open',
      'browser_read',
      'read_skill',
      'ask_user'
    ])
    expect(ro.guide).toContain(translate('zh', 'harness.prompt.builtinTool', ['']).trim())
    expect(ro.guide).toContain('read（只读）')

    /* workspace-write + 全开关 + 无技能：不含 read_skill，包含写类与 bash/browser_operate */
    const rw = await assembleBuiltinTools(
      createToolContext({
        resourcePermission: 'workspace-write',
        skills: [],
        tools: { fileTerminal: true, browser: true, interaction: true }
      })
    )
    expect(rw.tools.map((t) => t.name)).toEqual([
      'read',
      'write',
      'edit',
      'bash',
      'browser_open',
      'browser_read',
      'browser_operate',
      'ask_user'
    ])

    /* 全关且无技能：空装配，工具指南为空串 */
    const none = await assembleBuiltinTools(
      createToolContext({
        skills: [],
        tools: { fileTerminal: false, browser: false, interaction: false }
      })
    )
    expect(none.tools).toEqual([])
    expect(none.guide).toBe('')
    expect(buildToolGuide([], 'en')).toBe('')
  })

  it('注册表执行护栏：signal 提前中止时立即以 runtime.abortNote 拒绝', async () => {
    const assembled = await assembleBuiltinTools(
      createToolContext({
        tools: { fileTerminal: false, browser: false, interaction: true }
      })
    )
    const askUser = assembled.tools.find((tool) => tool.name === 'ask_user')
    expect(askUser).toBeDefined()

    const controller = new AbortController()
    controller.abort()
    await expect(
      askUser!.execute('call-1', { questions: [] }, controller.signal)
    ).rejects.toThrow(translate('zh', 'runtime.abortNote'))
  })
})
