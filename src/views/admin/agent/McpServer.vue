<script setup lang="ts">
import { computed, onMounted, onScopeDispose, shallowRef } from 'vue'
import { mcpServerAdmin, mcpServerError, type McpServerService } from '@/api/agentMcpServerAdmin'
import McpServerKeys from '@/components/agent/admin/McpServerKeys.vue'
import McpServerLogs from '@/components/agent/admin/McpServerLogs.vue'
import McpServerServiceSettings from '@/components/agent/admin/McpServerServiceSettings.vue'

const services = shallowRef<McpServerService[]>([]) // 已注册的对外 MCP 服务列表。
const selectedKey = shallowRef('') // 当前左侧选中的服务标识。
const protocolAvailable = shallowRef<boolean>() // 站内 /api/mcp 协议入口就绪状态。
const loading = shallowRef(false) // 服务列表加载状态。
const error = shallowRef('') // 服务列表加载错误。
const tab = shallowRef<'settings' | 'keys' | 'logs'>('settings') // 当前服务下的子页签。
const logKey = shallowRef('') // 从 Key 列表跳转日志时预填的 Key ID。
const lifetime = new AbortController() // 路由离开时取消只读请求。

const currentService = computed(() => services.value.find(item => item.service_key === selectedKey.value))
const issueDisabled = computed(() => {
  const service = currentService.value
  if (!service) return true
  // 独立进程服务（如 render）不依赖 server-go 的 /api/mcp 开关，可随时在后台签发 Key。
  return service.execution_mode !== 'external' && protocolAvailable.value === false
})

/** 刷新服务清单、启停状态、探活结果及各服务有效 Key 数。 */
async function refresh() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await mcpServerAdmin.services(lifetime.signal)
    services.value = result.items
    protocolAvailable.value = result.protocol_available
    if (!result.items.some(item => item.service_key === selectedKey.value)) {
      selectedKey.value = result.items[0]?.service_key ?? ''
    }
  } catch (reason) {
    if (lifetime.signal.aborted) return
    error.value = mcpServerError(reason)
  } finally {
    loading.value = false
  }
}

/** 切换当前选中的服务并清空跨服务的临时日志筛选。 */
function selectService(serviceKey: string) {
  if (selectedKey.value === serviceKey) return
  selectedKey.value = serviceKey
  logKey.value = ''
}

/** 将服务设置保存后的最新快照写回本地列表。 */
function applyUpdatedService(updated: McpServerService) {
  services.value = services.value.map(item => (item.service_key === updated.service_key ? updated : item))
}

/** 从当前服务的 Key 列表一键跳转到该服务的调用日志子页签。 */
function showLogs(id: string) {
  logKey.value = id
  tab.value = 'logs'
}

onMounted(refresh)
onScopeDispose(() => lifetime.abort())
</script>

<template>
  <section class="mcp-server-page" aria-labelledby="mcp-server-title">
    <header class="page-head">
      <div>
        <h2 id="mcp-server-title">MCP 对外服务</h2>
        <p>按服务隔离管理各 MCP 服务开关、专属 API Key 与调用日志。</p>
      </div>
      <a-button size="small" :loading="loading" @click="refresh">刷新服务</a-button>
    </header>

    <a-alert
      v-if="protocolAvailable === false"
      class="section-alert"
      type="warning"
      show-icon
      message="站内 /api/mcp 协议入口未就绪（不影响独立进程服务如网页渲染的开关和发钥管理）。"
    />
    <a-alert v-if="error" class="section-alert" type="error" show-icon :message="error" />

    <a-spin :spinning="loading && !services.length">
      <a-empty v-if="!services.length && !loading && !error" description="暂无已注册的 MCP 对外服务" />
      <div v-else-if="services.length" class="workspace-layout">
        <aside class="service-nav" aria-label="MCP 服务列表">
          <div class="service-nav-title">对外服务</div>
          <button
            v-for="item in services"
            :key="item.service_key"
            type="button"
            class="service-nav-item"
            :class="{ active: item.service_key === selectedKey }"
            @click="selectService(item.service_key)"
          >
            <div class="service-nav-row">
              <strong>{{ item.display_name }}</strong>
              <a-tag :color="item.enabled ? 'green' : 'default'" class="nav-tag">
                {{ item.enabled ? '启用' : '停用' }}
              </a-tag>
            </div>
            <div class="service-nav-meta">
              <code>{{ item.service_key }}</code>
              <span>{{ item.active_key_count }} 把有效 Key</span>
            </div>
          </button>
        </aside>

        <main v-if="currentService" class="service-detail">
          <div class="service-header">
            <div>
              <h3>{{ currentService.display_name }} <code>{{ currentService.service_key }}</code></h3>
              <p>{{ currentService.description }}</p>
            </div>
            <a-space wrap>
              <a-tag :color="currentService.execution_mode === 'external' ? 'purple' : 'blue'">
                {{ currentService.execution_mode === 'external' ? '独立进程' : '站内托管' }}
              </a-tag>
              <a-tag :color="currentService.available ? 'green' : 'red'">
                {{ currentService.available ? '在线可用' : '不可用' }}
              </a-tag>
            </a-space>
          </div>

          <a-tabs v-model:active-key="tab">
            <a-tab-pane key="settings" tab="设置">
              <McpServerServiceSettings
                :service="currentService"
                :protocol-available="protocolAvailable"
                @updated="applyUpdatedService"
                @refresh="refresh"
              />
            </a-tab-pane>
            <a-tab-pane key="keys" tab="API Key">
              <McpServerKeys
                :service="currentService"
                :issue-disabled="issueDisabled"
                @show-logs="showLogs"
                @changed="refresh"
              />
            </a-tab-pane>
            <a-tab-pane key="logs" tab="调用日志">
              <McpServerLogs :service="currentService" :selected-key-id="logKey" />
            </a-tab-pane>
          </a-tabs>
        </main>
      </div>
    </a-spin>
  </section>
</template>

<style scoped>
.mcp-server-page { max-width: 1380px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
.page-head h2 { margin: 0 0 4px; }
.page-head p { margin: 0; color: #595959; }
.section-alert { margin-bottom: 16px; }
.workspace-layout { display: grid; grid-template-columns: 248px minmax(0, 1fr); gap: 16px; align-items: start; }
.service-nav { background: #fff; border: 1px solid #f0f0f0; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.service-nav-title { font-size: 12px; font-weight: 600; color: #8c8c8c; padding: 2px 6px; }
.service-nav-item {
  width: 100%;
  text-align: left;
  background: #fafafa;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.service-nav-item:hover { background: #f5f5f5; }
.service-nav-item.active { background: #e6f4ff; border-color: #91caff; }
.service-nav-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
.nav-tag { margin-inline-end: 0; }
.service-nav-meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #595959; }
.service-detail { min-width: 0; }
.service-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 8px; }
.service-header h3 { margin: 0 0 4px; }
.service-header p { margin: 0; color: #595959; }
@media (max-width: 860px) {
  .workspace-layout { grid-template-columns: 1fr; }
  .service-nav { flex-direction: row; flex-wrap: wrap; }
  .service-nav-title { width: 100%; }
  .service-nav-item { flex: 1 1 200px; }
}
</style>
