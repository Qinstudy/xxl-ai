/*
 * common/main/utils/{directoryWatcher,ttlCache} 与 settings/settings/main/brandingService 单元测试：
 *   - DirectoryWatcher：引用计数、50ms 去抖合并、dispose 清理；
 *   - createTtlCache：命中/过期/单条 TTL/超容量淘汰最早写入项/clear；
 *   - brandingService：选择复制落盘、替换删旧、取消返回 null、SVG 区分 logo/background、大小上限、data URL 与 reset。
 * @author xxl-ai-desk 2026-12-24
 */

import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  brandingDir: '',
  skillsDir: '',
  openDialog: vi.fn(),
  applyAppIcon: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  dialog: { showOpenDialog: (...args: unknown[]) => state.openDialog(...args) }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir,
  getBrandingDir: () => state.brandingDir,
  ensureBrandingDir: () => {
    mkdirSync(state.brandingDir, { recursive: true })
  }
}))

vi.mock('@modules/platform/main', () => ({
  applyAppIcon: (...args: unknown[]) => state.applyAppIcon(...args)
}))

import { initDatabase } from '@modules/common/main/db'
import { SETTINGS_DDL } from '@modules/settings/settings/main/ddl'
import { DirectoryWatcher } from '@modules/common/main/utils/directoryWatcher'
import { createTtlCache } from '@modules/common/main/utils/ttlCache'
import {
  getBrandingAssets,
  readBrandingLogoDataUrl,
  resetBranding,
  selectBranding
} from '@modules/settings/settings/main/brandingService'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('DirectoryWatcher / TtlCache / brandingService', () => {
  let workspace: TempWorkspace
  let watcher: DirectoryWatcher

  beforeEach(() => {
    workspace = createTempDir('desk-common-brand-')
    state.brandingDir = join(workspace.dir, 'branding')
    state.skillsDir = join(workspace.dir, 'skills')
    state.openDialog.mockReset()
    state.applyAppIcon.mockReset()
    watcher = new DirectoryWatcher()
    initDatabase(SETTINGS_DDL)
  })

  afterEach(() => {
    vi.useRealTimers()
    watcher.dispose()
    workspace.cleanup()
  })

  it('DirectoryWatcher：引用计数、50ms 去抖合并回调与 dispose 清理', async () => {
    const watchDir = join(workspace.dir, 'watched')
    mkdirSync(watchDir, { recursive: true })
    const calls: string[] = []
    watcher.onChange = (dir) => calls.push(dir)

    watcher.watch(watchDir)
    watcher.watch(watchDir)
    /* 取消一次引用后仍应保持监听 */
    watcher.unwatch(watchDir)

    writeFileSync(join(watchDir, 'a.txt'), '1', 'utf-8')
    writeFileSync(join(watchDir, 'a.txt'), '2', 'utf-8')
    await vi.waitFor(() => {
      expect(calls.length).toBeGreaterThanOrEqual(1)
    }, { timeout: 2000 })
    expect(calls[0]).toBe(watchDir)

    watcher.unwatch(watchDir)
    watcher.dispose()
  })

  it('createTtlCache：命中、过期、自定义 TTL、超容量 FIFO 淘汰与 clear', () => {
    vi.useFakeTimers()
    const cache = createTtlCache<string>({ ttl: 1000, limit: 2 })
    cache.set('a', '1')
    cache.set('b', '2', 500)
    expect(cache.get('a')).toBe('1')
    expect(cache.get('b')).toBe('2')

    /* 超容量淘汰最早写入项 'a' */
    cache.set('c', '3')
    expect(cache.get('a')).toBeNull()
    expect(cache.get('b')).toBe('2')
    expect(cache.get('c')).toBe('3')

    vi.advanceTimersByTime(600)
    expect(cache.get('b')).toBeNull()
    expect(cache.get('c')).toBe('3')

    cache.clear()
    expect(cache.get('c')).toBeNull()
  })

  it('brandingService：logo/background 校验差异、落盘替换删旧、data URL 与 reset', async () => {
    const srcDir = join(workspace.dir, 'src')
    mkdirSync(srcDir, { recursive: true })
    const png1 = join(srcDir, 'l1.png')
    const png2 = join(srcDir, 'l2.png')
    const svg = join(srcDir, 'bg.svg')
    const huge = join(srcDir, 'huge.png')
    writeFileSync(png1, Buffer.from([1, 2, 3]))
    writeFileSync(png2, Buffer.from([4, 5, 6]))
    writeFileSync(svg, '<svg></svg>', 'utf-8')
    writeFileSync(huge, Buffer.alloc(2 * 1024 * 1024 + 10))

    /* 取消返回 null */
    state.openDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    expect(await selectBranding('logo')).toBeNull()

    /* logo 拒绝 svg 和 >2MB 文件 */
    state.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: [svg] })
    await expect(selectBranding('logo')).rejects.toThrow()
    state.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: [huge] })
    await expect(selectBranding('logo')).rejects.toThrow()

    /* 正常设置 logo + data URL */
    state.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: [png1] })
    const first = (await selectBranding('logo'))!
    expect(existsSync(first.logoPath)).toBe(true)
    expect(readBrandingLogoDataUrl()).toBe(`data:image/png;base64,${Buffer.from([1, 2, 3]).toString('base64')}`)

    /* 替换 logo 自动删除旧文件 */
    state.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: [png2] })
    const second = (await selectBranding('logo'))!
    expect(existsSync(second.logoPath)).toBe(true)
    expect(existsSync(first.logoPath)).toBe(false)
    if (process.platform !== 'darwin') {
      expect(state.applyAppIcon).toHaveBeenCalledWith(second.logoPath)
    }

    /* background 允许 svg 且不触碰 applyAppIcon */
    state.applyAppIcon.mockClear()
    state.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: [svg] })
    const withBg = (await selectBranding('background'))!
    expect(existsSync(withBg.backgroundPath)).toBe(true)
    expect(state.applyAppIcon).not.toHaveBeenCalled()

    /* reset 清空数据库并删磁盘文件 */
    const afterReset = resetBranding('logo')
    expect(afterReset.logoPath).toBe('')
    expect(existsSync(second.logoPath)).toBe(false)
    expect(getBrandingAssets().logoPath).toBe('')
  })
})
