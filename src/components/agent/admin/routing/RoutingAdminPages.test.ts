import { Select } from 'ant-design-vue'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { agentProfileAdmin, type AgentProfileItem } from '@/api/agentProfileAdmin'
import { agentRoutingAdmin, type RoutingLog } from '@/api/agentRoutingAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import AgentProfiles from '@/views/admin/agent/AgentProfiles.vue'
import AgentRoutingLogs from '@/views/admin/agent/AgentRoutingLogs.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const defaultProfileItem: AgentProfileItem = {
  id: '01900000-0000-7000-8000-000000000001',
  agent_key: 'base_assistant',
  display_name: '通用全能助手',
  description: '系统唯一默认兜底助手',
  route_criteria: '日常通用问答与兜底请求',
  system_prompt: '你是全能助手。',
  tool_prompt: '',
  behavior_mode: 'direct',
  builtin_tools: ['knowledge_search', 'web_search'],
  knowledge_scope_mode: 'inherit',
  knowledge_base_ids: [],
  mcp_bindings: [],
  is_default: true,
  enabled: true,
  sort_order: 10,
  revision: 1,
  created_by: 'system',
  updated_by: 'system',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  unavailable_warnings: ['内置工具 联网搜索（web_search）当前已在全局停用']
}

const expertProfileItem: AgentProfileItem = {
  ...defaultProfileItem,
  id: '01900000-0000-7000-8000-000000000002',
  agent_key: 'frontend_master',
  display_name: '前端大师',
  description: '前端开发专家',
  is_default: false,
  enabled: true,
  sort_order: 20,
  unavailable_warnings: []
}

it('AgentProfiles 强制保护默认兜底禁用停用与删除，并展示全局不可用告警角标', async () => {
  installAntdEnvironment()
  vi.spyOn(agentProfileAdmin, 'list').mockResolvedValue({
    items: [defaultProfileItem, expertProfileItem]
  })
  vi.spyOn(agentProfileAdmin, 'capabilities').mockResolvedValue({
    tools_available: true,
    builtin_tools: [],
    knowledge_available: true,
    knowledge_bases: [],
    mcp_available: true,
    mcp_services: []
  })

  const wrapper = mount(AgentProfiles, {
    global: { plugins: antdPlugins }
  })

  try {
    await flushPromises()

    expect(wrapper.text()).toContain('默认兜底')
    expect(wrapper.text()).toContain('1 项全局不可用告警')

    const rows = wrapper.findAll('tbody tr.ant-table-row')
    expect(rows).toHaveLength(2)

    // 默认兜底行：启用开关禁用、删除按钮禁用
    const defaultSwitch = rows[0].get('button[role="switch"]')
    expect(defaultSwitch.attributes('disabled')).toBeDefined()
    const defaultDeleteBtn = rows[0].findAll('button').find(btn => btn.text().replace(/\s+/g, '').includes('删除'))!
    expect(defaultDeleteBtn.attributes('disabled')).toBeDefined()

    // 普通专家行：启用开关可用、删除按钮可用且存在设为默认按钮
    const expertSwitch = rows[1].get('button[role="switch"]')
    expect(expertSwitch.attributes('disabled')).toBeUndefined()
    const expertDeleteBtn = rows[1].findAll('button').find(btn => btn.text().replace(/\s+/g, '').includes('删除'))!
    expect(expertDeleteBtn.attributes('disabled')).toBeUndefined()
    expect(rows[1].text()).toContain('设为默认')
  } finally {
    wrapper.unmount()
  }
})

it('AgentRoutingLogs 展示同会话切换率统计、支持多维筛选并打开详情抽屉', async () => {
  installAntdEnvironment()
  const sampleLog: RoutingLog = {
    id: '01900000-0000-7000-8000-000000000901',
    owner_id: 'user-1',
    chat_id: '01900000-0000-7000-8000-000000000801',
    run_id: '01900000-0000-7000-8000-000000000802',
    input_preview: '用 Vue 3 写一个表单校验组件',
    previous_agent_key: 'travel_planner',
    route_source: 'decision_model',
    selected_agent_id: expertProfileItem.id,
    selected_agent_key: 'frontend_master',
    selected_agent_name: '前端大师',
    selected_agent_revision: 3,
    predicted_agent_key: 'frontend_master',
    confidence: 0.91,
    probabilities: {
      frontend_master: 0.91,
      travel_planner: 0.05,
      base_assistant: 0.04
    },
    provider_request_id: 'req-log-123',
    latency_ms: 142,
    created_at: '2026-12-01T10:00:00Z'
  }

  const listSpy = vi.spyOn(agentRoutingAdmin, 'listLogs').mockResolvedValue({
    items: [sampleLog],
    next_cursor: 'cursor-page-2',
    summary: {
      total_count: 10,
      decision_hit_count: 7,
      decision_hit_rate: 0.7,
      sticky_fallback_count: 2,
      sticky_fallback_rate: 0.2,
      fallback_count: 1,
      fallback_rate: 0.1,
      avg_latency_ms: 158.4,
      multi_turn_count: 5,
      agent_switch_count: 2,
      agent_switch_rate: 0.4
    }
  })
  const getSpy = vi.spyOn(agentRoutingAdmin, 'getLog').mockResolvedValue(sampleLog)

  const wrapper = mount(AgentRoutingLogs, {
    attachTo: document.body,
    global: { plugins: antdPlugins }
  })

  try {
    await flushPromises()

    // 验证顶部统计条（含同会话切换率 40.0%）
    expect(wrapper.text()).toContain('总决策次数')
    expect(wrapper.text()).toContain('70.0%')
    expect(wrapper.text()).toContain('30.0%')
    expect(wrapper.text()).toContain('同会话切换率')
    expect(wrapper.text()).toContain('40.0%')
    expect(wrapper.text()).toContain('158.4 ms')

    // 触发多维筛选
    const agentInput = wrapper.get<HTMLInputElement>('input[placeholder*="Agent Key"]')
    await agentInput.setValue('frontend_master')
    wrapper.findComponent(Select).vm.$emit('update:value', 'decision_model')
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await nextTick()

    const queryBtn = wrapper.findAll('button').find(btn => btn.text().replace(/\s+/g, '') === '查询')!
    await queryBtn.trigger('click')
    await flushPromises()

    expect(listSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        agent_key: 'frontend_master',
        route_source: 'decision_model',
        fallback_only: true
      }),
      expect.any(AbortSignal)
    )

    // 打开日志详情抽屉
    const detailBtn = wrapper.findAll('button').find(btn => btn.text().includes('查看详情'))!
    await detailBtn.trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith(sampleLog.id)
    expect(document.body.textContent).toContain('路由决策日志详情')
    expect(document.body.textContent).toContain('req-log-123')
    expect(document.body.textContent).toContain('91.0%')
    expect(document.body.textContent).toContain('用 Vue 3 写一个表单校验组件')
  } finally {
    wrapper.unmount()
  }
})
