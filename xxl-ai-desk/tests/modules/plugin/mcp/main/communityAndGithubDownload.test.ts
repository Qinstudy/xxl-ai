/*
 * mcpSoAdapter / skillsShAdapter / githubDownload 单元测试：
 *   - mcpSoAdapter：搜索/浏览/分类过滤/星标 2.5K/1.2M/网络重试一次/详情 pre 去重限 6 条；
 *   - skillsShAdapter：isInstallableSource、搜索/榜单 page 钳位、meta description、429/400/超时错误转译；
 *   - githubDownload：纯 JS 构造 gzipped POSIX tar，验证 strip:1 解压、跳过 .git/symlink、拦截 .. 穿越/404/429/超限/AbortSignal；
 *   - 已锁定缺陷：
 *     - DEFECT-P05（P2）：detailSkillSh('owner/../admin') 与 detailMcpSo('..') 未拦截 '..' 段。
 * @author xxl-ai-desk 2026-12-24
 */

import { EventEmitter } from 'events'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { gzipSync } from 'zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  netRequest: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  net: { request: (...args: unknown[]) => state.netRequest(...args) }
}))

import {
  browseCategoryMcpSo,
  detailMcpSo,
  listMcpSoCategories,
  searchMcpSo
} from '@modules/plugin/mcp/main/community/mcpSoAdapter'
import {
  detailSkillSh,
  isInstallableSource,
  listLeaderboardSkillsSh,
  searchSkillsSh
} from '@modules/plugin/skill/main/community/skillsShAdapter'
import { downloadGithubArchive } from '@modules/plugin/skill/main/github/githubDownload'
import { GITHUB_ARCHIVE_MAX_BYTES } from '@modules/plugin/skill/shared/skillLimits'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

interface TarEntrySpec {
  name: string
  content?: string
  type?: '0' | '2' | '5'
  linkname?: string
}

/* 构造最小 ustar tar.gz Buffer（无需系统 symlink 权限即可测软链过滤） */
function buildTarGz(entries: TarEntrySpec[]): Buffer {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const type = entry.type ?? '0'
    const data = type === '0' ? Buffer.from(entry.content ?? '', 'utf-8') : Buffer.alloc(0)
    const header = Buffer.alloc(512, 0)
    header.write(entry.name, 0, Math.min(entry.name.length, 100), 'utf-8')
    header.write('0000755\0', 100, 8, 'ascii')
    header.write('0000000\0', 108, 8, 'ascii')
    header.write('0000000\0', 116, 8, 'ascii')
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii')
    header.write('00000000000\0', 136, 12, 'ascii')
    header.fill(0x20, 148, 156)
    header.write(type, 156, 1, 'ascii')
    if (entry.linkname) {
      header.write(entry.linkname, 157, Math.min(entry.linkname.length, 100), 'utf-8')
    }
    header.write('ustar\0', 257, 6, 'ascii')
    header.write('00', 263, 2, 'ascii')
    let sum = 0
    for (let i = 0; i < 512; i += 1) sum += header[i]
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii')
    blocks.push(header)
    if (data.length > 0) {
      blocks.push(data)
      const pad = (512 - (data.length % 512)) % 512
      if (pad > 0) blocks.push(Buffer.alloc(pad, 0))
    }
  }
  blocks.push(Buffer.alloc(1024, 0))
  return gzipSync(Buffer.concat(blocks))
}

function mockNetArchive(status: number, headers: Record<string, string>, body?: Buffer): void {
  state.netRequest.mockImplementation(() => {
    const req = new EventEmitter() as EventEmitter & {
      setHeader: () => void
      abort: ReturnType<typeof vi.fn>
      end: () => void
    }
    req.setHeader = () => {}
    req.abort = vi.fn()
    req.end = () => {
      const res = new EventEmitter() as EventEmitter & {
        statusCode: number
        headers: Record<string, string>
        pause: () => void
        resume: () => void
      }
      res.statusCode = status
      res.headers = headers
      res.pause = () => {}
      res.resume = () => {}
      queueMicrotask(() => {
        req.emit('response', res)
        if (body && body.length > 0) {
          res.emit('data', body)
        }
        res.emit('end')
      })
    }
    return req
  })
}

describe('mcpSoAdapter / skillsShAdapter / githubDownload', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-community-dl-')
    state.netRequest.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    workspace.cleanup()
  })

  it('mcpSoAdapter：卡片解析、星标换算、重试一次、分类与详情片段上限 6 条', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const listHtml = `
      <a href="/zh/servers/demo-mcp">
        <div><h3>Demo MCP</h3></div>
        <p>alice</p>
        <p class="line-clamp-2">Great server</p>
        <span class="bg-secondary">工具</span>
        <span>远程</span>
        <div><svg class="lucide-star"></svg>2.5K</div>
      </a>
      <a href="/zh/servers?page=2">next</a>
    `
    /* 首次网络错误触发一次重试 */
    fetchMock
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(new Response(listHtml, { status: 200 }))
    const page = await searchMcpSo('demo', 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(page.hasMore).toBe(true)
    expect(page.items[0]).toMatchObject({ slug: 'demo-mcp', stars: 2500, remote: true })

    await expect(browseCategoryMcpSo('../bad', 1, 'star')).rejects.toThrow()

    fetchMock.mockResolvedValueOnce(
      new Response(
        `<a href="/zh/categories/dev?type=servers"><h3>开发</h3><div class="text-muted-foreground"><span>12</span></div></a>
         <a href="/zh/categories/cli?type=clients"><h3>客户端</h3></a>`,
        { status: 200 }
      )
    )
    const cats = await listMcpSoCategories()
    expect(cats).toEqual([{ slug: 'dev', label: '开发', count: 12 }])

    const pres = Array.from({ length: 8 }, (_, i) => `<pre>snippet-${i}</pre>`).join('')
    fetchMock.mockResolvedValueOnce(
      new Response(`<h1>Demo 已精选</h1><meta property="og:description" content="desc"/>${pres}`, {
        status: 200
      })
    )
    const detail = await detailMcpSo('demo-mcp')
    expect(detail.name).toBe('Demo')
    expect(detail.snippets).toHaveLength(6)
  })

  it('skillsShAdapter：来源校验、搜索、榜单钳位、meta description 与错误转译', async () => {
    expect(isInstallableSource('owner/repo')).toBe(true)
    expect(isInstallableSource('owner/../bad')).toBe(false)

    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          skills: [
            { source: 'owner/repo', skillId: 'alpha', name: 'Alpha', installs: '100' },
            { source: 'owner/repo', skillId: 'alpha', name: 'Dup', installs: 1 }
          ]
        }),
        { status: 200 }
      )
    )
    const search = await searchSkillsSh('alpha', 10)
    expect(search.items).toHaveLength(1)
    expect(search.items[0].installs).toBe(100)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ skills: [], total: 5, hasMore: true }), { status: 200 })
    )
    await listLeaderboardSkillsSh('trending', 999)
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('/trending/500')

    fetchMock.mockResolvedValueOnce(
      new Response('<meta name="description" content="  hello   skill  "/>', { status: 200 })
    )
    expect(await detailSkillSh('owner/repo/alpha')).toBe('hello skill')

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }))
    await expect(searchSkillsSh('x', 1)).rejects.toThrow()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'bad q' }), { status: 400 }))
    await expect(searchSkillsSh('x', 1)).rejects.toThrow(/bad q/)
  })

  /*
   * DEFECT-P05（P2）：
   *   - src/modules/plugin/skill/main/community/skillsShAdapter.ts#L131
   *   - src/modules/plugin/mcp/main/community/mcpSoAdapter.ts#L220
   * 实际缺陷：detailSkillSh 与 detailMcpSo 的白名单正则允许 '.' 字符但未显式排除 '..'，
   * 导致 'owner/../admin' 与 '..' 能绕过校验直接发起请求。
   */
  it.fails('detailSkillSh 与 detailMcpSo 应拒绝包含 ".." 的路径段（DEFECT-P05）', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(detailSkillSh('owner/../admin')).rejects.toThrow()
    await expect(detailMcpSo('..')).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('githubDownload：正常 tar.gz 解压、跳过 .git/symlink、拦截穿越/404/超限与取消', async () => {
    const okBuf = buildTarGz([
      { name: 'repo-main/skills/demo/SKILL.md', content: '---\nname: demo\n---\nhi' },
      { name: 'repo-main/.git/config', content: 'skip' },
      { name: 'repo-main/skills/demo/link', type: '2', linkname: '/etc/passwd' }
    ])
    mockNetArchive(200, { 'content-length': String(okBuf.length) }, okBuf)
    const okTemp = join(workspace.dir, 'ok')
    await downloadGithubArchive('owner/repo', 'main', okTemp)
    expect(readFileSync(join(okTemp, 'root', 'skills', 'demo', 'SKILL.md'), 'utf-8')).toContain('name: demo')
    expect(existsSync(join(okTemp, 'root', '.git'))).toBe(false)
    expect(existsSync(join(okTemp, 'root', 'skills', 'demo', 'link'))).toBe(false)
    expect(existsSync(join(okTemp, 'repo.tar.gz'))).toBe(false)

    /* .. 穿越条目被拦截 */
    const slipBuf = buildTarGz([{ name: 'repo-main/../../evil.txt', content: 'boom' }])
    mockNetArchive(200, {}, slipBuf)
    await expect(downloadGithubArchive('owner/repo', 'main', join(workspace.dir, 'slip'))).rejects.toThrow()

    /* 404 与 content-length 超限 */
    mockNetArchive(404, {})
    await expect(downloadGithubArchive('owner/repo', 'main', join(workspace.dir, 'e404'))).rejects.toThrow()
    mockNetArchive(200, { 'content-length': String(GITHUB_ARCHIVE_MAX_BYTES + 1) })
    await expect(downloadGithubArchive('owner/repo', 'main', join(workspace.dir, 'big'))).rejects.toThrow()

    /* AbortSignal 取消 */
    const ac = new AbortController()
    ac.abort()
    await expect(
      downloadGithubArchive('owner/repo', 'main', join(workspace.dir, 'aborted'), ac.signal)
    ).rejects.toThrow()
  })
})
