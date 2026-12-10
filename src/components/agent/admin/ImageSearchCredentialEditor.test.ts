import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import type { AgentToolConfig } from '@/api/agentToolAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import ImageSearchCredentialEditor from './ImageSearchCredentialEditor.vue'

/** 验证腾讯云 WIMGS 凭据双输入框打包为规范 JSON 提交，并在保存成功后清空明文。 */
it('将 SecretId 与 SecretKey 打包为 JSON 提交并清空明文输入', async () => {
  installAntdEnvironment()
  const save = vi.fn().mockResolvedValue(true)
  const config: AgentToolConfig = {
    name: 'image_search',
    label: '图片搜索',
    enabled: false,
    ready: false,
    revision: 1,
    has_api_key: false,
    credential_available: false,
  }
  const wrapper = mount(ImageSearchCredentialEditor, {
    props: { config, busy: false, save },
    global: { plugins: antdPlugins },
  })
  try {
    const idInput = wrapper.get<HTMLInputElement>('#tencent-wimgs-secret-id')
    const keyInput = wrapper.get<HTMLInputElement>('#tencent-wimgs-secret-key')
    const form = wrapper.get('form')

    // 缺少任一字段时提交按钮保持禁用。
    await idInput.setValue('AKID_TEST_123')
    expect(form.get('button[type=submit]').attributes('disabled')).toBeDefined()

    // 两个字段均填写合法值后可正常提交。
    await keyInput.setValue('SECRET_KEY_456')
    expect(form.get('button[type=submit]').attributes('disabled')).toBeUndefined()

    await form.trigger('submit')
    await flushPromises()

    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(JSON.stringify({
      secret_id: 'AKID_TEST_123',
      secret_key: 'SECRET_KEY_456',
    }))
    expect(idInput.element.value).toBe('')
    expect(keyInput.element.value).toBe('')
  } finally {
    wrapper.unmount()
  }
})
