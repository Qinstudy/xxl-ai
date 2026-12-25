/*
 * chat/main/sessionService 单元测试（基于真实内存 SQLite / Drizzle）：
 *   - 设计意图：
 *     1. 会话 CRUD 与项目/Agent 必填校验，schedule / bot 默认 autonomous；
 *     2. startTurn / replaceTurnMessages / appendTurnMessages / appendTurnNotice / appendTurnToolEvent 全链路落库；
 *     3. 按需加载：getConversation / getConversationMessages 分页钳位 / listMessageEvents；
 *     4. 历史重建（含多模态附件内联 vs 路径回退）、摘要游标计数、跨会话增量记忆消息；
 *     5. 删除消息级联与摘要清理、启动中断结算、附件越界校验、删除会话事务级联；
 *   - 已锁定缺陷：
 *     - DEFECT-C02（P2）：updateSession 仅对 schedule 强制 autonomous，bot 会话库列会被写脏为 ask-user；
 *     - DEFECT-C03（P1）：eventStatusOf 将 stopReason='length'（truncated）误标为 error，漏计步数；
 *     - DEFECT-H14（P0）：真实 SQLite 联调 runTurn 锁定多轮历史上下文丢失（修复见 PR #18）。
 * @author xxl-ai-desk 2026-12-23
 */

import { writeFileSync } from 'fs'
import { join } from 'path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const testState = vi.hoisted(() => ({
  projectDir: '',
  skillsDir: '',
  developerMode: false
}))

const mocks = vi.hoisted(() => ({
  disposeTerminalsBySession: vi.fn(),
  abortAgent: vi.fn(),
  clearSessionPermissions: vi.fn(),
  evictAgent: vi.fn(),
  isTurnRunning: vi.fn(() => false),
  prepareRuntime: vi.fn(async () => undefined),
  runTurnRuntime: vi.fn(),
  maybeCompressSession: vi.fn(async () => undefined),
  maybeGenerateMemory: vi.fn(async () => undefined)
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => testState.skillsDir
}))

vi.mock('@modules/toolPanel/terminal/main', () => ({
  disposeTerminalsBySession: mocks.disposeTerminalsBySession
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: '测试项目', path: testState.projectDir } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) =>
    id === 1
      ? {
          id: 1,
          name: '默认助手',
          systemPrompt: '你是助手',
          skillIds: [],
          mcpIds: [],
          kbIds: [],
          tools: { fileTerminal: true, browser: false, interaction: true }
        }
      : null
}))

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({
    language: 'zh',
    developerMode: testState.developerMode,
    memoryEnabled: false,
    sessionDefaults: { providerId: 1, modelId: 'chat-basic' }
  })
}))

vi.mock('@modules/harness/main/runtime/host', () => ({
  abortAgent: mocks.abortAgent,
  clearSessionPermissions: mocks.clearSessionPermissions,
  evictAgent: mocks.evictAgent,
  isTurnRunning: mocks.isTurnRunning,
  prepareRuntime: mocks.prepareRuntime,
  runTurnRuntime: mocks.runTurnRuntime
}))

vi.mock('@modules/harness/main/session/summary', () => ({
  maybeCompressSession: mocks.maybeCompressSession
}))

vi.mock('@modules/harness/main/memory/trigger', () => ({
  maybeGenerateMemory: mocks.maybeGenerateMemory
}))

import { getDb, initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { messageEventTable, messageTable, sessionTable } from '@modules/chat/main/schema'
import {
  appendTurnMessages,
  appendTurnNotice,
  appendTurnToolEvent,
  countSessionsByAgents,
  countTurnsAfter,
  createSession,
  deleteMessages,
  deleteSession,
  getConversation,
  getConversationMessages,
  getSession,
  getSessionSummary,
  isSessionRemoved,
  listHistoryMessages,
  listHistoryMessagesAfter,
  listMessageEvents,
  listMessages,
  listNewProjectMessages,
  listSessionIdsByAgent,
  listSessionIdsByProject,
  listSessions,
  listSessionsByProject,
  replaceTurnMessages,
  saveSessionSummary,
  settleInterruptedSessions,
  startTurn,
  updateSession,
  updateSessionStatus,
  validateSessionAttachments
} from '@modules/chat/main/sessionService'
import { saveSessionContextUsage, setSessionMetricsSink } from '@modules/chat/main/metricsService'
import { configureHarness } from '@modules/harness/main/wiring'
import { runTurn } from '@modules/harness/main/loop/turn'
import type { RunAgentInput } from '@modules/harness/shared/protocol'
import { createTempDir, type TempWorkspace } from '../../../helpers/tempDir'
import { makeAssistantTurnInput, makeToolResultTurnInput } from '../../../helpers/sqlite'
import { createProviderConfig } from '../../../helpers/harnessFixtures'

describe('chat/main/sessionService（内存 SQLite）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-chat-svc-')
    testState.projectDir = workspace.dir
    testState.skillsDir = join(workspace.dir, 'skills')
    testState.developerMode = false
    mocks.disposeTerminalsBySession.mockReset()
    mocks.runTurnRuntime.mockReset().mockResolvedValue({ ok: true, messages: [] })
    mocks.maybeCompressSession.mockReset().mockResolvedValue(undefined)
    mocks.maybeGenerateMemory.mockReset().mockResolvedValue(undefined)
    setSessionMetricsSink(null)
    initDatabase(CHAT_DDL)
  })

  afterEach(() => {
    setSessionMetricsSink(null)
    workspace.cleanup()
  })

  it('会话 CRUD：校验项目/Agent 必填，schedule/bot 默认自主决策，支持按项目/Agent 统计', () => {
    expect(() => createSession({ projectId: 0, agentId: 1 })).toThrow()
    expect(() => createSession({ projectId: 1, agentId: 0 })).toThrow()
    expect(() => createSession({ projectId: 1, agentId: 999 })).toThrow()

    const manual = createSession({ projectId: 1, agentId: 1, title: '手动' })
    const schedule = createSession({
      projectId: 1,
      agentId: 1,
      title: '定时',
      triggerType: 'schedule',
      collaborationMode: 'ask-user'
    })
    const bot = createSession({
      projectId: 1,
      agentId: 1,
      title: 'Bot',
      triggerType: 'bot',
      collaborationMode: 'ask-user'
    })

    expect(manual.collaborationMode).toBe('ask-user')
    expect(schedule.collaborationMode).toBe('autonomous')
    expect(bot.collaborationMode).toBe('autonomous')
    expect(listSessions()).toHaveLength(3)
    expect(listSessionsByProject(1)).toHaveLength(3)
    expect(listSessionsByProject(0)).toEqual([])
    expect(listSessionIdsByProject(1)).toEqual([manual.id, schedule.id, bot.id])
    expect(listSessionIdsByAgent(1)).toEqual([manual.id, schedule.id, bot.id])
    expect(countSessionsByAgents()).toEqual({ 1: 3 })

    const updatedSchedule = updateSession(schedule.id, {
      title: '定时-新',
      collaborationMode: 'ask-user'
    })
    expect(updatedSchedule.title).toBe('定时-新')
    expect(updatedSchedule.collaborationMode).toBe('autonomous')
    expect(() => updateSession(9999, { title: 'x' })).toThrow()
  })

  /*
   * DEFECT-C02（P2）：src/modules/chat/main/sessionService.ts#L270
   * 实际缺陷：updateSession 仅判断 `existing.triggerType === 'schedule'` 锁定自主决策，
   * 更新 triggerType='bot' 会话传入 collaborationMode='ask-user' 时，数据库原始列会被写脏。
   */
  it.fails('updateSession 更新 bot 会话时数据库列应保持 autonomous（DEFECT-C02）', () => {
    const bot = createSession({ projectId: 1, agentId: 1, triggerType: 'bot' })
    updateSession(bot.id, { collaborationMode: 'ask-user' })
    const rawRow = getDb().select().from(sessionTable).where(eq(sessionTable.id, bot.id)).get()
    expect(rawRow?.collaborationMode).toBe('autonomous')
  })

  it('轮次写入生命周期：草稿保持 running、模型剥离 requestTrace、developerMode 控制 request、工具/提示/错误/RAG 事件落库', () => {
    const session = createSession({ projectId: 1, agentId: 1, title: '生命周期' })
    const turnId = startTurn(session.id, '你好', [], 1_700_000_000_000)

    expect(getSession(session.id)?.metrics.turns).toBe(1)
    const initial = listMessages(session.id)
    expect(initial).toHaveLength(2)
    expect(initial[0].role).toBe('user')
    expect(initial[0].status).toBe('completed')
    expect(initial[1].role).toBe('assistant')
    expect(initial[1].status).toBe('running')
    expect(initial[1].parentMessageId).toBe(turnId)

    /* 草稿快照不创建 model 事件且保持 running */
    replaceTurnMessages(session.id, turnId, [
      {
        role: 'assistant',
        content: '流式中…',
        data: JSON.stringify({ role: 'assistant', content: [{ type: 'text', text: '流式中…' }] })
      }
    ])
    expect(listMessageEvents(session.id, initial[1].id)).toEqual([])
    expect(listMessages(session.id)[1].status).toBe('running')

    /* developerMode=false：request 置空，response 剥离 requestTrace */
    testState.developerMode = false
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        toolCalls: [{ id: 'tc-1', name: 'mcp_docs_search', arguments: { q: 'abc' } }],
        usage: { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, totalTokens: 17 },
        durationMs: 120,
        stopReason: 'toolUse',
        requestTrace: {
          providerId: 1,
          modelId: 'chat-basic',
          contextWindow: 8192,
          httpStatus: 200,
          request: '{"secret":"big-body"}'
        }
      }),
      makeToolResultTurnInput({
        toolCallId: 'tc-1',
        toolName: 'mcp_docs_search',
        text: 'found',
        durationMs: 30,
        details: { source: 'mcp', server: 'docs', title: '搜索' }
      })
    ])

    let events = listMessageEvents(session.id, initial[1].id)
    expect(events).toHaveLength(2)
    const llm1 = JSON.parse(events[0].llmData) as { request: string; response: string }
    expect(llm1.request).toBe('')
    expect(llm1.response).not.toContain('requestTrace')
    const tool1 = JSON.parse(events[1].toolData) as {
      toolSource: string
      toolLabel: string
      args: { q: string }
    }
    expect(tool1.toolSource).toBe('mcp')
    expect(tool1.toolLabel).toBe('docs · 搜索')
    expect(tool1.args).toEqual({ q: 'abc' })

    /* 重复 toolCallId 幂等更新 + developerMode=true 保留 request */
    testState.developerMode = true
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        toolCalls: [{ id: 'tc-1', name: 'mcp_docs_search', arguments: { q: 'abc' } }],
        usage: { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, totalTokens: 17 },
        durationMs: 120,
        stopReason: 'stop',
        requestTrace: { modelId: 'chat-basic', request: '{"keep":true}' }
      }),
      makeToolResultTurnInput({
        toolCallId: 'tc-1',
        toolName: 'mcp_docs_search',
        text: 'found-v2',
        durationMs: 40,
        details: { source: 'mcp', server: 'docs', title: '搜索' }
      })
    ])
    events = listMessageEvents(session.id, initial[1].id)
    expect(events).toHaveLength(2)
    expect((JSON.parse(events[0].llmData) as { request: string }).request).toBe('{"keep":true}')
    expect((JSON.parse(events[1].toolData) as { result: string }).result).toBe('found-v2')

    /* RAG 预检索、notice、终态 error */
    appendTurnToolEvent(session.id, turnId, {
      toolCallId: 'rag-1',
      toolName: 'search_knowledge',
      toolSource: 'rag',
      result: '命中 1 条',
      stepNo: 1,
      durationMs: 15
    })
    appendTurnNotice(session.id, turnId, '已重试 1 次', 'retry', 'success')
    appendTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        text: '中断提示',
        stopReason: 'error',
        errorMessage: 'boom'
      })
    ])
    events = listMessageEvents(session.id, initial[1].id)
    expect(events.find((e) => e.eventType === 'notice' || e.eventType === 'retry')?.stepNo).toBe(1)
    expect(events.find((e) => e.eventType === 'error')?.stepNo).toBe(2)
    expect(listMessages(session.id)[1].content).toContain('中断提示')
  })

  /*
   * DEFECT-C03（P1）：src/modules/chat/main/sessionService.ts#L819-L826
   * 实际缺陷：eventStatusOf 仅将 'success' / 'aborted' 原样映射，其余状态（含 stopReason='length'
   * 对应的正常截断续写 'truncated'）一律落成 'error'，导致 metrics.steps 漏计且观测页误标红。
   */
  it.fails('stopReason=length 正常截断响应事件状态应为 success 并计入 steps（DEFECT-C03）', () => {
    const session = createSession({ projectId: 1, agentId: 1 })
    const turnId = startTurn(session.id, '长文', [], 1_700_000_000_000)
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        text: '前半段',
        stopReason: 'length',
        usage: { input: 20, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 120 },
        durationMs: 300
      })
    ])
    const assistant = listMessages(session.id)[1]
    const modelEvent = listMessageEvents(session.id, assistant.id)[0]
    expect(modelEvent.status).toBe('success')
    expect(getSession(session.id)?.metrics.steps).toBe(1)
  })

  it('会话正文按需加载、消息分页钳位、历史重建（含多模态附件）与增量记忆分组', () => {
    const session = createSession({ projectId: 1, agentId: 1, title: '分页' })
    const imgPath = join(workspace.dir, 'shot.png')
    writeFileSync(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const attachment = { name: 'shot.png', path: imgPath, size: 4, kind: 'image' as const }

    const t1 = startTurn(session.id, '看图', [attachment], 1_700_000_000_000)
    replaceTurnMessages(session.id, t1, [
      makeAssistantTurnInput({
        text: '已看到图片',
        stopReason: 'stop',
        durationMs: 50,
        timestamp: 1_700_000_001_000
      })
    ])
    const t2 = startTurn(session.id, '第二轮', [], 1_700_000_002_000)
    replaceTurnMessages(session.id, t2, [
      makeAssistantTurnInput({
        text: '第二轮回复',
        stopReason: 'stop',
        durationMs: 50,
        timestamp: 1_700_000_003_000
      })
    ])

    /* getConversation 不含事件 */
    const conv = getConversation(session.id)
    expect(conv.messages).toHaveLength(4)
    expect('events' in conv).toBe(false)

    /* 分页越界与 pageSize 钳位 */
    expect(getConversationMessages({ sessionId: 0, page: 1, pageSize: 20 })).toEqual({
      messages: [],
      total: 0,
      page: 1,
      pageSize: 20
    })
    const p1 = getConversationMessages({ sessionId: session.id, page: 0, pageSize: 2 })
    expect(p1.page).toBe(1)
    expect(p1.total).toBe(4)
    expect(p1.messages).toHaveLength(2)
    const p99 = getConversationMessages({ sessionId: session.id, page: 99, pageSize: 999 })
    expect(p99.page).toBe(1)
    expect(p99.pageSize).toBe(100)

    /* 历史重建：非多模态回退路径，多模态内联 image */
    const plainHistory = listHistoryMessages(session.id)
    expect(plainHistory.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(plainHistory[0].content).toContain('shot.png')
    expect((JSON.parse(plainHistory[0].data) as { content: unknown[] }).content).toHaveLength(1)

    const mmHistory = listHistoryMessagesAfter(session.id, 0, true)
    const mmBlocks = (JSON.parse(mmHistory[0].data) as { content: Array<{ type: string }> }).content
    expect(mmBlocks.some((b) => b.type === 'image')).toBe(true)

    expect(countTurnsAfter(session.id, 0)).toBe(2)
    expect(countTurnsAfter(session.id, t1)).toBe(1)

    const grouped = listNewProjectMessages(1, '')
    expect(grouped.total).toBe(4)
    expect(grouped.sessions[0].sessionId).toBe(session.id)
    const filtered = listNewProjectMessages(1, grouped.lastMessageTime)
    expect(filtered.total).toBe(0)
  })

  /*
   * DEFECT-H14（P0）真实 SQLite 端到端回归锁定：
   * src/modules/harness/main/loop/turn.ts#L486-L488
   * 当前分支保持 src/ 零改动，因此本用例以 it.fails 锁定；合入 PR #18 后自动提醒转为普通 it()。
   */
  it.fails('真实 SQLite 联调 runTurn 多轮对话应保留历史上下文（DEFECT-H14）', async () => {
    const session = createSession({
      title: '多轮回归',
      projectId: 1,
      agentId: 1,
      providerId: 1,
      modelId: 'chat-basic'
    })
    configureHarness({
      data: {
        getSession: (sid) => {
          const s = getSession(sid)
          return s
            ? {
                id: s.id,
                title: s.title,
                projectId: s.projectId,
                agentId: s.agentId,
                providerId: s.providerId,
                modelId: s.modelId,
                reasoningLevel: s.reasoningLevel,
                resourcePermission: s.resourcePermission
              }
            : null
        },
        getSessionSummary,
        getAgent: () => ({
          id: 1,
          name: '默认助手',
          systemPrompt: '你是助手',
          skillIds: [],
          mcpIds: [],
          kbIds: [],
          tools: { fileTerminal: true, browser: false, interaction: true }
        }),
        getProject: () => ({ id: 1, path: workspace.dir }),
        getProvider: () => createProviderConfig(),
        getMemoryState: () => ({ content: '', lastMessageTime: '', updateTime: '' }),
        listSkills: () => [],
        listMcpServers: () => [],
        getSettings: () => ({
          language: 'zh',
          memoryEnabled: false,
          sessionDefaults: { providerId: 1, modelId: 'chat-basic' }
        }),
        getRuntimePath: () => '',
        getMcpRuntimePath: () => '',
        getSkillsDir: () => testState.skillsDir,
        retrieveKnowledge: async () => ({ hits: [], degraded: [] })
      },
      store: {
        beginTurn: startTurn,
        replaceTurnMessages,
        appendTurnMessages,
        appendTurnNotice,
        appendTurnToolEvent,
        updateSessionStatus,
        updateSessionTitle: (sid, title) => {
          updateSession(sid, { title })
        },
        saveContextUsage: saveSessionContextUsage,
        getSessionSummary,
        listHistoryMessages,
        listHistoryMessagesAfter,
        countTurnsAfter,
        saveSessionSummary,
        listNewProjectMessages,
        saveMemory: vi.fn(),
        isSessionActive: (sid) => !isSessionRemoved(sid)
      },
      events: {
        event: vi.fn(),
        interactionRequest: () => false,
        interactionCancel: vi.fn()
      }
    })

    mocks.runTurnRuntime.mockResolvedValueOnce({
      ok: true,
      messages: [
        { role: 'user', content: [{ type: 'text', text: '我叫小明' }], timestamp: 1000 },
        {
          role: 'assistant',
          content: [{ type: 'text', text: '你好小明' }],
          stopReason: 'stop',
          durationMs: 50,
          timestamp: 1010
        }
      ]
    })
    await runTurn({ sessionId: session.id, text: '我叫小明' })

    mocks.runTurnRuntime.mockResolvedValueOnce({ ok: true, messages: [] })
    await runTurn({ sessionId: session.id, text: '我叫什么？' })

    const turn2Input = mocks.runTurnRuntime.mock.calls[1][0] as RunAgentInput
    expect(turn2Input.messages).toHaveLength(2)
    expect(turn2Input.messages[0]).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: '我叫小明' }]
    })
  })

  it('deleteMessages 级联整轮与清理摘要、settleInterruptedSessions 结算遗留、validateSessionAttachments 防越界', async () => {
    const session = createSession({ projectId: 1, agentId: 1 })
    const t1 = startTurn(session.id, 'u1', [], 1_700_000_000_000)
    replaceTurnMessages(session.id, t1, [
      makeAssistantTurnInput({ text: 'a1', stopReason: 'stop', durationMs: 50 })
    ])
    const t2 = startTurn(session.id, 'u2', [], 1_700_000_001_000)
    saveSessionSummary(session.id, '旧摘要', t1)

    /* 删用户消息：整轮连带事件移除且清空覆盖游标的摘要 */
    deleteMessages(session.id, [t1])
    expect(getSessionSummary(session.id).summary).toBe('')
    expect(listMessages(session.id).map((m) => m.content)).toEqual(['u2', ''])

    /* 启动结算遗留运行态 */
    updateSessionStatus(session.id, 'waiting-confirm')
    const assistant2 = listMessages(session.id)[1]
    getDb()
      .insert(messageEventTable)
      .values({
        sessionId: session.id,
        messageId: assistant2.id,
        eventType: 'tool',
        status: 'running',
        stepNo: 1
      })
      .run()
    settleInterruptedSessions()
    expect(getSession(session.id)?.status).toBe('failed')
    expect(listMessages(session.id)[1].status).toBe('error')
    expect(listMessageEvents(session.id, assistant2.id)[0].status).toBe('aborted')

    /* 附件校验：工作区内真实文件重算 kind；越界路径直接抛错 */
    const okFile = join(workspace.dir, 'note.md')
    writeFileSync(okFile, '# hi')
    const validated = await validateSessionAttachments(session.id, [
      { name: '', path: okFile, size: 1, kind: 'image' }
    ])
    expect(validated).toEqual([{ name: 'note.md', path: okFile, size: 4, kind: 'markdown' }])
    await expect(
      validateSessionAttachments(session.id, [
        { name: 'evil.txt', path: join(workspace.dir, '..', 'evil.txt'), size: 1, kind: 'text' }
      ])
    ).rejects.toThrow()
  })

  it('deleteSession 事务级联删除并标记 removedSessionIds 与释放终端', () => {
    /* 额外占位避免污染默认自增 ID=1（removedSessionIds 为模块级单例） */
    createSession({ projectId: 1, agentId: 1, title: 'keep-1' })
    createSession({ projectId: 1, agentId: 1, title: 'keep-2' })
    const target = createSession({ projectId: 1, agentId: 1, title: 'to-delete' })
    startTurn(target.id, 'bye', [], 1_700_000_000_000)

    deleteSession(target.id)
    expect(getSession(target.id)).toBeNull()
    expect(isSessionRemoved(target.id)).toBe(true)
    expect(mocks.disposeTerminalsBySession).toHaveBeenCalledWith(String(target.id))
    expect(getDb().select().from(messageTable).where(eq(messageTable.sessionId, target.id)).all()).toEqual([])
  })
})
