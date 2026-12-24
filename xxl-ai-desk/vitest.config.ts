/*
 * Vitest 单元测试配置：独立于 electron-vite 构建配置，运行 tests/ 下的单测。
 *   - alias 镜像 electron.vite.config.ts，确保 @modules/* 等路径解析一致；
 *   - 加载 @vitejs/plugin-vue 以支持 .vue 单文件组件挂载；
 *   - 默认 node 环境，渲染层 DOM/Vue 单测通过文件顶部 // @vitest-environment jsdom 按需启用。
 * @author xxl-ai-desk 2026-12-23
 */

import { resolve } from 'path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@main': resolve('src/main'),
      '@preload': resolve('src/preload'),
      '@modules': resolve('src/modules'),
      '@renderer': resolve('src/renderer/src'),
      '@resources': resolve('resources'),
      '@': resolve('src/renderer/src')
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
