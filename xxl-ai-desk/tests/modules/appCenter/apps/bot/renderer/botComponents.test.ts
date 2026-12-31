// @vitest-environment jsdom
/*
 * Bot 渲染层组件单测：
 *   - 覆盖 BotTaskDock.vue 多任务排序、标签切换、自动选中、5s 闪退与卸载清理；
 *   - 覆盖 BotTaskCard.vue 规划中/执行中/汇总中/失败终态、步骤时间线与验收摘要；
 *   - 覆盖 BotMessageItem.vue notice / user / bot（chat.reply 过滤、typing、错误态与操作事件）。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { COMMON_STUBS, resetRendererLocale } from '../../../../../helpers/rendererFixtures'

vi.mock('@modules/common/renderer/api', () => ({
  api: {
    bot: {},
    project: {}
  }
}))

/* MarkdownBlock 与 DeskTooltip 均为 index.vue，无显式 name，Mock 具名出口避免 stub 冲突 */
vi.mock('@modules/common/renderer/components', () => ({
  MarkdownBlock: {
    name: 'MarkdownBlock',
    props: ['content'],
    template: '<div class="md-stub">{{ content }}</div>'
  },
  DeskTooltip: {
    name: 'DeskTooltip',
    props: ['content', 'placement'],
    template: '<span class="desk-tooltip-stub" :data-tip="content"><slot /></span>'
  }
}))

import BotTaskDock from '@modules/appCenter/apps/bot/renderer/components/BotTaskDock.vue'
import BotTaskCard from '@modules/appCenter/apps/bot/renderer/components/BotTaskCard.vue'
import BotMessageItem from '@modules/appCenter/apps/bot/renderer/components/BotMessageItem.vue'
import { useBotStore } from '@modules/appCenter/apps/bot/renderer/store'
import { useProjectStore } from '@modules/plugin/project/renderer'
import { BOT_EVENT, type BotMessageDTO, type BotTaskDTO } from '@modules/appCenter/apps/bot/shared'

function makeTask(overrides: Partial<BotTaskDTO> & { id: number }): BotTaskDTO {
  return {
    title: `任务-${overrides.id}`,
    goal: 'goal',
    acceptance: 'ok',
    plan: [],
    progress: [],
    progressFailCount: 0,
    replanCount: 0,
    status: 'running',
    currentStepNo: 1,
    progressPercent: 0,
    progressSummary: '',
    sessionIds: [],
    projectIds: [],
    timeoutMinutes: 10,
    startedAt: '',
    endedAt: '',
    addTime: '',
    updateTime: '',
    ...overrides
  }
}

beforeEach(() => {
  resetRendererLocale()
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('BotTaskDock.vue 多任务与退场状态机', () => {
  it('空任务隐藏、单任务无标签栏、多任务按 id 升序且自动选中新增最大 id', async () => {
    const botStore = useBotStore()
    const wrapper = mount(BotTaskDock, {
      global: { stubs: COMMON_STUBS }
    })
    expect(wrapper.find('.task-dock').exists()).toBe(false)

    botStore.tasks = [makeTask({ id: 5 })]
    await nextTick()
    expect(wrapper.find('.task-dock').exists()).toBe(true)
    expect(wrapper.find('.task-tabs').exists()).toBe(false)

    botStore.tasks = [makeTask({ id: 10 }), makeTask({ id: 2 })]
    await nextTick()
    const tabs = wrapper.findAll('.task-tab')
    expect(tabs.length).toBe(2)
    expect(tabs[0].text()).toContain('任务-2')
    expect(tabs[1].text()).toContain('任务-10')
    /* 新加入的活跃任务自动选中最大 id */
    expect(tabs[1].classes()).toContain('active')

    await tabs[0].trigger('click')
    expect(wrapper.findAll('.task-tab')[0].classes()).toContain('active')
  })

  it('终态保留卡片并进入 exiting，忽略冒泡 animationend，自身 animationend 与 5600ms 兜底均可移除', async () => {
    vi.useFakeTimers()
    const botStore = useBotStore()
    botStore.tasks = [makeTask({ id: 1, status: 'running' }), makeTask({ id: 2, status: 'running' })]
    const wrapper = mount(BotTaskDock, {
      global: { stubs: COMMON_STUBS }
    })
    await nextTick()

    /* 任务 2 终态：保留并加 exiting */
    botStore.tasks = [makeTask({ id: 1, status: 'running' }), makeTask({ id: 2, status: 'completed' })]
    await nextTick()
    expect(wrapper.find('.task-dock-item').classes()).toContain('exiting')

    /* 子节点冒泡的 animationend 不应触发退场结束 */
    const inner = wrapper.find('.task-dock-item .task-card')
    await inner.trigger('animationend')
    expect(wrapper.findAll('.task-tab').length).toBe(2)

    /* 自身 animationend 结束退场并回退选中活跃任务 1 */
    await wrapper.find('.task-dock-item').trigger('animationend')
    expect(wrapper.find('.task-tabs').exists()).toBe(false)
    expect(wrapper.find('.task-dock-item').text()).toContain('任务-1')

    /* 任务 1 终态后走 5600ms 兜底定时器移除 */
    botStore.tasks = [makeTask({ id: 1, status: 'failed' })]
    await nextTick()
    expect(wrapper.find('.task-dock-item').classes()).toContain('exiting')
    vi.advanceTimersByTime(5600)
    await nextTick()
    expect(wrapper.find('.task-dock').exists()).toBe(false)

    /* 终态重跑恢复活跃：立即清除 exiting */
    botStore.tasks = [makeTask({ id: 3, status: 'running' })]
    await nextTick()
    botStore.tasks = [makeTask({ id: 3, status: 'completed' })]
    await nextTick()
    expect(wrapper.find('.task-dock-item').classes()).toContain('exiting')
    botStore.tasks = [makeTask({ id: 3, status: 'running' })]
    await nextTick()
    expect(wrapper.find('.task-dock-item').classes()).not.toContain('exiting')

    /* 卸载清理退场定时器 */
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout')
    botStore.tasks = [makeTask({ id: 3, status: 'completed' })]
    await nextTick()
    wrapper.unmount()
    expect(clearSpy).toHaveBeenCalled()
  })
})

describe('BotTaskCard.vue', () => {
  it('覆盖规划中 shimmer、步骤推进、项目名回退、汇总中、时间线与失败终态', async () => {
    const botStore = useBotStore()
    const projectStore = useProjectStore()
    projectStore.projects = [
      {
        id: 1,
        name: '核心仓',
        path: '/repo/core',
        defaultWorkspace: false,
        addTime: '',
        updateTime: ''
      }
    ]

    /* 规划中 */
    botStore.tasks = [makeTask({ id: 1, status: 'pending', plan: [] })]
    const planning = mount(BotTaskCard, {
      props: { taskId: 1 },
      global: { stubs: COMMON_STUBS }
    })
    expect(planning.find('.progress-shimmer').exists()).toBe(true)

    /* 运行中：含已知与未知项目、打开会话按钮、步骤验收摘要 */
    botStore.tasks = [
      makeTask({
        id: 2,
        status: 'running',
        progressPercent: 50,
        plan: [
          { no: 1, projectId: 1, title: '拉代码', goal: '', acceptance: '' },
          { no: 2, projectId: 99, title: '跑测试', goal: '', acceptance: '' }
        ],
        progress: [
          { no: 1, status: 'success', progress: '已完成拉取', attempts: 1, sessionId: 10 },
          { no: 2, status: 'running', progress: '执行中', attempts: 1, sessionId: 20 }
        ]
      })
    ]
    const running = mount(BotTaskCard, {
      props: { taskId: 2 },
      global: { stubs: COMMON_STUBS }
    })
    expect(running.find('.current-index').text()).toBe('2/2')
    expect(running.find('.current-project').text()).toBe('#99')

    await running.find('.current-open').trigger('click')
    expect(running.emitted('open')?.[0]).toEqual([20])

    await running.find('.card-main').trigger('click')
    expect(running.find('.card-detail').classes()).toContain('open')
    expect(running.text()).toContain('核心仓')
    await running.find('.link-btn').trigger('click')
    expect(running.find('.step-summary').text()).toBe('已完成拉取')

    /* 全部步骤成功但任务仍 running → 汇总中 */
    botStore.tasks = [
      makeTask({
        id: 3,
        status: 'running',
        progressPercent: 100,
        plan: [{ no: 1, projectId: 1, title: '单步', goal: '', acceptance: '' }],
        progress: [{ no: 1, status: 'success', progress: 'ok', attempts: 1, sessionId: 30 }]
      })
    ]
    const finishing = mount(BotTaskCard, {
      props: { taskId: 3 },
      global: { stubs: COMMON_STUBS }
    })
    expect(finishing.find('.typing-dots').exists()).toBe(true)

    /* 失败终态优先显示失败步骤标题 */
    botStore.tasks = [
      makeTask({
        id: 4,
        status: 'failed',
        plan: [{ no: 1, projectId: 1, title: '部署失败步骤', goal: '', acceptance: '' }],
        progress: [{ no: 1, status: 'failed', progress: 'boom', attempts: 1, sessionId: 40 }]
      })
    ]
    const failed = mount(BotTaskCard, {
      props: { taskId: 4 },
      global: { stubs: COMMON_STUBS }
    })
    expect(failed.find('.card-current .current-title').text()).toBe('部署失败步骤')
  })
})

describe('BotMessageItem.vue', () => {
  it('正确渲染 notice、user、bot 各状态并触发复制/编辑/删除', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    })

    const noticeMsg: BotMessageDTO = {
      id: 1,
      role: 'notice',
      status: 'success',
      content: '系统提示',
      error: '',
      events: [],
      addTime: '2026-12-24T10:00:00.000Z',
      updateTime: ''
    }
    const noticeWrap = mount(BotMessageItem, {
      props: { message: noticeMsg },
      global: { stubs: { ...COMMON_STUBS, MarkdownBlock: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' } } }
    })
    expect(noticeWrap.find('.notice').text()).toBe('系统提示')

    const userMsg: BotMessageDTO = {
      id: 2,
      role: 'user',
      status: 'success',
      content: '帮我查一下',
      error: '',
      events: [],
      addTime: '2026-12-24T10:01:00.000Z',
      updateTime: ''
    }
    const userWrap = mount(BotMessageItem, {
      props: { message: userMsg },
      global: { stubs: { ...COMMON_STUBS, MarkdownBlock: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' } } }
    })
    expect(userWrap.find('.user-bubble').text()).toBe('帮我查一下')
    const icons = userWrap.findAll('.action')
    await icons[0].trigger('click')
    expect(writeText).toHaveBeenCalledWith('帮我查一下')
    await icons[1].trigger('click')
    expect(userWrap.emitted('remove')?.length).toBe(1)
    await icons[2].trigger('click')
    expect(userWrap.emitted('edit')?.[0]).toEqual(['帮我查一下'])

    /* running 且无内容：显示 typing 点，隐藏操作栏 */
    const typingWrap = mount(BotMessageItem, {
      props: {
        message: {
          id: 3,
          role: 'bot',
          status: 'running',
          content: '',
          error: '',
          events: [],
          addTime: '',
          updateTime: ''
        }
      },
      global: { stubs: { ...COMMON_STUBS, MarkdownBlock: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' } } }
    })
    expect(typingWrap.find('.typing').exists()).toBe(true)
    expect(typingWrap.find('.message-actions').exists()).toBe(false)

    /* 仅非 chat.reply 事件不渲染正文；aborted 显示提示 */
    const nonReplyWrap = mount(BotMessageItem, {
      props: {
        message: {
          id: 4,
          role: 'bot',
          status: 'aborted',
          content: 'hidden',
          error: '',
          events: [{ seq: 1, eventType: BOT_EVENT.taskCreate, eventValue: '{"taskId":1}', at: '' }],
          addTime: '',
          updateTime: ''
        }
      },
      global: { stubs: { ...COMMON_STUBS, MarkdownBlock: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' } } }
    })
    expect(nonReplyWrap.find('.md-stub').exists()).toBe(false)
    expect(nonReplyWrap.find('.status-note').exists()).toBe(true)

    /* 含 chat.reply 事件渲染正文并展示 error 提示 */
    const replyWrap = mount(BotMessageItem, {
      props: {
        message: {
          id: 5,
          role: 'bot',
          status: 'error',
          content: '回复正文',
          error: '网络中断',
          events: [{ seq: 1, eventType: BOT_EVENT.chatReply, eventValue: '{}', at: '' }],
          addTime: '',
          updateTime: ''
        }
      },
      global: { stubs: { ...COMMON_STUBS, MarkdownBlock: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' } } }
    })
    expect(replyWrap.find('.md-stub').text()).toBe('回复正文')
    expect(replyWrap.find('.status-note.error').text()).toBe('网络中断')
  })
})
