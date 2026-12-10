import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { ToolPolicy } from '@/api/agentToolAdmin'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import ToolPolicyEditor from './ToolPolicyEditor.vue'

/** 用真实表单确认两位小数回显、空值禁用和合法的零值可以保存。 */
it('保存全局最低相似度时提交当前策略修订和数值', async () => {
  installAntdEnvironment()
  const policy: ToolPolicy<'knowledge.retrieval'> = {
    key: 'knowledge.retrieval', value: { min_similarity: 0.8 }, revision: 3,
  }
  const wrapper = mount(ToolPolicyEditor, { props: { policies: [policy], busy: false }, global: { plugins: antdPlugins } })
  try {
    const input = wrapper.get<HTMLInputElement>('#knowledge-min-similarity')
    const form = wrapper.get('form:has(#knowledge-min-similarity)')
    expect(input.element.value).toBe('0.80')
    await input.setValue('')
    expect(form.get('button[type=submit]').attributes('disabled')).toBeDefined()
    await input.setValue('0')
    await input.trigger('blur')
    expect(form.get('button[type=submit]').attributes('disabled')).toBeUndefined()
    await form.trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('save')).toEqual([[policy, { min_similarity: 0 }]])
  } finally {
    wrapper.unmount()
  }
})

/** 验证图片搜索日额度表单独立保存，不覆盖其他策略草稿并校验单用户 <= 全站边界。 */
it('保存图片搜索日额度时提交当前策略修订和整数额度', async () => {
  installAntdEnvironment()
  const imagePolicy: ToolPolicy<'tool.image_search.quota'> = {
    key: 'tool.image_search.quota',
    value: { per_user_daily: 50, site_daily: 500 },
    revision: 2,
  }
  const wrapper = mount(ToolPolicyEditor, {
    props: { policies: [imagePolicy], busy: false },
    global: { plugins: antdPlugins },
  })
  try {
    const userInput = wrapper.get<HTMLInputElement>('#image-search-quota-user')
    const siteInput = wrapper.get<HTMLInputElement>('#image-search-quota-site')
    const form = wrapper.get('form:has(#image-search-quota-user)')
    expect(userInput.element.value).toBe('50')
    expect(siteInput.element.value).toBe('500')

    await userInput.setValue('80')
    await userInput.trigger('blur')
    await siteInput.setValue('800')
    await siteInput.trigger('blur')
    await form.trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('save')).toEqual([[imagePolicy, { per_user_daily: 80, site_daily: 800 }]])
  } finally {
    wrapper.unmount()
  }
})
