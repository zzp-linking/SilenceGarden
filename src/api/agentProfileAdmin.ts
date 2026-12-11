import { clientV2 } from '@/api/clientV2'
import type { KnowledgeBase } from '@/api/agentAdmin'
import type { McpService, McpTool } from '@/api/agentMcpAdmin'
import type { AgentToolConfig } from '@/api/agentToolAdmin'

/** 专家 Agent 在工具执行阶段的行为引导模式。 */
export type BehaviorMode = 'direct' | 'clarify_first' | 'plan_first'

/** 专属知识库范围策略：继承全局或指定子集。 */
export type KnowledgeScopeMode = 'inherit' | 'selected'

/** 外部 MCP 服务绑定模式：整包绑定或按 raw_name 绑定子集工具。 */
export type MCPBindingMode = 'all' | 'selected'

/** 外部 MCP 挂载策略：一期默认常驻挂载，二期预留按需挂载。 */
export type MCPAttachMode = 'always' | 'on_demand'

/** 单个 Agent 对外部 MCP 服务的能力绑定关系。 */
export interface MCPBinding {
  service_id: string // 关联 agent_mcp_services.id 的 UUIDv7。
  mode: MCPBindingMode // all 为整包绑定，selected 为子集工具绑定。
  tool_raw_names: string[] // selected 模式下的不可变 raw_name 列表；all 模式为空数组。
  attach_mode: MCPAttachMode // 挂载策略，一期固定为 always。
  condition_question_key?: string // 二期预留：on_demand 挂载关联的决策题键名。
}

/** 专家 Agent 档案完整结构，与后端 profile.Profile 一一对应。 */
export interface AgentProfile {
  id: string // 档案 UUIDv7。
  agent_key: string // 不可变的稳定业务标识（^[a-z][a-z0-9_]{1,47}$）。
  display_name: string // 后台管理展示名称。
  description: string // 可选简介说明。
  route_criteria: string // 路由适用场景描述（1..300 字且 <=900 字节）。
  system_prompt: string // 自定义系统提示词（<=8192 字节）。
  tool_prompt: string // 可选自定义工具与行为提示词（<=8192 字节）。
  behavior_mode: BehaviorMode // 行为模式。
  builtin_tools: string[] // 绑定的标准内置工具名列表。
  knowledge_scope_mode: KnowledgeScopeMode // 知识库范围策略。
  knowledge_base_ids: string[] // selected 模式下指定的知识库 UUID 列表。
  mcp_bindings: MCPBinding[] // 绑定的外部 MCP 服务关系列表。
  model_config_id?: string // 二期预留专属执行模型 ID。
  is_default: boolean // 是否为全库唯一默认兜底 Agent。
  enabled: boolean // 是否启用（启用态参与前置决策模型候选集）。
  sort_order: number // 排序权重（0..10000，越小越靠前）。
  revision: number // 乐观锁版本号。
  created_by: string // 创建人。
  updated_by: string // 最近更新人。
  created_at: string // 创建时间（RFC3339）。
  updated_at: string // 更新时间（RFC3339）。
  deleted_at?: string // 软删除时间（未删除时缺失）。
}

/** 列表与详情接口返回的 Agent 档案视图，附带基于全局能力的只读健康告警。 */
export interface AgentProfileItem extends AgentProfile {
  unavailable_warnings: string[] // 绑定能力在全局被关闭、未就绪或失效的提醒列表。
}

/** 提示词保存期静态冲突扫描命中的非阻塞告警。 */
export interface PromptWarning {
  field: 'system_prompt' | 'tool_prompt' | string // 触发告警的字段名。
  code: string // 稳定规则标识。
  message: string // 面向管理员的中文提醒说明。
}

/** 创建或更新 Agent 档案成功后的返回载荷。 */
export interface SaveProfileResult {
  profile: AgentProfile // 持久化后的最新档案快照。
  warnings: PromptWarning[] // 非阻塞提示词冲突提醒。
}

/** 新建专家 Agent 档案请求体；新建后默认处于停用且非默认状态。 */
export interface CreateProfileInput {
  agent_key: string
  display_name: string
  description: string
  route_criteria: string
  system_prompt: string
  tool_prompt: string
  behavior_mode: BehaviorMode
  builtin_tools: string[]
  knowledge_scope_mode: KnowledgeScopeMode
  knowledge_base_ids: string[]
  mcp_bindings: MCPBinding[]
  sort_order?: number
}

/** 按乐观锁修订号更新 Agent 档案的请求体；缺省字段保持原值。 */
export interface UpdateProfileInput {
  revision: number
  display_name?: string
  description?: string
  route_criteria?: string
  system_prompt?: string
  tool_prompt?: string
  behavior_mode?: BehaviorMode
  builtin_tools?: string[]
  knowledge_scope_mode?: KnowledgeScopeMode
  knowledge_base_ids?: string[]
  mcp_bindings?: MCPBinding[]
  enabled?: boolean
  sort_order?: number
}

/** 能力目录中单个外部 MCP 服务及其下属工具清单。 */
export interface MCPServiceCapability extends McpService {
  tools: McpTool[] // 该服务下已发现的工具列表。
  tools_revision: number // 工具目录修订号。
  tools_error?: string // 单服务目录读取失败时的隔离降级提示。
}

/** 创建/编辑 Agent 所需的全部全局可选能力目录聚合快照。 */
export interface ProfileCapabilities {
  tools_available: boolean // 全局内置工具配置是否可读。
  builtin_tools: AgentToolConfig[] // 全局内置工具配置及就绪状态。
  knowledge_available: boolean // 知识库目录是否可读。
  knowledge_bases: KnowledgeBase[] // 全部未软删除知识库列表。
  mcp_available: boolean // 外部 MCP 目录是否可读。
  mcp_services: MCPServiceCapability[] // 全部已登记外部 MCP 服务及工具树。
}

const prefix = '/admin/agent/profiles'

/** 拼接单个 Agent 档案资源路径。 */
function profilePath(id: string): string {
  return `${prefix}/${encodeURIComponent(id)}`
}

/** Agent 档案管理 API 客户端，所有写操作禁用 401 自动重放。 */
export const agentProfileAdmin = {
  /** 获取全部未软删除的 Agent 档案列表及全局不可用告警。 */
  list(signal?: AbortSignal): Promise<{ items: AgentProfileItem[] }> {
    return clientV2.request<{ items: AgentProfileItem[] }>(prefix, { signal })
  },
  /** 获取单个活跃 Agent 档案详情。 */
  get(id: string, signal?: AbortSignal): Promise<AgentProfileItem> {
    return clientV2.request<AgentProfileItem>(profilePath(id), { signal })
  },
  /** 聚合获取全局内置工具、未删除知识库与外部 MCP 服务工具树。 */
  capabilities(signal?: AbortSignal): Promise<ProfileCapabilities> {
    return clientV2.request<ProfileCapabilities>(`${prefix}/capabilities`, { signal })
  },
  /** 新建专家 Agent 档案（默认停用）。 */
  create(input: CreateProfileInput): Promise<SaveProfileResult> {
    return clientV2.request<SaveProfileResult>(prefix, {
      method: 'POST',
      body: JSON.stringify(input)
    }, false)
  },
  /** 按乐观锁版本号更新 Agent 档案（含启停开关）。 */
  update(id: string, input: UpdateProfileInput): Promise<SaveProfileResult> {
    return clientV2.request<SaveProfileResult>(profilePath(id), {
      method: 'PATCH',
      body: JSON.stringify(input)
    }, false)
  },
  /** 将目标 Agent 设为全库唯一默认兜底并自动启用。 */
  setDefault(id: string, revision: number): Promise<AgentProfile> {
    return clientV2.request<AgentProfile>(`${profilePath(id)}/set-default`, {
      method: 'POST',
      body: JSON.stringify({ revision })
    }, false)
  },
  /** 软删除非默认 Agent 档案（历史运行与日志完整保留）。 */
  delete(id: string, revision: number): Promise<AgentProfile> {
    return clientV2.request<AgentProfile>(profilePath(id), {
      method: 'DELETE',
      body: JSON.stringify({ revision })
    }, false)
  }
}
