<!--
  Session（对话管理）
  按业务空间查看访客对话列表（Agent/标题/访客ID 过滤），点击行右侧抽屉查看消息明细与全链路可观测追踪
-->
<template>
  <div class="app-container">
    <div class="content-inner">
      <!-- 搜索栏 -->
      <el-form :model="queryParams" ref="queryRef" :inline="true" label-width="auto" v-show="table.showSearch">
        <el-form-item :label="t('business.session.agent')" prop="agentId">
          <el-select
            v-model="queryParams.agentId"
            :placeholder="t('common.selectPlaceholder')"
            clearable
            filterable
            style="width: 200px"
            @change="handleQuery"
          >
            <el-option v-for="a in agentOptions" :key="a.id" :label="a.name" :value="a.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('business.session.sessionTitle')" prop="title">
          <el-input
            v-model="queryParams.title"
            :placeholder="t('common.inputPlaceholder', [t('business.session.sessionTitle')])"
            clearable
            style="width: 200px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('business.session.visitorId')" prop="visitorId">
          <el-input
            v-model="queryParams.visitorId"
            :placeholder="t('common.inputPlaceholder', [t('business.session.visitorId')])"
            clearable
            style="width: 200px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <!-- 操作按钮 -->
      <el-row :gutter="10" class="mb8">
        <el-col :span="1.5">
          <el-button type="danger" plain icon="Delete" :disabled="table.multiple" @click="removeSession()" v-hasPermi="['session:default']">
            {{ t('common.delete') }}
          </el-button>
        </el-col>
        <RightToolbar v-model:showSearch="table.showSearch" @queryTable="getList" />
      </el-row>

      <!-- 对话列表：仅点击「查看明细」查看，行点击不触发 -->
      <el-table v-loading="table.loading" :data="table.list" @selection-change="syncSelection">
        <el-table-column type="selection" width="45" align="center" />
        <el-table-column :label="t('common.id')" align="center" prop="id" min-width="80" />
        <el-table-column :label="t('business.session.agent')" align="left" prop="agentName" min-width="160" :show-overflow-tooltip="true" />
        <el-table-column :label="t('business.session.sessionTitle')" align="left" prop="title" min-width="220" :show-overflow-tooltip="true" />
        <el-table-column
          :label="t('business.session.visitorId')"
          align="center"
          prop="visitorId"
          min-width="160"
          :show-overflow-tooltip="true"
        />
        <el-table-column :label="t('common.addTime')" align="center" prop="addTime" min-width="180" />
        <el-table-column :label="t('common.updateTime')" align="center" prop="updateTime" min-width="180" />
        <el-table-column :label="t('common.operation')" align="center" min-width="180" class-name="small-padding fixed-width">
          <template #default="scope">
            <el-button link type="primary" icon="View" @click="openDetail(scope.row as SessionDTO)" v-hasPermi="['session:default']">{{
              t('business.session.viewDetail')
            }}</el-button>
            <el-button link type="primary" icon="Delete" @click="removeSession(scope.row as SessionDTO)" v-hasPermi="['session:default']">{{
              t('common.delete')
            }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <!-- 分页 -->
      <Pagination
        v-show="table.total > 0"
        :total="table.total"
        v-model:page="queryParams.pageNum"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </div>

    <!-- 对话明细抽屉 -->
    <el-drawer v-model="drawer.visible" class="session-detail-drawer" :title="t('business.session.detail')" size="960px" append-to-body>
      <div class="session-detail" v-loading="drawer.loading">
        <!-- 元信息卡片：标题 + 访客/时间标签 -->
        <div class="session-detail-meta">
          <div class="meta-head">
            <span class="meta-avatar"
              ><el-icon><ChatLineSquare /></el-icon
            ></span>
            <span class="meta-title" :title="drawer.session.title">{{ drawer.session.title }}</span>
            <el-radio-group v-model="viewMode" size="small" class="meta-mode-switch">
              <el-radio-button value="trace">{{ t('business.session.viewModeTrace') }}</el-radio-button>
              <el-radio-button value="detail">{{ t('business.session.viewModeDetail') }}</el-radio-button>
            </el-radio-group>
          </div>
          <div class="meta-chips">
            <span class="meta-chip">
              <el-icon><User /></el-icon>
              <span class="meta-chip-label">{{ t('business.session.visitorId') }}</span>
              <span class="meta-chip-value">{{ drawer.session.visitorId }}</span>
            </span>
            <span class="meta-chip">
              <el-icon><Clock /></el-icon>
              <span class="meta-chip-label">{{ t('common.addTime') }}</span>
              <span class="meta-chip-value">{{ drawer.session.addTime }}</span>
            </span>
          </div>
        </div>

        <!-- 会话轨迹：消息 → 步骤 → 事件，与聊天过程共用步骤模型 -->
        <div v-if="viewMode === 'trace'" class="session-detail-trace">
          <SessionTrace
            :messages="drawer.messages"
            :session-id="Number(drawer.session.id) || 0"
            :agent-id="drawer.session.agentId"
            :file-link-base="traceFileLinkBase"
          />
        </div>
        <!-- 消息明细与交付产物视图：支持 RAG 引用、工具证据胶囊、交互澄清卡、产物预览及 Trace 抽屉 -->
        <div v-else class="session-detail-msgs">
          <div v-for="(msg, index) in drawer.messageItems" :key="msg.id" class="detail-msg" :class="msg.role">
            <div class="detail-msg-role">{{ msg.role === 'user' ? t('business.chat.roleUser') : t('business.chat.roleAssistant') }}</div>
            <div class="detail-msg-bubble">
              <!-- 1、RAG 知识库引用折叠卡片 -->
              <div
                v-if="msg.role === 'assistant' && msg.extData?.references && msg.extData.references.length > 0"
                class="detail-msg-references"
              >
                <div class="detail-msg-references-toggle" @click="toggleReferences(index)">
                  <el-icon><Collection /></el-icon>
                  <span>{{
                    msg.showReferences
                      ? t('business.chat.hideReferences', [msg.extData.references.length])
                      : t('business.chat.referencesTitle', [msg.extData.references.length])
                  }}</span>
                  <el-icon class="reasoning-arrow" :class="{ open: msg.showReferences }"><ArrowDown /></el-icon>
                </div>
                <div v-if="msg.showReferences" class="detail-msg-references-body">
                  <div
                    v-for="(refItem, rIdx) in msg.extData.references"
                    :key="rIdx"
                    class="detail-ref-item"
                    @click="openTraceDrawer(msg, 'references')"
                  >
                    <div class="detail-ref-head">
                      <span>[{{ rIdx + 1 }}] {{ refItem.kbName }} / {{ refItem.docName }}</span>
                      <span>{{ t('business.chat.refScore', [Number(refItem.score || 0).toFixed(2)]) }}</span>
                    </div>
                    <div class="detail-ref-snippet">{{ refItem.content }}</div>
                  </div>
                </div>
              </div>

              <!-- 2、工具调用证据胶囊列表 -->
              <div
                v-if="msg.role === 'assistant' && msg.extData?.toolTraces && msg.extData.toolTraces.length > 0"
                class="detail-msg-tools"
              >
                <div
                  v-for="tool in msg.extData.toolTraces"
                  :key="tool.callId"
                  class="detail-tool-pill"
                  :class="'status-' + (tool.status || 'SUCCESS').toLowerCase()"
                  @click="openTraceDrawer(msg, 'tools')"
                >
                  <span class="pill-type">{{ tool.toolType }}</span>
                  <span class="pill-name">{{ tool.toolName }}</span>
                  <span v-if="tool.subTasks && tool.subTasks.length > 0" class="pill-targets">
                    ({{ formatSubTaskNames(tool.subTasks) }})
                  </span>
                  <span v-if="tool.status === 'CANCELLED'" class="pill-ms">{{ t('business.chat.subTaskStatusCancelled') }}</span>
                  <span v-else-if="tool.status === 'BLOCKED'" class="pill-ms">{{ t('business.chat.toolBlocked') }}</span>
                  <span class="pill-ms" v-else-if="tool.elapsedMs != null">{{ formatMs(tool.elapsedMs) }}</span>
                </div>
              </div>

              <!-- 3、助手：执行过程（思考 / 工具 / 正文 / 提示）；用户：纯文本 -->
              <MessageTimeline
                v-if="msg.role === 'assistant'"
                :message="msg"
                :file-link-base="traceFileLinkBase"
                :load-events="loadDetailMessageEvents"
              />
              <span v-else class="detail-msg-content">{{ msg.content }}</span>
              <!-- 3.2、对话意图澄清交互卡片（后台历史只读展示，[FEAT-016] HITL P0） -->
              <ChatInteractionCard
                v-if="msg.role === 'assistant' && msg.extData?.interaction"
                :interaction="msg.extData.interaction"
                :interactive="false"
              />
              <!-- 3.5、Agent 交付物产物高亮卡片（[FEAT-005]） -->
              <ArtifactCards
                v-if="msg.role === 'assistant' && msg.extData?.artifacts && msg.extData.artifacts.length > 0"
                :artifacts="msg.extData.artifacts"
                :downloading-id="artifactDownloadingId"
                @preview="(item) => openArtifactPreview(item, msg.id, drawer.session.id)"
                @download="(item) => downloadMsgArtifact(item, msg.id, drawer.session.id)"
              />
              <div class="detail-msg-time">
                <span>{{ msg.addTime }}</span>
                <span class="detail-msg-id">{{ t('business.session.msgId') }}：{{ msg.id }}</span>
                <template v-if="msg.role === 'assistant' && hasTraceMeta(msg)">
                  <span v-if="msg.extData?.runMeta?.modelName" class="detail-trace-tag">
                    {{ msg.extData.runMeta.modelName }}
                  </span>
                  <span v-if="msg.extData?.runMeta?.totalElapsedMs" class="detail-trace-tag">
                    {{ formatMs(msg.extData.runMeta.totalElapsedMs) }}
                  </span>
                  <span v-if="msg.extData?.tokenUsage?.totalTokens" class="detail-trace-tag">
                    Tokens {{ msg.extData.tokenUsage.totalTokens }}
                  </span>
                  <span class="detail-trace-btn" @click="openTraceDrawer(msg, 'waterfall')">
                    <el-icon><DataAnalysis /></el-icon>
                    <span>{{ t('business.chat.viewTrace') }}</span>
                  </span>
                </template>
              </div>
            </div>
          </div>
          <el-empty v-if="!drawer.loading && drawer.messageItems.length === 0" :description="t('common.emptyData')" :image-size="60" />
        </div>
      </div>
      <template #footer>
        <Pagination
          v-show="drawer.total > 0"
          :total="drawer.total"
          v-model:page="drawer.pageNum"
          v-model:limit="drawer.pageSize"
          @pagination="loadMessages"
        />
      </template>
    </el-drawer>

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
defineOptions({ name: 'Session' })
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { Pagination, RightToolbar } from '@/components'
import modal from '@/utils/modal'
import { downloadSessionArtifact, previewSessionArtifact, sessionApi } from '../api'
import { chatApi } from '@/modules/business/chat/api'
import { useArtifactActions } from '@/modules/business/chat/composables/useArtifactActions'
import ArtifactCards from '@/modules/business/chat/components/ArtifactCards.vue'
import ArtifactPreviewDialog from '@/modules/business/chat/components/ArtifactPreviewDialog.vue'
import ChatInteractionCard from '@/modules/business/chat/components/ChatInteractionCard.vue'
import { useAgentOptions } from '@/modules/business/agent/composables/useAgentOptions'
import SessionTrace from '@/modules/business/chat/components/SessionTrace.vue'
import TraceInspectorDrawer from '@/modules/business/chat/components/TraceInspectorDrawer.vue'
import MessageTimeline from '@/modules/business/chat/components/MessageTimeline.vue'
import { buildMessageSteps } from '@/modules/business/chat/utils/turnSteps'
import { parseTimeValue } from '@/modules/business/chat/utils/time'
import { parseSessionMsgExt, type SessionDTO, type SessionMessage, type SessionMsgExt, type SessionQuery, type SubTaskTraceItem } from '../types'
import type { ChatMessage } from '@/modules/business/chat/types'
import type { FormInstance } from 'element-plus'
import type { TableState } from '@/types'

const route = useRoute()

/** 抽屉详情视图切换：步骤轨迹 / 消息明细与产物 */
const viewMode = ref<'trace' | 'detail'>('trace')

/** 对话消息（兼容 MessageTimeline 与全链路可观测扩展字段） */
interface SessionMsgItem extends ChatMessage {
  showReferences?: boolean
  extJson?: string
  extData?: SessionMsgExt
}

/** 会话消息 → 渲染消息（进入明细只加载正文，展开过程时按需异步补载事件，同时解析 extJson 全链路数据） */
function toChatMessage(msg: SessionMessage): SessionMsgItem {
  const running = msg.status === 'running'
  return {
    id: msg.id,
    sessionId: msg.sessionId,
    parentMessageId: msg.parentMessageId,
    role: msg.role,
    status: msg.status,
    content: msg.content,
    attachments: msg.attachments ?? [],
    error: msg.error,
    steps: [],
    addTime: msg.addTime,
    updateTime: msg.updateTime,
    pending: running,
    startedAt: parseTimeValue(msg.startedAt ?? msg.addTime),
    endedAt: running ? undefined : parseTimeValue(msg.endedAt ?? msg.updateTime),
    extJson: msg.extJson,
    showReferences: false,
    extData: parseSessionMsgExt(msg.extJson),
    record: msg,
    processLoaded: false,
    processLoading: false
  }
}

/** 按消息异步加载执行事件：展开会话过程时调用，只补载该条消息的步骤数据 */
async function loadDetailMessageEvents(msg: ChatMessage): Promise<void> {
  const sessionId = msg.sessionId ?? Number(drawer.value.session.id)
  if (!sessionId || msg.id == null || msg.processLoaded || msg.processLoading) return
  const list = drawer.value.messageItems
  msg.processLoading = true
  try {
    const res = await sessionApi.msgEvents(sessionId, msg.id, drawer.value.session.agentId)
    /* 请求期间已切换会话或翻页：丢弃旧消息结果，避免串写 */
    if (drawer.value.messageItems !== list || !msg.record) return
    msg.steps = buildMessageSteps(msg.record, res.data ?? [])
    msg.processLoaded = true
  } catch (e) {
    if (drawer.value.messageItems === list) {
      modal.msgError(t('business.chat.loadProcessFailed', [(e as Error).message]))
    }
  } finally {
    if (drawer.value.messageItems === list) {
      msg.processLoading = false
    }
  }
}
// ---------------------- 响应式数据 ----------------------

const queryRef = ref<FormInstance>() /* 搜索栏表单 */

/** 指定 Agent 时按 Agent 过滤（从 Agent 列表跳转携带），未指定为 undefined（下拉显示占位符） */
const agentId = ref(Number(route.query.agentId) || 0)

const queryParams = ref<SessionQuery>({
  pageNum: 1,
  pageSize: 10,
  agentId: agentId.value > 0 ? agentId.value : undefined,
  title: undefined,
  visitorId: undefined
})

/** Agent 下拉选项（空间内全部 Agent，与长期记忆页共用同一取数逻辑） */
const { agentOptions, loadAgentOptions } = useAgentOptions()

const table = ref<TableState<SessionDTO>>({ list: [], total: 0, loading: true, showSearch: true, ids: [], multiple: true })

/** 工作区文件地址前缀：会话明细中的文件卡片与聊天区共用同一挂载地址 */
const traceFileLinkBase = computed(() => {
  const { agentUuid, visitorId } = drawer.value.session
  if (!agentUuid || !visitorId) return ''
  return chatApi.workspaceFileBase(agentUuid, visitorId)
})

const drawer = ref<{
  visible: boolean
  loading: boolean
  session: Partial<SessionDTO>
  messages: SessionMessage[]
  messageItems: SessionMsgItem[]
  total: number
  pageNum: number
  pageSize: number
}>({ visible: false, loading: false, session: {}, messages: [], messageItems: [], total: 0, pageNum: 1, pageSize: 10 })

/** 交付物产物在线预览与下载操作（[FEAT-005]） */
const {
  previewDialog: artifactPreviewDialog,
  downloadingId: artifactDownloadingId,
  openPreview: openArtifactPreview,
  downloadArtifact: downloadMsgArtifact
} = useArtifactActions({
  preview: (msgId, artifactId, sId) => previewSessionArtifact(sId ?? drawer.value.session.id ?? 0, msgId, artifactId),
  download: (msgId, artifactId, sId) => downloadSessionArtifact(sId ?? drawer.value.session.id ?? 0, msgId, artifactId)
})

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

// ---------------------- 分页检索 ----------------------
function getList() {
  table.value.loading = true
  sessionApi
    .pageList(queryParams.value)
    .then((response) => {
      table.value.list = response.data.data
      table.value.total = response.data.total
    })
    .catch(() => {
      // 错误已由请求层提示，继续走到 finally 复位 loading
    })
    .finally(() => {
      table.value.loading = false
    })
}

function handleQuery() {
  queryParams.value.pageNum = 1
  getList()
}

function resetQuery() {
  queryRef.value?.resetFields()
  handleQuery()
}

// ---------------------- 数据操作（增删改） ----------------------

function syncSelection(selection: SessionDTO[]) {
  table.value.ids = selection.map((item) => item.id as number)
  table.value.multiple = !selection.length
}

/** 删除会话：单条或批量，后端连带删除消息与执行事件 */
function removeSession(row?: SessionDTO) {
  const ids = row ? (row.id != null ? [row.id] : []) : table.value.ids
  if (ids.length === 0) return
  const confirmText = row
    ? t('business.session.confirmDelete', [row.title || String(row.id)])
    : t('business.session.confirmBatchDelete', [ids.length])
  modal
    .confirm(confirmText)
    .then(() => sessionApi.delete(ids))
    .then(() => {
      if (drawer.value.visible && drawer.value.session.id != null && ids.includes(drawer.value.session.id)) {
        drawer.value.visible = false
      }
      if (table.value.list.length === ids.length && queryParams.value.pageNum > 1) {
        queryParams.value.pageNum -= 1
      }
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
    })
    .catch(() => {})
}

/** 打开对话明细抽屉：重置分页并加载消息 */
function openDetail(row: SessionDTO) {
  drawer.value.session = row
  drawer.value.messages = []
  drawer.value.messageItems = []
  drawer.value.total = 0
  drawer.value.pageNum = 1
  drawer.value.visible = true
  if (row.id == null) return
  loadMessages()
}

/** 加载当前分页的对话消息（按时间正序，从早到晚） */
function loadMessages() {
  if (drawer.value.session.id == null) return
  drawer.value.loading = true
  sessionApi
    .msgList({
      sessionId: drawer.value.session.id,
      agentId: queryParams.value.agentId,
      pageNum: drawer.value.pageNum,
      pageSize: drawer.value.pageSize
    })
    .then((response) => {
      drawer.value.messages = response.data.data
      drawer.value.messageItems = response.data.data.map(toChatMessage)
      drawer.value.total = response.data.total
    })
    .finally(() => {
      drawer.value.loading = false
    })
}

/** 展开/收起 RAG 引用来源 */
function toggleReferences(index: number) {
  const msg = drawer.value.messageItems[index]
  if (msg) msg.showReferences = !msg.showReferences
}

function hasTraceMeta(msg: SessionMsgItem): boolean {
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

function openTraceDrawer(msg: SessionMsgItem, tab: 'waterfall' | 'tools' | 'references' | 'logs' = 'waterfall') {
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

/** 提炼 SubAgent 并行委派的专家名称列表 */
function formatSubTaskNames(subTasks?: SubTaskTraceItem[]): string {
  if (!subTasks || subTasks.length === 0) return ''
  const seen = new Set<string>()
  const names: string[] = []
  for (const sub of subTasks) {
    const name = sub.roleName?.trim()
    if (name && !seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  return names.join(' / ')
}

// ---------------------- 页面初始化 ----------------------
loadAgentOptions()
getList()
</script>

<style scoped>
/* 抽屉标题与对话摘要之间：加分隔横线并收紧间距（抽屉挂到 body，需 :global 命中） */
:global(.session-detail-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

:global(.session-detail-drawer .el-drawer__body) {
  padding-top: 14px;
}

/* 对话明细：元信息（无背景，底部横线与消息区隔开） */
.session-detail-meta {
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.meta-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.meta-avatar {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  color: #fff;
  background: var(--el-color-primary);
}

.meta-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  background: transparent;
  border: 1px solid var(--el-border-color-lighter);
  font-size: 12px;
  color: var(--el-text-color-regular);
  line-height: 20px;
}

.meta-chip .el-icon {
  color: var(--el-color-primary);
  font-size: 13px;
}

.meta-chip-label {
  color: var(--el-text-color-secondary);
}

.meta-chip-value {
  color: var(--el-text-color-primary);
  word-break: break-all;
}

/* 会话轨迹：占满抽屉正文剩余高度 */
.session-detail {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* 窄屏（手机）允许横向拖动查看完整轨迹：底部常驻横向滚动条 */
.session-detail-trace {
  flex: 1;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 6px;
}

.session-detail-trace::-webkit-scrollbar {
  height: 8px;
}

.session-detail-trace::-webkit-scrollbar-thumb {
  background: var(--el-border-color);
  border-radius: 4px;
}

.meta-mode-switch {
  margin-left: auto;
  flex-shrink: 0;
}

.session-detail-msgs {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 4px;
}

.detail-msg.user .detail-msg-bubble {
  background: var(--el-color-primary-light-9);
}

.detail-msg-content {
  display: block;
}

.detail-msg.user .detail-msg-content {
  white-space: pre-wrap;
}

.detail-msg.assistant .detail-msg-content {
  white-space: normal;
}

.detail-msg-time {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--el-border-color-extra-light);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: var(--el-text-color-placeholder);
}

.detail-msg-id {
  margin-left: 2px;
}

.detail-trace-tag {
  font-family: monospace;
  color: var(--el-text-color-secondary);
}

.detail-trace-btn {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--el-color-primary);
  font-weight: 500;
  cursor: pointer;
  &:hover {
    text-decoration: underline;
  }
}

/* RAG 引用折叠区 */
.detail-msg-references {
  margin-bottom: 8px;
  border: 1px solid #cce8e3;
  background: #f0fdfa;
  border-radius: 6px;
  overflow: hidden;
}

.detail-msg-references-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  color: #0d9488;
  cursor: pointer;
  user-select: none;
}

.detail-msg-references-body {
  padding: 6px 10px 8px;
  border-top: 1px dashed #bce3dc;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.detail-ref-item {
  padding: 6px 8px;
  border-radius: 5px;
  background: #fff;
  border: 1px solid #e2f2ef;
  cursor: pointer;
  &:hover {
    border-color: #14b8a6;
  }
}

.detail-ref-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: #0f766e;
  margin-bottom: 2px;
}

.detail-ref-snippet {
  font-size: 12px;
  color: #475569;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 工具调用胶囊 */
.detail-msg-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.detail-tool-pill {
  display: inline-flex;
  flex-wrap: wrap;
  max-width: 100%;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid #ddd6fe;
  background: #f5f3ff;
  color: #5b21b6;
  &:hover {
    border-color: #8b5cf6;
  }
}

.detail-tool-pill.status-error {
  border-color: #fecaca;
  background: #fef2f2;
  color: #dc2626;
}

.detail-tool-pill.status-blocked {
  border-color: #fed7aa;
  background: #fff7ed;
  color: #c2410c;
}

.detail-tool-pill.status-cancelled {
  border-color: var(--el-border-color);
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}

.pill-type {
  font-size: 10px;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(139, 92, 246, 0.14);
}

.pill-name {
  font-weight: 600;
}

.pill-targets {
  font-size: 11.5px;
  font-weight: 500;
  opacity: 0.9;
}

.pill-ms {
  font-size: 11px;
  opacity: 0.85;
}

/* 抽屉固定宽度在手机端不超出视口 */
:global(.session-detail-drawer) {
  max-width: 100vw;
}

</style>
