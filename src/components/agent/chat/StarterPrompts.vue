<script setup lang="ts">
import AppIcon from '@/components/ai/AppIcon.vue'
import { STARTER_PROMPTS, type StarterPromptItem } from './starterPrompts'

const props = withDefaults(defineProps<{
  disabled?: boolean
}>(), {
  disabled: false
})

const emit = defineEmits<{
  select: [prompt: string]
}>()

/** 将选中卡片对应的示例提问回传给父组件填充输入框。 */
function handleSelect(item: StarterPromptItem): void {
  if (props.disabled) return
  emit('select', item.prompt)
}
</script>

<template>
  <section class="starter-stage" aria-label="新会话快速开始引导">
    <div class="starter-inner">
      <div class="starter-hero">
        <div class="starter-badge" aria-hidden="true">
          <AppIcon name="sparkles" :size="20" />
        </div>
        <h2>今天想一起探索什么？</h2>
        <p>选择一个场景卡片自动填入提问模板，补充你的具体需求后点击发送即可。</p>
      </div>

      <div class="starter-grid">
        <button
          v-for="item in STARTER_PROMPTS"
          :key="item.id"
          type="button"
          class="starter-card"
          :disabled="disabled"
          @click="handleSelect(item)"
        >
          <div class="starter-card-head">
            <span class="starter-icon" :class="item.accentClass" aria-hidden="true">
              <component :is="item.icon" />
            </span>
            <span class="starter-title">{{ item.title }}</span>
            <span class="starter-arrow" aria-hidden="true">
              <AppIcon name="arrow-up-right" :size="15" />
            </span>
          </div>
          <p class="starter-summary">{{ item.summary }}</p>
          <p class="starter-preview">{{ item.prompt }}</p>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.starter-stage {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px max(20px, calc((100% - 800px) / 2)) 16px;
}

.starter-inner {
  width: 100%;
  max-width: 800px;
}

.starter-hero {
  text-align: center;
  margin-bottom: 24px;
}

.starter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: 12px;
  border-radius: 14px;
  color: var(--whisper-violet-deep);
  background: var(--whisper-mist);
  border: 1px solid var(--agent-border);
}

.starter-hero h2 {
  margin: 0 0 8px;
  font-family: 'STKaiti', serif;
  font-size: 24px;
  font-weight: 600;
  color: var(--whisper-ink);
}

.starter-hero p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--agent-muted);
}

.starter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.starter-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 16px 18px;
  border: 1px solid var(--agent-border);
  border-radius: 16px;
  background: var(--agent-surface);
  color: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--whisper-shadow-card);
  transition:
    transform var(--whisper-duration) var(--whisper-ease),
    border-color var(--whisper-duration) var(--whisper-ease),
    background-color var(--whisper-duration) var(--whisper-ease);
}

.starter-card:not(:disabled):hover {
  transform: translateY(-2px);
  border-color: var(--whisper-violet);
  background: var(--whisper-hover);
}

.starter-card:focus-visible {
  outline: 2px solid var(--whisper-violet);
  outline-offset: 2px;
}

.starter-card:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.starter-card-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.starter-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  font-size: 15px;
  flex-shrink: 0;
}

.accent-travel {
  color: #0958d9;
  background: #e6f4ff;
}

.accent-frontend {
  color: #531dab;
  background: #f9f0ff;
}

.accent-research {
  color: #08979c;
  background: #e6fffb;
}

.accent-culinary {
  color: #d46b08;
  background: #fff7e6;
}

.starter-title {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--whisper-ink);
}

.starter-arrow {
  color: var(--agent-muted);
  opacity: 0;
  transition: opacity var(--whisper-duration) var(--whisper-ease);
}

.starter-card:not(:disabled):hover .starter-arrow,
.starter-card:focus-visible .starter-arrow {
  opacity: 1;
  color: var(--whisper-violet-deep);
}

.starter-summary {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--agent-muted);
}

.starter-preview {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--whisper-ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

@media (max-width: 767px) {
  .starter-stage {
    align-items: flex-start;
    padding: 18px 16px 12px;
  }

  .starter-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .starter-card {
    padding: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .starter-card,
  .starter-arrow {
    transition: none;
  }

  .starter-card:not(:disabled):hover {
    transform: none;
  }
}
</style>
