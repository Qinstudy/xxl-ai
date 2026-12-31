/*
 * 平台运行环境、打开方式、启动提示、社区发现编排与 HTTP 超时单测：
 *   - 覆盖 envService / openWithService / startupNotice / http / skill+mcp discover；
 *   - 以 it.fails() 锁定 DEFECT-PF01（P1）、DEFECT-PF02（P3）、DEFECT-P06（P2）。
 * @author xxl-ai-desk 2026-12-24
 */

import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { delimiter, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMainLanguage } from '@modules/common/main/i18n'
import { createTempDir } from '../../../helpers/tempDir'

const mocks = vi.hoisted(() => ({
  runtimeDir: '',
  logDir: '',
  settings: {
    runtimeNodeMode: 'builtin' as 'builtin' | 'custom',
    runtimeNodePath: '',
    runtimePythonPath: ''
  },
  showMessageBox: vi.fn(async (..._args: unknown[]) => ({ response: 0 })),
  openPath: vi.fn(async (..._args: unknown[]) => ''),
  /* skills.sh adapter */
  searchSkillsSh: vi.fn(),
  listLeaderboardSkillsSh: vi.fn(),
  detailSkillSh: vi.fn(),
  /* local skill service & install */
  listSkills: vi.fn(() => []),
  listInstalledSourceIds: vi.fn(() => new Set<string>()),
  findSkillBySourceId: vi.fn((..._args: unknown[]) => null as unknown),
  installFromGithub: vi.fn(),
  /* mcp.so adapter */
  listMcpSoCategories: vi.fn(),
  searchMcpSo: vi.fn(),
  browseMcpSo: vi.fn(),
  browseCategoryMcpSo: vi.fn(),
  detailMcpSo: vi.fn()
}))

vi.mock('electron', () => ({
  dialog: { showMessageBox: (...args: unknown[]) => mocks.showMessageBox(...args) },
  shell: { openPath: (...args: unknown[]) => mocks.openPath(...args) },
  app: { getPath: () => mocks.runtimeDir }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getRuntimeDir: () => mocks.runtimeDir,
  getLogDir: () => mocks.logDir
}))

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => mocks.settings
}))

vi.mock('@modules/plugin/skill/main/community/skillsShAdapter', () => ({
  searchSkillsSh: (...args: unknown[]) => mocks.searchSkillsSh(...args),
  listLeaderboardSkillsSh: (...args: unknown[]) => mocks.listLeaderboardSkillsSh(...args),
  detailSkillSh: (...args: unknown[]) => mocks.detailSkillSh(...args),
  isInstallableSource: (source: string) => source.includes('/')
}))

vi.mock('@modules/plugin/skill/main/service', () => ({
  listSkills: () => mocks.listSkills(),
  listInstalledSourceIds: () => mocks.listInstalledSourceIds(),
  findSkillBySourceId: (...args: unknown[]) => mocks.findSkillBySourceId(...args)
}))

vi.mock('@modules/plugin/skill/main/install', () => ({
  installFromGithub: (...args: unknown[]) => mocks.installFromGithub(...args)
}))

vi.mock('@modules/plugin/mcp/main/community/mcpSoAdapter', () => ({
  listMcpSoCategories: () => mocks.listMcpSoCategories(),
  searchMcpSo: (...args: unknown[]) => mocks.searchMcpSo(...args),
  browseMcpSo: (...args: unknown[]) => mocks.browseMcpSo(...args),
  browseCategoryMcpSo: (...args: unknown[]) => mocks.browseCategoryMcpSo(...args),
  detailMcpSo: (...args: unknown[]) => mocks.detailMcpSo(...args)
}))

import {
  buildMcpRuntimePath,
  buildRuntimePath,
  detectExecutable,
  ensureBuiltinNodeShim,
  getRuntimeBinDir,
  runtimePathPrefix
} from '@modules/platform/main/envService'
import { listOpenWithApps, openWith } from '@modules/platform/main/openWithService'
import { showDatabaseRecoveryNotice, showStartupFailure } from '@modules/platform/main/startupNotice'
import { isTimeoutError, requestWithTimeout } from '@modules/common/main/utils/http'
import {
  discoverSkillDetail,
  discoverSkills,
  installDiscoveredSkill
} from '@modules/plugin/skill/main/discover'
import {
  discoverMcp,
  discoverMcpDetail,
  listMcpCategories
} from '@modules/plugin/mcp/main/discover'

let temp: ReturnType<typeof createTempDir>
let origPath: string | undefined
const origFetch = globalThis.fetch

beforeEach(() => {
  temp = createTempDir('desk-platform-')
  mocks.runtimeDir = join(temp.dir, 'runtime')
  mocks.logDir = join(temp.dir, 'logs')
  mocks.settings.runtimeNodeMode = 'builtin'
  mocks.settings.runtimeNodePath = ''
  mocks.settings.runtimePythonPath = ''
  origPath = process.env.PATH
  mocks.showMessageBox.mockClear()
  mocks.openPath.mockClear()
  mocks.searchSkillsSh.mockReset()
  mocks.listLeaderboardSkillsSh.mockReset()
  mocks.detailSkillSh.mockReset()
  mocks.listSkills.mockClear()
  mocks.listInstalledSourceIds.mockReset()
  mocks.listInstalledSourceIds.mockReturnValue(new Set<string>())
  mocks.findSkillBySourceId.mockReset()
  mocks.findSkillBySourceId.mockReturnValue(null)
  mocks.installFromGithub.mockReset()
  mocks.listMcpSoCategories.mockReset()
  mocks.searchMcpSo.mockReset()
  mocks.browseMcpSo.mockReset()
  mocks.browseCategoryMcpSo.mockReset()
  mocks.detailMcpSo.mockReset()
  setMainLanguage('zh')
})

afterEach(() => {
  process.env.PATH = origPath
  globalThis.fetch = origFetch
  setMainLanguage('zh')
  temp.cleanup()
})

describe('platform/main/envService', () => {
  it('ensureBuiltinNodeShim 内容不变不重写，PATH 前缀优先自定义目录，MCP 优先系统 Node', () => {
    const binDir = ensureBuiltinNodeShim()
    expect(binDir).toBe(getRuntimeBinDir())
    const shim = join(binDir, process.platform === 'win32' ? 'node.cmd' : 'node')
    expect(existsSync(shim)).toBe(true)
    const firstMtime = statSync(shim).mtimeMs
    ensureBuiltinNodeShim()
    expect(statSync(shim).mtimeMs).toBe(firstMtime)

    /* 自定义模式但路径为空 → 回退内置 shim */
    mocks.settings.runtimeNodeMode = 'custom'
    mocks.settings.runtimeNodePath = ''
    expect(runtimePathPrefix()[0]).toBe(binDir)

    /* 自定义 Node + Python 目录前置且去重 */
    const customNodeDir = join(temp.dir, 'custom-node')
    const customPyDir = join(temp.dir, 'custom-py')
    mkdirSync(customNodeDir, { recursive: true })
    mkdirSync(customPyDir, { recursive: true })
    mocks.settings.runtimeNodePath = join(customNodeDir, 'node.exe')
    mocks.settings.runtimePythonPath = join(customPyDir, 'python.exe')
    const built = buildRuntimePath(`${customNodeDir}${delimiter}/other`)
    expect(built.split(delimiter)[0]).toBe(customNodeDir)
    expect(built.split(delimiter)[1]).toBe(customPyDir)

    /* MCP 专用 PATH：存在系统 node 时排除内置 shim，否则回退含 shim */
    const sysNodeDir = join(temp.dir, 'sys-node')
    mkdirSync(sysNodeDir, { recursive: true })
    writeFileSync(join(sysNodeDir, process.platform === 'win32' ? 'node.exe' : 'node'), '', 'utf-8')
    mocks.settings.runtimeNodeMode = 'builtin'
    mocks.settings.runtimeNodePath = ''
    mocks.settings.runtimePythonPath = ''
    expect(buildMcpRuntimePath(sysNodeDir)).not.toContain(binDir)
    expect(buildMcpRuntimePath(join(temp.dir, 'empty-path'))).toContain(binDir)
  })

  /*
   * DEFECT-PF01（P1）：src/modules/platform/main/envService.ts#L215-L221
   * 实际缺陷：execVersion 只要 stdout + stderr 非空即 resolve，完全忽略 execFile 的非空 error；
   * 传入不存在的可执行路径时，Windows cmd 输出错误文本到 stderr，detectExecutable 误报 ok: true。
   */
  it.fails('DEFECT-PF01：detectExecutable 传入不存在路径时应返回 ok: false', async () => {
    const missing = join(temp.dir, 'no-such-bin', 'fake-node.exe')
    const result = await detectExecutable({ kind: 'node', path: missing })
    expect(result.ok).toBe(false)
  })

  /*
   * DEFECT-PF02（P3）：src/modules/platform/main/envService.ts#L255
   * 实际缺陷：英文模式下未检测到 Python 时返回硬编码中文提示。
   */
  it.fails('DEFECT-PF02：英文模式下未检测到 Python 时不应返回硬编码中文', async () => {
    setMainLanguage('en')
    process.env.PATH = ''
    const result = await detectExecutable({ kind: 'python' })
    expect(result.ok).toBe(false)
    expect(result.message).not.toMatch(/[\u4e00-\u9fa5]/)
  })
})

describe('openWithService、startupNotice 与 common/main/utils/http', () => {
  it('Windows 返回空打开方式清单并回退 shell.openPath；启动弹窗覆盖恢复与失败分支', async () => {
    if (process.platform !== 'darwin') {
      expect(listOpenWithApps()).toEqual([])
    }
    await openWith('', '/tmp/demo.txt')
    expect(mocks.openPath).toHaveBeenCalledWith('/tmp/demo.txt')

    await showDatabaseRecoveryNotice({
      recovered: true,
      reason: 'incompatible',
      backupFile: '/tmp/bak.db',
      detail: 'missing col'
    })
    await showDatabaseRecoveryNotice({
      recovered: true,
      reason: 'broken',
      detail: 'corrupt'
    })
    await showStartupFailure(new Error('boot boom'))
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(3)
    expect(mocks.showMessageBox).toHaveBeenNthCalledWith(1, expect.objectContaining({ type: 'warning' }))
    expect(mocks.showMessageBox).toHaveBeenNthCalledWith(3, expect.objectContaining({ type: 'error' }))
  })

  it('requestWithTimeout 注入 USER_AGENT 并在超时触发 AbortError', async () => {
    vi.useFakeTimers()
    globalThis.fetch = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
    ) as typeof fetch

    const promise = requestWithTimeout('https://example.test/api', { timeout: 100 })
    const assertion = promise.catch((err) => err)
    vi.advanceTimersByTime(120)
    const err = await assertion
    expect(isTimeoutError(err)).toBe(true)
    vi.useRealTimers()
  })
})

describe('skill/main/discover 与 mcp/main/discover 编排缓存', () => {
  it('skill 发现支持搜索/榜单排名/详情缓存，安装校验来源格式并跳过已安装', async () => {
    mocks.listInstalledSourceIds.mockReturnValue(new Set(['org/repo/installed']))
    mocks.listLeaderboardSkillsSh.mockResolvedValue({
      items: [{ id: 'org/repo/installed', source: 'org/repo', name: 'installed', installs: 10 }],
      total: 300,
      hasMore: true
    })
    const board = await discoverSkills({ keyword: '', board: 'trending', page: 1 })
    expect(board.items[0]).toMatchObject({ rank: 201, installable: true, installed: true })
    /* 命中 TTL 缓存 */
    await discoverSkills({ keyword: '', board: 'trending', page: 1 })
    expect(mocks.listLeaderboardSkillsSh).toHaveBeenCalledTimes(1)

    mocks.searchSkillsSh.mockResolvedValue({ items: [], total: 0, hasMore: false })
    await discoverSkills({ keyword: '  unique-skill-kw  ', limit: 999 })
    expect(mocks.searchSkillsSh).toHaveBeenCalledWith('unique-skill-kw', 100)

    mocks.detailSkillSh.mockResolvedValue('detail text')
    expect(await discoverSkillDetail('org/repo/unique-s')).toEqual({
      id: 'org/repo/unique-s',
      description: 'detail text'
    })
    await discoverSkillDetail('org/repo/unique-s')
    expect(mocks.detailSkillSh).toHaveBeenCalledTimes(1)

    mocks.findSkillBySourceId.mockReturnValueOnce({ id: 9, name: 'already' })
    expect(await installDiscoveredSkill('org/repo/already')).toEqual({ id: 9, name: 'already' })
    expect(mocks.installFromGithub).not.toHaveBeenCalled()

    await expect(installDiscoveredSkill('bad-id')).rejects.toThrow()
    mocks.installFromGithub.mockResolvedValue({ id: 10, name: 'ok' })
    await installDiscoveredSkill('org/repo/ok')
    expect(mocks.installFromGithub).toHaveBeenCalledWith(
      expect.objectContaining({ repo: 'org/repo', skillId: 'ok', origin: 'skillssh' })
    )
  })

  /*
   * DEFECT-P06：src/modules/plugin/skill/main/discover.ts#L101-L106
   * 实际缺陷：parseSourceId 正则 /^[\w.-]+$/ 允许 '..' 路径段，
   * installDiscoveredSkill('owner/../evil') 未拦截并直接传递给 installFromGithub。
   */
  it.fails('DEFECT-P06：installDiscoveredSkill 应拒绝包含 .. 路径段的 sourceId', async () => {
    await expect(installDiscoveredSkill('owner/../evil')).rejects.toThrow()
  })

  it('mcp 发现支持分类/搜索/浏览/详情缓存并标记 cached: true', async () => {
    mocks.listMcpSoCategories.mockResolvedValue([{ slug: 'db', label: 'DB' }])
    expect(await listMcpCategories()).toEqual([{ slug: 'db', label: 'DB' }])
    await listMcpCategories()
    expect(mocks.listMcpSoCategories).toHaveBeenCalledTimes(1)

    mocks.browseCategoryMcpSo.mockResolvedValue({ items: [], page: 1, hasMore: false })
    const first = await discoverMcp({
      keyword: '',
      category: 'db',
      sort: 'invalid' as 'star',
      page: 0
    })
    const second = await discoverMcp({ keyword: '', category: 'db', sort: 'star', page: 1 })
    expect(mocks.browseCategoryMcpSo).toHaveBeenCalledWith('db', 1, 'star')
    expect(first.cached).toBeUndefined()
    expect(second.cached).toBe(true)

    mocks.searchMcpSo.mockResolvedValue({ items: [], page: 2, hasMore: false })
    await discoverMcp({ keyword: 'uniq-mcp-kw', page: 2 })
    expect(mocks.searchMcpSo).toHaveBeenCalledWith('uniq-mcp-kw', 2)

    mocks.browseMcpSo.mockResolvedValue({ items: [], page: 20, hasMore: false })
    await discoverMcp({ keyword: '', page: 99, sort: 'latest' })
    expect(mocks.browseMcpSo).toHaveBeenCalledWith(20, 'latest')

    mocks.detailMcpSo.mockResolvedValue({ slug: 'uniq-slug', title: 'Demo' })
    expect(await discoverMcpDetail('uniq-slug')).toEqual({ slug: 'uniq-slug', title: 'Demo' })
    await discoverMcpDetail('uniq-slug')
    expect(mocks.detailMcpSo).toHaveBeenCalledTimes(1)
  })
})
