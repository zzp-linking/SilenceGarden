<script setup lang="ts">
import { useId, useTemplateRef, watch } from 'vue'
import AppIcon from '@/components/ai/AppIcon.vue'

/** 共用浮层的定位和焦点处理，调用方负责选项与开关状态。 */
defineProps<{
  label: string // 仅图标的按钮与浮层共用的可访问名称。
  icon: 'ellipsis' | 'chevron-down' // 历史操作与工具设置的入口图标。
  placement: 'bottomRight' | 'topRight' // 历史菜单向下，输入区菜单向上。
  active?: boolean // 入口折叠后仍可通过颜色辨识当前状态。
  disabled?: boolean // 当前操作暂不可用。
}>()
const open = defineModel<boolean>('open', { required: true }) // 由调用方在切换会话等场景下收起。
const panelId = useId() // 多条历史记录各自拥有独立的浮层标识。
const trigger = useTemplateRef<HTMLButtonElement>('trigger') // 关闭时恢复焦点的入口。
const panel = useTemplateRef<HTMLDivElement>('panel') // 挂在 body 下的选项区域。

/** 点击入口和浮层之外才收起，避免浮层点击和入口点击互相干扰。 */
function dismissOutside(event: PointerEvent): void {
  const target = event.target
  if (target instanceof Node && (panel.value?.contains(target) || trigger.value?.contains(target))) return
  open.value = false
}

watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  document.addEventListener('pointerdown', dismissOutside, true)
  onCleanup(() => document.removeEventListener('pointerdown', dismissOutside, true))
})

/** 浮层挂在页面外层，打开后主动把键盘焦点放到第一个可操作项。 */
watch([open, panel], ([visible, element]) => {
  if (visible) element?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
}, { flush: 'post' })

/** 选择选项或按 Escape 后收起，并将焦点还给入口。 */
function close(): void {
  open.value = false
  trigger.value?.focus({ preventScroll: true })
}

/** 仅在本浮层开启时处理 Escape，关闭时让上层抽屉处理。 */
function escape(event: KeyboardEvent): void {
  if (!open.value) return
  event.stopPropagation()
  close()
}

/** 焦点离开浮层时关闭；鼠标点到另一个控件时保留它获得的焦点。 */
function blur(event: FocusEvent): void {
  const target = event.relatedTarget
  if (target instanceof Node && (panel.value?.contains(target) || trigger.value === target)) return
  open.value = false
}
</script>

<template>
  <a-popover
    :open="open"
    :trigger="[]"
    :placement="placement"
    :arrow="false"
    destroy-tooltip-on-hide
    overlay-class-name="agent-action-popover"
  >
    <button
      ref="trigger" type="button" class="action-trigger"
      :class="{ active: active || open }"
      :disabled="disabled"
      :aria-label="label" :aria-expanded="open" :aria-controls="open ? panelId : undefined"
      @click="open = !open" @keydown.esc="escape"
    >
      <AppIcon :name="icon" :size="16" />
    </button>
    <template #content>
      <div
        :id="panelId" ref="panel" class="action-panel" role="group" :aria-label="label"
        :inert="!open" @keydown.esc="escape" @focusout="blur"
      >
        <slot :close="close" />
      </div>
    </template>
  </a-popover>
</template>

<style scoped>
.action-trigger {
  display: grid;
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--whisper-ink-soft);
  cursor: pointer;
}
.action-trigger:not(:disabled):hover { background: var(--whisper-hover); color: var(--whisper-blue-deep); }
.action-trigger.active:not(:disabled) { background: var(--whisper-active); color: var(--whisper-violet-deep); }
.action-trigger:disabled { opacity: 0.55; cursor: not-allowed; }
.action-trigger:focus-visible, .action-panel :deep(button:focus-visible) {
  outline: 2px solid var(--whisper-violet);
  outline-offset: -2px;
}
.action-panel { display: grid; min-width: 128px; }

/* 浮层挂载到 body，限定外层类名以免影响项目里的其他弹窗。 */
:global(.agent-action-popover.ant-popover .ant-popover-inner) {
  padding: 5px;
  border: 1px solid var(--whisper-line);
  border-radius: var(--whisper-radius-md);
  background: var(--whisper-surface);
  box-shadow: var(--whisper-shadow-menu);
}
@media (prefers-reduced-motion: reduce) {
  :global(.agent-action-popover) { animation-duration: 0.01ms !important; }
}
</style>
