import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { expect, it, vi } from 'vitest'
import { agentChatApi } from '@/api/agentChat'
import { STARTER_PROMPTS } from '@/components/agent/chat/starterPrompts'
import type { AgentChat, AgentEvent, AgentRun } from '@/features/agent/chat/model'
import { useAgentChatStore } from '@/stores/agent/chat'
import { useUserStore } from '@/stores/user'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import Chat from './Chat.vue'

/** 切回浏览器不读取工作区，首次进入和手动刷新仍然读取。 */
it('窗口重新聚焦不刷新会话，页头按钮仍可刷新', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  const store = useAgentChatStore(pinia)
  const restore = vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Chat }] })
  await router.push('/?chat=first')
  const wrapper = mount(Chat, {
    global: { plugins: [pinia, router, ...antdPlugins], stubs: { SessionSidebar: true, MessageList: true } },
  })
  try {
    expect(restore).toHaveBeenCalledTimes(1)
    expect(restore).toHaveBeenCalledWith('first')
    window.dispatchEvent(new Event('focus'))
    expect(restore).toHaveBeenCalledTimes(1)

    await wrapper.get('button[aria-label="刷新会话"]').trigger('click')
    expect(restore).toHaveBeenCalledTimes(2)
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 对话页保持黑盒无感：不渲染 MCP 开关与深度思考按钮，直接通过 store.send() 发送。 */
it('输入区移除 MCP 开关与深度思考按钮，保持黑盒发送交互', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useAgentChatStore()
  store.bootstrap = {
    instance_id: 'test-instance',
    available: true,
    model: { model: 'deepseek-chat', thinking_enabled: false, thinking_allowed: true },
    limits: { max_input_bytes: 16384, user_concurrency: 2, user_max_chats: 12, max_messages: 128 },
  }
  store.chats.first = { chat_id: 'first', title: '第一个会话', revision: 1, updated_at: '', thinking_preference: true, messages: [] }
  store.chats.second = { chat_id: 'second', title: '第二个会话', revision: 1, updated_at: '', messages: [] }
  vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const send = vi.spyOn(store, 'send').mockResolvedValue(undefined)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Chat }] })
  await router.push('/')
  const wrapper = mount(Chat, {
    attachTo: document.body,
    global: { plugins: [pinia, router, ...antdPlugins], stubs: { SessionSidebar: true, MessageList: true } },
  })
  try {
    store.selected = 'first'
    await nextTick()

    /** 用指定的 text 更新草稿后走表单发送。 */
    async function submit(text: string) {
      await wrapper.get('textarea').setValue(text)
      await wrapper.get('form').trigger('submit')
    }

    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="MCP 工具设置"]').exists()).toBe(false)
    expect(wrapper.find('.thinking-button').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('MCP 工具')
    expect(wrapper.text()).not.toContain('深度思考')
    expect(wrapper.text()).not.toContain('当前模型未允许深度思考')
    expect(wrapper.get('#agent-composer-status').text()).toContain('Enter 发送 · Ctrl + Enter 换行')
    expect(wrapper.get('#agent-composer-status').text()).toContain('0 / 16384 字节')

    await submit('默认发送')
    expect(send).toHaveBeenLastCalledWith()

    store.selected = 'second'
    await nextTick()
    await submit('切换会话后发送')
    expect(send).toHaveBeenLastCalledWith()
    expect(send).toHaveBeenCalledTimes(2)
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 用实际 SSE 订阅验证提示的消息归属和结束后的界面状态。 */
it('在当前助手回复内更新工具活动、执行步骤和重连入口', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useAgentChatStore()
  store.bootstrap = {
    instance_id: 'test-instance', available: true,
    limits: { max_input_bytes: 16384, user_concurrency: 2, user_max_chats: 12, max_messages: 128 },
  }
  const run: AgentRun = {
    instance_id: 'test-instance', chat_id: 'first', run_id: 'run', user_message_id: 'question', message_id: 'reply',
    answer: '', reasoning: '', event_seq: 0, status: 'running', activity: 'summarizing', persistence_status: 'pending',
    model: { id: 'model', name: '测试模型', provider: 'deepseek', model: 'deepseek-flash', thinking_enabled: false,
      max_output_tokens: 4096, context_budget_tokens: 8192, enabled: true, revision: 1,
      has_api_key: true, credential_available: true, updated_at: '' },
  }
  const chat: AgentChat = {
    chat_id: 'first', title: '当前会话', revision: 1, updated_at: '', current_run_id: run.run_id,
    messages: [
      { message_id: 'old', message_seq: 1, run_id: 'old-run', role: 'assistant', text: '历史回答', reasoning: '', status: 'completed' },
      { message_id: 'question', message_seq: 2, run_id: run.run_id, role: 'user', text: '本轮问题', reasoning: '', status: 'completed' },
      { message_id: 'reply', message_seq: 3, run_id: run.run_id, role: 'assistant', text: '', reasoning: '', status: 'running' },
    ],
  }
  store.chats.second = { chat_id: 'second', title: '另一个会话', revision: 1, updated_at: '' }
  // 用内存流逐帧模拟服务端事件，不依赖模型和网络。
  const stream = new TransformStream<Uint8Array>()
  const writer = stream.writable.getWriter()
  const encoder = new TextEncoder()
  let sequence = 0 // 运行内单调递增的事件游标。
  /** type 和 payload 按真实 SSE 协议发送，供订阅更新助手消息。 */
  async function publish(type: AgentEvent['type'], payload: AgentEvent['payload']) {
    const { instance_id, chat_id, run_id } = run
    const event: AgentEvent = { v: 1, instance_id, chat_id, run_id, seq: ++sequence, type, payload }
    await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    await flushPromises()
  }
  vi.spyOn(agentChatApi, 'get').mockResolvedValue(chat)
  vi.spyOn(agentChatApi, 'run').mockResolvedValue(run)
  vi.spyOn(agentChatApi, 'events').mockResolvedValue(new Response(stream.readable, { headers: { 'Content-Type': 'text/event-stream' } }))
  vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const reconnect = vi.spyOn(store, 'reconnect').mockResolvedValue(undefined)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Chat }] })
  await router.push('/')
  await store.select('first')
  const wrapper = mount(Chat, { global: { plugins: [pinia, router, ...antdPlugins], stubs: { SessionSidebar: true } } })
  try {
    const [history, reply] = wrapper.findAll('.agent-message.assistant')
    expect(reply.get('[role="status"]').text()).toBe('正在整理上下文')
    expect(history.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('.agent-feedback').exists()).toBe(false)

    await publish('run.activity', { activity: 'routing' })
    expect(reply.get('.reply-progress-label').text()).toBe('正在思考')
    await publish('run.tools_ready', { tool_notice: '部分外部工具不可用，已降级继续' })
    expect(reply.get('.reply-tool-notice').text()).toBe('部分外部工具不可用，已降级继续')

    await publish('run.activity', { activity: 'tool_running', tool_name: 'web_search' })
    expect(reply.get('.reply-progress-label').text()).toBe('正在搜索网页')
    expect(reply.get('.reply-tool-notice').text()).toBe('部分外部工具不可用，已降级继续')
    expect(reply.text()).not.toContain('生成中')
    await publish('run.tools_ready', { tool_notice: '' })
    expect(reply.find('.reply-tool-notice').exists()).toBe(false)
    expect(reply.get('[role="status"]').text()).toBe('正在搜索网页')
    await publish('run.plan', { plan_version: 1, steps: [
      { step_id: 1, kind: 'search', status: 'running' }, { step_id: 2, kind: 'answer', status: 'pending' },
    ] })
    expect(wrapper.findAll('.run-plan')).toHaveLength(1)
    expect(reply.get('.run-plan').text()).toContain('搜索网页')

    store.selected = 'second'
    await nextTick()
    expect(wrapper.find('.reply-progress').exists()).toBe(false)
    store.selected = 'first'
    store.connections[run.run_id] = 'failed'
    await nextTick()
    const currentReply = wrapper.findAll('.agent-message.assistant')[1]
    expect(currentReply.get('[role="status"]').text()).toContain('连接恢复失败')
    await currentReply.get('.reply-progress button').trigger('click')
    expect(reconnect).toHaveBeenCalledWith(run.run_id)

    store.connections[run.run_id] = 'connected'
    const plan = currentReply.get<HTMLDetailsElement>('.run-plan')
    plan.element.open = true
    await publish('answer.delta', { text: '本轮回答' })
    await publish('generation.completed', { status: 'completed', persistence_status: 'saving' })
    expect(currentReply.get('[role="status"]').text()).toBe('正在保存本轮记录')
    await publish('persistence.saved', { persistence_status: 'saved' })
    expect(currentReply.find('.reply-progress').exists()).toBe(false)
    expect(wrapper.find('.agent-feedback').exists()).toBe(false)
    expect(currentReply.text()).toContain('本轮回答')
    expect(currentReply.get('.message-state').text()).toBe('已完成')
    expect(currentReply.get<HTMLDetailsElement>('.run-plan').element.open).toBe(true)
  } finally {
    wrapper.unmount()
    await writer.close().catch(() => undefined)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 演示账号首次登录需要改密时，暂缓读取工作区并在改密完成后自动恢复，同时不展示管理员入口。 */
it('演示账号待改密时暂缓恢复工作区，改密完成后自动加载且隐藏模型管理入口', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  setActivePinia(pinia)
  const userStore = useUserStore()
  userStore.setSession({
    user: { id: 'demo-1', account: 'demo_user', role: 'demo_user' },
    must_change_password: true,
  })
  const store = useAgentChatStore()
  const restore = vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div>home</div>' } },
      { path: '/agent/chat', component: Chat },
    ],
  })
  await router.push('/agent/chat?chat=first')
  await router.isReady()

  const wrapper = mount(Chat, {
    global: {
      plugins: [pinia, router, ...antdPlugins],
      stubs: { SessionSidebar: true, MessageList: true, AccountMenu: true, ToastHost: true },
    },
  })
  try {
    expect(restore).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('返回首页')
    expect(wrapper.text()).not.toContain('模型管理')
    expect(wrapper.find('account-menu-stub').exists()).toBe(true)

    userStore.setSession({
      user: { id: 'demo-1', account: 'demo_user', role: 'demo_user' },
      must_change_password: false,
    })
    await flushPromises()
    expect(restore).toHaveBeenCalledTimes(1)
    expect(restore).toHaveBeenCalledWith('first')
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 新会话展示 4 张场景引导卡片，点击仅填充输入内容不自动发送，有历史消息后隐藏。 */
it('空会话展示 4 张引导卡片，点击后填充输入框等待用户手动发送', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useAgentChatStore()
  store.bootstrap = {
    instance_id: 'test-instance',
    available: true,
    model: { model: 'deepseek-chat', thinking_enabled: false, thinking_allowed: true },
    limits: { max_input_bytes: 16384, user_concurrency: 2, user_max_chats: 12, max_messages: 128 },
  }
  store.chats.fresh = { chat_id: 'fresh', title: '新会话', revision: 1, updated_at: '', messages: [] }
  store.chats.withHistory = {
    chat_id: 'withHistory',
    title: '历史会话',
    revision: 1,
    updated_at: '',
    messages: [{ message_id: 'm1', message_seq: 1, run_id: 'r1', role: 'user', text: '已有提问', reasoning: '', status: 'completed' }],
  }
  store.selected = 'fresh'
  vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const send = vi.spyOn(store, 'send').mockResolvedValue(undefined)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Chat }] })
  await router.push('/')

  const wrapper = mount(Chat, {
    attachTo: document.body,
    global: { plugins: [pinia, router, ...antdPlugins], stubs: { SessionSidebar: true, MessageList: true } },
  })
  try {
    const cards = wrapper.findAll('button.starter-card')
    expect(cards).toHaveLength(4)

    await cards[0].trigger('click')
    await nextTick()

    const textarea = wrapper.get<HTMLTextAreaElement>('#agent-input')
    expect(textarea.element.value).toBe(STARTER_PROMPTS[0].prompt)
    expect(store.drafts.fresh).toBe(STARTER_PROMPTS[0].prompt)
    expect(document.activeElement).toBe(textarea.element)
    expect(send).not.toHaveBeenCalled()

    await wrapper.get('form').trigger('submit')
    expect(send).toHaveBeenCalledTimes(1)

    store.selected = 'withHistory'
    await nextTick()
    expect(wrapper.findAll('button.starter-card')).toHaveLength(0)
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 按 Enter 直接发送（输入法组词期间除外），按 Ctrl+Enter 在光标处插入换行而不发送。 */
it('输入框支持按 Enter 直接发送、按 Ctrl+Enter 换行，输入法组词回车不误发', async () => {
  installAntdEnvironment()
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useAgentChatStore()
  store.bootstrap = {
    instance_id: 'test-instance',
    available: true,
    model: { model: 'deepseek-chat', thinking_enabled: false, thinking_allowed: true },
    limits: { max_input_bytes: 16384, user_concurrency: 2, user_max_chats: 12, max_messages: 128 },
  }
  store.chats.first = { chat_id: 'first', title: '快捷键会话', revision: 1, updated_at: '', messages: [] }
  store.selected = 'first'
  vi.spyOn(store, 'restore').mockResolvedValue(undefined)
  const send = vi.spyOn(store, 'send').mockResolvedValue(undefined)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Chat }] })
  await router.push('/')

  const wrapper = mount(Chat, {
    attachTo: document.body,
    global: { plugins: [pinia, router, ...antdPlugins], stubs: { SessionSidebar: true, MessageList: true } },
  })
  try {
    const textarea = wrapper.get<HTMLTextAreaElement>('#agent-input')
    await textarea.setValue('第一行第二行')
    textarea.element.setSelectionRange(3, 3)

    // 1. Ctrl+Enter：在光标位置插入换行且不触发发送
    await textarea.trigger('keydown', { key: 'Enter', ctrlKey: true })
    await nextTick()
    expect(store.drafts.first).toBe('第一行\n第二行')
    expect(textarea.element.value).toBe('第一行\n第二行')
    expect(textarea.element.selectionStart).toBe(4)
    expect(send).not.toHaveBeenCalled()

    // 2. 输入法组词期间按 Enter：不触发发送
    await textarea.trigger('keydown', { key: 'Enter', isComposing: true })
    expect(send).not.toHaveBeenCalled()

    // 3. Shift+Enter：不触发发送
    await textarea.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(send).not.toHaveBeenCalled()

    // 4. 普通 Enter：直接发送
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
