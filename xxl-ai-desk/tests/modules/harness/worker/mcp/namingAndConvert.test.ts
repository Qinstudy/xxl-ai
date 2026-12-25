/*
 * mcp naming & convert 单元测试：MCP 工具名归一化与 AgentTool 包装装配。
 *   - 设计意图：
 *     1. 工具名统一 mcp_{server}_{tool} 小写安全字符且总长 ≤ 64，冲突追加 _2/_3；
 *     2. 单服务连接失败仅跳过不影响其他服务，按配置顺序稳定编号；
 *     3. read-only 仅装配 annotations.readOnlyHint=true 工具；
 *     4. 执行结果图片详情压缩为 { type, mimeType, bytes }，不落 base64。
 * @author xxl-ai-desk 2026-12-23
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpRuntimeConfig } from '@modules/plugin/mcp/shared'
import { translate } from '@modules/common/shared/i18n'

const mcpMock = vi.hoisted(() => ({
  getMcpConnection: vi.fn(),
  callMcpTool: vi.fn(),
  loadPiMcp: vi.fn()
}))

vi.mock('@modules/plugin/mcp/worker', () => ({
  ASSEMBLY_CONNECT_TIMEOUT: 5000,
  getMcpConnection: mcpMock.getMcpConnection,
  callMcpTool: mcpMock.callMcpTool,
  loadPiMcp: mcpMock.loadPiMcp
}))

import {
  MAX_TOOL_NAME_LENGTH,
  buildToolName,
  slugify,
  uniqueToolName
} from '@modules/harness/worker/mcp/naming'
import { createMcpTools } from '@modules/harness/worker/mcp/convert'

function serverConfig(id: number, name: string): McpRuntimeConfig {
  return {
    id,
    name,
    transport: 'streamable-http',
    command: '',
    args: [],
    env: {},
    url: `http://localhost:809${id}/mcp`,
    headers: {}
  }
}

describe('harness/worker/mcp/naming', () => {
  it('slugify 归一字符、去首尾下划线，全非法字符回退 mcp', () => {
    expect(slugify('My Server!!')).toBe('my_server')
    expect(slugify('___')).toBe('mcp')
    expect(slugify('计算器')).toBe('mcp')
    expect(slugify('a-b_1')).toBe('a-b_1')
  })

  it('buildToolName 与 uniqueToolName 严守 64 字符上限并保留冲突后缀', () => {
    const longName = buildToolName('server-'.repeat(10), 'tool-'.repeat(10))
    expect(longName.length).toBe(MAX_TOOL_NAME_LENGTH)
    expect(longName.startsWith('mcp_')).toBe(true)

    const used = new Set([longName])
    const second = uniqueToolName(longName, used)
    expect(second.length).toBe(MAX_TOOL_NAME_LENGTH)
    expect(second.endsWith('_2')).toBe(true)

    used.add(second)
    expect(uniqueToolName(longName, used).endsWith('_3')).toBe(true)
  })
})

describe('harness/worker/mcp/convert', () => {
  beforeEach(() => {
    mcpMock.loadPiMcp.mockResolvedValue({
      toLlmContent: (result: { content?: unknown[] }) => result.content ?? []
    })
  })

  it('空服务直接返回空数组；单服务失败跳过不影响其他服务，同名工具按配置顺序稳定编号', async () => {
    expect(
      await createMcpTools({
        servers: [],
        resourcePermission: 'workspace-write',
        language: 'zh',
        runtimePath: ''
      })
    ).toEqual([])

    const s1 = serverConfig(1, 'Alpha')
    const sBad = serverConfig(2, 'Broken')
    const s2 = serverConfig(3, 'Alpha')

    mcpMock.getMcpConnection.mockImplementation(async (server: McpRuntimeConfig) => {
      if (server.id === 2) {
        throw new Error('ECONNREFUSED')
      }
      return {
        tools: [
          {
            name: 'ping',
            title: 'Ping',
            description: 'check',
            inputSchema: { type: 'object' }
          }
        ]
      }
    })

    const tools = await createMcpTools({
      servers: [s1, sBad, s2],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: ''
    })

    expect(tools.map((t) => t.name)).toEqual(['mcp_alpha_ping', 'mcp_alpha_ping_2'])
    expect(tools[0].parameters).toEqual({ type: 'object', properties: {} })
  })

  it('read-only 仅暴露 readOnlyHint=true 工具；isAborted 为真提前停止装配', async () => {
    const s1 = serverConfig(1, 'Docs')
    const s2 = serverConfig(2, 'Second')
    mcpMock.getMcpConnection.mockResolvedValue({
      tools: [
        { name: 'read_doc', annotations: { readOnlyHint: true }, inputSchema: {} },
        { name: 'delete_doc', annotations: { readOnlyHint: false }, inputSchema: {} }
      ]
    })

    const ro = await createMcpTools({
      servers: [s1],
      resourcePermission: 'read-only',
      language: 'zh',
      runtimePath: ''
    })
    expect(ro.map((t) => t.name)).toEqual(['mcp_docs_read_doc'])

    const aborted = await createMcpTools({
      servers: [s1, s2],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: '',
      isAborted: () => true
    })
    expect(aborted).toEqual([])
  })

  it('execute 透传 isError、压缩图片 details 并区分正常失败与用户终止文案', async () => {
    const s1 = serverConfig(1, 'ImgSrv')
    mcpMock.getMcpConnection.mockResolvedValue({
      tools: [{ name: 'render', title: 'Render', inputSchema: {} }]
    })
    const [tool] = await createMcpTools({
      servers: [s1],
      resourcePermission: 'workspace-write',
      language: 'zh',
      runtimePath: ''
    })

    /* 正常返回含图片块：details 不存 base64 原文，仅存字节估算 */
    mcpMock.callMcpTool.mockResolvedValueOnce({
      isError: true,
      content: [{ type: 'image', mimeType: 'image/png', data: 'QUJDREVGR0g=' }],
      structuredContent: { ok: false }
    })
    const okRes = await tool.execute('m1', {})
    expect((okRes as { isError?: boolean }).isError).toBe(true)
    expect(okRes.details).toMatchObject({
      source: 'mcp',
      server: 'ImgSrv',
      tool: 'render',
      title: 'Render',
      isError: true,
      content: [{ type: 'image', mimeType: 'image/png', bytes: 9 }]
    })

    /* 调用抛错（未中止） */
    mcpMock.callMcpTool.mockRejectedValueOnce(new Error('timeout'))
    const failRes = await tool.execute('m2', {})
    expect((failRes.content[0] as { text: string }).text).toBe(
      translate('zh', 'runtime.tool.mcpFailed', ['ImgSrv', 'render', 'timeout'])
    )

    /* 调用抛错（已中止） */
    const controller = new AbortController()
    controller.abort()
    mcpMock.callMcpTool.mockRejectedValueOnce(new Error('aborted'))
    const abortRes = await tool.execute('m3', {}, controller.signal)
    expect((abortRes.content[0] as { text: string }).text).toBe(
      translate('zh', 'runtime.tool.mcpAborted', ['ImgSrv', 'render'])
    )
  })
})
