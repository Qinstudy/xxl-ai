<!--
  对话意图澄清交互卡片（[FEAT-016] HITL P0）
  支持：1~5 题单选即提交、多选勾选汇总与开放补充输入；提交后或历史消息非末条自动只读锁定防幽灵卡片
-->
<template>
  <div class="interaction-card" :class="{ 'is-locked': isLocked }">
    <div class="interaction-card-header">
      <div class="interaction-title">
        <el-icon class="title-icon"><ChatDotRound /></el-icon>
        <span>{{ t('business.chat.interactionTitle') }}</span>
      </div>
      <el-tag v-if="isLocked" size="small" type="info" effect="plain">
        {{ t('business.chat.interactionLocked') }}
      </el-tag>
      <span v-else class="interaction-hint">{{ t('business.chat.interactionHint') }}</span>
    </div>

    <div class="interaction-questions">
      <div v-for="(q, idx) in interaction.questions" :key="q.questionId || idx" class="interaction-question">
        <div class="question-title">
          <span class="question-index">{{ idx + 1 }}.</span>
          <span class="question-text">{{ q.question }}</span>
          <el-tag size="small" type="primary" effect="plain" class="question-mode-tag">
            {{ q.multiSelect ? t('business.chat.interactionMultiSelect') : t('business.chat.interactionSingleSelect') }}
          </el-tag>
        </div>

        <div v-if="q.options && q.options.length > 0" class="question-options">
          <button
            v-for="opt in q.options"
            :key="opt"
            type="button"
            class="option-chip"
            :class="{ selected: isOptionSelected(q, idx, opt) }"
            :disabled="isLocked"
            @click="handleOptionClick(q, idx, opt)"
          >
            {{ opt }}
          </button>
        </div>

        <div v-if="q.allowOther !== false || !q.options || q.options.length === 0" class="question-other">
          <el-input
            v-model="otherMap[questionKey(q, idx)]"
            size="small"
            :disabled="isLocked"
            :placeholder="t('business.chat.interactionOtherPlaceholder')"
            clearable
            @keydown.enter.exact.prevent="submitAnswer"
          />
        </div>
      </div>
    </div>

    <div v-if="!isLocked && (!isSingleQuickMode || hasOtherInput)" class="interaction-footer">
      <el-button type="primary" size="small" :disabled="!canSubmit" @click="submitAnswer">
        {{ t('business.chat.interactionSubmit') }}
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { t } from '@/i18n'
import type { InteractionPayload, InteractionQuestion } from '@/modules/business/session/types'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  interaction: InteractionPayload
  interactive: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'submit', answerText: string): void
}>()

/* --------------------------------- ref data --------------------------------- */
const selectedMap = ref<Record<string, string[]>>({}) /* 各题目已选选项映射 */
const otherMap = ref<Record<string, string>>({})       /* 各题目自由补充输入映射 */
const submitted = ref(false)                           /* 本地防重复提交锁定标记 */

const isLocked = computed(
  () => !props.interactive || !!props.disabled || submitted.value || props.interaction.status !== 'PENDING'
)

const isSingleQuickMode = computed(() => {
  const qs = props.interaction?.questions || []
  return qs.length === 1 && !qs[0].multiSelect
})

const hasOtherInput = computed(() =>
  (props.interaction?.questions || []).some((q, idx) => Boolean(otherMap.value[questionKey(q, idx)]?.trim()))
)

const canSubmit = computed(() =>
  (props.interaction?.questions || []).some((q, idx) => {
    const key = questionKey(q, idx)
    const selected = selectedMap.value[key] || []
    const other = otherMap.value[key]?.trim() || ''
    return selected.length > 0 || other.length > 0
  })
)

/* --------------------------------- fun --------------------------------- */
watch(
  () => props.interaction?.questions,
  () => {
    selectedMap.value = {}
    otherMap.value = {}
    submitted.value = false
  }
)

function questionKey(q: InteractionQuestion, idx: number): string {
  return q.questionId || `q_${idx}`
}

function isOptionSelected(q: InteractionQuestion, idx: number, option: string): boolean {
  const list = selectedMap.value[questionKey(q, idx)] || []
  return list.includes(option)
}

function handleOptionClick(q: InteractionQuestion, idx: number, option: string) {
  if (isLocked.value) return
  const key = questionKey(q, idx)
  const current = [...(selectedMap.value[key] || [])]
  if (q.multiSelect) {
    const existIdx = current.indexOf(option)
    if (existIdx >= 0) {
      current.splice(existIdx, 1)
    } else {
      current.push(option)
    }
    selectedMap.value = { ...selectedMap.value, [key]: current }
    return
  }

  selectedMap.value = { ...selectedMap.value, [key]: [option] }
  // 单题单选且未填补充文本时，点击即直接提交并进入下一轮对话
  if (isSingleQuickMode.value && !otherMap.value[key]?.trim()) {
    submitAnswer()
  }
}

function submitAnswer() {
  if (isLocked.value || !canSubmit.value) return
  const lines: string[] = []
  const questions = props.interaction?.questions || []
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    const key = questionKey(q, i)
    const parts: string[] = [...(selectedMap.value[key] || [])]
    const other = otherMap.value[key]?.trim()
    if (other) {
      parts.push(other)
    }
    if (parts.length > 0) {
      lines.push(`${q.question}：${parts.join('、')}`)
    }
  }
  if (lines.length === 0) return
  submitted.value = true
  emit('submit', lines.join('\n'))
}
</script>

<style scoped lang="scss">
.interaction-card {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid #bfdbfe;
  background: linear-gradient(180deg, #f8fbff 0%, #f1f6ff 100%);
  transition: opacity 0.2s, border-color 0.2s;
}

.interaction-card.is-locked {
  border-color: var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
  opacity: 0.82;
}

.interaction-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.interaction-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #1d4ed8;
}

.interaction-card.is-locked .interaction-title {
  color: var(--el-text-color-regular);
}

.title-icon {
  font-size: 15px;
}

.interaction-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.interaction-questions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.interaction-question {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.question-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.question-index {
  font-weight: 700;
  color: #2563eb;
}

.question-mode-tag {
  font-size: 11px;
}

.question-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.option-chip {
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: var(--el-text-color-primary);
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.16s ease;
}

.option-chip:hover:not(:disabled) {
  border-color: #3b82f6;
  color: #1d4ed8;
  background: #eff6ff;
}

.option-chip.selected {
  border-color: #2563eb;
  background: #2563eb;
  color: #ffffff;
}

.option-chip:disabled {
  cursor: not-allowed;
}

.question-other {
  margin-top: 2px;
}

.interaction-footer {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}
</style>
