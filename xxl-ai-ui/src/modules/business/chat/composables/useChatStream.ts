/**
 * 对话流式 composable：SSE 事件解析 + 全链路可观测事件分流 + 断线自动续传 + 主动终止
 *
 * 发送/续传均返回可读流 reader，由本模块统一按 `CHAT_STREAM_EVENT` 解析：
 *  - stream：结果流标识（msgId）
 *  - thinking：思考过程增量
 *  - message：回复正文增量
 *  - retry：失败重试提示
 *  - notice：运行提示
 *  - session：会话状态变更
 *  - reference：RAG 知识库检索引用列表（JSON）
 *  - tool：工具调用实时状态（同时兼容 MessageTimeline 与 ToolTraceItem）
 *  - usage：Token 消耗实时统计（JSON）
 *  - artifact：本轮新产生的交付物产物列表（JSON 数组）
 *  - interaction：意图澄清追问交互（JSON）
 *  - trace：完整全链路追踪快照（JSON，终态下发）
 *  - ping：空闲心跳
 *  - done / error：终态事件
 *
 * 发送/续传均返回可读流 reader，由本模块统一按 `CHAT_STREAM_EVENT` 解析，
 * 中断时携带 msgId + lastEventId 持续自动续传（退避封顶 3s），不主动终止后端生成；用户主动终止时不再续传。
 */
import modal from '@/utils/modal'
import { chatApi } from '../api'
import { CHAT_STREAM_EVENT } from '../config/streamEvent'
import { t } from '@/i18n'
import type {
  ArtifactItem,
  InteractionPayload,
  RagReference,
  SessionAttachment,
  SessionMsgExt,
  SessionStatus,
  TokenUsage,
  ToolTraceItem
} from '@/modules/business/session/types'

/** 流式增量回调 */
export type ChatStreamHandler = (text: string) => void

/** 工具调用事件回调（data 为 MessageTimeline 使用的 ToolCallEvent JSON） */
export type ToolStreamHandler = (payload: string) => void

/** 流结束结果：正常结束 / 失败 / 续传耗尽 / 用户终止 */
export type ChatStreamResult =
  | typeof CHAT_STREAM_EVENT.DONE
  | typeof CHAT_STREAM_EVENT.ERROR
  | 'timeout'
  | 'stopped'

/** 会话状态事件负载 */
export interface SessionStatusPayload {
  sessionId: number
  status: SessionStatus
}

/** 会话状态事件回调 */
export type SessionStatusHandler = (payload: SessionStatusPayload) => void

/** 助手消息流标识回调 */
export type StreamIdHandler = (msgId: number) => void

/** 流式事件回调集合：按事件分发，兼顾 MessageTimeline 与全链路可观测 */
export interface ChatStreamHandlers {
  onThinking: ChatStreamHandler
  onContent: ChatStreamHandler
  onTool?: ToolStreamHandler
  onToolTrace?: (tool: ToolTraceItem) => void
  onRetry?: ChatStreamHandler
  onNotice?: ChatStreamHandler
  onError?: (message: string) => void
  onSession?: SessionStatusHandler
  onStream?: StreamIdHandler
  onReference?: (references: RagReference[]) => void
  onUsage?: (usage: TokenUsage) => void
  onTrace?: (ext: SessionMsgExt, rawJson: string) => void
  onArtifact?: (artifacts: ArtifactItem[]) => void
  onInteraction?: (interaction: InteractionPayload) => void
}

/** 流状态：msgId 由 stream 事件回填，lastEventId 为已处理的结果流条目 */
interface ChatStreamState {
  msgId?: number
  visitorId?: string
  lastEventId?: string
}

export function useChatStream() {
  /** 是否已被用户主动终止（终止后不再自动续传） */
  let stopped = false
  /** 当前流的取消控制器（终止时中断 fetch） */
  let controller: AbortController | null = null

  /**
   * 发送消息并流式接收：打开流 → 解析并自动续传
   */
  async function sendMessage(
    payload: {
      uuid: string
      visitorId: string
      sessionId: number
      content: string
      attachments?: SessionAttachment[]
      variables?: Record<string, string>
    },
    handlers: ChatStreamHandlers
  ): Promise<ChatStreamResult> {
    stopped = false
    controller = new AbortController()
    const reader = await chatApi.sendStream(
      payload.uuid,
      payload.visitorId,
      payload.sessionId,
      payload.content,
      payload.attachments ?? [],
      payload.variables,
      controller.signal
    )
    if (!reader) {
      throw new Error('empty stream')
    }
    return streamWithResume(reader, { visitorId: payload.visitorId }, handlers, () => stopped, controller.signal)
  }

  /**
   * 续传生成中的助手消息：从结果流起点重放全部增量（用于刷新页面/切换对话后恢复生成）
   */
  async function resumeMessage(msgId: number, handlers: ChatStreamHandlers, visitorId?: string): Promise<ChatStreamResult> {
    if (!msgId) return 'timeout'
    stopped = false
    controller = new AbortController()
    const reader = await chatApi.resumeStream(msgId, visitorId, undefined, controller.signal)
    if (!reader) return 'timeout'
    return streamWithResume(reader, { msgId, visitorId }, handlers, () => stopped, controller.signal)
  }

  /**
   * 主动终止：标记不再续传并中断当前 fetch（后端终止由调用方经 stopStream 触发）
   */
  function stopMessage() {
    stopped = true
    controller?.abort()
    controller = null
  }

  return { sendMessage, resumeMessage, stopMessage }
}

/**
 * 读取流并断线自动续传：正常结束（done/error 终态事件）返回；中断则携 msgId + lastEventId 持续续传（退避封顶 3s）
 *
 * @param initialReader 初始流（发送或续传获得）
 * @param state         流状态（stream 事件回填 msgId，内容事件推进 lastEventId）
 * @param handlers      事件回调集合（思考 / 正文 / 工具 / 提示 / 终态 / 全链路观测等）
 * @param isStopped     是否已被用户主动终止（终止即不再续传）
 * @param signal        取消信号（终止时中断 fetch）
 */
async function streamWithResume(
  initialReader: ReadableStreamDefaultReader<Uint8Array> | null,
  state: ChatStreamState,
  handlers: ChatStreamHandlers,
  isStopped: () => boolean,
  signal: AbortSignal
): Promise<ChatStreamResult> {
  let reader = initialReader
  let attempts = 0
  while (true) {
    if (isStopped()) return 'stopped'
    if (reader) {
      let terminal: ChatStreamResult | null = null
      try {
        terminal = await readStream(reader, handlers, state)
      } catch {
        // 网络中断：进入续传分支
        terminal = null
      }
      if (terminal) {
        // 正常终态：释放读锁，避免残留连接占用浏览器并发
        void reader.cancel().catch(() => {})
        return terminal
      }
      if (isStopped()) return 'stopped'
      reader = null
    }
    // 未拿到流标识（请求未被受理）无法续传，交由调用方以 DB 状态为准
    if (!state.msgId) return 'timeout'
    attempts++
    await new Promise((resolve) => setTimeout(resolve, Math.min(500 * attempts, 3000)))
    if (isStopped()) return 'stopped'
    try {
      reader = await chatApi.resumeStream(state.msgId, state.visitorId, state.lastEventId, signal)
    } catch {
      // 续传失败（断网/服务不可用）：下一轮继续退避重试
      reader = null
    }
  }
}

/**
 * 流式读取：按 `CHAT_STREAM_EVENT` 解析并逐事件回调
 *
 * Spring SseEmitter 会将含换行的内容按行拆成多条 data: 行，同一事件内的 data: 内容必须以换行连接还原，
 * 否则多行/段落（如 ## 标题 + 正文）会被拼成单行，导致 markdown 实时渲染格式错乱（而刷新后从库中读取完整内容正常）。
 *
 * @returns 终态（done/error）；未收到终态返回 null，由调用方携带 state 续传
 */
async function readStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  handlers: ChatStreamHandlers,
  state: ChatStreamState
): Promise<typeof CHAT_STREAM_EVENT.DONE | typeof CHAT_STREAM_EVENT.ERROR | null> {
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let eventName: string = CHAT_STREAM_EVENT.MESSAGE
  // 当前事件 id（结果流条目，用于断线续传）
  let eventId = ''
  // 待拼装的事件数据（同一事件内的多条 data: 行）
  let dataLines: string[] = []

  /**
   * 取 SSE 字段值：冒号后的可选单个空格是字段分隔符，不属于内容
   * （Spring 7.1+ 的 SseEmitter 输出 `data: xxx`，直接 substring 会把空格拼进增量）
   */
  const fieldValue = (line: string, length: number): string => {
    const value = line.substring(length)
    return value.startsWith(' ') ? value.substring(1) : value
  }

  /** 派发单个事件：命中终态返回终态类型，终止读取 */
  const dispatch = (data: string): typeof CHAT_STREAM_EVENT.DONE | typeof CHAT_STREAM_EVENT.ERROR | null => {
    const currentEvent = eventName
    eventName = CHAT_STREAM_EVENT.MESSAGE

    // 终态事件（done/error）：后端专用事件名，不再混入内容通道
    if (currentEvent === CHAT_STREAM_EVENT.DONE) {
      if (eventId) state.lastEventId = eventId
      return CHAT_STREAM_EVENT.DONE
    }
    if (currentEvent === CHAT_STREAM_EVENT.ERROR) {
      if (eventId) state.lastEventId = eventId
      modal.msgError(data || t('business.chat.failed'))
      handlers.onError?.(data)
      return CHAT_STREAM_EVENT.ERROR
    }
    if (!data) return null
    if (currentEvent === CHAT_STREAM_EVENT.STREAM) {
      state.msgId = Number(data)
      if (state.msgId) handlers.onStream?.(state.msgId)
      return null
    }
    if (currentEvent === CHAT_STREAM_EVENT.PING) return null
    if (currentEvent === CHAT_STREAM_EVENT.SESSION) {
      try {
        const payload = JSON.parse(data) as SessionStatusPayload
        if (payload?.sessionId && payload.status) handlers.onSession?.(payload)
      } catch {
        // 忽略无法解析的会话状态
      }
      return null
    }
    if (currentEvent === CHAT_STREAM_EVENT.THINKING) {
      handlers.onThinking(data)
    } else if (currentEvent === CHAT_STREAM_EVENT.RETRY) {
      handlers.onRetry?.(data)
    } else if (currentEvent === CHAT_STREAM_EVENT.NOTICE) {
      handlers.onNotice?.(data)
    } else if (currentEvent === CHAT_STREAM_EVENT.REFERENCE) {
      try {
        const refs = JSON.parse(data) as RagReference[]
        if (Array.isArray(refs)) handlers.onReference?.(refs)
      } catch {
        // 忽略非法 JSON
      }
    } else if (currentEvent === CHAT_STREAM_EVENT.TOOL) {
      try {
        const parsed = JSON.parse(data)
        if (parsed && typeof parsed === 'object' && 'callId' in parsed) {
          handlers.onToolTrace?.(parsed as ToolTraceItem)
        } else {
          handlers.onTool?.(data)
        }
      } catch {
        handlers.onTool?.(data)
      }
    } else if (currentEvent === CHAT_STREAM_EVENT.USAGE) {
      try {
        const usage = JSON.parse(data) as TokenUsage
        if (usage) handlers.onUsage?.(usage)
      } catch {
        // 忽略非法 JSON
      }
    } else if (currentEvent === CHAT_STREAM_EVENT.ARTIFACT) {
      try {
        const artifacts = JSON.parse(data) as ArtifactItem[]
        if (Array.isArray(artifacts)) handlers.onArtifact?.(artifacts)
      } catch {
        // 忽略非法 JSON
      }
    } else if (currentEvent === CHAT_STREAM_EVENT.INTERACTION) {
      try {
        const interaction = JSON.parse(data) as InteractionPayload
        if (interaction && Array.isArray(interaction.questions)) handlers.onInteraction?.(interaction)
      } catch {
        // 忽略非法 JSON
      }
    } else if (currentEvent === CHAT_STREAM_EVENT.TRACE) {
      try {
        const ext = JSON.parse(data) as SessionMsgExt
        if (ext) handlers.onTrace?.(ext, data)
      } catch {
        // 忽略非法 JSON
      }
    } else {
      handlers.onContent(data)
    }

    // 推进结果流断点 ID，续传时从该 id 之后继续
    if (eventId) state.lastEventId = eventId
    return null
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    // 按 SSE 行切分（兼容 \r\n / \r / \n），末尾不完整行留在 buffer 下次拼接
    const lines = buffer.split(/\r\n|\r|\n/)
    buffer = lines.pop() || ''
    for (const line of lines) {
      // 空行为事件结束标志：拼装完整内容后统一派发
      if (line === '') {
        if (dataLines.length > 0 || eventName === CHAT_STREAM_EVENT.DONE || eventName === CHAT_STREAM_EVENT.ERROR) {
          const data = dataLines.join('\n')
          dataLines = []
          const terminal = dispatch(data)
          if (terminal) return terminal
        }
        eventId = ''
        continue
      }
      if (line.startsWith('event:')) {
        eventName = fieldValue(line, 6).trim()
        continue
      }
      if (line.startsWith('id:')) {
        eventId = fieldValue(line, 3).trim()
        continue
      }
      if (line.startsWith('data:')) {
        // 仅去掉字段分隔符空格，保留内容自身的前导空格与空行/缩进（多行内容由 join('\n') 还原）
        dataLines.push(fieldValue(line, 5))
        continue
      }
      // 忽略其它字段（retry / 注释行等）
    }
  }
  // 流结束兜底：派发未以空行收尾的残留数据（如最后一个事件未换行结尾）
  if (dataLines.length > 0 || eventName === CHAT_STREAM_EVENT.DONE || eventName === CHAT_STREAM_EVENT.ERROR) {
    return dispatch(dataLines.join('\n'))
  }
  return null
}
