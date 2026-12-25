/*
 * 本地终端服务单测：
 *   - 隔离 electron / node-pty / platform 运行环境；
 *   - 覆盖创建校验与回退、资源上限、256KB 环形缓冲、事件流、迁移与回收；
 *   - 以 it.fails() 锁定 DEFECT-TM01。
 * @author xxl-ai-desk 2026-12-24
 */

import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMainLanguage } from '@modules/common/main/i18n'
import { createTempDir } from '../../../../helpers/tempDir'
import type { TerminalEvent } from '@modules/toolPanel/terminal/shared'

interface FakePty {
  write: ReturnType<typeof vi.fn>
  resize: ReturnType<typeof vi.fn>
  kill: ReturnType<typeof vi.fn>
  emitData: (data: string) => void
  emitExit: (exitCode: number) => void
}

const mocks = vi.hoisted(() => ({
  homeDir: '',
  shellDir: '',
  spawn: vi.fn(),
  ptys: [] as FakePty[]
}))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'home' ? mocks.homeDir : mocks.homeDir)
  }
}))

vi.mock('node-pty', () => ({
  spawn: (...args: unknown[]) => mocks.spawn(...args)
}))

vi.mock('@modules/platform/main', () => ({
  buildRuntimePath: (base: string) => `/custom/bin:${base}`,
  getRuntimeShellDir: () => mocks.shellDir,
  runtimePathPrefix: () => ['/custom/bin']
}))

import {
  attachTerminal,
  createTerminal,
  disposeAllTerminals,
  disposeTerminalsBySession,
  listTerminals,
  onTerminalEvent,
  reassignTerminals,
  resizeTerminal,
  writeTerminal
} from '@modules/toolPanel/terminal/main/terminalService'

function createFakePty(): FakePty {
  let onDataCb: ((data: string) => void) | null = null
  let onExitCb: ((ev: { exitCode: number }) => void) | null = null
  const pty: FakePty = {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    emitData: (data) => onDataCb?.(data),
    emitExit: (exitCode) => onExitCb?.({ exitCode })
  }
  const handle = {
    write: pty.write,
    resize: pty.resize,
    kill: pty.kill,
    onData: (cb: (data: string) => void) => {
      onDataCb = cb
    },
    onExit: (cb: (ev: { exitCode: number }) => void) => {
      onExitCb = cb
    }
  }
  mocks.ptys.push(pty)
  return Object.assign(pty, handle)
}

const events: TerminalEvent[] = []
onTerminalEvent((ev) => events.push(ev))

let temp: ReturnType<typeof createTempDir>

beforeEach(() => {
  temp = createTempDir('desk-term-')
  mocks.homeDir = join(temp.dir, 'home')
  mkdirSync(mocks.homeDir, { recursive: true })
  mocks.shellDir = join(temp.dir, 'shell')
  mocks.ptys.length = 0
  events.length = 0
  mocks.spawn.mockReset()
  mocks.spawn.mockImplementation(() => createFakePty())
  setMainLanguage('zh')
})

afterEach(() => {
  disposeAllTerminals()
  setMainLanguage('zh')
  temp.cleanup()
})

describe('toolPanel/terminal/main/terminalService', () => {
  it('createTerminal 校验 sessionId、cwd/尺寸回退，并执行单会话 4 与全局 16 上限', () => {
    expect(() => createTerminal({ sessionId: '   ' })).toThrow()

    const fileAsCwd = join(temp.dir, 'not-a-dir.txt')
    writeFileSync(fileAsCwd, 'x', 'utf-8')
    const term = createTerminal({ sessionId: 's1', cwd: fileAsCwd, cols: -1, rows: 0 })
    expect(term.cwd).toBe(mocks.homeDir)
    expect(mocks.spawn).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({ cols: 80, rows: 24, cwd: mocks.homeDir })
    )

    /* 单会话上限 4 */
    createTerminal({ sessionId: 's1' })
    createTerminal({ sessionId: 's1' })
    createTerminal({ sessionId: 's1' })
    expect(() => createTerminal({ sessionId: 's1' })).toThrow()

    /* 全局上限 16 */
    for (let s = 2; s <= 4; s += 1) {
      for (let i = 0; i < 4; i += 1) {
        createTerminal({ sessionId: `s${s}` })
      }
    }
    expect(() => createTerminal({ sessionId: 's5' })).toThrow()
  })

  it('环形缓冲限制 256KB，事件 seq 单调递增，退出时推送 exit 并清理索引', () => {
    const t1 = createTerminal({ sessionId: 'buf' })
    const pty = mocks.ptys[0]

    const chunkA = 'A'.repeat(150 * 1024)
    const chunkB = 'B'.repeat(150 * 1024)
    pty.emitData(chunkA)
    pty.emitData(chunkB)

    const attached = attachTerminal(t1.id)
    expect(attached).not.toBeNull()
    expect(attached?.seq).toBe(2)
    /* 超过 256KB 后丢弃最旧片段 chunkA，仅保留 chunkB */
    expect(attached?.chunks.length).toBe(1)
    expect(attached?.chunks[0].seq).toBe(2)
    expect(attached?.chunks[0].data.startsWith('B')).toBe(true)

    pty.emitExit(0)
    expect(attachTerminal(t1.id)).toBeNull()
    expect(listTerminals('buf')).toEqual([])
    expect(events.at(-1)).toEqual({
      id: t1.id,
      sessionId: 'buf',
      seq: 3,
      type: 'exit',
      exitCode: 0
    })
  })

  it('write/resize/reassign/dispose 按预期操作 PTY 并迁移归属', () => {
    const realCwd = join(temp.dir, 'workspace')
    mkdirSync(realCwd, { recursive: true })
    const t1 = createTerminal({ sessionId: '__draft__', cwd: realCwd })
    const pty = mocks.ptys[0]

    writeTerminal(t1.id, 'ls\n')
    expect(pty.write).toHaveBeenCalledWith('ls\n')

    resizeTerminal(t1.id, 0, 24)
    expect(pty.resize).not.toHaveBeenCalled()
    resizeTerminal(t1.id, 120, 40)
    expect(pty.resize).toHaveBeenCalledWith(120, 40)

    /* 同源或空目标为 no-op */
    reassignTerminals('__draft__', '__draft__')
    reassignTerminals('__draft__', '')
    expect(listTerminals('__draft__').length).toBe(1)

    reassignTerminals('__draft__', 's-42')
    expect(listTerminals('__draft__')).toEqual([])
    expect(listTerminals('s-42').map((item) => item.id)).toEqual([t1.id])

    pty.emitData('hello')
    expect(events.at(-1)).toMatchObject({ id: t1.id, sessionId: 's-42', type: 'data', data: 'hello' })

    disposeTerminalsBySession('s-42')
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(listTerminals('s-42')).toEqual([])
  })

  /*
   * DEFECT-TM01：src/modules/toolPanel/terminal/main/terminalService.ts#L240
   * 实际缺陷：pty.spawn 抛出空 message 错误时，回退文案硬编码中文 '未知错误'，
   * 英文模式下仍会混出中文。
   */
  it.fails('DEFECT-TM01：英文模式下 spawn 抛出空消息错误时不应回退硬编码中文', () => {
    setMainLanguage('en')
    mocks.spawn.mockImplementationOnce(() => {
      throw new Error('')
    })
    let msg = ''
    try {
      createTerminal({ sessionId: 'en-err' })
    } catch (error) {
      msg = (error as Error).message
    }
    expect(msg).not.toContain('未知错误')
  })
})
