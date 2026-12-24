/*
 * plugin/skill/main 单元测试（真实内存 SQLite + 真实 AdmZip + 隔离临时目录）：
 *   - import.ts：parseSkillMeta、listSkillRoots、目录/Zip 导入安全校验（Zip Slip/盘符/软链）、UTF-8 分页不乱码；
 *   - service.ts：listSkills 双向对账、getSkillDir 防穿越、详情与删除；
 *   - githubUrl/githubArchive/install：地址解析、30 分钟归档缓存复用/过期清理、在线安装与体积/数量校验；
 *   - 已锁定缺陷：
 *     - DEFECT-P02（P1）：install.ts#matchSkillRoots 对纯中文 skillName 归一化为空串导致误匹配安装第一个技能；
 *     - DEFECT-P03（P2）：service.ts#listSkills 隐藏损坏 SKILL.md 技能，但 listSkillsForRuntime 仍暴露给运行时。
 * @author xxl-ai-desk 2026-12-24
 */

import AdmZip from 'adm-zip'
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  skillsDir: '',
  tempDir: '',
  downloadHandler: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => ':memory:',
  getSkillsDir: () => state.skillsDir,
  getTempDir: () => state.tempDir,
  ensureSkillsDir: () => {
    mkdirSync(state.skillsDir, { recursive: true })
  },
  ensureTempDir: () => {
    mkdirSync(state.tempDir, { recursive: true })
  }
}))

vi.mock('@modules/plugin/skill/main/github/githubDownload', () => ({
  downloadGithubArchive: (...args: unknown[]) => state.downloadHandler(...args)
}))

import { initDatabase } from '@modules/common/main/db'
import { SKILL_DDL } from '@modules/plugin/skill/main/ddl'
import {
  importSkillDirectory,
  importSkillZip,
  listSkillRoots,
  parseSkillMeta,
  readSkillContentChunk
} from '@modules/plugin/skill/main/import'
import {
  deleteSkill,
  getSkillDetail,
  getSkillDir,
  importSkillsFromDirectory,
  listSkills,
  listSkillsForRuntime
} from '@modules/plugin/skill/main/service'
import { parseGithubUrl } from '@modules/plugin/skill/main/github/githubUrl'
import {
  acquireGithubArchive,
  cleanupGithubArchiveTemps,
  disposeGithubArchive
} from '@modules/plugin/skill/main/github/githubArchive'
import { inspectGithubRepo, installFromGithub } from '@modules/plugin/skill/main/install'
import { SKILL_MAX_FILES } from '@modules/plugin/skill/shared/skillLimits'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

function writeSkill(dir: string, name: string, description = 'desc', body = '正文'): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${description}\nversion: 1.0.0\n---\n${body}\n`,
    'utf-8'
  )
}

describe('plugin/skill/main（导入、对账、GitHub 归档与安装）', () => {
  let workspace: TempWorkspace

  beforeEach(() => {
    workspace = createTempDir('desk-skill-test-')
    state.skillsDir = join(workspace.dir, 'skills')
    state.tempDir = join(workspace.dir, 'tmp')
    mkdirSync(state.skillsDir, { recursive: true })
    mkdirSync(state.tempDir, { recursive: true })
    state.downloadHandler.mockReset()
    initDatabase(SKILL_DDL)
  })

  afterEach(() => {
    workspace.cleanup()
  })

  it('import.ts：元信息解析、多级扫描、目录导入去重、中文哈希与 UTF-8 分页', async () => {
    const src = join(workspace.dir, 'src')
    const missing = join(src, 'missing')
    mkdirSync(missing, { recursive: true })
    expect(() => parseSkillMeta(missing)).toThrow()

    const badFront = join(src, 'bad-front')
    mkdirSync(badFront, { recursive: true })
    writeFileSync(join(badFront, 'SKILL.md'), '---\nname: unclosed', 'utf-8')
    expect(() => parseSkillMeta(badFront)).toThrow()

    const noName = join(src, 'no-name')
    mkdirSync(noName, { recursive: true })
    writeFileSync(join(noName, 'SKILL.md'), '---\ndescription: hi\n---\n', 'utf-8')
    expect(() => parseSkillMeta(noName)).toThrow()

    /* 多技能扫描：命中 SKILL.md 后不再深入子示例目录 */
    const s1 = join(src, 'pack', 'alpha')
    writeSkill(s1, 'Alpha Skill', '第一行\n  第二行', '你好世界中文分页测试内容')
    writeSkill(join(s1, 'examples', 'nested'), 'Nested Ignored')
    const hidden = join(src, 'pack', '.hidden', 'beta')
    writeSkill(hidden, 'Hidden Beta')

    expect(listSkillRoots(join(src, 'pack'))).toEqual([s1])
    expect(listSkillRoots(join(src, 'pack'), { includeHidden: true })).toHaveLength(2)

    /* 目录导入跳过 node_modules 与同名冲突 */
    mkdirSync(join(s1, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(s1, 'node_modules', 'pkg', 'index.js'), 'x', 'utf-8')
    const outcome = await importSkillDirectory(join(src, 'pack'))
    expect(outcome.imported).toHaveLength(1)
    expect(existsSync(join(outcome.imported[0].dir, 'node_modules'))).toBe(false)

    const dupOutcome = await importSkillDirectory(join(src, 'pack'))
    expect(dupOutcome.imported).toHaveLength(0)
    expect(dupOutcome.failed).toHaveLength(1)

    /* 纯中文名生成稳定哈希目录 */
    const zhDir = join(src, 'zh-skill')
    writeSkill(zhDir, '中文工具', '说明')
    const zhOutcome = await importSkillDirectory(zhDir)
    expect(zhOutcome.imported[0].id).toMatch(/^skill-[a-z0-9]+$/)

    /* UTF-8 中文多字节分页拼回无乱码 */
    const full = parseSkillMeta(s1)
    expect(full.description).toBe('第一行 第二行')
    let offset = 0
    let rebuilt = ''
    while (true) {
      const chunk = readSkillContentChunk(s1, offset, 5)
      rebuilt += chunk.content
      if (chunk.eof) break
      expect(chunk.nextOffset).toBeGreaterThan(offset)
      offset = chunk.nextOffset
    }
    expect(rebuilt).toContain('你好世界中文分页测试内容')
  })

  it('importSkillZip：正常解压与拦截 Zip Slip、绝对盘符路径、符号链接', async () => {
    const okZip = join(workspace.dir, 'ok.zip')
    const zip = new AdmZip()
    zip.addFile('my-skill/SKILL.md', Buffer.from('---\nname: zip-skill\ndescription: ok\n---\nbody'))
    zip.writeZip(okZip)
    const ok = await importSkillZip(okZip)
    expect(ok.imported).toHaveLength(1)

    const slipZip = join(workspace.dir, 'slip.zip')
    const zSlip = new AdmZip()
    zSlip.addFile('../evil.txt', Buffer.from('boom'))
    zSlip.writeZip(slipZip)
    expect((await importSkillZip(slipZip)).failed).toHaveLength(1)

    const absZip = join(workspace.dir, 'abs.zip')
    const zAbs = new AdmZip()
    zAbs.addFile('C:/evil.txt', Buffer.from('boom'))
    zAbs.writeZip(absZip)
    expect((await importSkillZip(absZip)).failed).toHaveLength(1)

    const symZip = join(workspace.dir, 'sym.zip')
    const zSym = new AdmZip()
    zSym.addFile('sym-skill/SKILL.md', Buffer.from('---\nname: sym\n---\n'))
    const entry = zSym.addFile('sym-skill/link', Buffer.from('/etc/passwd'))
    entry.attr = (0o120777 << 16) >>> 0
    zSym.writeZip(symZip)
    expect((await importSkillZip(symZip)).failed).toHaveLength(1)
  })

  it('service.ts：双向对账、getSkillDir 防穿越、详情与删除', async () => {
    const incoming = join(workspace.dir, 'incoming')
    writeSkill(incoming, 'demo-one', 'd1')
    const res = await importSkillsFromDirectory(incoming)
    expect(res.imported).toHaveLength(1)

    expect(() => getSkillDir('../escape')).toThrow()
    expect(() => getSkillDir('a/b')).toThrow()
    expect(() => getSkillDir('a\\b')).toThrow()

    const firstList = listSkills()
    expect(firstList).toHaveLength(1)
    expect(getSkillDetail(firstList[0].id).files.map((f) => f.path)).toEqual(['SKILL.md'])

    /* 外部手动放入新技能自动补登；外部删除目录自动清 DB */
    writeSkill(join(state.skillsDir, 'manual-two'), 'Manual Two', 'd2')
    expect(listSkills()).toHaveLength(2)
    rmSync(join(state.skillsDir, firstList[0].id), { recursive: true, force: true })
    expect(listSkills().map((item) => item.id)).toEqual(['manual-two'])

    deleteSkill('manual-two')
    expect(listSkills()).toEqual([])
  })

  /*
   * DEFECT-P03（P2）：src/modules/plugin/skill/main/service.ts#L86-L100, L204-L214
   * 实际缺陷：当已登记技能的 SKILL.md 被改坏（如缺少 name）时，listSkills() 会将其从列表隐藏
   * 但不删除 DB 行，而 listSkillsForRuntime() 仅检查 SKILL.md 文件存在，仍会将其注入运行时。
   */
  it.fails('SKILL.md 损坏后 listSkillsForRuntime 不应再暴露该技能（DEFECT-P03）', async () => {
    const incoming = join(workspace.dir, 'broken-src')
    writeSkill(incoming, 'broken-skill', 'ok')
    await importSkillsFromDirectory(incoming)
    expect(listSkills()).toHaveLength(1)

    writeFileSync(join(state.skillsDir, 'broken-skill', 'SKILL.md'), '---\ndescription: no name\n---\n', 'utf-8')
    expect(listSkills()).toHaveLength(0)
    expect(listSkillsForRuntime()).toHaveLength(0)
  })

  it('githubUrl / githubArchive / install：解析、30 分钟缓存、巡检安装与上限校验', async () => {
    expect(parseGithubUrl('owner/repo')).toEqual({
      owner: 'owner',
      repo: 'repo',
      repoPath: 'owner/repo',
      ref: 'HEAD',
      path: ''
    })
    expect(parseGithubUrl('git@github.com:owner/repo.git', 'main').ref).toBe('main')
    expect(parseGithubUrl('https://github.com/owner/repo/tree/dev/skills/demo')).toMatchObject({
      ref: 'dev',
      path: 'skills/demo'
    })
    expect(parseGithubUrl('https://github.com/owner/repo/blob/main/skills/demo/SKILL.md').path).toBe(
      'skills/demo'
    )
    expect(() => parseGithubUrl('https://gitlab.com/owner/repo')).toThrow()
    expect(() => parseGithubUrl('https://github.com/owner/repo/tree/main/a%5c..%5cb')).toThrow()

    state.downloadHandler.mockImplementation(async (_repo: string, _ref: string, tempDir: string) => {
      writeSkill(join(tempDir, 'root', 'skills', 'foo'), 'foo', 'desc foo')
      writeSkill(join(tempDir, 'root', 'skills', 'bar'), 'bar', 'desc bar')
    })

    /* 30 分钟内复用缓存，ref 变化重建 */
    await acquireGithubArchive('owner/repo', 'main')
    await acquireGithubArchive('owner/repo', 'main')
    expect(state.downloadHandler).toHaveBeenCalledTimes(1)
    await acquireGithubArchive('owner/repo', 'dev')
    expect(state.downloadHandler).toHaveBeenCalledTimes(2)

    /* 过期目录被清理 */
    const metaFile = join(state.tempDir, 'github-owner-repo', 'meta.json')
    writeFileSync(
      metaFile,
      JSON.stringify({ repo: 'owner/repo', ref: 'dev', createdAt: Date.now() - 40 * 60 * 1000 }),
      'utf-8'
    )
    utimesSync(metaFile, new Date(0), new Date(0))
    cleanupGithubArchiveTemps()
    expect(existsSync(join(state.tempDir, 'github-owner-repo'))).toBe(false)

    /* inspect + install 幂等去重 */
    const candidates = await inspectGithubRepo({ repo: 'owner/repo', ref: 'main' })
    expect(candidates.map((c) => c.name)).toEqual(['bar', 'foo'])
    const installed = await installFromGithub({
      repo: 'owner/repo',
      ref: 'main',
      skillId: 'foo',
      origin: 'skillssh'
    })
    expect(installed.name).toBe('foo')
    const second = await installFromGithub({
      repo: 'owner/repo',
      ref: 'main',
      skillId: 'foo',
      origin: 'skillssh'
    })
    expect(second.id).toBe(installed.id)

    /* 超过文件数上限应拦截 */
    disposeGithubArchive('owner/too-many', 'main')
    state.downloadHandler.mockImplementationOnce(async (_repo: string, _ref: string, tempDir: string) => {
      const dir = join(tempDir, 'root', 'skills', 'heavy')
      writeSkill(dir, 'heavy', 'too many')
      for (let i = 0; i < SKILL_MAX_FILES + 2; i += 1) {
        writeFileSync(join(dir, `f-${i}.txt`), 'x', 'utf-8')
      }
    })
    await expect(
      installFromGithub({ repo: 'owner/too-many', ref: 'main', origin: 'github' })
    ).rejects.toThrow()
  }, 30_000)

  /*
   * DEFECT-P02（P1）：src/modules/plugin/skill/main/install.ts#L140-L157
   * 实际缺陷：matchSkillRoots 先 .filter(Boolean) 再 .map(inlineSlug)，纯中文 skillName 经
   * inlineSlug 归为空串 ''，导致 targets 变成 Set { '' }，误命中所有中文技能并错装第一个。
   */
  it.fails('installFromGithub 按纯中文 skillName 安装时不应误装其他中文技能（DEFECT-P02）', async () => {
    state.downloadHandler.mockImplementation(async (_repo: string, _ref: string, tempDir: string) => {
      writeSkill(join(tempDir, 'root', 'skills', 'a-first'), '中文技能甲', 'first')
      writeSkill(join(tempDir, 'root', 'skills', 'b-second'), '中文技能乙', 'second')
    })

    const installed = await installFromGithub({
      repo: 'owner/zh-pack',
      ref: 'main',
      skillName: '中文技能乙',
      origin: 'skillssh'
    })
    expect(installed.name).toBe('中文技能乙')
  })
})
