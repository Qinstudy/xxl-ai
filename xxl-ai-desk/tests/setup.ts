/*
 * Vitest 全局启动钩子：
 *   - 静默 Mock electron-log/main，隔离 worker / main 代码对 Electron 运行时的顶层导入；
 *   - 注册 Harness 领域中英文词条（runtime.* 已由 common/shared/i18n 内置）。
 * @author xxl-ai-desk 2026-12-23
 */

import { vi } from 'vitest'

/* 拦截 electron-log/main：提供静默日志桩，避免 Node 环境加载 Electron 依赖 */
vi.mock('electron-log/main', () => {
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn()
  }
  return {
    default: logger,
    ...logger
  }
})

/* 注册 harness.* 领域词条到跨进程 i18n 字典 */
import '@modules/harness/worker/i18n'
