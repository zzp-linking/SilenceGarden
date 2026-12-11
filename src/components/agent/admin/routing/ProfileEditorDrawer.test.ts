import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { agentProfileAdmin, type ProfileCapabilities } from '@/api/agentProfileAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import ProfileEditorDrawer from './ProfileEditorDrawer.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const capabilitiesFixture: ProfileCapabilities = {
  tools_available: true,
  builtin_tools: [
    { name: 'knowledge_search', label: '知识库检索', enabled: true, ready: true, revision: 1 },
    { name: 'web_search', label: '联网搜索', enabled: false, ready: true, revision: 1, reason: '全局已停用' }
  ],
  knowledge_available: true,
  knowledge_bases: [
    {
      id: '01900000-0000-7000-8000-000000000011',
      name: '前端知识库',
      description: 'Vue 与 TS 文档',
      revision: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z'
    }
  ],
  mcp_available: true,
  mcp_services: []
}

it('校验 300 字路由描述与 8 KB 提示词上限，展示平台底线只读说明并回传保存 warnings', async () => {
  installAntdEnvironment()
  const createSpy = vi.spyOn(agentProfileAdmin, 'create').mockResolvedValue({
    profile: {
      id: '01900000-0000-7000-8000-000000000201',
      agent_key: 'frontend_master',
      display_name: '前端大师',
      description: '',
      route_criteria: '专注前端开发与工程化问题',
      system_prompt: '你是前端专家，使用 [[cite:custom]] 标注',
      tool_prompt: '',
      behavior_mode: 'direct',
      builtin_tools: ['knowledge_search', 'web_search', 'web_fetch', 'history_recall'],
      knowledge_scope_mode: 'inherit',
      knowledge_base_ids: [],
      mcp_bindings: [],
      is_default: false,
      enabled: false,
      sort_order: 100,
      revision: 1,
      created_by: 'admin',
      updated_by: 'admin',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z'
    },
    warnings: [
      {
        field: 'system_prompt',
        code: 'custom_cite_syntax',
        message: '检测到自定义 [[cite: 引用标记写法，建议移除以免冲突。'
      }
    ]
  })

  const wrapper = mount(ProfileEditorDrawer, {
    props: {
      open: false,
      profile: null,
      capabilities: capabilitiesFixture,
      loadingCapabilities: false
    },
    attachTo: document.body,
    global: { plugins: antdPlugins }
  })

  try {
    await wrapper.setProps({ open: true })
    await nextTick()

    expect(document.body.textContent).toContain('平台强制协议底线（系统只读自动注入，优先级高于自定义人设）')
    expect(document.body.textContent).toContain('全局已停用')

    const nameInput = document.body.querySelector<HTMLInputElement>('#profile-display-name')!
    const keyInput = document.body.querySelector<HTMLInputElement>('#profile-agent-key')!
    const criteriaInput = document.body.querySelector<HTMLTextAreaElement>('#profile-route-criteria')!
    const sysInput = document.body.querySelector<HTMLTextAreaElement>('#profile-system-prompt')!

    nameInput.value = '前端大师'
    nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    keyInput.value = 'frontend_master'
    keyInput.dispatchEvent(new Event('input', { bubbles: true }))

    // 1. 超过 300 字时触发前端拦截
    criteriaInput.value = '测'.repeat(301)
    criteriaInput.dispatchEvent(new Event('input', { bubbles: true }))
    sysInput.value = '你是前端专家'
    sysInput.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    expect(document.body.textContent).toContain('301 / 300 字')
    const saveBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(btn =>
      btn.textContent?.includes('保存 Agent 档案')
    )!
    saveBtn.click()
    await flushPromises()
    expect(createSpy).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('不能超过 300 字')

    // 2. 恢复合法路由描述，测试系统提示词超过 8192 字节时拦截
    criteriaInput.value = '专注前端开发与工程化问题'
    criteriaInput.dispatchEvent(new Event('input', { bubbles: true }))
    sysInput.value = 'a'.repeat(8193)
    sysInput.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    expect(document.body.textContent).toContain('8193 / 8192 字节')
    saveBtn.click()
    await flushPromises()
    expect(createSpy).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('不能超过 8 KB')

    // 3. 恢复合法长度后提交成功并向父组件透传 warnings
    sysInput.value = '你是前端专家，使用 [[cite:custom]] 标注'
    sysInput.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    saveBtn.click()
    await flushPromises()

    expect(createSpy).toHaveBeenCalledTimes(1)
    const savedEvents = wrapper.emitted('saved')
    expect(savedEvents).toHaveLength(1)
    expect(savedEvents![0][0]).toMatchObject({
      warnings: [{ code: 'custom_cite_syntax' }]
    })
  } finally {
    wrapper.unmount()
  }
})
