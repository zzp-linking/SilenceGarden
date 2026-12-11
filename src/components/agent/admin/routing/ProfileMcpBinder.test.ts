import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { MCPServiceCapability } from '@/api/agentProfileAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import ProfileMcpBinder from './ProfileMcpBinder.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function buildService(overrides: Partial<MCPServiceCapability> = {}): MCPServiceCapability {
  return {
    id: '01900000-0000-7000-8000-000000000101',
    service_key: 'baidu_map',
    display_name: '百度地图',
    transport: 'streamable_http',
    endpoint: 'https://mcp.map.example/mcp',
    auth_mode: 'query',
    query_params: [],
    timeout_ms: 10000,
    enabled: true,
    revision: 2,
    connection_revision: 1,
    discovered_connection_revision: 1,
    has_credential: true,
    tools_revision: 2,
    tools: [
      {
        id: 't1',
        raw_name: 'map_search',
        model_name: 'mcp_baidu_map_1111',
        description: '搜索地点与POI信息',
        input_schema: {},
        status: 'available',
        approved: true
      },
      {
        id: 't2',
        raw_name: 'map_route',
        model_name: 'mcp_baidu_map_2222',
        description: '规划驾车或步行路线',
        input_schema: {},
        status: 'missing',
        approved: false
      },
      {
        id: 't3',
        raw_name: 'map_weather',
        model_name: 'mcp_baidu_map_3333',
        description: '查询城市天气',
        input_schema: {},
        status: 'incompatible',
        approved: true
      }
    ],
    ...overrides
  }
}

it('切换整包绑定展示新工具自动随包生效提醒，切换子集绑定展示工具状态与授权徽标', async () => {
  installAntdEnvironment()
  const svc = buildService()
  const wrapper = mount(ProfileMcpBinder, {
    props: {
      modelValue: [],
      services: [svc],
      mcpAvailable: true
    },
    global: { plugins: antdPlugins }
  })

  try {
    // 1. 切换为整包绑定（all）
    await wrapper.get('input[type="radio"][value="all"]').setValue(true)
    await nextTick()
    const emittedAll = wrapper.emitted('update:modelValue')?.[0]?.[0]
    expect(emittedAll).toEqual([
      {
        service_id: svc.id,
        mode: 'all',
        tool_raw_names: [],
        attach_mode: 'always'
      }
    ])
    await wrapper.setProps({ modelValue: emittedAll as typeof svc.id extends string ? never : any })
    await nextTick()
    expect(wrapper.text()).toContain('新发现并授权的工具将自动随包生效')

    // 2. 切换为子集绑定（selected）
    await wrapper.get('input[type="radio"][value="selected"]').setValue(true)
    await nextTick()
    const emittedSelected = wrapper.emitted('update:modelValue')?.[1]?.[0]
    expect(emittedSelected).toEqual([
      {
        service_id: svc.id,
        mode: 'selected',
        tool_raw_names: ['map_search'],
        attach_mode: 'always'
      }
    ])
    await wrapper.setProps({ modelValue: emittedSelected as any })
    await nextTick()

    expect(wrapper.text()).toContain('已勾选 1 / 3 个工具')
    expect(wrapper.text()).toContain('可用')
    expect(wrapper.text()).toContain('已缺失')
    expect(wrapper.text()).toContain('不兼容')
    expect(wrapper.text()).toContain('已授权')
    expect(wrapper.text()).toContain('未授权')

    // 3. 取消勾选全部子集工具时显示错误提示
    await wrapper.setProps({
      modelValue: [{ service_id: svc.id, mode: 'selected', tool_raw_names: [], attach_mode: 'always' }]
    })
    await nextTick()
    expect(wrapper.text()).toContain('子集绑定模式至少需要勾选 1 个工具')
  } finally {
    wrapper.unmount()
  }
})
