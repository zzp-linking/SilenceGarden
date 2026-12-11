import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { agentRoutingAdmin, type RoutingConfigSnapshot } from '@/api/agentRoutingAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import { ALIYUN_REGION_OPTIONS } from './labels'
import RoutingConfigPanel from './RoutingConfigPanel.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function buildSnapshot(agentCount = 2): RoutingConfigSnapshot {
  const agents = Array.from({ length: agentCount }, (_, idx) => ({
    id: `01900000-0000-7000-8000-0000000003${String(idx).padStart(2, '0')}`,
    agent_key: idx === 0 ? 'base_assistant' : `expert_${idx}`,
    display_name: idx === 0 ? '通用全能助手' : `专家 ${idx}`,
    route_criteria: '适用场景描述',
    is_default: idx === 0
  }))
  return {
    config: {
      enabled: true,
      provider: 'aliyun_systemone',
      endpoint: '',
      workspace_id: 'llm-old-ws',
      region: 'cn-beijing',
      model_name: 'decision-model',
      has_api_key: true,
      credential_available: true,
      decision_instructions: '根据上下文选择最合适专家。',
      confidence_threshold: 0.65,
      timeout_ms: 1500,
      context_recent_turns: 2,
      extra_questions: [],
      log_input_preview: true,
      log_retention_days: 30,
      revision: 4,
      updated_by: 'admin',
      updated_at: '2026-12-01T00:00:00Z'
    },
    enabled_agent_count: agentCount,
    enabled_agents: agents,
    default_agent: agents[0],
    discrimination_warning:
      agentCount > 10 ? `当前已启用 ${agentCount} 个专家 Agent（超过建议上限 10 个），启用专家过多可能降低决策模型区分度。` : undefined
  }
}

it('修改接入地址或 Workspace 时强制联动要求重输 API Key，输入新密钥后才允许保存并立即清空密码框', async () => {
  installAntdEnvironment()
  const updateSpy = vi.spyOn(agentRoutingAdmin, 'updateConfig').mockResolvedValue({
    ...buildSnapshot().config,
    workspace_id: 'llm-new-ws',
    revision: 5
  })

  const wrapper = mount(RoutingConfigPanel, {
    props: { snapshot: buildSnapshot(11), loading: false },
    global: {
      plugins: antdPlugins,
      stubs: { RouterLink: { template: '<a><slot /></a>' } }
    }
  })

  try {
    // 1. 超过 10 个启用 Agent 时展示区分度提醒与隐私提示
    expect(wrapper.text()).toContain('超过建议上限 10 个')
    expect(wrapper.text()).toContain('隐私与第三方处理说明')
    expect(wrapper.text()).toContain('阿里云百炼决策服务')

    const saveBtn = () =>
      wrapper.findAll('button').find(btn => btn.text().includes('保存路由配置'))!
    expect(saveBtn().attributes('disabled')).toBeUndefined()

    // 2. 修改 Workspace ID 后：保留选项被禁用，自动切换为替换，且未输入新密钥时保存按钮禁用
    const wsInput = wrapper.get<HTMLInputElement>('#routing-workspace-id')
    await wsInput.setValue('llm-new-ws')
    await nextTick()

    expect(wrapper.text()).toContain('禁止沿用旧密钥，请重新输入 API Key')
    expect(wrapper.get<HTMLInputElement>('input[type="radio"][value="keep"]').element.disabled).toBe(true)
    expect(saveBtn().attributes('disabled')).toBeDefined()

    // 3. 输入新 API Key 后允许保存并提交 replace + api_key，保存后清空输入框
    const keyInput = wrapper.get<HTMLInputElement>('#routing-api-key')
    await keyInput.setValue('sk-fresh-test-key')
    await nextTick()
    expect(saveBtn().attributes('disabled')).toBeUndefined()

    await saveBtn().trigger('click')
    await flushPromises()

    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(updateSpy.mock.calls[0][0]).toMatchObject({
      revision: 4,
      workspace_id: 'llm-new-ws',
      credential_action: 'replace',
      api_key: 'sk-fresh-test-key'
    })
    // 保存成功后切回保留态并清空草稿密码，再次选择替换时密码框为空
    expect(wrapper.find('#routing-api-key').exists()).toBe(false)
    await wrapper.get('input[type="radio"][value="replace"]').setValue(true)
    await nextTick()
    expect(wrapper.get<HTMLInputElement>('#routing-api-key').element.value).toBe('')
    expect(wrapper.emitted('saved')).toHaveLength(1)
  } finally {
    wrapper.unmount()
  }
})

it('地域下拉每个选项均有非空 value，选择华东2（上海）不会崩溃且联动要求重输 API Key', async () => {
  installAntdEnvironment()
  expect(ALIYUN_REGION_OPTIONS.every(opt => typeof opt.value === 'string' && opt.value.length > 0)).toBe(true)
  expect(ALIYUN_REGION_OPTIONS.find(opt => opt.value === 'cn-shanghai')).toBeTruthy()

  const wrapper = mount(RoutingConfigPanel, {
    props: { snapshot: buildSnapshot(2), loading: false },
    global: {
      plugins: antdPlugins,
      stubs: { RouterLink: { template: '<a><slot /></a>' } }
    }
  })

  try {
    // 模拟从地域下拉选择「华东2（上海）」（cn-shanghai）
    const shanghaiOption = ALIYUN_REGION_OPTIONS.find(opt => opt.label.includes('上海'))!
    const regionSelect = wrapper.findComponent({ name: 'ASelect' })
    await regionSelect.vm.$emit('update:value', shanghaiOption.value)
    await nextTick()

    expect(wrapper.text()).toContain('llm-old-ws.cn-shanghai.maas.aliyuncs.com')
    expect(wrapper.text()).toContain('禁止沿用旧密钥，请重新输入 API Key')
    const saveBtn = wrapper.findAll('button').find(btn => btn.text().includes('保存路由配置'))!
    expect(saveBtn.attributes('disabled')).toBeDefined()
  } finally {
    wrapper.unmount()
  }
})
