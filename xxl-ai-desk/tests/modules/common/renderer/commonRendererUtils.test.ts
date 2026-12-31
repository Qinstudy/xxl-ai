/*
 * common/renderer 纯工具与 toolPanel 会话级持久化单元测试（零 DOM 依赖）：
 *   - localFileUrl：POSIX 路径往返、中文/#/? 编码、非法 URL 返回空串；
 *   - layout：sidebarWidthMax / toolPanelWidthMax / toolPanelMinWidth；
 *   - ipcErrorMessage：剥离 Electron invoke 包装前缀；
 *   - shortcut：formatShortcut / isModifierKey / eventToBinding / matchShortcut；
 *   - sessionScopedStorage + toolPanelStorage：防抖、版本校验、cleanup 与剔除终端运行时字段；
 *   - 已锁定缺陷：
 *     - DEFECT-R03（P1）：fromLocalFileUrl(toLocalFileUrl('E:\\repo\\report.pdf')) 保留前导斜杠 '/E:/...'。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fromLocalFileUrl, toLocalFileUrl } from '@modules/common/renderer/utils/localFileUrl'
import {
  LAYOUT,
  sidebarWidthMax,
  toolPanelMinWidth,
  toolPanelWidthMax
} from '@modules/common/renderer/config/layout'
import { ipcErrorMessage } from '@modules/common/renderer/utils/ipcError'
import {
  eventToBinding,
  formatShortcut,
  isModifierKey,
  matchShortcut
} from '@modules/common/renderer/utils/shortcut'
import { createSessionScopedStorage } from '@modules/common/renderer/utils/sessionScopedStorage'
import { toolPanelStorage } from '@modules/toolPanel/toolPanel/renderer/store/storage'
import {
  createState,
  STORAGE_VERSION
} from '@modules/toolPanel/toolPanel/renderer/store/state'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key)
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    }
  }
}

describe('common/renderer 纯工具与 toolPanelStorage', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('localFileUrl：POSIX 路径、特殊字符分段编码与非法协议处理', () => {
    const posix = '/Users/demo/文档 #1?a=b.pdf'
    const url = toLocalFileUrl(posix)
    expect(url.startsWith('desk-file://local/')).toBe(true)
    expect(url).toContain('%23')
    expect(url).toContain('%3F')
    expect(fromLocalFileUrl(url)).toBe(posix)
    expect(fromLocalFileUrl('https://example.com/a')).toBe('')
    expect(fromLocalFileUrl('desk-file://local/%E0%A4%A')).toBe('')
  })

  /*
   * DEFECT-R03（P1）：src/modules/common/renderer/utils/localFileUrl.ts#L20-L29
   * 实际缺陷：Windows 路径经 toLocalFileUrl('E:\\repo\\report.pdf') 编码为
   * 'desk-file://local/E%3A/repo/report.pdf'，fromLocalFileUrl 还原时未去掉盘符前 '/'，
   * 返回 '/E:/repo/report.pdf'，传给主进程 path.resolve 后会错拼成 'E:\\E:\\repo\\report.pdf'。
   */
  it.fails('fromLocalFileUrl 应正确还原 Windows 盘符路径不含前导斜杠（DEFECT-R03）', () => {
    expect(fromLocalFileUrl(toLocalFileUrl('E:\\repo\\report.pdf'))).toBe('E:/repo/report.pdf')
  })

  it('layout 与 ipcErrorMessage：尺寸上限推导与 Electron 错误前缀剥离', () => {
    expect(toolPanelMinWidth(false)).toBe(LAYOUT.toolPanel.minWidth)
    expect(toolPanelMinWidth(true)).toBe(LAYOUT.fileTree.minWidth + LAYOUT.fileTree.contentMinWidth)
    expect(sidebarWidthMax(1200, 400)).toBe(1200 - LAYOUT.railWidth - 400 - LAYOUT.toolPanel.minChatWidth)
    expect(sidebarWidthMax(400, 400)).toBe(LAYOUT.sidebar.min)
    expect(toolPanelWidthMax(1200, 240, 300)).toBe(
      1200 - LAYOUT.railWidth - 240 - LAYOUT.toolPanel.minChatWidth
    )

    expect(ipcErrorMessage(new Error("Error invoking remote method 'desk:a:b': Error: 业务失败"))).toBe(
      '业务失败'
    )
    expect(ipcErrorMessage('plain msg')).toBe('plain msg')
  })

  it('shortcut：格式化、修饰键判定、事件转绑定与精确匹配', () => {
    expect(formatShortcut('')).toBe('')
    expect(formatShortcut('mod+shift+arrowup')).toContain('↑')

    const ctrlOnly = { key: 'Control', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false } as KeyboardEvent
    expect(isModifierKey(ctrlOnly)).toBe(true)

    const combo = { key: ' ', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false } as KeyboardEvent
    expect(isModifierKey(combo)).toBe(false)
    expect(eventToBinding(combo)).toBe('mod+shift+space')
    expect(matchShortcut(combo, 'mod+shift+space')).toBe(true)
    expect(matchShortcut(combo, 'mod+space')).toBe(false)
  })

  it('sessionScopedStorage 与 toolPanelStorage：防抖、版本校验、cleanup 与剔除终端标签', () => {
    vi.useFakeTimers()
    const scoped = createSessionScopedStorage<{ version: number; count: number }>({
      prefix: 'test:sess:',
      version: 2,
      fromStored: (raw) => raw as { version: number; count: number },
      toStored: (s) => s,
      delay: 100
    })

    scoped.write('s1', { version: 2, count: 1 })
    scoped.write('old', { version: 1, count: 9 })
    expect(scoped.read('s1')).toEqual({ version: 2, count: 1 })
    expect(scoped.read('old')).toBeNull()

    let current = { version: 2, count: 2 }
    scoped.schedule('s1', () => current)
    current = { version: 2, count: 5 }
    vi.advanceTimersByTime(120)
    expect(scoped.read('s1')?.count).toBe(5)

    scoped.write('s2', { version: 2, count: 3 })
    scoped.cleanup(['s1'])
    expect(scoped.read('s1')).not.toBeNull()
    expect(scoped.read('s2')).toBeNull()

    /* toolPanelStorage 持久化时剔除终端运行时 tabs / activeId */
    const tpState = createState()
    tpState.version = STORAGE_VERSION
    tpState.terminalPanel.tabs = [{ id: 't1', title: 'bash' }]
    tpState.terminalPanel.activeId = 't1'
    toolPanelStorage.write('1', tpState)
    const restored = toolPanelStorage.read('1')
    expect(restored?.terminalPanel.tabs).toEqual([])
    expect(restored?.terminalPanel.activeId).toBe('')
  })
})
