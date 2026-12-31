/*
 * 前端单元测试共享夹具：Pinia 初始化、SSE 流模拟与 Element Plus 轻量组件桩。
 * @author xxl-ai 2026-12-25
 */

import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, inject, provide, ref } from 'vue'
import { vi } from 'vitest'
import { setLang } from '@/i18n'

/* 重置并激活全新 Pinia 实例 */
export function setupPinia() {
  const pinia = createPinia()
  setActivePinia(pinia)
  return pinia
}

/* 复位全局 i18n 语言到中文 */
export function resetTestI18n(lang: 'zh' | 'en' = 'zh') {
  setLang(lang)
}

/* 构造 SSE ReadableStreamDefaultReader（按给定文本分块依次输出） */
export function createSseReader(chunks: string[]): ReadableStreamDefaultReader<Uint8Array> {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
  return stream.getReader()
}

/* 通用图标占位桩 */
export const IconStub = defineComponent({
  name: 'IconStub',
  template: '<span class="icon-stub" />'
})

/* Element Plus 常用图标桩映射（覆写全局注册图标避免 Vue warn） */
export const ELEMENT_ICON_STUBS: Record<string, typeof IconStub> = {
  Loading: IconStub,
  ArrowDown: IconStub,
  CircleClose: IconStub,
  CircleCheck: IconStub,
  Check: IconStub,
  CopyDocument: IconStub,
  Download: IconStub,
  Close: IconStub,
  TopRight: IconStub,
  Delete: IconStub,
  CaretRight: IconStub,
  FolderOpened: IconStub,
  Folder: IconStub,
  Document: IconStub,
  DocumentAdd: IconStub,
  EditPen: IconStub,
  Collection: IconStub,
  Tools: IconStub,
  Cpu: IconStub,
  Connection: IconStub,
  Reading: IconStub,
  Monitor: IconStub,
  Warning: IconStub,
  InfoFilled: IconStub
}

/* v-loading 指令轻量空桩 */
export const vLoadingDirective = {
  mounted() {},
  updated() {}
}

/* el-icon 轻量桩 */
export const ElIconStub = defineComponent({
  name: 'ElIcon',
  template: '<span class="el-icon"><slot /></span>'
})

/* el-empty 轻量桩 */
export const ElEmptyStub = defineComponent({
  name: 'ElEmpty',
  props: {
    description: { type: String, default: '' },
    imageSize: { type: Number, default: 0 }
  },
  template: '<div class="el-empty-stub" :data-description="description" :data-image-size="imageSize">{{ description }}</div>'
})

/* ElImageViewer 轻量桩 */
export const ElImageViewerStub = defineComponent({
  name: 'ElImageViewer',
  props: {
    urlList: { type: Array, default: () => [] },
    initialIndex: { type: Number, default: 0 },
    hideOnClickModal: { type: Boolean, default: false },
    teleported: { type: Boolean, default: false }
  },
  emits: ['close'],
  template:
    '<div class="el-image-viewer-stub" :data-count="urlList.length" :data-index="initialIndex"><button class="viewer-close" @click="$emit(\'close\')">close</button></div>'
})

/* el-radio-group / el-radio-button 轻量桩 */
const RADIO_KEY = Symbol('el-radio-group')
export const ElRadioGroupStub = defineComponent({
  name: 'ElRadioGroup',
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(props, { emit, slots }) {
    provide(RADIO_KEY, {
      modelValue: () => props.modelValue,
      select: (val: string | number) => {
        emit('update:modelValue', val)
        emit('change', val)
      }
    })
    return () => h('div', { class: 'el-radio-group-stub' }, slots.default?.())
  }
})

export const ElRadioButtonStub = defineComponent({
  name: 'ElRadioButton',
  props: {
    label: { type: [String, Number], default: '' },
    value: { type: [String, Number], default: undefined }
  },
  setup(props, { slots }) {
    const group = inject<{ modelValue: () => string | number; select: (val: string | number) => void }>(RADIO_KEY)
    const val = props.value !== undefined ? props.value : props.label
    return () =>
      h(
        'button',
        {
          class: ['el-radio-button-stub', { active: group?.modelValue() === val }],
          'data-value': String(val),
          onClick: () => group?.select(val)
        },
        slots.default?.() ?? String(val)
      )
  }
})

/* el-tree 轻量桩：支持递归渲染、默认插槽、node-click/node-expand/node-collapse 与 setCurrentKey */
export interface TreeStubNode {
  key?: string | number
  id?: string | number
  label?: string
  children?: TreeStubNode[]
  [k: string]: unknown
}

export const ElTreeStub = defineComponent({
  name: 'ElTree',
  props: {
    data: { type: Array, default: () => [] },
    nodeKey: { type: String, default: 'key' },
    currentNodeKey: { type: [String, Number], default: '' },
    defaultExpandedKeys: { type: Array, default: () => [] },
    expandOnClickNode: { type: Boolean, default: true },
    highlightCurrent: { type: Boolean, default: false }
  },
  emits: ['node-click', 'node-expand', 'node-collapse'],
  setup(props, { emit, slots, expose }) {
    const setCurrentKey = vi.fn()
    expose({ setCurrentKey })

    const renderNodes = (nodes: TreeStubNode[]): ReturnType<typeof h>[] =>
      nodes.map((node) => {
        const key = String(node[props.nodeKey] ?? node.key ?? node.id ?? '')
        const children = Array.isArray(node.children) ? node.children : []
        return h('div', { class: 'el-tree-node-stub', 'data-node-key': key }, [
          h(
            'div',
            {
              class: ['el-tree-node-content', { 'is-current': String(props.currentNodeKey) === key }],
              onClick: () => emit('node-click', node)
            },
            slots.default ? slots.default({ node: { data: node, key }, data: node }) : String(node.label ?? key)
          ),
          children.length > 0
            ? h('button', { class: 'el-tree-expand-btn', 'data-expand-key': key, onClick: () => emit('node-expand', node) }, '+')
            : null,
          children.length > 0
            ? h('button', { class: 'el-tree-collapse-btn', 'data-collapse-key': key, onClick: () => emit('node-collapse', node) }, '-')
            : null,
          children.length > 0 ? h('div', { class: 'el-tree-children' }, renderNodes(children)) : null
        ])
      })

    return () => h('div', { class: 'el-tree-stub', 'data-expanded-keys': JSON.stringify(props.defaultExpandedKeys) }, renderNodes(props.data as TreeStubNode[]))
  }
})

/* el-dropdown / el-dropdown-menu / el-dropdown-item 轻量桩 */
const DROPDOWN_KEY = Symbol('el-dropdown')
export const ElDropdownStub = defineComponent({
  name: 'ElDropdown',
  props: { trigger: { type: String, default: 'hover' } },
  emits: ['command'],
  setup(_props, { emit, slots }) {
    provide(DROPDOWN_KEY, (cmd: unknown) => emit('command', cmd))
    return () => h('div', { class: 'el-dropdown-stub' }, [slots.default?.(), slots.dropdown?.()])
  }
})

export const ElDropdownMenuStub = defineComponent({
  name: 'ElDropdownMenu',
  template: '<div class="el-dropdown-menu-stub"><slot /></div>'
})

export const ElDropdownItemStub = defineComponent({
  name: 'ElDropdownItem',
  props: {
    command: { type: [String, Number, Object], default: undefined },
    disabled: { type: Boolean, default: false }
  },
  setup(props, { slots }) {
    const dispatch = inject<(cmd: unknown) => void>(DROPDOWN_KEY)
    return () =>
      h(
        'button',
        {
          class: ['el-dropdown-item-stub', { 'is-disabled': props.disabled }],
          disabled: props.disabled,
          'data-command': String(props.command ?? ''),
          onClick: () => {
            if (!props.disabled) {
              dispatch?.(props.command)
            }
          }
        },
        slots.default?.()
      )
  }
})

/* el-pagination 轻量桩 */
export const ElPaginationStub = defineComponent({
  name: 'ElPagination',
  props: {
    currentPage: { type: Number, default: 1 },
    pageSize: { type: Number, default: 20 },
    total: { type: Number, default: 0 },
    pageSizes: { type: Array, default: () => [10, 20, 50, 100] },
    pagerCount: { type: Number, default: 7 },
    layout: { type: String, default: '' },
    background: { type: Boolean, default: false }
  },
  emits: ['update:current-page', 'update:page-size', 'current-change', 'size-change'],
  setup(props, { emit }) {
    const triggerPage = ref(props.currentPage)
    return () =>
      h('div', {
        class: 'el-pagination-stub',
        'data-total': String(props.total),
        'data-page': String(props.currentPage),
        'data-size': String(props.pageSize),
        'data-pager-count': String(props.pagerCount),
        'data-layout': props.layout,
        'data-background': String(props.background),
        'data-ref': String(triggerPage.value)
      }, [
        h('button', {
          class: 'stub-next-page',
          onClick: () => {
            emit('update:current-page', props.currentPage + 1)
            emit('current-change', props.currentPage + 1)
          }
        }, 'next'),
        h('button', {
          class: 'stub-size-20',
          onClick: () => {
            emit('update:page-size', 20)
            emit('size-change', 20)
          }
        }, '20'),
        h('button', {
          class: 'stub-size-50',
          onClick: () => {
            emit('update:page-size', 50)
            emit('size-change', 50)
          }
        }, '50')
      ])
  }
})
