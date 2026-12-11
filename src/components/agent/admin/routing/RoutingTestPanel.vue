<script setup lang="ts">
import { computed, reactive, shallowRef } from 'vue'
import {
  agentRoutingAdmin,
  type CandidateBrief,
  type RecentTurn,
  type RoutingTestResult
} from '@/api/agentRoutingAdmin'
import type { RoutingPanelDraft } from './RoutingConfigPanel.vue'
import {
  formatPercent,
  getBehaviorModeMeta,
  getBuiltinToolLabel,
  getFallbackReasonLabel,
  getProtocolSectionLabel,
  getRouteSourceMeta
} from './labels'

const MAX_RECENT_TURNS = 8

const props = withDefaults(defineProps<{
  enabledAgents?: CandidateBrief[]
  draft?: RoutingPanelDraft | null
}>(), {
  enabledAgents: () => [],
  draft: null
})

const running = shallowRef(false)
const error = shallowRef('')
const result = shallowRef<RoutingTestResult | null>(null)

const form = reactive({
  inputText: '',
  previousAgentKey: '',
  useDraft: false,
  recentTurns: [] as RecentTurn[]
})

const previousAgentOptions = computed(() => [
  { label: '无上一轮记录（首轮对话）', value: '' },
  ...props.enabledAgents.map(item => ({
    label: `${item.display_name} (${item.agent_key})`,
    value: item.agent_key
  }))
])

/** 检查草稿试跑是否触发「改地址未填临时密钥」安全拦截。 */
const draftCredentialBlocked = computed(
  () => form.useDraft && !!props.draft?.targetChanged && !props.draft.apiKey.trim()
)

const canRun = computed(
  () => !running.value && !!form.inputText.trim() && !draftCredentialBlocked.value
)

/** 新增一条模拟近期对话消息（最多 8 条 = 4 轮）。 */
function addTurn(role: 'user' | 'assistant') {
  if (form.recentTurns.length >= MAX_RECENT_TURNS) return
  form.recentTurns.push({ role, text: '' })
}

/** 删除指定索引的模拟对话消息。 */
function removeTurn(index: number) {
  form.recentTurns.splice(index, 1)
}

/** 提交决策模型测试（Dry-Run），完全不写会话表或真实路由日志。 */
async function runTest() {
  if (running.value) return
  if (!form.inputText.trim()) {
    error.value = '请输入用于决策模型测试的用户提问正文'
    return
  }
  if (draftCredentialBlocked.value) {
    error.value = '草稿已修改接入地址、Workspace ID 或 Region，请先在左侧填写新的 API Key 再试跑'
    return
  }

  running.value = true
  error.value = ''
  try {
    const cleanTurns = form.recentTurns
      .map(turn => ({ role: turn.role, text: turn.text.trim() }))
      .filter(turn => turn.text.length > 0)

    const payload = {
      input_text: form.inputText.trim(),
      previous_agent_key: form.previousAgentKey || undefined,
      recent_turns: cleanTurns.length ? cleanTurns : undefined,
      draft_override: form.useDraft && props.draft ? { ...props.draft.override } : undefined
    }
    result.value = await agentRoutingAdmin.testRouting(payload)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '决策模型测试执行失败，请稍后重试'
  } finally {
    running.value = false
  }
}

/** 将候选概率分布按概率从高到低排序，并附带展示名称。 */
const sortedProbabilities = computed(() => {
  if (!result.value) return []
  const agentNameMap = new Map(props.enabledAgents.map(item => [item.agent_key, item.display_name]))
  return Object.entries(result.value.probabilities ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([key, prob]) => ({
      agentKey: key,
      displayName: agentNameMap.get(key) || (key === result.value?.selected_agent.agent_key ? result.value.selected_agent.display_name : key),
      probability: Math.max(0, Math.min(1, prob))
    }))
})

/** 计算估算 Token 占主模型上下文窗口的百分比（0..100）。 */
const tokenUsagePercent = computed(() => {
  const ratio = result.value?.token_estimate?.ratio ?? 0
  return Math.min(100, Math.round(ratio * 1000) / 10)
})
</script>

<template>
  <div class="routing-test-panel">
    <a-card title="决策模型测试（Dry-Run）">
      <template #extra>
        <a-tag color="blue">不写入真实会话与路由日志</a-tag>
      </template>

      <a-alert v-if="error" class="panel-alert" type="error" show-icon :message="error" closable @close="error = ''" />

      <a-form layout="vertical" :disabled="running" autocomplete="off">
        <a-form-item label="模拟用户提问" html-for="test-input-text" required>
          <a-textarea
            id="test-input-text"
            v-model:value="form.inputText"
            :rows="3"
            placeholder="例如：帮我规划一个成都 3 天 2 晚的亲子游路线，顺便做一份可导出的图文攻略"
          />
        </a-form-item>

        <div class="test-controls-grid">
          <a-form-item label="模拟上一轮命中的 Agent（测试多轮粘性与降级）" html-for="test-prev-agent">
            <a-select
              id="test-prev-agent"
              v-model:value="form.previousAgentKey"
              :options="previousAgentOptions"
              allow-clear
              placeholder="无上一轮记录（首轮对话）"
            />
          </a-form-item>

          <a-form-item label="草稿覆写选项">
            <a-checkbox v-model:checked="form.useDraft">
              使用左侧未保存草稿参数执行测试
            </a-checkbox>
            <div v-if="form.useDraft && draft?.hasChanges" class="draft-hint">
              当前将应用左侧未保存配置（不落库）。
            </div>
          </a-form-item>
        </div>

        <a-alert
          v-if="draftCredentialBlocked"
          class="panel-alert"
          type="warning"
          show-icon
          message="左侧草稿修改了接入地址、Workspace ID 或 Region，请先在左侧输入临时 API Key 再执行草稿测试。"
        />

        <!-- 模拟近期对话上下文 -->
        <div class="turns-box">
          <div class="turns-head">
            <strong>模拟近期对话上下文（可选，最多 8 条消息）</strong>
            <a-space size="small">
              <a-button size="small" :disabled="form.recentTurns.length >= MAX_RECENT_TURNS" @click="addTurn('user')">
                + 用户消息
              </a-button>
              <a-button size="small" :disabled="form.recentTurns.length >= MAX_RECENT_TURNS" @click="addTurn('assistant')">
                + 助手回复
              </a-button>
            </a-space>
          </div>

          <div v-for="(turn, index) in form.recentTurns" :key="index" class="turn-row">
            <a-select
              v-model:value="turn.role"
              size="small"
              style="width: 112px"
              :options="[{ label: '用户', value: 'user' }, { label: '助手', value: 'assistant' }]"
            />
            <a-input
              v-model:value="turn.text"
              size="small"
              :placeholder="turn.role === 'user' ? '输入模拟历史用户提问' : '输入模拟历史助手回复'"
            />
            <a-button size="small" danger @click="removeTurn(index)">移除</a-button>
          </div>
        </div>

        <a-button type="primary" :loading="running" :disabled="!canRun" @click="runTest">
          执行决策模型测试
        </a-button>
      </a-form>
    </a-card>

    <!-- 测试结果详情展示 -->
    <template v-if="result">
      <a-card size="small" title="路由决策结论">
        <div class="conclusion-head">
          <div class="conclusion-agent">
            <strong>{{ result.selected_agent.display_name }}</strong>
            <code>{{ result.selected_agent.agent_key }}</code>
            <a-tag v-if="result.selected_agent.is_default" color="blue">默认兜底</a-tag>
            <a-tag :color="getBehaviorModeMeta(result.selected_agent.behavior_mode).color">
              {{ getBehaviorModeMeta(result.selected_agent.behavior_mode).label }}
            </a-tag>
          </div>

          <a-space wrap>
            <a-tag :color="getRouteSourceMeta(result.route_source).color">
              {{ getRouteSourceMeta(result.route_source).label }}
            </a-tag>
            <a-tag>耗时 {{ result.latency_ms }} ms</a-tag>
          </a-space>
        </div>

        <a-alert
          v-if="result.fallback_reason"
          class="panel-alert"
          :type="getRouteSourceMeta(result.route_source).isFallback ? 'warning' : 'info'"
          show-icon
          :message="`降级/兜底原因（${result.fallback_reason}）：${getFallbackReasonLabel(result.fallback_reason)}`"
        />

        <div class="conclusion-meta">
          <span v-if="result.predicted_agent_key">
            模型原始判定：<code>{{ result.predicted_agent_key }}</code>
          </span>
          <span v-if="result.confidence !== undefined && result.confidence !== null">
            命中置信度：<strong>{{ formatPercent(result.confidence, 1) }}</strong>（阈值 {{ formatPercent(result.threshold, 1) }}）
          </span>
          <span v-if="result.provider_request_id">
            请求 ID：<code>{{ result.provider_request_id }}</code>
          </span>
        </div>

        <!-- 候选概率条与置信度阈值线 -->
        <div v-if="sortedProbabilities.length" class="prob-section">
          <div class="prob-header">
            <strong>候选 Agent 概率分布</strong>
            <span class="prob-threshold-legend">
              虚线为当前置信度阈值：{{ formatPercent(result.threshold, 0) }}
            </span>
          </div>

          <div class="prob-list">
            <div v-for="item in sortedProbabilities" :key="item.agentKey" class="prob-row">
              <div class="prob-label">
                <span>{{ item.displayName }}</span>
                <code>{{ item.agentKey }}</code>
              </div>
              <div class="prob-track">
                <div
                  class="prob-fill"
                  :class="{ 'is-selected': item.agentKey === result.selected_agent.agent_key }"
                  :style="{ width: `${item.probability * 100}%` }"
                />
                <div
                  class="prob-threshold-line"
                  :style="{ left: `${Math.max(0, Math.min(1, result.threshold)) * 100}%` }"
                  :title="`置信度阈值 ${formatPercent(result.threshold, 0)}`"
                />
              </div>
              <span class="prob-value">{{ formatPercent(item.probability, 1) }}</span>
            </div>
          </div>
        </div>
      </a-card>

      <!-- 生效工具清单、剔除告警与 Token 预算评估 -->
      <a-card size="small" title="装配能力与提示词 Token 评估">
        <div class="cap-block">
          <div class="cap-title">生效内置工具（{{ result.effective_tools.length }}）</div>
          <div v-if="result.effective_tools.length" class="tag-wrap">
            <a-tag v-for="tool in result.effective_tools" :key="tool" color="blue">
              {{ getBuiltinToolLabel(tool) }}（{{ tool }}）
            </a-tag>
          </div>
          <span v-else class="muted-text">本轮无可用内置工具（将走无工具降级模式）</span>
        </div>

        <div class="cap-block">
          <div class="cap-title">生效外部 MCP 工具（{{ result.effective_mcp_tools.length }}）</div>
          <div v-if="result.effective_mcp_tools.length" class="tag-wrap">
            <a-tag v-for="tool in result.effective_mcp_tools" :key="tool" color="cyan">{{ tool }}</a-tag>
          </div>
          <span v-else class="muted-text">本轮无已装载的外部 MCP 工具</span>
        </div>

        <div v-if="result.protocol_sections.length" class="cap-block">
          <div class="cap-title">已动态注入平台协议分段</div>
          <div class="tag-wrap">
            <a-tag v-for="sec in result.protocol_sections" :key="sec">{{ getProtocolSectionLabel(sec) }}</a-tag>
          </div>
        </div>

        <a-alert
          v-for="(warn, idx) in result.omitted_warnings"
          :key="`omit-${idx}`"
          class="panel-alert"
          type="warning"
          show-icon
          :message="`能力裁剪提醒：${warn}`"
        />

        <a-alert
          v-for="(warn, idx) in result.prompt_warnings"
          :key="`prompt-${idx}`"
          class="panel-alert"
          type="warning"
          show-icon
          :message="`提示词检查（${warn.field}）：${warn.message}`"
        />

        <!-- 估算 Token 占比进度条 -->
        <div class="token-box">
          <div class="token-head">
            <strong>三层拼装提示词估算 Token：{{ result.token_estimate.total_tokens }}</strong>
            <span class="muted-text">
              System {{ result.token_estimate.system_tokens }} + Tool {{ result.token_estimate.tool_tokens }}
              <template v-if="result.model_context_budget > 0">
                · 主模型上下文预算 {{ result.model_context_budget }}（占比 {{ formatPercent(result.token_estimate.ratio, 1) }}）
              </template>
            </span>
          </div>

          <a-progress
            v-if="result.model_context_budget > 0"
            :percent="tokenUsagePercent"
            :status="result.token_estimate.exceeds_warning ? 'exception' : 'normal'"
            size="small"
          />
          <a-alert
            v-if="result.token_estimate.exceeds_warning && result.token_estimate.warning_message"
            class="panel-alert"
            type="warning"
            show-icon
            :message="result.token_estimate.warning_message"
          />
        </div>
      </a-card>

      <!-- 真实消息序列与拼装后提示词预览 -->
      <a-card size="small" title="真实消息序列与拼装提示词预览">
        <a-collapse>
          <a-collapse-panel key="seq" :header="`发往主模型的真实消息序列（${result.message_sequence_preview.length} 条）`">
            <div class="seq-list">
              <div v-for="(msg, idx) in result.message_sequence_preview" :key="idx" class="seq-item">
                <div class="seq-head">
                  <a-tag>{{ msg.role }}</a-tag>
                  <strong>{{ msg.label }}</strong>
                </div>
                <pre class="seq-content">{{ msg.content }}</pre>
              </div>
            </div>
          </a-collapse-panel>

          <a-collapse-panel key="sys" header="查看拼装后 System Prompt">
            <pre class="seq-content">{{ result.assembled_system_prompt || '（空）' }}</pre>
          </a-collapse-panel>

          <a-collapse-panel key="tool" header="查看三层拼装后 ADK Tool Prompt">
            <pre class="seq-content">{{ result.assembled_tool_prompt || '（无可用工具，Tool Prompt 为空）' }}</pre>
          </a-collapse-panel>
        </a-collapse>
      </a-card>
    </template>
  </div>
</template>

<style scoped>
.routing-test-panel { display: grid; gap: 16px; min-width: 0; }
.panel-alert { margin-bottom: 12px; }
.test-controls-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0 14px;
}
.draft-hint { font-size: 12px; color: #1677ff; margin-top: 4px; }
.turns-box {
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 10px 12px;
  background: #fafafa;
  display: grid;
  gap: 8px;
  margin-bottom: 14px;
}
.turns-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.turn-row { display: flex; align-items: center; gap: 8px; }
.conclusion-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-bottom: 10px;
}
.conclusion-agent { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.conclusion-agent code, .conclusion-meta code { font-size: 12px; color: #595959; }
.conclusion-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 13px;
  color: #595959;
  margin-bottom: 12px;
}
.prob-section { border-top: 1px dashed #e8e8e8; padding-top: 10px; display: grid; gap: 8px; }
.prob-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.prob-threshold-legend { font-size: 12px; color: #cf1322; }
.prob-list { display: grid; gap: 8px; }
.prob-row { display: grid; grid-template-columns: minmax(110px, 160px) 1fr 56px; align-items: center; gap: 10px; }
.prob-label { min-width: 0; display: grid; font-size: 12px; }
.prob-label span { font-weight: 500; color: #141414; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prob-label code { color: #8c8c8c; font-size: 11px; }
.prob-track {
  position: relative;
  height: 12px;
  border-radius: 6px;
  background: #f0f0f0;
  overflow: visible;
}
.prob-fill {
  height: 100%;
  border-radius: 6px;
  background: #91caff;
  transition: width 0.2s ease;
}
.prob-fill.is-selected { background: #1677ff; }
.prob-threshold-line {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 0;
  border-left: 2px dashed #cf1322;
}
.prob-value { text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; color: #262626; }
.cap-block { margin-bottom: 10px; }
.cap-title { font-size: 13px; font-weight: 500; margin-bottom: 6px; color: #262626; }
.tag-wrap { display: flex; flex-wrap: wrap; gap: 6px; }
.muted-text { font-size: 12px; color: #8c8c8c; }
.token-box {
  border-top: 1px dashed #e8e8e8;
  padding-top: 10px;
  display: grid;
  gap: 8px;
}
.token-head { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.seq-list { display: grid; gap: 10px; }
.seq-item { border: 1px solid #f0f0f0; border-radius: 6px; padding: 8px 10px; background: #fafafa; }
.seq-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.seq-content {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.55;
  max-height: 280px;
  overflow: auto;
  background: #fff;
  padding: 8px;
  border-radius: 4px;
  border: 1px solid #f0f0f0;
}
</style>
