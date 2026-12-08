<script setup lang="ts">
import { computed, shallowRef, useId } from 'vue'
import AppIcon from '@/components/ai/AppIcon.vue'
import WhisperRipple from '@/components/ai/WhisperRipple.vue'
import ActionPopover from './ActionPopover.vue'
import type { AgentChat } from '@/features/agent/chat/model'

const props = defineProps<{
  chats: AgentChat[] // 服务端按更新时间排序的会话。
  selected: string // 当前阅读区显示的会话标识。
  busy: boolean // 历史列表正在读取。
  hasMore?: boolean // 还有可载入的历史页。
}>()
const emit = defineEmits<{
  select: [id: string]
  create: []
  more: []
  rename: [id: string, title: string]
  remove: [id: string]
}>()
const menuFor = shallowRef('') // 同一时间只展开一条历史记录的操作菜单。
const renaming = shallowRef('') // 重命名目标，不要求先切到该会话。
const title = shallowRef('') // 重命名对话框中的草稿。
const titleId = useId() // 桌面侧栏和移动端抽屉使用不同的输入框标识。
const deleting = shallowRef('') // 用户点击删除后等待确认的会话。
const deletingChat = computed(() => props.chats.find(chat => chat.chat_id === deleting.value))

/** 和静语一样，按浏览器当地日历分组，保留组内的原列表顺序。 */
const groups = computed(() => {
  const today: AgentChat[] = []
  const yesterday: AgentChat[] = []
  const earlier: AgentChat[] = []
  const midnight = new Date()
  const todayStart = midnight.setHours(0, 0, 0, 0)
  const yesterdayStart = midnight.setDate(midnight.getDate() - 1)

  for (const chat of props.chats) {
    const updated = new Date(chat.updated_at).getTime()
    if (Number.isNaN(updated) || updated >= todayStart) today.push(chat)
    else if (updated >= yesterdayStart) yesterday.push(chat)
    else earlier.push(chat)
  }

  return [
    { label: '今天', chats: today },
    { label: '昨天', chats: yesterday },
    { label: '更早', chats: earlier },
  ].filter(group => group.chats.length > 0)
})

/** id 是发出开关变化的记录，旧浮层的关闭事件不能关闭新浮层。 */
function showMenu(id: string, open: boolean): void {
  if (open) menuFor.value = id
  else if (menuFor.value === id) menuFor.value = ''
}

/** 初始化可编辑标题，不直接修改服务端快照。 */
function edit(chat: AgentChat, close: () => void): void {
  close()
  renaming.value = chat.chat_id
  title.value = chat.title
}

/** 发出明确的重命名意图；修订号校验由工作区和接口负责。 */
function save(): void {
  const trimmed = title.value.trim()
  if (!renaming.value || !trimmed) return
  emit('rename', renaming.value, trimmed)
  renaming.value = ''
}

/** 打开删除确认。已经运行的会话必须先完成生成与保存。 */
function askDelete(chat: AgentChat, close: () => void): void {
  if (chat.current_run_id) return
  close()
  emit('remove', chat.chat_id)
  // 删除会话不弹窗确认
  // deleting.value = chat.chat_id
}

/** 确认时再检查最新会话状态，处理弹窗打开后才开始运行的情况。 */
function confirmDelete(): void {
  const chat = deletingChat.value
  if (!chat || chat.current_run_id) return
  emit('remove', chat.chat_id)
  deleting.value = ''
}
</script>

<template>
  <nav class="session-sidebar" aria-label="智能体历史会话">
    <button class="new-session" type="button" :disabled="busy" @click="emit('create')">
      <AppIcon name="square-pen" :size="16" />新建会话
    </button>
    <div class="session-history whisper-scroll" :aria-busy="busy">
      <p v-if="!chats.length && !busy" class="history-empty">还没有会话</p>
      <div v-for="group in groups" :key="group.label" class="history-group">
        <p class="group-label">{{ group.label }}</p>
        <ul class="sessions">
          <li
            v-for="chat in group.chats" :key="chat.chat_id" class="session-row"
            :class="{ selected: selected === chat.chat_id, 'menu-open': menuFor === chat.chat_id }"
          >
            <button
              class="session-select" type="button" :title="chat.title"
              :aria-current="selected === chat.chat_id ? 'page' : undefined"
              :aria-label="chat.current_run_id ? `${chat.title}，运行中` : chat.has_pending_interaction ? `${chat.title}，等待回答` : undefined"
              @click="emit('select', chat.chat_id)"
            >
              <span class="session-title">{{ chat.title }}</span>
              <WhisperRipple v-if="chat.current_run_id" :size="14" />
              <span v-else-if="chat.has_pending_interaction" class="session-pending-badge">待回答</span>
            </button>
            <ActionPopover
              :open="menuFor === chat.chat_id" :label="`管理会话：${chat.title}`"
              icon="ellipsis" placement="bottomRight" @update:open="showMenu(chat.chat_id, $event)"
            >
              <template #default="{ close }">
                <button type="button" class="session-option" @click="edit(chat, close)">
                  <AppIcon name="pencil" :size="14" />重命名
                </button>
                <button
                  type="button" class="session-option danger" :disabled="!!chat.current_run_id"
                  :title="chat.current_run_id ? '会话运行期间无法删除' : undefined"
                  @click="askDelete(chat, close)"
                >
                  <AppIcon name="trash-2" :size="14" />删除
                </button>
              </template>
            </ActionPopover>
          </li>
        </ul>
      </div>
      <a-button v-if="hasMore" class="history-more" type="text" block :loading="busy" @click="emit('more')">加载更多会话</a-button>
    </div>
    <a-modal :open="!!renaming" title="重命名会话" @cancel="renaming = ''" @ok="save">
      <label :for="titleId">会话标题</label>
      <a-input :id="titleId" v-model:value="title" :maxlength="80" @press-enter="save" />
    </a-modal>
    <a-modal
      :open="!!deletingChat" title="删除会话" ok-text="删除"
      :ok-button-props="{ danger: true, disabled: !!deletingChat?.current_run_id }"
      @cancel="deleting = ''" @ok="confirmDelete"
    >
      <p>「{{ deletingChat?.title }}」及全部历史将永久删除。</p>
    </a-modal>
  </nav>
</template>

<style scoped>
/* 历史列表单独滚动，顶部的新建入口固定在侧栏中。 */
.session-sidebar {
  display: flex;
  height: 100%;
  flex-direction: column;
  gap: 12px;
  padding: 16px 12px;
  background: var(--whisper-sidebar);
}
.new-session {
  display: flex;
  min-height: 44px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid var(--whisper-line-strong);
  border-radius: 999px;
  background: var(--whisper-surface);
  color: var(--whisper-blue-deep);
  cursor: pointer;
}
.new-session:not(:disabled):hover { border-color: var(--whisper-violet); background: var(--whisper-hover); }
.new-session:disabled { opacity: 0.55; cursor: wait; }
.session-history { min-height: 0; flex: 1; overflow: auto; overscroll-behavior: contain; }
.history-empty { margin: 32px 0; text-align: center; font-size: 13px; color: var(--whisper-ink-soft); }
.history-group + .history-group { margin-top: 12px; }
.group-label { margin: 0 0 4px; padding-inline: 12px; color: var(--whisper-ink-soft); font-size: 12px; }
.sessions { list-style: none; padding: 0; margin: 0; }
.session-row { display: flex; align-items: center; padding-inline-end: 4px; border-radius: var(--whisper-radius-md); }
.session-row:hover, .session-row.menu-open { background: var(--whisper-hover); }
.session-row.selected { background: var(--whisper-active); }
.session-select {
  display: flex;
  min-width: 0;
  min-height: 44px;
  flex: 1;
  align-items: center;
  gap: 8px;
  padding: 8px 4px 8px 12px;
  border: 0;
  border-radius: var(--whisper-radius-md);
  background: transparent;
  color: var(--whisper-ink-soft);
  text-align: left;
  cursor: pointer;
}
.selected .session-select { color: var(--whisper-ink); }
.session-title { flex: 1; overflow: hidden; font-size: 13.5px; text-overflow: ellipsis; white-space: nowrap; }
.session-pending-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--whisper-violet);
  background: var(--whisper-mist);
}
.new-session:focus-visible, .session-select:focus-visible { outline: 2px solid var(--whisper-violet); outline-offset: -2px; }
.history-more { margin-top: 8px; }

/* 改名和删除统一放入「…」，删除仍保留确认步骤。 */
.session-option {
  display: flex;
  min-height: 38px;
  align-items: center;
  gap: 8px;
  padding-inline: 10px;
  border: 0;
  border-radius: var(--whisper-radius-sm);
  background: transparent;
  color: var(--whisper-ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.session-option.danger { color: var(--whisper-danger); }
.session-option:not(:disabled):hover { background: var(--whisper-hover); }
.session-option:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
