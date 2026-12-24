// @vitest-environment jsdom
/*
 * 浏览器 Agent 注入脚本单测：
 *   - 在 jsdom 真实 document 中执行 build*Script 生成的 IIFE；
 *   - 覆盖读取/探针、快照稳定 ref 与 Shadow DOM、点击/定位/悬停/拖拽/滚动、表单填写、对话框拦截；
 *   - 以 it.fails() 锁定 DEFECT-R08 与 DEFECT-R09。
 * @author xxl-ai-desk 2026-12-24
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildClearScript,
  buildClickScript,
  buildDialogHookScript,
  buildDialogScript,
  buildDragScript,
  buildFillScript,
  buildMoveScript,
  buildPressScript,
  buildProbeScript,
  buildReadScript,
  buildScrollScript,
  buildSnapshotScript,
  buildTargetScript,
  buildTypeScript
} from '@modules/toolPanel/browser/renderer/utils/browserScripts'

/* 执行生成的页面注入脚本 */
function runScript<T = unknown>(script: string): T {
  return (window as unknown as { eval: (code: string) => T }).eval(script)
}

/* jsdom 默认元素矩形为全 0 且 opacity 为空串：桩化可见元素几何框与默认可见性 */
function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number }
): void {
  if (el instanceof HTMLElement && !el.style.opacity) {
    el.style.opacity = '1'
  }
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => rect
    })
  })
}

let origScrollIntoView: PropertyDescriptor | undefined
let origInnerText: PropertyDescriptor | undefined

beforeEach(() => {
  /* jsdom 未内置 scrollIntoView 与 innerText：测试期间轻量补充，afterEach 恢复 */
  origScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn()
  })
  origInnerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText')
  if (!origInnerText) {
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
      configurable: true,
      get(this: HTMLElement) {
        return this.textContent ?? ''
      },
      set(this: HTMLElement, value: string) {
        this.textContent = value
      }
    })
  }
})

afterEach(() => {
  if (origScrollIntoView) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', origScrollIntoView)
  } else {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  }
  if (!origInnerText) {
    delete (HTMLElement.prototype as { innerText?: unknown }).innerText
  }
  document.body.innerHTML = ''
  const win = window as unknown as Record<string, unknown>
  delete win.__deskAgentSnapshot
  delete win.__deskAgentDialogHooked
  delete win.__deskAgentDialogs
  delete win.__deskAgentDialogPolicy
  vi.restoreAllMocks()
})

describe('browserScripts 读取、探针与快照', () => {
  it('buildReadScript / buildProbeScript 支持全页、选择器、开放 Shadow DOM 与缺失提示', () => {
    document.body.innerHTML = '<div id="main">Main Text</div><div id="host"></div>'
    const shadow = document.getElementById('host')!.attachShadow({ mode: 'open' })
    const inner = document.createElement('p')
    inner.id = 'inside'
    inner.textContent = 'Shadow Content'
    shadow.appendChild(inner)

    const mainRead = runScript<{ text?: string; missing?: boolean }>(buildReadScript('#main'))
    expect(mainRead.text).toBe('Main Text')

    const shadowRead = runScript<{ text?: string; missing?: boolean }>(buildReadScript('#inside'))
    expect(shadowRead.text).toBe('Shadow Content')

    const missingRead = runScript<{ missing?: boolean }>(buildReadScript('#not-found'))
    expect(missingRead.missing).toBe(true)

    expect(runScript<{ matched: boolean }>(buildProbeScript({ selector: '#inside' })).matched).toBe(
      true
    )
    expect(runScript<{ matched: boolean }>(buildProbeScript({ text: 'Main Text' })).matched).toBe(
      true
    )
    expect(runScript<{ matched: boolean }>(buildProbeScript({ text: 'Nope' })).matched).toBe(false)
  })

  it('buildSnapshotScript 过滤隐藏节点、穿透 Shadow DOM、复用稳定 ref 并保留 totalNodes', () => {
    document.body.innerHTML = [
      '<a id="lnk" href="https://example.com">Docs</a>',
      '<button id="btn" aria-label="Save">Submit</button>',
      '<input id="inp" type="text" placeholder="Name" value="Alice">',
      '<input id="chk" type="checkbox" checked>',
      '<select id="sel"><option value="a">A</option></select>',
      '<button id="hidden" style="display:none">Hidden</button>',
      '<button id="zero">Zero</button>',
      '<button id="transparent" style="opacity:0">Transparent</button>',
      '<div id="host"></div>'
    ].join('')
    const host = document.getElementById('host')!
    const shadow = host.attachShadow({ mode: 'open' })
    const shadowBtn = document.createElement('button')
    shadowBtn.textContent = 'Shadow Btn'
    shadow.appendChild(shadowBtn)

    for (const id of ['lnk', 'btn', 'inp', 'chk', 'sel', 'hidden', 'transparent']) {
      mockRect(document.getElementById(id)!, { left: 10, top: 10, width: 100, height: 30 })
    }
    mockRect(document.getElementById('zero')!, { left: 0, top: 0, width: 0, height: 0 })
    mockRect(shadowBtn, { left: 20, top: 50, width: 80, height: 24 })

    const first = runScript<{
      nodes: Array<{ ref: string; role: string; name: string; checked?: boolean }>
      totalNodes: number
    }>(buildSnapshotScript(4))

    expect(first.totalNodes).toBe(6)
    expect(first.nodes.length).toBe(4)
    expect(first.nodes.map((n) => n.role)).toEqual(['link', 'button', 'textbox', 'checkbox'])
    expect(first.nodes[1].name).toBe('Save')
    expect(first.nodes[3].checked).toBe(true)

    /* 第二次快照复用相同元素 ref */
    const second = runScript<{ nodes: Array<{ ref: string; role: string }> }>(
      buildSnapshotScript(10)
    )
    expect(second.nodes.slice(0, 4).map((n) => n.ref)).toEqual(first.nodes.map((n) => n.ref))
    expect(second.nodes.some((n) => n.role === 'combobox')).toBe(true)
    expect(second.nodes.length).toBe(6)
  })
})

describe('browserScripts 交互动作脚本', () => {
  it('点击、定位、悬停、拖拽与滚动按参数派发 DOM 事件', () => {
    document.body.innerHTML =
      '<button id="b" aria-label="Go">Go</button><div id="src">S</div><div id="dst">D</div><input id="focused">'
    const btn = document.getElementById('b')!
    const src = document.getElementById('src')!
    const dst = document.getElementById('dst')!
    const focused = document.getElementById('focused')!
    mockRect(btn, { left: 10, top: 20, width: 100, height: 40 })
    mockRect(src, { left: 0, top: 0, width: 20, height: 20 })
    mockRect(dst, { left: 100, top: 100, width: 20, height: 20 })
    mockRect(focused, { left: 30, top: 40, width: 120, height: 30 })

    const events: string[] = []
    btn.addEventListener('click', (e) => events.push(`click:${(e as MouseEvent).ctrlKey}`))
    btn.addEventListener('contextmenu', () => events.push('contextmenu'))
    btn.addEventListener('mouseover', () => events.push('mouseover'))
    btn.addEventListener('mouseenter', () => events.push('mouseenter'))
    btn.addEventListener('mousemove', () => events.push('mousemove'))

    expect(
      runScript<{ ok: boolean }>(
        buildClickScript({ selector: '#b', button: 'left', count: 2, modifiers: ['control'] })
      ).ok
    ).toBe(true)
    expect(
      runScript<{ ok: boolean }>(buildClickScript({ selector: '#b', button: 'right', count: 1 }))
        .ok
    ).toBe(true)
    expect(runScript<{ ok: boolean }>(buildMoveScript({ selector: '#b' })).ok).toBe(true)
    expect(events).toEqual([
      'click:true',
      'click:true',
      'contextmenu',
      'mouseover',
      'mouseenter',
      'mousemove'
    ])

    /* 拖拽：1 次 mousedown + 8 次 mousemove + 1 次 mouseup（jsdom 对 MouseEvent.view 校验真实 Window） */
    let down = 0
    let move = 0
    let up = 0
    src.addEventListener('mousedown', () => (down += 1))
    src.addEventListener('mousemove', () => (move += 1))
    dst.addEventListener('mouseup', () => (up += 1))
    const OrigMouseEvent = window.MouseEvent
    Object.defineProperty(window, 'MouseEvent', {
      configurable: true,
      value: class CompatMouseEvent extends OrigMouseEvent {
        constructor(type: string, init?: MouseEventInit) {
          super(type, init ? { ...init, view: undefined } : undefined)
        }
      }
    })
    expect(
      runScript<{ ok: boolean }>(
        buildDragScript({ from: { selector: '#src' }, to: { selector: '#dst' } })
      ).ok
    ).toBe(true)
    Object.defineProperty(window, 'MouseEvent', { configurable: true, value: OrigMouseEvent })
    expect({ down, move, up }).toEqual({ down: 1, move: 8, up: 1 })

    /* buildTargetScript：显式定位缺失报错；省略定位且 focus=true 回退焦点 */
    expect(runScript<{ ok: boolean; error?: string }>(buildTargetScript({ selector: '#nope' }))).toEqual({
      ok: false,
      error: 'missing'
    })
    focused.focus()
    const target = runScript<{ ok: boolean; x: number; y: number }>(
      buildTargetScript({ focus: true })
    )
    expect(target.ok).toBe(true)
    expect(target.x).toBe(90)
    expect(target.y).toBe(55)

    /* 滚动：不抛错并返回 ok */
    const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    expect(runScript<{ ok: boolean }>(buildScrollScript({ direction: 'down', amount: 200 })).ok).toBe(
      true
    )
    expect(scrollBySpy).toHaveBeenCalled()
  })

  it('buildFillScript 填写各类控件并派发事件，支持 form.requestSubmit 与缺失报告', () => {
    document.body.innerHTML = [
      '<form id="f">',
      '<input id="txt" type="text">',
      '<textarea id="ta"></textarea>',
      '<select id="sel"><option value="v1">One</option><option value="v2">Two</option></select>',
      '<input id="chk" type="checkbox">',
      '<div id="ce" contenteditable="true"></div>',
      '</form>'
    ].join('')
    const form = document.getElementById('f') as HTMLFormElement
    const submitSpy = vi.fn()
    Object.defineProperty(form, 'requestSubmit', { value: submitSpy, configurable: true })

    const fired = new Map<string, string[]>()
    for (const id of ['txt', 'ta', 'sel', 'chk', 'ce']) {
      const el = document.getElementById(id)!
      fired.set(id, [])
      el.addEventListener('input', () => fired.get(id)!.push('input'))
      el.addEventListener('change', () => fired.get(id)!.push('change'))
    }

    const res = runScript<{ ok: boolean; filled: number; missing: string[] }>(
      buildFillScript(
        [
          { selector: '#txt', value: 'hello' },
          { selector: '#ta', value: 'multi' },
          { selector: '#sel', value: 'Two' },
          { selector: '#chk', checked: true },
          { selector: '#ce', value: 'rich' },
          { selector: '#sel', value: 'NoSuchOption' }
        ],
        true
      )
    )

    expect(res).toEqual({ ok: true, filled: 5, missing: ['#sel'] })
    expect((document.getElementById('txt') as HTMLInputElement).value).toBe('hello')
    expect((document.getElementById('ta') as HTMLTextAreaElement).value).toBe('multi')
    expect((document.getElementById('sel') as HTMLSelectElement).value).toBe('v2')
    expect((document.getElementById('chk') as HTMLInputElement).checked).toBe(true)
    expect(document.getElementById('ce')!.textContent).toBe('rich')
    expect(submitSpy).toHaveBeenCalledTimes(1)
    for (const list of fired.values()) {
      expect(list).toEqual(['input', 'change'])
    }

    /* 无表单时 submit 返回 form-missing */
    document.body.innerHTML = '<input id="orphan">'
    const noForm = runScript<{ ok: boolean; error?: string }>(
      buildFillScript([{ selector: '#orphan', value: 'x' }], true)
    )
    expect(noForm.ok).toBe(false)
    expect(noForm.error).toBe('form-missing')
  })

  /*
   * DEFECT-R08：src/modules/toolPanel/browser/renderer/utils/browserScripts.ts#L319, L439, L469
   * 实际缺陷：buildClearScript / buildTypeScript / buildPressScript 均无条件回落 `|| __activeEl()`，
   * 显式传入不存在的选择器时不会报错，反而清空或改写当前聚焦的输入框。
   */
  it.fails('DEFECT-R08：显式选择器缺失时不应回落修改当前聚焦元素', () => {
    document.body.innerHTML = '<input id="pwd" value="keep-secret">'
    const pwd = document.getElementById('pwd') as HTMLInputElement
    pwd.focus()

    const clearRes = runScript<{ ok: boolean }>(buildClearScript({ selector: '#missing' }))
    const typeRes = runScript<{ ok: boolean }>(
      buildTypeScript({ selector: '#missing', text: 'oops' })
    )
    const pressRes = runScript<{ ok: boolean }>(
      buildPressScript({ key: 'Enter', selector: '#missing' })
    )

    expect(clearRes.ok).toBe(false)
    expect(typeRes.ok).toBe(false)
    expect(pressRes.ok).toBe(false)
    expect(pwd.value).toBe('keep-secret')
  })
})

describe('browserScripts 原生对话框拦截', () => {
  it('默认 dismiss，单次 accept 策略消费后复位，且最多保留最近 20 条记录', () => {
    runScript(buildDialogHookScript())
    window.alert('hi')
    expect(window.confirm('delete?')).toBe(false)
    expect(window.prompt('name?', 'Alice')).toBeNull()

    runScript(buildDialogScript('accept'))
    expect(window.confirm('ok?')).toBe(true)
    /* 策略已消费，下次恢复默认 dismiss */
    expect(window.confirm('again?')).toBe(false)

    runScript(buildDialogScript('accept', 'Bob'))
    expect(window.prompt('who?', 'Alice')).toBe('Bob')

    for (let i = 0; i < 20; i += 1) {
      window.alert(`msg-${i}`)
    }
    const { dialogs } = runScript<{ dialogs: Array<{ message: string }> }>(
      buildDialogScript('list')
    )
    expect(dialogs.length).toBe(20)
    expect(dialogs[0].message).toBe('msg-0')
    expect(dialogs[19].message).toBe('msg-19')
  })

  /*
   * DEFECT-R09：src/modules/toolPanel/browser/renderer/utils/browserScripts.ts#L504, L517
   * 实际缺陷：buildDialogScript('accept') 未传 promptText 时序列化为 ""，
   * 导致 `policy.promptText ?? defaultValue` 永远不回落到 prompt 的默认值 'Alice'。
   */
  it.fails('DEFECT-R09：accept 未指定 promptText 时应回落 window.prompt 默认值', () => {
    runScript(buildDialogHookScript())
    runScript(buildDialogScript('accept'))
    expect(window.prompt('Name?', 'Alice')).toBe('Alice')
  })
})
