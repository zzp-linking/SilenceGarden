<script setup lang="ts">
import { computed, reactive, shallowRef } from 'vue'
import { Upload, type UploadProps } from 'ant-design-vue'
import { InboxOutlined } from '@ant-design/icons-vue'
import { V2HttpError } from '@/api/clientV2'
import { agentAdminApi, type KnowledgeDocument } from '@/api/agentAdmin'
import { useDocumentUploadQueue } from '@/composables/agent/useDocumentUploadQueue'
import { knowledgeError } from '@/composables/agent/useKnowledgePage'
import { useKnowledgeUploadStore } from '@/stores/knowledgeUpload'
import BookPicker from './BookPicker.vue'
/** props：父组件传入的只读数据与操作门禁，表单不直接修改这些值。 */
const props = defineProps<{
  /** baseId：当前所属知识库 ID，限制所有读取与可选 Book 的范围。 */
  baseId: string
  /** existing：编辑依据的完整旧快照；null 表示新建，更新必须携带其元数据修订。 */
  existing: KnowledgeDocument | null
  /** hasFilters：父列表当前是否有生效的筛选条件。 */
  hasFilters?: boolean
}>()
/** emit：通知父级关闭弹窗或刷新列表，上传动作在本弹窗结算。 */
const emit = defineEmits<{
  /** saved：已有文档的元数据保存成功。 */
  saved: []
  /** refreshList：一轮上传已结算，需要同步文档列表。 */
  refreshList: []
  /** cancel：关闭当前弹窗。 */
  cancel: []
}>()
/** initial：创建表单时固定的元数据或上次成功上传偏好。 */
const initial = props.existing ?? useKnowledgeUploadStore().defaultsFor(props.baseId)
/** draft：当前可编辑草稿，与读取到的服务端快照分离。 */
const draft = reactive({ title: props.existing?.title ?? '', tags: [...initial.tags], book: initial.book_id ?? 'none' })
/** UploadDragger：只接收文件选择和拖放，上传请求由业务队列派发。 */
const UploadDragger = Upload.Dragger
/** 弹窗只读取上传汇总，逐文件状态由队列维护。 */
const { counts, activeFile, canRetry, firstError, running, stopRequested, add, stop, run } =
  useDocumentUploadQueue(() => props.baseId, () => emit('refreshList'))
/** selectionErrors：最近一次选择时因格式或空内容而被拒绝的文件。 */
const selectionErrors = shallowRef<string[]>([])
/** selectionMessage：选择错误合并成一条提示，避免铺开大量文件名。 */
const selectionMessage = computed(() => {
  const [first] = selectionErrors.value
  const count = selectionErrors.value.length
  return count > 1 ? `${count} 个文件未加入队列。首个错误：${first}` : first
})
/** saving 和 error：独立文档元数据表单的保存状态和错误提示。 */
const saving = shallowRef(false)
const error = shallowRef('')
/** needsRefresh：元数据修订冲突或保存结果不确定时，先关闭并重读列表。 */
const needsRefresh = shallowRef(false)
/** busy：队列执行与元数据保存共用写操作的交互门禁。 */
const busy = computed(() => running.value || saving.value)
/** metadata：共用标签和 Book，提交时由队列复制成当前轮次的快照。 */
const metadata = computed(() => ({
  tags: [...new Set(draft.tags.map(tag => tag.trim().toLowerCase()).filter(Boolean))],
  book_id: draft.book === 'none' ? null : draft.book,
}))
/** tagError：使用现有规范化规则校验标签数量和字符数。 */
const tagError = computed(() => {
  const tags = metadata.value.tags
  return tags.length > 20 || tags.some(tag => [...tag].length > 40) ? '最多 20 个标签，每个不超过 40 字' : ''
})
/** 返回选择阶段的拒绝原因，内容格式与大小限制由服务端处理。
 * @param file 浏览器在选择或拖放时提供的文件。
 */
function selectionIssue(file: File) {
  if (!/\.(txt|md|pdf|docx)$/i.test(file.name)) return `${file.name}：仅支持 TXT、MD、PDF、DOCX 原文件`
  return file.size ? '' : `${file.name}：文件内容为空，请重新选择`
}

/** 每次选择只收集一次整批文件，保留浏览器提供的顺序。
 * @param candidate 上传组件本次遍历的候选文件。
 * @param batch 本次选择的全部候选文件。
 */
const collectSelection: UploadProps['beforeUpload'] = (candidate, batch) => {
  if (!busy.value && candidate === batch[0]) {
    const accepted: File[] = []
    const rejected: string[] = []
    for (const file of batch) {
      const issue = selectionIssue(file)
      if (issue) rejected.push(issue)
      else accepted.push(file)
    }
    selectionErrors.value = rejected
    add(accepted)
  }
  // 业务队列负责原文件和进度统计，选择组件只负责接收文件。
  return Upload.LIST_IGNORE
}

/** 用原始拖放列表补充被 accept 拦截的文件提示。
 * @param event 文件拖放事件，包含尚未按扩展名过滤的原始文件列表。
 */
function showDropErrors(event: DragEvent) {
  if (!busy.value) selectionErrors.value = Array.from(event.dataTransfer?.files ?? []).map(selectionIssue).filter(Boolean)
}

/** 一次重试本批次中能确认未入库且可重新提交的文件。 */
function retry() {
  if (busy.value || tagError.value) return
  return run(metadata.value, true)
}

/** 写操作执行中保留弹窗，等在途请求结算后再允许关闭。 */
function requestClose() {
  if (busy.value) return
  emit('cancel')
}

/** 提交当前有效的待上传文件，或使用原修订号保存单文档元数据。 */
async function save() {
  if (busy.value || needsRefresh.value || tagError.value) return
  if (!props.existing) return run(metadata.value)

  error.value = ''
  saving.value = true
  try {
    await agentAdminApi.saveDocument(props.existing, { ...metadata.value, title: draft.title })
    emit('saved')
  } catch (reason) {
    error.value = knowledgeError(reason)
    // 冲突时从父列表重新获取服务端修订，再打开编辑器。
    needsRefresh.value = !(reason instanceof V2HttpError) || reason.status >= 500 || reason.status === 409
  } finally { saving.value = false }
}
</script>
<template>
  <a-modal open :title="existing ? '维护文档元数据' : '上传文档'" :footer="null" :closable="!busy" :keyboard="!busy" :mask-closable="!busy" @cancel="requestClose()">
    <a-alert v-if="error" role="alert" type="error" show-icon :message="error" class="form-alert" />
    <a-alert v-if="existing" type="info" show-icon message="原文件固定不变；修改正文需删除旧文档，再重新上传。" class="form-alert" />
    <a-form layout="vertical" :model="draft" @finish="save">
      <template v-if="!existing">
        <a-form-item label="原文件" required help="支持 UTF-8 TXT / MD、PDF、DOCX。单文件默认上限 20 MiB，以服务端配置为准。">
          <UploadDragger accept=".txt,.md,.pdf,.docx" multiple :before-upload="collectSelection" :disabled="busy" :show-upload-list="false" @drop="showDropErrors">
            <p class="ant-upload-drag-icon"><InboxOutlined /></p>
            <p class="ant-upload-text">点击选择或拖入文件</p>
          </UploadDragger>
        </a-form-item>
        <a-alert v-if="selectionMessage" class="form-alert selection-errors" role="alert" type="warning" show-icon :message="selectionMessage" />
        <section v-if="counts.total" aria-label="上传进度" class="upload-queue">
          <div class="upload-summary" aria-live="polite">
            <strong class="upload-progress" title="成功数 / 总文件数">{{ counts.success }} / {{ counts.total }}</strong>
            <span v-if="counts.uploading">上传中 {{ counts.uploading }}</span>
            <span v-if="counts.pending">待上传 {{ counts.pending }}</span>
            <span v-if="counts.failed">失败 {{ counts.failed }}</span>
            <span v-if="counts.uncertain">结果未确认 {{ counts.uncertain }}</span>
            <span v-if="activeFile" class="active-file">{{ activeFile }}</span>
          </div>
          <p v-if="firstError" class="upload-error" role="alert">{{ firstError }}</p>
        </section>
      </template>
      <a-form-item v-else label="标题" name="title" :rules="[{ required: true, whitespace: true, max: 200, message: '请输入 1～200 字标题' }]"><a-input v-model:value="draft.title" :maxlength="200" :disabled="busy || needsRefresh" /></a-form-item>
      <a-form-item label="手动标签" :validate-status="tagError ? 'error' : undefined" :help="tagError || '回车添加，最多 20 个，每个 40 字；忽略大小写并去重。'"><a-select v-model:value="draft.tags" mode="tags" :token-separators="[',', '，']" :disabled="busy || needsRefresh" aria-label="手动标签" /></a-form-item>
      <a-form-item label="Book 归属" :help="existing?.index?.busy ? '索引排队或执行期间暂不可调整归属；标题和标签仍可维护。' : ''"><BookPicker v-model="draft.book" :base-id="baseId" :disabled="busy || needsRefresh || existing?.index?.busy" /></a-form-item>
      <div v-if="existing" class="source-detail"><p>来源：{{ existing.source.original_name }} · {{ existing.source.byte_size }} 字节</p><p>文档 ID：{{ existing.id }}</p><p>固定资产 ID：{{ existing.source.id }}</p><p>SHA-256：{{ existing.source.sha256 }}</p><p>元数据修订：{{ existing.revision }}</p></div>
      <template v-else>
        <p class="upload-hint">本批次共用标签和 Book 归属，上传成功后供下次沿用。</p>
        <p v-if="hasFilters && counts.success" class="upload-hint">可清除文档列表筛选以查看全部新文档。</p>
      </template>
      <a-space v-if="existing" wrap>
        <a-button type="primary" html-type="submit" :loading="saving" :disabled="needsRefresh || !!tagError">保存元数据</a-button>
        <a-button :disabled="busy" @click="requestClose()">{{ needsRefresh ? '关闭并刷新核对' : '取消' }}</a-button>
      </a-space>
      <a-space v-else wrap>
        <a-button v-if="!running && (!counts.total || counts.pending)" type="primary" html-type="submit" :disabled="!counts.pending || !!tagError">{{ counts.pending < counts.total ? '继续上传' : '开始上传' }}</a-button>
        <a-button v-if="running" :disabled="stopRequested" @click="stop">{{ stopRequested ? '正在停止' : '停止后续上传' }}</a-button>
        <a-button v-if="canRetry && !running" :disabled="!!tagError" @click="retry()">重试失败项</a-button>
        <a-button :disabled="busy" @click="requestClose()">关闭</a-button>
      </a-space>
    </a-form>
  </a-modal>
</template>
<style scoped>
.form-alert, .upload-queue { margin-bottom: 16px; }
.source-detail { overflow-wrap: anywhere; margin-bottom: 16px; font-size: 13px; }
.upload-hint { margin: 0 0 12px; color: var(--ant-color-text-secondary, #676767); }
.upload-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.upload-progress { font-variant-numeric: tabular-nums; font-size: 1.125rem; }
.selection-errors, .active-file, .upload-error { overflow-wrap: anywhere; }
.upload-error { margin: 6px 0 0; color: var(--ant-color-error, #b42318); }
</style>
