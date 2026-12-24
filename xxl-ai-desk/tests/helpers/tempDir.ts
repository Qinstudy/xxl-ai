/*
 * 临时目录测试夹具：为文件系统 / 沙箱 / 技能工具测试提供隔离工作区与安全清理。
 * @author xxl-ai-desk 2026-12-23
 */

import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

export interface TempWorkspace {
  dir: string /* 临时目录绝对路径 */
  cleanup: () => void /* 递归删除临时目录 */
}

/* 创建隔离临时目录 */
export function createTempDir(prefix = 'desk-ut-'): TempWorkspace {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
    }
  }
}
