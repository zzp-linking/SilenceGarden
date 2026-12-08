import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { AgentInteraction } from '@/features/agent/chat/model'
import InteractionCard from './InteractionCard.vue'

/** 验证作答完成后的问答卡片默认收起，展开后展示所有选项、选中高亮与自定义回答，并可再次收起。 */
it('作答完成后默认收起，展开后展示全部选项与用户作答结果', async () => {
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
    // 默认收起：只露出标题行，不渲染题目详情
    expect(wrapper.find('.card-body').exists()).toBe(false)
    expect(wrapper.get('.toggle-btn').text()).toBe('展开')
    expect(wrapper.text()).toContain('已提交回答')

    // 手动展开后展示完整作答记录
    await wrapper.get('.toggle-btn').trigger('click')
    expect(wrapper.find('.card-body').exists()).toBe(true)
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

/** 验证待回答状态只显示带流光效果的等待提示，不在消息流中重复渲染题目与选项（作答交互由底部面板承载）。 */
it('待回答状态仅展示等待提示而不重复渲染题目', () => {
  const interaction: AgentInteraction = {
    interaction_id: '01950000-0000-7000-8000-000000000021',
    chat_id: '01950000-0000-7000-8000-000000000001',
    ask_run_id: '01950000-0000-7000-8000-000000000002',
    assistant_message_id: '01950000-0000-7000-8000-000000000003',
    chain_depth: 1,
    status: 'pending',
    title: '行程确认',
    created_at: '2026-12-03T00:00:00Z',
    questions: [
      {
        id: 'q1',
        type: 'single_select',
        question: '交通方式偏好？',
        allow_custom: true,
        options: [
          { value: 'train', label: '高铁', recommended: true },
          { value: 'car', label: '自驾' }
        ]
      }
    ]
  }

  const wrapper = mount(InteractionCard, { props: { interaction } })
  try {
    // 等待提示存在，并带有标题与题目数量摘要
    expect(wrapper.find('.interaction-waiting').exists()).toBe(true)
    expect(wrapper.text()).toContain('等待您在下方回答')
    expect(wrapper.text()).toContain('行程确认')
    expect(wrapper.text()).toContain('共 1 题')
    // 题目、选项与收起按钮均不渲染，避免与底部作答面板重复
    expect(wrapper.find('.interaction-card').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('交通方式偏好？')
    expect(wrapper.find('.opt-row').exists()).toBe(false)
  } finally {
    wrapper.unmount()
  }
})
