/*
 * chat/renderer 步骤构建、展示元信息与时间格式化单元测试：
 *   - 设计意图：
 *     1. buildMessageSteps 从 model/tool/notice/retry/error 事件聚合步骤并过滤脱敏思考块；
 *     2. 步骤内事件按 startedAt 稳定排序；无事件但有 content 时兜底 1 个 answer 步骤；
 *     3. STEP_VIEWS 覆盖全部 STEP_KINDS，resolveToolLabel / stepDetail 正确摘要与截断；
 *     4. formatTime / formatDuration 处理非法值、同天/跨天与 ms/s 换算；
 *   - 已锁定缺陷：
 *     - DEFECT-C04（P2）：首轮请求前多次 stepNo=0 的 retry 事件会被误拆为多个幽灵步骤。
 * @author xxl-ai-desk 2026-12-23
 */

import { beforeAll, describe, expect, it } from 'vitest'
import zhChat from '@modules/chat/i18n/zh.json'
import enChat from '@modules/chat/i18n/en.json'
import { registerMessages } from '@modules/common/renderer/i18n'
import { STEP_KINDS } from '@modules/chat/shared/step'
import { buildMessageSteps } from '@modules/chat/renderer/utils/turnSteps'
import {
  STEP_VIEWS,
  resolveToolLabel,
  stepChatVisible,
  stepDetail,
  stepIcon,
  stepTitle
} from '@modules/chat/renderer/config/stepView'
import { formatDuration, formatTime } from '@modules/chat/renderer/utils/format'
import { makeStoredEvent, makeStoredMessage } from '../../../helpers/sqlite'

describe('chat/renderer/turnSteps, stepView & format', () => {
  beforeAll(() => {
    registerMessages({ zh: zhChat, en: enChat })
  })

  it('buildMessageSteps 聚合模型/工具/提示/错误，过滤 redacted 思考块并按 startedAt 稳定排序', () => {
    const message = makeStoredMessage({ id: 20, parentMessageId: 10, content: '最终回复' })
    const events = [
      makeStoredEvent({
        id: 1,
        messageId: 20,
        eventType: 'model',
        stepNo: 1,
        durationMs: 300,
        startedAt: '2026-12-23T08:00:00.000Z',
        endedAt: '2026-12-23T08:00:00.300Z',
        llmData: JSON.stringify({
          providerId: 1,
          modelId: 'm1',
          httpStatus: 200,
          contextWindow: 8192,
          response: JSON.stringify({
            content: [
              { type: 'thinking', thinking: '可见思考' },
              { type: 'thinking', thinking: '脱敏思考', redacted: true },
              { type: 'text', text: '中间正文' }
            ]
          })
        }),
        tokenData: JSON.stringify({ total: 42 })
      }),
      makeStoredEvent({
        id: 2,
        messageId: 20,
        eventType: 'tool',
        status: 'error',
        stepNo: 1,
        durationMs: 50,
        startedAt: '2026-12-23T08:00:00.050Z',
        endedAt: '2026-12-23T08:00:00.100Z',
        toolData: JSON.stringify({
          toolName: 'mcp_git_status',
          toolSource: 'mcp',
          details: { server: 'git', title: '状态' },
          args: {},
          result: 'failed',
          isError: true
        })
      }),
      makeStoredEvent({
        id: 3,
        messageId: 20,
        eventType: 'notice',
        status: 'success',
        stepNo: 1,
        notice: '提示',
        startedAt: '2026-12-23T08:00:00.200Z',
        endedAt: '2026-12-23T08:00:00.200Z'
      }),
      makeStoredEvent({
        id: 4,
        messageId: 20,
        eventType: 'error',
        status: 'error',
        stepNo: 2,
        error: '调用失败',
        startedAt: '2026-12-23T08:00:01.000Z',
        endedAt: '2026-12-23T08:00:01.000Z'
      })
    ]

    const steps = buildMessageSteps(message, events)
    expect(steps).toHaveLength(2)
    /* 工具失败提升步骤 1 状态 */
    expect(steps[0].status).toBe('error')
    expect(steps[0].telemetry).toMatchObject({ providerId: 1, modelId: 'm1', httpStatus: 200, tokens: { total: 42 } })
    expect(steps[0].items.map((item) => item.kind)).toEqual(['thinking', 'answer', 'mcpTool', 'notice'])
    expect(steps[0].items[0].result).toBe('可见思考')
    expect(steps[0].items[2].toolLabel).toBe('git · 状态')
    expect(steps[1].items[0]).toMatchObject({ kind: 'error', status: 'error', result: '调用失败' })
  })

  it('无事件但有最终正文时兜底生成 1 个 answer 步骤；tool-only 步骤保留 telemetry', () => {
    const fallback = buildMessageSteps(
      makeStoredMessage({ content: '仅正文', status: 'success' }),
      []
    )
    expect(fallback).toHaveLength(1)
    expect(fallback[0].items).toHaveLength(1)
    expect(fallback[0].items[0]).toMatchObject({ kind: 'answer', result: '仅正文' })

    const toolOnly = buildMessageSteps(makeStoredMessage(), [
      makeStoredEvent({
        eventType: 'model',
        stepNo: 1,
        llmData: JSON.stringify({ modelId: 'm1', httpStatus: 200, response: '{"content":[]}' })
      }),
      makeStoredEvent({
        eventType: 'tool',
        stepNo: 1,
        toolData: JSON.stringify({ toolName: 'read', toolSource: 'builtin', args: { path: 'a.ts' }, result: 'ok' })
      })
    ])
    expect(toolOnly[0].telemetry?.modelId).toBe('m1')
    expect(toolOnly[0].items.map((i) => i.kind)).toEqual(['fileRead'])
  })

  /*
   * DEFECT-C04（P2）：src/modules/chat/renderer/utils/turnSteps.ts#L140
   * 实际缺陷：ensureStep(rawNo) 在 rawNo <= 0 时取 max(keys, 0) + 1；首轮请求前发生两次
   * stepNo=0 的 retry 事件时，第 1 次占 Step 1，第 2 次会被误拆为幽灵 Step 2。
   */
  it.fails('首轮前多次 stepNo=0 的重试应附着到同一个步骤而非派生幽灵 Step 2（DEFECT-C04）', () => {
    const steps = buildMessageSteps(makeStoredMessage(), [
      makeStoredEvent({ id: 1, eventType: 'retry', stepNo: 0, notice: '第 1 次重试' }),
      makeStoredEvent({ id: 2, eventType: 'retry', stepNo: 0, notice: '第 2 次重试' }),
      makeStoredEvent({
        id: 3,
        eventType: 'model',
        stepNo: 1,
        llmData: JSON.stringify({ response: JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }) })
      })
    ])
    expect(steps).toHaveLength(1)
    expect(steps[0].items.filter((i) => i.kind === 'retry')).toHaveLength(2)
  })

  it('STEP_VIEWS 覆盖全部 STEP_KINDS，resolveToolLabel 与 stepDetail 正确摘要与截断', () => {
    for (const kind of STEP_KINDS) {
      expect(STEP_VIEWS[kind]).toBeDefined()
      expect(stepTitle(kind).length).toBeGreaterThan(0)
      expect(stepIcon(kind).length).toBeGreaterThan(0)
      expect(typeof stepChatVisible(kind)).toBe('boolean')
    }

    expect(resolveToolLabel('显式名称', { server: 's', title: 't' })).toBe('显式名称')
    expect(resolveToolLabel('', { server: 'fs', title: '读取' })).toBe('fs · 读取')
    expect(resolveToolLabel('', { server: 'fs', tool: 'read' })).toBe('fs · read')
    expect(resolveToolLabel('', {})).toBe('')

    expect(stepDetail('mcpTool', { tool: 'ping' }, 'srv · Ping')).toBe('srv · Ping')
    expect(stepDetail('ragSearch', { query: '向量' })).toBe('向量')
    expect(stepDetail('skillLoad', { name: 'demo' })).toBe('demo / SKILL.md')
    expect(stepDetail('runCommand', { command: 'ls -la' })).toBe('ls -la')
    expect(stepDetail('fileRead', { path: 'a.ts' })).toBe('a.ts')
    expect(stepDetail('browserOpen', { url: 'https://example.com' })).toBe('https://example.com')
    expect(stepDetail('browserClick', { x: 10, y: 20 })).toBe('(10, 20)')
    expect(stepDetail('browserFill', { fields: [{}, {}] })).toContain('2')
    expect(stepDetail('browserUpload', { files: ['a.png', 'b.png'] })).toBe('a.png, b.png')
    expect(stepDetail('browserWait', { wait_url: '/done' })).toBe('/done')
    expect(stepDetail('askUser', { title: '确认' })).toBe('确认')
    expect(stepDetail('unknownTool', { toolName: 'foo' })).toBe('foo')
    expect(stepDetail('runCommand', { command: 'a'.repeat(80) })).toBe(`${'a'.repeat(72)}…`)
  })

  it('formatTime 与 formatDuration 处理非法值、同天/跨天与 ms/s 换算', () => {
    expect(formatTime('')).toBe('')
    expect(formatTime('invalid-date')).toBe('')
    const now = new Date()
    const pad = (v: number): string => String(v).padStart(2, '0')
    expect(formatTime(now.toISOString())).toBe(`${pad(now.getHours())}:${pad(now.getMinutes())}`)
    const prevDay = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)
    expect(formatTime(prevDay.toISOString())).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/)

    expect(formatDuration(-5)).toBe('0ms')
    expect(formatDuration(456.4)).toBe('456ms')
    expect(formatDuration(1520)).toBe('1.5s')
  })
})
