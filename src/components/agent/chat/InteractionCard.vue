<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import AppIcon from '@/components/ai/AppIcon.vue'
import type { AgentInteraction, AskUserAnswer } from '@/features/agent/chat/model'

/**
 * 挂在智能助手消息内的问答记录卡片。
 * - 待回答（pending）时只渲染一条带呼吸流光的轻量提示，题目与选项统一由底部 AskUserPanel 承载，避免上下重复；
 * - 已提交 / 已跳过 / 已取消后渲染记录卡片，默认收起只露出标题行，展开后呈现所有预设选项及用户作答结果。
 */
const props = defineProps<{
  interaction: AgentInteraction
}>()

const expanded = shallowRef(false) // 记录态默认收起，避免多轮问答撑长消息流；用户可手动展开查看作答详情。

/** 是否处于等待用户作答阶段；此阶段只展示占位提示，不展开题目详情。 */
const isPending = computed(() => props.interaction.status === 'pending')

const statusLabel = computed(() => {
  switch (props.interaction.status) {
    case 'pending': return '等待回答'
    case 'submitted': return '已提交回答'
    case 'skipped': return '已跳过全部'
    case 'cancelled': return '已取消提问'
    default: return ''
  }
})

/** 按问题 ID 建立用户作答索引，便于逐题渲染选中高亮与自定义输入。 */
const answerMap = computed(() => {
  const map = new Map<string, AskUserAnswer>()
  for (const item of props.interaction.answers ?? []) {
    map.set(item.question_id, item)
  }
  return map
})

/** 判断指定选项是否被用户选中。 */
function isSelected(questionId: string, value: string): boolean {
  const answer = answerMap.value.get(questionId)
  return !!answer && !answer.skipped && !!answer.selected_values?.includes(value)
}
</script>

<template>
  <!-- 待回答：仅展示等待提示 + 呼吸流光，真正的作答交互在底部面板 -->
  <div
    v-if="isPending"
    class="interaction-waiting"
    role="status"
    aria-live="polite"
    aria-label="智能助手正在等待您的回答"
  >
    <span class="waiting-dot" aria-hidden="true" />
    <span class="waiting-text">等待您在下方回答</span>
    <span class="waiting-meta">
      {{ interaction.title || '需要您的确认' }} · 共 {{ interaction.questions.length }} 题
    </span>
  </div>

  <!-- 记录态：完整展示题目、选项与作答结果 -->
  <section v-else class="interaction-card" :data-status="interaction.status" aria-label="智能助手提问记录">
    <header class="card-header">
      <div class="card-title-group">
        <span class="status-pill" :data-status="interaction.status">{{ statusLabel }}</span>
        <span class="card-title">{{ interaction.title || '需要您的确认' }}</span>
        <span class="card-count">共 {{ interaction.questions.length }} 题</span>
      </div>
      <button
        type="button" class="toggle-btn"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ expanded ? '收起' : '展开' }}
      </button>
    </header>

    <div v-if="expanded" class="card-body">
      <div v-for="(q, idx) in interaction.questions" :key="q.id" class="question-block">
        <div class="question-line">
          <span class="q-num">{{ idx + 1 }}.</span>
          <span class="q-title">{{ q.question }}</span>
          <span class="q-type">
            {{ q.type === 'single_select' ? '单选' : q.type === 'multi_select' ? '多选' : '文本' }}
          </span>
          <span v-if="answerMap.get(q.id)?.skipped" class="q-skipped">已跳过</span>
        </div>
        <p v-if="q.context" class="q-context">{{ q.context }}</p>

        <!-- 选择题：展示全部预设选项，高亮用户选中项，弱化未选项 -->
        <ul v-if="q.options?.length" class="options-grid">
          <li
            v-for="opt in q.options" :key="opt.value"
            class="opt-row"
            :class="{
              'is-picked': isSelected(q.id, opt.value),
              'is-muted': interaction.status === 'submitted' && !isSelected(q.id, opt.value)
            }"
          >
            <span class="opt-marker" aria-hidden="true">
              <AppIcon v-if="isSelected(q.id, opt.value)" name="check" :size="13" />
              <span v-else class="opt-dot" />
            </span>
            <span class="opt-content">
              <span class="opt-label">
                {{ opt.label }}
                <span v-if="opt.recommended" class="opt-rec">推荐</span>
              </span>
              <span v-if="opt.description" class="opt-desc">{{ opt.description }}</span>
            </span>
          </li>
        </ul>

        <!-- 用户自定义输入或自由文本回答（纯文本渲染防 XSS） -->
        <div v-if="answerMap.get(q.id)?.custom_text" class="custom-answer">
          <span class="custom-answer-tag">{{ q.type === 'free_text' ? '我的回答' : '自定义输入' }}</span>
          <p class="custom-answer-text">{{ answerMap.get(q.id)?.custom_text }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* ===== 待回答占位：呼吸边框光晕 + 文字流光扫过 ===== */
.interaction-waiting {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  margin: 10px 0;
  padding: 7px 14px;
  border: 1px solid var(--agent-primary);
  border-radius: 999px;
  background: var(--agent-selected);
  font-size: 13px;
  animation: waiting-breathe 2.4s ease-in-out infinite;
}
.waiting-dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--agent-primary);
  animation: waiting-dot-pulse 2.4s ease-in-out infinite;
}
/* 文字流光：主色文字上叠一道高光渐变，通过 background-position 平移形成扫光 */
.waiting-text {
  font-weight: 600;
  color: var(--agent-primary);
  background: linear-gradient(
    100deg,
    var(--agent-primary) 0%,
    var(--agent-primary) 40%,
    rgba(255, 255, 255, 0.95) 50%,
    var(--agent-primary) 60%,
    var(--agent-primary) 100%
  );
  background-size: 250% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: waiting-shimmer 2.4s linear infinite;
}
.waiting-meta {
  min-width: 0;
  font-size: 12px;
  color: var(--agent-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@keyframes waiting-breathe {
  0%, 100% { box-shadow: 0 0 0 0 rgba(124, 58, 237, 0.08); }
  50% { box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.16), 0 0 14px rgba(124, 58, 237, 0.22); }
}
@keyframes waiting-dot-pulse {
  0%, 100% { opacity: 0.45; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.15); }
}
@keyframes waiting-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -150% 0; }
}
/* 尊重系统“减少动态效果”设置：关闭动画，仅保留静态高亮 */
@media (prefers-reduced-motion: reduce) {
  .interaction-waiting,
  .waiting-dot,
  .waiting-text {
    animation: none;
  }
  .waiting-text {
    -webkit-text-fill-color: currentColor;
    background: none;
  }
}

.interaction-card {
  margin: 12px 0;
  border: 1px solid var(--agent-border);
  border-radius: 10px;
  background: var(--agent-canvas);
  overflow: hidden;
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--agent-border);
  background: var(--agent-surface);
}
.card-title-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.status-pill {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}
.status-pill[data-status="pending"] {
  color: var(--agent-primary);
  background: var(--agent-selected);
}
.status-pill[data-status="submitted"] {
  color: #237804;
  background: rgba(35, 120, 4, 0.1);
}
.status-pill[data-status="skipped"],
.status-pill[data-status="cancelled"] {
  color: var(--agent-muted);
  background: rgba(0, 0, 0, 0.06);
}
.card-title {
  font-size: 13px;
  font-weight: 600;
}
.card-count {
  font-size: 12px;
  color: var(--agent-muted);
}
.toggle-btn {
  flex-shrink: 0;
  padding: 2px 8px;
  border: 1px solid var(--agent-border);
  border-radius: 6px;
  background: transparent;
  color: var(--agent-muted);
  font-size: 12px;
  cursor: pointer;
}
.toggle-btn:hover {
  color: var(--agent-primary);
  border-color: var(--agent-primary);
}
.card-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 14px;
}
.question-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.question-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}
.q-num {
  color: var(--agent-muted);
}
.q-type {
  padding: 0 5px;
  border: 1px solid var(--agent-border);
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--agent-muted);
}
.q-skipped {
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  color: #b45309;
  background: rgba(245, 158, 11, 0.12);
}
.q-context {
  margin: 0;
  font-size: 12px;
  color: var(--agent-muted);
  line-height: 1.45;
}
.options-grid {
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.opt-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--agent-border);
  border-radius: 8px;
  background: var(--agent-surface);
  font-size: 13px;
}
.opt-row.is-picked {
  border-color: var(--agent-primary);
  background: var(--agent-selected);
}
.opt-row.is-muted {
  opacity: 0.65;
}
.opt-marker {
  flex: 0 0 18px;
  height: 18px;
  margin-top: 1px;
  display: inline-grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--agent-border);
  color: #fff;
}
.opt-row.is-picked .opt-marker {
  border-color: var(--agent-primary);
  background: var(--agent-primary);
}
.opt-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--agent-border);
}
.opt-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.opt-label {
  font-weight: 500;
  line-height: 1.4;
}
.opt-rec {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--agent-primary);
  background: rgba(124, 58, 237, 0.1);
}
.opt-desc {
  font-size: 12px;
  color: var(--agent-muted);
  line-height: 1.4;
}
.custom-answer {
  margin-top: 2px;
  padding: 8px 10px;
  border-left: 3px solid var(--agent-primary);
  border-radius: 6px;
  background: var(--agent-selected);
}
.custom-answer-tag {
  display: inline-block;
  margin-bottom: 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--agent-primary);
}
.custom-answer-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
