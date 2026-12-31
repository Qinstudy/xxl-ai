/*
 * plugin/knowledge 服务集成测试（真实内存 SQLite + 隔离磁盘目录）：
 *   - 覆盖 knowledgeBaseService、knowledgeDocService 与 retrievalService 全生命周期；
 *   - 验证向量参数变化清空旧分块、topK 变更保留分块、批量上传故障隔离、多库缓存与降级。
 * @author xxl-ai-desk 2026-12-24
 */

import { existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  knowledgeDir: '',
  dialogPaths: [] as string[],
  dialogCanceled: false
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  dialog: {
    showOpenDialog: vi.fn(async () => ({
      canceled: state.dialogCanceled,
      filePaths: state.dialogPaths
    }))
  },
  shell: {
    openPath: vi.fn(async () => '')
  }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir,
  getKnowledgeDir: () => state.knowledgeDir
}))

vi.mock('@modules/settings/provider/main', () => ({
  getProvider: (id: number) =>
    id === 1
      ? {
          id: 1,
          name: 'Ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          headers: {},
          enabled: true,
          models: [
            { id: 'embed-a', contextWindow: 8192, type: 'embedding', tags: [] },
            { id: 'embed-b', contextWindow: 8192, type: 'embedding', tags: [] }
          ]
        }
      : null
}))

import { initDatabase } from '@modules/common/main/db'
import { KNOWLEDGE_DDL } from '@modules/plugin/knowledge/main/ddl'
import {
  listKnowledgeBaseIds,
  listKnowledgeBases,
  removeKnowledgeBase,
  saveKnowledgeBase
} from '@modules/plugin/knowledge/main/knowledgeBaseService'
import {
  getKnowledgeDocDetail,
  knowledgeDocFile,
  listKnowledgeDocs,
  removeKnowledgeDocs,
  updateKnowledgeDoc,
  uploadKnowledgeDocs,
  vectorizeKnowledgeBase,
  vectorizeKnowledgeDoc
} from '@modules/plugin/knowledge/main/knowledgeDocService'
import {
  retrieveKnowledge,
  searchKnowledgeBase
} from '@modules/plugin/knowledge/main/retrievalService'
import { baseDir, docFile } from '@modules/plugin/knowledge/main/knowledgePath'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('plugin/knowledge 服务集成（内存 SQLite + 磁盘目录）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-kb-svc-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.knowledgeDir = join(workspace.dir, 'knowledge')
    state.dialogPaths = []
    state.dialogCanceled = false
    initDatabase(KNOWLEDGE_DDL)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    workspace.cleanup()
  })

  it('知识库参数校验、topK 变更保留向量、嵌入/分片参数变更清空分块与级联删除目录', async () => {
    expect(() =>
      saveKnowledgeBase({ name: 'bad', embedProviderId: 1, embedModelId: 'embed-a', chunkSize: 100, chunkOverlap: 100 })
    ).toThrow()

    const base = saveKnowledgeBase({
      name: '规范库',
      description: 'desc',
      embedProviderId: 1,
      embedModelId: 'embed-a',
      chunkSize: 200,
      chunkOverlap: 20,
      topK: 3
    })
    expect(listKnowledgeBaseIds()).toEqual([base.id])

    /* 上传并向量化一份文档 */
    const mdFile = join(workspace.dir, 'spec.md')
    writeFileSync(mdFile, '必须固定依赖版本', 'utf8')
    state.dialogPaths = [mdFile]
    const uploadRes = await uploadKnowledgeDocs(base.id)
    expect(uploadRes.docs).toHaveLength(1)
    const doc = uploadRes.docs[0]
    expect(existsSync(docFile(base.id, doc.id, 'md'))).toBe(true)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 0, 0] }] }), { status: 200 })
      )
    )
    const vecDoc = await vectorizeKnowledgeDoc(base.id, doc.id)
    expect(vecDoc.status).toBe(1)
    expect(vecDoc.chunkCount).toBe(1)

    /* 仅修改 topK：保留旧分块 */
    saveKnowledgeBase({ id: base.id, topK: 5 })
    expect(listKnowledgeDocs(base.id)[0].status).toBe(1)

    /* 修改 chunkSize：清空旧分块并重置为 unprocessed (0) */
    saveKnowledgeBase({ id: base.id, chunkSize: 300 })
    expect(listKnowledgeDocs(base.id)[0]).toMatchObject({ status: 0, chunkCount: 0 })

    /* 删除知识库同步清理磁盘目录 */
    const dir = baseDir(base.id)
    expect(existsSync(dir)).toBe(true)
    await removeKnowledgeBase(base.id)
    expect(listKnowledgeBases()).toEqual([])
    expect(existsSync(dir)).toBe(false)
  })

  it('文档上传故障隔离、编辑剥离后缀与正文变化重置向量、下载路径拼回后缀及删除清理', async () => {
    const base = saveKnowledgeBase({
      name: '文档库',
      embedProviderId: 1,
      embedModelId: 'embed-a',
      chunkSize: 200,
      chunkOverlap: 20
    })

    const okFile = join(workspace.dir, 'guide.txt')
    const emptyFile = join(workspace.dir, 'empty.txt')
    const badFile = join(workspace.dir, 'evil.exe')
    writeFileSync(okFile, 'hello rag', 'utf8')
    writeFileSync(emptyFile, '   ', 'utf8')
    writeFileSync(badFile, 'bin', 'utf8')

    state.dialogPaths = [okFile, emptyFile, badFile]
    const res = await uploadKnowledgeDocs(base.id)
    expect(res.docs).toHaveLength(1)
    expect(res.failed).toHaveLength(2)

    const doc = res.docs[0]
    expect(doc.name).toBe('guide')
    expect(getKnowledgeDocDetail(base.id, doc.id).content).toBe('hello rag')

    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 0, 0] }] }), { status: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await vectorizeKnowledgeBase(base.id)).toEqual({ success: 1, failed: 0 })

    /* 仅改名（自动剥离重复后缀 .txt）：保留向量状态 */
    const renamed = updateKnowledgeDoc(base.id, doc.id, { name: 'guide-v2.txt' })
    expect(renamed.name).toBe('guide-v2')
    expect(renamed.status).toBe(1)

    /* 下载信息拼回 .txt */
    const dl = await knowledgeDocFile(base.id, doc.id)
    expect(dl.name).toBe('guide-v2.txt')

    /* 修改正文：清空旧向量并回到未处理 */
    const edited = updateKnowledgeDoc(base.id, doc.id, { content: 'new content' })
    expect(edited.status).toBe(0)
    expect(edited.chunkCount).toBe(0)

    /* 嵌入失败置 failed (2) */
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }))
    await expect(vectorizeKnowledgeDoc(base.id, doc.id)).rejects.toThrow()
    expect(listKnowledgeDocs(base.id)[0].status).toBe(2)

    /* 删除文档同步清理磁盘文件 */
    const targetFile = docFile(base.id, doc.id, 'txt')
    expect(existsSync(targetFile)).toBe(true)
    await removeKnowledgeDocs(base.id, [doc.id])
    expect(listKnowledgeDocs(base.id)).toEqual([])
    expect(existsSync(targetFile)).toBe(false)
  })

  it('retrievalService：多库余弦排序、同模型查询向量缓存复用、maxChars 裁剪与单库降级', async () => {
    const base1 = saveKnowledgeBase({ name: '库1', embedProviderId: 1, embedModelId: 'embed-a', topK: 2 })
    const base2 = saveKnowledgeBase({ name: '库2', embedProviderId: 1, embedModelId: 'embed-a', topK: 2 })
    const base3 = saveKnowledgeBase({ name: '坏库', embedProviderId: 1, embedModelId: 'embed-b', topK: 2 })

    const f1 = join(workspace.dir, 'f1.txt')
    const f2 = join(workspace.dir, 'f2.txt')
    const f3 = join(workspace.dir, 'f3.txt')
    writeFileSync(f1, '命中一', 'utf8')
    writeFileSync(f2, '命中二较长文本内容', 'utf8')
    writeFileSync(f3, '坏库内容', 'utf8')

    state.dialogPaths = [f1]
    const d1 = (await uploadKnowledgeDocs(base1.id)).docs[0]
    state.dialogPaths = [f2]
    const d2 = (await uploadKnowledgeDocs(base2.id)).docs[0]
    state.dialogPaths = [f3]
    const d3 = (await uploadKnowledgeDocs(base3.id)).docs[0]

    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { model: string; input: string[] }
      const text = body.input[0]
      if (body.model === 'embed-b' && text === '查询') {
        return new Response('model down', { status: 500 })
      }
      const vec =
        text === '命中一'
          ? [0.9, 0.1, 0]
          : text === '命中二较长文本内容'
            ? [0.6, 0.8, 0]
            : [1, 0, 0]
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: vec }] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await vectorizeKnowledgeDoc(base1.id, d1.id)
    await vectorizeKnowledgeDoc(base2.id, d2.id)
    await vectorizeKnowledgeDoc(base3.id, d3.id)
    fetchMock.mockClear()

    /* base1 与 base2 共用 embed-a，查询向量只请求一次；base3 失败进入 degraded */
    const result = await retrieveKnowledge([base1.id, base2.id, base3.id], '查询', { maxChars: 5 })
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0].docName).toBe('f1')
    expect(result.degraded).toHaveLength(1)
    expect(result.degraded[0].baseName).toBe('坏库')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    /* 单库检测：降级直接抛错 */
    await expect(searchKnowledgeBase(base3.id, '查询')).rejects.toThrow()
    const okHits = await searchKnowledgeBase(base1.id, '查询')
    expect(okHits).toHaveLength(1)
  })
})
