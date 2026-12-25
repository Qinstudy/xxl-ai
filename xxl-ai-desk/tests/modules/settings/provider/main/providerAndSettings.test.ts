/*
 * settings/provider、settings/settings 与 common（model/fileTypes/attachmentContent/providerUrl）单元测试：
 *   - securityService base64 往返、providerService CRUD/种子/fetchRemoteModels/备份恢复、sessionTarget 4 种失败与成功；
 *   - settingsService 缺省回退、部分 upsert、钳位归一化、快捷键补 shift、品牌文件名增删；
 *   - model.ts / fileTypes.ts / attachmentContent.ts 多模态内联与越界回退 / providerUrl.ts；
 *   - 已锁定缺陷：
 *     - DEFECT-M01（P3）：common/shared/providerUrl.ts#normalizeBaseUrl 仅去单尾斜杠，多尾斜杠会拼出 //v1。
 * @author xxl-ai-desk 2026-12-24
 */

import Database from 'better-sqlite3'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: ''
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir
}))

import { initDatabase } from '@modules/common/main/db'
import { PROVIDER_DDL } from '@modules/settings/provider/main/ddl'
import { SETTINGS_DDL } from '@modules/settings/settings/main/ddl'
import { decryptSecret, encryptSecret } from '@modules/settings/provider/main/securityService'
import {
  defaultSessionTarget,
  deleteProvider,
  ensureSeedProviders,
  fetchRemoteModels,
  getProvider,
  listProviders,
  saveProvider,
  syncProvidersFromBackup
} from '@modules/settings/provider/main/providerService'
import { resolveSessionModelTarget } from '@modules/settings/provider/main/sessionTarget'
import {
  getBrandingFileNames,
  getSettings,
  saveBrandingFileName,
  saveSettings
} from '@modules/settings/settings/main/settingsService'
import {
  BACKGROUND_OPACITY_MAX,
  SCHEDULE_MAX_CONCURRENCY_MAX,
  SCHEDULE_WATCHDOG_MIN
} from '@modules/settings/settings/shared/contracts'
import {
  contextTokensOfUsage,
  isMultimodalModel,
  isReasoningModel,
  normalizeModelTags
} from '@modules/common/shared/model'
import { fileKindOf, mediaKindOf, mimeOf } from '@modules/common/shared/fileTypes'
import { normalizeBaseUrl, USER_AGENT } from '@modules/common/shared/providerUrl'
import { buildAttachmentPrompt } from '@modules/common/main/utils/attachmentContent'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('settings/provider + settings/settings + common 基础工具', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-provider-test-')
    state.skillsDir = join(workspace.dir, 'skills')
    initDatabase(PROVIDER_DDL + '\n' + SETTINGS_DDL)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    workspace.cleanup()
  })

  it('securityService 与 providerService：密钥往返、CRUD、模型去重/标签归一、种子与目标解析', () => {
    expect(encryptSecret('')).toBe('')
    expect(decryptSecret('')).toBe('')
    expect(decryptSecret(encryptSecret('sk-中文-123'))).toBe('sk-中文-123')

    const created = saveProvider({
      name: 'Demo',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-secret',
      models: [
        { id: 'chat-a', contextWindow: 16000, type: 'chat', tags: ['reasoning', 'multimodal'] },
        { id: 'chat-a', contextWindow: 32000, type: 'chat', tags: [] },
        { id: 'embed-a', contextWindow: -1, type: 'embedding', tags: ['reasoning', 'multimodal'] }
      ]
    })
    expect(created.models).toHaveLength(2)
    expect(created.models[1].tags).toEqual(['multimodal'])
    expect(created.models[1].contextWindow).toBe(1_000_000)

    /* 未传 apiKey 保留原值；传空串清空 */
    expect(saveProvider({ id: created.id, name: 'Demo2' }).apiKey).toBe('sk-secret')
    expect(saveProvider({ id: created.id, apiKey: '' }).apiKey).toBe('')

    /* sessionTarget 4 种失败与成功 */
    expect(resolveSessionModelTarget(0, 'chat-a')).toEqual({ failure: { reason: 'providerMissing' } })
    expect(resolveSessionModelTarget(created.id, 'nope')).toEqual({ failure: { reason: 'modelMissing' } })
    expect(resolveSessionModelTarget(created.id, 'embed-a')).toEqual({
      failure: { reason: 'modelNotChat', modelId: 'embed-a' }
    })
    const ok = resolveSessionModelTarget(created.id, 'chat-a')
    expect('provider' in ok && ok.modelId === 'chat-a').toBe(true)

    saveProvider({ id: created.id, enabled: false })
    expect(resolveSessionModelTarget(created.id, 'chat-a')).toEqual({
      failure: { reason: 'providerDisabled', providerName: 'Demo2' }
    })

    deleteProvider(created.id)
    expect(getProvider(created.id)).toBeNull()

    /* 种子幂等 + 默认首选 OpenCodeGo/deepseek-v4.1-flash */
    ensureSeedProviders()
    const count = listProviders().length
    expect(count).toBeGreaterThanOrEqual(9)
    ensureSeedProviders()
    expect(listProviders()).toHaveLength(count)
    const target = defaultSessionTarget()
    expect(target.modelId).toBe('deepseek-v4.1-flash')
    expect(getSettings().sessionDefaults.providerId).toBe(target.providerId)
  })

  it('fetchRemoteModels（OpenAI/Ollama 双格式 + UA + 超时）与 syncProvidersFromBackup', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm1' }, { id: 'm2' }] }), { status: 200 })
    )
    expect(await fetchRemoteModels({ baseUrl: 'https://api.example.com', apiKey: 'k' })).toEqual(['m1', 'm2'])
    const sentHeaders = fetchMock.mock.calls[0][1].headers as Record<string, string>
    expect(sentHeaders['User-Agent']).toBe(USER_AGENT)
    expect(sentHeaders.Authorization).toBe('Bearer k')

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ models: [{ name: 'qwen:4b' }, { model: 'bge-m3' }] }), { status: 200 })
    )
    expect(await fetchRemoteModels({ baseUrl: 'http://127.0.0.1:11434' })).toEqual(['qwen:4b', 'bge-m3'])

    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    fetchMock.mockRejectedValueOnce(abortErr)
    await expect(fetchRemoteModels({ baseUrl: 'http://127.0.0.1:11434' })).rejects.toThrow()

    /* 备份恢复 */
    const backupFile = join(workspace.dir, 'old.db')
    const oldDb = new Database(backupFile)
    oldDb.exec(PROVIDER_DDL)
    oldDb
      .prepare(
        `INSERT INTO desk_provider (id, name, base_url, api_key, headers, models, enabled, sort, add_time, update_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(5, 'BackupP', 'https://b.example.com', encryptSecret('bk'), '{}', JSON.stringify([{ id: 'bm1' }]), 1, 1, 't1', 't2')
    oldDb.close()

    syncProvidersFromBackup(backupFile)
    expect(getProvider(5)?.apiKey).toBe('bk')
    expect(getProvider(5)?.models[0].id).toBe('bm1')
  })

  it('settingsService：默认值、部分 upsert、钳位归一化、快捷键补 shift 与品牌文件名', () => {
    const def = getSettings()
    expect(def.memoryEnabled).toBe(false)

    const saved = saveSettings({
      appearance: 'dark',
      backgroundOpacity: 9,
      scheduleMaxConcurrency: 999,
      scheduleWatchdogInterval: 1,
      shortcuts: { ...def.shortcuts, newChat: 'CmdOrCtrl+n' }
    })
    expect(saved.appearance).toBe('dark')
    expect(saved.backgroundOpacity).toBe(BACKGROUND_OPACITY_MAX)
    expect(saved.scheduleMaxConcurrency).toBe(SCHEDULE_MAX_CONCURRENCY_MAX)
    expect(saved.scheduleWatchdogInterval).toBe(SCHEDULE_WATCHDOG_MIN)
    expect(saved.shortcuts.newChat).toBe('CmdOrCtrl+shift+n')

    saveBrandingFileName('logo', 'logo.png')
    expect(getBrandingFileNames().logo).toBe('logo.png')
    saveBrandingFileName('logo', '')
    expect(getBrandingFileNames().logo).toBe('')
  })

  it('common 基础工具：model / fileTypes / attachmentContent / normalizeBaseUrl', () => {
    expect(normalizeModelTags(['reasoning', 'multimodal', 'invalid'], 'embedding')).toEqual(['multimodal'])
    expect(isReasoningModel({ type: 'chat', tags: ['reasoning'] })).toBe(true)
    expect(isMultimodalModel({ type: 'chat', tags: ['multimodal'] })).toBe(true)
    expect(contextTokensOfUsage({ input: 10, output: 5, cacheRead: 2, cacheWrite: 3 })).toBe(20)

    expect(fileKindOf('doc.MD?raw=1')).toBe('markdown')
    expect(fileKindOf('clip.MP4')).toBe('video')
    expect(fileKindOf('unknown.bin')).toBe('other')
    expect(mediaKindOf('data:audio/mp3;base64,AA==')).toBe('audio')
    expect(mimeOf('pic.webp')).toBe('image/webp')

    expect(normalizeBaseUrl('http://127.0.0.1:11434/')).toBe('http://127.0.0.1:11434/v1')
    expect(normalizeBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1')

    /* attachmentContent：多模态图片内联 base64，非多模态/越界/非图片回退路径块 */
    const imgPath = join(workspace.dir, 'pic.png')
    const txtPath = join(workspace.dir, 'note.txt')
    writeFileSync(imgPath, Buffer.from([1, 2, 3]))
    writeFileSync(txtPath, 'hello', 'utf-8')
    const attachments = [
      { name: 'pic.png', path: imgPath, size: 3, kind: 'image' as const },
      { name: 'note.txt', path: txtPath, size: 5, kind: 'text' as const }
    ]

    const mm = buildAttachmentPrompt('请看图', attachments, workspace.dir, true)
    expect(mm.images).toHaveLength(1)
    expect(mm.images[0].data).toBe(Buffer.from([1, 2, 3]).toString('base64'))
    expect(mm.text).toContain('note.txt')
    expect(mm.text).not.toContain('pic.png')

    const plain = buildAttachmentPrompt('请看图', attachments, workspace.dir, false)
    expect(plain.images).toHaveLength(0)
    expect(plain.text).toContain('pic.png')
    expect(plain.text).toContain('note.txt')
  })

  /*
   * DEFECT-M01（P3）：src/modules/common/shared/providerUrl.ts#L15-L21
   * 实际缺陷：normalizeBaseUrl 仅用 if (url.endsWith('/')) 去掉单个尾斜杠，
   * 对连续尾斜杠 'http://127.0.0.1:11434//' 会保留一个斜杠并拼出 'http://127.0.0.1:11434//v1'。
   */
  it.fails('normalizeBaseUrl 应去除连续尾斜杠后再补 /v1（DEFECT-M01）', () => {
    expect(normalizeBaseUrl('http://127.0.0.1:11434//')).toBe('http://127.0.0.1:11434/v1')
  })
})
