<!--
  AgentChat（Agent 公开对话页）
  免登录访问：左侧维护多个对话，右侧对话正文（SSE 流式 + RAG 知识库引用卡片 + 工具调用实时胶囊 + 全链路可观测追踪抽屉）
-->
<template>
  <div class="agent-chat-page">
    <!-- 左侧：对话列表（支持折叠/展开） -->
    <aside class="session-panel" :class="{ collapsed }">
      <div class="session-header">
        <div class="agent-title" @click="handleRefresh" :title="t('business.chat.refresh')">
          <img v-if="logo" :src="logo" class="agent-logo" alt="logo" />
          <span class="agent-name">{{ agent?.name || 'Agent' }}</span>
        </div>
        <div class="session-actions">
          <el-button class="new-chat-btn" type="primary" plain round icon="Plus" @click="handleNewChat">
            {{ t('business.chat.newChat') }}
          </el-button>
        </div>
      </div>
      <div class="session-list" v-loading="sessionLoading">
        <div
          v-for="session in sessionList"
          :key="session.id"
          class="session-item"
          :class="{ active: session.id === currentSessionId }"
          @click="selectSession(session.id)"
        >
          <template v-if="editingSessionId === session.id">
            <el-input
              v-model="editingTitle"
              class="session-title-input"
              size="small"
              maxlength="50"
              @click.stop
              @keyup.enter="saveSessionTitle(session)"
              @keyup.esc="cancelSessionTitle"
              @blur="saveSessionTitle(session)"
            />
          </template>
          <template v-else>
            <span class="session-title" :title="session.title">{{ session.title }}</span>
            <el-icon class="session-edit" @click.stop="startEditSessionTitle(session)"><EditPen /></el-icon>
          </template>
          <el-icon class="session-del" @click.stop="deleteSession(session)"><Delete /></el-icon>
          <span v-if="isSessionRunning(session)" class="session-running" :title="t('business.chat.sessionRunning')"></span>
        </div>
        <el-empty v-if="!sessionLoading && sessionList.length === 0" :description="t('business.chat.noSession')" :image-size="60" />
      </div>
      <!-- 底部：访客信息 + 全屏切换 -->
      <div class="session-footer">
        <el-dropdown trigger="click" @command="handleVisitorCommand">
          <span class="visitor-trigger" :title="visitorId">
            <el-icon class="visitor-icon"><User /></el-icon>
            <span class="visitor-label">{{ t('business.chat.visitor') }}</span>
            <el-icon class="visitor-arrow"><ArrowDown /></el-icon>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item :command="'copyVisitor'" :disabled="!visitorId">
                {{ t('business.chat.visitorInfo') }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <SvgIcon
          class="footer-fullscreen"
          :icon-class="isFullscreen ? 'exit-fullscreen' : 'fullscreen'"
          :title="isFullscreen ? t('business.chat.exitFullscreen') : t('business.chat.fullscreen')"
          @click="toggleFullscreen"
        />
      </div>
    </aside>

    <!-- 右侧：对话正文 -->
    <main class="chat-panel">
      <div class="chat-header">
        <el-icon
          class="panel-toggle"
          :title="collapsed ? t('business.chat.expandMenu') : t('business.chat.collapseMenu')"
          @click="togglePanel"
        >
          <Expand v-if="collapsed" />
          <Fold v-else />
        </el-icon>
        <span class="chat-intro">{{ agent?.intro || '' }}</span>
      </div>
      <div class="chat-main">
        <div class="chat-body" :class="{ 'has-floating-input': !!currentSessionId }" ref="chatBodyRef" @scroll="handleScroll">
          <template v-if="currentSessionId">
            <div v-for="(msg, index) in messages" :key="index" class="msg-row" :class="msg.role">
              <div class="msg-body">
                <div class="msg-bubble">
                  <!-- 1、RAG 知识库引用折叠卡片（[FEAT-003]） -->
                  <div
                    v-if="msg.role === 'assistant' && msg.extData?.references && msg.extData.references.length > 0"
                    class="msg-references"
                  >
                    <div class="msg-references-toggle" @click="toggleReferences(index)">
                      <el-icon class="ref-icon"><Collection /></el-icon>
                      <span class="ref-label">{{
                        msg.showReferences
                          ? t('business.chat.hideReferences', [msg.extData.references.length])
                          : t('business.chat.referencesTitle', [msg.extData.references.length])
                      }}</span>
                      <el-icon class="ref-arrow" :class="{ open: msg.showReferences }"><ArrowDown /></el-icon>
                    </div>
                    <div v-if="msg.showReferences" class="msg-references-body">
                      <div
                        v-for="(refItem, rIdx) in msg.extData.references"
                        :key="rIdx"
                        class="ref-chip-card"
                        @click="openTraceDrawer(msg, 'references')"
                      >
                        <div class="ref-chip-head">
                          <span class="ref-chip-title">[{{ rIdx + 1 }}] {{ refItem.kbName }} / {{ refItem.docName }}</span>
                          <span class="ref-chip-score">{{ t('business.chat.refScore', [Number(refItem.score || 0).toFixed(2)]) }}</span>
                        </div>
                        <div class="ref-chip-Snippet">{{ refItem.content }}</div>
                      </div>
                    </div>
                  </div>

                  <!-- 2、助手消息：执行过程时间线（思考/工具/正文 + 轮次状态） -->
                  <MessageTimeline v-if="msg.role === 'assistant'" :message="msg" />
                  <!-- 访客输入：纯文本 -->
                  <span v-else>{{ msg.content }}</span>

                  <!-- 3.2、对话意图澄清交互卡片（[FEAT-016] HITL P0） -->
                  <ChatInteractionCard
                    v-if="msg.role === 'assistant' && msg.extData?.interaction"
                    :interaction="msg.extData.interaction"
                    :interactive="isLatestInteractiveMsg(index, msg)"
                    :disabled="busy"
                    @submit="(answerText) => handleInteractionSubmit(index, answerText)"
                  />

                  <!-- 3.5、Agent 交付物产物高亮卡片（[FEAT-005]） -->
                  <ArtifactCards
                    v-if="msg.role === 'assistant' && msg.extData?.artifacts && msg.extData.artifacts.length > 0"
                    :artifacts="msg.extData.artifacts"
                    :downloading-id="artifactDownloadingId"
                    @preview="(item) => openArtifactPreview(item, msg.id, msg.sessionId ?? currentSessionId)"
                    @download="(item) => downloadMsgArtifact(item, msg.id, msg.sessionId ?? currentSessionId)"
                  />

                  <!-- 4、助手消息底部全链路可观测指标栏（[FEAT-001]/[FEAT-012]） -->
                  <div v-if="msg.role === 'assistant' && hasTraceMeta(msg)" class="msg-trace-footer">
                    <span v-if="msg.extData?.runMeta?.totalElapsedMs" class="trace-metric">
                      {{ t('business.chat.traceTotalElapsed') }} {{ formatMs(msg.extData.runMeta.totalElapsedMs) }}
                    </span>
                    <span v-if="msg.extData?.runMeta?.ttftMs" class="trace-metric">
                      {{ t('business.chat.traceTtft') }} {{ formatMs(msg.extData.runMeta.ttftMs) }}
                    </span>
                    <span v-if="msg.extData?.tokenUsage?.totalTokens" class="trace-metric">
                      Tokens {{ msg.extData.tokenUsage.totalTokens }}
                    </span>
                    <span v-if="msg.extData?.toolTraces?.length" class="trace-metric">
                      {{ t('business.chat.toolCount', [msg.extData.toolTraces.length]) }}
                    </span>
                    <button type="button" class="trace-open-link" @click="openTraceDrawer(msg, 'waterfall')">
                      <el-icon><DataAnalysis /></el-icon>
                      <span>{{ t('business.chat.viewTrace') }}</span>
                    </button>
                  </div>
                </div>
                <!-- 底部操作：发送时间 + 复制 / 删除 /（用户消息）编辑 -->
                <div v-if="!msg.pending" class="message-actions">
                  <span class="message-time">{{ timeText(msg) }}</span>
                  <el-tooltip :content="t('common.copy')" placement="top">
                    <el-icon class="action" @click="copyMessage(msg)"><CopyDocument /></el-icon>
                  </el-tooltip>
                  <el-tooltip :content="t('common.delete')" placement="top">
                    <el-icon class="action" @click="removeMessage(msg)"><Delete /></el-icon>
                  </el-tooltip>
                  <el-tooltip v-if="msg.role === 'user'" :content="t('business.chat.editAndRetry')" placement="top">
                    <el-icon class="action" @click="editMessage(msg)"><EditPen /></el-icon>
                  </el-tooltip>
                </div>
              </div>
            </div>
          </template>
          <!-- 新建对话：中间区域展示输入框，输入+发送后才生成对话 -->
          <div v-else-if="newChat" class="chat-new">
            <div class="chat-new-inner">
              <div class="chat-new-title">{{ agent?.name || 'Agent' }}</div>
              <div v-if="agent?.intro" class="chat-new-sub">{{ agent.intro }}</div>
              <!-- 动态参数槽位表单卡片（[FEAT-010]） -->
              <div v-if="agentPromptVariables.length > 0" class="chat-new-vars-card">
                <div class="vars-card-title">
                  <el-icon><Operation /></el-icon>
                  <span>{{ t('business.chat.promptVariablesTitle') }}</span>
                </div>
                <div class="vars-grid">
                  <div v-for="(item, idx) in agentPromptVariables" :key="item.name" class="var-item">
                    <label class="var-name" :for="`prompt-var-new-${idx}`" :title="item.name">{{ item.name }}</label>
                    <el-input
                      :id="`prompt-var-new-${idx}`"
                      v-model="currentSessionVariables[item.name]"
                      size="small"
                      :placeholder="item.defaultValue || t('business.chat.promptVariablePlaceholder')"
                      clearable
                    />
                  </div>
                </div>
              </div>

              <div class="chat-input-inner">
                <el-input
                  ref="newChatInputRef"
                  v-model="inputText"
                  type="textarea"
                  :autosize="{ minRows: 2, maxRows: 10 }"
                  resize="none"
                  :placeholder="t('business.chat.inputPlaceholder')"
                  @keydown.enter.exact.prevent="handleSend"
                />
                <div class="input-footer">
                  <span class="input-tip">{{ t('business.chat.enterTip') }}</span>
                  <el-button type="primary" :loading="submitting" :disabled="busy" @click="handleSend">
                    {{ t('business.chat.send') }}
                  </el-button>
                </div>
              </div>
            </div>
          </div>
          <el-empty v-else :description="t('business.chat.selectSession')" :image-size="80" />
        </div>
        <!-- 回到底部按钮：用户上翻阅读时显示，点击平滑吸底并恢复自动跟随 -->
        <button
          v-if="currentSessionId && !nearBottom"
          class="scroll-to-bottom"
          :title="t('business.chat.scrollToBottom')"
          @click="goBottom"
        >
          <el-icon><ArrowDown /></el-icon>
        </button>
      </div>
      <div class="chat-input" v-if="currentSessionId">
        <div class="chat-input-inner">
          <!-- 运行中会话的动态参数槽位胶囊栏（[FEAT-010]） -->
          <div v-if="agentPromptVariables.length > 0" class="chat-vars-bar">
            <div class="chat-vars-bar-header" @click="varsExpanded = !varsExpanded">
              <span class="chat-vars-bar-title">
                <el-icon><Operation /></el-icon>
                {{ t('business.chat.promptVariablesTitle') }}
              </span>
              <div class="chat-vars-bar-tags" v-if="!varsExpanded">
                <span v-for="v in agentPromptVariables.slice(0, 3)" :key="v.name" class="var-pill">
                  {{ v.name }}: {{ currentSessionVariables[v.name] || v.defaultValue || '-' }}
                </span>
                <span v-if="agentPromptVariables.length > 3" class="var-pill-more">+{{ agentPromptVariables.length - 3 }}</span>
              </div>
              <el-icon class="vars-arrow" :class="{ 'is-active': varsExpanded }"><ArrowDown /></el-icon>
            </div>
            <div v-show="varsExpanded" class="chat-vars-bar-body">
              <div class="vars-grid">
                <div v-for="(item, idx) in agentPromptVariables" :key="item.name" class="var-item">
                  <label class="var-name" :for="`prompt-var-bar-${idx}`" :title="item.name">{{ item.name }}</label>
                  <el-input
                    :id="`prompt-var-bar-${idx}`"
                    v-model="currentSessionVariables[item.name]"
                    size="small"
                    :placeholder="item.defaultValue || t('business.chat.promptVariablePlaceholder')"
                    clearable
                    @input="handleSessionVarChange"
                    @change="handleSessionVarChange"
                    @clear="handleSessionVarChange"
                  />
                </div>
              </div>
            </div>
          </div>

          <el-input
            ref="chatInputRef"
            v-model="inputText"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 10 }"
            resize="none"
            :placeholder="t('business.chat.inputPlaceholder')"
            :disabled="busy"
            @keydown.enter.exact.prevent="handleSend"
          />
          <div class="input-footer">
            <span class="input-tip">{{ t('business.chat.enterTip') }}</span>
            <el-button v-if="generating" type="danger" plain @click="handleStop">
              {{ t('business.chat.stop') }}
            </el-button>
            <el-button v-else type="primary" :loading="submitting" :disabled="submitting" @click="handleSend">
              {{ t('business.chat.send') }}
            </el-button>
          </div>
        </div>
      </div>
    </main>

    <!-- Agent 交付物产物在线实时预览弹窗（[FEAT-005]） -->
    <ArtifactPreviewDialog
      v-model:visible="artifactPreviewDialog.visible"
      :loading="artifactPreviewDialog.loading"
      :preview="artifactPreviewDialog.data"
      :artifact="artifactPreviewDialog.artifact"
      @download="() => artifactPreviewDialog.artifact && downloadMsgArtifact(artifactPreviewDialog.artifact, artifactPreviewDialog.msgId, artifactPreviewDialog.sessionId)"
    />

    <!-- 全链路可观测追踪抽屉 -->
    <TraceInspectorDrawer
      v-model:visible="traceDrawer.visible"
      :msg-id="traceDrawer.msgId"
      :trace-data="traceDrawer.data"
      :default-tab="traceDrawer.tab"
    />
  </div>
</template>

<script setup lang="ts">
import { t } from '@/i18n'
import logo from '@/assets/images/logo.png'
import { useRoute, useRouter } from 'vue-router'
import { chatApi } from '../api'
import { useArtifactActions } from '../composables/useArtifactActions'
import ArtifactCards from '../components/ArtifactCards.vue'
import ArtifactPreviewDialog from '../components/ArtifactPreviewDialog.vue'
import ChatInteractionCard from '../components/ChatInteractionCard.vue'
import { useChatStream } from '../composables/useChatStream'
import MessageTimeline from '../components/MessageTimeline.vue'
import TraceInspectorDrawer from '../components/TraceInspectorDrawer.vue'
import type { AgentChatInfo, ChatMessage, MessagePart, ToolCallPayload, UsageLike } from '../types'
import {
  parseSessionMsgExt,
  type ArtifactItem,
  type InteractionPayload,
  type RagReference,
  type Session,
  type SessionMsg,
  type SessionMsgExt,
  type TokenUsage,
  type ToolTraceItem
} from '@/modules/business/session/types'
import { parseTime } from '@/utils/common'
import modal from '@/utils/modal'
import { copyText } from '@/utils/clipboard'
import { SvgIcon } from '@/components'
import { useFullscreen } from '@vueuse/core'
import { computed, nextTick, onMounted, ref } from 'vue'

const { sendMessage, resumeMessage, stopMessage } = useChatStream()

const route = useRoute()
const router = useRouter()

/** 浏览器全屏状态与切换（vueuse） */
const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()

const uuid = ref<string>(String(route.params.uuid || ''))
const visitorId = ref<string>('')
const agent = ref<AgentChatInfo>()

/** Prompt 动态变量定义与提取（[FEAT-010]） */
interface PromptVarDef {
  name: string
  defaultValue?: string
}

function extractPromptVariables(prompt?: string): PromptVarDef[] {
  if (!prompt) return []
  const regex = /\{\{\s*([a-zA-Z0-9_\-\u4e00-\u9fa5]{1,50})(?:\s*:\s*([^}]*?))?\s*\}\}/g
  const list: PromptVarDef[] = []
  const seen = new Set<string>()
  let match: RegExpExecArray | null
  while ((match = regex.exec(prompt)) !== null) {
    const name = match[1].trim()
    if (!seen.has(name) && list.length < 20) {
      seen.add(name)
      list.push({
        name,
        defaultValue: match[2] !== undefined ? match[2].trim() : undefined
      })
    }
  }
  return list
}

const agentPromptVariables = computed(() => extractPromptVariables(agent.value?.systemPrompt))
const currentSessionVariables = ref<Record<string, string>>({})
const varsExpanded = ref(false)

function getSessionVarsStorageKey(sessionId: number): string {
  return `xxl_ai_vars_${uuid.value}_${sessionId}`
}

function mergePromptVariables(snapshot?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const item of agentPromptVariables.value) {
    if (snapshot && Object.prototype.hasOwnProperty.call(snapshot, item.name)) {
      merged[item.name] = snapshot[item.name] ?? ''
    } else {
      merged[item.name] = item.defaultValue ?? ''
    }
  }
  return merged
}

function initVariablesForNewChat() {
  currentSessionVariables.value = mergePromptVariables()
}

function loadSessionVariables(sessionId: number) {
  const key = getSessionVarsStorageKey(sessionId)
  const stored = sessionStorage.getItem(key)
  if (stored) {
    try {
      const parsed = JSON.parse(stored)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        currentSessionVariables.value = mergePromptVariables(parsed as Record<string, string>)
        return
      }
    } catch (e) {
      // ignore
    }
  }
  // 从最近一条已有助手消息快照恢复（倒序扫描，避免取到首轮过期变量）
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const msg = messages.value[i]
    if (msg.role === 'assistant' && msg.extData?.runMeta?.promptVariables) {
      currentSessionVariables.value = mergePromptVariables(msg.extData.runMeta.promptVariables)
      sessionStorage.setItem(key, JSON.stringify(currentSessionVariables.value))
      return
    }
  }
  // 兜底回退为 Agent 默认值
  initVariablesForNewChat()
}

function handleSessionVarChange() {
  if (currentSessionId.value) {
    sessionStorage.setItem(getSessionVarsStorageKey(currentSessionId.value), JSON.stringify(currentSessionVariables.value))
  }
}

const sessionList = ref<Session[]>([])
const sessionLoading = ref(false)
const currentSessionId = ref<number | undefined>(undefined)
/** 对话消息（执行过程片段 + 全链路可观测扩展数据 + 轮次时间） */
interface ChatMessageItem extends ChatMessage {
  showReferences?: boolean
  extJson?: string
  extData?: SessionMsgExt
}
const messages = ref<ChatMessageItem[]>([])
const inputText = ref('')
/** 仅在「创建会话 / 建立流」的短暂窗口置位，之后由消息状态派生忙碌态 */
const submitting = ref(false)
/** 当前前台流标识：离开会话时失效，避免旧流回调影响新视图 */
let activeToken = 0
const chatBodyRef = ref<HTMLElement>()
/** 当前会话是否存在生成中消息（唯一忙碌判定依据） */
const generating = computed(() => messages.value.some((msg) => msg.pending))
/** 输入区忙碌：建立流中或当前会话生成中 */
const busy = computed(() => submitting.value || generating.value)

/** 是否贴近对话底部（控制「回到底部」按钮显隐与流式自动跟随） */
const nearBottom = ref(true)
/** 新建对话状态：未建会话，中间区域展示输入框 */
const newChat = ref(false)
const newChatInputRef = ref<any>()
/** 底部输入框（编辑用户消息时回填并聚焦） */
const chatInputRef = ref<any>()
/** 左侧对话面板折叠状态 */
const collapsed = ref(false)
/** 对话标题编辑状态 */
const editingSessionId = ref<number | undefined>(undefined)
const editingTitle = ref('')

/** 交付物产物在线预览与下载操作（[FEAT-005]） */
const {
  previewDialog: artifactPreviewDialog,
  downloadingId: artifactDownloadingId,
  openPreview: openArtifactPreview,
  downloadArtifact: downloadMsgArtifact
} = useArtifactActions({
  preview: (msgId, artifactId, sId) =>
    chatApi.previewArtifact(uuid.value, visitorId.value, sId ?? currentSessionId.value ?? 0, msgId, artifactId),
  download: (msgId, artifactId, sId) =>
    chatApi.downloadArtifact(uuid.value, visitorId.value, sId ?? currentSessionId.value ?? 0, msgId, artifactId)
})

/** 全链路可观测抽屉状态 */
const traceDrawer = ref<{
  visible: boolean
  msgId?: number
  data?: SessionMsgExt
  tab: 'waterfall' | 'tools' | 'references' | 'logs'
}>({
  visible: false,
  msgId: undefined,
  data: undefined,
  tab: 'waterfall'
})

// ---------------------- 初始化逻辑 ----------------------

/**
 * 生成访客标识（服务端签发并同步 X-Visitor-Token，浏览器维度 localStorage 持久化）
 */
async function ensureVisitorId() {
  let id = localStorage.getItem('xxl-ai-agent-visitor')
  if (!id) {
    const res = await chatApi.createVisitor()
    id = localStorage.getItem('xxl-ai-agent-visitor') || res.data
    if (id) {
      localStorage.setItem('xxl-ai-agent-visitor', id)
    }
  }
  visitorId.value = id || ''
}

/** 初始化：先经 /chat/load 握手获取/校准服务端签名访客身份，再加载对话列表 */
async function init() {
  visitorId.value = localStorage.getItem('xxl-ai-agent-visitor') || ''
  try {
    const res = await chatApi.loadAgentInfo(uuid.value, visitorId.value || undefined)
    agent.value = res.data
    document.title = agent.value?.name || 'Agent'
    // 响应拦截器已将服务端下发/校验后的 X-Visitor-Id 同步至 localStorage
    visitorId.value = localStorage.getItem('xxl-ai-agent-visitor') || visitorId.value
  } catch {
    agent.value = undefined
    return
  }
  if (!visitorId.value) {
    try {
      await ensureVisitorId()
    } catch {
      return
    }
  }
  await loadSessionList()
  // 定位指定对话：优先路径参数 /chat/:uuid/:session，其次查询参数 /chat/:uuid?sessionId=；合法则自动切换，否则默认进入新建对话内容
  const sessionParam = Array.isArray(route.params.session) ? route.params.session[0] : (route.params.session as string | undefined)
  const queryParam = Array.isArray(route.query.sessionId) ? route.query.sessionId[0] : (route.query.sessionId as string | undefined)
  const targetSessionId = Number(sessionParam ?? queryParam)
  if (Number.isInteger(targetSessionId) && targetSessionId > 0 && sessionList.value.some((c) => c.id === targetSessionId)) {
    void selectSession(targetSessionId)
  } else {
    newChat.value = true
    initVariablesForNewChat()
  }
}

/** 加载对话列表 */
async function loadSessionList() {
  sessionLoading.value = true
  try {
    const res = await chatApi.listSession(uuid.value, visitorId.value)
    sessionList.value = res.data
  } finally {
    sessionLoading.value = false
  }
}

// ---------------------- 对话操作 ----------------------

/** 新建对话：不立即建会话，进入新建状态并聚焦输入框，输入+发送后才生成对话 */
function handleNewChat() {
  // 已在新建对话状态：提示并聚焦，不重复进入
  if (newChat.value && !currentSessionId.value) {
    modal.msgWarning(t('business.chat.newChatAlready'))
    newChatInputRef.value?.focus()
    return
  }
  // 离开当前会话：断开前台流（后端继续生成，返回时续传）
  detachStream()
  currentSessionId.value = undefined
  messages.value = []
  newChat.value = true
  initVariablesForNewChat()
  syncUrlSessionId()
  nextTick(() => newChatInputRef.value?.focus())
}

/** 右上角 Agent 名称区域点击：整体刷新页面 */
function handleRefresh() {
  window.location.reload()
}

/** 折叠/展开左侧对话面板 */
function togglePanel() {
  collapsed.value = !collapsed.value
}

/** 断开当前前台流：后端生成不受影响，返回会话时按消息状态续传 */
function detachStream() {
  if (!submitting.value && !generating.value) return
  // 离开前把当前会话的运行状态快照到列表，供非当前会话展示
  const sessionId = currentSessionId.value
  if (sessionId) {
    const session = sessionList.value.find((item) => item.id === sessionId)
    if (session) session.status = generating.value ? 'running' : 'idle'
  }
  stopMessage()
  // 递增而非归零：旧流与后续新流的 token 永不复用
  activeToken++
  submitting.value = false
}

/** 会话是否运行中：当前会话按消息状态派生，其它会话用服务端下发状态 */
function isSessionRunning(session: Session) {
  return session.id === currentSessionId.value ? generating.value : session.status === 'running'
}

/** 同步 URL 中的 sessionId 查询参数（点击对话/新建对话/发送时体现当前会话） */
function syncUrlSessionId(sessionId?: number) {
  router.replace({ path: `/chat/${uuid.value}`, query: sessionId ? { sessionId: String(sessionId) } : {} })
}

/** 选中对话：加载消息并解析 extJson */
async function selectSession(sessionId: number) {
  // 点击当前对话：无需重复加载/续传
  if (sessionId === currentSessionId.value) return
  // 切换会话：断开上一个会话的前台流（后端继续生成，返回时续传）
  detachStream()
  currentSessionId.value = sessionId
  newChat.value = false
  syncUrlSessionId(sessionId)
  messages.value = []
  await loadMessages(sessionId)
  // 恢复会话参数槽位快照：优先从 sessionStorage 取，其次从消息历史快照取，最后回退默认值
  loadSessionVariables(sessionId)
  // 进入会话（含刷新）默认定位到底部，并等待图片等资源加载完成后再校准
  await jumpToBottom()
  pinBottomAfterAssets()
  // 存在生成中的助手消息（如刷新页面/切换对话后）：自动断点续传
  const pending = messages.value.find((m) => m.role === 'assistant' && m.status === 0 && m.id != null)
  if (pending) {
    void resumeGenerating(pending)
  }
}

/** 拉取会话消息：按落库状态还原执行过程片段、轮次时间与全链路可观测扩展数据 */
async function loadMessages(sessionId: number) {
  const res = await chatApi.listMsg(sessionId, visitorId.value)
  messages.value = res.data.map(toChatMessage)
}

/** 会话消息 → 渲染消息：优先使用落库片段，历史数据回退为「思考 + 正文」，同步解析 extJson */
function toChatMessage(msg: SessionMsg): ChatMessageItem {
  return {
    ...msg,
    parts: parseParts(msg),
    usage: parseUsage(msg),
    steps: msg.steps,
    pending: msg.status === 0,
    error: msg.status === 2 || msg.status === 4,
    startedAt: parseTimestamp(msg.addTime),
    endedAt: msg.status === 0 ? undefined : parseTimestamp(msg.updateTime),
    showReferences: false,
    extData: parseSessionMsgExt(msg.extJson)
  }
}

/** 解析本轮 Token 用量 JSON（缺失或非法返回 undefined） */
function parseUsage(msg: SessionMsg): UsageLike | undefined {
  if (!msg.usage) return undefined
  try {
    const usage = JSON.parse(msg.usage)
    return usage && typeof usage === 'object' ? (usage as UsageLike) : undefined
  } catch {
    return undefined
  }
}

/** 解析执行过程片段 JSON（缺失或非法时按思考/正文回退） */
function parseParts(msg: SessionMsg): MessagePart[] {
  if (msg.parts) {
    try {
      const parts = JSON.parse(msg.parts)
      if (Array.isArray(parts) && parts.length > 0) return parts as MessagePart[]
    } catch {
      // 片段损坏时回退到思考/正文
    }
  }
  const parts: MessagePart[] = []
  if (msg.reasoning) parts.push({ type: 'thinking', text: msg.reasoning })
  if (msg.content) parts.push({ type: 'text', text: msg.content })
  return parts
}

/** 解析消息时间（yyyy-MM-dd HH:mm:ss）为毫秒时间戳 */
function parseTimestamp(value?: string): number | undefined {
  if (!value) return undefined
  const time = new Date(value.replace(/-/g, '/')).getTime()
  return Number.isNaN(time) ? undefined : time
}

/** 重新加载当前对话消息（终止后回显后端已落库的终止内容，避免占位一直显示"思考中"） */
async function reloadMessages() {
  const sessionId = currentSessionId.value
  if (!sessionId) return
  await loadMessages(sessionId)
  await followBottom()
}

/** 终止后延迟回读：取消生成由 worker 异步收尾，立即回读可能仍读到 status=0 */
function reloadAfterStop(sessionId: number) {
  setTimeout(() => {
    if (currentSessionId.value === sessionId) {
      reloadMessages()
    }
  }, 500)
}

/**
 * 构建单个助手消息的流式双层事件回调集（同步驱动 MessageTimeline 工具片段与全链路 Trace 实时抽屉）
 */
function buildStreamCallbacks(msg: ChatMessageItem, token: number) {
  const appendLiveLog = (m: ChatMessageItem, level: string, stage: string, message: string) => {
    const now = new Date()
    const time = `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, '0')}`
    const logs = [...(m.extData?.logs || []), { time, timestamp: Date.now(), level, stage, message }]
    m.extData = { ...(m.extData || {}), logs }
  }
  const syncLiveDrawer = (m: ChatMessageItem) => {
    if (traceDrawer.value.visible && (traceDrawer.value.msgId === m.id || !traceDrawer.value.msgId)) {
      traceDrawer.value.msgId = m.id
      traceDrawer.value.data = m.extData
    }
  }
  return {
    onStream: (msgId: number) => {
      msg.id = msgId
      if (!msg.extData?.runMeta) {
        msg.extData = {
          ...(msg.extData || {}),
          runMeta: {
            runId: msgId,
            sessionId: msg.sessionId || 0,
            agentId: agent.value?.id || 0,
            state: 'RUNNING',
            startTime: Date.now()
          }
        }
        appendLiveLog(msg, 'INFO', 'run', `Run #${msgId} 已建立流式通道`)
      }
      syncLiveDrawer(msg)
    },
    onReference: (refs: RagReference[]) => {
      msg.extData = { ...(msg.extData || {}), references: refs }
      appendLiveLog(msg, 'INFO', 'rag', `知识库检索命中 ${refs.length} 个引用分片`)
      syncLiveDrawer(msg)
      if (activeToken === token) followBottom()
    },
    onToolCall: (payload: string) => {
      handleToolEvent(msg, payload)
      if (activeToken === token) followBottom()
    },
    onTool: (tool: ToolTraceItem) => {
      const prevTools = [...(msg.extData?.toolTraces || [])]
      const existIdx = prevTools.findIndex((item) => item.callId === tool.callId)
      const prevStatus = existIdx >= 0 ? prevTools[existIdx].status : undefined
      if (existIdx >= 0) {
        prevTools[existIdx] = tool
      } else {
        prevTools.push(tool)
      }
      msg.extData = { ...(msg.extData || {}), toolTraces: prevTools }
      // 仅在首次触发或状态跃迁时写入实时日志，避免子任务增量同步刷屏
      if (existIdx < 0 || prevStatus !== tool.status) {
        appendLiveLog(
          msg,
          tool.status === 'ERROR' ? 'ERROR' : tool.status === 'BLOCKED' ? 'WARN' : 'INFO',
          tool.status === 'BLOCKED' ? 'security' : 'tool',
          `[${tool.toolType}] ${tool.toolName} -> ${tool.status}${tool.elapsedMs != null ? ` (${tool.elapsedMs}ms)` : ''}`
        )
      }
      syncLiveDrawer(msg)
      if (activeToken === token) followBottom()
    },
    onUsage: (usage: TokenUsage) => {
      msg.extData = { ...(msg.extData || {}), tokenUsage: usage }
      appendLiveLog(
        msg,
        'INFO',
        'llm',
        `Token 统计更新：输入 ${usage.promptTokens}，输出 ${usage.completionTokens}，合计 ${usage.totalTokens}`
      )
      syncLiveDrawer(msg)
    },
    onArtifact: (artifacts: ArtifactItem[]) => {
      msg.extData = { ...(msg.extData || {}), artifacts }
      const names = artifacts.map((a) => a.fileName).join(', ')
      appendLiveLog(msg, 'INFO', 'artifact', t('business.chat.artifactLiveLog', [artifacts.length, names]))
      syncLiveDrawer(msg)
      if (activeToken === token) followBottom()
    },
    onInteraction: (interaction: InteractionPayload) => {
      msg.extData = { ...(msg.extData || {}), interaction }
      appendLiveLog(msg, 'INFO', 'interaction', t('business.chat.interactionLiveLog', [interaction.questions?.length || 0]))
      syncLiveDrawer(msg)
      if (activeToken === token) followBottom()
    },
    onTrace: (ext: SessionMsgExt, rawJson: string) => {
      msg.extJson = rawJson
      msg.extData = ext
      if (ext.runMeta?.state === 'COMPLETED' && msg.status === 0) {
        msg.status = 1
      }
      syncLiveDrawer(msg)
    },
    onError: () => {
      if (activeToken === token) reloadMessages()
    }
  }
}

/**
 * 续传生成中的助手消息：从结果流起点重放全部增量，按原顺序重建执行过程与可观测数据
 */
async function resumeGenerating(msg: ChatMessageItem) {
  if (msg.id == null) return
  const sessionId = msg.sessionId
  // 占位消息未落库思考/正文，先清空片段后按重放事件重建；最终状态统一以回读数据库为准
  msg.parts = []
  msg.reasoning = ''
  msg.content = ''
  msg.pending = true
  msg.extData = {}
  const token = ++activeToken
  try {
    const outcome = await resumeMessage(
      msg.id,
      visitorId.value,
      (chunk) => {
        msg.reasoning = (msg.reasoning || '') + chunk
        appendTextPart(msg, 'thinking', chunk)
        if (activeToken === token) followBottom()
      },
      (chunk) => {
        msg.content += chunk
        appendTextPart(msg, 'text', chunk)
        if (activeToken === token) followBottom()
      },
      buildStreamCallbacks(msg, token)
    )
    if (activeToken !== token) return
    if (outcome === 'timeout') {
      // 续传耗尽：让后端结算残留「生成中」消息，再延迟回读状态，避免永远运行中
      if (sessionId != null) {
        await chatApi.stopStream(sessionId, visitorId.value).catch(() => {})
        reloadAfterStop(sessionId)
      }
      return
    }
    if (outcome === 'done' || outcome === 'error') {
      await reloadMessages()
    }
  } catch (e) {
    // 续传异常：保留已重放内容
  } finally {
    if (activeToken === token) await followBottom()
  }
}

/** 追加文本片段：与上一段同类型则合并，保持思考/工具/正文交替顺序 */
function appendTextPart(msg: ChatMessage, type: 'thinking' | 'text', chunk: string) {
  const last = msg.parts[msg.parts.length - 1]
  if (last && last.type === type) {
    last.text += chunk
    return
  }
  msg.parts.push(type === 'thinking' ? { type: 'thinking', text: chunk } : { type: 'text', text: chunk })
}

/** 处理工具调用事件（JSON）：开始事件新增片段，结束事件回填状态与耗时 */
function handleToolEvent(msg: ChatMessage, data: string) {
  try {
    applyToolPart(msg, JSON.parse(data) as ToolCallPayload)
  } catch {
    // 忽略无法解析的事件
  }
}

/** 应用工具调用负载到消息片段 */
function applyToolPart(msg: ChatMessage, payload: ToolCallPayload) {
  const part = msg.parts.find((item) => item.type === 'tool' && item.tool.id === payload.id)
  if (!part) {
    msg.parts.push({
      type: 'tool',
      tool: {
        id: payload.id,
        name: payload.name,
        label: payload.label,
        status: payload.status,
        args: payload.args,
        result: payload.result,
        details: payload.details,
        durationMs: payload.durationMs
      }
    })
    return
  }
  if (part.type !== 'tool') return
  part.tool.status = payload.status
  if (payload.label !== undefined) part.tool.label = payload.label
  if (payload.result !== undefined) part.tool.result = payload.result
  if (payload.details !== undefined) part.tool.details = payload.details
  if (payload.durationMs !== undefined) part.tool.durationMs = payload.durationMs
}

// ---------------------- 对话标题修改 ----------------------

/** 进入标题编辑态 */
function startEditSessionTitle(session: Session) {
  editingSessionId.value = session.id
  editingTitle.value = session.title || ''
}

/** 保存标题（Enter / 失焦触发，最长50个字符） */
function saveSessionTitle(session: Session) {
  if (editingSessionId.value !== session.id) return
  const title = editingTitle.value.trim()
  editingSessionId.value = undefined
  editingTitle.value = ''
  if (!title || title === session.title) return
  chatApi.renameSession(session.id, visitorId.value, title)
    .then(() => {
      session.title = title
    })
    .catch(() => {})
}

/** 取消标题编辑 */
function cancelSessionTitle() {
  editingSessionId.value = undefined
  editingTitle.value = ''
}

/** 删除对话 */
function deleteSession(session: Session) {
  modal
    .confirm(t('business.chat.deleteSessionConfirm', [session.title]))
    .then(async () => {
      await chatApi.deleteSession(session.id, visitorId.value)
      if (currentSessionId.value === session.id) {
        currentSessionId.value = undefined
        messages.value = []
      }
      void loadSessionList()
    })
    .catch(() => {})
}

// ---------------------- 消息发送（SSE） ----------------------

/**
 * 确保存在可写入的会话
 *   - 新建状态下首次发送才创建对话（左侧列表新增、右侧展示正文）；
 *   - 创建失败返回 null，并结束发送态。
 */
async function ensureSession(token: number): Promise<number | null> {
  if (currentSessionId.value) return currentSessionId.value
  try {
    const res = await chatApi.createSession(uuid.value, visitorId.value)
    const session = res.data
    // 新对话置顶（列表按 id 倒序）
    sessionList.value.unshift(session)
    // 等待创建期间已离开当前视图：会话已落库，但不再切换当前界面
    if (activeToken !== token) return null
    currentSessionId.value = session.id
    newChat.value = false
    syncUrlSessionId(session.id)
    return session.id
  } catch (e) {
    if (activeToken === token) modal.msgError(t('business.chat.sendFail'))
    return null
  }
}

/** 发送消息（新建状态下首次发送才创建对话；空内容/纯空格提示） */
async function handleSend() {
  const content = inputText.value.trim()
  if (!content) {
    modal.msgWarning(t('business.chat.questionRequired'))
    return
  }
  if (busy.value) return
  inputText.value = ''
  await sendUserContent(content)
}

/** 仅允许当前会话最后一条非生成中且 PENDING 的交互卡接受操作（防刷新幽灵卡片） */
function isLatestInteractiveMsg(index: number, msg: ChatMessageItem): boolean {
  return (
    index === messages.value.length - 1 &&
    !busy.value &&
    (!msg.pending && (msg.status !== 0 || msg.extData?.runMeta?.state === 'COMPLETED')) &&
    msg.extData?.interaction?.status === 'PENDING'
  )
}

/** 提交意图澄清交互卡答案：锁定本地原卡片并发起下一轮提问 */
async function handleInteractionSubmit(msgIndex: number, answerText: string) {
  if (busy.value || !answerText.trim()) return
  const target = messages.value[msgIndex]
  if (target?.extData?.interaction) {
    target.extData = {
      ...target.extData,
      interaction: { ...target.extData.interaction, status: 'ANSWERED' }
    }
  }
  await sendUserContent(answerText.trim())
}

/** 发送给定用户文本并流式消费助手响应 */
async function sendUserContent(content: string) {
  if (!content || busy.value) return
  submitting.value = true
  const token = ++activeToken

  const sessionId = await ensureSession(token)
  if (sessionId == null || activeToken !== token) {
    if (activeToken === token) submitting.value = false
    return
  }

  // 本地追加用户消息与助手占位（status=0 即生成中，最终以回读数据库为准）
  const now = new Date().toISOString()
  const userMsg: ChatMessageItem = { sessionId, role: 'user', content, parts: [], addTime: now }
  messages.value.push(userMsg)
  const assistantMsg: ChatMessageItem = {
    sessionId,
    role: 'assistant',
    content: '',
    reasoning: '',
    parts: [],
    status: 0,
    pending: true,
    startedAt: Date.now(),
    showReferences: false,
    extData: {},
    addTime: now
  }
  messages.value.push(assistantMsg)
  submitting.value = false
  await jumpToBottom()

  const varsPayload = Object.keys(currentSessionVariables.value).length > 0 ? { ...currentSessionVariables.value } : undefined
  if (sessionId) {
    sessionStorage.setItem(getSessionVarsStorageKey(sessionId), JSON.stringify(currentSessionVariables.value))
  }

  try {
    const outcome = await sendMessage(
      { uuid: uuid.value, visitorId: visitorId.value, sessionId, content, variables: varsPayload },
      (chunk) => {
        // 经响应式代理累加思考过程，触发视图逐段更新
        assistantMsg.reasoning = (assistantMsg.reasoning || '') + chunk
        appendTextPart(assistantMsg, 'thinking', chunk)
        if (activeToken === token) followBottom()
      },
      (chunk) => {
        // 经响应式代理累加回复内容，触发视图逐段更新并按 Markdown 渲染
        assistantMsg.content += chunk
        appendTextPart(assistantMsg, 'text', chunk)
        if (activeToken === token) followBottom()
      },
      buildStreamCallbacks(assistantMsg, token)
    )
    if (activeToken !== token) return
    if (outcome === 'timeout') {
      // 前台续传耗尽：让后端结算并延迟回读，避免一直停留在运行中
      await chatApi.stopStream(sessionId, visitorId.value).catch(() => {})
      reloadAfterStop(sessionId)
    } else if (outcome === 'done' || outcome === 'error') {
      // 终态以数据库为准（含完成/失败/截断状态与用量）
      await reloadMessages()
    }
    // 流结束后再次校准：Markdown 块（代码/表格等）渲染完成后高度变化
    await followBottom()
    requestAnimationFrame(() => followBottom())
  } catch (e) {
    if (activeToken === token) {
      modal.msgError(t('business.chat.sendFail'))
      await reloadMessages()
    }
  } finally {
    if (activeToken === token) {
      submitting.value = false
    }
    // 首条消息后后端自动生成了对话标题（首次提问内容，超50字截断补"..."），本地同步刷新左侧标题
    const session = sessionList.value.find((c) => c.id === sessionId)
    if (session && messages.value.length <= 2) {
      const title = content.trim()
      session.title = title.length > 50 ? title.slice(0, 47) + '...' : title
    }
  }
}

/**
 * 终止生成：先中断前端流（本地立即生效），再通知后端终止生成并清理工具调用进程
 */
async function handleStop() {
  const sessionId = currentSessionId.value
  if (!generating.value || !sessionId) return
  // 先中断前端流（避免继续渲染、不再自动续传），后端终止为独立请求不影响此步
  stopMessage()
  activeToken++
  // 本地先标记中断态：避免等待回读期间短暂显示「已完成」
  const pendingMsg = [...messages.value].reverse().find((m) => m.role === 'assistant' && m.pending)
  if (pendingMsg) {
    pendingMsg.pending = false
    pendingMsg.status = 3
    pendingMsg.endedAt = Date.now()
  }
  // 通知后端终止（失败重试），成功后再回读落库内容
  const stopped = await requestStop(sessionId)
  if (!stopped) {
    modal.msgError(t('business.chat.stopFail'))
  }
  // 稍候重新拉取消息：回显后端已落库的内容（status=3 中断），避免占位一直显示"思考中"
  reloadAfterStop(sessionId)
}

/**
 * 请求后端终止会话（最多重试 3 次，退避 300/600ms），返回是否成功
 */
async function requestStop(sessionId: number): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await chatApi.stopStream(sessionId, visitorId.value)
      return true
    } catch (e) {
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
      }
    }
  }
  return false
}

/** 展开/收起 RAG 知识库引用卡片 */
function toggleReferences(index: number) {
  const msg = messages.value[index]
  if (msg) msg.showReferences = !msg.showReferences
}

/** 判断助手消息是否具备全链路可观测元数据 */
function hasTraceMeta(msg: ChatMessageItem): boolean {
  const ext = msg.extData
  if (!ext) return false
  return Boolean(
    ext.runMeta ||
      (ext.tokenUsage && ext.tokenUsage.totalTokens > 0) ||
      (ext.toolTraces && ext.toolTraces.length > 0) ||
      (ext.references && ext.references.length > 0) ||
      (ext.spans && ext.spans.length > 0) ||
      (ext.artifacts && ext.artifacts.length > 0) ||
      Boolean(ext.interaction)
  )
}

/** 打开全链路可观测抽屉 */
function openTraceDrawer(msg: ChatMessageItem, tab: 'waterfall' | 'tools' | 'references' | 'logs' = 'waterfall') {
  traceDrawer.value.msgId = msg.id ?? msg.extData?.runMeta?.runId
  traceDrawer.value.data = msg.extData || parseSessionMsgExt(msg.extJson)
  traceDrawer.value.tab = tab
  traceDrawer.value.visible = true
}

function formatMs(ms?: number): string {
  if (ms == null || ms < 0) return ''
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(2)}s`
}

// ---------------------- 访客信息 ----------------------

/** 访客下拉：复制访客信息并提示 */
async function handleVisitorCommand() {
  if (!visitorId.value) return
  const tip = t('business.chat.visitorIdTip', [visitorId.value])
  await copyText(tip)
  modal.msgSuccess(t('business.chat.copySuccess'))
}

// ---------------------- 会话消息 ----------------------

/** 消息发送时间：当天仅时分，跨天补充月日（无值返回空） */
function timeText(msg: ChatMessage) {
  if (!msg.addTime) return ''
  const date = new Date(msg.addTime.replace(/-/g, '/'))
  if (Number.isNaN(date.getTime())) return parseTime(msg.addTime) || ''
  const pad = (value: number) => String(value).padStart(2, '0')
  const hourMinute = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  return sameDay ? hourMinute : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hourMinute}`
}

/** 复制消息正文 */
async function copyMessage(msg: ChatMessage) {
  if (!msg.content) return
  await copyText(msg.content)
  modal.msgSuccess(t('business.chat.copySuccess'))
}

/** 编辑用户消息：回填输入框并聚焦（发送后重新提问） */
function editMessage(msg: ChatMessage) {
  if (msg.role !== 'user' || busy.value) return
  inputText.value = msg.content
  nextTick(() => chatInputRef.value?.focus())
}

/** 删除消息：生成中禁止删除；用户提问由后端连带删除其后的助手回复 */
function removeMessage(msg: ChatMessage) {
  const sessionId = currentSessionId.value
  if (msg.id == null || !sessionId) return
  if (busy.value) {
    modal.msgWarning(t('business.chat.deleteMessageRunning'))
    return
  }
  modal
    .confirm(t('business.chat.deleteMessageConfirm'))
    .then(async () => {
      await chatApi.deleteMsg(sessionId, msg.id as number, visitorId.value)
      await reloadMessages()
      modal.msgSuccess(t('common.deleteSuccess'))
    })
    .catch(() => {})
}

// ---------------------- 滚动 ----------------------

function handleScroll() {
  const el = chatBodyRef.value
  if (!el) return
  const distance = el.scrollHeight - el.scrollTop - el.clientHeight
  nearBottom.value = distance < 80
}

/** 回到对话底部（用户点击「回到底部」按钮，平滑滚动并恢复自动跟随） */
function goBottom() {
  const el = chatBodyRef.value
  if (!el) return
  nearBottom.value = true
  smoothScrollBottom(el)
}

/**
 * 自动跟随底部：仅当用户停留在底部附近时瞬时吸底
 *   - 流式输出逐 chunk 保持贴底，不打断用户上翻阅读。
 */
async function followBottom() {
  if (!nearBottom.value) return
  await jumpToBottom()
}

/**
 * 立即定位到底部（进入/切换会话、发送消息、刷新恢复）
 *   - 不依赖 nearBottom：这些场景应强制贴底。
 */
async function jumpToBottom() {
  nearBottom.value = true
  await nextTick()
  const el = chatBodyRef.value
  if (el) el.scrollTop = el.scrollHeight
}

/**
 * 资源加载完成后校准吸底
 *   - 刷新进入会话时，Markdown 图片 / 字体等异步加载会撑高正文，首次渲染的滚动高度不完整；
 *   - 仅在用户仍停留在底部附近时校准，避免打断上翻阅读。
 */
function pinBottomAfterAssets() {
  const body = chatBodyRef.value
  if (!body) return
  const pin = () => {
    if (nearBottom.value) void jumpToBottom()
  }
  // 再等一帧，确保首屏布局稳定
  requestAnimationFrame(pin)
  body.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', pin, { once: true })
  })
  if (document.readyState !== 'complete') {
    window.addEventListener('load', pin, { once: true })
  }
}

function smoothScrollBottom(el: HTMLElement) {
  const targetTop = el.scrollHeight
  const startTop = el.scrollTop
  const distance = targetTop - startTop
  if (distance <= 0) return
  const duration = 260
  const startTime = performance.now()
  const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)
  function tick(now: number) {
    const progress = Math.min((now - startTime) / duration, 1)
    el.scrollTop = startTop + distance * easeOutCubic(progress)
    if (progress < 1) {
      requestAnimationFrame(tick)
    }
  }
  requestAnimationFrame(tick)
}

// ---------------------- 页面初始化 ----------------------
onMounted(() => {
  init()
})
</script>

<style scoped>
.agent-chat-page {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  width: 100%;
  background: #f5f6fa;
}

.session-panel {
  width: 220px;
  flex-shrink: 0;
  height: 100%;
  background: #fff;
  border-right: 1px solid #e4e7ed;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition:
    width 0.25s ease,
    border-right-color 0.25s ease;

  &.collapsed {
    width: 0;
    border-right-color: transparent;
  }
}

.session-header {
  padding: 14px 16px;
  border-bottom: 1px solid #f0f0f0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.agent-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}

.agent-logo {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  flex-shrink: 0;
}

.agent-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-actions {
  display: flex;
  justify-content: center;
}

.session-actions .new-chat-btn {
  width: 100%;
  font-weight: 500;
  --el-button-bg-color: var(--el-color-primary-light-9);
  --el-button-border-color: transparent;
  --el-button-text-color: var(--el-color-primary-light-3);
  --el-button-hover-bg-color: var(--el-color-primary-light-8);
  --el-button-hover-border-color: transparent;
  --el-button-hover-text-color: var(--el-color-primary-light-3);
  --el-button-active-bg-color: var(--el-color-primary-light-8);
  --el-button-active-border-color: transparent;
  --el-button-active-text-color: var(--el-color-primary-light-3);
}

.session-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
}

.session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  cursor: pointer;
  margin-bottom: 4px;
  color: #606266;

  &:hover {
    background: #f5f7fa;
  }

  &.active {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
  }
}

.session-edit {
  visibility: hidden;
  cursor: pointer;
  flex-shrink: 0;
}

.session-item:hover .session-edit {
  visibility: visible;
}

.session-title-input {
  flex: 1;
}

.session-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

/* 会话运行中：标题前呼吸圆点 */
.session-running {
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-primary);
  animation: session-running-pulse 1.2s infinite ease-in-out;
}

@keyframes session-running-pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}

.session-del {
  visibility: hidden;
  cursor: pointer;
}

.session-item:hover .session-del {
  visibility: visible;
}

.session-footer {
  flex-shrink: 0;
  padding: 14px 16px;
  border-top: 1px solid #f0f0f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.footer-fullscreen {
  width: 14px;
  height: 14px;
  color: #606266;
  cursor: pointer;
  transition: color 0.2s;

  &:hover {
    color: var(--el-color-primary);
  }
}

.chat-panel {
  /* 对话内容列宽：页面变宽时保持最大宽度，页面变窄时随容器收缩 */
  --chat-column-width: 860px;
  /* 底部浮动输入框预留高度：正文底部留白与回到底部按钮共用 */
  --chat-input-reserve: 180px;
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: #fff;
}

.chat-header {
  height: 50px;
  background: #fff;
  border-bottom: 1px solid #e4e7ed;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 20px;
  color: #909399;
  font-size: 13px;
  overflow: hidden;
}

.panel-toggle {
  flex-shrink: 0;
  font-size: 18px;
  color: #606266;
  cursor: pointer;
  transition: color 0.2s;

  &:hover {
    color: var(--el-color-primary);
  }
}

.chat-intro {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: 16px;
}

.visitor-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  color: #606266;
  font-size: 13px;
  outline: none;

  .visitor-icon {
    font-size: 14px;
  }

  .visitor-arrow {
    font-size: 11px;
  }
}

.chat-main {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.chat-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 24px;
  background: #fff;
}

/* 底部输入框为浮层时，预留其高度避免遮挡最后一条消息 */
.chat-body.has-floating-input {
  padding-bottom: var(--chat-input-reserve);
}

/* 回到底部按钮（内容列右侧悬浮，圆胶囊提升点击区域与观感） */
.scroll-to-bottom {
  position: absolute;
  right: max(26px, calc((100% - var(--chat-column-width)) / 2 + 8px));
  bottom: calc(var(--chat-input-reserve) - 24px);
  z-index: 10;
  width: 38px;
  height: 38px;
  border: 1px solid var(--el-border-color);
  border-radius: 50%;
  background: #fff;
  color: var(--el-text-color-regular);
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  transition: all 0.2s;
  animation: scroll-bottom-in 0.25s ease;

  &:hover {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary);
    box-shadow: 0 4px 14px rgba(64, 158, 255, 0.3);
    transform: translateY(-2px);
  }

  &:active {
    transform: translateY(0);
  }
}

@keyframes scroll-bottom-in {
  from {
    opacity: 0;
    transform: translateY(10px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.chat-new {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.chat-new-inner {
  width: 100%;
  max-width: var(--chat-column-width);
  /* 向上挪动：居中基础上通过下边距上移 */
  margin-bottom: 20vh;
}

.chat-new-title {
  text-align: center;
  font-size: 26px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-new-sub {
  text-align: center;
  font-size: 17px;
  color: #909399;
  margin-bottom: 24px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 新建对话参数槽位卡片 */
.chat-new-vars-card {
  background: var(--el-bg-color-overlay, #ffffff);
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 12px;
  padding: 14px 16px;
  margin-bottom: 16px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04);
}

.vars-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary, #303133);
  margin-bottom: 12px;
}

.vars-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.var-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.var-name {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
  font-family: monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 运行中会话参数槽位胶囊栏 */
.chat-vars-bar {
  background: #ffffff;
  border: 1px solid var(--el-border-color-lighter, #e2e8f0);
  border-radius: 10px;
  padding: 6px 12px;
  margin-bottom: 8px;
  transition: all 0.2s ease;
}

.chat-vars-bar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  user-select: none;
  min-height: 24px;
}

.chat-vars-bar-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-regular, #606266);
}

.chat-vars-bar-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  margin: 0 8px;
  flex: 1;
}

.var-pill {
  font-size: 11px;
  font-family: monospace;
  color: var(--el-text-color-secondary, #909399);
  background: var(--el-fill-color-light, #f8fafc);
  border: 1px solid var(--el-border-color-light, #e4e7ed);
  border-radius: 4px;
  padding: 1px 6px;
  white-space: nowrap;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.var-pill-more {
  font-size: 11px;
  color: var(--el-text-color-placeholder, #a8abb2);
}

.vars-arrow {
  font-size: 12px;
  color: var(--el-text-color-placeholder, #a8abb2);
  transition: transform 0.2s ease;
}

.vars-arrow.is-active {
  transform: rotate(180deg);
}

.chat-vars-bar-body {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--el-border-color-lighter, #ebeef5);
}

/* 新建对话输入框：与底部输入框共用卡片样式 */
:deep(.chat-new .el-textarea__inner),
:deep(.chat-input .el-textarea__inner) {
  padding: 4px;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  font-size: 14px;
}

/* 底部输入框：浮层内卡片式输入，宽度与内容列保持一致 */
.chat-input {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 9;
  display: flex;
  justify-content: center;
  padding: 12px 24px 20px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, #fff 32%);
  pointer-events: none;
}

.chat-input-inner {
  width: 100%;
  max-width: var(--chat-column-width);
  padding: 10px 12px 8px;
  background: #f7f8fa;
  border: 1px solid #dcdfe6;
  border-radius: 16px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  pointer-events: auto;
  transition:
    border-color 0.2s,
    background-color 0.2s;

  &:focus-within {
    background: #fff;
    border-color: var(--el-color-primary);
  }
}

.msg-row {
  display: flex;
  /* 内容列整体居中：宽屏保持最大宽度，窄屏随容器收缩 */
  width: 100%;
  max-width: var(--chat-column-width);
  margin: 0 auto 20px;

  &.assistant {
    justify-content: flex-start;
  }

  &.user {
    justify-content: flex-end;
  }

  .msg-body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  /* 模型回复：宽度占满内容列，左对齐 */
  &.assistant .msg-body {
    flex: 1;
    max-width: 100%;
  }

  /* 用户输入：靠右对齐，最宽不超过内容列的 80% */
  &.user .msg-body {
    align-items: flex-end;
    max-width: 80%;
  }

  .msg-bubble {
    max-width: 100%;
    border-radius: 12px;
    font-size: var(--chat-font-base);
    line-height: 1.75;
    word-break: break-word;
    white-space: pre-wrap;
  }

  &.assistant .msg-bubble {
    padding: 0;
    background: transparent;
    color: var(--chat-text);
  }

  &.user .msg-bubble {
    padding: 10px 16px;
    background: #e8f0fe;
    color: var(--chat-text);
  }

  /* 底部操作：默认隐藏，鼠标悬浮展示（时间 + 复制 / 删除 / 编辑） */
  .message-actions {
    margin-top: 4px;
    display: flex;
    align-items: center;
    gap: 10px;
    line-height: 1.4;
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  &.user .message-actions {
    justify-content: flex-end;
  }

  &:hover .message-actions {
    opacity: 1;
  }

  .message-time {
    font-size: var(--chat-font-xs);
    color: var(--chat-text-quaternary);
    user-select: none;
  }

  .message-actions .action {
    font-size: var(--chat-font-base);
    color: var(--chat-text-quaternary);
    cursor: pointer;
    transition: color 0.15s ease;

    &:hover {
      color: var(--el-color-primary);
    }
  }
}

/* 1、RAG 知识库引用卡片 */
.msg-references {
  margin-bottom: 8px;
  border: 1px solid #cce8e3;
  background: #f0fdfa;
  border-radius: 6px;
  overflow: hidden;
  white-space: normal;
}

.msg-references-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  font-size: 12px;
  color: #0d9488;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}

.ref-arrow {
  font-size: 11px;
  transition: transform 0.2s;
  &.open {
    transform: rotate(180deg);
  }
}

.msg-references-body {
  padding: 6px 10px 8px;
  border-top: 1px dashed #bce3dc;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ref-chip-card {
  padding: 6px 8px;
  border-radius: 5px;
  background: #fff;
  border: 1px solid #e2f2ef;
  cursor: pointer;
  transition: border-color 0.2s;
  &:hover {
    border-color: #14b8a6;
  }
}

.ref-chip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: #0f766e;
  margin-bottom: 2px;
}

.ref-chip-score {
  font-size: 11px;
  color: #14b8a6;
}

.ref-chip-Snippet {
  font-size: 12px;
  color: #475569;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 2、助手消息底部全链路可观测栏 */
.msg-trace-footer {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed #ebeef5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: #909399;
  white-space: normal;
}

.trace-metric {
  font-family: monospace;
}

.trace-open-link {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: none;
  border-radius: 4px;
  background: transparent;
  font-size: inherit;
  line-height: inherit;
  color: var(--el-color-primary);
  font-weight: 500;
  cursor: pointer;
  &:hover {
    background: rgba(64, 158, 255, 0.08);
    text-decoration: underline;
  }
}

.input-footer {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;

  .input-tip {
    font-size: 12px;
    color: #909399;
  }
}
</style>
