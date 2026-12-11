<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import {
  agentRoutingAdmin,
  type RoutingConfig,
  type RoutingConfigSnapshot,
  type RoutingConfigUpdate,
  type RoutingCredentialAction,
  type RoutingDraftOverride
} from '@/api/agentRoutingAdmin'
import { ALIYUN_REGION_OPTIONS, utf8ByteLength } from './labels'

const DEPRECATED_PREVIEW_MODEL = 'decision-model-preview'
const MAX_INSTRUCTIONS_BYTES = 4096

/** 向父页面与右侧测试面板同步的未保存草稿状态。 */
export interface RoutingPanelDraft {
  hasChanges: boolean
  targetChanged: boolean
  credentialAction: RoutingCredentialAction
  apiKey: string
  override: RoutingDraftOverride
}

const props = withDefaults(defineProps<{
  snapshot?: RoutingConfigSnapshot | null
  loading?: boolean
}>(), {
  snapshot: null,
  loading: false
})

const emit = defineEmits<{
  saved: [config: RoutingConfig]
  'draft-change': [draft: RoutingPanelDraft]
}>()

const saving = shallowRef(false)
const error = shallowRef('')
const notice = shallowRef('')

const form = reactive({
  enabled: false,
  provider: 'aliyun_systemone',
  endpoint: '',
  workspaceID: '',
  region: 'cn-beijing',
  modelName: 'decision-model',
  credentialAction: 'keep' as RoutingCredentialAction,
  apiKey: '',
  decisionInstructions: '',
  confidenceThreshold: 0.65,
  timeoutMS: 1500,
  contextRecentTurns: 2,
  logInputPreview: true,
  logRetentionDays: 30
})

/** 从最新服务端快照同步表单状态，明文密钥输入框始终重置为空。 */
function syncFromSnapshot(snap: RoutingConfigSnapshot | null | undefined) {
  if (!snap) return
  const cfg = snap.config
  form.enabled = cfg.enabled
  form.provider = cfg.provider || 'aliyun_systemone'
  form.endpoint = cfg.endpoint || ''
  form.workspaceID = cfg.workspace_id || ''
  form.region = cfg.region || 'cn-beijing'
  form.modelName = cfg.model_name || 'decision-model'
  form.credentialAction = cfg.has_api_key ? 'keep' : 'replace'
  form.apiKey = ''
  form.decisionInstructions = cfg.decision_instructions || ''
  form.confidenceThreshold = cfg.confidence_threshold ?? 0.65
  form.timeoutMS = cfg.timeout_ms ?? 1500
  form.contextRecentTurns = cfg.context_recent_turns ?? 2
  form.logInputPreview = cfg.log_input_preview ?? true
  form.logRetentionDays = cfg.log_retention_days ?? 30
}

watch(
  () => props.snapshot,
  snap => {
    syncFromSnapshot(snap)
  },
  { immediate: true }
)

const savedConfig = computed(() => props.snapshot?.config)

/** 检测 endpoint、workspace_id 或 region 任一项是否相对已保存配置发生变化。 */
const targetChanged = computed(() => {
  const cfg = savedConfig.value
  if (!cfg) return false
  return (
    form.endpoint.trim() !== (cfg.endpoint || '').trim() ||
    form.workspaceID.trim().toLowerCase() !== (cfg.workspace_id || '').trim().toLowerCase() ||
    (form.region || '').trim().toLowerCase() !== (cfg.region || '').trim().toLowerCase()
  )
})

/** 当接入目标发生变化时，强制联动禁止沿用旧密钥（keep），自动切为重输（replace）。 */
watch(targetChanged, changed => {
  if (changed && form.credentialAction === 'keep') {
    form.credentialAction = 'replace'
  }
})

/** 计算当前草稿是否与已保存配置存在差异。 */
const hasChanges = computed(() => {
  const cfg = savedConfig.value
  if (!cfg) return false
  return (
    form.enabled !== cfg.enabled ||
    form.endpoint.trim() !== (cfg.endpoint || '').trim() ||
    form.workspaceID.trim().toLowerCase() !== (cfg.workspace_id || '').trim().toLowerCase() ||
    (form.region || '').trim().toLowerCase() !== (cfg.region || '').trim().toLowerCase() ||
    form.modelName.trim() !== (cfg.model_name || '').trim() ||
    form.decisionInstructions.trim() !== (cfg.decision_instructions || '').trim() ||
    Math.round(form.confidenceThreshold * 100) !== Math.round(cfg.confidence_threshold * 100) ||
    form.timeoutMS !== cfg.timeout_ms ||
    form.contextRecentTurns !== cfg.context_recent_turns ||
    form.logInputPreview !== cfg.log_input_preview ||
    form.logRetentionDays !== cfg.log_retention_days ||
    form.credentialAction !== 'keep' ||
    form.apiKey.trim() !== ''
  )
})

const instructionsBytes = computed(() => utf8ByteLength(form.decisionInstructions.trim()))
const isPreviewModel = computed(() => form.modelName.trim().toLowerCase() === DEPRECATED_PREVIEW_MODEL)

/** 判断改地址联动密钥及开启总开关条件是否满足，控制保存按钮可用性与内联提示。 */
const credentialGuardMessage = computed(() => {
  const cfg = savedConfig.value
  if (!cfg) return ''
  if (targetChanged.value && form.credentialAction === 'keep') {
    return '已修改接入地址、Workspace ID 或 Region，严禁沿用旧密钥，请重新输入 API Key 后再保存。'
  }
  if (targetChanged.value && form.credentialAction === 'replace' && !form.apiKey.trim()) {
    return '已修改接入地址、Workspace ID 或 Region，请填写新的 API Key 后再保存（或选择清空凭据并保持关闭）。'
  }
  if (form.credentialAction === 'replace' && !form.apiKey.trim() && form.enabled) {
    return '开启自动路由前必须输入有效的 API Key。'
  }
  if (form.enabled && form.credentialAction === 'clear') {
    return '开启自动路由时不能清空 API Key。'
  }
  if (form.enabled && form.credentialAction === 'keep' && (!cfg.has_api_key || !cfg.credential_available)) {
    return '当前尚未保存可用凭据，请切换到「替换密钥」并输入 API Key 后再开启自动路由。'
  }
  return ''
})

const canSave = computed(() => {
  if (!savedConfig.value || saving.value || props.loading) return false
  if (isPreviewModel.value) return false
  if (targetChanged.value && form.credentialAction === 'keep') return false
  if (form.credentialAction === 'replace' && !form.apiKey.trim()) {
    // 若从未保存过凭据且当前仍关闭、且仅调非密钥参数时允许 keep；一旦处于 replace 模式则必须填 key
    if (targetChanged.value || form.enabled || savedConfig.value.has_api_key) return false
  }
  if (form.enabled && form.credentialAction === 'clear') return false
  if (form.enabled && form.credentialAction === 'keep' && (!savedConfig.value.has_api_key || !savedConfig.value.credential_available)) {
    return false
  }
  return true
})

/** 将草稿变化实时同步给父组件，供右侧决策模型测试面板直接消费。 */
watch(
  () => ({
    hasChanges: hasChanges.value,
    targetChanged: targetChanged.value,
    credentialAction: form.credentialAction,
    apiKey: form.apiKey,
    override: {
      enabled: form.enabled,
      provider: form.provider,
      endpoint: form.endpoint.trim(),
      workspace_id: form.workspaceID.trim().toLowerCase(),
      region: (form.region || '').trim().toLowerCase(),
      model_name: form.modelName.trim(),
      api_key: form.apiKey.trim() || undefined,
      decision_instructions: form.decisionInstructions.trim(),
      confidence_threshold: form.confidenceThreshold,
      timeout_ms: form.timeoutMS,
      context_recent_turns: form.contextRecentTurns
    } as RoutingDraftOverride
  }),
  draft => {
    emit('draft-change', draft)
  },
  { immediate: true, deep: true }
)

/** 校验全部配置字段，返回错误描述或空字符串。 */
function validateForm(): string {
  if (!savedConfig.value) return '配置尚未加载完成，请稍后重试'
  if (isPreviewModel.value) {
    return '禁止使用即将下线的 decision-model-preview，请使用正式版 decision-model'
  }
  if (!form.modelName.trim() || utf8ByteLength(form.modelName.trim()) > 128) {
    return '决策模型名称不能为空且不能超过 128 字节'
  }
  if (!form.endpoint.trim() && !form.workspaceID.trim() && form.enabled) {
    return '开启自动路由前，请填写百炼 Workspace ID 或自定义合规 HTTPS Endpoint'
  }
  if (credentialGuardMessage.value) {
    return credentialGuardMessage.value
  }
  if (form.credentialAction === 'replace' && !form.apiKey.trim()) {
    return '替换凭据时请输入明文 API Key'
  }
  if (!form.decisionInstructions.trim() || instructionsBytes.value > MAX_INSTRUCTIONS_BYTES) {
    return '全局决策总指令不能为空且不能超过 4096 字节'
  }
  if (form.confidenceThreshold < 0 || form.confidenceThreshold > 1) {
    return '置信度阈值必须在 0.0 到 1.0 之间'
  }
  if (!Number.isInteger(form.timeoutMS) || form.timeoutMS < 500 || form.timeoutMS > 5000) {
    return '单次调用超时须为 500 到 5000 之间的整数毫秒'
  }
  if (!Number.isInteger(form.contextRecentTurns) || form.contextRecentTurns < 0 || form.contextRecentTurns > 4) {
    return '近期对话轮数须为 0 到 4 之间的整数'
  }
  if (!Number.isInteger(form.logRetentionDays) || form.logRetentionDays < 1 || form.logRetentionDays > 180) {
    return '日志保留天数须为 1 到 180 之间的整数'
  }
  return ''
}

/** 构造提交更新载荷并持久化配置，完成后立即清空明文 API Key。 */
async function handleSave() {
  if (!savedConfig.value || saving.value) return
  const validationError = validateForm()
  if (validationError) {
    error.value = validationError
    return
  }

  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    // 若未保存过密钥、未改目标且未填密钥也未开启，允许按 keep 提交其余标量参数。
    const effectiveAction: RoutingCredentialAction =
      form.credentialAction === 'replace' && !form.apiKey.trim() && !savedConfig.value.has_api_key && !targetChanged.value && !form.enabled
        ? 'keep'
        : form.credentialAction

    const payload: RoutingConfigUpdate = {
      revision: savedConfig.value.revision,
      enabled: form.enabled,
      provider: form.provider,
      endpoint: form.endpoint.trim(),
      workspace_id: form.workspaceID.trim().toLowerCase(),
      region: (form.region || '').trim().toLowerCase(),
      model_name: form.modelName.trim(),
      credential_action: effectiveAction,
      api_key: effectiveAction === 'replace' ? form.apiKey : undefined,
      decision_instructions: form.decisionInstructions.trim(),
      confidence_threshold: Number(form.confidenceThreshold.toFixed(2)),
      timeout_ms: form.timeoutMS,
      context_recent_turns: form.contextRecentTurns,
      log_input_preview: form.logInputPreview,
      log_retention_days: form.logRetentionDays
    }

    const updated = await agentRoutingAdmin.updateConfig(payload)
    form.apiKey = ''
    form.credentialAction = updated.has_api_key ? 'keep' : 'replace'
    notice.value = '决策路由配置已保存。'
    emit('saved', updated)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '保存决策路由配置失败，请刷新核对'
  } finally {
    saving.value = false
  }
}

/** 生成当前接入地址预览，便于管理员确认百炼拼接结果。 */
const resolvedEndpointPreview = computed(() => {
  if (form.endpoint.trim()) return form.endpoint.trim()
  if (form.workspaceID.trim() && (form.region || '').trim()) {
    return `https://${form.workspaceID.trim().toLowerCase()}.${(form.region || '').trim().toLowerCase()}.maas.aliyuncs.com/compatible-mode/v1/systemone`
  }
  return '尚未指定 Workspace ID 或自定义 Endpoint'
})

/** 超过 10 个启用 Agent 时的区分度提醒。 */
const discriminationWarningText = computed(() => {
  if (!props.snapshot) return ''
  if (props.snapshot.discrimination_warning) return props.snapshot.discrimination_warning
  if (props.snapshot.enabled_agent_count > 10) {
    return `当前已启用 ${props.snapshot.enabled_agent_count} 个专家 Agent（超过建议上限 10 个），启用专家过多可能降低决策模型区分度并增加单次推理开销。`
  }
  return ''
})
</script>

<template>
  <div class="routing-config-panel">
    <a-alert v-if="error" type="error" show-icon :message="error" closable @close="error = ''" />
    <a-alert v-if="notice" type="success" show-icon :message="notice" closable @close="notice = ''" />

    <a-alert
      v-if="discriminationWarningText"
      type="warning"
      show-icon
      :message="discriminationWarningText"
    />

    <a-card title="决策路由配置" :loading="loading && !snapshot">
      <template #extra>
        <span v-if="savedConfig" class="cfg-revision">修订 {{ savedConfig.revision }}</span>
      </template>

      <a-form layout="vertical" :disabled="saving || !savedConfig" autocomplete="off">
        <!-- 总开关与隐私处理说明 -->
        <div class="switch-banner">
          <div>
            <div class="switch-title">前置决策自动路由总开关</div>
            <div class="switch-desc">
              {{
                form.enabled
                  ? '已开启：普通对话将先经过阿里云百炼决策模型选择专家 Agent。'
                  : '已关闭：当前全部普通对话直接走默认兜底 Agent，不发起外部决策调用。'
              }}
            </div>
          </div>
          <a-switch
            v-model:checked="form.enabled"
            aria-label="自动路由总开关"
            checked-children="开启"
            un-checked-children="关闭"
          />
        </div>

        <a-alert
          class="privacy-notice"
          type="info"
          show-icon
          message="隐私与第三方处理说明"
          description="开启自动路由后，用户的当前提问及近期简短对话摘要将发送至第三方阿里云百炼决策服务（System One）进行意图路由判定；关闭「日志记录提问摘要」仅停止在本地路由日志表中持久化用户提问文本。"
        />

        <!-- 阿里云百炼接入配置 -->
        <h4 class="sub-heading">阿里云百炼接入与凭据</h4>
        <div class="cfg-grid">
          <a-form-item label="供应商" html-for="routing-provider">
            <a-input id="routing-provider" value="阿里云百炼 System One (aliyun_systemone)" readonly />
          </a-form-item>

          <a-form-item
            label="决策模型名称"
            html-for="routing-model-name"
            required
            extra="请使用正式版 decision-model（严禁使用即将下线的 decision-model-preview）。"
          >
            <a-input id="routing-model-name" v-model:value="form.modelName" :maxlength="128" placeholder="decision-model" />
          </a-form-item>
        </div>

        <a-alert
          v-if="isPreviewModel"
          class="inline-alert"
          type="error"
          show-icon
          message="禁止使用 decision-model-preview，请改为正式版 decision-model。"
        />

        <div class="cfg-grid">
          <a-form-item label="Workspace ID" html-for="routing-workspace-id" extra="留空自定义 Endpoint 时必填">
            <a-input
              id="routing-workspace-id"
              v-model:value="form.workspaceID"
              :maxlength="128"
              placeholder="例如：llm-xxxxxxxx"
            />
          </a-form-item>

          <a-form-item label="地域（Region）" html-for="routing-region">
            <a-select
              id="routing-region"
              v-model:value="form.region"
              :options="ALIYUN_REGION_OPTIONS"
            />
          </a-form-item>
        </div>

        <a-form-item
          label="自定义 HTTPS Endpoint（可选）"
          html-for="routing-endpoint"
          :extra="`当前实际目标地址：${resolvedEndpointPreview}`"
        >
          <a-input
            id="routing-endpoint"
            v-model:value="form.endpoint"
            :maxlength="512"
            placeholder="留空则按 Workspace ID 与地域自动拼装百炼标准地址"
          />
        </a-form-item>

        <!-- API Key 凭据操作与改地址强制重输联动 -->
        <div class="credential-box">
          <div class="credential-status-row">
            <strong>API Key 凭据</strong>
            <a-tag v-if="savedConfig?.has_api_key && savedConfig?.credential_available" color="green">
              已保存可用密文凭据
            </a-tag>
            <a-tag v-else-if="savedConfig?.has_api_key" color="red">
              已存凭据不可解密，请替换
            </a-tag>
            <a-tag v-else color="default">尚未配置密钥</a-tag>
          </div>

          <a-radio-group v-model:value="form.credentialAction" class="credential-actions">
            <a-radio value="keep" :disabled="!savedConfig?.has_api_key || targetChanged">
              保留当前密钥
            </a-radio>
            <a-radio value="replace">替换 / 输入新密钥</a-radio>
            <a-radio value="clear" :disabled="!savedConfig?.has_api_key">清空已存密钥</a-radio>
          </a-radio-group>

          <a-alert
            v-if="targetChanged"
            class="inline-alert"
            type="warning"
            show-icon
            message="接入地址、Workspace ID 或 Region 已变更：出于安全防外泄要求，禁止沿用旧密钥，请重新输入 API Key 后再保存。"
          />

          <a-form-item
            v-if="form.credentialAction === 'replace'"
            label="DashScope API Key"
            html-for="routing-api-key"
            :required="targetChanged || form.enabled || !!savedConfig?.has_api_key"
            extra="仅用于加密持久化或本次草稿测试，保存后立即清空输入框。"
          >
            <a-input-password
              id="routing-api-key"
              v-model:value="form.apiKey"
              autocomplete="new-password"
              :maxlength="4096"
              placeholder="请输入阿里云百炼 API Key"
            />
          </a-form-item>
        </div>

        <a-alert
          v-if="credentialGuardMessage"
          class="inline-alert"
          type="error"
          show-icon
          :message="credentialGuardMessage"
        />

        <!-- 决策参数区 -->
        <h4 class="sub-heading">决策参数与日志策略</h4>
        <a-form-item
          label="全局决策总指令（decision_instructions）"
          html-for="routing-instructions"
          required
          :extra="`${instructionsBytes} / ${MAX_INSTRUCTIONS_BYTES} 字节`"
        >
          <a-textarea
            id="routing-instructions"
            v-model:value="form.decisionInstructions"
            :rows="3"
            placeholder="引导决策模型结合用户输入、previous_agent 与近期对话选择最合适的专家 Agent。"
          />
        </a-form-item>

        <div class="cfg-grid">
          <a-form-item label="置信度命中阈值" html-for="routing-threshold" extra="低于阈值时走粘性降级或默认兜底（默认 0.65）">
            <div class="slider-row">
              <a-slider
                v-model:value="form.confidenceThreshold"
                :min="0"
                :max="1"
                :step="0.01"
                style="flex: 1"
              />
              <a-input-number
                id="routing-threshold"
                v-model:value="form.confidenceThreshold"
                :min="0"
                :max="1"
                :step="0.05"
                :precision="2"
                style="width: 88px"
              />
            </div>
          </a-form-item>

          <a-form-item label="单次调用超时（毫秒）" html-for="routing-timeout" extra="允许范围 500..5000，默认 1500ms">
            <a-input-number
              id="routing-timeout"
              v-model:value="form.timeoutMS"
              :min="500"
              :max="5000"
              :step="100"
              :precision="0"
              style="width: 100%"
            />
          </a-form-item>

          <a-form-item label="近期对话上下文轮数" html-for="routing-recent-turns" extra="0..4 轮（默认 2 轮）">
            <a-input-number
              id="routing-recent-turns"
              v-model:value="form.contextRecentTurns"
              :min="0"
              :max="4"
              :precision="0"
              style="width: 100%"
            />
          </a-form-item>

          <a-form-item label="路由日志保留天数" html-for="routing-retention-days" extra="1..180 天（默认 30 天）">
            <a-input-number
              id="routing-retention-days"
              v-model:value="form.logRetentionDays"
              :min="1"
              :max="180"
              :precision="0"
              style="width: 100%"
            />
          </a-form-item>
        </div>

        <div class="privacy-switch-row">
          <div>
            <strong>路由日志记录用户提问摘要</strong>
            <div class="switch-desc">开启时截断保存最多 600 字节提问文本便于调优排查；关闭则日志中提问摘要留空。</div>
          </div>
          <a-switch
            v-model:checked="form.logInputPreview"
            aria-label="日志记录提问摘要"
            checked-children="记录"
            un-checked-children="不记录"
          />
        </div>

        <div class="save-bar">
          <a-button
            type="primary"
            :loading="saving"
            :disabled="!canSave"
            @click="handleSave"
          >
            保存路由配置
          </a-button>
          <span v-if="hasChanges" class="unsaved-hint">存在未保存修改，可在右侧勾选草稿执行决策模型测试</span>
        </div>
      </a-form>
    </a-card>

    <!-- 自动同步参与决策的候选 Agent 只读清单 -->
    <a-card size="small" :title="`当前参与决策候选的启用 Agent（${snapshot?.enabled_agent_count ?? 0} 个）`">
      <template #extra>
        <RouterLink to="/admin/agent/profiles">前往 Agent 管理维护</RouterLink>
      </template>
      <a-empty v-if="!snapshot?.enabled_agents?.length" description="暂无启用的 Agent 档案" />
      <div v-else class="candidate-list">
        <div v-for="agent in snapshot.enabled_agents" :key="agent.id" class="candidate-item">
          <div class="candidate-head">
            <strong>{{ agent.display_name }}</strong>
            <code>{{ agent.agent_key }}</code>
            <a-tag v-if="agent.is_default" color="blue">默认兜底</a-tag>
          </div>
          <div class="candidate-criteria">{{ agent.route_criteria }}</div>
        </div>
      </div>
    </a-card>
  </div>
</template>

<style scoped>
.routing-config-panel { display: grid; gap: 16px; min-width: 0; }
.cfg-revision { font-size: 12px; color: #8c8c8c; }
.switch-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 12px 14px;
  background: #fafafa;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  margin-bottom: 12px;
}
.switch-title { font-weight: 600; color: #141414; margin-bottom: 2px; }
.switch-desc { font-size: 12px; color: #595959; line-height: 1.5; }
.privacy-notice { margin-bottom: 16px; }
.sub-heading { margin: 12px 0 10px; font-size: 14px; font-weight: 600; color: #141414; }
.cfg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0 14px;
}
.inline-alert { margin-bottom: 12px; }
.credential-box {
  border: 1px solid #e8e8e8;
  border-radius: 8px;
  padding: 12px 14px;
  background: #fafafa;
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
}
.credential-status-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.credential-actions { display: flex; flex-wrap: wrap; gap: 8px 16px; }
.slider-row { display: flex; align-items: center; gap: 12px; }
.privacy-switch-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  margin-bottom: 16px;
}
.save-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.unsaved-hint { font-size: 12px; color: #d46b08; }
.candidate-list { display: grid; gap: 8px; }
.candidate-item {
  border: 1px solid #f0f0f0;
  border-radius: 6px;
  padding: 8px 10px;
  background: #fafafa;
}
.candidate-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.candidate-head code { font-size: 12px; color: #595959; }
.candidate-criteria { font-size: 12px; color: #595959; line-height: 1.5; }
</style>
