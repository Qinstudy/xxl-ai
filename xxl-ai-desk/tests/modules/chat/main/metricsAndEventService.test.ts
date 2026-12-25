/*
 * chat/main/metricsService & eventService 单元测试（内存 SQLite）：
 *   - 设计意图：
 *     1. 增量指标投影与 sink 推送；
 *     2. ensureSessionMetrics 检测水位落后/轮次失配自动重建，从最近成功模型事件恢复 context；
 *     3. eventService 仅清理 llm_data.request，永久保留 llm_data.response 与 tool_data；
 *   - 已锁定缺陷：
 *     - DEFECT-C01（P2）：删除会话全部消息触发 rebuildSessionMetrics 后残留旧 contextJson（未归零）。
 * @author xxl-ai-desk 2026-12-23
 */

import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => testState.skillsDir
}))

vi.mock('@modules/toolPanel/terminal/main', () => ({
  disposeTerminalsBySession: vi.fn()
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: '测试项目', path: 'C:/proj' } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1 } : null)
}))

vi.mock('@modules/settings/settings/main', () => ({
  getSettings: () => ({ developerMode: true, language: 'zh' })
}))

import { getDb, initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { messageEventTable, sessionTable } from '@modules/chat/main/schema'
import {
  createSession,
  deleteMessages,
  getSession,
  listMessageEvents,
  listMessages,
  replaceTurnMessages,
  startTurn
} from '@modules/chat/main/sessionService'
import {
  ensureSessionMetrics,
  rebuildSessionMetrics,
  saveSessionContextUsage,
  setSessionMetricsSink
} from '@modules/chat/main/metricsService'
import {
  clearAllEventRequests,
  purgeExpiredEventPayloads
} from '@modules/chat/main/eventService'
import type { SessionMetricsEvent } from '@modules/chat/shared'
import { createTempDir, type TempWorkspace } from '../../../helpers/tempDir'
import { makeAssistantTurnInput, makeToolResultTurnInput } from '../../../helpers/sqlite'

const testState = vi.hoisted(() => ({
  skillsDir: ''
}))

describe('chat/main/metricsService & eventService（内存 SQLite）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-chat-metrics-')
    testState.skillsDir = workspace.dir
    setSessionMetricsSink(null)
    initDatabase(CHAT_DDL)
  })

  afterEach(() => {
    setSessionMetricsSink(null)
    workspace.cleanup()
  })

  it('增量指标聚合、sink 推送、saveSessionContextUsage 与水位失配自动重建', () => {
    const snapshots: SessionMetricsEvent[] = []
    setSessionMetricsSink((payload) => snapshots.push(payload))

    const session = createSession({ projectId: 1, agentId: 1 })
    const turnId = startTurn(session.id, '统计测试', [], 1_700_000_000_000)
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        toolCalls: [{ id: 'tc-1', name: 'read', arguments: { path: 'a.txt' } }],
        usage: { input: 100, cacheRead: 20, cacheWrite: 5, output: 30, reasoning: 10, totalTokens: 155 } as never,
        durationMs: 250,
        stopReason: 'stop',
        requestTrace: {
          contextWindow: 16384,
          request: '{"msg":"hi"}',
          contextBreakdown: { systemTokens: 40, toolTokens: 30, messageTokens: 85 }
        }
      }),
      makeToolResultTurnInput({ toolCallId: 'tc-1', toolName: 'read', text: 'ok', durationMs: 40 })
    ])

    let loaded = getSession(session.id)!
    expect(loaded.metrics).toMatchObject({
      turns: 1,
      steps: 1,
      modelMs: 250,
      toolMs: 40,
      inputTokens: 100,
      cacheReadTokens: 20,
      cacheWriteTokens: 5,
      outputTokens: 30,
      reasoningTokens: 10,
      totalTokens: 155
    })
    expect(loaded.metrics.lastEventId).toBeGreaterThan(0)
    expect(snapshots.length).toBeGreaterThanOrEqual(2)

    saveSessionContextUsage(session.id, 155, 16384, {
      systemTokens: 40,
      toolTokens: 30,
      messageTokens: 85
    })
    expect(getSession(session.id)?.context).toEqual({
      used: 155,
      window: 16384,
      breakdown: { systemTokens: 40, toolTokens: 30, messageTokens: 85 }
    })

    /* 人为将 metrics_json 置空，验证 ensureSessionMetrics 自动触发全量重建并恢复 context */
    getDb()
      .update(sessionTable)
      .set({ metricsJson: '{}', contextJson: '{}' })
      .where(eq(sessionTable.id, session.id))
      .run()
    ensureSessionMetrics(session.id)

    loaded = getSession(session.id)!
    expect(loaded.metrics.turns).toBe(1)
    expect(loaded.metrics.steps).toBe(1)
    expect(loaded.context).toEqual({
      used: 155,
      window: 16384,
      breakdown: { systemTokens: 40, toolTokens: 30, messageTokens: 85 }
    })

    /* 手动重建幂等 */
    rebuildSessionMetrics(session.id)
    expect(getSession(session.id)?.metrics).toEqual(loaded.metrics)
  })

  /*
   * DEFECT-C01（P2）：src/modules/chat/main/metricsService.ts#L316 & #L328-L333
   * 实际缺陷：rebuildSessionMetrics 在会话已无任何成功模型事件时，latestContextOf 回退保留
   * row.contextJson（旧值），导致删除全部消息后 context.used 仍不为 0。
   */
  it.fails('删除全部消息并重建指标后 context 应归零（DEFECT-C01）', () => {
    const session = createSession({ projectId: 1, agentId: 1 })
    const turnId = startTurn(session.id, 'u1', [], 1_700_000_000_000)
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        text: 'a1',
        stopReason: 'stop',
        usage: { input: 50, output: 25, cacheRead: 0, cacheWrite: 0, totalTokens: 75 },
        durationMs: 100
      })
    ])
    saveSessionContextUsage(session.id, 75, 8192, {
      systemTokens: 10,
      toolTokens: 10,
      messageTokens: 55
    })
    deleteMessages(session.id, [turnId])
    expect(getSession(session.id)?.context.used).toBe(0)
  })

  it('eventService：purgeExpiredEventPayloads 与 clearAllEventRequests 仅清理 request，保留 response 与 tool_data', () => {
    const session = createSession({ projectId: 1, agentId: 1 })
    const turnId = startTurn(session.id, '事件清理', [], 1_700_000_000_000)
    replaceTurnMessages(session.id, turnId, [
      makeAssistantTurnInput({
        text: 'old',
        stopReason: 'stop',
        durationMs: 50,
        toolCalls: [{ id: 'tc-old', name: 'read', arguments: { path: 'a.txt' } }],
        requestTrace: { modelId: 'm1', request: '{"old":true}' }
      }),
      makeToolResultTurnInput({ toolCallId: 'tc-old', toolName: 'read', text: 'tool-keep' })
    ])
    const assistant = listMessages(session.id)[1]
    const [oldModel, toolEvent] = listMessageEvents(session.id, assistant.id)

    /* 再插入一条近期模型事件 */
    const recentTurn = startTurn(session.id, '近期', [], Date.now())
    replaceTurnMessages(session.id, recentTurn, [
      makeAssistantTurnInput({
        text: 'recent',
        stopReason: 'stop',
        durationMs: 50,
        requestTrace: { modelId: 'm1', request: '{"recent":true}' }
      })
    ])
    const recentAssistant = listMessages(session.id)[3]
    const [recentModel] = listMessageEvents(session.id, recentAssistant.id)

    /* 把第一条模型事件 add_time 改到 10 天前 */
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
    getDb()
      .update(messageEventTable)
      .set({ addTime: tenDaysAgo })
      .where(eq(messageEventTable.id, oldModel.id))
      .run()

    purgeExpiredEventPayloads()
    const afterPurgeOld = listMessageEvents(session.id, assistant.id)[0]
    const afterPurgeRecent = listMessageEvents(session.id, recentAssistant.id)[0]
    const afterPurgeOldLlm = JSON.parse(afterPurgeOld.llmData) as { request: string; response: string }
    const afterPurgeRecentLlm = JSON.parse(afterPurgeRecent.llmData) as { request: string; response: string }
    expect(afterPurgeOldLlm.request).toBe('')
    expect(afterPurgeOldLlm.response).toContain('old')
    expect(afterPurgeRecentLlm.request).toBe('{"recent":true}')
    expect(listMessageEvents(session.id, assistant.id)[1].toolData).toBe(toolEvent.toolData)

    /* clearAllEventRequests 清空剩余非空 request 且幂等 */
    clearAllEventRequests()
    clearAllEventRequests()
    const finalRecentLlm = JSON.parse(
      listMessageEvents(session.id, recentAssistant.id)[0].llmData
    ) as { request: string; response: string }
    expect(finalRecentLlm.request).toBe('')
    expect(finalRecentLlm.response).toContain('recent')
    expect(listMessageEvents(session.id, assistant.id)[1].toolData).toContain('tool-keep')
  })
})
