import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import StarterPrompts from './StarterPrompts.vue'
import { STARTER_PROMPTS } from './starterPrompts'

it('渲染 4 类场景引导卡片并在点击时回传对应的提问文本', async () => {
  const wrapper = mount(StarterPrompts)
  try {
    const cards = wrapper.findAll('button.starter-card')
    expect(cards).toHaveLength(4)
    expect(STARTER_PROMPTS).toHaveLength(4)

    expect(wrapper.text()).toContain('定制旅行与美食路线')
    expect(wrapper.text()).toContain('前端技术与疑难排查')
    expect(wrapper.text()).toContain('行业调研与对比研报')
    expect(wrapper.text()).toContain('美味菜谱与营养搭配')

    await cards[1].trigger('click')
    const emitted = wrapper.emitted('select')
    expect(emitted).toHaveLength(1)
    expect(emitted![0][0]).toBe(STARTER_PROMPTS[1].prompt)
  } finally {
    wrapper.unmount()
  }
})
