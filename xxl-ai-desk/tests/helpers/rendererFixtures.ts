/*
 * 渲染层 DOM / Vue SFC 单测公共辅助：
 *   - 导入 shell/i18n 组合根注册全量中英文词条；
 *   - 提供 Element Plus 图标与轻量容器桩，避免控制台输出未知组件警告。
 * @author xxl-ai-desk 2026-12-24
 */

import { setLanguage } from '@renderer/shell/i18n'

/* 恢复渲染层语言为默认中文 */
export function resetRendererLocale(): void {
  setLanguage('zh')
}

/* 轻量占位图标组件 */
const IconStub = { template: '<span class="icon-stub" />' }

/* 常用 Element Plus 与公共组件轻量桩 */
export const COMMON_STUBS = {
  DeskTooltip: {
    props: ['content', 'placement'],
    template: '<span class="desk-tooltip-stub" :data-tip="content"><slot /></span>'
  },
  'el-tooltip': {
    inheritAttrs: false,
    template: '<span class="el-tooltip-stub"><slot /></span>'
  },
  'el-icon': {
    template: '<span class="el-icon"><slot /></span>'
  },
  'el-button': {
    props: ['disabled', 'type'],
    emits: ['click'],
    template:
      '<button type="button" class="el-button-stub" :class="type ? `el-button--${type}` : \'\'" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>'
  },
  'el-empty': {
    props: ['description', 'imageSize'],
    template:
      '<div class="el-empty-stub" :data-description="description" :data-image-size="imageSize"><slot /></div>'
  },
  'el-popover': {
    props: ['visible', 'width'],
    template:
      '<div class="el-popover-stub" :data-visible="visible" :data-width="width"><slot name="reference" /><div class="el-popover-content"><slot /></div></div>'
  },
  /* 常用图标桩 */
  ArrowDown: IconStub,
  ArrowUp: IconStub,
  Circle: IconStub,
  CircleCheckFilled: IconStub,
  CircleCloseFilled: IconStub,
  Close: IconStub,
  Coin: IconStub,
  CopyDocument: IconStub,
  Delete: IconStub,
  Download: IconStub,
  EditPen: IconStub,
  Loading: IconStub,
  QuestionFilled: IconStub,
  Search: IconStub,
  TopRight: IconStub,
  WarningFilled: IconStub
}
