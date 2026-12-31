/*
 * sandbox 单元测试：按资源权限（read-only / workspace-write / full-access）的路径闸门与审批记忆。
 *   - 设计意图：
 *     1. read 全局放行；read-only 禁止所有写入/命令（优先于 trustedRoots）；
 *     2. 敏感路径（~/.ssh 等）即使 full-access 也硬拦截；
 *     3. workspace-write 下项目目录/系统临时目录/技能库直接放行，越界多目标合并去重一次审批；
 *     4. remember=true 写入 sessionTrusted，clearSessionPermissions 后重新审批；
 *   - 夹具隔离说明：
 *     真实物理目录仍创建在系统临时目录下，但对被测模块 Mock os.tmpdir() 返回独立的 fakeSysTmp，
 *     以确保 outsideDir 不被误判为「系统临时目录」而跳过越界审批，同时保持零污染。
 *   - 已锁定缺陷：
 *     - DEFECT-H05a：guardPaths 混合目标审批通过后返回 pending[0]，sessionTrusted 命中时返回 targets[0]；
 *     - DEFECT-H05b：Windows 下 tempRoots() 将 '/tmp' 解析为 <drive>:\tmp 导致盘符根 tmp 被误放行。
 * @author xxl-ai-desk 2026-12-23
 */

import { mkdirSync, realpathSync } from 'fs'
import { homedir } from 'os'
import { join, parse } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* 独立假系统临时目录状态（供 os.tmpdir Mock 读取） */
const tmpMock = vi.hoisted(() => ({
  fakeSysTmp: ''
}))

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return {
    ...actual,
    tmpdir: () => tmpMock.fakeSysTmp || actual.tmpdir()
  }
})

import {
  clearSessionPermissions,
  guardPath,
  guardPaths,
  outsidePath,
  protectedPathOf
} from '@modules/harness/worker/runtime/sandbox'
import {
  cancelAllInteractions,
  respondInteraction,
  setInteractionSender
} from '@modules/harness/worker/runtime/hitl'
import type { InteractionResult, WorkerMessage } from '@modules/harness/shared'
import { createTempDir, type TempWorkspace } from '../../../../helpers/tempDir'

/* 模拟主进程审批回包，返回收到的交互请求列表 */
function mockApprovalResponder(reply: InteractionResult): WorkerMessage[] {
  const received: WorkerMessage[] = []
  setInteractionSender((message) => {
    received.push(message)
    if (message.type === 'interaction-request') {
      queueMicrotask(() => respondInteraction(message.requestId, reply))
    }
  })
  return received
}

describe('harness/worker/runtime/sandbox', () => {
  let workspace: TempWorkspace
  let projectDir: string
  let outsideDir: string
  let skillsDir: string
  let sysTmpDir: string
  let sessionId = 100

  beforeEach(() => {
    sessionId += 1
    workspace = createTempDir('desk-sandbox-')
    projectDir = join(workspace.dir, 'project')
    outsideDir = join(workspace.dir, 'outside')
    skillsDir = join(workspace.dir, 'skills')
    sysTmpDir = join(workspace.dir, 'sys-tmp')
    mkdirSync(projectDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    mkdirSync(skillsDir, { recursive: true })
    mkdirSync(sysTmpDir, { recursive: true })
    tmpMock.fakeSysTmp = sysTmpDir
  })

  afterEach(() => {
    clearSessionPermissions(sessionId)
    cancelAllInteractions()
    setInteractionSender(null)
    tmpMock.fakeSysTmp = ''
    workspace.cleanup()
  })

  it('outsidePath 与 protectedPathOf 正确识别项目外路径与敏感路径', () => {
    const inside = join(projectDir, 'a.txt')
    const outside = join(outsideDir, 'b.txt')
    expect(outsidePath(projectDir, inside)).toBeNull()
    expect(outsidePath(projectDir, outside)).toBe(join(realpathSync.native(outsideDir), 'b.txt'))
    expect(protectedPathOf(join(homedir(), '.ssh', 'id_rsa'))).not.toBeNull()
    expect(protectedPathOf(inside)).toBeNull()
  })

  it('action=read 在所有权限档位下对项目外及敏感路径全部放行且不弹审批', async () => {
    const received = mockApprovalResponder({ status: 'declined' })
    const sshKey = join(homedir(), '.ssh', 'id_rsa')

    for (const resourcePermission of ['read-only', 'workspace-write', 'full-access'] as const) {
      const outcome = await guardPath({
        sessionId,
        rootDir: projectDir,
        target: sshKey,
        action: 'read',
        tool: 'read',
        resourcePermission
      })
      expect(outcome.allowed).toBe(true)
    }
    expect(received).toHaveLength(0)
  })

  it('read-only 禁止所有写入与命令，且优先于 trustedRoots 信任目录', async () => {
    const received = mockApprovalResponder({ status: 'allowed' })
    const inside = join(projectDir, 'file.txt')
    const skillFile = join(skillsDir, 's1', 'SKILL.md')

    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: inside,
          action: 'write',
          tool: 'write',
          resourcePermission: 'read-only',
          trustedRoots: [skillsDir]
        })
      ).allowed
    ).toBe(false)

    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: skillFile,
          action: 'write',
          tool: 'write',
          resourcePermission: 'read-only',
          trustedRoots: [skillsDir]
        })
      ).allowed
    ).toBe(false)

    expect(received).toHaveLength(0)
  })

  it('workspace-write 直接放行项目目录、os.tmpdir() 与 trustedRoots；敏感路径硬拦截', async () => {
    const received = mockApprovalResponder({ status: 'allowed' })

    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: join(projectDir, 'src', 'a.ts'),
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write',
          trustedRoots: [skillsDir]
        })
      ).allowed
    ).toBe(true)

    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: join(sysTmpDir, 'desk-sandbox-ok.tmp'),
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write'
        })
      ).allowed
    ).toBe(true)

    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: join(skillsDir, 'demo', 'SKILL.md'),
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write',
          trustedRoots: [skillsDir]
        })
      ).allowed
    ).toBe(true)

    /* 敏感路径硬拦截不触发审批 */
    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: join(homedir(), '.ssh', 'authorized_keys'),
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write'
        })
      ).allowed
    ).toBe(false)
    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: join(homedir(), '.ssh', 'authorized_keys'),
          action: 'write',
          tool: 'write',
          resourcePermission: 'full-access'
        })
      ).allowed
    ).toBe(false)

    expect(received).toHaveLength(0)
  })

  it('多越界目标合并去重一次审批；remember 记忆后免审，clearSessionPermissions 后恢复审批', async () => {
    const out1 = join(outsideDir, '1.txt')
    const out2 = join(outsideDir, '2.txt')

    /* 首次拒绝 */
    const deniedReqs = mockApprovalResponder({ status: 'declined' })
    const deniedOutcome = await guardPaths({
      sessionId,
      rootDir: projectDir,
      targets: [out1, out1, out2],
      action: 'write',
      tool: 'write',
      resourcePermission: 'workspace-write'
    })
    expect(deniedOutcome.allowed).toBe(false)
    expect(deniedReqs).toHaveLength(1)
    if (deniedReqs[0].type === 'interaction-request' && deniedReqs[0].request.type === 'approval') {
      expect(deniedReqs[0].request.permission.paths).toHaveLength(2)
    }

    /* 允许并记住本会话 */
    const allowReqs = mockApprovalResponder({ status: 'allowed', remember: true })
    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: out1,
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write'
        })
      ).allowed
    ).toBe(true)
    expect(allowReqs).toHaveLength(1)

    /* 同一会话再次写其他越界路径不再审批 */
    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: out2,
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write'
        })
      ).allowed
    ).toBe(true)
    expect(allowReqs).toHaveLength(1)

    /* 清理授权后重新触发审批 */
    clearSessionPermissions(sessionId)
    const afterClearReqs = mockApprovalResponder({ status: 'declined' })
    expect(
      (
        await guardPath({
          sessionId,
          rootDir: projectDir,
          target: out2,
          action: 'write',
          tool: 'write',
          resourcePermission: 'workspace-write'
        })
      ).allowed
    ).toBe(false)
    expect(afterClearReqs).toHaveLength(1)
  })

  it('full-access 放行项目外普通路径且不触发审批', async () => {
    const sender = vi.fn()
    setInteractionSender(sender)
    const outcome = await guardPath({
      sessionId,
      rootDir: projectDir,
      target: join(outsideDir, 'any.txt'),
      action: 'write',
      tool: 'write',
      resourcePermission: 'full-access'
    })
    expect(outcome.allowed).toBe(true)
    expect(sender).not.toHaveBeenCalled()
  })

  /*
   * DEFECT-H05a：src/modules/harness/worker/runtime/sandbox.ts#L166 vs #L184
   * 实际缺陷：guardPaths 在走审批分支返回 pending[0]，而在 sessionTrusted/直通分支返回 targets[0]；
   * 传入 [insideFile, outsideFile] 时两次返回的 abs 不一致。
   */
  it.fails('guardPaths 混合目标首次审批通过与 sessionTrusted 命中应返回一致的 abs（DEFECT-H05a）', async () => {
    const insideFile = join(projectDir, 'inside.txt')
    const outsideFile = join(outsideDir, 'outside.txt')
    mockApprovalResponder({ status: 'allowed', remember: true })

    const first = await guardPaths({
      sessionId,
      rootDir: projectDir,
      targets: [insideFile, outsideFile],
      action: 'command',
      tool: 'bash',
      resourcePermission: 'workspace-write'
    })
    const second = await guardPaths({
      sessionId,
      rootDir: projectDir,
      targets: [insideFile, outsideFile],
      action: 'command',
      tool: 'bash',
      resourcePermission: 'workspace-write'
    })

    expect(first.abs).toBe(second.abs)
  })

  /*
   * DEFECT-H05b：src/modules/harness/worker/runtime/sandbox.ts#L73-L75
   * 实际缺陷：tempRoots() 无条件把 '/tmp' 纳入临时目录列表；在 Windows 上 resolve('/tmp')
   * 解析为当前盘根目录（如 E:\tmp），导致 workspace-write 免审批放行盘根 tmp 写入。
   */
  it.runIf(process.platform === 'win32').fails(
    'Windows 下盘符根目录 \\tmp 不应被视为系统临时目录而免审放行（DEFECT-H05b）',
    async () => {
      const driveTmpTarget = join(parse(process.cwd()).root, 'tmp', 'desk-ut-should-ask.txt')
      const received = mockApprovalResponder({ status: 'declined' })

      const outcome = await guardPath({
        sessionId,
        rootDir: projectDir,
        target: driveTmpTarget,
        action: 'write',
        tool: 'write',
        resourcePermission: 'workspace-write'
      })

      expect(received).toHaveLength(1)
      expect(outcome.allowed).toBe(false)
    }
  )
})
