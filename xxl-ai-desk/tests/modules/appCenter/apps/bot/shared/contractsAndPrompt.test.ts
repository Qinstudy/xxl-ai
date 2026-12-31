/*
 * appCenter/apps/bot/shared & main/prompt 单元测试：
 *   - 覆盖 parseBotEvents / parseBotEventValue / bindingOf 契约边界；
 *   - 覆盖 projectChatLines（仅查绑定项目、每项目上限 20）、toChatMessages 历史隔离、
 *     buildTaskIntro 兜底正文与 buildDelegationPrompt 已完成步骤透传。
 * @author xxl-ai-desk 2026-12-24
 */

import { beforeAll, describe, expect, it, vi } from 'vitest'

const promptMocks = vi.hoisted(() => ({
  listSessionsByProject: vi.fn(),
  getTask: vi.fn()
}))

vi.mock('@modules/chat/main', () => ({
  listSessionsByProject: promptMocks.listSessionsByProject
}))

vi.mock('@modules/plugin/project/main', () => ({
  getProject: (id: number) => (id === 1 ? { id: 1, name: '主项目' } : null)
}))

vi.mock('@modules/plugin/agent/main', () => ({
  getAgentById: (id: number) => (id === 1 ? { id: 1, name: '编程专家' } : null)
}))

vi.mock('@modules/settings/provider/main', () => ({
  getProvider: (id: number) => (id === 1 ? { id: 1, name: 'OpenAI' } : null)
}))

vi.mock('@modules/appCenter/apps/bot/main/taskService', () => ({
  getTask: promptMocks.getTask
}))

import zhBot from '@modules/appCenter/apps/bot/i18n/zh.json'
import enBot from '@modules/appCenter/apps/bot/i18n/en.json'
import { configureMessages } from '@modules/common/shared/i18n'
import {
  BOT_EVENT,
  BOT_MESSAGE_EVENT_MAX,
  bindingOf,
  parseBotEventValue,
  parseBotEvents,
  type BotDTO,
  type BotMessageDTO,
  type BotTaskDTO
} from '@modules/appCenter/apps/bot/shared/contracts'
import {
  buildDelegationPrompt,
  buildTaskIntro,
  projectChatLines,
  toChatMessages
} from '@modules/appCenter/apps/bot/main/prompt'

function makeBot(): BotDTO {
  return {
    id: 1,
    name: '总控',
    instruction: '协助调度',
    memory: '记住用户偏好',
    memoryLastMessageId: 0,
    memoryConfig: { minIntervalMinutes: 5, messageThreshold: 20 },
    inspectionIntervalSeconds: 10,
    providerId: 1,
    modelId: 'gpt-5',
    reasoningLevel: 'default',
    projectBindings: [
      {
        projectId: 1,
        agentId: 1,
        providerId: 0,
        modelId: '',
        reasoningLevel: 'default',
        resourcePermission: 'workspace-write'
      }
    ],
    addTime: '',
    updateTime: ''
  }
}

describe('appCenter/apps/bot/shared & prompt', () => {
  beforeAll(() => {
    configureMessages({ zh: zhBot, en: enBot })
  })

  it('parseBotEvents / parseBotEventValue / bindingOf：过滤脏数据并限制事件上限 50', () => {
    const raw = [
      { seq: 1, eventType: BOT_EVENT.chatReply, eventValue: '{}', at: '' },
      { seq: 2, eventType: 'unknown.event', eventValue: '{}', at: '' },
      { seq: 3, eventType: BOT_EVENT.taskCreate, eventValue: '', at: '' },
      ...Array.from({ length: 55 }, (_, i) => ({
        seq: i + 10,
        eventType: BOT_EVENT.taskSummary,
        eventValue: JSON.stringify({ taskId: i }),
        at: ''
      }))
    ]
    const parsed = parseBotEvents(JSON.stringify(raw))
    expect(parsed).toHaveLength(BOT_MESSAGE_EVENT_MAX)
    expect(parseBotEvents('{bad')).toEqual([])
    expect(parseBotEventValue({ seq: 1, eventType: BOT_EVENT.taskCreate, eventValue: '{"taskId":9}', at: '' })).toEqual({
      taskId: 9
    })
    expect(parseBotEventValue({ seq: 1, eventType: BOT_EVENT.taskCreate, eventValue: 'bad', at: '' })).toEqual({})
    expect(bindingOf(makeBot(), 1)?.projectId).toBe(1)
    expect(bindingOf(makeBot(), 999)).toBeNull()
  })

  it('projectChatLines 仅查绑定项目且每项目最多 20 条会话', () => {
    promptMocks.listSessionsByProject.mockReturnValueOnce(
      Array.from({ length: 25 }, (_, i) => ({
        id: i + 1,
        title: `S${i + 1}`,
        status: 'idle',
        triggerType: 'manual',
        updateTime: '2026-12-24'
      }))
    )
    const lines = projectChatLines(makeBot())
    expect(promptMocks.listSessionsByProject).toHaveBeenCalledTimes(1)
    expect(promptMocks.listSessionsByProject).toHaveBeenCalledWith(1)
    expect(lines).toContain('S20')
    expect(lines).not.toContain('S21')
  })

  it('toChatMessages 过滤 notice 与无 chat.reply 同步消息并为 task.create 补齐线索', () => {
    promptMocks.getTask.mockReturnValueOnce({ id: 7, title: '重构任务' })
    const messages: BotMessageDTO[] = [
      { id: 1, role: 'user', status: 'success', content: '建个任务', error: '', events: [], addTime: '', updateTime: '' },
      { id: 2, role: 'notice', status: 'success', content: '系统通知', error: '', events: [], addTime: '', updateTime: '' },
      {
        id: 3,
        role: 'bot',
        status: 'success',
        content: '同步事件',
        error: '',
        events: [{ seq: 1, eventType: BOT_EVENT.taskComplete, eventValue: '{"taskId":7}', at: '' }],
        addTime: '',
        updateTime: ''
      },
      {
        id: 4,
        role: 'bot',
        status: 'success',
        content: '已创建',
        error: '',
        events: [
          { seq: 1, eventType: BOT_EVENT.chatReply, eventValue: '{}', at: '' },
          { seq: 2, eventType: BOT_EVENT.taskCreate, eventValue: '{"taskId":7}', at: '' }
        ],
        addTime: '',
        updateTime: ''
      }
    ]

    const result = toChatMessages(messages)
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({ role: 'user', content: '建个任务' })
    expect(result[1].role).toBe('assistant')
    expect(result[1].content).toContain('已创建')
    expect(result[1].content).toContain('重构任务')
  })

  it('buildTaskIntro 兜底正文与 buildDelegationPrompt 仅透传已通过步骤', () => {
    const intro = buildTaskIntro({
      title: '发布检查',
      goal: '确保可构建',
      acceptance: '0 error',
      steps: [{ projectId: 1, title: '构建', goal: '跑 build', acceptance: 'exit 0' }]
    })
    expect(intro).toContain('发布检查')
    expect(intro).toContain('主项目')

    const task: BotTaskDTO = {
      id: 1,
      title: 'T',
      goal: 'G',
      acceptance: 'A',
      plan: [
        { no: 1, projectId: 1, title: '步骤1', goal: 'g1', acceptance: 'a1' },
        { no: 2, projectId: 1, title: '步骤2', goal: 'g2', acceptance: 'a2' },
        { no: 3, projectId: 1, title: '步骤3', goal: 'g3', acceptance: 'a3' }
      ],
      progress: [
        { no: 1, status: 'success', progress: '已完成步骤1', attempts: 1, sessionId: 1 },
        { no: 2, status: 'failed', progress: '失败草稿不应透传', attempts: 1, sessionId: 2 },
        { no: 3, status: 'pending', progress: '', attempts: 0, sessionId: 0 }
      ],
      progressFailCount: 0,
      replanCount: 0,
      status: 'running',
      currentStepNo: 3,
      progressPercent: 33,
      progressSummary: '',
      sessionIds: [1, 2],
      projectIds: [1],
      timeoutMinutes: 0,
      startedAt: '',
      endedAt: '',
      addTime: '',
      updateTime: ''
    }
    const prompt = buildDelegationPrompt(
      task,
      task.plan[2],
      {
        id: 10,
        projectId: 1,
        agentId: 1,
        resourcePermission: 'workspace-write'
      } as never,
      '上次反馈'
    )
    expect(prompt).toContain('已完成步骤1')
    expect(prompt).not.toContain('失败草稿不应透传')
    expect(prompt).toContain('上次反馈')
  })
})
