/*
 * platform/main 与 common/main/utils/localFileRoots 单元测试：
 *   - localFileProtocol + localFileRoots：特权协议注册、异常隔离、400/403/206/416 Range 响应；
 *   - saveFileService：允许根内另存、越界/缺失/目录拒绝、取消返回空串；
 *   - updateService：Atom Feed 解析与实体解码、跳过云版 release/Pre-release、平台架构挑直链、openDownload 域名白名单；
 *   - 已锁定缺陷：
 *     - DEFECT-U01（P2）：updateService#parseVersion 剥离 -SNAPSHOT 后缀，导致 2.1.1-SNAPSHOT 检测不到正式版 v2.1.1。
 * @author xxl-ai-desk 2026-12-24
 */

import { EventEmitter } from 'events'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  downloadsDir: '',
  currentVersion: '1.0.0',
  registeredSchemes: null as unknown,
  protocolHandler: null as ((req: Request) => Promise<Response>) | null,
  netFetch: vi.fn(),
  netRequest: vi.fn(),
  showSaveDialog: vi.fn(),
  openExternal: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'downloads' ? state.downloadsDir : ''),
    getVersion: () => state.currentVersion
  },
  protocol: {
    registerSchemesAsPrivileged: (schemes: unknown) => {
      state.registeredSchemes = schemes
    },
    handle: (_scheme: string, handler: (req: Request) => Promise<Response>) => {
      state.protocolHandler = handler
    }
  },
  net: {
    fetch: (...args: unknown[]) => state.netFetch(...args),
    request: (...args: unknown[]) => state.netRequest(...args)
  },
  dialog: {
    showSaveDialog: (...args: unknown[]) => state.showSaveDialog(...args)
  },
  shell: {
    openExternal: (...args: unknown[]) => state.openExternal(...args)
  }
}))

import { pathToFileURL } from 'url'
import { listLocalFileRoots, registerLocalFileRoot } from '@modules/common/main/utils/localFileRoots'
import { registerLocalFileProtocol } from '@modules/platform/main/localFileProtocol'
import { saveFileToUser } from '@modules/platform/main/saveFileService'
import { checkForUpdate, openDownload } from '@modules/platform/main/updateService'
import { createTempDir, type TempWorkspace } from '../../../helpers/tempDir'

function mockHttpRoutes(routes: Record<string, { status: number; body: string }>): void {
  state.netRequest.mockImplementation((opts: { url: string }) => {
    const req = new EventEmitter() as EventEmitter & {
      setHeader: () => void
      end: () => void
    }
    req.setHeader = () => {}
    req.end = () => {
      const route = routes[opts.url] ?? { status: 404, body: '' }
      const res = new EventEmitter() as EventEmitter & { statusCode: number }
      res.statusCode = route.status
      queueMicrotask(() => {
        req.emit('response', res)
        if (route.body) {
          res.emit('data', Buffer.from(route.body, 'utf-8'))
        }
        res.emit('end')
      })
    }
    return req
  })
}

function buildDeskFileUrl(filePath: string): string {
  const fileUrl = pathToFileURL(filePath)
  return `desk-file://local${fileUrl.pathname}`
}

function deskAssetName(): string {
  if (process.platform === 'win32') return `xxl-ai-desk-2.0.0-${process.arch}.exe`
  if (process.platform === 'darwin') return `xxl-ai-desk-2.0.0-${process.arch}.dmg`
  return `xxl-ai-desk-2.0.0-${process.arch}.AppImage`
}

describe('platform/main（本地文件协议、另存为与更新检测）', () => {
  let workspace: TempWorkspace
  let outside: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-platform-root-')
    outside = createTempDir('desk-platform-outside-')
    state.downloadsDir = join(outside.dir, 'downloads')
    mkdirSync(state.downloadsDir, { recursive: true })
    state.currentVersion = '1.0.0'
    state.netFetch.mockReset().mockResolvedValue(new Response('ok', { status: 200 }))
    state.netRequest.mockReset()
    state.showSaveDialog.mockReset()
    state.openExternal.mockReset().mockResolvedValue(undefined)
    registerLocalFileRoot('test-root', () => workspace.dir)
    registerLocalFileRoot('broken-root', () => {
      throw new Error('provider boom')
    })
  })

  afterEach(() => {
    workspace.cleanup()
    outside.cleanup()
  })

  it('localFileProtocol + localFileRoots：注册、异常隔离、400/403/200/206/416 Range 响应', async () => {
    expect(state.registeredSchemes).toBeTruthy()
    expect(listLocalFileRoots()).toContain(workspace.dir)

    registerLocalFileProtocol()
    const handler = state.protocolHandler!
    expect(handler).toBeTypeOf('function')

    /* 非法 percent 编码返回 400 */
    const bad = await handler(new Request('desk-file://local/%E0%A4%A'))
    expect(bad.status).toBe(400)

    /* 越界路径返回 403 */
    const secretFile = join(outside.dir, 'secret.txt')
    writeFileSync(secretFile, 'secret', 'utf-8')
    const forbidden = await handler(new Request(buildDeskFileUrl(secretFile)))
    expect(forbidden.status).toBe(403)

    /* 允许根内普通请求转发 net.fetch */
    const mediaFile = join(workspace.dir, 'clip.txt')
    writeFileSync(mediaFile, '0123456789', 'utf-8')
    const ok = await handler(new Request(buildDeskFileUrl(mediaFile)))
    expect(ok.status).toBe(200)
    expect(state.netFetch).toHaveBeenCalledTimes(1)

    /* Range 请求 bytes=0-3 与 bytes=-4 返回 206，越界返回 416 */
    const r1 = await handler(
      new Request(buildDeskFileUrl(mediaFile), { headers: { Range: 'bytes=0-3' } })
    )
    expect(r1.status).toBe(206)
    expect(r1.headers.get('Content-Range')).toBe('bytes 0-3/10')
    expect(await r1.text()).toBe('0123')

    const r2 = await handler(
      new Request(buildDeskFileUrl(mediaFile), { headers: { Range: 'bytes=-4' } })
    )
    expect(r2.status).toBe(206)
    expect(await r2.text()).toBe('6789')

    const r3 = await handler(
      new Request(buildDeskFileUrl(mediaFile), { headers: { Range: 'bytes=99-120' } })
    )
    expect(r3.status).toBe(416)
  })

  it('saveFileService：另存成功、取消返回空串、越界/缺失/目录拒绝', async () => {
    const src = join(workspace.dir, 'report.md')
    writeFileSync(src, '# report', 'utf-8')
    const target = join(state.downloadsDir, 'saved.md')

    state.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target })
    expect(await saveFileToUser(src)).toBe(target)
    expect(readFileSync(target, 'utf-8')).toBe('# report')

    state.showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath: '' })
    expect(await saveFileToUser(src)).toBe('')

    const outsideFile = join(outside.dir, 'nope.md')
    writeFileSync(outsideFile, 'x', 'utf-8')
    await expect(saveFileToUser(outsideFile)).rejects.toThrow()
    await expect(saveFileToUser(join(workspace.dir, 'missing.md'))).rejects.toThrow()
    await expect(saveFileToUser(workspace.dir)).rejects.toThrow()
  })

  it('updateService：跳过云版与 Pre-release、实体解码、挑架构直链与域名白名单', async () => {
    const asset = deskAssetName()
    mockHttpRoutes({
      'https://github.com/xuxueli/xxl-ai/releases.atom': {
        status: 200,
        body: `
          <feed>
            <entry>
              <link href="https://github.com/xuxueli/xxl-ai/releases/tag/v3.0.0-rc.1" />
              <content>rc notes</content>
              <updated>2026-12-20T00:00:00Z</updated>
            </entry>
            <entry>
              <link href="https://github.com/xuxueli/xxl-ai/releases/tag/v2.5.0" />
              <content>cloud only</content>
              <updated>2026-12-19T00:00:00Z</updated>
            </entry>
            <entry>
              <link href="https://github.com/xuxueli/xxl-ai/releases/tag/v2.0.0" />
              <content>&lt;p&gt;Fix &amp; Improve&lt;/p&gt;</content>
              <updated>2026-12-18T00:00:00Z</updated>
            </entry>
          </feed>
        `
      },
      'https://github.com/xuxueli/xxl-ai/releases/expanded_assets/v3.0.0-rc.1': {
        status: 200,
        body: `<a href="/xuxueli/xxl-ai/releases/download/v3.0.0-rc.1/${asset}">rc</a>`
      },
      'https://github.com/xuxueli/xxl-ai/releases/tag/v3.0.0-rc.1': {
        status: 200,
        body: '<span class="Label Label--warning">Pre-release</span>'
      },
      'https://github.com/xuxueli/xxl-ai/releases/expanded_assets/v2.5.0': {
        status: 200,
        body: '<a href="/xuxueli/xxl-ai/releases/download/v2.5.0/xxl-ai-api.jar">jar</a>'
      },
      'https://github.com/xuxueli/xxl-ai/releases/expanded_assets/v2.0.0': {
        status: 200,
        body: `<a href="/xuxueli/xxl-ai/releases/download/v2.0.0/${asset}">desk</a>`
      },
      'https://github.com/xuxueli/xxl-ai/releases/tag/v2.0.0': {
        status: 200,
        body: '<span>Latest</span>'
      }
    })

    const info = await checkForUpdate()
    expect(info.hasUpdate).toBe(true)
    expect(info.latestVersion).toBe('2.0.0')
    expect(info.notes).toBe('Fix & Improve')
    expect(info.downloadUrl).toContain(`/v2.0.0/${asset}`)

    /* openDownload 域名白名单 */
    await openDownload('https://evil.example.com/a.exe')
    await openDownload('http://github.com/xuxueli/xxl-ai/releases')
    expect(state.openExternal).not.toHaveBeenCalled()
    await openDownload('https://github.com/xuxueli/xxl-ai/releases/tag/v2.0.0')
    expect(state.openExternal).toHaveBeenCalledTimes(1)
  })

  /*
   * DEFECT-U01（P2）：src/modules/platform/main/updateService.ts#L132-L154
   * 实际缺陷：parseVersion 直接 split('-')[0] 丢弃 -SNAPSHOT 预发布后缀，
   * 导致运行 2.1.1-SNAPSHOT 时检测正式版 v2.1.1 返回 hasUpdate: false。
   */
  it.fails('2.1.1-SNAPSHOT 检测正式版 v2.1.1 应判定有更新（DEFECT-U01）', async () => {
    state.currentVersion = '2.1.1-SNAPSHOT'
    const asset = deskAssetName()
    mockHttpRoutes({
      'https://github.com/xuxueli/xxl-ai/releases.atom': {
        status: 200,
        body: `
          <feed>
            <entry>
              <link href="https://github.com/xuxueli/xxl-ai/releases/tag/v2.1.1" />
              <content>GA release</content>
              <updated>2026-12-24T00:00:00Z</updated>
            </entry>
          </feed>
        `
      },
      'https://github.com/xuxueli/xxl-ai/releases/expanded_assets/v2.1.1': {
        status: 200,
        body: `<a href="/xuxueli/xxl-ai/releases/download/v2.1.1/${asset}">desk</a>`
      },
      'https://github.com/xuxueli/xxl-ai/releases/tag/v2.1.1': {
        status: 200,
        body: '<span>Latest</span>'
      }
    })
    expect((await checkForUpdate()).hasUpdate).toBe(true)
  })
})
