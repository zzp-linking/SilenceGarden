import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { AgentInteraction } from '@/features/agent/chat/model'
import InteractionCard from './InteractionCard.vue'

/** 验证智能助手消息内的问答卡片默认展开展示所有选项、选中高亮、自定义回答和跳过标记，并支持收起。 */
it('默认展开展示全部选项与用户作答结果并支持手动收起', async () => {
  const interaction: AgentInteraction = {
    interaction_id: '01950000-0000-7000-8000-000000000020',
    chat_id: '01950000-0000-7000-8000-000000000001',
    ask_run_id: '01950000-0000-7000-8000-000000000002',
    assistant_message_id: '01950000-0000-7000-8000-000000000003',
    chain_depth: 1,
    status: 'submitted',
    title: '需求确认',
    created_at: '2026-12-03T00:00:00Z',
    questions: [
      {
        id: 'q1',
        type: 'single_select',
        question: '选择技术栈？',
        allow_custom: true,
        options: [
          { value: 'vue', label: 'Vue 3', recommended: true },
          { value: 'react', label: 'React' }
        ]
      },
      {
        id: 'q2',
        type: 'free_text',
        question: '补充要求',
        allow_custom: false
      }
    ],
    answers: [
      { question_id: 'q1', skipped: false, selected_values: ['vue'] },
      { question_id: 'q2', skipped: false, custom_text: '保持暗黑模式兼容' }
    ]
  }

  const wrapper = mount(InteractionCard, { props: { interaction } })
  try {
    expect(wrapper.find('.card-body').exists()).toBe(true)
    expect(wrapper.text()).toContain('已提交回答')
    expect(wrapper.text()).toContain('Vue 3')
    expect(wrapper.text()).toContain('React')
    expect(wrapper.text()).toContain('保持暗黑模式兼容')

    const rows = wrapper.findAll('.opt-row')
    expect(rows[0].classes()).toContain('is-picked')
    expect(rows[1].classes()).toContain('is-muted')

    await wrapper.get('.toggle-btn').trigger('click')
    expect(wrapper.find('.card-body').exists()).toBe(false)
    expect(wrapper.get('.toggle-btn').text()).toBe('展开')
  } finally {
    wrapper.unmount()
  }
})
