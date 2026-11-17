import { computed, onScopeDispose, reactive, shallowRef } from 'vue'
import { agentAdminApi } from '@/api/agentAdmin'
import { V2HttpError } from '@/api/clientV2'
import { useKnowledgeUploadStore, type KnowledgeUploadDefaults } from '@/stores/knowledgeUpload'

/** DocumentUploadItem 表示弹窗会话中的一份原文件及最近一次上传结果。 */
interface DocumentUploadItem {
  /** file：浏览器选择的原始文件，提交时直接用于单文件接口。 */
  readonly file: File
  /** title：从原始文件名生成，供本次及后续重试使用。 */
  readonly title: string
  /** status：排队、发起请求或读取服务端结果后的状态。 */
  status: 'pending' | 'uploading' | 'success' | 'failed' | 'uncertain'
  /** error：服务端明确拒绝上传时的可读提示。 */
  error?: string
  /** retryable：能够确认未入库，且可以使用同一文件重试。 */
  retryable?: boolean
}

/** 去掉最后一个扩展名生成标题，并满足服务端的 Unicode 长度限制。
 * @param name 已通过扩展名校验的原始文件名。
 */
function titleFromFileName(name: string) {
  const stem = name.replace(/\.[^.]+$/, '').trim()
  return [...(stem || name.trim())].slice(0, 200).join('').trimEnd()
}

/** 记录写入失败原因，返回是否需要停止本轮后续派发。
 * @param item 已经发起请求的队列条目。
 * @param reason 单文件接口返回的业务错误或请求异常。
 */
function applyUploadFailure(item: DocumentUploadItem, reason: unknown): boolean {
  item.status = 'uncertain'
  if (!(reason instanceof V2HttpError)) return false

  const { code } = reason.apiError
  // 只有服务端明确拒绝的写入可以重试，结果未确认的文件可能已入库。
  switch (code) {
    case 'UPLOAD_OUTCOME_UNCERTAIN':
      return false
    case 'SOURCE_TYPE_UNSUPPORTED':
    case 'INPUT_TOO_LARGE':
      item.status = 'failed'
      item.error = reason.message
      return false
    case 'VALIDATION_ERROR':
      item.error = `${reason.message}。请检查标签和 Book 归属。`
      item.status = 'failed'
      item.retryable = true
      return false
    case 'UPLOAD_TIMEOUT':
      item.status = 'failed'
      item.error = reason.message
      item.retryable = true
      return false
  }

  if (code !== 'KNOWLEDGE_NOT_FOUND' && reason.status !== 401 && reason.status !== 403) return false
  item.status = 'failed'
  item.retryable = true
  item.error = `${reason.message}。请确认登录状态、上传权限和知识库是否可用。`
  return true
}

/** 管理单个上传弹窗的队列、串行派发及异步生命周期。
 * @param getBaseId 当前知识库 ID 的读取函数，用于识别已离开的知识库。
 * @param refreshList 通知文档面板重读当前列表的回调。
 */
export function useDocumentUploadQueue(getBaseId: () => string, refreshList: () => void) {
  const defaults = useKnowledgeUploadStore()
  /** items：保存上传和重试所需的原文件，并派生弹窗里的进度汇总。 */
  const items = reactive<DocumentUploadItem[]>([])
  /** running 和 stopRequested：分别表示本轮在执行、当前请求结束后停止派发。 */
  const running = shallowRef(false)
  const stopRequested = shallowRef(false)
  /** disposed：弹窗卸载后，使在途请求的界面回调失效。 */
  let disposed = false
  onScopeDispose(() => { disposed = true })

  /** 当前会话与请求的知识库必须匹配，才能更新界面或派发下一项。 */
  const isCurrent = (baseId: string) => !disposed && getBaseId() === baseId
  /** 各状态件数由队列直接派生，重试更新原条目。 */
  const counts = computed(() => {
    const result = { total: items.length, pending: 0, uploading: 0, success: 0, failed: 0, uncertain: 0 }
    for (const item of items) result[item.status]++
    return result
  })
  /** activeFile：当前正在上传的文件名。 */
  const activeFile = computed(() => items.find(item => item.status === 'uploading')?.file.name)
  /** canRetry：只有能确认未入库且可重新提交的文件才参与批量重试。 */
  const canRetry = computed(() => items.some(item => item.status === 'failed' && item.retryable))
  /** firstError：用一条具体的原因补充失败件数，避免展开全部文件。 */
  const firstError = computed(() => {
    const item = items.find(entry => entry.status === 'failed' && entry.error)
    return item ? `${item.file.name}：${item.error}` : ''
  })

  /** 追加本次通过选择校验的文件，保留原顺序。
   * @param files 通过扩展名和非空校验的文件列表。
   */
  function add(files: readonly File[]) {
    if (running.value) return
    for (const file of files) {
      items.push({ file, title: titleFromFileName(file.name), status: 'pending' })
    }
  }

  /** 让在途请求结算，尚未发出的请求保留在队列里。 */
  function stop() { stopRequested.value = true }

  /** 按本轮快照依次上传，每项使用独立请求及文档标题。
   * @param settings 本轮共用的标签和 Book 归属。
   * @param retryFailures 本轮是否只调度可安全重试的失败文件。
   */
  async function run(settings: KnowledgeUploadDefaults, retryFailures = false) {
    if (running.value) return
    const round = retryFailures
      ? items.filter(item => item.status === 'failed' && item.retryable)
      : items.filter(item => item.status === 'pending')
    if (!round.length) return
    const baseId = getBaseId()
    const metadata = { tags: [...settings.tags], book_id: settings.book_id }
    let refresh = false
    let remembered = false
    running.value = true
    stopRequested.value = false
    try {
      for (const item of round) {
        if (stopRequested.value || !isCurrent(baseId)) break
        Object.assign(item, { status: 'uploading', error: undefined, retryable: undefined })
        try {
          const doc = await agentAdminApi.upload(baseId, { ...metadata, title: item.title }, item.file)
          if (!isCurrent(baseId)) break
          if (doc.knowledge_base_id === baseId) {
            item.status = 'success'
            if (!remembered) {
              defaults.remember(baseId, metadata)
              remembered = true
            }
          } else {
            item.status = 'uncertain'
          }
          refresh = true
        } catch (reason) {
          if (!isCurrent(baseId)) break
          const stopRound = applyUploadFailure(item, reason)
          refresh ||= item.status === 'uncertain'
          if (stopRound) break
        }
      }
    } finally {
      if (isCurrent(baseId)) {
        running.value = false
        stopRequested.value = false
        // 批次结束后合并列表刷新，条目进度在各自请求结算时更新。
        if (refresh) refreshList()
      }
    }
  }

  return { counts, activeFile, canRetry, firstError, running, stopRequested, add, stop, run }
}
