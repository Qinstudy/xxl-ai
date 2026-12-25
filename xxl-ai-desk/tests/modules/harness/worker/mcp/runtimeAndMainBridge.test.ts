/*
 * worker/mcp/runtime + main/skill + main/mcp 单元测试：
 *   - 设计意图：
 *     1. assembleMcpTools 在 2000ms 预算内就绪直接返回；超时返回 late Promise 不阻塞首字；
 *     2. resolveSkills 按 Agent 选中 ID 过滤并保持源顺序；
 *     3. main/mcp 桥接统一经 requestWorker 使用 MCP_REQUEST_TIMEOUT 与当前语言。
 * @author xxl-ai-desk 2026-12-23
 */

import type { AgentTool } from '@earendil-works/pi-agent-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpRuntimeConfig } from '@modules/plugin/mcp/shared'
import { configureHarness } from '@modules/harness/main/wiring'
import { createFakeHarnessDeps, createHarnessSettings } from '../../../../helpers/harnessFixtures'

const mocks = vi.hoisted(() => ({
  createMcpTools: vi.fn(),
  requestWorker: vi.fn()
}))

vi.mock('@modules/harness/worker/mcp/convert', () => ({
  createMcpTools: mocks.createMcpTools
}))

vi.mock('@modules/harness/main/runtime/host', () => ({
  MCP_REQUEST_TIMEOUT: 360000,
  requestWorker: mocks.requestWorker
}))

import { MCP_DISCOVERY_BUDGET, assembleMcpTools } from '@modules/harness/worker/mcp/runtime'
import { resolveSkills } from '@modules/harness/main/skill'
import { listMcpToolsByRuntime, testMcpByRuntime } from '@modules/harness/main/mcp'

const sampleServer: McpRuntimeConfig = {
  id: 1,
  name: 'demo',
  transport: 'streamable-http',
  command: '',
  args: [],
  env: {},
  url: 'http://localhost:8091/mcp',
  headers: {}
}

describe('harness/worker/mcp/runtime (assembleMcpTools)', () => {
  beforeEach(() => {
    mocks.createMcpTools.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('空服务直接返回空工具与 late=null', async () => {
    const result = await assembleMcpTools({
      servers: [],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: ''
    })
    expect(result).toEqual({ tools: [], late: null })
    expect(mocks.createMcpTools).not.toHaveBeenCalled()
  })

  it('预算内就绪直接返回工具；超出 2000ms 返回 late Promise 不阻塞首字', async () => {
    const readyTool = { name: 'mcp_demo_fast' } as AgentTool
    mocks.createMcpTools.mockResolvedValueOnce([readyTool])

    const fast = await assembleMcpTools({
      servers: [sampleServer],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: ''
    })
    expect(fast).toEqual({ tools: [readyTool], late: null })

    vi.useFakeTimers()
    const lateTool = { name: 'mcp_demo_slow' } as AgentTool
    let resolveSlow!: (tools: AgentTool[]) => void
    mocks.createMcpTools.mockImplementationOnce(
      () =>
        new Promise<AgentTool[]>((resolve) => {
          resolveSlow = resolve
        })
    )

    const slowPromise = assembleMcpTools({
      servers: [sampleServer],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: ''
    })
    await vi.advanceTimersByTimeAsync(MCP_DISCOVERY_BUDGET)
    const slow = await slowPromise
    expect(slow.tools).toEqual([])
    expect(slow.late).not.toBeNull()

    resolveSlow([lateTool])
    await expect(slow.late).resolves.toEqual([lateTool])
  })
})

describe('harness/main/skill & harness/main/mcp', () => {
  it('resolveSkills 按 skillIds 过滤且保持源数组顺序，空列表返回空数组', () => {
    const all = [
      { id: 's1', name: 'One', description: '', dir: '/s1' },
      { id: 's2', name: 'Two', description: '', dir: '/s2' },
      { id: 's3', name: 'Three', description: '', dir: '/s3' }
    ]
    expect(resolveSkills(all, [])).toEqual([])
    expect(resolveSkills(all, ['s3', 's1']).map((s) => s.id)).toEqual(['s1', 's3'])
  })

  it('testMcpByRuntime 与 listMcpToolsByRuntime 经 requestWorker 携带语言与超时', async () => {
    const deps = createFakeHarnessDeps()
    vi.mocked(deps.data.getSettings).mockReturnValue(createHarnessSettings({ language: 'en' }))
    configureHarness(deps)
    mocks.requestWorker.mockResolvedValue({ ok: true })

    await testMcpByRuntime(sampleServer, '/usr/bin')
    const [buildTest, timeoutTest] = mocks.requestWorker.mock.calls[0]
    expect(timeoutTest).toBe(360000)
    expect(buildTest('r1')).toEqual({
      type: 'mcp-test',
      requestId: 'r1',
      server: sampleServer,
      runtimePath: '/usr/bin',
      language: 'en'
    })

    await listMcpToolsByRuntime(sampleServer, '/opt/bin')
    const [buildList, timeoutList] = mocks.requestWorker.mock.calls[1]
    expect(timeoutList).toBe(360000)
    expect(buildList('r2')).toEqual({
      type: 'mcp-tools',
      requestId: 'r2',
      server: sampleServer,
      runtimePath: '/opt/bin',
      language: 'en'
    })
  })
})
