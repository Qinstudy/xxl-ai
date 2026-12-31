/*
 * Vitest 单元测试配置：独立于 vite.config.ts 构建配置，运行 tests/ 下的前端单测。
 *   - alias 镜像 vite.config.ts（@ -> ./src，~ -> ./）；
 *   - 加载 @vitejs/plugin-vue 支持 .vue 单文件组件挂载；
 *   - 默认 node 环境，需要 DOM / Vue 渲染的测试在文件顶部标注 // @vitest-environment jsdom。
 * @author xxl-ai 2026-12-25
 */

import { resolve } from 'path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '~': resolve('./'),
      '@': resolve('./src')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    clearMocks: true,
    restoreMocks: true
  }
})
