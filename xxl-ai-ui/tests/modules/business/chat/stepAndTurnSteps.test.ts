/*
 * Chat 步骤注册表（step / stepView / streamEvent / useToolView）与 turnSteps 状态机单元测试（含 DEFECT-C28 锁定）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '@/i18n'
import { STEP_KINDS, isToolKind } from '@/modules/business/chat/types/step'
import { CHAT_STREAM_EVENT } from '@/modules/business/chat/config/streamEvent'
import {
  resolveToolStepKind,
  stepChatVisible,
  stepDetail,
  stepIcon,
  stepSeparator,
  stepTitle
} from '@/modules/business/chat/config/stepView'
import { toolArgsText, toolView } from '@/modules/business/chat/composables/useToolView'
import {
  appendContent,
  appendNotice,
  applyThinking,
  applyTool,
  buildMessageSteps,
  resetLiveTurn
} from '@/modules/business/chat/utils/turnSteps'
import type { ChatMessage } from '@/modules/business/chat/types'
import type { SessionEvent, SessionMessage } from '@/modules/business/session/types'

describe('step / stepView / streamEvent / useToolView', () => {
  beforeEach(() => {
    setLang('zh')
  })

  /* 13 种 StepKind、8 工具 vs 5 非工具、10 种 SSE 事件与注册表映射 */
  it('verifies 13 step kinds, tool classification, registry and 10 SSE events', () => {
    expect(STEP_KINDS).toHaveLength(13)
    expect(STEP_KINDS.filter((k) => isToolKind(k))).toHaveLength(8)
    expect(STEP_KINDS.filter((k) => !isToolKind(k))).toHaveLength(5)
    expect(Object.values(CHAT_STREAM_EVENT)).toHaveLength(10)

    expect(resolveToolStepKind('mcp', 'calc')).toBe('mcpTool')
    expect(resolveToolStepKind('rag', 'KnowledgeRetrieval')).toBe('ragSearch')
    expect(resolveToolStepKind('builtin', 'Read')).toBe('fileRead')
    expect(resolveToolStepKind('builtin', 'Write')).toBe('fileWrite')
    expect(resolveToolStepKind('builtin', 'Edit')).toBe('fileEdit')
    expect(resolveToolStepKind('builtin', 'Bash')).toBe('runCommand')
    expect(resolveToolStepKind('builtin', 'Skill')).toBe('skillLoad')
    expect(resolveToolStepKind('builtin', 'Other')).toBe('unknownTool')

    expect(stepSeparator('ragSearch')).toBe('·')
    expect(stepSeparator('fileRead')).toBe('')
    expect(stepTitle('ragSearch')).toBeTruthy()
    expect(stepIcon('fileRead')).toBeTruthy()
    expect(stepChatVisible('thinking')).toBe(true)

    expect(stepDetail('ragSearch', { query: 'hello' }, 'KB-01')).toBe('KB-01')
    expect(stepDetail('runCommand', { command: 'x'.repeat(100) }).endsWith('…')).toBe(true)
    expect(stepDetail('fileRead', { filePath: 'tmp/a.txt' })).toBe('tmp/a.txt')
    expect(stepDetail('skillLoad', { name: 'demo' })).toBe('demo / SKILL.md')

    expect(toolArgsText('{"a":1}')).toContain('\n  "a": 1\n')
    expect(toolArgsText('not-json')).toBe('not-json')
    const view = toolView({
      id: 't1',
      kind: 'fileRead',
      status: 'success',
      args: '{bad',
      startedAt: 0
    })
    expect(view.title).toBeTruthy()
  })
})

describe('turnSteps.ts', () => {
  /* buildMessageSteps：ragSearch 步骤前置、工具 error 提升、final 标记与无事件兜底 */
  it('builds consistent steps with ragSearch first, error bubbling and final flag', () => {
    const msg: SessionMessage = {
      id: 100,
      role: 'assistant',
      status: 'success',
      content: '最终回答'
    }
    const events: SessionEvent[] = [
      {
        id: 1,
        messageId: 100,
        stepNo: 1,
        eventType: 'model',
        status: 'success',
        llmData: JSON.stringify({
          reasoning: '先思考',
          response: JSON.stringify({ content: [{ type: 'text', text: '过程正文' }] })
        })
      },
      {
        id: 2,
        messageId: 100,
        stepNo: 1,
        eventType: 'tool',
        status: 'success',
        toolData: JSON.stringify({ id: 'r1', source: 'rag', name: 'KnowledgeRetrieval', label: 'KB-1', args: '{"query":"q"}' })
      },
      {
        id: 3,
        messageId: 100,
        stepNo: 1,
        eventType: 'tool',
        status: 'error',
        toolData: JSON.stringify({ id: 't1', source: 'builtin', name: 'Bash', args: '{"command":"ls"}' })
      },
      {
        id: 4,
        messageId: 100,
        stepNo: 2,
        eventType: 'model',
        status: 'success',
        llmData: JSON.stringify({
          response: JSON.stringify({ content: [{ type: 'text', text: '最终回答' }] })
        })
      }
    ]

    const steps = buildMessageSteps(msg, events)
    expect(steps).toHaveLength(2)
    // 同一步骤内 ragSearch 必须稳定前置
    expect(steps[0].items.map((i) => i.kind)).toEqual(['ragSearch', 'thinking', 'answer', 'runCommand'])
    // 工具 error 将步骤状态提升为 error
    expect(steps[0].status).toBe('error')
    expect(steps[1].items[0].final).toBe(true)

    // 无事件但有 content 时兜底为 step 1 回答
    const fallback = buildMessageSteps({ id: 101, role: 'assistant', status: 'success', content: '兜底' }, [])
    expect(fallback).toHaveLength(1)
    expect(fallback[0].items[0].kind).toBe('answer')
    expect(fallback[0].items[0].final).toBe(true)
  })

  /* 实时流 4 函数：思考归并、工具降级正文、ragSearch 不拆步、retry 清空最终正文 */
  it('updates live turn steps consistently across thinking, rag, tool, content and notice', () => {
    const turn: ChatMessage = { id: 1, role: 'assistant', content: '', status: 'running', steps: [] }

    applyThinking(turn, JSON.stringify({ eventId: 10, stepNo: 1, delta: '思考A' }))
    applyThinking(turn, JSON.stringify({ eventId: 10, stepNo: 1, delta: '思考B' }))
    expect(turn.steps![0].items[0].result).toBe('思考A思考B')

    applyTool(turn, JSON.stringify({ stepNo: 1, id: 'rag-1', source: 'rag', name: 'KnowledgeRetrieval', status: 'running', label: 'KB' }))
    appendContent(turn, '先答一半')
    // ragSearch 不算轮次分界，正文继续留在 step 1
    expect(turn.steps).toHaveLength(1)
    expect(turn.content).toBe('先答一半')

    // 真实工具开始 -> 降级正文为过程并清空 turn.content
    applyTool(turn, JSON.stringify({ stepNo: 1, id: 'tool-1', source: 'builtin', name: 'Read', status: 'running', args: '{"path":"a.ts"}' }))
    expect(turn.content).toBe('')
    expect(turn.steps![0].items.find((i) => i.kind === 'answer')?.final).toBeFalsy()

    // 跨步骤 upsert 工具结束态
    applyTool(turn, JSON.stringify({ stepNo: 1, id: 'tool-1', source: 'builtin', name: 'Read', status: 'success', result: 'ok', durationMs: 25 }))
    expect(turn.steps![0].items.find((i) => i.toolCallId === 'tool-1')?.status).toBe('success')

    appendContent(turn, '新的回答')
    expect(turn.steps).toHaveLength(2)
    expect(turn.content).toBe('新的回答')

    appendNotice(turn, JSON.stringify({ eventId: 99, stepNo: 2, text: '重试中' }), true)
    expect(turn.content).toBe('')

    resetLiveTurn(turn)
    expect(turn.steps).toEqual([])
    expect(turn.content).toBe('')
  })

  /* DEFECT-C28：applyThinking / appendNotice 收到显式新 stepNo=2 时误挂入 step 1 */
  it.fails('DEFECT-C28: applyThinking 收到显式 stepNo=2 时应新建 step 2', () => {
    const turn: ChatMessage = { id: 1, role: 'assistant', content: '', status: 'running', steps: [] }
    applyThinking(turn, JSON.stringify({ eventId: 1, stepNo: 1, delta: 's1' }))
    applyThinking(turn, JSON.stringify({ eventId: 2, stepNo: 2, delta: 's2' }))
    expect(turn.steps).toHaveLength(2)
    expect(turn.steps![1].stepNo).toBe(2)
  })
})
