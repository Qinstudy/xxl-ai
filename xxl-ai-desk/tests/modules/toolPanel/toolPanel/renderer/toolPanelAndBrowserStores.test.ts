// @vitest-environment jsdom
/*
 * 工具面板 Store、文件路径工具、浏览器动作队列与浏览器会话 Store 单测：
 *   - 覆盖 toolPanel / file / terminal / git actions 与 adoptDraft；
 *   - 覆盖 browserActionQueue 串行与取消；
 *   - 覆盖 useBrowserSessionStore 持久化，并以 it.fails() 锁定 DEFECT-R12。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

const mocks = vi.hoisted(() => ({
  reassign: vi.fn(async (..._args: unknown[]) => {})
}))

vi.mock('@modules/common/renderer/api', () => ({
  api: {
    terminal: {
      reassign: (...args: unknown[]) => mocks.reassign(...args)
    }
  }
}))

import { DRAFT_SESSION_KEY, useToolPanelStore } from '@modules/toolPanel/toolPanel/renderer/store'
import { baseName, normalizePath, parentDir } from '@modules/toolPanel/file/renderer/utils/path'
import {
  cancelSessionTasks,
  enqueueSessionTask,
  sessionTaskIds
} from '@modules/toolPanel/browser/renderer/composables/browserActionQueue'
import { useBrowserSessionStore } from '@modules/toolPanel/browser/renderer/store'
import { SESSION_STORAGE_PREFIXES } from '@modules/common/renderer/config/storageKeys'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  mocks.reassign.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  for (const id of sessionTaskIds()) {
    cancelSessionTasks(id)
  }
})

describe('useToolPanelStore 与文件/终端/Git 动作', () => {
  it('面板布局、文件树、Git 侧栏、终端标签与 adoptDraft / cleanup 全链路正常', () => {
    const store = useToolPanelStore()

    store.openTab(DRAFT_SESSION_KEY, 'browser')
    expect(store.sliceOf(DRAFT_SESSION_KEY).panel).toMatchObject({ visible: true, activeTab: 'browser' })
    store.setTab(DRAFT_SESSION_KEY, 'files')
    store.setPanelWidth(DRAFT_SESSION_KEY, 40)
    expect(store.sliceOf(DRAFT_SESSION_KEY).panel.width).toBe(150)
    store.resetPanelWidth(DRAFT_SESSION_KEY)
    expect(store.sliceOf(DRAFT_SESSION_KEY).panel.width).toBe(0)
    store.togglePanelFocus(DRAFT_SESSION_KEY)
    expect(store.sliceOf(DRAFT_SESSION_KEY).panel.mode).toBe('focus')
    store.togglePanel(DRAFT_SESSION_KEY)
    expect(store.sliceOf(DRAFT_SESSION_KEY).panel.visible).toBe(false)

    store.setSelectedPath(DRAFT_SESSION_KEY, '/a/b.ts')
    store.setPreview(DRAFT_SESSION_KEY, true)
    store.setKeyword(DRAFT_SESSION_KEY, 'foo')
    store.setExpanded(DRAFT_SESSION_KEY, { '/a': true })
    store.setTreeWidth(DRAFT_SESSION_KEY, -5)
    expect(store.sliceOf(DRAFT_SESSION_KEY).fileExplorer.treeWidth).toBe(0)
    store.resetTreeWidth(DRAFT_SESSION_KEY)
    store.toggleTreeCollapsed(DRAFT_SESSION_KEY)

    store.setGitSidebarWidth(DRAFT_SESSION_KEY, 310.6)
    expect(store.sliceOf(DRAFT_SESSION_KEY).gitSidebarWidth).toBe(311)
    store.resetGitSidebarWidth(DRAFT_SESSION_KEY)

    store.openTerminal(DRAFT_SESSION_KEY)
    store.addTerminalTab(DRAFT_SESSION_KEY, { id: 't1', title: 'bash' })
    store.addTerminalTab(DRAFT_SESSION_KEY, { id: 't2', title: 'zsh' })
    store.setActiveTerminal(DRAFT_SESSION_KEY, 't1')
    store.removeTerminalTab(DRAFT_SESSION_KEY, 't1')
    expect(store.sliceOf(DRAFT_SESSION_KEY).terminalPanel.activeId).toBe('t2')

    /* adoptDraft 迁移终端 PTY 并立即持久化真实会话 */
    store.adoptDraft(42)
    expect(mocks.reassign).toHaveBeenCalledWith(DRAFT_SESSION_KEY, '42')
    expect(store.sliceOf('42').terminalPanel.tabs.length).toBe(1)
    expect(store.sliceOf(DRAFT_SESSION_KEY).terminalPanel.tabs.length).toBe(0)
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.toolPanel + '42')).not.toBeNull()

    /* remove 与 cleanup 保留 __draft__ */
    store.openTab('99', 'git')
    store.remove(42)
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.toolPanel + '42')).toBeNull()
    store.cleanup([1])
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.toolPanel + '99')).toBeNull()
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.toolPanel + DRAFT_SESSION_KEY)).not.toBeNull()
  })

  it('toolPanel/file/renderer/utils/path 正确处理反斜杠、尾斜杠与无目录文件名', () => {
    expect(normalizePath('C:\\repo\\src\\a.ts')).toBe('C:/repo/src/a.ts')
    expect(parentDir('C:\\repo\\src\\a.ts')).toBe('C:/repo/src')
    expect(parentDir('readme.md')).toBe('')
    expect(baseName('C:\\repo\\dir\\')).toBe('dir')
    expect(baseName('readme.md')).toBe('readme.md')
  })
})

describe('browserActionQueue 与 useBrowserSessionStore', () => {
  it('同会话串行、单次失败不阻塞后续任务，跨会话并行且支持 cancelSessionTasks', async () => {
    const order: string[] = []
    const p1 = enqueueSessionTask('s1', async () => {
      order.push('s1-1-start')
      await Promise.resolve()
      order.push('s1-1-fail')
      throw new Error('boom')
    }).catch(() => 'caught')
    const p2 = enqueueSessionTask('s1', async () => {
      order.push('s1-2')
      return 'ok'
    })
    expect(await p1).toBe('caught')
    expect(await p2).toBe('ok')
    expect(order).toEqual(['s1-1-start', 's1-1-fail', 's1-2'])

    let aborted = false
    const p3 = enqueueSessionTask('s2', async (signal) => {
      aborted = signal.aborted
      return aborted
    })
    cancelSessionTasks('s2')
    expect(sessionTaskIds()).not.toContain('s2')
    expect(await p3).toBe(true)
  })

  it('useBrowserSessionStore 仅持久化标签与地址，重载时重映射 activeId', async () => {
    vi.useFakeTimers()
    const key = SESSION_STORAGE_PREFIXES.browser + 'b1'
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        tabs: [
          { id: 'old-1', input: 'https://a.test', currentUrl: 'https://a.test', title: 'A', hasPage: true },
          { id: 'old-2', input: 'https://b.test', currentUrl: 'https://b.test', title: 'B', hasPage: true }
        ],
        activeId: 'old-2'
      })
    )

    const store = useBrowserSessionStore()
    const slice = store.ensure('b1')
    expect(slice.tabs.length).toBe(2)
    expect(slice.activeId).toBe(slice.tabs[1].id)
    expect(slice.tabs[1].id).not.toBe('old-2')

    slice.tabs[0].zoom = 1.5
    slice.tabs[0].muted = true
    slice.tabs[0].loading = true
    store.touch('b1')
    await nextTick()
    vi.advanceTimersByTime(350)

    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    expect(saved.tabs[0].zoom).toBeUndefined()
    expect(saved.tabs[0].muted).toBeUndefined()
    expect(saved.tabs[0].loading).toBeUndefined()

    store.setAnchor({ top: 10, left: 20, width: 300, height: 200 })
    expect(store.anchor?.width).toBe(300)
    store.remove('b1')
    expect(localStorage.getItem(key)).toBeNull()
  })

  /*
   * DEFECT-R12：src/modules/toolPanel/browser/renderer/store.ts#L142-L149, L196-L198
   * 实际缺陷：cleanup(['s1']) 只调用 storage.cleanup 清理 localStorage，未删除内存 sessions.value['deleted']；
   * 随后任意存活会话变更都会触发深层 watch(sessions) 遍历全部键，把已删除会话重新写回 localStorage 复活。
   */
  it.fails('DEFECT-R12：cleanup 后修改其他会话不应将已清理会话重新写回 localStorage', async () => {
    vi.useFakeTimers()
    const store = useBrowserSessionStore()
    store.ensure('s1')
    store.ensure('deleted')
    await nextTick()
    vi.advanceTimersByTime(350)

    store.cleanup(['s1'])
    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.browser + 'deleted')).toBeNull()

    store.touch('s1')
    await nextTick()
    vi.advanceTimersByTime(350)

    expect(localStorage.getItem(SESSION_STORAGE_PREFIXES.browser + 'deleted')).toBeNull()
  })
})
