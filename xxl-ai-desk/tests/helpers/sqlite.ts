/*
 * SQLite 与 chat 域单元测试夹具：
 *   - createIsolatedDbDir：为文件型 SQLite 测试提供隔离临时目录与清理入口；
 *   - makeStoredMessage / makeStoredEvent：构造完整的 DTO 测试样本；
 *   - makeAssistantTurnInput / makeToolResultTurnInput：构造供 replaceTurnMessages 消费的快照输入。
 *
 * Windows 文件锁约定：使用真实文件 SQLite 的用例在 afterEach 调用 cleanup() 前，
 * 须先将 dbFile 切为 ':memory:' 并执行一次 initDatabase(CHAT_DDL) 关闭旧文件句柄，避免 EBUSY。
 * @author xxl-ai-desk 2026-12-23
 */

import { join } from 'path'
import type { UsageLike } from '@modules/common/shared/model'
import type { StoredMessage, StoredMessageEvent } from '@modules/chat/shared'
import type { TurnMessageInput } from '@modules/chat/main/sessionService'
import { createTempDir } from './tempDir'

export interface IsolatedDbWorkspace {
  dir: string
  dbFile: string
  skillsDir: string
  cleanup: () => void
}

/* 创建隔离数据库目录（文件库 + 技能库均落在此目录内） */
export function createIsolatedDbDir(prefix = 'desk-db-'): IsolatedDbWorkspace {
  const temp = createTempDir(prefix)
  return {
    dir: temp.dir,
    dbFile: join(temp.dir, 'xxl-ai-desk.sqlite'),
    skillsDir: join(temp.dir, 'skills'),
    cleanup: temp.cleanup
  }
}

/* 构造 StoredMessage 样本 */
export function makeStoredMessage(overrides: Partial<StoredMessage> = {}): StoredMessage {
  return {
    id: 2,
    sessionId: 1,
    parentMessageId: 1,
    role: 'assistant',
    source: null,
    visible: true,
    status: 'success',
    content: '',
    attachments: [],
    error: '',
    startedAt: '2026-12-23T08:00:00.000Z',
    endedAt: '2026-12-23T08:00:01.000Z',
    addTime: '2026-12-23T08:00:00.000Z',
    updateTime: '2026-12-23T08:00:01.000Z',
    ...overrides
  }
}

/* 构造 StoredMessageEvent 样本 */
export function makeStoredEvent(overrides: Partial<StoredMessageEvent> = {}): StoredMessageEvent {
  return {
    id: 1,
    sessionId: 1,
    messageId: 2,
    eventType: 'model',
    status: 'success',
    stepNo: 1,
    llmData: '{}',
    toolData: '{}',
    tokenData: '{}',
    notice: '',
    error: '',
    durationMs: 100,
    startedAt: '2026-12-23T08:00:00.000Z',
    endedAt: '2026-12-23T08:00:00.100Z',
    addTime: '2026-12-23T08:00:00.100Z',
    updateTime: '2026-12-23T08:00:00.100Z',
    ...overrides
  }
}

export interface AssistantTurnInputOptions {
  text?: string
  thinking?: string
  toolCalls?: Array<{ id: string; name: string; arguments?: unknown }>
  usage?: UsageLike
  durationMs?: number
  stopReason?: string
  errorMessage?: string
  timestamp?: number
  requestTrace?: {
    providerId?: number
    modelId?: string
    contextWindow?: number
    httpStatus?: number
    request?: string
    contextBreakdown?: { systemTokens: number; toolTokens: number; messageTokens: number } | null
  }
}

/* 构造助手 TurnMessageInput（可按需附带思考、工具调用、usage 与 requestTrace） */
export function makeAssistantTurnInput(options: AssistantTurnInputOptions = {}): TurnMessageInput {
  const parts: Array<Record<string, unknown>> = []
  if (options.thinking) {
    parts.push({ type: 'thinking', thinking: options.thinking })
  }
  if (options.text) {
    parts.push({ type: 'text', text: options.text })
  }
  for (const call of options.toolCalls ?? []) {
    parts.push({
      type: 'toolCall',
      id: call.id,
      name: call.name,
      arguments: call.arguments ?? {}
    })
  }
  const timestamp = options.timestamp ?? 1_700_000_000_000
  const raw: Record<string, unknown> = {
    role: 'assistant',
    content: parts,
    timestamp
  }
  if (options.stopReason !== undefined) {
    raw.stopReason = options.stopReason
  }
  if (options.errorMessage !== undefined) {
    raw.errorMessage = options.errorMessage
  }
  if (options.usage !== undefined) {
    raw.usage = options.usage
  }
  if (options.durationMs !== undefined) {
    raw.durationMs = options.durationMs
  }
  if (options.requestTrace !== undefined) {
    raw.requestTrace = options.requestTrace
  }
  return {
    role: 'assistant',
    content: options.text ?? '',
    data: JSON.stringify(raw),
    timestamp
  }
}

export interface ToolResultTurnInputOptions {
  toolCallId: string
  toolName?: string
  text?: string
  isError?: boolean
  details?: unknown
  durationMs?: number
  timestamp?: number
}

/* 构造工具结果 TurnMessageInput */
export function makeToolResultTurnInput(options: ToolResultTurnInputOptions): TurnMessageInput {
  const text = options.text ?? ''
  const timestamp = options.timestamp ?? 1_700_000_000_500
  const raw: Record<string, unknown> = {
    role: 'toolResult',
    toolCallId: options.toolCallId,
    toolName: options.toolName ?? 'read',
    content: [{ type: 'text', text }],
    isError: Boolean(options.isError),
    durationMs: options.durationMs ?? 20,
    timestamp
  }
  if (options.details !== undefined) {
    raw.details = options.details
  }
  return {
    role: 'toolResult',
    content: text,
    data: JSON.stringify(raw),
    timestamp
  }
}
