<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, shallowRef } from 'vue'
import {
  agentRoutingAdmin,
  type RoutingLog,
  type RoutingLogListResult,
  type RoutingLogQuery
} from '@/api/agentRoutingAdmin'
import RoutingLogDetailDrawer from '@/components/agent/admin/routing/RoutingLogDetailDrawer.vue'
import {
  ROUTE_SOURCE_META,
  formatDateTime,
  formatPercent,
  getFallbackReasonLabel,
  getRouteSourceMeta
} from '@/components/agent/admin/routing/labels'

const PAGE_LIMIT = 20

const filters = reactive({
  agentKey: '',
  routeSource: undefined as string | undefined,
  fallbackOnly: false,
  fromLocal: '',
  toLocal: '',
  keyword: ''
})

const result = shallowRef<RoutingLogListResult>({
  items: [],
  summary: {
    total_count: 0,
    decision_hit_count: 0,
    decision_hit_rate: 0,
    sticky_fallback_count: 0,
    sticky_fallback_rate: 0,
    fallback_count: 0,
    fallback_rate: 0,
    avg_latency_ms: 0,
    multi_turn_count: 0,
    agent_switch_count: 0,
    agent_switch_rate: 0
  }
})

const loading = shallowRef(false)
const error = shallowRef('')
const pageIndex = shallowRef(0)
let cursors: Array<string | undefined> = [undefined]
let requestEpoch = 0
let currentController: AbortController | undefined

const detailOpen = shallowRef(false)
const detailLoading = shallowRef(false)
const detailError = shallowRef('')
const detailLog = shallowRef<RoutingLog | null>(null)

onUnmounted(() => {
  requestEpoch++
  currentController?.abort()
})

const routeSourceOptions = Object.entries(ROUTE_SOURCE_META).map(([value, meta]) => ({
  label: meta.label,
  value
}))

const columns = [
  { title: '时间', key: 'time', width: 170 },
  { title: '最终命中 Agent', key: 'selected', width: 190 },
  { title: '路由来源 / 降级原因', key: 'source', width: 220 },
  { title: '预测 / 置信度', key: 'prediction', width: 170 },
  { title: '上轮 Agent', key: 'previous', width: 130 },
  { title: '提问摘要', key: 'preview', width: 220 },
  { title: '耗时', key: 'latency', width: 90 },
  { title: '操作', key: 'actions', width: 100 }
]

const summary = computed(() => result.value.summary)
const totalFallbackRate = computed(
  () => (summary.value.sticky_fallback_rate ?? 0) + (summary.value.fallback_rate ?? 0)
)
const canPrevious = computed(() => pageIndex.value > 0)
const canNext = computed(() => !!result.value.next_cursor)

/** 将本地 datetime-local 字符串转换为 RFC3339 时间戳。 */
function toRFC3339(localStr: string): string | undefined {
  const trimmed = localStr.trim()
  if (!trimmed) return undefined
  const date = new Date(trimmed)
  if (!Number.isFinite(date.getTime())) return undefined
  return date.toISOString()
}

/** 构造查询参数并验证时间范围合法性。 */
function buildQuery(cursor?: string): RoutingLogQuery | null {
  const from = toRFC3339(filters.fromLocal)
  const to = toRFC3339(filters.toLocal)
  if (from && to && Date.parse(from) > Date.parse(to)) {
    error.value = '起始时间不能晚于截止时间'
    return null
  }
  return {
    agent_key: filters.agentKey.trim() || undefined,
    route_source: filters.routeSource || undefined,
    fallback_only: filters.fallbackOnly || undefined,
    from,
    to,
    keyword: filters.keyword.trim() || undefined,
    cursor,
    limit: PAGE_LIMIT
  }
}

/** 拉取指定游标页的路由日志与汇总指标，确保并发切换条件时仅最新请求生效。 */
async function fetchPage(targetIndex: number, cursor?: string) {
  error.value = ''
  const query = buildQuery(cursor)
  if (!query) return

  const ticket = ++requestEpoch
  currentController?.abort()
  currentController = new AbortController()
  loading.value = true

  try {
    const data = await agentRoutingAdmin.listLogs(query, currentController.signal)
    if (ticket !== requestEpoch) return
    result.value = data
    pageIndex.value = targetIndex
    cursors = [...cursors.slice(0, targetIndex), cursor]
  } catch (reason) {
    if (ticket === requestEpoch && !currentController.signal.aborted) {
      error.value = reason instanceof Error ? reason.message : '加载路由日志失败，请刷新重试'
    }
  } finally {
    if (ticket === requestEpoch) {
      loading.value = false
    }
  }
}

/** 应用筛选并回到第一页。 */
function applyFilters() {
  cursors = [undefined]
  pageIndex.value = 0
  void fetchPage(0)
}

/** 重置全部筛选条件并重新查询。 */
function resetFilters() {
  filters.agentKey = ''
  filters.routeSource = undefined
  filters.fallbackOnly = false
  filters.fromLocal = ''
  filters.toLocal = ''
  filters.keyword = ''
  applyFilters()
}

/** 打开日志详情抽屉并请求单条完整明细。 */
async function openDetail(record: RoutingLog) {
  detailLog.value = record
  detailError.value = ''
  detailOpen.value = true
  detailLoading.value = true
  try {
    const fresh = await agentRoutingAdmin.getLog(record.id)
    if (detailOpen.value && detailLog.value?.id === record.id) {
      detailLog.value = fresh
    }
  } catch (reason) {
    detailError.value = reason instanceof Error ? reason.message : '加载详情失败，当前显示列表快照'
  } finally {
    detailLoading.value = false
  }
}

onMounted(() => fetchPage(0))
</script>

<template>
  <section class="admin-page">
    <header class="admin-page-head">
      <div>
        <h1 class="admin-page-title">路由决策日志</h1>
        <p class="admin-page-description">
          观测真实对话的前置路由命中、粘性降级、同会话 Agent 切换率与模型耗时，按配置保留期滚动清理。
        </p>
      </div>
      <a-button :loading="loading" @click="fetchPage(pageIndex, cursors[pageIndex])">刷新</a-button>
    </header>

    <a-alert v-if="error" type="error" show-icon :message="error" closable @close="error = ''" />

    <!-- 顶部汇总统计条 -->
    <div class="stats-grid">
      <a-card size="small">
        <a-statistic title="总决策次数" :value="summary.total_count" />
      </a-card>
      <a-card size="small">
        <a-statistic title="决策模型命中率" :value="formatPercent(summary.decision_hit_rate, 1)" />
        <div class="stat-sub">直接命中 {{ summary.decision_hit_count }} 次</div>
      </a-card>
      <a-card size="small">
        <a-statistic title="降级占比" :value="formatPercent(totalFallbackRate, 1)" />
        <div class="stat-sub">
          粘性降级 {{ summary.sticky_fallback_count }} · 兜底 {{ summary.fallback_count }}
        </div>
      </a-card>
      <a-card size="small">
        <a-statistic title="同会话切换率" :value="formatPercent(summary.agent_switch_rate, 1)" />
        <div class="stat-sub">
          切换 {{ summary.agent_switch_count }} / 续轮 {{ summary.multi_turn_count }}
        </div>
      </a-card>
      <a-card size="small">
        <a-statistic title="平均路由耗时" :value="`${summary.avg_latency_ms.toFixed(1)} ms`" />
      </a-card>
    </div>

    <!-- 多维筛选条件 -->
    <a-card size="small">
      <div class="filter-bar">
        <a-input
          v-model:value="filters.agentKey"
          allow-clear
          placeholder="命中 Agent Key（如 travel_planner）"
          style="width: 210px"
          @press-enter="applyFilters"
        />

        <a-select
          v-model:value="filters.routeSource"
          allow-clear
          placeholder="全部路由来源"
          :options="routeSourceOptions"
          style="width: 190px"
        />

        <a-input
          v-model:value="filters.keyword"
          allow-clear
          placeholder="关键词（摘要 / 请求 ID / 原因）"
          style="width: 220px"
          @press-enter="applyFilters"
        />

        <label class="time-field">
          <span>起</span>
          <input v-model="filters.fromLocal" type="datetime-local" class="native-datetime" aria-label="起始时间" />
        </label>

        <label class="time-field">
          <span>止</span>
          <input v-model="filters.toLocal" type="datetime-local" class="native-datetime" aria-label="截止时间" />
        </label>

        <a-checkbox v-model:checked="filters.fallbackOnly">仅看降级记录</a-checkbox>

        <a-space>
          <a-button type="primary" :loading="loading" @click="applyFilters">查询</a-button>
          <a-button :disabled="loading" @click="resetFilters">重置</a-button>
        </a-space>
      </div>
    </a-card>

    <!-- 日志列表与游标分页 -->
    <a-card :bordered="false">
      <a-table
        :columns="columns"
        :data-source="result.items"
        row-key="id"
        :loading="loading"
        :pagination="false"
        :scroll="{ x: 1220 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'time'">
            {{ formatDateTime(record.created_at) }}
          </template>

          <template v-else-if="column.key === 'selected'">
            <div><strong>{{ record.selected_agent_name || record.selected_agent_key }}</strong></div>
            <div class="admin-muted admin-mono">{{ record.selected_agent_key }} (r{{ record.selected_agent_revision }})</div>
          </template>

          <template v-else-if="column.key === 'source'">
            <a-tag :color="getRouteSourceMeta(record.route_source).color">
              {{ getRouteSourceMeta(record.route_source).label }}
            </a-tag>
            <div v-if="record.fallback_reason" class="fallback-reason">
              {{ record.fallback_reason }}：{{ getFallbackReasonLabel(record.fallback_reason) }}
            </div>
          </template>

          <template v-else-if="column.key === 'prediction'">
            <div v-if="record.predicted_agent_key" class="admin-mono">{{ record.predicted_agent_key }}</div>
            <div v-else class="admin-muted">—</div>
            <small v-if="record.confidence !== undefined && record.confidence !== null" class="admin-muted">
              置信度 {{ formatPercent(record.confidence, 1) }}
            </small>
          </template>

          <template v-else-if="column.key === 'previous'">
            <code v-if="record.previous_agent_key">{{ record.previous_agent_key }}</code>
            <span v-else class="admin-muted">首轮</span>
          </template>

          <template v-else-if="column.key === 'preview'">
            <div v-if="record.input_preview" class="preview-ellipsis" :title="record.input_preview">
              {{ record.input_preview }}
            </div>
            <span v-else class="admin-muted">未记录</span>
          </template>

          <template v-else-if="column.key === 'latency'">
            {{ record.latency_ms }} ms
          </template>

          <template v-else-if="column.key === 'actions'">
            <a-button size="small" @click="openDetail(record)">查看详情</a-button>
          </template>
        </template>
      </a-table>

      <div class="admin-pagination">
        <span class="admin-muted">第 {{ pageIndex + 1 }} 页</span>
        <a-button :disabled="!canPrevious || loading" @click="fetchPage(pageIndex - 1, cursors[pageIndex - 1])">
          上一页
        </a-button>
        <a-button :disabled="!canNext || loading" @click="fetchPage(pageIndex + 1, result.next_cursor)">
          下一页
        </a-button>
      </div>
    </a-card>

    <RoutingLogDetailDrawer
      :open="detailOpen"
      :log="detailLog"
      :loading="detailLoading"
      :error="detailError"
      @close="detailOpen = false"
    />
  </section>
</template>

<style scoped>
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 12px;
}
.stat-sub { margin-top: 4px; font-size: 12px; color: #8c8c8c; }
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
}
.time-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #595959;
}
.native-datetime {
  height: 32px;
  padding: 4px 8px;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  font-size: 13px;
  background: #fff;
  color: #262626;
}
.fallback-reason { font-size: 12px; color: #d46b08; margin-top: 4px; line-height: 1.4; }
.preview-ellipsis {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12px;
  color: #262626;
}
</style>
