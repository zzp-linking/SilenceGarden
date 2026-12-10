<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ActionPopover from '@/components/agent/chat/ActionPopover.vue'
import AskUserPanel from '@/components/agent/chat/AskUserPanel.vue'
import SessionSidebar from '@/components/agent/chat/SessionSidebar.vue'
import MessageList from '@/components/agent/chat/MessageList.vue'
import AppIcon from '@/components/ai/AppIcon.vue'
import ToastHost from '@/components/ai/ToastHost.vue'
import AccountMenu from '@/components/auth/AccountMenu.vue'
import { useAgentChatStore } from '@/stores/agent/chat'
import { useUserStore } from '@/stores/user'
import { terminal, type AskUserAnswer } from '@/features/agent/chat/model'

/** 路由页组合侧栏、阅读区和输入区，业务状态及传输由工作区管理。 */
const store = useAgentChatStore()
const user = useUserStore()
const route = useRoute()
const router = useRouter()
// 首次渲染就读取实际屏宽，避免先画出移动端页头再切成桌面布局。
const narrowScreen = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 767px)') : undefined
const mobile = shallowRef(narrowScreen?.matches ?? false)
const drawer = shallowRef(false) // 仅控制窄屏导航展示。
const defaultAllowMcp = true // 外部 MCP 默认开启，切换或新建会话时恢复此默认值。
const allowMcp = shallowRef(defaultAllowMcp) // 当前会话的外部 MCP 授权状态，手动调整仅在当前会话内保留。
const mcpOpen = shallowRef(false) // 控制发送键旁箭头的单项菜单。
const mcpToolName = /^mcp_[a-z][a-z0-9_]{0,23}_[0-9a-f]{16}$/ // 只识别后端固定命名空间。
const currentRun = computed(() => store.current?.current_run_id ? store.runs[store.current.current_run_id] : undefined)
const network = computed(() => currentRun.value ? store.connections[currentRun.value.run_id] : undefined)
/** 根据当前运行生成状态文案，停止、断线和保存状态优先于工具活动。 */
const runFeedback = computed(() => {
  const run = currentRun.value
  if (!run) return ''
  if (run.persistence_status === 'failed') return '历史保存失败，回答仍保留在当前服务中，请重试保存'
  if (run.status === 'stopping') return '正在停止，等待运行收尾'
  if (network.value === 'reconnecting') return '连接中断，正在恢复已生成的输出'
  if (network.value === 'failed') return '连接恢复失败，可手动重连'
  if (terminal(run.status)) return '正在保存本轮记录'
  if (run.activity === 'summarizing') return '正在整理上下文'
  if (run.activity === 'context_loading') return '正在读取历史上下文'
  if (run.activity === 'reducing') return '正在缩减历史上下文'
  if (run.activity === 'tool_running') {
    if (run.tool_name === 'knowledge_list') return '正在查看可用知识库'
    if (run.tool_name === 'knowledge_search') return '正在检索知识库'
    if (run.tool_name === 'history_recall') return '正在回查本会话历史'
    if (run.tool_name === 'web_search') return '正在搜索网页'
    if (run.tool_name === 'image_search') return '正在搜索图片'
    if (run.tool_name === 'web_fetch') return '正在读取网页正文'
    if (run.tool_name === 'file_download') return '正在下载文件'
    if (run.tool_name === 'pdf_export') return '正在生成 PDF'
    if (run.tool_name === 'text_export') return '正在导出文本文件'
    if (run.tool_name === 'render_export') return '正在渲染图文文档'
    if (run.tool_name === 'ask_user') return '正在整理确认问题'
    if (run.tool_name && mcpToolName.test(run.tool_name)) return '正在调用 MCP 工具'
    return '正在运行工具'
  }
  if (run.activity === 'model_processing') return '正在思考'
  return '正在工作'
})
/** 只将活动绑定到本次运行的助手消息，等待消息快照时保留工作区的重连入口。 */
const activeReply = computed(() => {
  const run = currentRun.value
  if (!run || !store.current?.messages?.some(message =>
    message.role === 'assistant' && message.message_id === run.message_id && message.run_id === run.run_id
  )) return undefined

  return {
    messageId: run.message_id,
    label: runFeedback.value,
    toolNotice: run.tool_notice,
    reconnectable: network.value === 'failed',
    updating: network.value !== 'failed' && run.persistence_status !== 'failed',
  }
})
/** 后台关闭许可时显示关闭；旧回答按实际内容展示，与此开关无关。 */
const thinkingAllowed = computed(() => !!store.bootstrap?.model?.thinking_allowed)
const thinkingSelected = computed(() => thinkingAllowed.value && !!store.current?.thinking_preference)
const thinkingSaving = computed(() => !!store.preferenceSaving[store.selected]) // 保存期间保留按钮焦点，防止重复提交。
const pendingRequest = computed(() => store.pending[store.selected]) // 待核对请求携带原始授权。
const sending = computed(() => !!store.sending[store.selected]) // 仅表示当前会话正在发送。
const thinkingLocked = computed(() => !thinkingAllowed.value || !!pendingRequest.value || sending.value)
const mcpLocked = computed(() => !!currentRun.value || !!pendingRequest.value || sending.value) // 发送或核对期间不修改本轮授权。
/** 待核对时展示原请求的 MCP 状态，防止切换会话后把默认状态误认为原授权。 */
const mcpSelected = computed(() => pendingRequest.value?.mcp ?? allowMcp.value)
const pendingInteraction = computed(() => !currentRun.value && store.current?.pending_interaction?.status === 'pending' ? store.current.pending_interaction : undefined)
const interactionSubmitting = computed(() => !!store.interactionSubmitting[store.selected])
const draft = computed({ get: () => store.drafts[store.selected] ?? '', set: text => { store.drafts[store.selected] = text } })
const inputRows = computed(() => ({ minRows: mobile.value ? 3 : 4, maxRows: 7 })) // 保存偏好时保持输入尺寸配置稳定。
const byteCount = computed(() => new TextEncoder().encode(draft.value).byteLength)
const maxInput = computed(() => store.bootstrap?.limits.max_input_bytes ?? 16384)
const canSend = computed(() => !!store.current && !!store.bootstrap?.available && !currentRun.value && !pendingInteraction.value && !!draft.value.trim() && byteCount.value <= maxInput.value && !sending.value && !thinkingSaving.value)

/** 将操作失败统一呈现在一个可访问的提示区域。 */
async function act(operation: () => Promise<void>): Promise<void> { try { await operation() } catch (error) { await store.report(error) } }
/** 选择会话只关闭抽屉，不关闭运行订阅。 */
async function select(id: string): Promise<void> { drawer.value = false; await act(() => store.select(id)) }
/** 仅在点击页头刷新按钮时重新读取工作区，已有加载不重复发起。 */
function refresh(): void {
  if (!store.loading) void act(() => store.restore())
}
/** 视口变宽时关闭移动抽屉，避免遮住桌面侧栏。 */
function updateViewport(event: MediaQueryListEvent): void {
  mobile.value = event.matches
  if (!event.matches) drawer.value = false
}
/** 保存思考偏好时保持按钮可聚焦，同时拦截重复操作。 */
function toggleThinking(): void {
  if (!thinkingLocked.value && !thinkingSaving.value) {
    void act(() => store.setThinking(!thinkingSelected.value))
  }
}
/** 选中项本身就是开关，选择后收起工具菜单。 */
function toggleMcp(close: () => void): void {
  if (mcpLocked.value) return
  allowMcp.value = !allowMcp.value
  close()
}
/** 新请求默认允许文件下载与导出；重试时工作区会复用首次提交的授权。 */
function submit(): void {
  if (!canSend.value) return
  const mcp = allowMcp.value
  void act(() => store.send(true, true, mcp))
}
/** 提交 ask_user 逐题回答。 */
function submitInteraction(answers: AskUserAnswer[]): void {
  const item = pendingInteraction.value
  if (!item || !store.current) return
  void act(() => store.respondInteraction(store.current!.chat_id, item.interaction_id, 'submit', answers))
}
/** 跳过本次全部提问并让模型基于默认继续。 */
function skipAllInteraction(): void {
  const item = pendingInteraction.value
  if (!item || !store.current) return
  void act(() => store.respondInteraction(store.current!.chat_id, item.interaction_id, 'skip_all'))
}
/** 取消待回答提问并解锁普通输入框。 */
function cancelCurrentInteraction(): void {
  const item = pendingInteraction.value
  if (!item || !store.current) return
  void act(() => store.cancelInteraction(store.current!.chat_id, item.interaction_id))
}
/** Ctrl/Cmd+Enter 发送消息，普通 Enter 仍用于多行输入。 */
function keyboard(event: KeyboardEvent): void { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing && canSend.value) { event.preventDefault(); submit() } }
/** 提取路由查询中的会话 ID，供首次载入与改密完成后恢复定位。 */
function initialChatId(): string {
  return typeof route.query.chat === 'string' ? route.query.chat : ''
}
// 切换、恢复或新建会话时，将 MCP 授权重置为默认开启，并收起菜单、同步路由参数。
watch(() => store.selected, id => {
  allowMcp.value = defaultAllowMcp
  mcpOpen.value = false
  void router.replace({ query: id ? { chat: id } : {} })
})
watch(mcpLocked, locked => {
  if (locked) mcpOpen.value = false
})
// 演示账号首次登录尚未改密时，后端会拒绝业务接口；待改密完成后自动恢复工作区。
watch(() => user.mustChangePassword, (required, previous) => {
  if (previous && !required && user.isAuthenticated) {
    void act(() => store.restore(initialChatId()))
  }
})
onMounted(() => {
  if (!user.mustChangePassword) {
    void act(() => store.restore(initialChatId()))
  }
  narrowScreen?.addEventListener('change', updateViewport)
})
onBeforeUnmount(() => {
  narrowScreen?.removeEventListener('change', updateViewport)
  store.dispose()
})
</script>

<template>
  <div class="agent-workspace">
    <aside v-if="!mobile" class="agent-sidebar"><SessionSidebar :chats="store.list" :selected="store.selected" :busy="store.loading" :has-more="!!store.listCursor" @more="act(store.moreChats)" @select="select" @create="act(store.create)" @rename="(id, title) => act(() => store.rename(id, title))" @remove="id => act(() => store.remove(id))" /></aside>
    <a-drawer v-model:open="drawer" title="历史会话" placement="left" :width="288" :body-style="{ padding: 0 }"><SessionSidebar :chats="store.list" :selected="store.selected" :busy="store.loading" :has-more="!!store.listCursor" @more="act(store.moreChats)" @select="select" @create="act(store.create)" @rename="(id, title) => act(() => store.rename(id, title))" @remove="id => act(() => store.remove(id))" /></a-drawer>
    <main class="agent-main">
      <header class="agent-header">
        <div class="header-group">
          <a-button v-if="mobile" type="text" class="header-button" aria-label="打开历史会话" title="历史会话" @click="drawer = true">
            <AppIcon name="menu" :size="18" />
          </a-button>
          <div class="header-title">
            <h1>{{ store.current?.title ?? '智能体工作区' }}</h1>
            <span class="agent-caption">{{ currentRun?.model.model ?? store.bootstrap?.model?.model ?? '尚无可用模型' }}</span>
          </div>
        </div>
        <div class="header-group header-actions">
          <!-- 只旋转同一个图标，加载前后保留相同尺寸和位置。 -->
          <button
            type="button" class="header-button refresh-button" :class="{ refreshing: store.loading }"
            aria-label="刷新会话" title="刷新" :aria-busy="store.loading" :aria-disabled="store.loading"
            @click="refresh"
          >
            <AppIcon name="refresh-cw" :size="16" />
          </button>
          <RouterLink class="header-link" to="/">返回首页</RouterLink>
          <RouterLink v-if="user.user?.role === 'admin'" class="header-link" to="/admin/agent/model-configs">模型管理</RouterLink>
          <AccountMenu v-if="user.isAuthenticated" />
        </div>
      </header>
      <!-- 会话快照尚未载入时，用户仍可处理断线并重新获取输出。 -->
      <div v-if="!activeReply && (store.notice || network === 'failed')" class="agent-feedback">
        <span role="status">{{ network === 'failed' ? runFeedback : store.notice }}</span>
        <a-button v-if="network === 'failed' && currentRun" size="small" @click="act(() => store.reconnect(currentRun!.run_id))">重新连接</a-button>
      </div>
      <a-alert v-if="store.bootstrap && !store.bootstrap.available" class="agent-alert" type="warning" show-icon message="当前没有可用模型，新发送暂不可用。已有回答仍可查看。" />
      <MessageList v-if="store.current" :messages="store.current.messages ?? []" :chat-id="store.current.chat_id"
        :active-reply="activeReply" :has-more="!!store.current.next_cursor" :loading="!!store.pageLoading[store.selected]"
        @older="act(() => store.older(store.selected))" @reconnect="id => act(() => store.reconnect(id))" />
      <div v-else class="agent-empty"><h2>独立的上下文，安静地交流</h2><p>新建会话开始；切换会话时，其他回答会继续生成。</p><a-button type="primary" :disabled="!store.bootstrap" @click="act(store.create)">新建会话</a-button></div>
      <AskUserPanel
        v-if="store.current && pendingInteraction"
        :chat-id="store.current.chat_id"
        :interaction="pendingInteraction"
        :submitting="interactionSubmitting"
        @submit="submitInteraction"
        @skip-all="skipAllInteraction"
        @cancel="cancelCurrentInteraction"
      />
      <form v-else-if="store.current" class="agent-composer" aria-label="发送消息" @submit.prevent="submit">
        <!-- 输入框与工具栏共用卡片边框，让深度思考固定在输入区左下角。 -->
        <div class="composer-card">
          <a-textarea
            id="agent-input" v-model:value="draft" class="composer-input" aria-label="消息内容"
            :bordered="false" :auto-size="inputRows"
            :disabled="!!currentRun || sending" placeholder="写下你想交给智能体的任务…" @keydown="keyboard"
          />
          <div class="composer-bar">
            <!-- 鼠标点击保留正文的光标，键盘仍可正常聚焦并操作思考按钮。 -->
            <button
              type="button" class="thinking-button" :class="{ 'is-selected': thinkingSelected }"
              :aria-pressed="thinkingSelected" aria-describedby="agent-composer-status"
              :disabled="thinkingLocked" :aria-disabled="thinkingLocked || thinkingSaving" :aria-busy="thinkingSaving"
              @mousedown.prevent @click="toggleThinking"
            >
              <AppIcon name="sparkles" :size="16" />深度思考
            </button>
            <div class="composer-actions">
              <ActionPopover
                v-model:open="mcpOpen" label="MCP 工具设置" icon="chevron-down" placement="topRight"
                :active="mcpSelected" :disabled="mcpLocked"
              >
                <template #default="{ close }">
                  <button
                    type="button" class="mcp-option" :class="{ 'is-selected': mcpSelected }"
                    :aria-pressed="mcpSelected" title="百度地图等MCP服务"
                    @click="toggleMcp(close)"
                  >
                    <span>MCP 工具</span>
                    <AppIcon v-if="mcpSelected" name="check" :size="16" />
                  </button>
                </template>
              </ActionPopover>
              <a-button v-if="currentRun?.persistence_status === 'failed'" class="composer-action" @click="act(() => store.save(currentRun!.run_id))">重试保存</a-button>
              <a-button
                v-else-if="currentRun && !terminal(currentRun.status)" class="composer-action"
                shape="circle" aria-label="停止生成" :title="currentRun.status === 'stopping' ? '正在停止' : '停止生成'"
                :loading="currentRun.status === 'stopping'" @click="act(() => store.stop(currentRun!.run_id))"
              >
                <AppIcon v-if="currentRun.status !== 'stopping'" name="square" :size="14" />
              </a-button>
              <a-button
                v-else html-type="submit" type="primary" class="composer-send"
                :shape="pendingRequest ? 'round' : 'circle'" :disabled="!canSend" :loading="sending"
                :aria-label="pendingRequest ? '重试并核对' : '发送'" :title="pendingRequest ? '重试并核对' : '发送'"
              >
                <template v-if="pendingRequest">重试并核对</template>
                <AppIcon v-else-if="!sending" name="arrow-up" :size="18" />
              </a-button>
            </div>
          </div>
        </div>
        <div id="agent-composer-status" class="composer-status">
          <span v-if="pendingRequest">上次发送待核对，重试将沿用原设置</span>
          <span v-else-if="!thinkingAllowed">当前模型未允许深度思考</span>
          <span v-else class="composer-shortcut">Ctrl / ⌘ + Enter 发送</span>
          <span class="composer-count" :class="{ 'input-over-limit': byteCount > maxInput }">{{ byteCount }} / {{ maxInput }} 字节</span>
        </div>
      </form>
    </main>
    <ToastHost />
  </div>
</template>

<style scoped>
/* 侧栏和消息组件沿用原有的语义变量，由工作区统一映射到静语的色板。 */
.agent-workspace {
  --agent-primary: var(--whisper-violet);
  --agent-canvas: var(--whisper-canvas);
  --agent-surface: var(--whisper-surface);
  --agent-border: var(--whisper-line);
  --agent-selected: var(--whisper-mist);
  --agent-muted: var(--whisper-ink-soft);
  display: flex;
  height: 100vh;
  height: 100dvh;
  color: var(--whisper-ink);
  background: var(--agent-canvas);
}
.agent-sidebar { width: 264px; flex-shrink: 0; background: var(--whisper-sidebar); border-right: 1px solid var(--agent-border); }
.agent-main { min-width: 0; display: flex; flex: 1; flex-direction: column; }
.agent-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 20px; border-bottom: 1px solid var(--agent-border); }
.header-group { display: flex; min-width: 0; align-items: center; gap: 8px; }
.header-actions { flex-shrink: 0; }
.header-title { min-width: 0; }
.header-title h1 { overflow: hidden; margin: 0; font-family: 'STKaiti', serif; font-size: 18px; text-overflow: ellipsis; white-space: nowrap; }
.agent-caption { display: block; overflow: hidden; font-size: 12px; color: var(--agent-muted); text-overflow: ellipsis; white-space: nowrap; }
.header-button { display: inline-grid; width: 44px; height: 44px; flex: 0 0 auto; place-items: center; padding: 0; border-radius: 50%; color: var(--agent-muted); }
.refresh-button { border: 0; background: transparent; cursor: pointer; }
.refresh-button[aria-disabled='true'] { cursor: wait; }
.refresh-button.refreshing .app-icon { animation: refresh-spin 850ms linear infinite; }
@keyframes refresh-spin { to { transform: rotate(360deg); } }
.header-link { padding: 8px 12px; border-radius: 999px; color: var(--whisper-blue-deep); font-size: 13px; white-space: nowrap; }
.header-button:not(:disabled):hover, .header-link:hover { color: var(--whisper-blue-deep); background: var(--whisper-hover); }
.agent-feedback { padding: 10px 24px; font-size: 13px; color: var(--agent-muted); display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.agent-alert { margin: 0 24px 12px; }.agent-empty { margin: auto; padding: 24px; text-align: center; }.agent-empty h2 { font-size: 24px; }.agent-empty p { color: var(--agent-muted); line-height: 1.8; }

/* 和消息列对齐，聚焦态只描绘外层卡片，内部文本框始终无边框。 */
.agent-composer { padding: 8px max(20px, calc((100% - 800px) / 2)) max(12px, env(safe-area-inset-bottom)); }
.composer-card {
  padding: 12px;
  border: 1px solid var(--whisper-line-strong);
  border-radius: 24px;
  background: var(--agent-surface);
  box-shadow: var(--whisper-shadow-card);
  transition: border-color var(--whisper-duration) var(--whisper-ease), box-shadow var(--whisper-duration) var(--whisper-ease);
}
/* 只有正文获得焦点时才描边，工具栏使用各自的键盘焦点样式。 */
.composer-card:has(.composer-input:focus) {
  border-color: var(--whisper-violet);
  box-shadow: 0 0 0 3px var(--whisper-active), var(--whisper-shadow-card);
}
.composer-input {
  display: block;
  padding: 4px 6px;
  resize: none;
  border: 0;
  box-shadow: none;
  background: transparent;
  color: var(--whisper-ink);
  font-size: 16px;
  line-height: 1.65;
}
.composer-input:focus, .composer-input:disabled { background: transparent; box-shadow: none; }
.composer-input::placeholder { color: var(--agent-muted); }
.composer-bar, .composer-actions { display: flex; align-items: center; gap: 8px; }
.composer-bar { flex-wrap: wrap; margin-top: 6px; }
.composer-actions { flex: 0 0 auto; margin-inline-start: auto; }
.thinking-button, .composer-action, .composer-send {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
}
.thinking-button {
  padding-inline: 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--agent-muted);
  cursor: pointer;
}
.thinking-button[aria-disabled='false']:hover, .mcp-option:hover { color: var(--whisper-blue-deep); background: var(--whisper-hover); }
.thinking-button:disabled { opacity: 0.55; cursor: not-allowed; }
.thinking-button[aria-busy='true'] { cursor: wait; }
.thinking-button.is-selected, .mcp-option.is-selected { color: var(--whisper-violet-deep); background: var(--whisper-active); }
.mcp-option {
  display: flex;
  min-height: 38px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--whisper-radius-sm);
  background: transparent;
  color: var(--whisper-ink);
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.composer-action, .composer-send { min-width: 44px; border-radius: 999px; }
.composer-action:not(:disabled):hover { border-color: var(--whisper-violet); color: var(--whisper-violet-deep); }
.composer-send:not(:disabled) { border-color: transparent; color: var(--whisper-surface); background: linear-gradient(135deg, var(--whisper-blue-deep), var(--whisper-violet-deep)); }
.composer-send:not(:disabled):hover { filter: brightness(1.1); color: var(--whisper-surface); }
.composer-send:disabled { border-color: transparent; background: var(--whisper-mist-deep); color: var(--agent-muted); }
.composer-status { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; margin: 8px 8px 0; color: var(--agent-muted); font-size: 12px; }
.composer-count { margin-inline-start: auto; font-variant-numeric: tabular-nums; }
.composer-count.input-over-limit { color: var(--whisper-danger); }

.header-button:focus-visible, .header-link:focus-visible, .thinking-button:focus-visible,
.composer-action:focus-visible, .composer-send:focus-visible { outline: 2px solid var(--whisper-violet); outline-offset: 2px; }
@media (max-width: 767px) {
  .agent-header { padding: 8px 12px; }
  .agent-feedback { padding: 8px 16px; }
  .agent-alert { margin: 0 16px 8px; }
  .agent-composer { padding-inline: 16px; }
  .composer-card { padding: 8px; }
  .composer-shortcut { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .composer-card, .composer-bar button { transition: none; }
  .refresh-button.refreshing .app-icon { animation: none; opacity: 0.55; }
}
</style>
