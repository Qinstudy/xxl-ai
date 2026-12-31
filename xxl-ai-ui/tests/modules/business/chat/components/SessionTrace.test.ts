// @vitest-environment jsdom
/*
 * SessionTrace.vue 单元测试（空态/默认选中末条/懒加载占位与缓存/正文预览切换/DEFECT-C30 锁定）
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@/modules/business/session/api', () => ({
  sessionApi: {
    msgEvents: vi.fn()
  }
}))

vi.mock('@/utils/modal', () => ({
  default: { msgError: vi.fn() }
}))

import { sessionApi } from '@/modules/business/session/api'
import modal from '@/utils/modal'
import SessionTrace from '@/modules/business/chat/components/SessionTrace.vue'
import type { SessionMessage } from '@/modules/business/session/types'
import {
  ELEMENT_ICON_STUBS,
  ElEmptyStub,
  ElIconStub,
  ElRadioButtonStub,
  ElRadioGroupStub,
  ElTreeStub,
  resetTestI18n
} from '../../../../helpers/uiFixtures'

function mountTrace(props: { messages: SessionMessage[]; sessionId?: number; agentId?: number }) {
  return mount(SessionTrace, {
    props,
    global: {
      stubs: {
        ElTree: ElTreeStub,
        'el-tree': ElTreeStub,
        'el-empty': ElEmptyStub,
        'el-icon': ElIconStub,
        'el-radio-group': ElRadioGroupStub,
        'el-radio-button': ElRadioButtonStub,
        MarkdownView: { props: ['content'], template: '<div class="md-preview-stub">{{ content }}</div>' },
        TraceText: { props: ['text', 'error', 'content'], template: '<pre class="trace-text-stub">{{ text }}</pre>' },
        ...ELEMENT_ICON_STUBS
      }
    }
  })
}

describe('SessionTrace.vue', () => {
  beforeEach(() => {
    resetTestI18n('zh')
    vi.clearAllMocks()
  })

  /* 空消息渲染 el-empty；有消息默认选中本页末条并懒加载展开事件 */
  it('renders empty state, selects last message, lazily loads events and toggles preview mode', async () => {
    const emptyWrap = mountTrace({ messages: [], sessionId: 1 })
    expect(emptyWrap.find('.el-empty-stub').exists()).toBe(true)

    const messages: SessionMessage[] = [
      { id: 1, role: 'user', status: 'completed', content: '你好' },
      { id: 2, role: 'assistant', status: 'success', content: '回复正文' }
    ]
    vi.mocked(sessionApi.msgEvents).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [
        {
          id: 20,
          messageId: 2,
          stepNo: 1,
          eventType: 'model',
          status: 'success',
          llmData: JSON.stringify({ modelId: 'm1', httpStatus: 200, response: JSON.stringify({ content: [{ type: 'text', text: '回复正文' }] }) }),
          tokenData: JSON.stringify({ inputTokens: 10, outputTokens: 20, cacheRead: null })
        }
      ]
    } as never)

    const wrapper = mountTrace({ messages, sessionId: 1, agentId: 9 })
    await nextTick()

    // 未加载前助手节点挂加载占位
    expect(wrapper.find('[data-node-key="loading:2"]').exists()).toBe(true)
    // 默认选中最后一条消息并显示正文文本
    expect(wrapper.find('.trace-text-stub').text()).toBe('回复正文')

    // 切换正文 -> 预览（MarkdownView）
    await wrapper.find('.el-radio-button-stub[data-value="preview"]').trigger('click')
    expect(wrapper.find('.md-preview-stub').text()).toBe('回复正文')

    // 展开助手节点异步加载事件并缓存
    await wrapper.find('.el-tree-expand-btn').trigger('click')
    await vi.waitFor(() => expect(sessionApi.msgEvents).toHaveBeenCalledWith(1, 2, 9))
    await nextTick()
    expect(wrapper.find('[data-node-key="loading:2"]').exists()).toBe(false)
    expect(modal.msgError).not.toHaveBeenCalled()
  })

  /* DEFECT-C30：numericEntries 用 Number.isFinite(Number(val)) 把 null 误渲染为 0 */
  it.fails('DEFECT-C30: 步骤 Token 详情中值为 null 的字段不应渲染为 0', async () => {
    const messages: SessionMessage[] = [
      { id: 2, role: 'assistant', status: 'success', content: 'ok' }
    ]
    vi.mocked(sessionApi.msgEvents).mockResolvedValue({
      code: 200,
      msg: 'ok',
      data: [
        {
          id: 20,
          messageId: 2,
          stepNo: 1,
          eventType: 'model',
          status: 'success',
          tokenData: JSON.stringify({ inputTokens: 10, cacheRead: null })
        }
      ]
    } as never)

    const wrapper = mountTrace({ messages, sessionId: 1 })
    await wrapper.find('.el-tree-expand-btn').trigger('click')
    await vi.waitFor(() => expect(sessionApi.msgEvents).toHaveBeenCalled())
    await nextTick()

    const stepNode = wrapper.find('[data-node-key^="s:"] .el-tree-node-content')
    await stepNode.trigger('click')
    await nextTick()
    expect(wrapper.text()).not.toContain('缓存读取')
  })

  /* DEFECT-C30：同会话翻页（messages 替换）清理 eventsByMessage 但未清理 expandedKeys */
  it.fails('DEFECT-C30: 同会话内翻页替换 messages 时应同步清理 expandedKeys', async () => {
    vi.mocked(sessionApi.msgEvents).mockResolvedValue({ code: 200, msg: 'ok', data: [] } as never)
    const page1: SessionMessage[] = [{ id: 1, role: 'assistant', status: 'success', content: 'p1' }]
    const page2: SessionMessage[] = [{ id: 2, role: 'assistant', status: 'success', content: 'p2' }]

    const wrapper = mountTrace({ messages: page1, sessionId: 1 })
    await wrapper.find('.el-tree-expand-btn').trigger('click')
    await vi.waitFor(() => expect(sessionApi.msgEvents).toHaveBeenCalledTimes(1))
    await nextTick()

    await wrapper.setProps({ messages: page2 })
    await nextTick()
    const expandedKeys = JSON.parse(wrapper.find('.el-tree-stub').attributes('data-expanded-keys') || '[]')
    expect(expandedKeys).toHaveLength(0)
  })
})
