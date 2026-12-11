import type { BehaviorMode } from '@/api/agentProfileAdmin'
import type { RouteSource } from '@/api/agentRoutingAdmin'

/** 行为模式选项与展示文案，供 Agent 编辑器与列表统一复用。 */
export const BEHAVIOR_MODE_OPTIONS: ReadonlyArray<{
  value: BehaviorMode
  label: string
  description: string
  color: string
}> = [
  {
    value: 'direct',
    label: '默认直出',
    description: '任务目标明确时直接高效推进并输出完整结果，减少不必要铺垫。',
    color: 'blue'
  },
  {
    value: 'clarify_first',
    label: '优先需求澄清',
    description: '关键约束缺失且具备 ask_user 工具时，优先一次集中澄清需求再执行。',
    color: 'gold'
  },
  {
    value: 'plan_first',
    label: '复杂任务先规划',
    description: '复杂多步任务优先调用 report_plan 拆解步骤并在同轮推进执行。',
    color: 'purple'
  }
]

/** 标准内置工具静态兜底目录，确保能力目录未完整就绪时仍可展示清晰中文名称。 */
export const STANDARD_BUILTIN_TOOLS: ReadonlyArray<{ name: string; label: string }> = [
  { name: 'knowledge_search', label: '知识库检索' },
  { name: 'history_recall', label: '同会话历史回查' },
  { name: 'ask_user', label: '向用户提问' },
  { name: 'web_search', label: '联网搜索' },
  { name: 'web_fetch', label: '网页读取' },
  { name: 'image_search', label: '图片搜索' },
  { name: 'file_download', label: '文件下载' },
  { name: 'text_export', label: '文本导出' },
  { name: 'pdf_export', label: 'PDF 导出' },
  { name: 'render_export', label: 'HTML 渲染导出' }
]

/** 路由来源展示标签、色彩与是否属于降级标识。 */
export const ROUTE_SOURCE_META: Record<RouteSource, { label: string; color: string; isFallback: boolean }> = {
  decision_model: { label: '决策模型命中', color: 'green', isFallback: false },
  interaction_locked: { label: '追问锁定原 Agent', color: 'blue', isFallback: false },
  routing_disabled: { label: '自动路由已关闭', color: 'default', isFallback: false },
  single_enabled: { label: '单启用免调直选', color: 'cyan', isFallback: false },
  sticky_fallback: { label: '粘性降级（沿用上轮）', color: 'orange', isFallback: true },
  fallback: { label: '兜底降级（默认助手）', color: 'red', isFallback: true }
}

/** 降级原因稳定码对应的可读中文说明。 */
export const FALLBACK_REASON_LABELS: Record<string, string> = {
  legacy_run: '升级前遗留交互缺少原 Agent 记录，已锁定默认兜底助手',
  locked_agent_unavailable: '原发起 Agent 已停用或删除，已降级至默认兜底助手',
  config_unavailable: '决策路由配置读取暂不可用，触发降级保护',
  low_confidence: '最高预测置信度低于设定阈值',
  timeout: '决策模型请求超时',
  provider_error: '上游决策服务调用异常或响应无效',
  credential_unavailable: '决策模型 API Key 缺失或无法解密',
  target_unavailable: '模型预测的目标 Agent 不存在或已停用'
}

/** 平台动态注入协议分段标识中文说明。 */
export const PROTOCOL_SECTION_LABELS: Record<string, string> = {
  core: '核心安全与并发护栏（必注）',
  retrieval: '检索收敛与引用标注规范',
  export: '导出附件引用禁令',
  asset: '下载/导出按需触发约束',
  mcp: 'MCP 最小传参与防重提交',
  plan: '受控任务规划步骤规范',
  ask_user: '结构化追问互斥与跳过规范'
}

/** 阿里云百炼常用地域下拉选项，显式约束 value 必填以避免运行期缺省。 */
export const ALIYUN_REGION_OPTIONS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '华北2（北京） cn-beijing', value: 'cn-beijing' },
  { label: '华东1（杭州） cn-hangzhou', value: 'cn-hangzhou' },
  { label: '华东2（上海） cn-shanghai', value: 'cn-shanghai' },
  { label: '华南1（深圳） cn-shenzhen', value: 'cn-shenzhen' },
  { label: '新加坡 ap-southeast-1', value: 'ap-southeast-1' }
]

const textEncoder = new TextEncoder()

/** 计算文本的 UTF-8 字节长度（与 Go 后端 octet_length / len(string) 口径一致）。 */
export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).length
}

/** 计算文本的 Unicode 字符数（与 Go 后端 utf8.RuneCountInString 口径一致）。 */
export function unicodeRuneCount(text: string): number {
  return Array.from(text).length
}

/** 获取行为模式展示元数据。 */
export function getBehaviorModeMeta(mode: string) {
  return BEHAVIOR_MODE_OPTIONS.find(item => item.value === mode) ?? {
    value: mode as BehaviorMode,
    label: mode || '默认直出',
    description: '',
    color: 'default'
  }
}

/** 获取路由来源展示元数据。 */
export function getRouteSourceMeta(source: string) {
  if (source in ROUTE_SOURCE_META) {
    return ROUTE_SOURCE_META[source as RouteSource]
  }
  return { label: source || '未知来源', color: 'default', isFallback: false }
}

/** 获取降级原因中文诊断说明。 */
export function getFallbackReasonLabel(reason?: string): string {
  if (!reason) return ''
  return FALLBACK_REASON_LABELS[reason] ?? reason
}

/** 获取协议分段中文名称。 */
export function getProtocolSectionLabel(section: string): string {
  return PROTOCOL_SECTION_LABELS[section] ?? section
}

/** 获取标准内置工具的中文兜底名称。 */
export function getBuiltinToolLabel(name: string): string {
  return STANDARD_BUILTIN_TOOLS.find(item => item.name === name)?.label ?? name
}

/** 将 0..1 比例格式化为百分比字符串。 */
export function formatPercent(ratio?: number | null, digits = 1): string {
  if (ratio === undefined || ratio === null || !Number.isFinite(ratio)) return '—'
  return `${(ratio * 100).toFixed(digits)}%`
}

/** 将 RFC3339 时间字符串格式化为本地可读时间。 */
export function formatDateTime(value?: string): string {
  if (!value) return '—'
  const ts = Date.parse(value)
  if (!Number.isFinite(ts)) return value
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}
