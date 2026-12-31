// @vitest-environment jsdom
/*
 * 聊天交互组件与状态指示单测：
 *   - 覆盖 FileCard.vue、ApprovalPanel.vue、QuestionPanel.vue、InteractionPanel.vue；
 *   - 覆盖 ContextUsage.vue、TokenUsage.vue、ThinkingTicker.vue 与 useToolView.ts。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { COMMON_STUBS, resetRendererLocale } from '../../../../helpers/rendererFixtures'

const chatWidgetMocks = vi.hoisted(() => ({
  saveFile: vi.fn<(path: string, name?: string) => Promise<void>>(async () => {}),
  messageError: vi.fn()
}))

vi.mock('@modules/common/renderer/api', () => ({
  api: {
    shell: {
      saveFile: chatWidgetMocks.saveFile
    }
  }
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    error: chatWidgetMocks.messageError,
    success: vi.fn()
  }
}))

import FileCard from '@modules/chat/renderer/components/FileCard.vue'
import ApprovalPanel from '@modules/chat/renderer/components/interaction/ApprovalPanel.vue'
import QuestionPanel from '@modules/chat/renderer/components/interaction/QuestionPanel.vue'
import InteractionPanel from '@modules/chat/renderer/components/interaction/InteractionPanel.vue'
import ContextUsage from '@modules/chat/renderer/components/ContextUsage.vue'
import TokenUsage from '@modules/chat/renderer/components/TokenUsage.vue'
import ThinkingTicker from '@modules/chat/renderer/components/ThinkingTicker.vue'
import { toolArgsText, toolView } from '@modules/chat/renderer/composables/useToolView'
import { useSettingsStore } from '@modules/settings/settings/renderer'
import type {
  ApprovalInteractionRequest,
  ChatInteractionPrompt,
  QuestionInteractionRequest
} from '@modules/chat/shared'

/* 轻量双向 v-model 表单控件桩：避免 happy-dom 加载完整 Element Plus CSS/Popper */
const FORM_STUBS = {
  ...COMMON_STUBS,
  'el-radio-group': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    provide() {
      return {
        radioGroup: {
          getValue: () => (this as unknown as { modelValue: string }).modelValue,
          setValue: (v: string) =>
            (this as unknown as { $emit: (e: string, v: string) => void }).$emit(
              'update:modelValue',
              v
            )
        }
      }
    },
    template: '<div class="el-radio-group-stub"><slot /></div>'
  },
  'el-radio': {
    props: ['value'],
    inject: ['radioGroup'],
    template:
      '<label class="el-radio-stub" :class="{ \'is-checked\': radioGroup.getValue() === value }">' +
      '<input type="radio" :value="value" :checked="radioGroup.getValue() === value" @change="radioGroup.setValue(value)" />' +
      '<slot /></label>'
  },
  'el-checkbox-group': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    provide() {
      return {
        checkboxGroup: {
          has: (v: string) =>
            ((this as unknown as { modelValue: string[] }).modelValue ?? []).includes(v),
          toggle: (v: string) => {
            const self = this as unknown as {
              modelValue: string[]
              $emit: (e: string, v: string[]) => void
            }
            const cur = new Set(self.modelValue ?? [])
            if (cur.has(v)) {
              cur.delete(v)
            } else {
              cur.add(v)
            }
            self.$emit('update:modelValue', [...cur])
          }
        }
      }
    },
    template: '<div class="el-checkbox-group-stub"><slot /></div>'
  },
  'el-checkbox': {
    props: ['value'],
    inject: ['checkboxGroup'],
    template:
      '<label class="el-checkbox-stub" :class="{ \'is-checked\': checkboxGroup.has(value) }">' +
      '<input type="checkbox" :value="value" :checked="checkboxGroup.has(value)" @change="checkboxGroup.toggle(value)" />' +
      '<slot /></label>'
  },
  'el-input': {
    props: ['modelValue', 'placeholder', 'maxlength'],
    emits: ['update:modelValue'],
    methods: {
      focus() {}
    },
    template:
      '<input class="el-input-stub" :value="modelValue" :placeholder="placeholder" @input="$emit(\'update:modelValue\', $event.target.value)" />'
  }
}

beforeEach(() => {
  resetRendererLocale()
  setActivePinia(createPinia())
  chatWidgetMocks.saveFile.mockReset()
  chatWidgetMocks.saveFile.mockResolvedValue(undefined)
  chatWidgetMocks.messageError.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('FileCard.vue', () => {
  it('正确计算扩展名徽章、支持移除事件与下载失败提示', async () => {
    const cases = [
      { name: 'report.xlsx', badge: 'XLSX' },
      { name: 'notes.markdown', badge: 'MARK' },
      { name: 'Makefile', badge: 'FILE' }
    ]
    for (const item of cases) {
      const w = mount(FileCard, {
        props: {
          file: { name: item.name, path: `/tmp/${item.name}`, size: 2048, kind: 'document' },
          removable: true
        },
        global: { stubs: COMMON_STUBS }
      })
      expect(w.find('.file-card-badge').text()).toBe(item.badge)
      await w.find('.file-card-remove').trigger('click')
      expect(w.emitted('remove')?.length).toBe(1)
    }

    const w = mount(FileCard, {
      props: {
        file: { name: 'data.csv', path: '/tmp/data.csv', size: 1024, kind: 'document' }
      },
      global: { stubs: COMMON_STUBS }
    })
    expect(w.find('.file-card-remove').exists()).toBe(false)
    await w.find('.file-card-main').trigger('click')
    expect(chatWidgetMocks.saveFile).toHaveBeenCalledWith('/tmp/data.csv', 'data.csv')

    chatWidgetMocks.saveFile.mockRejectedValueOnce(new Error('disk full'))
    await w.find('.file-card-main').trigger('click')
    await vi.waitFor(() => {
      expect(chatWidgetMocks.messageError).toHaveBeenCalled()
    })
  })
})

describe('ApprovalPanel 与 InteractionPanel', () => {
  it('展示命令/写入审批明细并回传拒绝、单次允许与本会话允许', async () => {
    const cmdReq: ApprovalInteractionRequest = {
      type: 'approval',
      title: '需要授权',
      message: '需要授权',
      permission: {
        tool: 'bash',
        action: 'command',
        command: 'rm -rf /outside/tmp',
        paths: ['/outside/tmp', '/outside/b'],
        root: '/workspace'
      }
    }
    const prompt: ChatInteractionPrompt = {
      requestId: 'req-1',
      sessionId: 7,
      request: cmdReq
    }

    const wrapper = mount(InteractionPanel, {
      props: { prompt, queued: 3 },
      global: { stubs: COMMON_STUBS }
    })

    expect(wrapper.find('.interaction-queue').text()).toBe('+2')
    /* 与 title 重复的 message 不再重复展示 */
    expect(wrapper.find('.interaction-message').exists()).toBe(false)
    expect(wrapper.find('.detail-value.command').text()).toBe('rm -rf /outside/tmp')
    expect(wrapper.findAll('.detail-row').length).toBe(4)

    const buttons = wrapper.findAll('button.el-button-stub')
    await buttons[0].trigger('click')
    await buttons[1].trigger('click')
    await buttons[2].trigger('click')
    expect(wrapper.emitted('respond')).toEqual([
      ['req-1', { status: 'declined' }],
      ['req-1', { status: 'allowed', remember: true }],
      ['req-1', { status: 'allowed', remember: false }]
    ])

    const writeWrapper = mount(ApprovalPanel, {
      props: {
        request: {
          type: 'approval',
          title: '写入授权',
          message: '写入授权',
          permission: { tool: 'write', action: 'write', paths: ['/ext/a.txt'], root: '/workspace' }
        }
      },
      global: { stubs: COMMON_STUBS }
    })
    expect(writeWrapper.find('.detail-value.command').exists()).toBe(false)
  })
})

describe('QuestionPanel.vue', () => {
  it('支持单选空提交校验、__other__ 冲突规避与标签归一去重', async () => {
    const req: QuestionInteractionRequest = {
      type: 'question',
      title: '请选择方案',
      message: '选择一种实现',
      multiple: false,
      allowOther: true,
      round: 1,
      total: 2,
      options: [
        { label: '方案A', value: '__other__' },
        { label: '方案B', value: 'b' }
      ]
    }
    const wrapper = mount(QuestionPanel, {
      props: { request: req },
      global: { stubs: FORM_STUBS }
    })

    expect(wrapper.find('.round').text()).toBe('1/2')

    /* 空提交显示校验提示 */
    await wrapper.find('.el-button--primary').trigger('click')
    expect(wrapper.find('.error').exists()).toBe(true)
    expect(wrapper.emitted('respond')).toBeUndefined()

    /* 选中「其他」（value 应已自动避让为 __other___）并输入已有选项标签 */
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios[2].attributes('value')).toBe('__other___')
    await radios[2].setValue(true)
    await nextTick()
    expect(wrapper.find('.error').exists()).toBe(false)

    await wrapper.find('.el-input-stub').setValue('方案B')
    await wrapper.find('.el-button--primary').trigger('click')
    expect(wrapper.emitted('respond')?.[0]).toEqual([{ status: 'answered', value: 'b' }])

    /* 取消按钮回传 declined */
    await wrapper.findAll('.el-button-stub')[0].trigger('click')
    expect(wrapper.emitted('respond')?.[1]).toEqual([{ status: 'declined' }])
  })

  it('支持多选叠加自定义项并去重', async () => {
    const req: QuestionInteractionRequest = {
      type: 'question',
      title: '多选特性',
      message: '',
      multiple: true,
      allowOther: true,
      options: [
        { label: '缓存', value: 'cache' },
        { label: '日志', value: 'log' }
      ]
    }
    const wrapper = mount(QuestionPanel, {
      props: { request: req },
      global: { stubs: FORM_STUBS }
    })

    const boxes = wrapper.findAll('input[type="checkbox"]')
    await boxes[0].setValue(true)
    await boxes[2].setValue(true)
    await nextTick()
    await wrapper.find('.el-input-stub').setValue('监控')
    await wrapper.find('.el-button--primary').trigger('click')
    expect(wrapper.emitted('respond')?.[0]).toEqual([
      { status: 'answered', value: ['cache', '监控'] }
    ])
  })
})

describe('ContextUsage 与 TokenUsage', () => {
  it('ContextUsage 按占比分级并处理越界与未知窗口', () => {
    const normal = mount(ContextUsage, {
      props: {
        used: 300,
        window: 1000,
        breakdown: { systemTokens: 100, toolTokens: 50, messageTokens: 150 }
      },
      global: { stubs: COMMON_STUBS }
    })
    expect(normal.find('.ring-progress').classes()).toContain('normal')
    expect(normal.findAll('.context-bar-segment').length).toBe(3)

    const warn = mount(ContextUsage, {
      props: { used: 750, window: 1000, breakdown: null },
      global: { stubs: COMMON_STUBS }
    })
    expect(warn.find('.ring-progress').classes()).toContain('warning')

    const danger = mount(ContextUsage, {
      props: { used: 1500, window: 1000, breakdown: null },
      global: { stubs: COMMON_STUBS }
    })
    expect(danger.find('.ring-progress').classes()).toContain('danger')
    expect(danger.find('.context-bar-fill').attributes('style')).toContain('width: 100%')

    const unknown = mount(ContextUsage, {
      props: { used: 1200, window: null, breakdown: null },
      global: { stubs: COMMON_STUBS }
    })
    expect(unknown.find('.context-bar').exists()).toBe(false)
    expect(unknown.find('.context-label').text()).not.toContain('%')
  })

  it('TokenUsage 根据 cacheHit 切换胶囊文案', () => {
    const settings = useSettingsStore()
    settings.settings.language = 'zh'

    const withoutCache = mount(TokenUsage, {
      props: {
        usage: { total: 1200, input: 800, cacheRead: 0, cacheWrite: 0, output: 400, cacheHit: null }
      },
      global: { stubs: COMMON_STUBS }
    })
    expect(withoutCache.text()).toContain('—')

    const withCache = mount(TokenUsage, {
      props: {
        usage: { total: 2000, input: 500, cacheRead: 1000, cacheWrite: 0, output: 500, cacheHit: 67 }
      },
      global: { stubs: COMMON_STUBS }
    })
    expect(withCache.text()).toContain('67%')
  })
})

describe('ThinkingTicker 与 useToolView', () => {
  it('ThinkingTicker 折叠空白、截断尾部 120 字并在卸载时取消 rAF 与 ResizeObserver', async () => {
    const cancelRaf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    const disconnect = vi.fn()
    const origMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    })
    const origRO = window.ResizeObserver
    Object.defineProperty(window, 'ResizeObserver', {
      configurable: true,
      value: class {
        observe() {}
        disconnect() {
          disconnect()
        }
      }
    })
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(99)

    const longText = `  start\n  ${'a'.repeat(130)}TAIL  `
    const wrapper = mount(ThinkingTicker, { props: { text: longText } })
    await nextTick()
    const displayed = wrapper.find('.thinking-ticker-text').text()
    expect(displayed.startsWith('…')).toBe(true)
    expect(displayed.endsWith('TAIL')).toBe(true)
    expect(displayed.length).toBe(121)

    wrapper.unmount()
    expect(cancelRaf).toHaveBeenCalledWith(99)
    expect(disconnect).toHaveBeenCalledTimes(1)

    Object.defineProperty(window, 'matchMedia', { configurable: true, value: origMatchMedia })
    Object.defineProperty(window, 'ResizeObserver', { configurable: true, value: origRO })
  })

  it('useToolView 生成图标/标题/摘要，toolArgsText 对循环引用安全降级', () => {
    const view = toolView({
      id: 'c1',
      name: 'read',
      status: 'done',
      args: { path: '/src/app.ts' },
      startedAt: 0
    })
    expect(view.icon).toBe('Document')
    expect(view.title).toBeTruthy()
    expect(view.detail).toBe('/src/app.ts')

    expect(toolArgsText(undefined)).toBe('')
    expect(toolArgsText({ a: 1 })).toBe('{\n  "a": 1\n}')
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(toolArgsText(cyclic)).toBe('[object Object]')
  })
})
