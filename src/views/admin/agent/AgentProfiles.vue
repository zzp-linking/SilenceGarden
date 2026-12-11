<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef } from 'vue'
import {
  agentProfileAdmin,
  type AgentProfileItem,
  type ProfileCapabilities,
  type PromptWarning,
  type SaveProfileResult
} from '@/api/agentProfileAdmin'
import ProfileEditorDrawer from '@/components/agent/admin/routing/ProfileEditorDrawer.vue'
import { formatDateTime, getBehaviorModeMeta } from '@/components/agent/admin/routing/labels'

const MAX_ACTIVE_PROFILES = 32

const items = shallowRef<AgentProfileItem[]>([])
const capabilities = shallowRef<ProfileCapabilities | null>(null)
const loading = shallowRef(false)
const loadingCapabilities = shallowRef(false)
const busyID = shallowRef('')
const error = shallowRef('')
const notice = shallowRef('')
const promptWarnings = shallowRef<PromptWarning[]>([])

const drawerOpen = shallowRef(false)
const editingProfile = shallowRef<AgentProfileItem | null>(null)

const lifetime = new AbortController()
onUnmounted(() => lifetime.abort())

const atCapacity = computed(() => items.value.length >= MAX_ACTIVE_PROFILES)

const columns = [
  { title: 'Agent 名称 / 标识', key: 'name', width: 250 },
  { title: '行为模式', key: 'behavior', width: 130 },
  { title: '能力与全局健康', key: 'capabilities', width: 280 },
  { title: '启用状态', key: 'enabled', width: 120 },
  { title: '排序 / 修订', key: 'meta', width: 150 },
  { title: '操作', key: 'actions', width: 230 }
]

/** 读取全部活跃 Agent 档案及全局可用能力目录。 */
async function refresh() {
  loading.value = true
  error.value = ''
  try {
    const [listResult, capResult] = await Promise.all([
      agentProfileAdmin.list(lifetime.signal),
      agentProfileAdmin.capabilities(lifetime.signal)
    ])
    items.value = listResult.items ?? []
    capabilities.value = capResult
  } catch (reason) {
    if (!lifetime.signal.aborted) {
      error.value = reason instanceof Error ? reason.message : '加载 Agent 列表失败，请刷新重试'
    }
  } finally {
    loading.value = false
  }
}

/** 仅刷新能力目录，用于打开抽屉前确保拿到最新全局开关与 MCP 工具清单。 */
async function ensureCapabilities() {
  loadingCapabilities.value = true
  try {
    capabilities.value = await agentProfileAdmin.capabilities(lifetime.signal)
  } catch {
    // 若刷新失败保留已有缓存能力目录，避免阻塞编辑抽屉打开。
  } finally {
    loadingCapabilities.value = false
  }
}

/** 打开新建 Agent 抽屉。 */
function openCreate() {
  if (atCapacity.value) return
  editingProfile.value = null
  drawerOpen.value = true
  void ensureCapabilities()
}

/** 打开编辑 Agent 抽屉（先请求最新详情以确保修订号新鲜）。 */
async function openEdit(record: AgentProfileItem) {
  editingProfile.value = record
  drawerOpen.value = true
  void ensureCapabilities()
  try {
    const latest = await agentProfileAdmin.get(record.id, lifetime.signal)
    if (drawerOpen.value && editingProfile.value?.id === record.id) {
      editingProfile.value = latest
    }
  } catch {
    // 拉取详情失败时保留列表快照并由用户手动刷新。
  }
}

/** 处理档案保存成功事件：关闭抽屉、刷新列表并展示温和提示词警告。 */
async function handleSaved(result: SaveProfileResult) {
  drawerOpen.value = false
  editingProfile.value = null
  promptWarnings.value = result.warnings ?? []
  notice.value = `Agent「${result.profile.display_name}」已保存（修订 ${result.profile.revision}）。`
  await refresh()
}

/** 切换 Agent 启停状态（默认兜底 Agent 严禁停用）。 */
async function toggleEnabled(record: AgentProfileItem, nextEnabled: boolean) {
  if (busyID.value || (record.is_default && !nextEnabled)) return
  busyID.value = record.id
  error.value = ''
  notice.value = ''
  try {
    const res = await agentProfileAdmin.update(record.id, {
      revision: record.revision,
      enabled: nextEnabled
    })
    notice.value = `Agent「${res.profile.display_name}」已${res.profile.enabled ? '启用' : '停用'}。`
    await refresh()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '切换启用状态失败，请刷新核对'
  } finally {
    busyID.value = ''
  }
}

/** 将指定 Agent 设为全库唯一默认兜底（事务内自动启用）。 */
async function setAsDefault(record: AgentProfileItem) {
  if (busyID.value || record.is_default) return
  busyID.value = record.id
  error.value = ''
  notice.value = ''
  try {
    const updated = await agentProfileAdmin.setDefault(record.id, record.revision)
    notice.value = `已将「${updated.display_name}」设为默认兜底 Agent。`
    await refresh()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '设置默认兜底失败，请刷新核对'
  } finally {
    busyID.value = ''
  }
}

/** 软删除非默认 Agent（保留历史会话与路由日志快照）。 */
async function softDelete(record: AgentProfileItem) {
  if (busyID.value || record.is_default) return
  busyID.value = record.id
  error.value = ''
  notice.value = ''
  try {
    const deleted = await agentProfileAdmin.delete(record.id, record.revision)
    notice.value = `Agent「${deleted.display_name}」已软删除（历史运行与日志快照已保留）。`
    await refresh()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '删除 Agent 失败，请刷新核对'
  } finally {
    busyID.value = ''
  }
}

/** 生成知识库范围摘要标签文案。 */
function knowledgeSummary(record: AgentProfileItem): string {
  if (!record.builtin_tools.includes('knowledge_search')) return '未启用知识检索'
  if (record.knowledge_scope_mode === 'selected') {
    return `指定 ${record.knowledge_base_ids.length} 个知识库`
  }
  return '继承全局知识库'
}

onMounted(refresh)
</script>

<template>
  <section class="admin-page">
    <header class="admin-page-head">
      <div>
        <h1 class="admin-page-title">Agent 管理</h1>
        <p class="admin-page-description">
          维护多智能体专家档案、提示词、行为模式、内置工具与 MCP 绑定；系统始终保留唯一的默认兜底 Agent（最多 {{ MAX_ACTIVE_PROFILES }} 个）。
        </p>
      </div>
      <a-space wrap>
        <a-button :loading="loading" :disabled="!!busyID" @click="refresh">刷新</a-button>
        <a-tooltip :title="atCapacity ? `已达活跃 Agent 数量上限（${MAX_ACTIVE_PROFILES} 个）` : ''">
          <a-button type="primary" :disabled="atCapacity || !!busyID" @click="openCreate">
            新建 Agent
          </a-button>
        </a-tooltip>
      </a-space>
    </header>

    <a-alert v-if="error" type="error" show-icon :message="error" closable @close="error = ''" />
    <a-alert v-if="notice" type="success" show-icon :message="notice" closable @close="notice = ''" />

    <a-alert
      v-if="promptWarnings.length"
      type="warning"
      show-icon
      closable
      message="提示词保存期静态检查提醒（非阻塞）"
      @close="promptWarnings = []"
    >
      <template #description>
        <ul class="warning-list">
          <li v-for="(warn, idx) in promptWarnings" :key="idx">
            <code>{{ warn.field }}</code>：{{ warn.message }}
          </li>
        </ul>
      </template>
    </a-alert>

    <a-card :bordered="false">
      <a-table
        :columns="columns"
        :data-source="items"
        row-key="id"
        :loading="loading"
        :pagination="false"
        :scroll="{ x: 1080 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'name'">
            <div class="agent-name-row">
              <strong>{{ record.display_name }}</strong>
              <a-tag v-if="record.is_default" color="blue">默认兜底</a-tag>
            </div>
            <div class="admin-muted admin-mono">{{ record.agent_key }}</div>
            <div v-if="record.description" class="agent-desc">{{ record.description }}</div>
          </template>

          <template v-else-if="column.key === 'behavior'">
            <a-tag :color="getBehaviorModeMeta(record.behavior_mode).color">
              {{ getBehaviorModeMeta(record.behavior_mode).label }}
            </a-tag>
          </template>

          <template v-else-if="column.key === 'capabilities'">
            <div class="cap-tags">
              <a-tag>内置工具 {{ record.builtin_tools.length }} 项</a-tag>
              <a-tag>{{ knowledgeSummary(record) }}</a-tag>
              <a-tag>MCP {{ record.mcp_bindings.length }} 项</a-tag>
            </div>

            <a-tooltip v-if="record.unavailable_warnings?.length" placement="topLeft">
              <template #title>
                <div v-for="(warn, idx) in record.unavailable_warnings" :key="idx">• {{ warn }}</div>
              </template>
              <a-tag color="warning" class="warn-badge">
                {{ record.unavailable_warnings.length }} 项全局不可用告警
              </a-tag>
            </a-tooltip>
          </template>

          <template v-else-if="column.key === 'enabled'">
            <a-tooltip :title="record.is_default ? '默认兜底 Agent 必须保持启用，不可停用' : ''">
              <a-switch
                :checked="record.enabled"
                :disabled="record.is_default || !!busyID"
                :loading="busyID === record.id"
                :aria-label="`启停 ${record.display_name}`"
                checked-children="启用"
                un-checked-children="停用"
                @change="(checked: boolean) => toggleEnabled(record, checked)"
              />
            </a-tooltip>
          </template>

          <template v-else-if="column.key === 'meta'">
            <div>权重 {{ record.sort_order }}</div>
            <small class="admin-muted">修订 {{ record.revision }}</small>
            <div class="admin-muted meta-time">{{ formatDateTime(record.updated_at) }}</div>
          </template>

          <template v-else-if="column.key === 'actions'">
            <a-space wrap>
              <a-button size="small" :disabled="!!busyID" @click="openEdit(record)">编辑</a-button>

              <a-popconfirm
                v-if="!record.is_default"
                :title="`确认将「${record.display_name}」设为默认兜底并自动启用？`"
                ok-text="确认"
                cancel-text="取消"
                @confirm="setAsDefault(record)"
              >
                <a-button size="small" :disabled="!!busyID">设为默认</a-button>
              </a-popconfirm>

              <a-tooltip :title="record.is_default ? '默认兜底 Agent 不可删除' : ''">
                <a-popconfirm
                  :title="`确认软删除「${record.display_name}」？历史会话与路由日志将完整保留。`"
                  ok-text="确认删除"
                  cancel-text="取消"
                  :disabled="record.is_default || !!busyID"
                  @confirm="softDelete(record)"
                >
                  <a-button
                    size="small"
                    danger
                    :disabled="record.is_default || !!busyID"
                  >
                    删除
                  </a-button>
                </a-popconfirm>
              </a-tooltip>
            </a-space>
          </template>
        </template>
      </a-table>
    </a-card>

    <ProfileEditorDrawer
      :open="drawerOpen"
      :profile="editingProfile"
      :capabilities="capabilities"
      :loading-capabilities="loadingCapabilities"
      @close="drawerOpen = false"
      @saved="handleSaved"
    />
  </section>
</template>

<style scoped>
.warning-list { margin: 4px 0 0; padding-left: 18px; }
.agent-name-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.agent-desc { font-size: 12px; color: #595959; margin-top: 4px; }
.cap-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.warn-badge { margin-top: 6px; cursor: help; }
.meta-time { font-size: 12px; }
</style>
