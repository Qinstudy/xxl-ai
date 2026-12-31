/*
 * Harness 单元测试公共夹具：构造 ToolContext、供应商配置与严格符合 HarnessDeps 契约的假依赖。
 * @author xxl-ai-desk 2026-12-23
 */

import { vi } from 'vitest'
import type {
  HarnessDeps,
  HarnessProviderConfig,
  HarnessSessionSnapshot,
  HarnessSettings
} from '@modules/harness/shared/ports'
import type { ToolContext } from '@modules/harness/worker/tool/toolkit'

/* 构造工具装配上下文：默认 workspace-write + 中文 + 开启 fileTerminal/interaction */
export function createToolContext(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    resourcePermission: 'workspace-write',
    rootDir: process.cwd(),
    sessionId: 1,
    language: 'zh',
    skills: [],
    tools: {
      fileTerminal: true,
      browser: false,
      interaction: true
    },
    ...overrides
  }
}

/* 构造供应商运行时配置样例：包含 chat / reasoning / multimodal / embedding 模型 */
export function createProviderConfig(
  overrides: Partial<HarnessProviderConfig> = {}
): HarnessProviderConfig {
  return {
    id: 1,
    name: 'TestProvider',
    baseUrl: 'https://api.example.com',
    apiKey: 'sk-test-key',
    headers: {},
    enabled: true,
    models: [
      { id: 'chat-basic', contextWindow: 64000, type: 'chat', tags: [] },
      { id: 'chat-reasoning', contextWindow: 128000, type: 'chat', tags: ['reasoning'] },
      { id: 'chat-vision', contextWindow: 128000, type: 'chat', tags: ['multimodal'] },
      { id: 'embed-model', contextWindow: 8192, type: 'embedding', tags: [] }
    ],
    ...overrides
  }
}

/* 构造会话快照样例 */
export function createSessionSnapshot(
  overrides: Partial<HarnessSessionSnapshot> = {}
): HarnessSessionSnapshot {
  return {
    id: 1,
    title: '测试会话',
    projectId: 1,
    agentId: 1,
    providerId: 1,
    modelId: 'chat-basic',
    reasoningLevel: 'default',
    resourcePermission: 'workspace-write',
    ...overrides
  }
}

/* 构造 Harness 设置快照样例 */
export function createHarnessSettings(overrides: Partial<HarnessSettings> = {}): HarnessSettings {
  return {
    language: 'zh',
    memoryEnabled: true,
    sessionDefaults: {
      providerId: 1,
      modelId: 'chat-basic'
    },
    ...overrides
  }
}

/* 构造假 HarnessDeps：所有方法均为 vi.fn()，严格满足端口类型签名 */
export function createFakeHarnessDeps() {
  const deps: HarnessDeps = {
    data: {
      getSession: vi.fn(() => createSessionSnapshot()),
      getSessionSummary: vi.fn(() => ({ summary: '', lastMessageId: 0 })),
      getAgent: vi.fn(() => null),
      getProject: vi.fn(() => null),
      getProvider: vi.fn(() => createProviderConfig()),
      getMemoryState: vi.fn(() => ({ content: '', lastMessageTime: '', updateTime: '' })),
      listSkills: vi.fn(() => []),
      listMcpServers: vi.fn(() => []),
      getSettings: vi.fn(() => createHarnessSettings()),
      getRuntimePath: vi.fn(() => ''),
      getMcpRuntimePath: vi.fn(() => ''),
      getSkillsDir: vi.fn(() => ''),
      retrieveKnowledge: vi.fn(async () => ({ hits: [], degraded: [] }))
    },
    store: {
      beginTurn: vi.fn(() => 1),
      replaceTurnMessages: vi.fn(),
      appendTurnMessages: vi.fn(),
      appendTurnNotice: vi.fn(),
      appendTurnToolEvent: vi.fn(),
      updateSessionStatus: vi.fn(),
      updateSessionTitle: vi.fn(),
      saveContextUsage: vi.fn(),
      getSessionSummary: vi.fn(() => ({ summary: '', lastMessageId: 0 })),
      listHistoryMessages: vi.fn(() => []),
      listHistoryMessagesAfter: vi.fn(() => []),
      countTurnsAfter: vi.fn(() => 0),
      saveSessionSummary: vi.fn(),
      listNewProjectMessages: vi.fn(() => ({ sessions: [], total: 0, lastMessageTime: '' })),
      saveMemory: vi.fn(),
      isSessionActive: vi.fn(() => true)
    },
    events: {
      event: vi.fn(),
      interactionRequest: vi.fn(() => true),
      interactionCancel: vi.fn()
    }
  }
  return deps
}
