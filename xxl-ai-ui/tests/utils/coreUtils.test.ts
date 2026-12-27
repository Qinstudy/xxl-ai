/*
 * 核心纯工具函数（validate / fileTypes / common / menu）单元测试（含 DEFECT-C21/C22/C23 锁定）
 * @author xxl-ai 2026-12-25
 */

import { describe, expect, it } from 'vitest'
import {
  isArray,
  isEmpty,
  isExternal,
  isHttp,
  isPathMatch,
  isString,
  validAlphabets,
  validEmail,
  validLowerCase,
  validUpperCase
} from '@/utils/validate'
import {
  UPLOAD_ACCEPT,
  extensionOf,
  fileKindOf,
  formatFileSize,
  isAudioName,
  isImageName,
  isMarkdownName,
  isTextName,
  isUploadName,
  isVideoName
} from '@/utils/fileTypes'
import { blobValidate, getNormalPath, parseTime, tansParams } from '@/utils/common'
import {
  filterMenuRoutes,
  findActiveTopMenu,
  findMenuByPath,
  flattenChildrenRoutes,
  isLeafMenu,
  matchMenuDescendant,
  promoteSingleChildRoutes,
  resolveMenuPath
} from '@/utils/menu'

describe('validate.ts', () => {
  /* 路径通配、外链、大小写、邮箱与基础类型校验 */
  it('validates path patterns, urls, casing, email and primitive types', () => {
    expect(isPathMatch('/api/*', '/api/user')).toBe(true)
    expect(isPathMatch('/api/*', '/api/user/1')).toBe(false)
    expect(isPathMatch('/api/**', '/api/user/1')).toBe(true)
    expect(isPathMatch('/a/b?c', '/a/bxc')).toBe(true)
    expect(isPathMatch('/a.b', '/axb')).toBe(false)

    expect(isHttp('http://example.com')).toBe(true)
    expect(isHttp('https://example.com')).toBe(true)
    expect(isHttp('/relative')).toBe(false)
    expect(isExternal('mailto:a@b.com')).toBe(true)
    expect(isExternal('tel:123')).toBe(true)
    expect(isExternal('/local')).toBe(false)

    expect(validLowerCase('abc')).toBe(true)
    expect(validLowerCase('Abc')).toBe(false)
    expect(validUpperCase('ABC')).toBe(true)
    expect(validUpperCase('ABc')).toBe(false)
    expect(validAlphabets('AbC')).toBe(true)
    expect(validAlphabets('Ab1')).toBe(false)
    expect(validEmail('test@example.com')).toBe(true)
    expect(validEmail('bad-email')).toBe(false)

    expect(isString('x')).toBe(true)
    expect(isString(1)).toBe(false)
    expect(isArray([])).toBe(true)
    expect(isArray({})).toBe(false)

    expect(isEmpty(null)).toBe(true)
    expect(isEmpty(undefined)).toBe(true)
    expect(isEmpty('')).toBe(true)
    expect(isEmpty('undefined')).toBe(true)
    expect(isEmpty('ok')).toBe(false)
  })

  /* DEFECT-C23：isEmpty 使用松散相等 value == '' 导致 0/false/[] 误判为空 */
  it.fails('DEFECT-C23: isEmpty 不应把 0、false、[] 误判为空', () => {
    expect(isEmpty(0 as unknown as string)).toBe(false)
    expect(isEmpty(false as unknown as string)).toBe(false)
    expect(isEmpty([] as unknown as string)).toBe(false)
  })
})

describe('fileTypes.ts', () => {
  /* 文件扩展名、类型分类、谓词与体积格式化 */
  it('classifies file types and formats sizes accurately', () => {
    expect(extensionOf('report.XLSX?v=1#top')).toBe('.xlsx')
    expect(extensionOf('Makefile')).toBe('')
    expect(fileKindOf('a.png')).toBe('image')
    expect(fileKindOf('a.mp3')).toBe('audio')
    expect(fileKindOf('a.mp4')).toBe('video')
    expect(fileKindOf('a.md')).toBe('markdown')
    expect(fileKindOf('a.ts')).toBe('text')
    expect(fileKindOf('a.unknown')).toBe('other')

    expect(isImageName('pic.webp')).toBe(true)
    expect(isAudioName('s.wav')).toBe(true)
    expect(isVideoName('v.webm')).toBe(true)
    expect(isMarkdownName('doc.markdown')).toBe(true)
    expect(isTextName('doc.md')).toBe(true)
    expect(isTextName('code.java')).toBe(true)
    expect(isUploadName('a.pdf')).toBe(true)

    expect(formatFileSize(-1)).toBe('')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })

  /* DEFECT-C21：UPLOAD_ACCEPT 剥离前导点号，违背 WHATWG <input accept> 规范 */
  it.fails('DEFECT-C21: UPLOAD_ACCEPT 每项扩展名应带前导点号 "."', () => {
    const tokens = UPLOAD_ACCEPT.split(',').filter(Boolean)
    expect(tokens.length).toBeGreaterThan(0)
    expect(tokens.every((token) => token.startsWith('.'))).toBe(true)
  })
})

describe('common.ts', () => {
  /* parseTime、tansParams、getNormalPath、blobValidate */
  it('formats times, serializes params, normalizes single slash and validates blobs', () => {
    const d = new Date(2026, 0, 2, 3, 4, 5)
    expect(parseTime(d)).toBe('2026-01-02 03:04:05')
    expect(parseTime(Math.floor(d.getTime() / 1000), '{y}/{m}/{d}')).toBe('2026/01/02')
    expect(parseTime(d.getTime(), '{h}:{i}:{s}')).toBe('03:04:05')
    expect(parseTime('2026-01-02T03:04:05.123')).toBe('2026-01-02 03:04:05')
    expect(parseTime(null as unknown as Date)).toBeNull()

    const query = tansParams({
      a: '1',
      empty: '',
      nil: null,
      arr: ['x', 'y'],
      nested: { k: 'v' }
    })
    expect(query).toContain('a=1&')
    expect(query).not.toContain('empty=')
    expect(query).toContain('arr%5B%5D=x&')
    expect(query).toContain('nested%5Bk%5D=v&')

    expect(getNormalPath('')).toBe('')
    expect(getNormalPath('undefined')).toBe('undefined')
    expect(getNormalPath('//a/b/')).toBe('/a/b')

    expect(blobValidate(new Blob(['ok'], { type: 'application/octet-stream' }))).toBe(true)
    expect(blobValidate(new Blob(['{}'], { type: 'application/json' }))).toBe(false)
  })

  /* DEFECT-C22：getNormalPath 仅替换第一处 "//" */
  it.fails('DEFECT-C22: getNormalPath("//a//b/") 应归一化为 "/a/b"', () => {
    expect(getNormalPath('//a//b/')).toBe('/a/b')
  })
})

describe('menu.ts (pure helpers)', () => {
  /* 菜单过滤、提升、展平、后代匹配与路径解析 */
  it('filters, promotes, flattens, matches and resolves menu routes', () => {
    const routes = [
      { path: '/', meta: { title: 'root' } },
      { path: '/hidden', hidden: true },
      {
        path: '/sys',
        meta: { title: '系统' },
        children: [
          { path: '/sys/user', meta: { title: '用户' } },
          { path: '/sys/log', meta: { title: '日志' } }
        ]
      },
      {
        path: '/single',
        children: [{ path: '/dashboard', meta: { title: '首页' } }]
      }
    ] as Parameters<typeof filterMenuRoutes>[0]

    expect(isLeafMenu({ path: '/x' } as never)).toBe(true)
    expect(isLeafMenu({ path: '/x', meta: { title: 't' } } as never)).toBe(false)
    expect(filterMenuRoutes(routes)).toHaveLength(3)

    const promoted = promoteSingleChildRoutes(routes)
    expect(promoted[3].path).toBe('/dashboard')

    const children = flattenChildrenRoutes(routes)
    expect(children.some((item) => item.path === '/sys/user')).toBe(true)

    expect(matchMenuDescendant(routes[2], '/sys/user')).toBe(true)
    expect(matchMenuDescendant(routes[2], '/sys/user/detail')).toBe(true)
    expect(findActiveTopMenu(routes, '/sys/log')?.path).toBe('/sys')
    expect(findMenuByPath(routes, '/sys/user')?.meta?.title).toBe('用户')

    expect(resolveMenuPath('https://a.com', '/base')).toBe('https://a.com')
    expect(resolveMenuPath('child', 'https://a.com')).toBe('https://a.com')
    expect(resolveMenuPath('/abs', '/base')).toBe('/abs')
    expect(resolveMenuPath('sub', '/base')).toBe('/base/sub')
    expect(resolveMenuPath('sub', '/base', '{"tab":"1"}')).toEqual({
      path: '/base/sub',
      query: { tab: '1' }
    })
  })
})
