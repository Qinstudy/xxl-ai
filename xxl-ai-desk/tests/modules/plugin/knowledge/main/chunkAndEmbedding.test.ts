/*
 * plugin/knowledge 纯算法与解析/嵌入单元测试：
 *   - 设计意图：
 *     1. splitContent 段落优先、超长硬切、保留尾部 overlap、换行归一；
 *     2. resolveEmbeddingConfig 校验启用供应商与 embedding 类型、剔除 {session} 请求头；
 *     3. embedTexts 按 16 条分批、乱序 index 重排、HTTP/数量/空向量/维度/超时错误处理；
 *     4. Float32 向量编解码与余弦相似度边界；parseDocument txt/md 清洗；
 *   - 已锁定缺陷：
 *     - DEFECT-K01（P2）：embedding.ts#L104-L115 未校验元素是否为有限数值，null/字符串会静默变 NaN。
 * @author xxl-ai-desk 2026-12-24
 */

import { writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import zhKnowledge from '@modules/plugin/knowledge/i18n/zh.json'
import enKnowledge from '@modules/plugin/knowledge/i18n/en.json'
import { configureMessages } from '@modules/common/shared/i18n'

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/settings/provider/main', () => ({
  getProvider: (id: number) => {
    if (id === 1) {
      return {
        id: 1,
        name: 'EmbedProv',
        baseUrl: 'http://127.0.0.1:11434/v1/',
        apiKey: 'sk-embed',
        headers: { 'X-Session': '{session}', 'X-Custom': 'ok' },
        enabled: true,
        models: [
          { id: 'bge-m3', contextWindow: 8192, type: 'embedding', tags: [] },
          { id: 'chat-only', contextWindow: 8192, type: 'chat', tags: [] }
        ]
      }
    }
    if (id === 2) {
      return {
        id: 2,
        name: 'DisabledProv',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: '',
        headers: {},
        enabled: false,
        models: [{ id: 'bge-m3', contextWindow: 8192, type: 'embedding', tags: [] }]
      }
    }
    return null
  }
}))

import { splitContent } from '@modules/plugin/knowledge/main/chunk'
import {
  cosineSimilarity,
  decodeVector,
  embedTexts,
  encodeVector,
  resolveEmbeddingConfig
} from '@modules/plugin/knowledge/main/embedding'
import { parseDocument } from '@modules/plugin/knowledge/main/documentParse'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

describe('plugin/knowledge/main/chunk, embedding & documentParse', () => {
  let workspace: TempWorkspace

  beforeAll(() => {
    configureMessages({ zh: zhKnowledge, en: enKnowledge })
  })

  beforeEach(() => {
    workspace = createTempDir('desk-kb-algo-')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    workspace.cleanup()
  })

  it('splitContent：空正文返回空、段落优先合并、超长硬切保留 overlap 且每片 <= size', () => {
    expect(splitContent('', 100, 10)).toEqual([])
    const paragraphs = '第一段内容\n\n第二段内容\r\n\r\n第三段稍微长一点的内容'
    const merged = splitContent(paragraphs, 18, 4)
    expect(merged.length).toBeGreaterThanOrEqual(2)
    expect(merged.every((chunk) => chunk.length <= 18)).toBe(true)

    const longBlock = 'ABCDEFGHIJKLMNOPQRST'
    const hard = splitContent(longBlock, 8, 2)
    expect(hard).toEqual(['ABCDEFGH', 'GHIJKLMN', 'MNOPQRST'])
  })

  it('resolveEmbeddingConfig：拒绝停用供应商与 chat 模型，剔除 {session} 头并规范化 baseUrl', () => {
    const cfg = resolveEmbeddingConfig(1, 'bge-m3')
    expect(cfg.baseUrl).toBe('http://127.0.0.1:11434/v1')
    expect(cfg.headers).toEqual({ 'X-Custom': 'ok' })

    expect(() => resolveEmbeddingConfig(1, 'chat-only')).toThrow()
    expect(() => resolveEmbeddingConfig(2, 'bge-m3')).toThrow()
    expect(() => resolveEmbeddingConfig(99, 'bge-m3')).toThrow()
  })

  it('embedTexts：按 16 条分批、乱序 index 重排、HTTP/数量/空向量/维度异常报错', async () => {
    const cfg = resolveEmbeddingConfig(1, 'bge-m3')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    /* 18 条输入 → 2 批（16 + 2），第二批故意乱序返回 index */
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: Array.from({ length: 16 }, (_, i) => ({ index: i, embedding: [i, 1] }))
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { index: 1, embedding: [17, 1] },
              { index: 0, embedding: [16, 1] }
            ]
          }),
          { status: 200 }
        )
      )

    const vectors = await embedTexts(
      cfg,
      Array.from({ length: 18 }, (_, i) => `t${i}`)
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(vectors).toHaveLength(18)
    expect(vectors[16]).toEqual([16, 1])
    expect(vectors[17]).toEqual([17, 1])

    /* HTTP 失败 / 数量不符 / 空向量 / 维度不一致 */
    fetchMock.mockResolvedValueOnce(new Response('bad key', { status: 401 }))
    await expect(embedTexts(cfg, ['a'])).rejects.toThrow(/401/)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), { status: 200 })
    )
    await expect(embedTexts(cfg, ['a'])).rejects.toThrow()

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [] }] }), { status: 200 })
    )
    await expect(embedTexts(cfg, ['a'])).rejects.toThrow()

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { index: 0, embedding: [1, 2] },
            { index: 1, embedding: [1, 2, 3] }
          ]
        }),
        { status: 200 }
      )
    )
    await expect(embedTexts(cfg, ['a', 'b'])).rejects.toThrow()

    /* AbortError → 超时可读提示 */
    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    fetchMock.mockRejectedValueOnce(abortErr)
    await expect(embedTexts(cfg, ['a'])).rejects.toThrow()
  })

  /*
   * DEFECT-K01（P2）：src/modules/plugin/knowledge/main/embedding.ts#L104-L115
   * 实际缺陷：embedBatch 直接执行 `item.embedding.map((value) => Number(value))`，未校验
   * 元素为有限数字，导致服务端返回 null / 非数字字符串时静默产生 NaN 污染向量库。
   */
  it.fails('embedTexts 遇到非法非有限向量元素时应抛错而非产生 NaN（DEFECT-K01）', async () => {
    const cfg = resolveEmbeddingConfig(1, 'bge-m3')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ index: 0, embedding: [0.1, 'oops', null] }]
          }),
          { status: 200 }
        )
      )
    )
    await expect(embedTexts(cfg, ['a'])).rejects.toThrow()
  })

  it('encodeVector/decodeVector 往返精度与 cosineSimilarity 边界', () => {
    const buf = encodeVector([1, 2, 3])
    const decoded = decodeVector(buf)
    expect(Array.from(decoded)).toEqual([1, 2, 3])

    expect(cosineSimilarity(Float32Array.from([1, 0]), Float32Array.from([1, 0]))).toBeCloseTo(1)
    expect(cosineSimilarity(Float32Array.from([1, 0]), Float32Array.from([0, 1]))).toBeCloseTo(0)
    expect(cosineSimilarity(Float32Array.from([1, 0]), Float32Array.from([-1, 0]))).toBeCloseTo(-1)
    expect(cosineSimilarity(Float32Array.from([0, 0]), Float32Array.from([1, 0]))).toBe(0)
  })

  it('parseDocument 对 txt/md 去 BOM、行尾空白并压缩连续空行', async () => {
    const file = join(workspace.dir, 'doc.md')
    writeFileSync(file, '\uFEFF标题   \r\n\r\n\r\n\r\n正文\t\r\n', 'utf8')
    expect(await parseDocument(file, 'md')).toBe('标题\n\n正文')
  })
})
