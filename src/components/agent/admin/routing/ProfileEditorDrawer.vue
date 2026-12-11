<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import {
  agentProfileAdmin,
  type AgentProfileItem,
  type BehaviorMode,
  type KnowledgeScopeMode,
  type MCPBinding,
  type ProfileCapabilities,
  type SaveProfileResult
} from '@/api/agentProfileAdmin'
import {
  BEHAVIOR_MODE_OPTIONS,
  STANDARD_BUILTIN_TOOLS,
  getBuiltinToolLabel,
  unicodeRuneCount,
  utf8ByteLength
} from './labels'
import ProfileMcpBinder from './ProfileMcpBinder.vue'

const AGENT_KEY_REGEX = /^[a-z][a-z0-9_]{1,47}$/
const MAX_ROUTE_CRITERIA_RUNES = 300
const MAX_ROUTE_CRITERIA_BYTES = 900
const MAX_PROMPT_BYTES = 8192
const MAX_DISPLAY_NAME_BYTES = 80
const MAX_DESCRIPTION_BYTES = 500

const props = withDefaults(defineProps<{
  open: boolean
  profile?: AgentProfileItem | null
  capabilities?: ProfileCapabilities | null
  loadingCapabilities?: boolean
}>(), {
  profile: null,
  capabilities: null,
  loadingCapabilities: false
})

const emit = defineEmits<{
  close: []
  saved: [result: SaveProfileResult]
}>()

const saving = shallowRef(false)
const error = shallowRef('')

const form = reactive({
  agentKey: '',
  displayName: '',
  description: '',
  routeCriteria: '',
  systemPrompt: '',
  toolPrompt: '',
  behaviorMode: 'direct' as BehaviorMode,
  builtinTools: [] as string[],
  knowledgeScopeMode: 'inherit' as KnowledgeScopeMode,
  knowledgeBaseIDs: [] as string[],
  mcpBindings: [] as MCPBinding[],
  sortOrder: 100 as number | null
})

const isEdit = computed(() => !!props.profile)
const drawerTitle = computed(() =>
  props.profile ? `编辑 Agent：${props.profile.display_name}` : '新建专家 Agent'
)

/** 从当前档案或默认空白模板重置抽屉表单。 */
watch(
  () => [props.open, props.profile] as const,
  ([open, target]) => {
    if (!open) return
    error.value = ''
    if (target) {
      form.agentKey = target.agent_key
      form.displayName = target.display_name
      form.description = target.description
      form.routeCriteria = target.route_criteria
      form.systemPrompt = target.system_prompt
      form.toolPrompt = target.tool_prompt
      form.behaviorMode = target.behavior_mode
      form.builtinTools = [...target.builtin_tools]
      form.knowledgeScopeMode = target.knowledge_scope_mode
      form.knowledgeBaseIDs = [...target.knowledge_base_ids]
      form.mcpBindings = target.mcp_bindings.map(item => ({
        ...item,
        tool_raw_names: [...item.tool_raw_names]
      }))
      form.sortOrder = target.sort_order
    } else {
      form.agentKey = ''
      form.displayName = ''
      form.description = ''
      form.routeCriteria = ''
      form.systemPrompt = ''
      form.toolPrompt = ''
      form.behaviorMode = 'direct'
      form.builtinTools = ['knowledge_search', 'web_search', 'web_fetch', 'history_recall']
      form.knowledgeScopeMode = 'inherit'
      form.knowledgeBaseIDs = []
      form.mcpBindings = []
      form.sortOrder = 100
    }
  },
  { immediate: true }
)

/** 字数与 UTF-8 字节计数，确保与后端 CHECK 约束严格一致。 */
const routeCriteriaRunes = computed(() => unicodeRuneCount(form.routeCriteria.trim()))
const routeCriteriaBytes = computed(() => utf8ByteLength(form.routeCriteria.trim()))
const systemPromptBytes = computed(() => utf8ByteLength(form.systemPrompt.trim()))
const toolPromptBytes = computed(() => utf8ByteLength(form.toolPrompt.trim()))
const descriptionBytes = computed(() => utf8ByteLength(form.description.trim()))
const displayNameBytes = computed(() => utf8ByteLength(form.displayName.trim()))

const routeCriteriaOverLimit = computed(
  () => routeCriteriaRunes.value > MAX_ROUTE_CRITERIA_RUNES || routeCriteriaBytes.value > MAX_ROUTE_CRITERIA_BYTES
)
const systemPromptOverLimit = computed(() => systemPromptBytes.value > MAX_PROMPT_BYTES)
const toolPromptOverLimit = computed(() => toolPromptBytes.value > MAX_PROMPT_BYTES)

const hasKnowledgeSearch = computed(() => form.builtinTools.includes('knowledge_search'))

/** 合并全局能力目录与标准内置工具清单，统一输出复选框元数据。 */
const builtinToolOptions = computed(() => {
  const globalMap = new Map((props.capabilities?.builtin_tools ?? []).map(item => [item.name, item]))
  const knownNames = new Set(STANDARD_BUILTIN_TOOLS.map(item => item.name))
  const list = STANDARD_BUILTIN_TOOLS.map(item => {
    const globalCfg = globalMap.get(item.name)
    return {
      name: item.name,
      label: globalCfg?.label || item.label,
      globalKnown: !!globalCfg,
      enabled: globalCfg ? globalCfg.enabled : true,
      ready: globalCfg ? globalCfg.ready : true,
      reason: globalCfg?.reason
    }
  })
  // 保留任何历史或额外已勾选的工具名。
  for (const name of form.builtinTools) {
    if (!knownNames.has(name)) {
      const globalCfg = globalMap.get(name)
      list.push({
        name,
        label: globalCfg?.label || getBuiltinToolLabel(name),
        globalKnown: !!globalCfg,
        enabled: globalCfg ? globalCfg.enabled : true,
        ready: globalCfg ? globalCfg.ready : true,
        reason: globalCfg?.reason
      })
    }
  }
  return list
})

/** 知识库下拉多选选项。 */
const knowledgeOptions = computed(() =>
  (props.capabilities?.knowledge_bases ?? []).map(base => ({
    label: base.name,
    value: base.id
  }))
)

/** 在切换为继承全局知识库范围时同步清空子集列表。 */
function handleScopeModeChange(mode: KnowledgeScopeMode) {
  form.knowledgeScopeMode = mode
  if (mode === 'inherit') {
    form.knowledgeBaseIDs = []
  }
}

/** 校验表单并返回错误文案，通过时返回空字符串。 */
function validateForm(): string {
  const key = form.agentKey.trim()
  if (!isEdit.value && !AGENT_KEY_REGEX.test(key)) {
    return 'Agent 标识须以小写字母开头，仅含小写字母、数字和下划线，长度 2 到 48 位'
  }
  const displayName = form.displayName.trim()
  if (!displayName || /[\r\n]/.test(displayName) || displayNameBytes.value > MAX_DISPLAY_NAME_BYTES) {
    return '展示名称不能为空、不可包含换行，且不能超过 80 字节'
  }
  if (descriptionBytes.value > MAX_DESCRIPTION_BYTES) {
    return '简介说明不能超过 500 字节'
  }
  if (!form.routeCriteria.trim()) {
    return '路由适用场景说明不能为空'
  }
  if (routeCriteriaRunes.value > MAX_ROUTE_CRITERIA_RUNES) {
    return `路由适用场景说明不能超过 ${MAX_ROUTE_CRITERIA_RUNES} 字（当前 ${routeCriteriaRunes.value} 字）`
  }
  if (routeCriteriaBytes.value > MAX_ROUTE_CRITERIA_BYTES) {
    return `路由适用场景说明不能超过 ${MAX_ROUTE_CRITERIA_BYTES} 字节（当前 ${routeCriteriaBytes.value} 字节）`
  }
  if (!form.systemPrompt.trim()) {
    return '系统提示词不能为空'
  }
  if (systemPromptOverLimit.value) {
    return `系统提示词不能超过 8 KB（${MAX_PROMPT_BYTES} 字节，当前 ${systemPromptBytes.value} 字节）`
  }
  if (toolPromptOverLimit.value) {
    return `工具与行为提示词不能超过 8 KB（${MAX_PROMPT_BYTES} 字节，当前 ${toolPromptBytes.value} 字节）`
  }
  if (form.sortOrder === null || !Number.isInteger(form.sortOrder) || form.sortOrder < 0 || form.sortOrder > 10000) {
    return '排序权重须为 0 到 10000 之间的整数'
  }
  for (const binding of form.mcpBindings) {
    if (binding.mode === 'selected' && !binding.tool_raw_names.length) {
      return 'MCP 子集绑定模式下至少需要勾选 1 个工具'
    }
  }
  return ''
}

/** 规范化提交的 MCP 绑定载荷（整包绑定清空工具名数组）。 */
function buildNormalizedBindings(): MCPBinding[] {
  return form.mcpBindings.map(item => ({
    service_id: item.service_id,
    mode: item.mode,
    tool_raw_names: item.mode === 'selected' ? [...item.tool_raw_names] : [],
    attach_mode: 'always'
  }))
}

/** 保存 Agent 档案，成功后将结果与非阻塞告警回传父页面。 */
async function handleSave() {
  if (saving.value) return
  const validationError = validateForm()
  if (validationError) {
    error.value = validationError
    return
  }

  saving.value = true
  error.value = ''
  try {
    const scopeMode = form.knowledgeScopeMode
    const baseIDs = scopeMode === 'selected' ? [...form.knowledgeBaseIDs] : []
    const mcpBindings = buildNormalizedBindings()

    let result: SaveProfileResult
    if (props.profile) {
      result = await agentProfileAdmin.update(props.profile.id, {
        revision: props.profile.revision,
        display_name: form.displayName.trim(),
        description: form.description.trim(),
        route_criteria: form.routeCriteria.trim(),
        system_prompt: form.systemPrompt.trim(),
        tool_prompt: form.toolPrompt.trim(),
        behavior_mode: form.behaviorMode,
        builtin_tools: [...form.builtinTools],
        knowledge_scope_mode: scopeMode,
        knowledge_base_ids: baseIDs,
        mcp_bindings: mcpBindings,
        sort_order: form.sortOrder ?? 100
      })
    } else {
      result = await agentProfileAdmin.create({
        agent_key: form.agentKey.trim(),
        display_name: form.displayName.trim(),
        description: form.description.trim(),
        route_criteria: form.routeCriteria.trim(),
        system_prompt: form.systemPrompt.trim(),
        tool_prompt: form.toolPrompt.trim(),
        behavior_mode: form.behaviorMode,
        builtin_tools: [...form.builtinTools],
        knowledge_scope_mode: scopeMode,
        knowledge_base_ids: baseIDs,
        mcp_bindings: mcpBindings,
        sort_order: form.sortOrder ?? 100
      })
    }
    emit('saved', result)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '保存 Agent 档案失败，请核对后重试'
  } finally {
    saving.value = false
  }
}

/** 关闭抽屉（提交期间禁止误关）。 */
function handleClose() {
  if (saving.value) return
  emit('close')
}
</script>

<template>
  <a-drawer
    :open="open"
    :title="drawerTitle"
    :width="760"
    :mask-closable="!saving"
    :closable="!saving"
    @close="handleClose"
  >
    <div class="editor-body">
      <a-alert v-if="error" type="error" show-icon :message="error" closable @close="error = ''" />

      <a-alert
        v-if="profile?.is_default"
        type="info"
        show-icon
        message="当前为全库唯一默认兜底 Agent，路由异常或关闭自动路由时将兜底承接用户请求，不可停用或删除。"
      />

      <a-form layout="vertical" :disabled="saving" autocomplete="off">
        <!-- 1. 基础信息与路由识别 -->
        <section class="editor-section">
          <h3 class="section-title">1. 基础信息与路由识别</h3>
          <div class="field-grid">
            <a-form-item
              label="显示名称"
              html-for="profile-display-name"
              required
              :extra="`${displayNameBytes} / ${MAX_DISPLAY_NAME_BYTES} 字节`"
            >
              <a-input
                id="profile-display-name"
                v-model:value="form.displayName"
                placeholder="例如：前端大师"
              />
            </a-form-item>

            <a-form-item
              label="Agent 标识（agent_key）"
              html-for="profile-agent-key"
              required
              :extra="isEdit ? '创建后不可修改，用于决策模型选项与日志溯源。' : '2~48 位小写字母、数字或下划线，须以小写字母开头。'"
            >
              <a-input
                id="profile-agent-key"
                v-model:value="form.agentKey"
                :disabled="isEdit"
                :maxlength="48"
                placeholder="例如：frontend_master"
              />
            </a-form-item>

            <a-form-item label="排序权重" html-for="profile-sort-order" extra="0..10000，越小在列表与候选中越靠前">
              <a-input-number
                id="profile-sort-order"
                v-model:value="form.sortOrder"
                :min="0"
                :max="10000"
                :precision="0"
                style="width: 100%"
              />
            </a-form-item>
          </div>

          <a-form-item
            label="简介说明（后台备注）"
            html-for="profile-description"
            :extra="`${descriptionBytes} / ${MAX_DESCRIPTION_BYTES} 字节`"
          >
            <a-input
              id="profile-description"
              v-model:value="form.description"
              placeholder="简要记录该 Agent 的适用范围与维护说明"
            />
          </a-form-item>

          <a-form-item
            label="路由适用场景描述（route_criteria）"
            html-for="profile-route-criteria"
            required
          >
            <a-textarea
              id="profile-route-criteria"
              v-model:value="form.routeCriteria"
              :rows="3"
              placeholder="清晰描述该 Agent 最擅长处理的请求类型、关键词与边界（建议 100~300 字），后端将自动拼装进决策模型选项条件。"
            />
            <template #extra>
              <div class="counter-row" :class="{ 'is-danger': routeCriteriaOverLimit }">
                <span>{{ routeCriteriaRunes }} / {{ MAX_ROUTE_CRITERIA_RUNES }} 字（{{ routeCriteriaBytes }} / {{ MAX_ROUTE_CRITERIA_BYTES }} 字节）</span>
                <span v-if="routeCriteriaOverLimit">已超出 300 字或 900 字节上限，请精简描述以保持决策区分度</span>
                <span v-else>建议控制在 100~300 字，与其他专家边界保持清晰区分</span>
              </div>
            </template>
          </a-form-item>
        </section>

        <!-- 2. 提示词与行为模式 -->
        <section class="editor-section">
          <h3 class="section-title">2. 提示词与行为模式</h3>

          <a-form-item label="行为模式" required>
            <div class="behavior-cards">
              <button
                v-for="item in BEHAVIOR_MODE_OPTIONS"
                :key="item.value"
                type="button"
                class="behavior-card"
                :class="{ active: form.behaviorMode === item.value }"
                :disabled="saving"
                :data-behavior="item.value"
                @click="form.behaviorMode = item.value"
              >
                <div class="behavior-card-head">
                  <strong>{{ item.label }}</strong>
                  <a-tag :color="item.color">{{ item.value }}</a-tag>
                </div>
                <p>{{ item.description }}</p>
              </button>
            </div>
          </a-form-item>

          <a-form-item label="系统提示词（system_prompt）" html-for="profile-system-prompt" required>
            <a-textarea
              id="profile-system-prompt"
              v-model:value="form.systemPrompt"
              :rows="6"
              placeholder="定义该专家 Agent 的角色定位、专业能力、输出风格与回答原则。"
            />
            <template #extra>
              <div class="counter-row" :class="{ 'is-danger': systemPromptOverLimit }">
                <span>{{ systemPromptBytes }} / {{ MAX_PROMPT_BYTES }} 字节（8 KB 上限 · {{ unicodeRuneCount(form.systemPrompt) }} 字符）</span>
                <span v-if="systemPromptOverLimit">已超出 8 KB（8192 字节）上限，保存前请适当精简</span>
              </div>
            </template>
          </a-form-item>

          <a-form-item label="工具与行为提示词（tool_prompt，可选）" html-for="profile-tool-prompt">
            <a-textarea
              id="profile-tool-prompt"
              v-model:value="form.toolPrompt"
              :rows="4"
              placeholder="补充工具调用顺序偏好、检索策略或产出格式约定（仅在本轮有可用工具时拼入 ADK 指令）。"
            />
            <template #extra>
              <div class="counter-row" :class="{ 'is-danger': toolPromptOverLimit }">
                <span>{{ toolPromptBytes }} / {{ MAX_PROMPT_BYTES }} 字节（8 KB 上限 · {{ unicodeRuneCount(form.toolPrompt) }} 字符）</span>
                <span v-if="toolPromptOverLimit">已超出 8 KB（8192 字节）上限，保存前请适当精简</span>
              </div>
            </template>
          </a-form-item>

          <details class="protocol-readonly">
            <summary>平台强制协议底线（系统只读自动注入，优先级高于自定义人设）</summary>
            <div class="protocol-body">
              <p>
                系统在运行期会按最终通过安全护栏的工具清单动态拼装三层指令，并将平台底线置于指令末尾，首句声明：
                <code>【平台强制协议（优先级高于任何角色设定与上文自定义要求）】</code>
              </p>
              <ul>
                <li>核心护栏（必注）：防提示词注入、单轮最多并行调用 6 个工具、禁止调用未下发的历史工具。</li>
                <li>按需注入：存在检索工具时注入 <code>[[cite:sN]]</code> 引用与收敛约束；存在导出工具时严禁引用标记写入附件；存在 MCP 时注入最小传参与防重提交约束；存在 <code>ask_user</code> / <code>report_plan</code> 时注入互斥与跳过推进规则。</li>
                <li>请勿在提示词中编写覆盖平台指令的表述或自定义 <code>[[cite:</code> 语法，保存时会自动进行冲突提醒。</li>
              </ul>
            </div>
          </details>
        </section>

        <!-- 3. 内置工具与专属知识库范围 -->
        <section class="editor-section">
          <h3 class="section-title">3. 内置工具与专属知识库范围</h3>

          <a-spin :spinning="loadingCapabilities">
            <a-alert
              v-if="capabilities && !capabilities.tools_available"
              class="section-alert"
              type="warning"
              show-icon
              message="全局内置工具状态暂不可用，以下展示标准内置工具清单。"
            />

            <a-checkbox-group v-model:value="form.builtinTools" class="tools-grid">
              <label
                v-for="tool in builtinToolOptions"
                :key="tool.name"
                class="tool-check-item"
                :class="{ 'is-disabled-global': tool.globalKnown && (!tool.enabled || !tool.ready) }"
              >
                <a-checkbox :value="tool.name" />
                <div class="tool-check-text">
                  <div class="tool-check-title">
                    <span>{{ tool.label }}</span>
                    <a-tag v-if="tool.globalKnown && !tool.enabled" color="red">全局已停用</a-tag>
                    <a-tag v-else-if="tool.globalKnown && !tool.ready" color="orange">全局未就绪</a-tag>
                  </div>
                  <code>{{ tool.name }}</code>
                </div>
              </label>
            </a-checkbox-group>

            <div class="kb-scope-box">
              <div class="kb-scope-head">
                <strong>专属知识库范围</strong>
                <span class="kb-scope-tip">
                  最终生效范围 = Agent 设定 ∩ 全局「工具管理」知识库范围（交集为空时自动摘除检索工具）
                </span>
              </div>

              <template v-if="hasKnowledgeSearch">
                <a-radio-group
                  :value="form.knowledgeScopeMode"
                  :disabled="saving"
                  @update:value="handleScopeModeChange"
                >
                  <a-radio value="inherit">继承全局知识库范围</a-radio>
                  <a-radio value="selected">指定专属知识库子集</a-radio>
                </a-radio-group>

                <div v-if="form.knowledgeScopeMode === 'selected'" class="kb-select-wrap">
                  <a-alert
                    v-if="capabilities && !capabilities.knowledge_available"
                    type="warning"
                    show-icon
                    message="知识库目录暂不可用，无法加载候选知识库列表。"
                  />
                  <a-select
                    v-model:value="form.knowledgeBaseIDs"
                    mode="multiple"
                    allow-clear
                    show-search
                    option-filter-prop="label"
                    placeholder="选择该 Agent 可检索的专属知识库"
                    :options="knowledgeOptions"
                    style="width: 100%"
                  />
                  <div v-if="!form.knowledgeBaseIDs.length" class="kb-empty-warn">
                    当前未勾选任何知识库，运行时因交集为空将自动摘除知识库检索工具。
                  </div>
                </div>
              </template>
              <div v-else class="kb-muted">
                当前未勾选「知识库检索（knowledge_search）」，知识库范围设置暂不生效。
              </div>
            </div>
          </a-spin>
        </section>

        <!-- 4. MCP 能力绑定 -->
        <section class="editor-section">
          <h3 class="section-title">4. 外部 MCP 能力绑定</h3>
          <ProfileMcpBinder
            v-model="form.mcpBindings"
            :services="capabilities?.mcp_services ?? []"
            :mcp-available="capabilities?.mcp_available ?? true"
            :disabled="saving"
          />
        </section>
      </a-form>
    </div>

    <template #footer>
      <div class="drawer-footer">
        <span class="footer-note">
          {{ isEdit ? `当前修订号：${profile?.revision}` : '新建后默认处于停用状态，核对无误后再启用' }}
        </span>
        <a-space>
          <a-button :disabled="saving" @click="handleClose">取消</a-button>
          <a-button type="primary" :loading="saving" @click="handleSave">保存 Agent 档案</a-button>
        </a-space>
      </div>
    </template>
  </a-drawer>
</template>

<style scoped>
.editor-body { display: grid; gap: 16px; }
.editor-section {
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 16px;
  background: #fff;
  display: grid;
  gap: 8px;
}
.section-title { margin: 0 0 8px; font-size: 15px; font-weight: 600; color: #141414; }
.section-alert { margin-bottom: 12px; }
.field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 0 12px;
}
.counter-row {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 12px;
  color: #8c8c8c;
  margin-top: 4px;
}
.counter-row.is-danger { color: #cf1322; font-weight: 500; }
.behavior-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
}
.behavior-card {
  text-align: left;
  border: 1px solid #e5e5e5;
  border-radius: 8px;
  padding: 10px 12px;
  background: #fafafa;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.behavior-card:hover { border-color: #91caff; }
.behavior-card.active { background: #e6f4ff; border-color: #1677ff; }
.behavior-card-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 6px; }
.behavior-card p { margin: 0; font-size: 12px; color: #595959; line-height: 1.5; }
.protocol-readonly {
  background: #f9fafb;
  border: 1px solid #e8e8e8;
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 13px;
}
.protocol-readonly summary { cursor: pointer; font-weight: 500; color: #262626; }
.protocol-body { margin-top: 8px; color: #595959; line-height: 1.6; }
.protocol-body p { margin: 0 0 6px; }
.protocol-body ul { margin: 0; padding-left: 18px; }
.tools-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 10px;
  width: 100%;
}
.tool-check-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #e8e8e8;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}
.tool-check-item.is-disabled-global { background: #fffbe6; border-color: #ffe58f; }
.tool-check-text { min-width: 0; }
.tool-check-title { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; font-size: 13px; color: #141414; }
.tool-check-text code { font-size: 12px; color: #8c8c8c; }
.kb-scope-box {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed #e8e8e8;
  display: grid;
  gap: 10px;
}
.kb-scope-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 6px; }
.kb-scope-tip, .kb-muted { font-size: 12px; color: #8c8c8c; }
.kb-select-wrap { display: grid; gap: 8px; }
.kb-empty-warn { font-size: 12px; color: #d46b08; }
.drawer-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.footer-note { font-size: 12px; color: #8c8c8c; }
</style>
