import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { AgentChat } from '@/features/agent/chat/model'
import SessionSidebar from './SessionSidebar.vue'

/** 验证侧边栏为存在待回答 ask_user 提问的会话展示“待回答”角标，并在运行中或已处理后正确切换。 */
it('按会话状态正确展示待回答角标与无障碍标签', async () => {
  const chats: AgentChat[] = [
    {
      chat_id: 'c-pending',
      title: '需要确认的会话',
      revision: 1,
      updated_at: new Date().toISOString(),
      has_pending_interaction: true
    },
    {
      chat_id: 'c-running',
      title: '运行中的会话',
      revision: 1,
      updated_at: new Date().toISOString(),
      current_run_id: 'run-1',
      has_pending_interaction: true
    },
    {
      chat_id: 'c-idle',
      title: '普通历史会话',
      revision: 1,
      updated_at: new Date().toISOString(),
      has_pending_interaction: false
    }
  ]

  const wrapper = mount(SessionSidebar, {
    props: { chats, selected: 'c-pending', busy: false },
    global: {
      stubs: {
        'a-modal': { template: '<div />' },
        'a-input': { template: '<input />' },
        'a-button': { template: '<button><slot /></button>' },
        ActionPopover: { template: '<div />' }
      }
    }
  })
  try {
    const buttons = wrapper.findAll('.session-select')
    expect(buttons).toHaveLength(3)
    expect(buttons[0].find('.session-pending-badge').text()).toBe('待回答')
    expect(buttons[0].attributes('aria-label')).toBe('需要确认的会话，等待回答')
    // 运行中优先显示波纹动画而不显示“待回答”角标。
    expect(buttons[1].find('.session-pending-badge').exists()).toBe(false)
    expect(buttons[1].attributes('aria-label')).toBe('运行中的会话，运行中')
    // 普通空闲会话不显示角标。
    expect(buttons[2].find('.session-pending-badge').exists()).toBe(false)
  } finally {
    wrapper.unmount()
  }
})
