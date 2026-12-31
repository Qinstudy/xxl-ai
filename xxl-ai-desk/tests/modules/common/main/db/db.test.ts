/*
 * common/main/db 单元测试：数据库初始化、PRAGMA 模式、种子执行、结构不兼容/损坏备份重建。
 * @author xxl-ai-desk 2026-12-23
 */

import { existsSync, writeFileSync } from 'fs'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dbState = vi.hoisted(() => ({
  dbFile: ':memory:',
  skillsDir: ''
}))

vi.mock('electron', () => ({
  app: { getPath: () => '' }
}))

vi.mock('@modules/common/main/config/paths', () => ({
  getDbFile: () => dbState.dbFile,
  getSkillsDir: () => dbState.skillsDir
}))

import { getDb, initDatabase } from '@modules/common/main/db'
import { CHAT_DDL } from '@modules/chat/main/ddl'
import { sessionTable } from '@modules/chat/main/schema'
import { createIsolatedDbDir, type IsolatedDbWorkspace } from '../../../../helpers/sqlite'

describe('common/main/db', () => {
  let workspace: IsolatedDbWorkspace

  beforeEach(() => {
    workspace = createIsolatedDbDir('desk-db-init-')
    dbState.dbFile = workspace.dbFile
    dbState.skillsDir = workspace.skillsDir
  })

  afterEach(() => {
    /* Windows 下先切回内存库释放旧文件句柄，再删除临时目录避免 EBUSY */
    dbState.dbFile = ':memory:'
    initDatabase(CHAT_DDL)
    workspace.cleanup()
  })

  it('内存库与文件库首次初始化设置 INCREMENTAL / WAL 并按序执行种子', () => {
    /* 文件库：验证 WAL 与 INCREMENTAL 均真实生效 */
    const order: string[] = []
    let autoVacuum = 0
    let journalMode = ''
    const fileRes = initDatabase(CHAT_DDL, [
      (conn) => {
        order.push('seed-1')
        autoVacuum = Number(conn.pragma('auto_vacuum', { simple: true }))
        journalMode = String(conn.pragma('journal_mode', { simple: true }))
      },
      () => {
        order.push('seed-2')
      }
    ])
    expect(fileRes).toEqual({ recovered: false })
    expect(order).toEqual(['seed-1', 'seed-2'])
    expect(autoVacuum).toBe(2)
    expect(journalMode.toLowerCase()).toBe('wal')
    expect(getDb().select().from(sessionTable).all()).toEqual([])

    /* 内存库同样可正常初始化与查询 */
    dbState.dbFile = ':memory:'
    const memRes = initDatabase(CHAT_DDL)
    expect(memRes).toEqual({ recovered: false })
    expect(getDb().select().from(sessionTable).all()).toEqual([])
  })

  it('结构不兼容（缺少字段或存在旧版无默认值 NOT NULL 列）时自动备份并重建', () => {
    /* 1. 缺少非索引字段 summary（保留索引列，确保命中结构对比而非建索引报错） */
    const oldMissing = new Database(workspace.dbFile)
    oldMissing.exec(
      `CREATE TABLE desk_session (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL DEFAULT '',
        project_id INTEGER NOT NULL DEFAULT 0,
        agent_id INTEGER NOT NULL DEFAULT 0,
        schedule_task_id INTEGER NOT NULL DEFAULT 0
      );`
    )
    oldMissing.close()

    const r1 = initDatabase(CHAT_DDL)
    expect(r1.recovered).toBe(true)
    expect(r1.reason).toBe('incompatible')
    expect(r1.backupFile && existsSync(r1.backupFile)).toBe(true)
    expect(getDb().select().from(sessionTable).all()).toEqual([])

    /* 2. 存在旧版必填无默认列（同一秒二次重建应生成不同备份文件名） */
    dbState.dbFile = ':memory:'
    initDatabase(CHAT_DDL)
    dbState.dbFile = workspace.dbFile
    const oldLegacy = new Database(workspace.dbFile)
    oldLegacy.exec('ALTER TABLE desk_session ADD COLUMN legacy_required TEXT NOT NULL DEFAULT \'\';')
    oldLegacy.exec('DROP TABLE desk_session;')
    oldLegacy.exec(
      CHAT_DDL.replace(
        'title         TEXT NOT NULL DEFAULT \'\',',
        'title         TEXT NOT NULL DEFAULT \'\',\n  legacy_req    TEXT NOT NULL,'
      )
    )
    oldLegacy.close()

    const r2 = initDatabase(CHAT_DDL)
    expect(r2.recovered).toBe(true)
    expect(r2.reason).toBe('incompatible')
    expect(r2.backupFile && existsSync(r2.backupFile)).toBe(true)
    expect(r2.backupFile).not.toBe(r1.backupFile)
  })

  it('数据库文件损坏时自动备份旧文件并成功重建', () => {
    writeFileSync(workspace.dbFile, Buffer.from('NOT-A-VALID-SQLITE-DATABASE-FILE'))
    const res = initDatabase(CHAT_DDL)
    expect(res.recovered).toBe(true)
    expect(res.reason).toBe('broken')
    expect(res.backupFile && existsSync(res.backupFile)).toBe(true)
    expect(getDb().select().from(sessionTable).all()).toEqual([])
  })

  it('存在额外的可空或带默认值扩展列时不触发重建', () => {
    initDatabase(CHAT_DDL)
    dbState.dbFile = ':memory:'
    initDatabase(CHAT_DDL)
    dbState.dbFile = workspace.dbFile

    const conn = new Database(workspace.dbFile)
    conn.exec("ALTER TABLE desk_session ADD COLUMN extra_nullable TEXT;")
    conn.exec("ALTER TABLE desk_session ADD COLUMN extra_default TEXT NOT NULL DEFAULT 'ok';")
    conn.close()

    const res = initDatabase(CHAT_DDL)
    expect(res).toEqual({ recovered: false })
  })
})
