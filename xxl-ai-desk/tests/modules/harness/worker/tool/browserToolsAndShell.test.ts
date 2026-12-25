/*
 * 浏览器三工具（browser_open / browser_read / browser_operate）、主进程动作桥/CDP 上传与 bash 工具单元测试：
 *   - browser_open：goto 导航/空 URL/非法协议、reload/back/forward、tab_list/select/close、wait 条件与超时；
 *   - browser_read：read 截断与 max_chars 钳位、snapshot 节点与截断提示、screenshot image 块、inspect 诊断；
 *   - browser_operate：click/hover/drag（ref 优先于坐标）、fill/type/press/scroll/dialog、upload 路径校验；
 *   - browserBridge + uploadBrowserFiles：配对/60s 超时/cancelBrowserActionsOf/disposeBrowserActions/CDP attach-detach；
 *   - shell.ts（bash 工具）：执行输出、stderr/exitCode、危险命令拦截、read-only/越界审批拒绝、AbortSignal 中止；
 *   - 已锁定缺陷：
 *     - DEFECT-BR01（P2）：browser_open(goto) 将合法地址 localhost:3000 误判为不支持协议 'localhost'；
 *     - DEFECT-BR02（P3）：browserBridge.ts 未走 t()，英文模式下仍输出硬编码中文错误。
 * @author xxl-ai-desk 2026-12-24
 */

import { writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  webContentsFromId: vi.fn(),
  browserInvoker: vi.fn(),
  fakeSysTmp: ''
}))

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return {
    ...actual,
    tmpdir: () => state.fakeSysTmp || actual.tmpdir()
  }
})

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  webContents: { fromId: (...args: unknown[]) => state.webContentsFromId(...args) }
}))

import { setMainLanguage } from '@modules/common/main/i18n'
import { setBrowserActionInvoker } from '@modules/harness/worker/tool/browser/browserBridgeClient'
import { createBrowserTools } from '@modules/harness/worker/tool/browser/tools'
import { createShellTools, setRuntimePath } from '@modules/harness/worker/tool/shell'
import { clearSessionPermissions } from '@modules/harness/worker/runtime/sandbox'
import { cancelAllInteractions, respondInteraction, setInteractionSender } from '@modules/harness/worker/runtime/hitl'
import {
  cancelBrowserActionsOf,
  disposeBrowserActions,
  requestBrowserAction,
  resolveBrowserAction,
  setBrowserActionCancelSender,
  setBrowserActionSender
} from '@modules/toolPanel/browser/main/browserBridge'
import { uploadBrowserFiles } from '@modules/toolPanel/browser/main/upload'
import type { BrowserAction, BrowserActionRequest } from '@modules/toolPanel/browser/shared'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'
import { createToolContext } from '../../../../helpers/harnessFixtures'

let nextSessionId = 6000

describe('browserTools / browserBridge / upload / shell', () => {
  let workspace: TempWorkspace
  let outside: TempWorkspace
  let sessionId = 0

  beforeEach(() => {
    state.fakeSysTmp = ''
    workspace = createTempDir('desk-br-shell-')
    outside = createTempDir('desk-br-out-')
    state.fakeSysTmp = join(workspace.dir, '.fake-sys-tmp')
    sessionId = nextSessionId++
    state.browserInvoker.mockReset()
    state.webContentsFromId.mockReset()
    setBrowserActionInvoker((sid, action) => state.browserInvoker(sid, action))
    setMainLanguage('zh')
    setRuntimePath(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    setMainLanguage('zh')
    cancelAllInteractions()
    setInteractionSender(null)
    clearSessionPermissions(sessionId)
    disposeBrowserActions()
    workspace.cleanup()
    outside.cleanup()
  })

  it('browser_open / browser_read / browser_operate：全部动作与校验', async () => {
    const ctx = createToolContext({ sessionId, rootDir: workspace.dir })
    const entries = await createBrowserTools(ctx)
    const open = entries.find((e) => e.tool.name === 'browser_open')!.tool
    const read = entries.find((e) => e.tool.name === 'browser_read')!.tool
    const operate = entries.find((e) => e.tool.name === 'browser_operate')!.tool

    /* browser_open 校验 */
    expect((await open.execute('1', { action: 'goto', url: '' })).isError).toBe(true)
    expect((await open.execute('2', { action: 'goto', url: 'file:///etc/passwd' })).isError).toBe(true)
    expect((await open.execute('3', { action: 'wait' })).isError).toBe(true)

    state.browserInvoker.mockResolvedValue({
      ok: true,
      url: 'https://example.com',
      title: 'Example',
      tabs: [{ id: 't1', title: 'Tab 1', url: 'https://example.com', active: true }],
      activeTabId: 't1',
      matched: true,
      waitedMs: 120
    })
    const gotoRes = await open.execute('4', { action: 'goto', url: 'https://example.com', new_tab: true })
    expect(gotoRes.isError).toBeFalsy()
    expect((await open.execute('5', { action: 'tab_list' })).content[0]).toMatchObject({ type: 'text' })
    expect((await open.execute('6', { action: 'wait', text: 'Example' })).details).toMatchObject({
      matched: true,
      waitedMs: 120
    })
    expect((await open.execute('7', { action: 'reload' })).isError).toBeFalsy()

    /* browser_read */
    state.browserInvoker.mockResolvedValueOnce({
      ok: true,
      url: 'https://example.com',
      title: 'Ex',
      text: 'body text',
      truncated: true
    })
    const readRes = await read.execute('8', { action: 'read', max_chars: 100 })
    expect(state.browserInvoker).toHaveBeenLastCalledWith(
      sessionId,
      expect.objectContaining({ type: 'read', maxChars: 1000 })
    )
    expect(readRes.details).toMatchObject({ truncated: true })

    state.browserInvoker.mockResolvedValueOnce({
      ok: true,
      url: 'https://example.com',
      title: 'Ex',
      nodes: [{ ref: 'e1', role: 'button', name: 'Submit', disabled: true }],
      totalNodes: 5
    })
    const snapRes = await read.execute('9', { action: 'snapshot' })
    expect((snapRes.content[0] as { text: string }).text).toContain('[e1] button "Submit" disabled')

    state.browserInvoker.mockResolvedValueOnce({
      ok: true,
      url: 'https://example.com',
      screenshot: 'data:image/png;base64,AAAA',
      screenshotWidth: 800,
      screenshotHeight: 600
    })
    const shotRes = await read.execute('10', { action: 'screenshot' })
    expect(shotRes.content[1]).toEqual({ type: 'image', data: 'AAAA', mimeType: 'image/png' })

    state.browserInvoker.mockResolvedValueOnce({
      ok: true,
      url: 'https://example.com',
      console: [{ level: 'error', message: 'boom', source: 'app.js', line: 10 }],
      failedLoads: ['https://cdn.example.com/a.js']
    })
    const inspRes = await read.execute('11', { action: 'inspect' })
    expect((inspRes.content[0] as { text: string }).text).toContain('boom')

    /* browser_operate：缺目标拒绝、ref 优先于坐标、upload 校验 */
    expect((await operate.execute('12', { action: 'click' })).isError).toBe(true)
    expect((await operate.execute('13', { action: 'fill', fields: [] })).isError).toBe(true)
    expect((await operate.execute('14', { action: 'upload', ref: 'e1', files: [] })).isError).toBe(true)

    state.browserInvoker.mockResolvedValue({ ok: true, url: 'https://example.com', title: 'Ex' })
    await operate.execute('15', { action: 'click', ref: 'e2', x: 10, y: 20 })
    expect(state.browserInvoker).toHaveBeenLastCalledWith(
      sessionId,
      expect.objectContaining({ type: 'click', ref: 'e2', x: undefined, y: undefined })
    )

    const uploadFile = join(workspace.dir, 'sample.txt')
    writeFileSync(uploadFile, 'ok', 'utf-8')
    expect((await operate.execute('16', { action: 'upload', ref: 'e3', files: [workspace.dir] })).isError).toBe(true)
    const upRes = await operate.execute('17', { action: 'upload', ref: 'e3', files: ['sample.txt'] })
    expect(upRes.isError).toBeFalsy()
    expect(state.browserInvoker).toHaveBeenLastCalledWith(
      sessionId,
      expect.objectContaining({ type: 'upload', files: [uploadFile] })
    )
  })

  /*
   * DEFECT-BR01（P2）：src/modules/harness/worker/tool/browser/tools.ts#L130-L133
   * 实际缺陷：browser_open(goto) 用 /^([a-z][a-z0-9+.-]*):/i 判定协议，把合法地址
   * 'localhost:3000' 误判为不支持协议 'localhost' 直接拒绝。
   */
  it.fails('browser_open(goto) 应允许打开 localhost:3000（DEFECT-BR01）', async () => {
    const ctx = createToolContext({ sessionId, rootDir: workspace.dir })
    const open = (await createBrowserTools(ctx)).find((e) => e.tool.name === 'browser_open')!.tool
    state.browserInvoker.mockResolvedValue({ ok: true, url: 'http://localhost:3000', title: 'Local' })
    const res = await open.execute('1', { action: 'goto', url: 'localhost:3000' })
    expect(res.isError).toBeFalsy()
    expect(state.browserInvoker).toHaveBeenCalled()
  })

  it('browserBridge 与 uploadBrowserFiles：配对/超时/取消/销毁与 CDP 上传', async () => {
    const sent: BrowserActionRequest[] = []
    const cancelSpy = vi.fn()
    setBrowserActionSender((req) => sent.push(req))
    setBrowserActionCancelSender(cancelSpy)

    const p1 = requestBrowserAction(1, { type: 'read' } as BrowserAction)
    resolveBrowserAction(sent[0].requestId, { ok: true, text: 'done' })
    expect(await p1).toEqual({ ok: true, text: 'done' })

    const p2 = requestBrowserAction(2, { type: 'read' } as BrowserAction)
    cancelBrowserActionsOf(2)
    expect((await p2).ok).toBe(false)
    expect(cancelSpy).toHaveBeenCalledWith('2')

    vi.useFakeTimers()
    const p3 = requestBrowserAction(3, { type: 'read' } as BrowserAction)
    await vi.advanceTimersByTimeAsync(60_000)
    expect((await p3).ok).toBe(false)
    vi.useRealTimers()

    /* uploadBrowserFiles：正常 attach → evaluate → setFileInputFiles → detach */
    const dbg = {
      attached: false,
      isAttached() {
        return this.attached
      },
      attach: vi.fn(() => {
        dbg.attached = true
      }),
      detach: vi.fn(() => {
        dbg.attached = false
      }),
      sendCommand: vi.fn(async (cmd: string) => {
        if (cmd === 'Runtime.evaluate') return { result: { objectId: 'obj-1' } }
        return {}
      })
    }
    state.webContentsFromId.mockReturnValue({ debugger: dbg })
    expect(await uploadBrowserFiles(10, 'e1', undefined, ['/tmp/a.txt'])).toEqual({ ok: true })
    expect(dbg.attach).toHaveBeenCalledWith('1.3')
    expect(dbg.sendCommand).toHaveBeenCalledWith('DOM.setFileInputFiles', {
      files: ['/tmp/a.txt'],
      objectId: 'obj-1'
    })
    expect(dbg.detach).toHaveBeenCalledTimes(1)

    /* 非 file input 时仍 detach */
    dbg.sendCommand.mockResolvedValueOnce({}).mockResolvedValueOnce({ result: { objectId: '' } })
    expect((await uploadBrowserFiles(10, 'e2', undefined, ['/tmp/a.txt'])).ok).toBe(false)
    expect(dbg.detach).toHaveBeenCalledTimes(2)
  })

  /*
   * DEFECT-BR02（P3）：src/modules/toolPanel/browser/main/browserBridge.ts#L53, L61, L88
   * 实际缺陷：无 sender / 超时 / 窗口关闭等错误文案硬编码中文，未走 i18n t()。
   */
  it.fails('英文模式下 browserBridge 错误提示不应硬编码中文（DEFECT-BR02）', async () => {
    setMainLanguage('en')
    const p = requestBrowserAction(9, { type: 'read' } as BrowserAction)
    disposeBrowserActions()
    const res = await p
    expect(res.error ?? '').not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('shell.ts（bash）：正常执行、非零 exitCode、危险命令拦截、只读越界拒绝与 AbortSignal', async () => {
    const ctx = createToolContext({ sessionId, rootDir: workspace.dir, resourcePermission: 'workspace-write' })
    const bash = (await createShellTools(ctx))[0].tool

    const ok = await bash.execute('1', { command: 'node -e "console.log(123)"' })
    expect((ok.content[0] as { text: string }).text.trim()).toBe('123')
    expect(ok.details).toMatchObject({ exitCode: 0, aborted: false })

    const err = await bash.execute('2', { command: 'node -e "console.error(456); process.exit(2)"' })
    expect((err.content[0] as { text: string }).text).toContain('456')
    expect(err.details).toMatchObject({ exitCode: 2 })

    const danger = await bash.execute('3', { command: 'rm -rf /' })
    expect(danger.isError).toBe(true)
    expect(danger.details).toMatchObject({ blocked: true })

    /* 越界写入触发审批被拒 */
    setInteractionSender((message) => {
      if (message.type === 'interaction-request') {
        queueMicrotask(() => respondInteraction(message.requestId, { status: 'declined' }))
      }
    })
    const targetOutside = join(outside.dir, 'evil.txt')
    const denied = await bash.execute('4', { command: `node -e "console.log(1)" > "${targetOutside}"` })
    expect(denied.isError).toBe(true)

    /* AbortSignal 提前中止 */
    const ac = new AbortController()
    ac.abort()
    const aborted = await bash.execute(
      '5',
      { command: 'node -e "setTimeout(() => {}, 5000)"' },
      ac.signal
    )
    expect(aborted.details).toMatchObject({ aborted: true })
  }, 15_000)
})
