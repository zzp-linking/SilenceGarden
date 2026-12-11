<script setup lang="ts">
import { computed } from 'vue'
import type { MCPBinding, MCPServiceCapability } from '@/api/agentProfileAdmin'
import type { McpTool } from '@/api/agentMcpAdmin'

type ServiceBindState = 'none' | 'all' | 'selected'

const props = withDefaults(defineProps<{
  modelValue: MCPBinding[]
  services: MCPServiceCapability[]
  mcpAvailable?: boolean
  disabled?: boolean
}>(), {
  mcpAvailable: true,
  disabled: false
})

const emit = defineEmits<{
  'update:modelValue': [value: MCPBinding[]]
}>()

const statusLabels: Record<McpTool['status'], { text: string; color: string }> = {
  available: { text: '可用', color: 'green' },
  missing: { text: '已缺失', color: 'orange' },
  incompatible: { text: '不兼容', color: 'red' }
}

/** 按 service_id 快速索引当前已绑定的 MCP 配置。 */
const bindingMap = computed(() => {
  const map = new Map<string, MCPBinding>()
  for (const item of props.modelValue) {
    map.set(item.service_id, item)
  }
  return map
})

/** 已绑定但当前服务目录中缺失的服务（例如已被删除或目录暂不可用）。 */
const orphanBindings = computed(() => {
  const knownIds = new Set(props.services.map(item => item.id))
  return props.modelValue.filter(item => !knownIds.has(item.service_id))
})

/** 获取指定服务当前的绑定状态：未绑定、整包或子集。 */
function getBindState(serviceID: string): ServiceBindState {
  const binding = bindingMap.value.get(serviceID)
  if (!binding) return 'none'
  return binding.mode === 'selected' ? 'selected' : 'all'
}

/** 获取子集模式下当前已勾选的工具 raw_name 列表。 */
function getSelectedRawNames(serviceID: string): string[] {
  return bindingMap.value.get(serviceID)?.tool_raw_names ?? []
}

/** 切换某个服务的绑定模式，并按规范维护稳定的绑定列表。 */
function changeBindState(svc: MCPServiceCapability, nextState: ServiceBindState) {
  if (props.disabled) return
  const others = props.modelValue.filter(item => item.service_id !== svc.id)
  if (nextState === 'none') {
    emit('update:modelValue', others)
    return
  }
  if (nextState === 'all') {
    emit('update:modelValue', [
      ...others,
      {
        service_id: svc.id,
        mode: 'all',
        tool_raw_names: [],
        attach_mode: 'always'
      }
    ])
    return
  }
  // 切入子集绑定时，默认预选当前已授权且可用的工具，避免空子集保存报错。
  const existing = bindingMap.value.get(svc.id)
  const defaultSelected = existing?.tool_raw_names.length
    ? [...existing.tool_raw_names]
    : svc.tools.filter(tool => tool.approved && tool.status === 'available').map(tool => tool.raw_name)
  emit('update:modelValue', [
    ...others,
    {
      service_id: svc.id,
      mode: 'selected',
      tool_raw_names: defaultSelected,
      attach_mode: 'always'
    }
  ])
}

/** 更新子集模式下选中的工具 raw_name 集合。 */
function updateSelectedTools(serviceID: string, rawNames: Array<string | number>) {
  if (props.disabled) return
  const nextNames = rawNames.map(item => String(item))
  const next = props.modelValue.map(item =>
    item.service_id === serviceID
      ? { ...item, mode: 'selected' as const, tool_raw_names: nextNames, attach_mode: 'always' as const }
      : item
  )
  emit('update:modelValue', next)
}

/** 移除目录中已失效的残留绑定。 */
function removeOrphan(serviceID: string) {
  if (props.disabled) return
  emit('update:modelValue', props.modelValue.filter(item => item.service_id !== serviceID))
}

/** 计算指定服务下仍存在于绑定中但已不在最新工具目录里的孤立工具名。 */
function getMissingRawNames(svc: MCPServiceCapability): string[] {
  const known = new Set(svc.tools.map(tool => tool.raw_name))
  return getSelectedRawNames(svc.id).filter(name => !known.has(name))
}

/** 计算指定服务中已授权且可用的工具数量。 */
function countApprovedAvailable(svc: MCPServiceCapability): number {
  return svc.tools.filter(tool => tool.approved && tool.status === 'available').length
}
</script>

<template>
  <div class="mcp-binder">
    <a-alert
      v-if="!mcpAvailable"
      type="warning"
      show-icon
      message="外部 MCP 服务目录暂不可用，可稍后刷新再配置绑定。"
    />
    <a-empty
      v-else-if="!services.length && !orphanBindings.length"
      description="暂无已配置的外部 MCP 服务，请先在「MCP 管理」中接入服务。"
    />

    <div v-if="orphanBindings.length" class="mcp-orphan-list">
      <a-alert
        v-for="orphan in orphanBindings"
        :key="orphan.service_id"
        type="warning"
        show-icon
        :message="`已绑定的 MCP 服务（${orphan.service_id}）在当前目录中不存在或已删除`"
      >
        <template #action>
          <a-button size="small" danger :disabled="disabled" @click="removeOrphan(orphan.service_id)">
            移除绑定
          </a-button>
        </template>
      </a-alert>
    </div>

    <div v-for="svc in services" :key="svc.id" class="mcp-service-card" :data-service-id="svc.id">
      <div class="mcp-service-head">
        <div class="mcp-service-meta">
          <div class="mcp-service-title">
            <strong>{{ svc.display_name }}</strong>
            <code class="mcp-key">{{ svc.service_key }}</code>
            <a-tag :color="svc.enabled ? 'green' : 'default'">
              {{ svc.enabled ? '全局已启用' : '全局已停用' }}
            </a-tag>
            <a-tag v-if="svc.discovered_connection_revision !== svc.connection_revision" color="orange">
              待重新发现
            </a-tag>
            <a-tag v-if="svc.discovery_error || svc.tools_error" color="red">
              目录异常
            </a-tag>
          </div>
          <div class="mcp-service-sub">
            共 {{ svc.tools.length }} 个已发现工具，其中 {{ countApprovedAvailable(svc) }} 个已授权且可用
          </div>
        </div>

        <a-radio-group
          :value="getBindState(svc.id)"
          button-style="solid"
          size="small"
          :disabled="disabled"
          @update:value="(val: ServiceBindState) => changeBindState(svc, val)"
        >
          <a-radio-button value="none">未绑定</a-radio-button>
          <a-radio-button value="all">整包绑定</a-radio-button>
          <a-radio-button value="selected">子集绑定</a-radio-button>
        </a-radio-group>
      </div>

      <a-alert
        v-if="getBindState(svc.id) === 'all'"
        class="mcp-mode-tip"
        type="info"
        show-icon
        message="整包绑定扩散提醒：该服务后续在「MCP 管理」中新发现并授权的工具将自动随包生效，无需再次编辑此 Agent。"
      />

      <a-alert
        v-if="getBindState(svc.id) !== 'none' && !svc.enabled"
        class="mcp-mode-tip"
        type="warning"
        show-icon
        message="该 MCP 服务当前已在全局停用，对话运行时不会下发其工具，直到在「MCP 管理」中重新启用。"
      />

      <a-alert
        v-if="svc.tools_error"
        class="mcp-mode-tip"
        type="warning"
        show-icon
        :message="`${svc.tools_error}，暂无法预览该服务工具清单。`"
      />

      <div v-if="getBindState(svc.id) === 'selected'" class="mcp-tools-tree">
        <div class="mcp-tools-summary">
          <span>
            已勾选 <strong>{{ getSelectedRawNames(svc.id).length }}</strong> / {{ svc.tools.length }} 个工具
          </span>
          <span class="mcp-token-hint">
            按需收敛子集可降低主模型上下文工具 Schema 开销
          </span>
        </div>

        <a-alert
          v-if="!getSelectedRawNames(svc.id).length"
          class="mcp-mode-tip"
          type="error"
          show-icon
          message="子集绑定模式至少需要勾选 1 个工具，或切换为「未绑定」/「整包绑定」。"
        />

        <a-checkbox-group
          v-if="svc.tools.length || getMissingRawNames(svc).length"
          class="mcp-tools-list"
          :value="getSelectedRawNames(svc.id)"
          :disabled="disabled"
          @update:value="(vals: Array<string | number>) => updateSelectedTools(svc.id, vals)"
        >
          <label
            v-for="tool in svc.tools"
            :key="tool.raw_name"
            class="mcp-tool-row"
            :class="{ 'is-unavailable': !tool.approved || tool.status !== 'available' }"
          >
            <a-checkbox :value="tool.raw_name" />
            <div class="mcp-tool-body">
              <div class="mcp-tool-top">
                <strong class="mcp-tool-name">{{ tool.raw_name }}</strong>
                <a-tag :color="statusLabels[tool.status]?.color ?? 'default'">
                  {{ statusLabels[tool.status]?.text ?? tool.status }}
                </a-tag>
                <a-tag :color="tool.approved ? 'blue' : 'warning'">
                  {{ tool.approved ? '已授权' : '未授权' }}
                </a-tag>
                <code v-if="tool.model_name" class="mcp-model-name">{{ tool.model_name }}</code>
              </div>
              <div v-if="tool.description" class="mcp-tool-desc">{{ tool.description }}</div>
            </div>
          </label>

          <label
            v-for="missingName in getMissingRawNames(svc)"
            :key="missingName"
            class="mcp-tool-row is-unavailable"
          >
            <a-checkbox :value="missingName" />
            <div class="mcp-tool-body">
              <div class="mcp-tool-top">
                <strong class="mcp-tool-name">{{ missingName }}</strong>
                <a-tag color="orange">目录已移除</a-tag>
                <a-tag color="warning">未授权</a-tag>
              </div>
              <div class="mcp-tool-desc">该工具已不在最近一次发现目录中，建议取消勾选。</div>
            </div>
          </label>
        </a-checkbox-group>

        <a-empty v-else description="该 MCP 服务暂无已发现的工具，请先在「MCP 管理」执行测试并发现。" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.mcp-binder { display: grid; gap: 12px; }
.mcp-orphan-list { display: grid; gap: 8px; }
.mcp-service-card {
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  padding: 12px 14px;
  background: #fafafa;
  display: grid;
  gap: 10px;
}
.mcp-service-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
}
.mcp-service-meta { display: grid; gap: 4px; min-width: 0; }
.mcp-service-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mcp-key { font-size: 12px; color: #595959; background: #fff; padding: 1px 6px; border-radius: 4px; border: 1px solid #e8e8e8; }
.mcp-service-sub { font-size: 12px; color: #8c8c8c; }
.mcp-mode-tip { margin-top: 2px; }
.mcp-tools-tree {
  border-top: 1px dashed #e5e5e5;
  padding-top: 10px;
  display: grid;
  gap: 8px;
}
.mcp-tools-summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: #595959;
}
.mcp-token-hint { color: #8c8c8c; }
.mcp-tools-list {
  display: grid;
  gap: 8px;
  width: 100%;
}
.mcp-tool-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid #eaeaea;
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}
.mcp-tool-row.is-unavailable { background: #fffbe6; border-color: #ffe58f; }
.mcp-tool-body { flex: 1; min-width: 0; }
.mcp-tool-top { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.mcp-tool-name { font-size: 13px; color: #141414; }
.mcp-model-name { font-size: 12px; color: #8c8c8c; }
.mcp-tool-desc { font-size: 12px; color: #595959; margin-top: 4px; line-height: 1.5; overflow-wrap: anywhere; }
</style>
