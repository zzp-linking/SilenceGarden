import { clientV2 } from '@/api/clientV2'
import type { AgentProfile, BehaviorMode, PromptWarning } from '@/api/agentProfileAdmin'

/** 决策模型 API Key 变更动作：保留、替换或清空。 */
export type RoutingCredentialAction = 'keep' | 'replace' | 'clear'

/** 前置决策路由来源枚举，与后端 decision.RouteSource 严格一致。 */
export type RouteSource =
  | 'decision_model'
  | 'interaction_locked'
  | 'routing_disabled'
  | 'single_enabled'
  | 'sticky_fallback'
  | 'fallback'

/** 二期预留的并行扩展决策题定义。 */
export interface ExtraQuestion {
  key: string
  type: 'choice' | 'noul' | 'score' | string
  instructions?: string
  criteria?: Record<string, string> | string[]
}

/** System One 单道决策题的判定结果。 */
export interface SystemOneAnswer {
  type: string
  choice?: string
  confidence?: number
  probabilities?: Record<string, number>
  noul?: number
  score?: number
  legend?: Record<string, string>
}

/** 前置决策模型全局单例安全配置视图（绝不含明文或密文 API Key）。 */
export interface RoutingConfig {
  enabled: boolean // 自动路由总开关；关闭时全部普通对话走默认兜底 Agent。
  provider: string // 决策模型供应商标识（当前固定为 aliyun_systemone）。
  endpoint: string // 可选自定义 HTTPS Endpoint；留空时由 workspace_id 与 region 自动拼装。
  workspace_id: string // 阿里云百炼工作空间标识。
  region: string // 阿里云百炼地域标识，默认 cn-beijing。
  model_name: string // 决策模型名称，默认 decision-model。
  has_api_key: boolean // 是否已保存加密 API Key。
  credential_available: boolean // 已保存的 API Key 当前是否可被正常解密。
  decision_instructions: string // 全局决策总指令。
  confidence_threshold: number // 置信度命中阈值（0.0..1.0）。
  timeout_ms: number // 单次决策调用超时毫秒数（500..5000）。
  context_recent_turns: number // 注入 state 的近期可见对话轮数（0..4）。
  extra_questions: ExtraQuestion[] // 二期预留扩展题列表。
  log_input_preview: boolean // 隐私开关：是否在路由日志中记录用户提问摘要。
  log_retention_days: number // 路由日志保留天数（1..180）。
  revision: number // 乐观锁版本号。
  updated_by: string // 最近修改人。
  updated_at: string // 最近修改时间（RFC3339）。
}

/** 参与决策候选集的已启用 Agent 简要摘要。 */
export interface CandidateBrief {
  id: string
  agent_key: string
  display_name: string
  route_criteria: string
  is_default: boolean
}

/** 读取决策路由配置时返回的安全快照及候选专家摘要。 */
export interface RoutingConfigSnapshot {
  config: RoutingConfig // 当前单例配置。
  enabled_agent_count: number // 当前已启用 Agent 数量。
  enabled_agents: CandidateBrief[] // 自动同步参与决策的已启用 Agent 摘要列表。
  default_agent?: CandidateBrief // 当前默认兜底 Agent 摘要。
  discrimination_warning?: string // 启用专家超过 10 个时的区分度提醒。
}

/** 更新决策路由配置请求体；修改接入目标时严禁使用 keep。 */
export interface RoutingConfigUpdate {
  revision: number
  enabled?: boolean
  provider?: string
  endpoint?: string
  workspace_id?: string
  region?: string
  model_name?: string
  credential_action?: RoutingCredentialAction
  api_key?: string
  decision_instructions?: string
  confidence_threshold?: number
  timeout_ms?: number
  context_recent_turns?: number
  extra_questions?: ExtraQuestion[]
  log_input_preview?: boolean
  log_retention_days?: number
}

/** 模拟近期对话上下文中的单条可见消息。 */
export interface RecentTurn {
  role: 'user' | 'assistant'
  text: string
}

/** 决策模型测试使用的未保存草稿覆写项，仅当次内存中生效，绝不落库。 */
export interface RoutingDraftOverride {
  enabled?: boolean
  provider?: string
  endpoint?: string
  workspace_id?: string
  region?: string
  model_name?: string
  api_key?: string
  decision_instructions?: string
  confidence_threshold?: number
  timeout_ms?: number
  context_recent_turns?: number
  extra_questions?: ExtraQuestion[]
}

/** 决策模型测试（Dry-Run）请求体。 */
export interface RoutingTestRequest {
  input_text: string
  previous_agent_key?: string
  recent_turns?: RecentTurn[]
  draft_override?: RoutingDraftOverride
}

/** 发往主执行大模型的真实消息序列预览条目。 */
export interface PreviewMessage {
  role: 'system' | 'instruction' | 'user' | 'assistant' | string
  label: string
  content: string
}

/** 三层拼装后提示词的保守 Token 估算与窗口占比预警。 */
export interface PromptTokenEstimate {
  system_tokens: number
  tool_tokens: number
  total_tokens: number
  context_budget: number
  ratio: number
  exceeds_warning: boolean
  warning_message?: string
  estimator: string
}

/** 决策模型测试（Dry-Run）完整返回结果。 */
export interface RoutingTestResult {
  route_source: RouteSource | string
  fallback_reason?: string
  selected_agent: AgentProfile
  predicted_agent_key?: string
  confidence?: number
  threshold: number
  probabilities: Record<string, number>
  extra_answers?: Record<string, SystemOneAnswer>
  provider_request_id?: string
  latency_ms: number
  effective_tools: string[]
  effective_mcp_tools: string[]
  omitted_warnings: string[]
  prompt_warnings: PromptWarning[]
  behavior_applied?: BehaviorMode | ''
  protocol_sections: string[]
  message_sequence_preview: PreviewMessage[]
  assembled_system_prompt: string
  assembled_tool_prompt: string
  estimated_prompt_tokens: number
  model_context_budget: number
  token_estimate: PromptTokenEstimate
}

/** 单条真实路由决策历史记录，与后端 decision.RoutingLog 一一对应。 */
export interface RoutingLog {
  id: string
  owner_id: string
  chat_id?: string
  run_id?: string
  input_preview: string
  previous_agent_key: string
  route_source: RouteSource | string
  fallback_reason?: string
  selected_agent_id?: string
  selected_agent_key: string
  selected_agent_name: string
  selected_agent_revision: number
  predicted_agent_key?: string
  confidence?: number
  probabilities: Record<string, number>
  extra_answers?: Record<string, SystemOneAnswer>
  provider_request_id?: string
  latency_ms: number
  created_at: string
}

/** 路由日志筛选与游标分页查询条件。 */
export interface RoutingLogQuery {
  agent_key?: string
  route_source?: string
  fallback_only?: boolean
  from?: string
  to?: string
  keyword?: string
  cursor?: string
  limit?: number
}

/** 当前筛选口径下的路由决策轻量汇总指标。 */
export interface RoutingLogSummary {
  total_count: number
  decision_hit_count: number
  decision_hit_rate: number
  sticky_fallback_count: number
  sticky_fallback_rate: number
  fallback_count: number
  fallback_rate: number
  avg_latency_ms: number
  multi_turn_count: number
  agent_switch_count: number
  agent_switch_rate: number
}

/** 路由日志分页查询结果。 */
export interface RoutingLogListResult {
  items: RoutingLog[]
  next_cursor?: string
  summary: RoutingLogSummary
}

const prefix = '/admin/agent/routing'

/** 拼接路由日志查询字符串，省略空值条件。 */
function buildLogQueryString(query: RoutingLogQuery = {}): string {
  const params = new URLSearchParams()
  if (query.agent_key) params.set('agent_key', query.agent_key)
  if (query.route_source) params.set('route_source', query.route_source)
  if (query.fallback_only) params.set('fallback_only', 'true')
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  if (query.keyword) params.set('keyword', query.keyword)
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** 决策路由配置、决策模型测试与历史日志管理 API 客户端。 */
export const agentRoutingAdmin = {
  /** 读取决策路由配置快照及当前参与候选的已启用 Agent 列表。 */
  getConfig(signal?: AbortSignal): Promise<RoutingConfigSnapshot> {
    return clientV2.request<RoutingConfigSnapshot>(`${prefix}/config`, { signal })
  },
  /** 按乐观锁版本号保存决策路由配置与凭据变更。 */
  updateConfig(update: RoutingConfigUpdate): Promise<RoutingConfig> {
    return clientV2.request<RoutingConfig>(`${prefix}/config`, {
      method: 'PATCH',
      body: JSON.stringify(update)
    }, false)
  },
  /** 执行不写库、不落日志的决策模型测试（Dry-Run）。 */
  testRouting(req: RoutingTestRequest): Promise<RoutingTestResult> {
    return clientV2.request<RoutingTestResult>(`${prefix}/test`, {
      method: 'POST',
      body: JSON.stringify(req)
    }, false)
  },
  /** 按多维筛选条件与不透明游标分页查询真实路由日志及汇总统计。 */
  listLogs(query?: RoutingLogQuery, signal?: AbortSignal): Promise<RoutingLogListResult> {
    return clientV2.request<RoutingLogListResult>(`${prefix}/logs${buildLogQueryString(query)}`, { signal })
  },
  /** 读取单条真实路由日志完整详情。 */
  getLog(id: string, signal?: AbortSignal): Promise<RoutingLog> {
    return clientV2.request<RoutingLog>(`${prefix}/logs/${encodeURIComponent(id)}`, { signal })
  }
}
