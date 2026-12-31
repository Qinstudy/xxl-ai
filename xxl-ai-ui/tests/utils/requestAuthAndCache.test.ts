// @vitest-environment jsdom
/*
 * auth.ts / cache.ts / request.ts / modal.ts / download.ts 单元测试
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios'

vi.mock('element-plus', () => ({
  ElMessage: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn()
  }),
  ElMessageBox: {
    alert: vi.fn(),
    confirm: vi.fn(() => Promise.resolve()),
    prompt: vi.fn(() => Promise.resolve({ value: 'ok' }))
  },
  ElNotification: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn()
  }),
  ElLoading: {
    service: vi.fn(() => ({ close: vi.fn() }))
  }
}))

vi.mock('file-saver', () => ({
  saveAs: vi.fn()
}))

import { ElLoading, ElMessage, ElMessageBox } from 'element-plus'
import { saveAs } from 'file-saver'
import { getAuthHeaders, getToken, getTokenKeyHeader, removeToken, setTokenWithAge } from '@/utils/auth'
import cache from '@/utils/cache'
import modal from '@/utils/modal'
import service, { getErrorMessage, isRelogin, request } from '@/utils/request'
import downloadUtil, { download } from '@/utils/download'
import useSpaceStore from '@/store/modules/space'
import { setupPinia } from '../helpers/uiFixtures'

function makeResponse(config: InternalAxiosRequestConfig, data: unknown, responseType = ''): AxiosResponse {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    request: { responseType }
  }
}

describe('auth.ts & cache.ts', () => {
  beforeEach(() => {
    removeToken()
    sessionStorage.clear()
    localStorage.clear()
  })

  /* Admin-Token Cookie 读写删与鉴权头构造（对齐上游 baf77ce3 移除 setToken） */
  it('reads, writes and deletes auth token cookie and headers', () => {
    expect(getTokenKeyHeader()).toBe('xxl-sso-login-token')
    setTokenWithAge('tok-placeholder-1', 1)
    expect(getToken()).toBe('tok-placeholder-1')
    expect(getAuthHeaders()).toEqual({ 'xxl-sso-login-token': 'tok-placeholder-1' })
    setTokenWithAge('tok-placeholder-2', 7)
    expect(getToken()).toBe('tok-placeholder-2')
    removeToken()
    expect(getToken()).toBeUndefined()
  })

  /* session / local cache 字符串与 JSON 读写删及空值保护 */
  it('handles session and local cache safely', () => {
    cache.session.set('k', 'v')
    expect(cache.session.get('k')).toBe('v')
    cache.session.setJSON('obj', { a: 1 })
    expect(cache.session.getJSON<{ a: number }>('obj')).toEqual({ a: 1 })
    cache.session.setJSON('nil', null)
    expect(cache.session.getJSON('nil')).toBeNull()
    cache.session.remove('k')
    expect(cache.session.get('k')).toBeNull()

    cache.local.set('lk', 'lv')
    expect(cache.local.get('lk')).toBe('lv')
    cache.local.remove('lk')
    expect(cache.local.get('lk')).toBeNull()
  })
})

describe('request.ts & modal.ts & download.ts', () => {
  beforeEach(() => {
    setupPinia()
    removeToken()
    sessionStorage.clear()
    isRelogin.show = false
    vi.clearAllMocks()
  })

  /* 请求拦截器注入 token 与 xxl-space-id，响应拦截器解包 code=200 */
  it('injects token and space header and unwraps 200 response', async () => {
    setTokenWithAge('fake-tok', 1)
    const spaceStore = useSpaceStore()
    spaceStore.setCurrentSpace(3)

    const adapter = vi.fn<AxiosAdapter>(async (config) => {
      expect(config.headers['xxl-sso-login-token']).toBe('fake-tok')
      expect(config.headers['xxl-space-id']).toBe('3')
      return makeResponse(config, { code: 200, msg: 'ok', data: { id: 1 } })
    })
    service.defaults.adapter = adapter

    const res = await request<{ id: number }>({ url: '/demo', method: 'get' })
    expect(res.data).toEqual({ id: 1 })
  })

  /* isToken: false 跳过注入；防重复提交拦截 1000ms 内重复 POST */
  it('skips token when isToken=false and blocks duplicate POST within 1s', async () => {
    setTokenWithAge('fake-tok', 1)
    const adapter = vi.fn<AxiosAdapter>(async (config) => {
      if (config.url === '/pub') {
        expect(config.headers['xxl-sso-login-token']).toBeUndefined()
      }
      return makeResponse(config, { code: 200, msg: 'ok', data: null })
    })
    service.defaults.adapter = adapter

    await request({ url: '/pub', method: 'get', headers: { isToken: false } })
    await request({ url: '/save', method: 'post', data: { name: 'a' } })
    await expect(request({ url: '/save', method: 'post', data: { name: 'a' } })).rejects.toThrow()
    await request({ url: '/save', method: 'post', data: { name: 'a' }, headers: { repeatSubmit: false } })
  })

  /* 响应拦截器：blob 透传、301 登录失效单弹窗、业务错误与 HTTP 异常映射 */
  it('handles blob passthrough, 301 relogin prompt, business failure and http errors', async () => {
    expect(getErrorMessage(404)).toBeDefined()

    const blob = new Blob(['bin'], { type: 'application/octet-stream' })
    service.defaults.adapter = async (config) => makeResponse(config, blob, 'blob')
    expect(await request({ url: '/bin', method: 'get', responseType: 'blob' })).toBe(blob)

    service.defaults.adapter = async (config) => makeResponse(config, { code: 301, msg: 'expired', data: null })
    vi.mocked(ElMessageBox.confirm).mockRejectedValueOnce('cancel')
    await expect(request({ url: '/auth-check', method: 'get' })).rejects.toThrow()
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(isRelogin.show).toBe(false)

    service.defaults.adapter = async (config) => makeResponse(config, { code: 500, msg: 'biz fail', data: null })
    await expect(request({ url: '/fail', method: 'get' })).rejects.toThrow('biz fail')
    expect(ElMessage.error).toHaveBeenCalled()

    service.defaults.adapter = async () => Promise.reject(new Error('timeout of 10000ms exceeded'))
    await expect(request({ url: '/slow', method: 'get' })).rejects.toThrow('timeout')
  })

  /* modal & download 委托封装 */
  it('delegates modal and download utilities cleanly', async () => {
    modal.msgSuccess('ok')
    modal.loading('wait')
    modal.closeLoading()
    expect(ElMessage.success).toHaveBeenCalled()
    expect(ElLoading.service).toHaveBeenCalled()

    service.defaults.adapter = async (config) =>
      makeResponse(config, new Blob(['zip'], { type: 'application/zip' }), 'blob')
    downloadUtil.zip('/z', 'a.zip')
    await vi.waitFor(() => expect(saveAs).toHaveBeenCalled())

    service.defaults.adapter = async (config) =>
      makeResponse(config, new Blob(['data'], { type: 'application/octet-stream' }), 'blob')
    download('/exp', { a: 1 }, 'out.xlsx')
    await vi.waitFor(() => expect(saveAs).toHaveBeenCalledTimes(2))
  })
})
