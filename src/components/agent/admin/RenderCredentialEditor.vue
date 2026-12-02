<script setup lang="ts">
import { reactive } from 'vue'
import type { AgentToolConfig } from '@/api/agentToolAdmin'

const props = defineProps<{
  config: AgentToolConfig // 仅包含凭据配置状态的已读快照。
  busy: boolean // 刷新或提交时锁定表单。
  save: (key: string | null) => Promise<boolean> // null 表示确认清除。
}>()
const form = reactive({ key: '' }) // 明文仅在本表单和当前保存请求中存在。

/** 保存非空渲染内部 Key，成功后清空输入框。 */
async function replace() {
  const key = form.key.trim()
  if (props.busy || !key) return
  if (await props.save(key)) form.key = ''
}

/** 清除已配置的渲染内部 Key 及任何尚未提交的输入。 */
async function clear() {
  if (!props.busy && (await props.save(null))) form.key = ''
}
</script>

<template>
  <a-card title="HTML 渲染 PNG / PDF · 内部 MCP 令牌">
    <a-space direction="vertical" style="width: 100%">
      <a-tag :color="config.credential_available ? 'green' : config.has_api_key ? 'orange' : 'default'">
        {{ config.credential_available ? '内部 Key 已配置' : config.has_api_key ? '已保存的密钥不可用，请重新录入' : '尚未配置内部 Key' }}
      </a-tag>
      <a-form :model="form" layout="vertical" @finish="replace">
        <a-form-item
          label="网页渲染内部 API Key"
          name="key"
          html-for="render-mcp-internal-key"
          extra="请前往「MCP 对外服务 → 网页渲染 → API Key」签发一把「内部受控（internal）」类型的 Key 并粘贴到此处，保存后即时生效，无需重启服务。"
        >
          <a-input-password
            id="render-mcp-internal-key"
            v-model:value="form.key"
            autocomplete="new-password"
            :maxlength="512"
            :disabled="busy"
            placeholder="输入 sgmcp_v1_ 开头的网页渲染内部 Key"
          />
        </a-form-item>
        <a-space wrap>
          <a-button type="primary" html-type="submit" :disabled="busy || !form.key.trim()">
            {{ config.has_api_key ? '替换密钥' : '保存密钥' }}
          </a-button>
          <a-popconfirm
            v-if="config.has_api_key"
            title="清除后，新的对话将无法使用 HTML 渲染 PNG / PDF 工具。"
            ok-text="清除"
            cancel-text="取消"
            :disabled="busy"
            @confirm="clear"
          >
            <a-button danger :disabled="busy">清除密钥</a-button>
          </a-popconfirm>
        </a-space>
      </a-form>
    </a-space>
  </a-card>
</template>
