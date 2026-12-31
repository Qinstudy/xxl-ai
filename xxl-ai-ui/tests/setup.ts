/*
 * Vitest 全局启动钩子：仅在 jsdom 环境下按需补齐缺失的浏览器基础 API，
 * 避免覆盖单测内部自定义的 spy / mock。
 * @author xxl-ai 2026-12-25
 */

import { vi } from 'vitest'

if (typeof window !== 'undefined') {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      })
    })
  }

  if (typeof (globalThis as { CSS?: unknown }).CSS === 'undefined') {
    Object.defineProperty(globalThis, 'CSS', {
      configurable: true,
      writable: true,
      value: {
        escape: (value: string) => String(value).replace(/([^\w-])/g, '\\$1')
      }
    })
  }

  if (typeof globalThis.ResizeObserver === 'undefined') {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: ResizeObserverStub
    })
  }
}
