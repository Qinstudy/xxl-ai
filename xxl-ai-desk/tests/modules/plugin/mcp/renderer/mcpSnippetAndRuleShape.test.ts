/*
 * mcpSnippet / ruleShape / gitChangeTree 渲染层纯函数单元测试：
 *   - mcpSnippet：平台评分、候选挑选、JSON/code --add-mcp/裸 npx 命令解析；
 *   - ruleShape：isZeroValue / scheduleTimeOf / scheduleFrequencyOf / scheduleIntervalUnitOf；
 *   - gitChangeTree：目录合并排序、数量统计、collectGitFolderKeys 与折叠拍平；
 *   - 已锁定缺陷：
 *     - DEFECT-R01（P2）：parseCommandSnippet 错把 'mcp' 当服务名，且 parseJsonSnippet 未回填 mcpServers 键名。
 * @author xxl-ai-desk 2026-12-24
 */

import { describe, expect, it } from 'vitest'
import {
  parseMcpSnippet,
  pickSnippet,
  scoreSnippet
} from '@modules/plugin/mcp/renderer/utils/mcpSnippet'
import {
  isZeroValue,
  scheduleFrequencyOf,
  scheduleIntervalUnitOf,
  scheduleTimeOf
} from '@modules/schedule/renderer/utils/ruleShape'
import { parseScheduleExpression } from '@modules/schedule/shared'
import {
  buildGitChangeTree,
  collectGitFolderKeys,
  countGitChanges,
  flattenGitChangeTree
} from '@modules/toolPanel/git/renderer/utils/gitChangeTree'

describe('mcpSnippet / ruleShape / gitChangeTree', () => {
  it('mcpSnippet：评分偏好、挑选与 JSON/命令行解析', () => {
    expect(scoreSnippet('{"url":"https://x.com"}', 'linux')).toBe(4)
    expect(scoreSnippet('{"command":"npx","args":["demo"]}', 'linux')).toBe(3)
    expect(scoreSnippet('{"command":"cmd"}', 'win32')).toBe(2)
    expect(scoreSnippet('{"command":"cmd"}', 'darwin')).toBe(-3)
    expect(scoreSnippet('docker run mcp', 'linux')).toBe(-2)

    expect(pickSnippet(['docker run x', '{"url":"https://a.com"}'], 'darwin')).toContain('url')
    expect(parseMcpSnippet('')).toBeNull()
    expect(parseMcpSnippet('rm -rf /')).toBeNull()

    expect(parseMcpSnippet('{"command":"npx","args":["-y","pkg"]}')).toMatchObject({
      command: 'npx',
      args: ['-y', 'pkg']
    })
    expect(
      parseMcpSnippet(`code --add-mcp '{"name":"fs","command":"node","args":["s.js"]}'`)
    ).toMatchObject({ name: 'fs', command: 'node', args: ['s.js'] })
    expect(parseMcpSnippet('npx -y "@scope/pkg"')).toMatchObject({
      command: 'npx',
      args: ['-y', '@scope/pkg']
    })
  })

  /*
   * DEFECT-R01（P2）：src/modules/plugin/mcp/renderer/utils/mcpSnippet.ts#L67-L88, L149
   * 实际缺陷：
   *   1) parseCommandSnippet 取 tokens[addIndex - 1]，claude mcp add my-server -- npx 会把 'mcp' 误当服务名；
   *   2) parseJsonSnippet 解析 { mcpServers: { github: { command: 'npx', ... } } } 时未回填键名 'github'。
   */
  it.fails('parseMcpSnippet 应正确提取 CLI 与 mcpServers JSON 中的服务名（DEFECT-R01）', () => {
    expect(parseMcpSnippet('claude mcp add my-server -- npx -y demo')?.name).toBe('my-server')
    expect(
      parseMcpSnippet('{"mcpServers":{"github":{"command":"npx","args":["-y","gh"]}}}')?.name
    ).toBe('github')
  })

  it('ruleShape：频率识别、固定时刻与间隔单位判定', () => {
    const daily = parseScheduleExpression('0 30 9 * * * *')!
    expect(isZeroValue(daily.second)).toBe(true)
    expect(scheduleTimeOf(daily)).toEqual({ hour: 9, minute: 30, second: 0 })
    expect(scheduleFrequencyOf(daily)).toBe('daily')

    const everyMin = parseScheduleExpression('0 */15 * * * * *')!
    expect(scheduleFrequencyOf(everyMin)).toBe('interval')
    expect(scheduleIntervalUnitOf(everyMin)).toBe('minute')

    const everyHour = parseScheduleExpression('0 0 */2 * * * *')!
    expect(scheduleFrequencyOf(everyHour)).toBe('interval')
    expect(scheduleIntervalUnitOf(everyHour)).toBe('hour')

    expect(scheduleFrequencyOf(parseScheduleExpression('0 0 10 * * 1 *')!)).toBe('weekly')
    expect(scheduleFrequencyOf(parseScheduleExpression('0 0 10 15 * * *')!)).toBe('monthly')
    expect(scheduleFrequencyOf(parseScheduleExpression('0 0 10 15 6 * *')!)).toBe('custom')
  })

  it('gitChangeTree：多级目录排序、计数、收集目录 key 与折叠拍平', () => {
    const tree = buildGitChangeTree([
      { path: 'README.md', displayPath: 'README.md', status: 'modified', staged: false },
      { path: 'src/b.ts', displayPath: 'src/b.ts', status: 'modified', staged: false },
      { path: 'src/sub/a.ts', displayPath: 'src/sub/a.ts', status: 'added', staged: false }
    ])
    expect(tree.map((n) => n.name)).toEqual(['src', 'README.md'])
    expect(countGitChanges(tree[0])).toBe(2)

    const keys = collectGitFolderKeys(tree, 'unstaged')
    expect(keys).toEqual(['unstaged:src', 'unstaged:src/sub'])

    const expanded = flattenGitChangeTree(tree, {}, 'unstaged')
    expect(expanded.map((r) => r.node.path)).toEqual(['src', 'src/sub', 'src/sub/a.ts', 'src/b.ts', 'README.md'])

    const collapsed = flattenGitChangeTree(tree, { 'unstaged:src': true }, 'unstaged')
    expect(collapsed.map((r) => r.node.path)).toEqual(['src', 'README.md'])
  })
})
