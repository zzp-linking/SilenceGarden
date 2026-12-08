<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { mcpServerAdmin, type McpCallLog, type McpServerService } from '@/api/agentMcpServerAdmin'
import { mcpLocalTime, useMcpServerPage } from '@/composables/useMcpServerPage'

const props = defineProps<{
  service: McpServerService // 当前选中的单个服务，日志查询固定锁定该服务。
  selectedKeyId: string // 由 Key 列表指定的日志筛选项。
}>()

const { items, loading, error, previous, nextCursor, search, refresh, next, back } = useMcpServerPage(mcpServerAdmin.logs)
const filters = reactive({ key: '', tool: '', from: '', to: '' }) // 当前筛选输入。
const formError = shallowRef('') // 过滤区间的本地校验错误。
const detailLog = shallowRef<McpCallLog>() // 查看完整参数 metadata 的弹窗对象。

const statusLabels = { succeeded: '成功', failed: '失败', rejected: '已拒绝', timed_out: '超时', canceled: '已取消' }
const statusColors = { succeeded: 'green', failed: 'red', rejected: 'orange', timed_out: 'orange', canceled: 'default' }
const isRenderService = computed(() => props.service.service_key === 'render')

/** 将本地时间转为 RFC 3339，并在请求前核对范围。 */
function applyFilters() {
  const from = filters.from ? new Date(filters.from) : undefined
  const to = filters.to ? new Date(filters.to) : undefined
  if ((from && !Number.isFinite(from.getTime())) || (to && !Number.isFinite(to.getTime())) || (from && to && from > to)) {
    formError.value = '请核对日志查询的起止时间。'
    return
  }
  formError.value = ''
  return search({
    service_key: props.service.service_key,
    api_key_id: filters.key.trim(),
    tool_name: filters.tool.trim(),
    from: from?.toISOString(),
    to: to?.toISOString(),
  })
}

/** 提炼单条渲染日志的简洁参数摘要，避免表格过宽。 */
function renderSummary(metadata?: Record<string, unknown> | null): string {
  if (!metadata) return '—'
  const parts: string[] = []
  if (typeof metadata.format === 'string') parts.push(metadata.format.toUpperCase())
  if (typeof metadata.width === 'number' && typeof metadata.height === 'number') {
    parts.push(`${metadata.width}×${metadata.height}`)
  }
  if (typeof metadata.access_scope === 'string') {
    parts.push(metadata.access_scope === 'internal' ? '内部' : '公网')
  }
  if (typeof metadata.bytes === 'number' && metadata.bytes > 0) {
    parts.push(`${Math.max(1, Math.round(metadata.bytes / 1024))} KiB`)
  }
  return parts.length ? parts.join(' · ') : '—'
}

watch(
  [() => props.service.service_key, () => props.selectedKeyId],
  ([, key], [prevService]) => {
    if (prevService && prevService !== props.service.service_key) {
      filters.tool = ''
      filters.from = ''
      filters.to = ''
    }
    filters.key = key
    void applyFilters()
  },
  { immediate: true },
)
</script>

<template>
  <a-card size="small" :title="`${service.display_name} · 调用日志`">
    <!-- 必须绑定 :model，Ant Design Vue 的 a-form 才会在提交时触发 @finish -->
    <a-form :model="filters" class="log-filters" layout="inline" @finish="applyFilters">
      <a-form-item label="Key ID" html-for="mcp-log-key">
        <a-input id="mcp-log-key" v-model:value="filters.key" allow-clear />
      </a-form-item>
      <a-form-item label="工具名" html-for="mcp-log-tool">
        <a-input
          id="mcp-log-tool"
          v-model:value="filters.tool"
          allow-clear
          :placeholder="isRenderService ? 'render_url / render_result' : 'list_knowledge_bases'"
        />
      </a-form-item>
      <a-form-item label="起始时间" html-for="mcp-log-from">
        <a-input id="mcp-log-from" v-model:value="filters.from" type="datetime-local" />
      </a-form-item>
      <a-form-item label="结束时间" html-for="mcp-log-to">
        <a-input id="mcp-log-to" v-model:value="filters.to" type="datetime-local" />
      </a-form-item>
      <a-button html-type="submit" :loading="loading">筛选</a-button>
    </a-form>
    <a-alert v-if="formError || error" class="log-alert" type="error" show-icon :message="formError || error" />
    <a-table :data-source="items" :pagination="false" :loading="loading" :scroll="{ x: 1050 }" row-key="id" size="small"
      :locale="{ emptyText: '暂无调用记录' }">
      <a-table-column title="开始时间" key="start">
        <template #default="{ record }: { record: McpCallLog }">{{ mcpLocalTime(record.started_at) }}</template>
      </a-table-column>
      <a-table-column title="Key / 工具" key="tool">
        <template #default="{ record }: { record: McpCallLog }">
          <div>{{ record.key_title }}</div><code>{{ record.tool_name }}</code>
        </template>
      </a-table-column>
      <a-table-column title="状态" key="status">
        <template #default="{ record }: { record: McpCallLog }">
          <a-tag :color="statusColors[record.status]">{{ statusLabels[record.status] }}</a-tag>
          <div v-if="record.error_code"><code>{{ record.error_code }}</code></div>
        </template>
      </a-table-column>
      <a-table-column title="耗时" key="duration">
        <template #default="{ record }: { record: McpCallLog }">
          {{ record.duration_ms }} ms <span v-if="record.result_count !== null">· {{ record.result_count }} 条</span>
        </template>
      </a-table-column>
      <a-table-column v-if="isRenderService" title="参数摘要" key="metadata">
        <template #default="{ record }: { record: McpCallLog }">
          <div>{{ renderSummary(record.metadata) }}</div>
          <a-button v-if="record.metadata" type="link" size="small" class="meta-btn" @click="detailLog = record">
            查看参数详情
          </a-button>
        </template>
      </a-table-column>
      <a-table-column v-else title="知识库 ID" key="base">
        <template #default="{ record }: { record: McpCallLog }"><code>{{ record.knowledge_base_id ?? '—' }}</code></template>
      </a-table-column>
      <a-table-column title="请求 ID" key="request">
        <template #default="{ record }: { record: McpCallLog }"><code>{{ record.request_id }}</code></template>
      </a-table-column>
    </a-table>
    <a-space class="log-pages">
      <a-button :disabled="loading || !previous.length" @click="back">上一页</a-button>
      <a-button :disabled="loading || !nextCursor" @click="next">下一页</a-button>
      <a-button :loading="loading" @click="refresh">刷新</a-button>
    </a-space>

    <a-modal :open="!!detailLog" title="调用参数摘要" :footer="null" @cancel="detailLog = undefined">
      <pre v-if="detailLog" class="meta-json">{{ JSON.stringify(detailLog.metadata ?? {}, null, 2) }}</pre>
    </a-modal>
  </a-card>
</template>

<style scoped>
.log-filters { row-gap: 8px; margin-bottom: 16px; }
.log-alert { margin-bottom: 12px; }
.log-pages { margin-top: 16px; }
.meta-btn { padding: 0; height: auto; }
.meta-json { margin: 0; padding: 12px; background: #f5f5f5; border-radius: 6px; overflow: auto; max-height: 360px; font-size: 12px; }
</style>
