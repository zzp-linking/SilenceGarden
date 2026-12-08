import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import { agentModelApi } from '@/api/agentModelAdmin'
import type { ModelConfig } from '@/features/agent/chat/model'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import ModelConfigEditor from './ModelConfigEditor.vue'

/** 校验新建模型配置弹窗采用 256K/16K 推荐默认值与 1M/64K 放宽上限。 */
it('新建配置使用 262144/16384 默认值并限制上限为 1048576/65536', async () => {
  installAntdEnvironment()
  const wrapper = mount(ModelConfigEditor, {
    props: { open: false },
    attachTo: document.body,
    global: { plugins: antdPlugins }
  })
  try {
    await wrapper.setProps({ open: true })
    await nextTick()
    const inputs = Array.from(document.body.querySelectorAll<HTMLInputElement>('.ant-input-number-input'))
    expect(inputs).toHaveLength(2)
    expect(inputs[0]?.value).toBe('16384')
    expect(inputs[1]?.value).toBe('262144')
    expect(inputs[0]?.getAttribute('aria-valuemax')).toBe('65536')
    expect(inputs[1]?.getAttribute('aria-valuemax')).toBe('1048576')
    expect(document.body.textContent).toContain('推荐 256K（262144），最高 1M')
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

/** 校验编辑既有配置正确回显，清空或超上限输入在前端保存前会被拦截。 */
it('编辑既有配置回显并拦截空数值与超上限提交', async () => {
  installAntdEnvironment()
  const saveSpy = vi.spyOn(agentModelApi, 'save').mockResolvedValue({
    id: 'cfg-1', name: 'DeepSeek 1M', provider: 'deepseek', model: 'deepseek-flash',
    thinking_enabled: false, max_output_tokens: 65536, context_budget_tokens: 1048576,
    enabled: true, revision: 3, has_api_key: true, credential_available: true, updated_at: ''
  })
  const existing: ModelConfig = {
    id: 'cfg-1', name: 'DeepSeek 1M', provider: 'deepseek', model: 'deepseek-flash',
    thinking_enabled: false, max_output_tokens: 65536, context_budget_tokens: 1048576,
    enabled: true, revision: 2, has_api_key: true, credential_available: true, updated_at: ''
  }
  const wrapper = mount(ModelConfigEditor, {
    props: { open: false, config: existing },
    attachTo: document.body,
    global: { plugins: antdPlugins }
  })
  try {
    await wrapper.setProps({ open: true })
    await nextTick()
    const inputs = Array.from(document.body.querySelectorAll<HTMLInputElement>('.ant-input-number-input'))
    expect(inputs[0]?.value).toBe('65536')
    expect(inputs[1]?.value).toBe('1048576')

    // 模拟清空输出预算导致数值为 null，不应触发提交。
    inputs[0]!.value = ''
    inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }))
    inputs[0]!.dispatchEvent(new Event('change', { bubbles: true }))
    inputs[0]!.dispatchEvent(new Event('blur', { bubbles: true }))
    await nextTick()
    const okButton = document.body.querySelector<HTMLButtonElement>('.ant-modal-footer .ant-btn-primary')!
    okButton.click()
    await flushPromises()
    expect(saveSpy).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('单次输出预算须为 1 至 65536 的整数')

    // 恢复合法 64K / 1M 后应正常放行提交。
    inputs[0]!.value = '65536'
    inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }))
    inputs[0]!.dispatchEvent(new Event('blur', { bubbles: true }))
    await nextTick()
    okButton.click()
    await flushPromises()
    expect(saveSpy).toHaveBeenCalledTimes(1)
  } finally {
    wrapper.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
