/*
 * plugin/mcp/main 与 plugin/mcp/worker 单元测试：
 *   - service.ts：CRUD、自然排序、密钥加密落库/解密读取、health 变更重置、草稿 buildRuntimeConfig；
 *   - client.ts：指纹缓存复用/变更重建、并发 inflight 握手去重、失败冷却期、stderr 压缩、testMcpServer、callTool 透传；
 *   - 已锁定缺陷：
 *     - DEFECT-P04（P2）：service.ts#buildRuntimeConfig 未校验远程 URL 必须为 http/https scheme。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  connectImpl: vi.fn(),
  listToolsImpl: vi.fn(),
  callToolImpl: vi.fn(),
  closeImpl: vi.fn(),
  instances: [] as Array<{ close: ReturnType<typeof vi.fn>; options: unknown }>,
  lastStdioOpts: null as Record<string, unknown> | null,
  lastHttpOpts: null as Record<string, unknown> | null
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@earendil-works/pi-mcp', () => {
  class MockStdioTransport {
    opts: Record<string, unknown>
    constructor(opts: Record<string, unknown>) {
      this.opts = opts
      state.lastStdioOpts = opts
    }
  }
  class MockStreamableHttpTransport {
    opts: Record<string, unknown>
    constructor(opts: Record<string, unknown>) {
      this.opts = opts
      state.lastHttpOpts = opts
    }
  }
  class MockMcpClient {
    options: unknown
    serverInfo = { name: 'MockMCP', version: '1.0.0' }
    protocolVersion = '2025-03-26'
    instructions = 'hello'
    close: ReturnType<typeof vi.fn>
    constructor(options: unknown) {
      this.options = options
      this.close = vi.fn(() => Promise.resolve(state.closeImpl()))
      state.instances.push(this)
    }
    connect(transport: unknown) {
      return state.connectImpl(transport, this)
    }
    listTools(opts: unknown) {
      return state.listToolsImpl(opts, this)
    }
    callTool(name: string, args: Record<string, unknown>, opts: unknown) {
      return state.callToolImpl(name, args, opts)
    }
  }
  return {
    StdioTransport: MockStdioTransport,
    StreamableHttpTransport: MockStreamableHttpTransport,
    McpClient: MockMcpClient
  }
})

import { initDatabase, getDb } from '@modules/common/main/db'
import { MCP_DDL } from '@modules/plugin/mcp/main/ddl'
import { mcpTable } from '@modules/plugin/mcp/main/schema'
import {
  buildRuntimeConfig,
  deleteMcp,
  getMcp,
  listMcpRuntimeConfigs,
  listMcps,
  saveMcp,
  saveMcpHealth
} from '@modules/plugin/mcp/main/service'
import {
  callMcpTool,
  closeAllMcpClients,
  getMcpConnection,
  setMcpLanguage,
  testMcpServer
} from '@modules/plugin/mcp/worker/client'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('plugin/mcp（配置服务与 Worker 客户端）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-mcp-test-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.instances = []
    state.lastStdioOpts = null
    state.lastHttpOpts = null
    state.connectImpl.mockReset().mockResolvedValue(undefined)
    state.listToolsImpl.mockReset().mockResolvedValue([
      { name: 'ping', title: 'Ping', description: 'ping tool', annotations: { readOnlyHint: true } }
    ])
    state.callToolImpl.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'pong' }] })
    state.closeImpl.mockReset().mockResolvedValue(undefined)
    setMcpLanguage('zh')
    initDatabase(MCP_DDL)
  })

  afterEach(async () => {
    await closeAllMcpClients()
    workspace.cleanup()
  })

  it('service：CRUD、自然排序、密钥加密落库、health 随配置变更重置与草稿构建', () => {
    expect(() => saveMcp({ name: '', type: 'remote', url: 'https://a.com' })).toThrow()
    expect(() => saveMcp({ name: 'bad-url', type: 'remote', url: 'ftp://a.com' })).toThrow()
    expect(() => saveMcp({ name: 'no-cmd', type: 'local', command: '' })).toThrow()

    const s10 = saveMcp({
      name: 'Server 10',
      type: 'remote',
      url: 'https://mcp.example.com/v1',
      headers: { Authorization: 'Bearer super-secret' }
    })
    const s2 = saveMcp({
      name: 'Server 2',
      type: 'local',
      command: 'npx',
      args: ['-y', 'demo-mcp'],
      env: { API_TOKEN: 'tok-123' }
    })
    expect(listMcps().map((item) => item.name)).toEqual(['Server 2', 'Server 10'])

    /* 原始表中 headers / env 不应包含明文 */
    const rawRows = getDb().select().from(mcpTable).all()
    const rawRemote = rawRows.find((r) => r.id === s10.id)!
    const rawLocal = rawRows.find((r) => r.id === s2.id)!
    expect(rawRemote.headers).not.toContain('super-secret')
    expect(rawRemote.config).not.toContain('super-secret')
    expect(rawLocal.env).not.toContain('tok-123')
    expect(getMcp(s10.id)?.headers.Authorization).toBe('Bearer super-secret')
    expect(getMcp(s2.id)?.env.API_TOKEN).toBe('tok-123')

    /* 配置未变保留 health；变更 URL 后清空 health */
    saveMcpHealth(s10.id, { ok: true, message: 'ok', toolCount: 1, elapsedMs: 12, checkTime: '2026-12-01' })
    expect(saveMcp({ id: s10.id, remark: '仅改备注' }).health?.ok).toBe(true)
    expect(saveMcp({ id: s10.id, url: 'https://mcp.example.com/v2' }).health).toBeNull()

    /* 运行时配置与草稿合并 */
    expect(listMcpRuntimeConfigs()).toHaveLength(2)
    expect(buildRuntimeConfig({ id: s10.id, url: 'https://override.example.com' })).toMatchObject({
      transport: 'streamable-http',
      url: 'https://override.example.com',
      headers: { Authorization: 'Bearer super-secret' }
    })

    deleteMcp(s2.id)
    expect(getMcp(s2.id)).toBeNull()
  })

  /*
   * DEFECT-P04（P2）：src/modules/plugin/mcp/main/service.ts#L304-L338
   * 实际缺陷：buildRuntimeConfig 对未保存草稿测试连接时仅校验 url 非空，未校验必须为
   * http/https scheme，导致 ftp:// 等非法地址能穿过配置层进入客户端 new URL(...) 报错。
   */
  it.fails('buildRuntimeConfig 应拒绝非 http/https 协议的远程 URL（DEFECT-P04）', () => {
    expect(() =>
      buildRuntimeConfig({ name: 'bad-draft', type: 'remote', url: 'ftp://example.com/mcp' })
    ).toThrow()
  })

  it('client：指纹复用/重建、并发 inflight 去重、失败冷却、stderr 压缩、testMcpServer 与 callTool', async () => {
    const server = {
      id: 1,
      name: 'demo',
      transport: 'stdio' as const,
      command: 'npx',
      args: ['-y', 'demo'],
      env: { FOO: 'bar' },
      cwd: workspace.dir
    }

    /* 并发握手仅建立一次连接 */
    const [a, b] = await Promise.all([getMcpConnection(server), getMcpConnection(server)])
    expect(state.connectImpl).toHaveBeenCalledTimes(1)
    expect(a.client).toBe(b.client)

    /* 指纹命中复用 */
    await getMcpConnection(server)
    expect(state.connectImpl).toHaveBeenCalledTimes(1)

    /* 指纹变更关闭旧连接并重建 */
    const changed = { ...server, args: ['-y', 'demo-v2'] }
    await getMcpConnection(changed)
    expect(state.connectImpl).toHaveBeenCalledTimes(2)
    expect(state.instances[0].close).toHaveBeenCalledTimes(1)

    /* callMcpTool 透传 signal */
    const ac = new AbortController()
    await callMcpTool(changed, 'ping', { x: 1 }, ac.signal)
    expect(state.callToolImpl).toHaveBeenCalledWith(
      'ping',
      { x: 1 },
      expect.objectContaining({ signal: ac.signal })
    )

    /* 连接失败记录冷却 + 压缩 ANSI/下载进度 stderr */
    const failing = { ...server, id: 2, command: 'bad-cmd' }
    state.connectImpl.mockImplementationOnce(async () => {
      const onStderr = state.lastStdioOpts?.onStderr as ((chunk: string) => void) | undefined
      onStderr?.('\u001b[32mDownloading pkg@1.0\u001b[0m\r\nreal boom error\nreal boom error\n')
      throw new Error('connect timed out after 30000ms')
    })
    await expect(getMcpConnection(failing)).rejects.toThrow(/real boom error/)
    const callsBeforeCooldown = state.connectImpl.mock.calls.length
    await expect(getMcpConnection(failing)).rejects.toThrow(/冷却|跳过|秒/)
    expect(state.connectImpl).toHaveBeenCalledTimes(callsBeforeCooldown)

    /* testMcpServer 临时连接不进缓存且 finally 关闭 */
    const tempResult = await testMcpServer({ ...server, id: 99 }, '/custom/bin')
    expect(tempResult.ok).toBe(true)
    expect(tempResult.toolCount).toBe(1)
    expect(state.instances.at(-1)?.close).toHaveBeenCalledTimes(1)
  })
})
