/*
 * harness/shared/session 单元测试：会话运行属性归一化与人机协同策略解析。
 *   - 设计意图：枚举归一化只在读取边界单点处理非法值；
 *     schedule 与 bot 来源会话强制走 autonomous，确保无人值守不被卡在交互面板。
 * @author xxl-ai-desk 2026-12-23
 */

import { describe, expect, it } from 'vitest'
import {
  isRuntimeSource,
  normalizeSessionCollaborationMode,
  normalizeSessionRunMode,
  normalizeSessionStatus,
  normalizeSessionTriggerType,
  resolveSessionCollaborationMode
} from '@modules/harness/shared/session'

describe('harness/shared/session', () => {
  it('triggerType 仅接受合法枚举，其余回退 manual', () => {
    expect(normalizeSessionTriggerType('manual')).toBe('manual')
    expect(normalizeSessionTriggerType('schedule')).toBe('schedule')
    expect(normalizeSessionTriggerType('resume')).toBe('resume')
    expect(normalizeSessionTriggerType('bot')).toBe('bot')
    expect(normalizeSessionTriggerType('cron')).toBe('manual')
    expect(normalizeSessionTriggerType(undefined)).toBe('manual')
  })

  it('collaborationMode 与 runMode 非法值回退默认值', () => {
    expect(normalizeSessionCollaborationMode('autonomous')).toBe('autonomous')
    expect(normalizeSessionCollaborationMode('ask-user')).toBe('ask-user')
    expect(normalizeSessionCollaborationMode('invalid')).toBe('ask-user')

    expect(normalizeSessionRunMode('goal')).toBe('goal')
    expect(normalizeSessionRunMode('chat')).toBe('chat')
    expect(normalizeSessionRunMode(null)).toBe('chat')
  })

  it('sessionStatus 仅接受 6 个合法状态，其余回退 idle', () => {
    for (const status of ['idle', 'running', 'waiting-confirm', 'completed', 'failed', 'aborted']) {
      expect(normalizeSessionStatus(status)).toBe(status)
    }
    expect(normalizeSessionStatus('pending')).toBe('idle')
    expect(normalizeSessionStatus(123)).toBe('idle')
  })

  it('schedule 与 bot 强制解析为 autonomous；manual 与 resume 保留会话自身配置', () => {
    expect(
      resolveSessionCollaborationMode({ triggerType: 'schedule', collaborationMode: 'ask-user' })
    ).toBe('autonomous')
    expect(
      resolveSessionCollaborationMode({ triggerType: 'bot', collaborationMode: 'ask-user' })
    ).toBe('autonomous')
    expect(
      resolveSessionCollaborationMode({ triggerType: 'manual', collaborationMode: 'ask-user' })
    ).toBe('ask-user')
    expect(
      resolveSessionCollaborationMode({ triggerType: 'manual', collaborationMode: 'autonomous' })
    ).toBe('autonomous')
    expect(
      resolveSessionCollaborationMode({ triggerType: 'resume', collaborationMode: 'ask-user' })
    ).toBe('ask-user')
  })

  it('isRuntimeSource 仅识别 runtime:continue 注入来源', () => {
    expect(isRuntimeSource('runtime:continue')).toBe(true)
    expect(isRuntimeSource(null)).toBe(false)
  })
})
