import { Select } from 'ant-design-vue'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { agentRoutingAdmin, type RoutingTestResult } from '@/api/agentRoutingAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import type { RoutingPanelDraft } from './RoutingConfigPanel.vue'
import RoutingTestPanel from './RoutingTestPanel.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const testResultFixture: RoutingTestResult = {
  route_source: 'sticky_fallback',
  fallback_reason: 'low_confidence',
  selected_agent: {
    id: '01900000-0000-7000-8000-000000000402',
    agent_key: 'travel_planner',
    display_name: '旅游规划师',
    description: '',
    route_criteria: '旅游攻略与出行规划',
    system_prompt: '你是旅游规划师。',
    tool_prompt: '',
    behavior_mode: 'clarify_first',
    builtin_tools: ['web_search', 'image_search', 'ask_user'],
    knowledge_scope_mode: 'inherit',
    knowledge_base_ids: [],
    mcp_bindings: [],
    is_default: false,
    enabled: true,
    sort_order: 20,
    revision: 1,
    created_by: 'admin',
    updated_by: 'admin',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z'
  },
  predicted_agent_key: 'frontend_master',
  confidence: 0.42,
  threshold: 0.65,
  probabilities: {
    frontend_master: 0.42,
    travel_planner: 0.35,
    base_assistant: 0.23
  },
  provider_request_id: 'req-sysone-001',
  latency_ms: 184,
  effective_tools: ['web_search', 'ask_user', 'report_plan'],
  effective_mcp_tools: ['mcp_baidu_map_search'],
  omitted_warnings: ['image_search 当前已在全局停用，已自动剔除'],
  prompt_warnings: [],
  behavior_applied: 'clarify_first',
  protocol_sections: ['core', 'retrieval', 'mcp', 'plan', 'ask_user'],
  message_sequence_preview: [
    { role: 'system', label: '系统提示词（System Message）', content: '你是旅游规划师。' },
    { role: 'user', label: '本轮用户输入', content: '第二天改去熊猫基地' },
    { role: 'instruction', label: 'ADK 工具与平台强制协议指令（Instruction）', content: '【平台强制协议】...' }
  ],
  assembled_system_prompt: '你是旅游规划师。',
  assembled_tool_prompt: '【平台强制协议】...',
  estimated_prompt_tokens: 42000,
  model_context_budget: 262144,
  token_estimate: {
    system_tokens: 2000,
    tool_tokens: 40000,
    total_tokens: 42000,
    context_budget: 262144,
    ratio: 0.1602,
    exceeds_warning: true,
    warning_message: '当前三层拼装提示词占比已超过 15% 建议阈值。',
    estimator: 'conservative'
  }
}

it('支持未保存草稿测试、改地址缺密钥拦截，以及概率条、阈值线、降级徽标与 Token 占比预览', async () => {
  installAntdEnvironment()
  const testSpy = vi.spyOn(agentRoutingAdmin, 'testRouting').mockResolvedValue(testResultFixture)

  const blockedDraft: RoutingPanelDraft = {
    hasChanges: true,
    targetChanged: true,
    credentialAction: 'replace',
    apiKey: '',
    override: { workspace_id: 'llm-changed', confidence_threshold: 0.65 }
  }
  const validDraft: RoutingPanelDraft = {
    hasChanges: true,
    targetChanged: true,
    credentialAction: 'replace',
    apiKey: 'sk-draft-secret',
    override: { workspace_id: 'llm-changed', api_key: 'sk-draft-secret', confidence_threshold: 0.65 }
  }

  const wrapper = mount(RoutingTestPanel, {
    props: {
      enabledAgents: [
        { id: '1', agent_key: 'base_assistant', display_name: '通用全能助手', route_criteria: '通用', is_default: true },
        { id: '2', agent_key: 'travel_planner', display_name: '旅游规划师', route_criteria: '旅游', is_default: false }
      ],
      draft: blockedDraft
    },
    global: { plugins: antdPlugins }
  })

  try {
    expect(wrapper.text()).toContain('决策模型测试')

    await wrapper.get<HTMLTextAreaElement>('#test-input-text').setValue('第二天改去熊猫基地')
    wrapper.findComponent(Select).vm.$emit('update:value', 'travel_planner')
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await nextTick()

    // 1. 草稿改地址但未填临时密钥时应阻止试跑
    const runBtn = () => wrapper.findAll('button').find(btn => btn.text().includes('执行决策模型测试'))!
    expect(wrapper.text()).toContain('请先在左侧输入临时 API Key')
    expect(runBtn().attributes('disabled')).toBeDefined()

    // 2. 补充草稿密钥后允许执行决策模型测试并透传 draft_override
    await wrapper.setProps({ draft: validDraft })
    await nextTick()
    expect(runBtn().attributes('disabled')).toBeUndefined()

    await runBtn().trigger('click')
    await flushPromises()

    expect(testSpy).toHaveBeenCalledTimes(1)
    expect(testSpy.mock.calls[0][0]).toMatchObject({
      input_text: '第二天改去熊猫基地',
      previous_agent_key: 'travel_planner',
      draft_override: { workspace_id: 'llm-changed', api_key: 'sk-draft-secret' }
    })

    // 3. 验证结论卡片、降级原因、概率条与阈值线、生效与剔除工具、Token 超 15% 预警
    expect(wrapper.text()).toContain('粘性降级（沿用上轮）')
    expect(wrapper.text()).toContain('low_confidence')
    expect(wrapper.text()).toContain('42.0%')
    expect(wrapper.find('.prob-threshold-line').attributes('style')).toContain('left: 65%')
    expect(wrapper.text()).toContain('mcp_baidu_map_search')
    expect(wrapper.text()).toContain('image_search 当前已在全局停用')
    expect(wrapper.text()).toContain('42000')
    expect(wrapper.text()).toContain('已超过 15% 建议阈值')
  } finally {
    wrapper.unmount()
  }
})
