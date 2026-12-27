// @vitest-environment jsdom
/*
 * Chat 核心 Composables（useChatStream / useSessionReconcile / useSessionStatusRefresh /
 * useMessageQueue / useChatDraft / useChatAttachments / useSessionTitle / useChatTheme / useNow）
 * 单元测试（含 DEFECT-C19 锁定）
 * @author xxl-ai 2026-12-25
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('@/modules/business/chat/api', () => ({
  chatApi: {
    sendStream: vi.fn(),
    resumeStream: vi.fn(),
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
    renameSession: vi.fn()
  }
}))

vi.mock('@/utils/modal', () => ({
  default: {
    msgError: vi.fn(),
    msgWarning: vi.fn()
  }
}))

import { chatApi } from '@/modules/business/chat/api'
import modal from '@/utils/modal'
import { useChatStream } from '@/modules/business/chat/composables/useChatStream'
import { useSessionReconcile } from '@/modules/business/chat/composables/useSessionReconcile'
import { useSessionStatusRefresh } from '@/modules/business/chat/composables/useSessionStatusRefresh'
import { useMessageQueue } from '@/modules/business/chat/composables/useMessageQueue'
import { useChatDraft } from '@/modules/business/chat/composables/useChatDraft'
import { useChatAttachments } from '@/modules/business/chat/composables/useChatAttachments'
import { useSessionTitle } from '@/modules/business/chat/composables/useSessionTitle'
import { useChatTheme } from '@/modules/business/chat/composables/useChatTheme'
import { useNow } from '@/modules/business/chat/composables/useNow'
import { createSseReader, setupPinia } from '../../../helpers/uiFixtures'

describe('useChatStream', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /* 完整 SSE 拆包（跨 chunk、\r\n、多行 data:）与全部事件回调 */
  it('parses chunked SSE events with CRLF and multiline data until done', async () => {
    const reader = createSseReader([
      'id: 1-0\r\nevent: stream\r\ndata: 77\r\n\r\n',
      'id: 2-0\nevent: session\ndata: {"sessionId":5,"status":"running"}\n\n',
      'id: 3-0\nevent: thinking\ndata: {"eventId":1,"stepNo":1,"delta":"想"}\n\n',
      'id: 4-0\nevent: message\ndata: 第一行\ndata: 第二行\n\n',
      'id: 5-0\nevent: notice\ndata: {"eventId":2,"stepNo":1,"text":"提示"}\n\n',
      'id: 6-0\nevent: retry\ndata: {"eventId":3,"stepNo":1,"text":"重试"}\n\n',
      'id: 7-0\nevent: tool\ndata: {"id":"t1","status":"running"}\n\n',
      'event: ping\ndata: ping\n\n',
      'id: 8-0\nevent: done\ndata: \n\n'
    ])
    vi.mocked(chatApi.sendStream).mockResolvedValue(reader)

    const onStream = vi.fn()
    const onSession = vi.fn()
    const onThinking = vi.fn()
    const onContent = vi.fn()
    const onNotice = vi.fn()
    const onRetry = vi.fn()
    const onTool = vi.fn()

    const { sendMessage } = useChatStream()
    const result = await sendMessage(
      { uuid: 'u1', visitorId: 'v1', sessionId: 5, content: 'hi', attachments: [] },
      { onStream, onSession, onThinking, onContent, onNotice, onRetry, onTool }
    )

    expect(result).toBe('done')
    expect(onStream).toHaveBeenCalledWith(77)
    expect(onSession).toHaveBeenCalledWith({ sessionId: 5, status: 'running' })
    expect(onThinking).toHaveBeenCalled()
    expect(onContent).toHaveBeenCalledWith('第一行\n第二行')
    expect(onNotice).toHaveBeenCalled()
    expect(onRetry).toHaveBeenCalled()
    expect(onTool).toHaveBeenCalled()
  })

  /* 断线续传退避至 done；未取得 msgId 断流返回 timeout；主动 stopMessage 返回 stopped */
  it('resumes with backoff after drop and returns timeout when no msgId received', async () => {
    vi.mocked(chatApi.sendStream).mockResolvedValueOnce(
      createSseReader(['event: stream\ndata: 88\n\n', 'id: 1-0\nevent: message\ndata: partial\n\n'])
    )
    vi.mocked(chatApi.resumeStream).mockResolvedValueOnce(createSseReader(['id: 2-0\nevent: done\ndata: ok\n\n']))

    const { sendMessage } = useChatStream()
    const promise = sendMessage(
      { uuid: 'u1', visitorId: 'v1', sessionId: 5, content: 'hi', attachments: [] },
      { onThinking: vi.fn(), onContent: vi.fn() }
    )
    await vi.advanceTimersByTimeAsync(1000)
    expect(await promise).toBe('done')
    expect(chatApi.resumeStream).toHaveBeenCalledWith(88, '1-0', expect.any(AbortSignal))

    // 未获得 msgId 即断流 -> timeout
    vi.mocked(chatApi.sendStream).mockResolvedValueOnce(createSseReader(['']))
    expect(
      await sendMessage(
        { uuid: 'u1', visitorId: 'v1', sessionId: 5, content: 'hi', attachments: [] },
        { onThinking: vi.fn(), onContent: vi.fn() }
      )
    ).toBe('timeout')

    // error 事件弹 msgError 并返回 error
    vi.mocked(chatApi.sendStream).mockResolvedValueOnce(createSseReader(['event: error\ndata: 模型异常\n\n']))
    const onError = vi.fn()
    expect(
      await sendMessage(
        { uuid: 'u1', visitorId: 'v1', sessionId: 5, content: 'hi', attachments: [] },
        { onThinking: vi.fn(), onContent: vi.fn(), onError }
      )
    ).toBe('error')
    expect(modal.msgError).toHaveBeenCalledWith('模型异常')
  })

  /* DEFECT-C19：SSE 派发后未把 eventName 复位为 message，后续省略 event: 的默认消息会误分发 */
  it.fails('DEFECT-C19: 前一条为 event: thinking 后省略 event: 的块应分发给 onContent', async () => {
    vi.mocked(chatApi.sendStream).mockResolvedValueOnce(
      createSseReader([
        'id: 1-0\nevent: thinking\ndata: {"eventId":1,"stepNo":1,"delta":"想"}\n\n',
        'id: 2-0\ndata: 默认正文\n\n',
        'id: 3-0\nevent: done\ndata: ok\n\n'
      ])
    )
    const onThinking = vi.fn()
    const onContent = vi.fn()
    const { sendMessage } = useChatStream()
    await sendMessage(
      { uuid: 'u1', visitorId: 'v1', sessionId: 5, content: 'hi', attachments: [] },
      { onThinking, onContent }
    )
    expect(onThinking).toHaveBeenCalledTimes(1)
    expect(onContent).toHaveBeenCalledWith('默认正文')
  })
})

describe('reconcile / statusRefresh / queue / draft / attachments / title / theme / now', () => {
  beforeEach(() => {
    setupPinia()
    localStorage.clear()
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /* useSessionReconcile：5s 轮询发现非 running 后停止、断流并回调 */
  it('reconciles finished running session and stops polling', async () => {
    const sessionList = ref([{ id: 1, visitorId: 'v1', title: 's1', status: 'running' as const }])
    const invalidateStream = vi.fn()
    const applyTerminalMessages = vi.fn().mockResolvedValue(undefined)
    const syncStatusRefresh = vi.fn()
    const onReconciled = vi.fn()
    const fetchMessages = vi.fn().mockResolvedValue([{ id: 10, role: 'assistant', status: 'success', content: 'ok' }])

    const { startReconcile, reconcileTimers } = useSessionReconcile({
      currentToken: () => 99,
      fetchMessages,
      invalidateStream,
      applyTerminalMessages,
      resolveSessionStatus: (status) => (status === 'success' ? 'completed' : status === 'error' ? 'failed' : status === 'aborted' ? 'aborted' : 'running'),
      sessionList,
      syncStatusRefresh,
      onReconciled
    })
    startReconcile(1, 99)
    await vi.advanceTimersByTimeAsync(5000)

    expect(reconcileTimers.size).toBe(0)
    expect(invalidateStream).toHaveBeenCalled()
    expect(applyTerminalMessages).toHaveBeenCalled()
    expect(sessionList.value[0].status).toBe('completed')
    expect(onReconciled).toHaveBeenCalledWith(1)
  })

  /* useSessionStatusRefresh：仅存在 running 且非对账中会话时轮询，全部终态停止 */
  it('refreshes background running sessions and skips reconciling sessions', async () => {
    const sessionList = ref([
      { id: 1, visitorId: 'v1', title: 's1', status: 'running' as const },
      { id: 2, visitorId: 'v1', title: 's2', status: 'running' as const }
    ])
    const fetchSessions = vi.fn().mockResolvedValue([
      { id: 1, status: 'completed' },
      { id: 2, status: 'completed' }
    ])

    const { syncStatusRefresh, stopStatusRefresh } = useSessionStatusRefresh({
      sessionList,
      isReconciling: (id) => id === 1,
      fetchSessions
    })
    syncStatusRefresh()
    await vi.advanceTimersByTimeAsync(5000)
    expect(sessionList.value[0].status).toBe('running')
    expect(sessionList.value[1].status).toBe('completed')
    stopStatusRefresh()
  })

  /* useMessageQueue：按会话隔离入队/出队/删除/清空 */
  it('queues, shifts, removes and clears messages per session', () => {
    const sid = ref<number | undefined>(1)
    const { currentQueue, enqueueMessage, queueLabel, shiftQueuedMessage, removeQueuedMessage, clearQueue } =
      useMessageQueue(sid)
    enqueueMessage(1, 'hello', [])
    expect(queueLabel(currentQueue.value[0])).toBe('hello')
    expect(currentQueue.value).toHaveLength(1)
    expect(shiftQueuedMessage(1)?.text).toBe('hello')
    enqueueMessage(1, '', [{ name: 'doc.pdf', path: 'tmp/doc.pdf', size: 1, kind: 'pdf' }])
    const item2 = currentQueue.value[0]
    expect(queueLabel(item2)).toBe('doc.pdf')
    removeQueuedMessage(item2.id)
    expect(currentQueue.value).toHaveLength(0)
    enqueueMessage(2, 's2', [])
    clearQueue(2)
    expect(shiftQueuedMessage(2)).toBeUndefined()
  })

  /* useChatDraft：切换会话保存旧草稿、恢复新草稿并清空附件 */
  it('saves and restores drafts across session switches', async () => {
    const sid = ref<number | undefined>(1)
    const input = ref('draft-1')
    const clearAttachments = vi.fn()
    useChatDraft({ currentSessionId: sid, inputText: input, clearAttachments })

    sid.value = 2
    await nextTick()
    expect(input.value).toBe('')
    expect(clearAttachments).toHaveBeenCalledTimes(1)

    input.value = 'draft-2'
    sid.value = 1
    await nextTick()
    expect(input.value).toBe('draft-1')
  })

  /* useChatAttachments：校验缺失 uuid、类型/20MB 限制、去重与乐观删除 */
  it('validates attachments, deduplicates and optimistically removes', async () => {
    const { attachments, addFiles, removeAttachment } = useChatAttachments(() => 'u1', () => 'v1')
    vi.mocked(chatApi.uploadFile).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: { name: 'a.txt', path: 'tmp/a.txt', size: 5, kind: 'text' }
    } as never)

    const f1 = new File(['hello'], 'a.txt', { type: 'text/plain' })
    const bad = new File(['x'], 'bad.exe', { type: 'application/octet-stream' })
    await addFiles([f1, f1, bad])
    expect(attachments.value).toHaveLength(1)
    expect(chatApi.uploadFile).toHaveBeenCalledTimes(1)

    vi.mocked(chatApi.deleteFile).mockResolvedValue({ code: 200, msg: 'ok', data: null } as never)
    const uploaded = attachments.value[0]
    removeAttachment(uploaded)
    expect(attachments.value).toHaveLength(0)
    expect(chatApi.deleteFile).toHaveBeenCalledWith('u1', 'v1', 'tmp/a.txt')
  })

  /* useSessionTitle：空串与未变更跳过请求，变更成功后回写标题 */
  it('edits and saves session title only when changed', async () => {
    const session = { id: 1, visitorId: 'v1', title: '旧标题' }
    vi.mocked(chatApi.renameSession).mockResolvedValue({ code: 200, msg: 'ok', data: null } as never)
    const { startEditSessionTitle, editingTitle, saveSessionTitle, cancelSessionTitle } = useSessionTitle()

    startEditSessionTitle(session)
    editingTitle.value = ' 旧标题 '
    saveSessionTitle(session)
    expect(chatApi.renameSession).not.toHaveBeenCalled()

    startEditSessionTitle(session)
    editingTitle.value = '新标题'
    saveSessionTitle(session)
    await vi.advanceTimersByTimeAsync(10)
    expect(chatApi.renameSession).toHaveBeenCalledWith(1, '新标题')
    expect(session.title).toBe('新标题')

    startEditSessionTitle(session)
    cancelSessionTitle()
  })

  /* useChatTheme 与 useNow 启停及卸载清理（真实组件挂载消除 onBeforeUnmount 警告） */
  it('persists chat theme and ticks useNow cleanly within component lifecycle', async () => {
    const active = ref(true)
    let theme!: ReturnType<typeof useChatTheme>
    let now!: ReturnType<typeof useNow>
    const Host = defineComponent({
      setup() {
        theme = useChatTheme()
        now = useNow(() => active.value)
        return () => null
      }
    })
    const wrapper = mount(Host)

    theme.toggleMode()
    expect(localStorage.getItem('xxl-ai-agent-theme')).toContain('dark')

    const start = now.value
    await vi.advanceTimersByTimeAsync(2000)
    expect(now.value).toBeGreaterThanOrEqual(start)

    active.value = false
    await nextTick()
    wrapper.unmount()
  })
})
