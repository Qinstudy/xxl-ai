/*
 * chat/shared 单元测试：metrics 指标/上下文序列化与归一、step 工具步骤类型映射。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import {
  EMPTY_SESSION_CONTEXT,
  EMPTY_SESSION_METRICS,
  parseSessionContext,
  parseSessionMetrics,
  serializeSessionContext,
  serializeSessionMetrics
} from '@modules/chat/shared/metrics'
import { resolveToolStepKind } from '@modules/chat/shared/step'

describe('chat/shared/metrics', () => {
  it('正常指标 JSON 往返序列化并向下取整正数、非法值归零', () => {
    const raw = JSON.stringify({
      turns: 2.9,
      steps: 5,
      modelMs: -10,
      toolMs: 'NaN',
      inputTokens: 100.7,
      cacheReadTokens: 20,
      cacheWriteTokens: null,
      outputTokens: 30,
      reasoningTokens: 12,
      totalTokens: 162,
      lastEventId: 8
    })
    const parsed = parseSessionMetrics(raw)
    expect(parsed).toEqual({
      turns: 2,
      steps: 5,
      modelMs: 0,
      toolMs: 0,
      inputTokens: 100,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
      outputTokens: 30,
      reasoningTokens: 12,
      totalTokens: 162,
      lastEventId: 8
    })
    expect(parseSessionMetrics(serializeSessionMetrics(parsed))).toEqual(parsed)
  })

  it('空串或损坏 JSON 回退到空指标与空上下文', () => {
    expect(parseSessionMetrics('')).toEqual(EMPTY_SESSION_METRICS)
    expect(parseSessionMetrics('{bad')).toEqual(EMPTY_SESSION_METRICS)
    expect(parseSessionContext('')).toEqual(EMPTY_SESSION_CONTEXT)
    expect(parseSessionContext('{bad')).toEqual(EMPTY_SESSION_CONTEXT)
  })

  it('上下文快照解析区分 breakdown 为 null 与含分项对象', () => {
    expect(parseSessionContext(JSON.stringify({ used: 50.8, window: -1, breakdown: null }))).toEqual({
      used: 50,
      window: 0,
      breakdown: null
    })
    const withBreakdown = {
      used: 1200,
      window: 8192,
      breakdown: { systemTokens: 200, toolTokens: 300, messageTokens: 700 }
    }
    expect(parseSessionContext(serializeSessionContext(withBreakdown))).toEqual(withBreakdown)
  })
})

describe('chat/shared/step#resolveToolStepKind', () => {
  it('优先识别 rag 与 mcp 来源/前缀', () => {
    expect(resolveToolStepKind('rag', 'search_knowledge')).toBe('ragSearch')
    expect(resolveToolStepKind('mcp', 'query')).toBe('mcpTool')
    expect(resolveToolStepKind('builtin', 'mcp_docs_search')).toBe('mcpTool')
  })

  it('准确映射内置工具与动作式浏览器三工具', () => {
    expect(resolveToolStepKind('builtin', 'read')).toBe('fileRead')
    expect(resolveToolStepKind('builtin', 'write')).toBe('fileWrite')
    expect(resolveToolStepKind('builtin', 'edit')).toBe('fileEdit')
    expect(resolveToolStepKind('builtin', 'bash')).toBe('runCommand')
    expect(resolveToolStepKind('builtin', 'read_skill')).toBe('skillLoad')
    expect(resolveToolStepKind('builtin', 'ask_user')).toBe('askUser')

    /* browser_open 缺省 action 兜底 browserOpen */
    expect(resolveToolStepKind('builtin', 'browser_open')).toBe('browserOpen')
    expect(resolveToolStepKind('builtin', 'browser_open', { action: 'goto' })).toBe('browserOpen')
    expect(resolveToolStepKind('builtin', 'browser_open', { action: 'wait' })).toBe('browserWait')

    /* browser_read */
    expect(resolveToolStepKind('builtin', 'browser_read', { action: 'read' })).toBe('browserRead')
    expect(resolveToolStepKind('builtin', 'browser_read', { action: 'snapshot' })).toBe('browserSnapshot')
    expect(resolveToolStepKind('builtin', 'browser_read', { action: 'screenshot' })).toBe('browserScreenshot')
    expect(resolveToolStepKind('builtin', 'browser_read', { action: 'inspect' })).toBe('browserInspect')

    /* browser_operate */
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'click' })).toBe('browserClick')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'fill' })).toBe('browserFill')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'type' })).toBe('browserKeyboard')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'press' })).toBe('browserKeyboard')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'hover' })).toBe('browserMove')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'drag' })).toBe('browserDrag')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'scroll' })).toBe('browserScroll')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'upload' })).toBe('browserUpload')
    expect(resolveToolStepKind('builtin', 'browser_operate', { action: 'dialog' })).toBe('browserDialog')
  })

  it('未知工具名与非法/数组 args 回落 unknownTool', () => {
    expect(resolveToolStepKind('builtin', 'mystery_tool')).toBe('unknownTool')
    expect(resolveToolStepKind('builtin', 'browser_operate', ['click'])).toBe('unknownTool')
    expect(resolveToolStepKind('builtin', 'browser_read', { action: 'unknown' })).toBe('unknownTool')
    expect(resolveToolStepKind('builtin', 'browser_open', null)).toBe('browserOpen')
  })
})
