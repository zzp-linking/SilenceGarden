<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { AgentToolConfig } from '@/api/agentToolAdmin'

const props = defineProps<{
  config: AgentToolConfig // 仅包含凭据配置状态的已读快照。
  busy: boolean // 刷新或提交时锁定表单。
  save: (key: string | null) => Promise<boolean> // null 表示确认清除。
}>()

// 明文凭据仅存在于当前表单与提交请求中，保存或清除后立即清空。
const form = reactive({
  secretId: '',
  secretKey: ''
})

/** 判断两个腾讯云凭据字段是否均非空且不含空白字符。 */
const canSubmit = computed(() => {
  const id = form.secretId.trim()
  const key = form.secretKey.trim()
  return Boolean(id && key && !/\s/.test(id) && !/\s/.test(key))
})

/** 将 SecretId 与 SecretKey 打包为规范 JSON 字符串提交保存，成功后清空输入框。 */
async function replace() {
  if (props.busy || !canSubmit.value) return
  const payload = JSON.stringify({
    secret_id: form.secretId.trim(),
    secret_key: form.secretKey.trim()
  })
  if (await props.save(payload)) {
    form.secretId = ''
    form.secretKey = ''
  }
}

/** 清除已保存的腾讯云 WIMGS 凭据及当前尚未提交的输入。 */
async function clear() {
  if (!props.busy && (await props.save(null))) {
    form.secretId = ''
    form.secretKey = ''
  }
}
</script>

<template>
  <a-card title="图片搜索 · 腾讯云联网图像搜索（WIMGS）">
    <a-space direction="vertical" style="width: 100%">
      <a-tag :color="config.credential_available ? 'green' : config.has_api_key ? 'orange' : 'default'">
        {{ config.credential_available ? '凭据已配置' : config.has_api_key ? '已保存的凭据不可用，请重新录入' : '尚未配置凭据' }}
      </a-tag>
      <a-form :model="form" layout="vertical" @finish="replace">
        <a-form-item
          label="腾讯云 SecretId"
          name="secretId"
          html-for="tencent-wimgs-secret-id"
          extra="建议在腾讯云 CAM 访问管理创建专用子账号，并仅授予 wimgs:SearchByText 最小权限。"
        >
          <a-input-password
            id="tencent-wimgs-secret-id"
            v-model:value="form.secretId"
            autocomplete="new-password"
            :maxlength="200"
            :disabled="busy"
            placeholder="输入腾讯云子账号 SecretId"
          />
        </a-form-item>
        <a-form-item
          label="腾讯云 SecretKey"
          name="secretKey"
          html-for="tencent-wimgs-secret-key"
          extra="SecretId 与 SecretKey 会打包为受控 JSON 后加密落库，保存后后台仅展示配置状态，不回显明文。"
        >
          <a-input-password
            id="tencent-wimgs-secret-key"
            v-model:value="form.secretKey"
            autocomplete="new-password"
            :maxlength="200"
            :disabled="busy"
            placeholder="输入腾讯云子账号 SecretKey"
          />
        </a-form-item>
        <a-space wrap>
          <a-button type="primary" html-type="submit" :disabled="busy || !canSubmit">
            {{ config.has_api_key ? '替换凭据' : '保存凭据' }}
          </a-button>
          <a-popconfirm
            v-if="config.has_api_key"
            title="清除后，新的对话将无法使用图片搜索工具。"
            ok-text="清除"
            cancel-text="取消"
            :disabled="busy"
            @confirm="clear"
          >
            <a-button danger :disabled="busy">清除凭据</a-button>
          </a-popconfirm>
        </a-space>
      </a-form>
    </a-space>
  </a-card>
</template>
