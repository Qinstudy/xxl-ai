/*
 * appCenter/appCenter 与 appCenter/apps/translate 单元测试：
 *   - appService：安装即启用、卸载保配置、重装再启用、订阅与取消订阅、未知应用报错；
 *   - translate/main：设置归一、目标解析错误映射、提示词组装、startTranslate 异步校验与流式开关；
 *   - translate/worker/loop：流式 delta + done 尾段补齐、error 自动重试、abort 中止；
 *   - 已锁定缺陷：
 *     - DEFECT-T01（P2）：translate/main/settingsService.ts#readPositiveInteger 对 null/'' 返回 0 覆盖默认 providerId。
 * @author xxl-ai-desk 2026-12-24
 */

import { join } from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  runTranslateWorker: vi.fn(),
  abortTranslateRequest: vi.fn(),
  resolveModel: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

vi.mock('@modules/appCenter/apps/translate/main/runtime', () => ({
  runTranslateWorker: (...args: unknown[]) => state.runTranslateWorker(...args),
  abortTranslateRequest: (...args: unknown[]) => state.abortTranslateRequest(...args)
}))

vi.mock('@modules/harness/worker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@modules/harness/worker')>()
  return {
    ...actual,
    resolveModel: (...args: unknown[]) => state.resolveModel(...args)
  }
})

import zhTranslate from '@modules/appCenter/apps/translate/i18n/zh.json'
import enTranslate from '@modules/appCenter/apps/translate/i18n/en.json'
import { configureMessages } from '@modules/common/shared/i18n'
import { initDatabase } from '@modules/common/main/db'
import { PROVIDER_DDL } from '@modules/settings/provider/main/ddl'
import { SETTINGS_DDL } from '@modules/settings/settings/main/ddl'
import { APP_CENTER_DDL } from '@modules/appCenter/appCenter/main/ddl'
import { saveProvider } from '@modules/settings/provider/main/providerService'
import {
  getAppConfig,
  getAppState,
  installApp,
  listAppStates,
  patchAppConfig,
  setAppEnabled,
  subscribeAppState,
  uninstallApp
} from '@modules/appCenter/appCenter/main/appService'
import {
  getTranslateSettings,
  saveTranslateSettings
} from '@modules/appCenter/apps/translate/main/settingsService'
import { buildTranslateSystemPrompt } from '@modules/appCenter/apps/translate/main/prompt'
import { resolveTranslateTarget } from '@modules/appCenter/apps/translate/main/modelTarget'
import { startTranslate, stopTranslate } from '@modules/appCenter/apps/translate/main/translateService'
import { abortTranslateLoop, runTranslateLoop } from '@modules/appCenter/apps/translate/worker/loop'
import type { TranslateStreamEvent, TranslateWorkerInput } from '@modules/appCenter/apps/translate/shared'
import { createTempDir, type TempWorkspace } from '../../../../../helpers/tempDir'

describe('appCenter + translate（应用中心与翻译服务/Worker）', () => {
  let workspace: TempWorkspace
  let chatProviderId = 0

  beforeAll(() => {
    configureMessages({ zh: zhTranslate, en: enTranslate })
  })

  beforeEach(() => {
    workspace = createTempDir('desk-translate-test-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.runTranslateWorker.mockReset()
    state.abortTranslateRequest.mockReset()
    state.resolveModel.mockReset()
    initDatabase(PROVIDER_DDL + '\n' + SETTINGS_DDL + '\n' + APP_CENTER_DDL)
    const provider = saveProvider({
      name: 'OpenAI',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk',
      models: [
        { id: 'chat-1', contextWindow: 8192, type: 'chat', tags: [] },
        { id: 'embed-1', contextWindow: 8192, type: 'embedding', tags: [] }
      ]
    })
    chatProviderId = provider.id
  })

  afterEach(() => {
    vi.useRealTimers()
    workspace.cleanup()
  })

  it('appService：安装即启用、卸载保留配置、重装再启用与订阅取消', () => {
    const events: boolean[] = []
    const off = subscribeAppState((s) => events.push(s.enabled))

    expect(() => installApp('not-exists')).toThrow()
    expect(installApp('translate')).toMatchObject({ installed: true, enabled: true })
    patchAppConfig('translate', { glossary: 'API=接口' })
    expect(setAppEnabled('translate', false).enabled).toBe(false)
    expect(uninstallApp('translate')).toMatchObject({ installed: false, enabled: false })
    expect(getAppConfig('translate').glossary).toBe('API=接口')
    expect(installApp('translate').enabled).toBe(true)
    expect(listAppStates()).toHaveLength(1)

    off()
    setAppEnabled('translate', false)
    expect(events).toEqual([true, true, false, false, true])
    expect(getAppState('translate').enabled).toBe(false)
  })

  it('translate/main：设置归一、目标解析、提示词与 startTranslate 事件编排', async () => {
    const saved = saveTranslateSettings({
      providerId: chatProviderId,
      modelId: 'chat-1',
      style: 'academic',
      glossary: 'Agent=智能体',
      customInstruction: '简洁'
    })
    expect(saved.style).toBe('academic')
    expect(resolveTranslateTarget(saved)).toMatchObject({ modelId: 'chat-1' })
    expect('error' in resolveTranslateTarget({ ...saved, modelId: 'embed-1' })).toBe(true)
    expect('error' in resolveTranslateTarget({ ...saved, providerId: 0 })).toBe(true)

    const prompt = buildTranslateSystemPrompt(saved, {
      requestId: 'r1',
      text: 'hi',
      sourceLang: 'auto',
      targetLang: 'en',
      style: 'academic'
    })
    expect(prompt).toContain('Agent=智能体')
    expect(prompt).toContain('简洁')

    /* 空文本异步推送错误事件 */
    const errEvents: TranslateStreamEvent[] = []
    const req = startTranslate(
      { requestId: 'e1', text: '   ', sourceLang: 'auto', targetLang: 'en', style: 'general' },
      (e) => errEvents.push(e)
    )
    expect(req.requestId).toBe('e1')
    expect(errEvents).toEqual([])
    await Promise.resolve()
    expect(errEvents[0]?.type).toBe('error')

    /* 流式开启推送 delta + done */
    state.runTranslateWorker.mockImplementationOnce(async (_input: unknown, onDelta: (t: string) => void) => {
      onDelta('Hello ')
      onDelta('World')
      return { content: 'Hello World', aborted: false }
    })
    const okEvents: TranslateStreamEvent[] = []
    startTranslate(
      { requestId: 'ok1', text: '你好', sourceLang: 'auto', targetLang: 'en', style: 'general' },
      (e) => okEvents.push(e)
    )
    await vi.waitFor(() => expect(okEvents.at(-1)?.type).toBe('done'))
    expect(okEvents.map((e) => e.type)).toEqual(['delta', 'delta', 'done'])

    /* 流式关闭仅推送 done */
    saveTranslateSettings({ stream: false })
    state.runTranslateWorker.mockImplementationOnce(async (_input: unknown, onDelta: (t: string) => void) => {
      onDelta('Hi')
      return { content: 'Hi', aborted: false }
    })
    const noStreamEvents: TranslateStreamEvent[] = []
    startTranslate(
      { requestId: 'ns1', text: '嗨', sourceLang: 'auto', targetLang: 'en', style: 'general' },
      (e) => noStreamEvents.push(e)
    )
    await vi.waitFor(() => expect(noStreamEvents.at(-1)?.type).toBe('done'))
    expect(noStreamEvents.map((e) => e.type)).toEqual(['done'])

    stopTranslate('ns1')
    expect(state.abortTranslateRequest).toHaveBeenCalledWith('ns1')
  })

  /*
   * DEFECT-T01（P2）：src/modules/appCenter/apps/translate/main/settingsService.ts#L28-L31
   * 实际缺陷：readPositiveInteger 对 null / '' / false 求值 Number(value) === 0，满足 >= 0，
   * 导致配置里存有 providerId: null 时直接返回 0，覆盖掉 defaultSessionTarget().providerId。
   */
  it.fails('providerId 为 null 时 getTranslateSettings 应回退默认供应商（DEFECT-T01）', () => {
    installApp('translate')
    patchAppConfig('translate', { providerId: null })
    expect(getTranslateSettings().providerId).toBe(chatProviderId)
  })

  it('translate/worker/loop：delta + done 尾段补齐、error 自动重试与 abort 中止', async () => {
    const baseInput: TranslateWorkerInput = {
      requestId: 'w1',
      provider: { id: 1, name: 'P', baseUrl: 'http://x', apiKey: '', headers: {}, models: [], sessionId: 1 },
      modelId: 'chat-1',
      systemPrompt: 'sys',
      userText: 'hi',
      language: 'zh',
      temperature: 0.2,
      maxTokens: 1000,
      timeoutMs: 1000
    }

    /* done 中含未发送的尾段时自动补齐 delta */
    const deltas: string[] = []
    state.resolveModel.mockResolvedValueOnce({
      model: {},
      models: {
        streamSimple: () => ({
          async *[Symbol.asyncIterator]() {
            yield { type: 'text_delta', delta: 'Hello' }
            yield { type: 'done', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello!' }] } }
          }
        })
      }
    })
    const res1 = await runTranslateLoop(baseInput, (d) => deltas.push(d))
    expect(res1).toEqual({ content: 'Hello!', aborted: false })
    expect(deltas).toEqual(['Hello', '!'])

    /* 首次 error 后等待 800ms 重试成功 */
    vi.useFakeTimers()
    let calls = 0
    state.resolveModel.mockImplementation(async () => ({
      model: {},
      models: {
        streamSimple: () => ({
          async *[Symbol.asyncIterator]() {
            calls += 1
            if (calls === 1) {
              yield { type: 'error', error: { errorMessage: 'temp error' } }
              return
            }
            yield { type: 'done', message: { role: 'assistant', content: 'recovered' } }
          }
        })
      }
    }))
    const retryPromise = runTranslateLoop({ ...baseInput, requestId: 'w2' }, () => {})
    await vi.advanceTimersByTimeAsync(900)
    expect(await retryPromise).toEqual({ content: 'recovered', aborted: false })
    expect(calls).toBe(2)

    /* abortTranslateLoop 立即返回 aborted: true */
    vi.useRealTimers()
    state.resolveModel.mockResolvedValueOnce({
      model: {},
      models: {
        streamSimple: () => ({
          async *[Symbol.asyncIterator]() {
            abortTranslateLoop('w3')
            yield { type: 'text_delta', delta: 'partial' }
          }
        })
      }
    })
    const aborted = await runTranslateLoop({ ...baseInput, requestId: 'w3' }, () => {})
    expect(aborted.aborted).toBe(true)
  })
})
