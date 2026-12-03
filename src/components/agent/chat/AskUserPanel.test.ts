import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentInteraction } from '@/features/agent/chat/model'
import { clearAllInteractionDrafts } from '@/features/agent/chat/interactionDrafts'
import AskUserPanel from './AskUserPanel.vue'

const sampleInteraction: AgentInteraction = {
  interaction_id: '01950000-0000-7000-8000-000000000010',
  chat_id: '01950000-0000-7000-8000-000000000001',
  ask_run_id: '01950000-0000-7000-8000-000000000002',
  assistant_message_id: '01950000-0000-7000-8000-000000000003',
  chain_depth: 1,
  status: 'pending',
  title: '确认开发方案',
  created_at: '2026-12-03T00:00:00Z',
  questions: [
    {
      id: 'q1',
      type: 'single_select',
      question: '优先面向哪类读者？',
      allow_custom: true,
      options: [
        { value: 'dev', label: '后端工程师', recommended: true },
        { value: 'pm', label: '产品团队' }
      ]
    },
    {
      id: 'q2',
      type: 'multi_select',
      question: '附加覆盖哪些场景？',
      allow_custom: true,
      options: [
        { value: 'mobile', label: '移动端' },
        { value: 'a11y', label: '无障碍' }
      ]
    },
    {
      id: 'q3',
      type: 'free_text',
      question: '补充约束说明',
      allow_custom: false
    }
  ]
}

beforeEach(() => {
  vi.useFakeTimers()
  clearAllInteractionDrafts()
})

afterEach(() => {
  vi.useRealTimers()
  clearAllInteractionDrafts()
})

/** 验证单选自动切题、回切修改、多选与单题跳过，以及最终一次性提交完整答案。 */
it('支持单选自动切题、切回修改、多选与跳过并一次性提交', async () => {
  const wrapper = mount(AskUserPanel, {
    props: { chatId: sampleInteraction.chat_id, interaction: sampleInteraction },
    global: { stubs: { 'a-button': { template: '<button><slot /></button>' } } }
  })
  try {
    expect(wrapper.text()).toContain('第 1 / 3 题')
    // 第 1 题点击预设单选项，150ms 后自动切到第 2 题。
    await wrapper.findAll('.option-item')[0].trigger('click')
    vi.advanceTimersByTime(160)
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('第 2 / 3 题')

    // 第 2 题勾选多选项并填写自定义补充，然后手动点“下一题”。
    await wrapper.findAll('.option-item')[0].trigger('click')
    await wrapper.find('textarea').setValue('兼顾暗黑模式')
    await wrapper.findAll('.footer-right button').find(b => b.text().includes('下一题'))!.trigger('click')
    expect(wrapper.text()).toContain('第 3 / 3 题')

    // 切回第 1 题修改答案为第二项，确认不会丢失第 2 题草稿。
    await wrapper.findAll('.step-dot')[0].trigger('click')
    expect(wrapper.text()).toContain('第 1 / 3 题')
    await wrapper.findAll('.option-item')[1].trigger('click')
    vi.advanceTimersByTime(160)
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('第 2 / 3 题')

    // 跳到第 3 题点击“跳过此题”，再点击“提交回答”。
    await wrapper.findAll('.step-dot')[2].trigger('click')
    await wrapper.findAll('.link-action').find(b => b.text().includes('跳过此题'))!.trigger('click')
    await wrapper.findAll('.footer-right button').find(b => b.text().includes('提交回答'))!.trigger('click')

    const emitted = wrapper.emitted('submit')
    expect(emitted).toHaveLength(1)
    expect(emitted![0][0]).toEqual([
      { question_id: 'q1', skipped: false, selected_values: ['pm'], custom_text: undefined },
      { question_id: 'q2', skipped: false, selected_values: ['mobile'], custom_text: '兼顾暗黑模式' },
      { question_id: 'q3', skipped: true }
    ])
  } finally {
    wrapper.unmount()
  }
})

/** 验证未完成所有题目时拦截提交并跳至首个未作答题，同时支持跳过全部和取消提问事件。 */
it('拦截未答题目并触发跳过全部与取消提问', async () => {
  const wrapper = mount(AskUserPanel, {
    props: { chatId: sampleInteraction.chat_id, interaction: sampleInteraction },
    global: { stubs: { 'a-button': { template: '<button><slot /></button>' } } }
  })
  try {
    // 直接切到末题尝试提交，应被拦回第 1 题并显示提示。
    await wrapper.findAll('.step-dot')[2].trigger('click')
    await wrapper.findAll('.footer-right button').find(b => b.text().includes('提交回答'))!.trigger('click')
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.text()).toContain('第 1 / 3 题')
    expect(wrapper.text()).toContain('请先作答或点击「跳过此题」')

    await wrapper.findAll('.link-action').find(b => b.text().includes('跳过全部'))!.trigger('click')
    await wrapper.findAll('.link-action').find(b => b.text().includes('取消提问'))!.trigger('click')
    expect(wrapper.emitted('skipAll')).toHaveLength(1)
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  } finally {
    wrapper.unmount()
  }
})

/** 验证本地草稿跨挂载自动恢复，以及带 Ctrl/Meta/Alt 修饰键的全局快捷键不会误选选项或切题（CR-05/CR-13）。 */
it('跨挂载恢复 localStorage 草稿且修饰键组合不误触发选项或切题', async () => {
  const stubs = { 'a-button': { template: '<button><slot /></button>' } }
  const first = mount(AskUserPanel, {
    props: { chatId: sampleInteraction.chat_id, interaction: sampleInteraction },
    global: { stubs }
  })
  try {
    // 第 1 题按下 Ctrl+1、Meta+2、Alt+ArrowRight 不应误选或切题。
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', ctrlKey: true, cancelable: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true, cancelable: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, cancelable: true }))
    await first.vm.$nextTick()
    expect(first.text()).toContain('第 1 / 3 题')
    expect(first.findAll('.option-item.is-selected')).toHaveLength(0)

    // 正常作答第 1 题并进入第 2 题填写自定义文本。
    await first.findAll('.option-item')[0].trigger('click')
    vi.advanceTimersByTime(160)
    await first.vm.$nextTick()
    await first.find('textarea').setValue('跨刷新保留的补充内容')

    // 第 2 题按下 Alt+ArrowLeft 不得回切至第 1 题。
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, cancelable: true }))
    await first.vm.$nextTick()
    expect(first.text()).toContain('第 2 / 3 题')
    expect(first.findAll('.option-item.is-selected')).toHaveLength(0)
  } finally {
    first.unmount()
  }

  // 重新挂载新实例，应自动从 localStorage 恢复到第 2 题及已填写的草稿内容。
  const second = mount(AskUserPanel, {
    props: { chatId: sampleInteraction.chat_id, interaction: sampleInteraction },
    global: { stubs }
  })
  try {
    expect(second.text()).toContain('第 2 / 3 题')
    expect((second.find('textarea').element as HTMLTextAreaElement).value).toBe('跨刷新保留的补充内容')
  } finally {
    second.unmount()
  }
})
