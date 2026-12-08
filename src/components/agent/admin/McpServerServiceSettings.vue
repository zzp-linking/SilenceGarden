<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { mcpServerAdmin, mcpServerError, type McpServerService } from '@/api/agentMcpServerAdmin'

const props = defineProps<{
  service: McpServerService // 当前选中的单个 MCP 对外服务。
  protocolAvailable?: boolean // 站内 /api/mcp 协议入口就绪状态（仅影响 in_process 服务）。
}>()

const emit = defineEmits<{
  updated: [service: McpServerService] // 保存成功后回传最新服务快照。
  refresh: [] // 修订冲突或手动刷新时通知父页重读服务列表。
}>()

const isExternal = computed(() => props.service.execution_mode === 'external') // 是否为独立进程外部服务。
const enableBlocked = computed(() => !isExternal.value && props.protocolAvailable === false && !props.service.enabled)
const saving = shallowRef(false) // 保存中状态。
const error = shallowRef('') // 提交错误信息。
const notice = shallowRef('') // 保存成功提示。
const form = reactive({
  enabled: false,
  timeout_ms: 10000 as number | null,
  max_concurrency: 2 as number | null,
})

watch(
  () => props.service,
  (service, previous) => {
    form.enabled = service.enabled
    form.timeout_ms = service.timeout_ms
    form.max_concurrency = service.max_concurrency
    error.value = ''
    // 仅在切换到其他服务时清空提示，避免保存成功后回写同服务快照把成功提示立刻清掉。
    if (previous && previous.service_key !== service.service_key) {
      notice.value = ''
    }
  },
  { immediate: true },
)

/** 提交当前服务的设置变更，不同托管模式仅提交自身支持的配置项。 */
async function save() {
  if (saving.value) return
  if (!isExternal.value) {
    if (
      form.timeout_ms === null ||
      form.max_concurrency === null ||
      !Number.isInteger(form.timeout_ms) ||
      !Number.isInteger(form.max_concurrency)
    ) {
      error.value = '请输入整数超时和并发上限。'
      return
    }
  }
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const payload: { revision: number; enabled?: boolean; timeout_ms?: number; max_concurrency?: number } = {
      revision: props.service.revision,
      enabled: form.enabled === props.service.enabled ? undefined : form.enabled,
    }
    if (!isExternal.value) {
      payload.timeout_ms = form.timeout_ms ?? undefined
      payload.max_concurrency = form.max_concurrency ?? undefined
    }
    const updated = await mcpServerAdmin.saveService(props.service.service_key, payload)
    emit('updated', updated)
    notice.value = '服务设置已保存。'
  } catch (reason) {
    error.value = mcpServerError(reason)
    emit('refresh')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <a-card size="small" title="服务设置">
    <template #extra>
      <a-button size="small" @click="emit('refresh')">刷新状态</a-button>
    </template>
    <a-alert v-if="error" class="settings-alert" type="error" show-icon :message="error" />
    <a-alert v-if="notice" class="settings-alert" type="success" show-icon :message="notice" role="status" />

    <a-descriptions :column="1" size="small" bordered class="settings-summary">
      <a-descriptions-item label="服务标识"><code>{{ service.service_key }}</code></a-descriptions-item>
      <a-descriptions-item label="托管方式">
        {{ isExternal ? '独立进程服务（外部端点）' : '站内托管服务（/api/mcp）' }}
      </a-descriptions-item>
      <a-descriptions-item label="运行探活">
        <a-space wrap>
          <a-tag :color="service.enabled ? 'green' : 'default'">{{ service.enabled ? '已启用' : '已停用' }}</a-tag>
          <a-tag v-if="!isExternal && protocolAvailable === false" color="red">协议入口未就绪</a-tag>
          <a-tag v-else-if="!service.available" color="red">{{ isExternal ? '独立进程离线或未配置地址' : '执行依赖不可用' }}</a-tag>
          <a-tag v-else color="green">{{ isExternal ? '进程在线 (/healthz 正常)' : '依赖就绪' }}</a-tag>
          <a-tag v-if="!isExternal && service.available && !service.retrieval_available" color="orange">检索暂不可用</a-tag>
        </a-space>
      </a-descriptions-item>
      <a-descriptions-item label="有效 API Key 数">{{ service.active_key_count }}</a-descriptions-item>
    </a-descriptions>

    <a-alert
      v-if="isExternal"
      class="settings-alert"
      type="info"
      show-icon
      message="停用开关会拦截该服务下的全部 Key（含内部受控 Key）。超时、票据有效期和最大像素等进程参数由 render-mcp/.env 维护；站内 Agent 使用渲染能力时，请在本服务「API Key」页签签发内部受控 Key 并录入「工具管理 → HTML 渲染 PNG / PDF」。"
    />

    <!-- 必须绑定 :model，Ant Design Vue 的 a-form 才会在提交时触发 @finish -->
    <a-form :model="form" layout="vertical" class="settings-form" @finish="save">
      <a-form-item label="允许对外调用">
        <a-switch
          v-model:checked="form.enabled"
          :disabled="saving || enableBlocked"
          checked-children="开启"
          un-checked-children="停用"
          aria-label="允许对外调用"
        />
      </a-form-item>
      <template v-if="!isExternal">
        <a-form-item label="检索超时（毫秒）" html-for="mcp-service-timeout">
          <a-input-number id="mcp-service-timeout" v-model:value="form.timeout_ms" :min="1000" :max="10000" :precision="0" :disabled="saving" />
        </a-form-item>
        <a-form-item label="全局检索并发" html-for="mcp-service-concurrency">
          <a-input-number id="mcp-service-concurrency" v-model:value="form.max_concurrency" :min="1" :max="64" :precision="0" :disabled="saving" />
        </a-form-item>
      </template>
      <a-button type="primary" html-type="submit" :loading="saving">保存设置</a-button>
    </a-form>
  </a-card>
</template>

<style scoped>
.settings-alert { margin-bottom: 12px; }
.settings-summary { margin-bottom: 16px; }
.settings-form { max-width: 420px; }
</style>
