/*
 * ask_user 工具单元测试：入参校验、选项映射与多题逐题推进/中断语义。
 *   - 设计意图：1~10 题、每题 2~20 个去重选项；用户拒绝或取消时立即终止后续提问；
 *     autonomous 无人值守时继续推进全部题目并回填自主决策文案；
 *   - 已锁定缺陷：
 *     - DEFECT-H11：第 1 题被拒绝（declined）后 parts.push 在 break 之前执行，
 *       导致 details.answered 错误计为 1 而非 0。
 * @author xxl-ai-desk 2026-12-23
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createInteractionTools } from '@modules/harness/worker/tool/interaction'
import {
  cancelAllInteractions,
  respondInteraction,
  setInteractionSender
} from '@modules/harness/worker/runtime/hitl'
import type { InteractionResult, WorkerMessage } from '@modules/harness/shared'
import { createToolContext } from '../../../../helpers/harnessFixtures'

const twoOptions = [
  { value: 'opt-a', label: '方案A' },
  { value: 'opt-b', label: '方案B' }
]

/* 按顺序回复主进程收到的交互请求 */
function scriptResponder(replies: InteractionResult[]): WorkerMessage[] {
  const sent: WorkerMessage[] = []
  let index = 0
  setInteractionSender((message) => {
    sent.push(message)
    if (message.type === 'interaction-request') {
      const reply = replies[index] ?? { status: 'cancelled' }
      index += 1
      queueMicrotask(() => respondInteraction(message.requestId, reply))
    }
  })
  return sent
}

describe('harness/worker/tool/interaction (ask_user)', () => {
  afterEach(() => {
    cancelAllInteractions()
    setInteractionSender(null)
  })

  it('严格校验入参：空题/超10题/缺标题/选项数越界/重复选项均返回错误', async () => {
    const [entry] = await createInteractionTools(createToolContext())
    const tool = entry.tool

    const cases = [
      { questions: 'bad' },
      { questions: [] },
      {
        questions: Array.from({ length: 11 }, (_, i) => ({
          title: `Q${i}`,
          options: twoOptions
        }))
      },
      { questions: [{ title: '   ', options: twoOptions }] },
      { questions: [{ title: 'Q', options: [{ value: 'a', label: 'A' }] }] },
      {
        questions: [
          {
            title: 'Q',
            options: Array.from({ length: 21 }, (_, i) => ({ value: `v${i}`, label: `L${i}` }))
          }
        ]
      },
      {
        questions: [
          {
            title: 'Q',
            options: [
              { value: 'dup', label: 'A' },
              { value: 'dup', label: 'B' }
            ]
          }
        ]
      }
    ]

    for (const params of cases) {
      const result = await tool.execute('c', params)
      expect((result as { isError?: boolean }).isError).toBe(true)
    }
  })

  it('单题多选与自定义其他文本正确映射为选项展示标签', async () => {
    const [entry] = await createInteractionTools(createToolContext())
    scriptResponder([{ status: 'answered', value: ['opt-a', '自定义方案'] }])

    const result = await entry.tool.execute('c1', {
      questions: [{ title: '选择方案', options: twoOptions, multiple: true }]
    })
    const output = (result.content[0] as { text: string }).text
    expect(output).toContain('方案A')
    expect(output).toContain('「自定义方案」')
  })

  it('多题携带 round/total；declined 中断后续题；autonomous 继续推进全部题目', async () => {
    const [entry] = await createInteractionTools(createToolContext())

    const declinedSent = scriptResponder([{ status: 'declined' }, { status: 'answered', value: 'opt-b' }])
    await entry.tool.execute('c-declined', {
      questions: [
        { title: '第一题', options: twoOptions },
        { title: '第二题', options: twoOptions }
      ]
    })
    expect(declinedSent).toHaveLength(1)

    const autoSent = scriptResponder([{ status: 'autonomous' }, { status: 'autonomous' }])
    const autoRes = await entry.tool.execute('c-auto', {
      questions: [
        { title: '第一题', options: twoOptions },
        { title: '第二题', options: twoOptions }
      ]
    })
    expect(autoSent).toHaveLength(2)
    if (
      autoSent[0].type === 'interaction-request' &&
      autoSent[0].request.type === 'question' &&
      autoSent[1].type === 'interaction-request' &&
      autoSent[1].request.type === 'question'
    ) {
      expect(autoSent[0].request.round).toBe(1)
      expect(autoSent[0].request.total).toBe(2)
      expect(autoSent[1].request.round).toBe(2)
      expect(autoSent[1].request.total).toBe(2)
    }
    expect(autoRes.details).toEqual({ type: 'question', total: 2, answered: 2 })
  })

  /*
   * DEFECT-H11：src/modules/harness/worker/tool/interaction.ts#L232-L238
   * 实际缺陷：第 1 题被拒绝后 parts.push 在 break 之前执行，details.answered 直接取 parts.length，
   * 导致用户 0 题作答却返回 answered: 1。
   */
  it.fails('第 1 题被拒绝时 details.answered 应为 0（DEFECT-H11）', async () => {
    const [entry] = await createInteractionTools(createToolContext())
    scriptResponder([{ status: 'declined' }])

    const res = await entry.tool.execute('c-bug', {
      questions: [
        { title: '第一题', options: twoOptions },
        { title: '第二题', options: twoOptions }
      ]
    })
    expect(res.details).toMatchObject({ total: 2, answered: 0 })
  })
})
