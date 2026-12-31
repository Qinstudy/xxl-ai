// @vitest-environment jsdom
/*
 * chatApi / chat utils（file / format / time）单元测试
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/utils/request', () => ({
  request: vi.fn(() => Promise.resolve({ code: 200, msg: 'ok', data: null }))
}))

vi.mock('file-saver', () => ({
  saveAs: vi.fn()
}))

vi.mock('@/utils/modal', () => ({
  default: {
    msgError: vi.fn()
  }
}))

import { request } from '@/utils/request'
import { saveAs } from 'file-saver'
import modal from '@/utils/modal'
import { chatApi } from '@/modules/business/chat/api'
import { downloadChatFile } from '@/modules/business/chat/utils/file'
import { formatSeconds } from '@/modules/business/chat/utils/format'
import { parseTimeValue } from '@/modules/business/chat/utils/time'
import { setLang } from '@/i18n'

describe('chat/api & chat/utils', () => {
  beforeEach(() => {
    setLang('zh')
    vi.clearAllMocks()
  })

  /* workspaceFileBase 与 workspaceFileUrl 逐段 encodeURIComponent（严禁 %2F） */
  it('encodes workspace file URLs segment-by-segment without %2F', () => {
    expect(chatApi.workspaceFileBase('u/1', 'v 1')).toContain('/chat/file/u%2F1/v%201/')
    const url = chatApi.workspaceFileUrl('uuid1', 'vis1', 'tmp/中文 目录/报表 1.xlsx')
    expect(url).toContain('/chat/file/uuid1/vis1/tmp/%E4%B8%AD%E6%96%87%20%E7%9B%AE%E5%BD%95/%E6%8A%A5%E8%A1%A8%201.xlsx')
    expect(url.split('/chat/file/')[1]).not.toContain('%2F')
  })

  /* deleteMsg 发数组体；sendStream/resumeStream 成功返回 reader，!ok 抛错 */
  it('sends array body on deleteMsg and handles SSE fetch responses', async () => {
    await chatApi.deleteMsg(12, 34)
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/chat/session/msgDelete', params: { sessionId: 12 }, data: [34] }))

    const makeStream = () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          c.close()
        }
      })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => ({ ok: true, status: 200, body: makeStream() }))
    )
    expect(await chatApi.sendStream('u', 'v', 1, 'hi', [])).toBeDefined()
    expect(await chatApi.resumeStream(10, '1-0')).toBeDefined()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, body: null }))
    await expect(chatApi.sendStream('u', 'v', 1, 'hi', [])).rejects.toThrow('502')
  })

  /* downloadChatFile：成功保存、非 ok 解析服务端 msg、网络异常兜底 */
  it('downloads files and reports json or fallback error messages', async () => {
    const blob = new Blob(['abc'])
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => blob }))
    await downloadChatFile('/f/a.txt', 'a.txt')
    expect(saveAs).toHaveBeenCalledWith(blob, 'a.txt')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({ msg: '文件不存在' }) })
    )
    await downloadChatFile('/f/missing.txt', 'missing.txt')
    expect(modal.msgError).toHaveBeenCalledWith('文件不存在')

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await downloadChatFile('/f/err.txt', 'err.txt')
    expect(modal.msgError).toHaveBeenCalledTimes(2)
  })

  /* formatSeconds 与 parseTimeValue（含 Safari 兼容） */
  it('formats durations and parses ISO / Safari-compatible timestamps', () => {
    expect(formatSeconds(12)).toContain('12')
    expect(formatSeconds(125)).toContain('2')
    expect(formatSeconds(125)).toContain('5')

    expect(parseTimeValue(undefined)).toBeUndefined()
    expect(parseTimeValue('2026-12-25T10:00:00.000Z')).toBeTypeOf('number')
    expect(parseTimeValue('2026-12-25 10:00:00')).toBeTypeOf('number')
  })
})
