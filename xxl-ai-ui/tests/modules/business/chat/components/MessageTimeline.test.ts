// @vitest-environment jsdom
/*
 * MessageTimeline.vue 核心交互单元测试（折叠/按需补载/单槽位互斥/颜色类/emptyReply）
 * @author xxl-ai 2026-12-25
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import MessageTimeline from '@/modules/business/chat/components/MessageTimeline.vue'
import type { ChatMessage } from '@/modules/business/chat/types'
import { ELEMENT_ICON_STUBS, ElIconStub, resetTestI18n } from '../../../../helpers/uiFixtures'

describe('MessageTimeline.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /* 完成态默认折叠、按需调用 loadEvents、失败保持收起、成功展开 */
  it('collapses completed turns by default and lazily loads events on expand', async () => {
    const loadEvents = vi.fn(async (msg: ChatMessage) => {
      msg.steps = [
        {
          id: '1:1',
          turnId: 1,
          stepNo: 1,
          status: 'success',
          startedAt: 1000,
          items: [
            { id: 't1', kind: 'thinking', status: 'success', result: '思考过程', startedAt: 1000 },
            { id: 'b1', kind: 'fileRead', status: 'success', args: '{"path":"a.txt"}', result: '文件内容', durationMs: 25, startedAt: 1000 }
          ]
        }
      ]
      msg.processLoaded = true
    })

    const message = reactive<ChatMessage>({
      id: 10,
      role: 'assistant',
      status: 'success',
      content: '最终回答内容',
      processLoaded: false,
      steps: []
    })

    const wrapper = mount(MessageTimeline, {
      props: { message, loadEvents },
      global: {
        stubs: {
          'el-icon': ElIconStub,
          MarkdownView: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' },
          ThinkingTicker: { props: ['text'], template: '<div class="ticker-stub">{{ text }}</div>' },
          ...ELEMENT_ICON_STUBS
        }
      }
    })

    expect(wrapper.find('.turn-summary-row.with-divider').exists()).toBe(true)
    expect(wrapper.find('.md-stub').text()).toBe('最终回答内容')

    await wrapper.find('.turn-summary').trigger('click')
    await nextTick()
    expect(loadEvents).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await nextTick()

    // 思考与工具共用单槽位 openItem 互斥展开
    const thinkingHead = wrapper.find('.step-thinking .step-head')
    const toolHead = wrapper.find('.step-tool .step-head')
    expect(thinkingHead.exists()).toBe(true)
    expect(toolHead.exists()).toBe(true)

    await toolHead.trigger('click')
    await nextTick()
    expect(wrapper.find('.step-tool .tool-body').attributes('style')).not.toContain('display: none')

    await thinkingHead.trigger('click')
    await nextTick()
    expect(wrapper.find('.step-thinking .thinking-body').attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.find('.step-tool .tool-body').attributes('style')).toContain('display: none')

    // 再次点击收起为空
    await thinkingHead.trigger('click')
    await nextTick()
    expect(wrapper.find('.step-thinking .thinking-body').attributes('style')).toContain('display: none')
    wrapper.unmount()
  })

  /* emptyReply 占位、retry/error/truncated 颜色类与生成中实时态 */
  it('renders emptyReply, retry/error/truncated text classes and pending ticker', async () => {
    const emptyMsg: ChatMessage = {
      id: 11,
      role: 'assistant',
      status: 'success',
      content: '',
      processLoaded: true,
      steps: []
    }
    const emptyWrap = mount(MessageTimeline, {
      props: { message: emptyMsg },
      global: {
        stubs: {
          'el-icon': ElIconStub,
          MarkdownView: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' },
          ThinkingTicker: { props: ['text'], template: '<div class="ticker-stub">{{ text }}</div>' },
          ...ELEMENT_ICON_STUBS
        }
      }
    })
    expect(emptyWrap.find('.step-text.is-muted').exists()).toBe(true)

    const truncMsg: ChatMessage = {
      id: 12,
      role: 'assistant',
      status: 'truncated',
      content: '半截正文',
      error: '输出被截断',
      processLoaded: true,
      steps: [
        {
          id: '12:1',
          turnId: 12,
          stepNo: 1,
          status: 'success',
          startedAt: 1000,
          items: [
            { id: 'r1', kind: 'retry', status: 'running', retry: true, result: '正在重试', startedAt: 1000 }
          ]
        }
      ]
    }
    const truncWrap = mount(MessageTimeline, {
      props: { message: truncMsg },
      global: {
        stubs: {
          'el-icon': ElIconStub,
          MarkdownView: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' },
          ThinkingTicker: { props: ['text'], template: '<div class="ticker-stub">{{ text }}</div>' },
          ...ELEMENT_ICON_STUBS
        }
      }
    })
    // truncated 尾部提示不加 is-error
    const notes = truncWrap.findAll('.step-text')
    expect(notes.some((n) => n.text().includes('输出被截断') && !n.classes().includes('is-error'))).toBe(true)

    const runningMsg: ChatMessage = {
      id: 13,
      role: 'assistant',
      status: 'running',
      pending: true,
      content: '',
      startedAt: Date.now() - 2500,
      steps: [
        {
          id: '13:1',
          turnId: 13,
          stepNo: 1,
          status: 'running',
          startedAt: Date.now() - 2000,
          items: [{ id: 'th1', kind: 'thinking', status: 'running', result: '思考中内容', startedAt: Date.now() }]
        }
      ]
    }
    const runWrap = mount(MessageTimeline, {
      props: { message: runningMsg },
      global: {
        stubs: {
          'el-icon': ElIconStub,
          MarkdownView: { props: ['content'], template: '<div class="md-stub">{{ content }}</div>' },
          ThinkingTicker: { props: ['text'], template: '<div class="ticker-stub">{{ text }}</div>' },
          ...ELEMENT_ICON_STUBS
        }
      }
    })
    expect(runWrap.find('.ticker-stub').exists()).toBe(true)
    expect(runWrap.find('.generating').exists()).toBe(true)
    runWrap.unmount()
  })
})
