<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, watch } from 'vue'
import AppIcon from '@/components/ai/AppIcon.vue'
import type { AgentInteraction, AskUserAnswer, AskUserQuestion } from '@/features/agent/chat/model'
import { loadInteractionDraft, saveInteractionDraft, type AskUserQuestionDraft } from '@/features/agent/chat/interactionDrafts'

const MAX_CUSTOM_BYTES = 2000 // 单题自定义输入的 UTF-8 字节上限，与后端校验一致。

const props = defineProps<{
  chatId: string // 所属会话 ID，用于隔离本地草稿。
  interaction: AgentInteraction // 待回答的完整提问载荷。
  submitting?: boolean // 提交、跳过或取消请求进行中时锁定卡片交互。
}>()

const emit = defineEmits<{
  submit: [answers: AskUserAnswer[]] // 一次性提交全部题目的回答与单题跳过标记。
  skipAll: [] // 跳过本次全部提问并触发模型按默认继续。
  cancel: [] // 取消本次提问并解锁普通聊天框。
}>()

const currentIndex = shallowRef(0) // 当前正在查看或填写的题目索引。
const answers = reactive<Record<string, AskUserQuestionDraft>>({}) // 按问题 ID 维护的逐题作答草稿。
const feedback = shallowRef('') // 校验不通过时的行内提示文案。
let autoAdvanceTimer: ReturnType<typeof setTimeout> | undefined // 单选点选后的短暂自动切题定时器。

const total = computed(() => props.interaction.questions.length)
const currentQuestion = computed<AskUserQuestion | undefined>(() => props.interaction.questions[currentIndex.value])
const isFirst = computed(() => currentIndex.value <= 0)
const isLast = computed(() => currentIndex.value >= total.value - 1)
const encoder = new TextEncoder()

/** 清除挂起的单选自动切题定时器，防止手动切题或连续点击引发竞态跳题。 */
function cancelAutoAdvance(): void {
  if (autoAdvanceTimer !== undefined) {
    clearTimeout(autoAdvanceTimer)
    autoAdvanceTimer = undefined
  }
}

/** 计算字符串 UTF-8 字节长度，用于自定义输入上限提示。 */
function utf8Bytes(text: string): number {
  return encoder.encode(text).byteLength
}

/** 构造一道题目的初始空草稿。 */
function emptyDraft(): AskUserQuestionDraft {
  return { skipped: false, selectedValues: [], customText: '', useCustom: false }
}

/** 获取指定题目的响应式草稿对象。 */
function draftOf(questionId: string): AskUserQuestionDraft {
  if (!answers[questionId]) answers[questionId] = emptyDraft()
  return answers[questionId]
}

/** 将当前答题状态同步持久化到 localStorage。 */
function persistDraft(): void {
  const snapshot: Record<string, AskUserQuestionDraft> = {}
  for (const q of props.interaction.questions) {
    const item = draftOf(q.id)
    snapshot[q.id] = {
      skipped: item.skipped,
      selectedValues: [...item.selectedValues],
      customText: item.customText,
      useCustom: item.useCustom
    }
  }
  saveInteractionDraft(props.chatId, props.interaction.interaction_id, {
    currentIndex: currentIndex.value,
    answers: snapshot,
    updatedAt: Date.now()
  })
}

/** 切换到新交互时初始化草稿并从 localStorage 恢复未提交进度。 */
function hydrateDraft(): void {
  cancelAutoAdvance()
  feedback.value = ''
  for (const key of Object.keys(answers)) delete answers[key]
  const saved = loadInteractionDraft(props.chatId, props.interaction.interaction_id)
  for (const q of props.interaction.questions) {
    const restored = saved?.answers?.[q.id]
    answers[q.id] = restored
      ? {
          skipped: !!restored.skipped,
          selectedValues: Array.isArray(restored.selectedValues) ? restored.selectedValues.filter(v => typeof v === 'string') : [],
          customText: typeof restored.customText === 'string' ? restored.customText : '',
          useCustom: !!restored.useCustom
        }
      : emptyDraft()
  }
  const idx = saved?.currentIndex ?? 0
  currentIndex.value = Math.min(Math.max(0, idx), Math.max(0, props.interaction.questions.length - 1))
}

/** 判断某道题当前处于“已答 / 已跳过 / 未答”哪种状态。 */
function questionState(question: AskUserQuestion): 'answered' | 'skipped' | 'empty' {
  const item = draftOf(question.id)
  if (item.skipped) return 'skipped'
  const hasCustom = item.customText.trim().length > 0
  if (question.type === 'free_text') return hasCustom ? 'answered' : 'empty'
  if (question.type === 'single_select') return item.selectedValues.length === 1 || (item.useCustom && hasCustom) ? 'answered' : 'empty'
  return item.selectedValues.length > 0 || hasCustom ? 'answered' : 'empty'
}

const currentDraft = computed(() => currentQuestion.value ? draftOf(currentQuestion.value.id) : emptyDraft())
const currentCustomBytes = computed(() => utf8Bytes(currentDraft.value.customText))
const allReady = computed(() => props.interaction.questions.every(q => questionState(q) !== 'empty'))

/** 跳转到指定题号并取消挂起的自动切题。 */
function goTo(index: number): void {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  currentIndex.value = Math.min(Math.max(0, index), total.value - 1)
  persistDraft()
}

/** 切换至上一题。 */
function prev(): void {
  if (!isFirst.value) goTo(currentIndex.value - 1)
}

/** 切换至下一题。 */
function next(): void {
  if (!isLast.value) goTo(currentIndex.value + 1)
}

/** 单选题点击预设选项：清空自定义输入，非末题给予 150ms 高亮反馈后自动切至下一题。 */
function pickSingleOption(question: AskUserQuestion, value: string): void {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const item = draftOf(question.id)
  item.skipped = false
  item.useCustom = false
  item.customText = ''
  item.selectedValues = [value]
  persistDraft()
  if (!isLast.value) {
    const targetIndex = currentIndex.value + 1
    autoAdvanceTimer = setTimeout(() => {
      autoAdvanceTimer = undefined
      if (currentIndex.value === targetIndex - 1 && !props.submitting) {
        currentIndex.value = targetIndex
        persistDraft()
      }
    }, 150)
  }
}

/** 单选题选择“其他 / 自定义输入”：互斥清空预设选中并展开输入框。 */
async function enableSingleCustom(question: AskUserQuestion): Promise<void> {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const item = draftOf(question.id)
  item.skipped = false
  item.selectedValues = []
  item.useCustom = true
  persistDraft()
  await nextTick()
  const el = document.getElementById(`ask-custom-${question.id}`)
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.focus()
}

/** 多选题勾选或取消预设选项，不自动切题。 */
function toggleMultiOption(question: AskUserQuestion, value: string): void {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const item = draftOf(question.id)
  item.skipped = false
  const exists = item.selectedValues.includes(value)
  item.selectedValues = exists
    ? item.selectedValues.filter(v => v !== value)
    : [...item.selectedValues, value]
  persistDraft()
}

/** 更新自定义输入或自由文本内容并即时持久化草稿。 */
function updateCustomText(question: AskUserQuestion, value: string): void {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const item = draftOf(question.id)
  item.skipped = false
  item.customText = value
  if (question.type === 'single_select') {
    item.useCustom = true
    item.selectedValues = []
  }
  persistDraft()
}

/** 跳过当前题目并推进至下一题（末题停留在当前位置）。 */
function skipCurrentQuestion(): void {
  const question = currentQuestion.value
  if (!question || props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const item = draftOf(question.id)
  item.skipped = true
  item.selectedValues = []
  item.customText = ''
  item.useCustom = false
  if (!isLast.value) currentIndex.value += 1
  persistDraft()
}

/** 校验全部题目并一次性提交回答给父组件。 */
function handleSubmit(): void {
  if (props.submitting) return
  cancelAutoAdvance()
  feedback.value = ''
  const payload: AskUserAnswer[] = []
  for (let i = 0; i < props.interaction.questions.length; i++) {
    const question = props.interaction.questions[i]
    const item = draftOf(question.id)
    if (questionState(question) === 'empty') {
      currentIndex.value = i
      feedback.value = '请先作答或点击「跳过此题」'
      persistDraft()
      return
    }
    if (!item.skipped && utf8Bytes(item.customText.trim()) > MAX_CUSTOM_BYTES) {
      currentIndex.value = i
      feedback.value = `自定义回答不能超过 ${MAX_CUSTOM_BYTES} 字节`
      persistDraft()
      return
    }
    if (item.skipped) {
      payload.push({ question_id: question.id, skipped: true })
    } else if (question.type === 'single_select') {
      const custom = item.useCustom ? item.customText.trim() : ''
      payload.push({
        question_id: question.id,
        skipped: false,
        selected_values: custom ? undefined : [...item.selectedValues],
        custom_text: custom || undefined
      })
    } else if (question.type === 'multi_select') {
      const custom = item.customText.trim()
      payload.push({
        question_id: question.id,
        skipped: false,
        selected_values: item.selectedValues.length ? [...item.selectedValues] : undefined,
        custom_text: custom || undefined
      })
    } else {
      payload.push({
        question_id: question.id,
        skipped: false,
        custom_text: item.customText.trim()
      })
    }
  }
  emit('submit', payload)
}

/** 文本输入框快捷键：Ctrl/Cmd + Enter 推进下一题或提交。 */
function handleTextareaKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
    event.preventDefault()
    if (isLast.value) handleSubmit()
    else next()
  }
}

/** 卡片快捷键：焦点不在输入控件且未按修饰键时，支持数字键 1~6 快捷选选项、左右方向键切题。 */
function handlePanelKeydown(event: KeyboardEvent): void {
  if (props.submitting || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prev()
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    next()
    return
  }
  const question = currentQuestion.value
  if (!question || !question.options?.length) return
  const num = Number(event.key)
  if (Number.isInteger(num) && num >= 1 && num <= question.options.length) {
    event.preventDefault()
    const option = question.options[num - 1]
    if (question.type === 'single_select') pickSingleOption(question, option.value)
    else if (question.type === 'multi_select') toggleMultiOption(question, option.value)
  }
}

watch(() => `${props.chatId}:${props.interaction.interaction_id}`, hydrateDraft, { immediate: true })
onMounted(() => { window.addEventListener('keydown', handlePanelKeydown) })
onBeforeUnmount(() => {
  cancelAutoAdvance()
  window.removeEventListener('keydown', handlePanelKeydown)
})
</script>

<template>
  <section class="ask-panel-wrap" role="region" aria-label="智能体提问确认面板">
    <div class="ask-panel-card">
      <header class="ask-panel-header">
        <div class="ask-panel-title-row">
          <span class="ask-panel-badge">待确认</span>
          <h2 class="ask-panel-title">{{ interaction.title || '需要您的确认' }}</h2>
        </div>
        <div class="ask-panel-progress" aria-live="polite">
          <span class="progress-text">第 {{ currentIndex + 1 }} / {{ total }} 题</span>
          <div v-if="total > 1" class="step-dots" role="tablist" aria-label="题目导航">
            <button
              v-for="(q, index) in interaction.questions" :key="q.id"
              type="button" role="tab" class="step-dot"
              :class="[`is-${questionState(q)}`, { 'is-active': index === currentIndex }]"
              :aria-selected="index === currentIndex"
              :aria-label="`第 ${index + 1} 题`"
              :disabled="submitting"
              @click="goTo(index)"
            >
              {{ index + 1 }}
            </button>
          </div>
        </div>
      </header>

      <div v-if="currentQuestion" class="ask-question-body">
        <div class="question-head">
          <p class="question-text">
            {{ currentQuestion.question }}
            <span class="question-type-tag">
              {{ currentQuestion.type === 'single_select' ? '单选' : currentQuestion.type === 'multi_select' ? '多选' : '文本' }}
            </span>
            <span v-if="currentDraft.skipped" class="question-skipped-tag">已跳过</span>
          </p>
          <p v-if="currentQuestion.context" class="question-context">{{ currentQuestion.context }}</p>
        </div>

        <!-- 单选题预设选项 + 自定义输入 -->
        <div v-if="currentQuestion.type === 'single_select'" class="option-list" role="radiogroup" :aria-label="currentQuestion.question">
          <button
            v-for="(opt, idx) in currentQuestion.options" :key="opt.value"
            type="button" role="radio" class="option-item"
            :class="{ 'is-selected': !currentDraft.skipped && !currentDraft.useCustom && currentDraft.selectedValues.includes(opt.value) }"
            :aria-checked="!currentDraft.skipped && !currentDraft.useCustom && currentDraft.selectedValues.includes(opt.value)"
            :disabled="submitting"
            @click="pickSingleOption(currentQuestion, opt.value)"
          >
            <span class="option-index">{{ idx + 1 }}</span>
            <span class="option-main">
              <span class="option-label-row">
                <span class="option-label">{{ opt.label }}</span>
                <span v-if="opt.recommended" class="option-rec">推荐</span>
              </span>
              <span v-if="opt.description" class="option-desc">{{ opt.description }}</span>
            </span>
            <AppIcon
              v-if="!currentDraft.skipped && !currentDraft.useCustom && currentDraft.selectedValues.includes(opt.value)"
              name="check" :size="16" class="option-check"
            />
          </button>

          <div class="custom-option-box" :class="{ 'is-selected': !currentDraft.skipped && currentDraft.useCustom }">
            <button
              type="button" role="radio" class="custom-option-trigger"
              :aria-checked="!currentDraft.skipped && currentDraft.useCustom"
              :disabled="submitting"
              @click="enableSingleCustom(currentQuestion)"
            >
              <span class="option-index">✎</span>
              <span class="option-label">其他 / 自定义输入</span>
            </button>
            <div v-if="currentDraft.useCustom" class="custom-input-area">
              <textarea
                :id="`ask-custom-${currentQuestion.id}`"
                class="ask-textarea"
                rows="2"
                :disabled="submitting"
                :value="currentDraft.customText"
                :placeholder="currentQuestion.custom_placeholder || '请输入您的自定义回答…'"
                @input="updateCustomText(currentQuestion, ($event.target as HTMLTextAreaElement).value)"
                @keydown="handleTextareaKeydown"
              />
              <span class="custom-byte-hint" :class="{ 'is-over': currentCustomBytes > MAX_CUSTOM_BYTES }">
                {{ currentCustomBytes }} / {{ MAX_CUSTOM_BYTES }} 字节
              </span>
            </div>
          </div>
        </div>

        <!-- 多选题预设选项 + 补充自定义输入 -->
        <div v-else-if="currentQuestion.type === 'multi_select'" class="option-list" role="group" :aria-label="currentQuestion.question">
          <button
            v-for="(opt, idx) in currentQuestion.options" :key="opt.value"
            type="button" role="checkbox" class="option-item"
            :class="{ 'is-selected': !currentDraft.skipped && currentDraft.selectedValues.includes(opt.value) }"
            :aria-checked="!currentDraft.skipped && currentDraft.selectedValues.includes(opt.value)"
            :disabled="submitting"
            @click="toggleMultiOption(currentQuestion, opt.value)"
          >
            <span class="option-index">{{ idx + 1 }}</span>
            <span class="option-main">
              <span class="option-label-row">
                <span class="option-label">{{ opt.label }}</span>
                <span v-if="opt.recommended" class="option-rec">推荐</span>
              </span>
              <span v-if="opt.description" class="option-desc">{{ opt.description }}</span>
            </span>
            <AppIcon
              v-if="!currentDraft.skipped && currentDraft.selectedValues.includes(opt.value)"
              name="check" :size="16" class="option-check"
            />
          </button>

          <div class="custom-input-area multi-custom-area">
            <label :for="`ask-custom-${currentQuestion.id}`" class="custom-input-label">其他补充说明（可选）</label>
            <textarea
              :id="`ask-custom-${currentQuestion.id}`"
              class="ask-textarea"
              rows="2"
              :disabled="submitting"
              :value="currentDraft.customText"
              :placeholder="currentQuestion.custom_placeholder || '可额外输入其他需求或补充说明…'"
              @input="updateCustomText(currentQuestion, ($event.target as HTMLTextAreaElement).value)"
              @keydown="handleTextareaKeydown"
            />
            <span class="custom-byte-hint" :class="{ 'is-over': currentCustomBytes > MAX_CUSTOM_BYTES }">
              {{ currentCustomBytes }} / {{ MAX_CUSTOM_BYTES }} 字节
            </span>
          </div>
        </div>

        <!-- 自由文本题 -->
        <div v-else class="custom-input-area">
          <textarea
            :id="`ask-custom-${currentQuestion.id}`"
            class="ask-textarea"
            rows="3"
            :disabled="submitting"
            :value="currentDraft.customText"
            :placeholder="currentQuestion.custom_placeholder || '请输入您的回答…'"
            @input="updateCustomText(currentQuestion, ($event.target as HTMLTextAreaElement).value)"
            @keydown="handleTextareaKeydown"
          />
          <span class="custom-byte-hint" :class="{ 'is-over': currentCustomBytes > MAX_CUSTOM_BYTES }">
            Ctrl / ⌘ + Enter 推进 · {{ currentCustomBytes }} / {{ MAX_CUSTOM_BYTES }} 字节
          </span>
        </div>

        <p v-if="feedback" class="ask-feedback" role="alert">{{ feedback }}</p>
      </div>

      <footer class="ask-panel-footer">
        <div class="footer-left">
          <button type="button" class="link-action" :disabled="submitting" @click="skipCurrentQuestion">跳过此题</button>
          <button type="button" class="link-action" :disabled="submitting" @click="emit('skipAll')">跳过全部</button>
          <button type="button" class="link-action is-danger" :disabled="submitting" @click="emit('cancel')">取消提问</button>
        </div>
        <div class="footer-right">
          <a-button v-if="total > 1" size="small" :disabled="isFirst || submitting" @click="prev">上一题</a-button>
          <a-button v-if="!isLast" size="small" type="primary" ghost :disabled="submitting" @click="next">下一题</a-button>
          <a-button
            v-else size="small" type="primary"
            :loading="submitting"
            :class="{ 'is-ready': allReady }"
            @click="handleSubmit"
          >
            提交回答
          </a-button>
        </div>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.ask-panel-wrap {
  padding: 12px max(20px, calc((100% - 800px) / 2)) 16px;
  border-top: 1px solid var(--agent-border);
  background: var(--agent-canvas);
}
.ask-panel-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  border: 1px solid var(--agent-primary);
  border-radius: 14px;
  background: var(--agent-surface);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.06);
}
.ask-panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}
.ask-panel-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.ask-panel-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--agent-primary);
  background: var(--agent-selected);
}
.ask-panel-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}
.ask-panel-progress {
  display: flex;
  align-items: center;
  gap: 10px;
}
.progress-text {
  font-size: 12px;
  color: var(--agent-muted);
}
.step-dots {
  display: flex;
  align-items: center;
  gap: 6px;
}
.step-dot {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--agent-border);
  border-radius: 999px;
  background: transparent;
  color: var(--agent-muted);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.step-dot.is-answered {
  border-color: var(--agent-primary);
  color: var(--agent-primary);
  background: var(--agent-selected);
}
.step-dot.is-skipped {
  border-style: dashed;
  color: var(--agent-muted);
}
.step-dot.is-active {
  border-color: var(--agent-primary);
  background: var(--agent-primary);
  color: #fff;
  font-weight: 600;
}
.ask-question-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 44vh;
  overflow-y: auto;
}
.question-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.question-text {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.6;
}
.question-type-tag,
.question-skipped-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  vertical-align: middle;
}
.question-type-tag {
  color: var(--agent-muted);
  background: var(--agent-canvas);
  border: 1px solid var(--agent-border);
}
.question-skipped-tag {
  color: #92400e;
  background: rgba(245, 158, 11, 0.18);
  border: 1px solid rgba(245, 158, 11, 0.35);
}
.question-context {
  margin: 0;
  font-size: 12px;
  color: var(--agent-muted);
  line-height: 1.5;
}
.option-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.option-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--agent-border);
  border-radius: 10px;
  background: var(--agent-canvas);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.option-item:hover:not(:disabled) {
  border-color: var(--agent-primary);
}
.option-item.is-selected {
  border-color: var(--agent-primary);
  background: var(--agent-selected);
}
.option-index {
  flex: 0 0 22px;
  height: 22px;
  display: inline-grid;
  place-items: center;
  border-radius: 6px;
  font-size: 12px;
  color: var(--agent-muted);
  background: var(--agent-surface);
  border: 1px solid var(--agent-border);
}
.option-item.is-selected .option-index {
  border-color: var(--agent-primary);
  background: var(--agent-primary);
  color: #fff;
}
.option-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.option-label-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.option-label {
  font-size: 14px;
  font-weight: 500;
  line-height: 1.4;
}
.option-rec {
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--agent-primary);
  background: var(--agent-selected);
  border: 1px solid color-mix(in srgb, var(--agent-primary) 30%, transparent);
}
.option-desc {
  font-size: 12px;
  color: var(--agent-muted);
  line-height: 1.45;
}
.option-check {
  flex-shrink: 0;
  color: var(--agent-primary);
  margin-top: 2px;
}
.custom-option-box {
  border: 1px dashed var(--agent-border);
  border-radius: 10px;
  background: var(--agent-canvas);
  padding: 8px 12px;
}
.custom-option-box.is-selected {
  border-style: solid;
  border-color: var(--agent-primary);
  background: var(--agent-selected);
}
.custom-option-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.custom-input-area {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.multi-custom-area {
  margin-top: 4px;
}
.custom-input-label {
  font-size: 12px;
  color: var(--agent-muted);
}
.ask-textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--agent-border);
  border-radius: 8px;
  background: var(--agent-surface);
  color: inherit;
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
}
.ask-textarea:focus {
  border-color: var(--agent-primary);
}
.custom-byte-hint {
  font-size: 11px;
  color: var(--agent-muted);
  text-align: right;
}
.custom-byte-hint.is-over {
  color: #cf1322;
}
.ask-feedback {
  margin: 0;
  font-size: 12px;
  color: #cf1322;
}
.ask-panel-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding-top: 8px;
  border-top: 1px solid var(--agent-border);
}
.footer-left,
.footer-right {
  display: flex;
  align-items: center;
  gap: 10px;
}
/* 所有题目均已作答或跳过时，对末题“提交回答”主按钮提供柔和视觉高亮反馈。 */
.footer-right :deep(.is-ready),
.footer-right .is-ready {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--agent-primary) 26%, transparent);
  animation: ask-submit-ready 1.8s ease-in-out infinite alternate;
}
@keyframes ask-submit-ready {
  from { box-shadow: 0 0 0 2px color-mix(in srgb, var(--agent-primary) 20%, transparent); }
  to { box-shadow: 0 0 0 5px color-mix(in srgb, var(--agent-primary) 34%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  .footer-right :deep(.is-ready),
  .footer-right .is-ready { animation: none; }
}
.link-action {
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--agent-muted);
  font-size: 12px;
  cursor: pointer;
}
.link-action:hover:not(:disabled) {
  color: var(--agent-primary);
}
.link-action.is-danger:hover:not(:disabled) {
  color: #cf1322;
}
.link-action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
