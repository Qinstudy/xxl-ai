/*
 * Vitest 单元测试配置：独立于 electron-vite 构建配置，仅运行 tests/ 下的 Node 单测。
 *   - alias 镜像 electron.vite.config.ts，确保 @modules/* 等路径解析一致；
 *   - 默认 node 环境，避免提前引入 happy-dom / @vue/test-utils。
 * @author xxl-ai-desk 2026-12-23
 */

import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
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
