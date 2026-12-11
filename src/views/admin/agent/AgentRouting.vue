<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from 'vue'
import { agentRoutingAdmin, type RoutingConfig, type RoutingConfigSnapshot } from '@/api/agentRoutingAdmin'
import RoutingConfigPanel, { type RoutingPanelDraft } from '@/components/agent/admin/routing/RoutingConfigPanel.vue'
import RoutingTestPanel from '@/components/agent/admin/routing/RoutingTestPanel.vue'

const snapshot = shallowRef<RoutingConfigSnapshot | null>(null)
const loading = shallowRef(false)
const error = shallowRef('')
const draft = shallowRef<RoutingPanelDraft | null>(null)

const lifetime = new AbortController()
onUnmounted(() => lifetime.abort())

/** 加载最新决策路由配置快照与参与候选的已启用 Agent 摘要。 */
async function load() {
  loading.value = true
  error.value = ''
  try {
    snapshot.value = await agentRoutingAdmin.getConfig(lifetime.signal)
  } catch (reason) {
    if (!lifetime.signal.aborted) {
      error.value = reason instanceof Error ? reason.message : '读取决策路由配置失败，请刷新重试'
    }
  } finally {
    loading.value = false
  }
}

/** 保存配置成功后更新快照并重新同步候选 Agent 摘要。 */
async function handleSaved(_saved: RoutingConfig) {
  await load()
}

/** 接收左侧配置面板的实时草稿，透传给右侧决策模型测试面板。 */
function handleDraftChange(nextDraft: RoutingPanelDraft) {
  draft.value = nextDraft
}

onMounted(load)
</script>

<template>
  <section class="admin-page">
    <header class="admin-page-head">
      <div>
        <h1 class="admin-page-title">决策路由与测试</h1>
        <p class="admin-page-description">
          配置阿里云百炼 System One 前置决策模型参数，并在右侧「决策模型测试」中实时检验候选概率分布、降级行为与三层提示词装配效果。
        </p>
      </div>
      <a-button :loading="loading" @click="load">刷新配置</a-button>
    </header>

    <a-alert v-if="error" type="error" show-icon :message="error" closable @close="error = ''" />

    <div class="routing-split">
      <RoutingConfigPanel
        :snapshot="snapshot"
        :loading="loading"
        @saved="handleSaved"
        @draft-change="handleDraftChange"
      />
      <RoutingTestPanel
        :enabled-agents="snapshot?.enabled_agents ?? []"
        :draft="draft"
      />
    </div>
  </section>
</template>

<style scoped>
.routing-split {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 20px;
  align-items: start;
}
@media (max-width: 1120px) {
  .routing-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
