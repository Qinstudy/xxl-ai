// @vitest-environment jsdom
/*
 * 自定义指令（hasPermi / hasRole / copyText）单元测试
 * @author xxl-ai 2026-12-25
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DirectiveBinding, ObjectDirective } from 'vue'
import hasPermi from '@/directive/modules/hasPermi'
import hasRole from '@/directive/modules/hasRole'
import copyText from '@/directive/modules/copyText'
import useUserStore from '@/store/modules/user'
import { setupPinia } from '../helpers/uiFixtures'

describe('directives', () => {
  beforeEach(() => {
    setupPinia()
    document.body.innerHTML = ''
  })

  /* hasPermi：有权限保留、无权限移除 DOM、空/非法参数抛错 */
  it('hasPermi keeps permitted elements, removes others and throws on invalid binding', () => {
    const userStore = useUserStore()
    userStore.permissions = ['agent:default']

    const parent = document.createElement('div')
    const okEl = document.createElement('button')
    const denyEl = document.createElement('button')
    parent.append(okEl, denyEl)

    const hasPermiObj = hasPermi as ObjectDirective<HTMLElement, string[]>
    hasPermiObj.mounted!(okEl, { value: ['agent:default'] } as DirectiveBinding, null as never, null as never)
    hasPermiObj.mounted!(denyEl, { value: ['system:user'] } as DirectiveBinding, null as never, null as never)
    expect(parent.contains(okEl)).toBe(true)
    expect(parent.contains(denyEl)).toBe(false)

    expect(() =>
      hasPermiObj.mounted!(okEl, { value: [] } as DirectiveBinding, null as never, null as never)
    ).toThrow()
  })

  /* hasRole：有角色保留、无角色移除 DOM、非法参数抛错 */
  it('hasRole keeps authorized elements, removes others and throws on invalid binding', () => {
    const userStore = useUserStore()
    userStore.roles = ['user']

    const parent = document.createElement('div')
    const okEl = document.createElement('span')
    const denyEl = document.createElement('span')
    parent.append(okEl, denyEl)

    const hasRoleObj = hasRole as ObjectDirective<HTMLElement, string[]>
    hasRoleObj.mounted!(okEl, { value: ['user'] } as DirectiveBinding, null as never, null as never)
    hasRoleObj.mounted!(denyEl, { value: ['admin'] } as DirectiveBinding, null as never, null as never)
    expect(parent.contains(okEl)).toBe(true)
    expect(parent.contains(denyEl)).toBe(false)

    expect(() =>
      hasRoleObj.mounted!(okEl, { value: 'admin' } as unknown as DirectiveBinding, null as never, null as never)
    ).toThrow()
  })

  /* copyText：支持 :callback、点击复制与 unmounted 清理属性 */
  it('copyText copies text on click, invokes callback and cleans up on unmount', () => {
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(true)
    })
    const el = document.createElement('button')
    const cb = vi.fn()

    const copyTextObj = copyText as ObjectDirective<HTMLElement>
    copyTextObj.beforeMount!(el, { arg: 'callback', value: cb } as DirectiveBinding, null as never, null as never)
    copyTextObj.beforeMount!(el, { value: 'hello-copy' } as DirectiveBinding, null as never, null as never)

    el.click()
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(cb).toHaveBeenCalledWith('hello-copy')

    copyTextObj.unmounted!(el, {} as DirectiveBinding, null as never, null as never)
    expect(el.$copyValue).toBeUndefined()
    expect(el.$copyCallback).toBeUndefined()
    expect(el.$destroyCopy).toBeUndefined()
  })
})
