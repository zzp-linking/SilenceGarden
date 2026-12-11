<script setup lang="ts">
import { computed } from 'vue'
import type { RoutingLog } from '@/api/agentRoutingAdmin'
import {
  formatDateTime,
  formatPercent,
  getFallbackReasonLabel,
  getRouteSourceMeta
} from './labels'

const props = withDefaults(defineProps<{
  open: boolean
  log?: RoutingLog | null
  loading?: boolean
  error?: string
}>(), {
  log: null,
  loading: false,
  error: ''
})

const emit = defineEmits<{
  close: []
}>()

const sortedProbabilities = computed(() => {
  if (!props.log?.probabilities) return []
  return Object.entries(props.log.probabilities)
    .sort((a, b) => b[1] - a[1])
    .map(([agentKey, prob]) => ({
      agentKey,
      probability: Math.max(0, Math.min(1, prob))
    }))
})

const hasExtraAnswers = computed(() => !!props.log?.extra_answers && Object.keys(props.log.extra_answers).length > 0)
</script>

<template>
  <a-drawer
    :open="open"
    title="路由决策日志详情"
    :width="680"
    @close="emit('close')"
  >
    <a-spin :spinning="loading">
      <a-alert v-if="error" class="detail-alert" type="error" show-icon :message="error" />

      <div v-if="log" class="detail-body">
        <div class="detail-badges">
          <a-tag :color="getRouteSourceMeta(log.route_source).color">
            {{ getRouteSourceMeta(log.route_source).label }}
          </a-tag>
          <a-tag>耗时 {{ log.latency_ms }} ms</a-tag>
          <a-tag v-if="log.confidence !== undefined && log.confidence !== null" color="blue">
            置信度 {{ formatPercent(log.confidence, 1) }}
          </a-tag>
        </div>

        <a-alert
          v-if="log.fallback_reason"
          class="detail-alert"
          :type="getRouteSourceMeta(log.route_source).isFallback ? 'warning' : 'info'"
          show-icon
          :message="`降级/兜底诊断（${log.fallback_reason}）：${getFallbackReasonLabel(log.fallback_reason)}`"
        />

        <a-descriptions bordered size="small" :column="1">
          <a-descriptions-item label="最终命中 Agent">
            <strong>{{ log.selected_agent_name || log.selected_agent_key }}</strong>
            <code class="mono-inline">{{ log.selected_agent_key }}</code>
            <span class="muted-inline">（修订 {{ log.selected_agent_revision }}）</span>
          </a-descriptions-item>
          <a-descriptions-item label="Agent UUID">
            <code>{{ log.selected_agent_id || '—' }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="模型原始预测">
            <code>{{ log.predicted_agent_key || '—' }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="上一轮 Agent">
            <code>{{ log.previous_agent_key || '无（首轮对话）' }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="上游请求 ID">
            <code>{{ log.provider_request_id || '—' }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="日志记录 ID">
            <code>{{ log.id }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="会话 / 运行 ID">
            <div>会话：<code>{{ log.chat_id || '—' }}</code></div>
            <div>运行：<code>{{ log.run_id || '—' }}</code></div>
          </a-descriptions-item>
          <a-descriptions-item label="归属账号">
            <code>{{ log.owner_id }}</code>
          </a-descriptions-item>
          <a-descriptions-item label="决策时间">
            {{ formatDateTime(log.created_at) }}
          </a-descriptions-item>
        </a-descriptions>

        <section class="detail-section">
          <h4>用户提问摘要</h4>
          <pre v-if="log.input_preview" class="detail-pre">{{ log.input_preview }}</pre>
          <div v-else class="muted-text">未记录提问摘要（可能已关闭日志摘要隐私开关或输入为空）。</div>
        </section>

        <section class="detail-section">
          <h4>候选 Agent 概率分布</h4>
          <div v-if="sortedProbabilities.length" class="prob-list">
            <div v-for="item in sortedProbabilities" :key="item.agentKey" class="prob-row">
              <code>{{ item.agentKey }}</code>
              <a-progress
                :percent="Math.round(item.probability * 1000) / 10"
                :status="item.agentKey === log.selected_agent_key ? 'active' : 'normal'"
                size="small"
              />
            </div>
          </div>
          <div v-else class="muted-text">本次未调用外部决策模型或上游未返回概率分布。</div>
        </section>

        <section v-if="hasExtraAnswers" class="detail-section">
          <h4>并行扩展判定结果</h4>
          <pre class="detail-pre">{{ JSON.stringify(log.extra_answers, null, 2) }}</pre>
        </section>
      </div>
    </a-spin>
  </a-drawer>
</template>

<style scoped>
.detail-alert { margin-bottom: 12px; }
.detail-body { display: grid; gap: 16px; }
.detail-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.mono-inline { margin-left: 8px; font-size: 12px; color: #595959; }
.muted-inline { margin-left: 6px; font-size: 12px; color: #8c8c8c; }
.detail-section { display: grid; gap: 8px; }
.detail-section h4 { margin: 0; font-size: 14px; font-weight: 600; color: #141414; }
.detail-pre {
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: #fafafa;
  border: 1px solid #f0f0f0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.55;
}
.muted-text { font-size: 12px; color: #8c8c8c; }
.prob-list { display: grid; gap: 8px; }
.prob-row { display: grid; grid-template-columns: minmax(110px, 160px) 1fr; align-items: center; gap: 10px; }
</style>
