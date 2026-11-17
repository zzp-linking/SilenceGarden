import { defineComponent } from 'vue'
import { createPinia, type Pinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Select } from 'ant-design-vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentAdminApi, type KnowledgeDocument } from '@/api/agentAdmin'
import { V2HttpError } from '@/api/clientV2'
import { useKnowledgeUploadStore } from '@/stores/knowledgeUpload'
import { antdPlugins, installAntdEnvironment } from '@/testsupport/antd'
import DocumentEditor from './DocumentEditor.vue'

vi.mock('@/api/agentAdmin', () => ({ agentAdminApi: { upload: vi.fn(), saveDocument: vi.fn(), document: vi.fn() } }))
/** wrappers：记录本用例挂载的编辑器，结束时统一清理。 */
const wrappers: VueWrapper[] = []
/** bookPicker：替换独立的 Book 分页请求，保留选择和禁用行为。 */
const bookPicker = defineComponent({
  props: ['modelValue', 'disabled', 'baseId'], emits: ['update:modelValue'],
  template: '<select aria-label="Book 归属" :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><option value="none">独立文档</option><option value="book-a">Book A</option></select>'
})
/** savedDocument：单文件上传成功的响应样本。 */
const savedDocument: KnowledgeDocument = { id: 'document-a', knowledge_base_id: 'base-a', book_id: null, title: 'Vue', tags: [], revision: 1, source: { id: 'asset-a', original_name: 'Vue.md', media_type: 'text/markdown', byte_size: 10, sha256: 'a'.repeat(64) }, created_at: '2026-11-05T00:00:00Z', updated_at: '2026-11-05T00:00:00Z' }

/** 挂载真实上传和表单组件，替换弹窗容器和 Book 请求。
 * @param pinia 用例内共享的偏好存储。
 * @param existing 单文档编辑时使用的旧快照。
 * @param baseId 要验证的知识库 ID。
 */
function editor(pinia: Pinia = createPinia(), existing: KnowledgeDocument | null = null, baseId = 'base-a') {
  const wrapper = mount(DocumentEditor, { props: { baseId, existing }, global: {
    plugins: [pinia, ...antdPlugins], stubs: { AModal: { template: '<section><slot /></section>' }, BookPicker: bookPicker }
  } })
  wrappers.push(wrapper)
  return wrapper
}
/** 模拟浏览器一次选择一份或多份文件。
 * @param wrapper 接收本次选择的编辑器。
 * @param files 本次选择的原始文件列表。
 */
async function selectFiles(wrapper: VueWrapper, ...files: File[]) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: files })
  await input.trigger('change')
  await flushPromises()
}

/** 让用例控制单文件何时完成，以检查队列在等待期间的行为。 */
function pendingUpload() {
  let resolve!: (document: KnowledgeDocument) => void
  const promise = new Promise<KnowledgeDocument>(complete => { resolve = complete })
  return { promise, resolve }
}

beforeEach(() => {
  installAntdEnvironment()
  vi.mocked(agentAdminApi.upload).mockReset().mockResolvedValue(savedDocument)
  vi.mocked(agentAdminApi.saveDocument).mockReset().mockResolvedValue(savedDocument)
  vi.mocked(agentAdminApi.document).mockReset().mockResolvedValue(savedDocument)
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('文档库批量上传', () => {
  it('拖入单个文件后手动提交，并保留成功上传的标签和 Book', async () => {
    const pinia = createPinia()
    const wrapper = editor(pinia)
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const file = new File(['# Vue guide'], 'Vue.md', { type: 'text/markdown' })
    await wrapper.get('.ant-upload-btn').trigger('drop', { dataTransfer: { files: [file] } })
    await flushPromises()
    expect(wrapper.get('.upload-progress').text()).toBe('0 / 1')
    expect(wrapper.text()).not.toContain('Vue.md')
    expect(agentAdminApi.upload).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    wrapper.findComponent(Select).vm.$emit('update:value', [' Vue ', 'vue', 'webpack'])
    await wrapper.get('select[aria-label="Book 归属"]').setValue('book-a')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.emitted('refreshList')).toHaveLength(1))
    expect(wrapper.get('.upload-progress').text()).toBe('1 / 1')
    expect(agentAdminApi.upload).toHaveBeenCalledWith('base-a', { title: 'Vue', tags: ['vue', 'webpack'], book_id: 'book-a' }, file)
    const next = editor(pinia)
    expect(next.findComponent(Select).props('value')).toEqual(['vue', 'webpack'])
    expect((next.get('select').element as HTMLSelectElement).value).toBe('book-a')
    expect(next.find('.upload-progress').exists()).toBe(false)
    const other = editor(pinia, null, 'base-b')
    expect(other.findComponent(Select).props('value')).toEqual([])
    expect((other.get('select').element as HTMLSelectElement).value).toBe('none')
  })

  it('多选和拖放只显示汇总，提交时按选择顺序使用自动标题', async () => {
    const wrapper = editor()
    expect(wrapper.get('input[type="file"]').attributes('multiple')).toBeDefined()
    await selectFiles(wrapper, new File(['one'], 'one.md'), new File(['two'], 'two.txt'))
    await wrapper.get('.ant-upload-btn').trigger('drop', { dataTransfer: { files: [
      new File(['another'], 'one.md'), new File(['three'], 'three.docx'), new File(['code'], 'program.exe'), new File([], 'empty.md'),
    ] } })
    await flushPromises()
    expect(wrapper.get('.upload-progress').text()).toBe('0 / 4')
    expect(wrapper.text()).not.toMatch(/one\.md|two\.txt|three\.docx|移除|核对/)
    expect(wrapper.find('input[aria-label$="的标题"]').exists()).toBe(false)
    expect(wrapper.get('.selection-errors').text()).toContain('2 个文件未加入队列')
    expect(wrapper.get('.selection-errors').text()).toContain('program.exe：仅支持')
    await selectFiles(wrapper, new File([], 'empty.md'))
    expect(wrapper.get('.selection-errors').text()).toContain('empty.md：文件内容为空')
    expect(agentAdminApi.upload).not.toHaveBeenCalled()
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.get('.upload-progress').text()).toBe('4 / 4'))
    expect(vi.mocked(agentAdminApi.upload).mock.calls.map(call => [call[1].title, call[2].name])).toEqual([
      ['one', 'one.md'], ['two', 'two.txt'], ['one', 'one.md'], ['three', 'three.docx'],
    ])
  })

  it('串行更新成功数，批量重试仅提交明确失败且可重试的项', async () => {
    const wrapper = editor()
    const first = pendingUpload()
    const second = pendingUpload()
    const upload = vi.mocked(agentAdminApi.upload)
    upload.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockRejectedValueOnce(new V2HttpError(408, { code: 'UPLOAD_TIMEOUT', message: '上传超时', retryable: false }))
      .mockRejectedValueOnce(new V2HttpError(409, { code: 'UPLOAD_OUTCOME_UNCERTAIN', message: '待核对', retryable: false, requestId: 'request-d', details: { document_id: savedDocument.id } }))
    const files = ['a', 'b', 'c', 'd', 'e'].map(name => new File([name], `${name}.md`))
    await selectFiles(wrapper, ...files)
    expect(wrapper.get('.upload-progress').text()).toBe('0 / 5')
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(upload).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.active-file').text()).toBe('a.md')
    first.resolve(savedDocument)
    await flushPromises()
    expect(upload).toHaveBeenCalledTimes(2)
    expect(wrapper.get('.upload-progress').text()).toBe('1 / 5')
    second.resolve(savedDocument)
    await vi.waitFor(() => expect(wrapper.get('.upload-progress').text()).toBe('3 / 5'))
    expect(upload.mock.calls.map(call => call[2])).toEqual(files)
    expect(wrapper.emitted('refreshList')).toHaveLength(1)
    expect(wrapper.text()).toContain('结果未确认 1')
    expect(wrapper.get('.upload-error').text()).toContain('c.md：上传超时')
    expect(wrapper.text()).not.toMatch(/request-d|核对/)
    await wrapper.findAll('button').find(button => button.text() === '重试失败项')!.trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.upload-progress').text()).toBe('4 / 5'))
    expect(upload).toHaveBeenLastCalledWith('base-a', { title: 'c', tags: [], book_id: null }, files[2])
    expect(upload).toHaveBeenCalledTimes(6)
    expect(wrapper.text()).toContain('结果未确认 1')
    expect(agentAdminApi.document).not.toHaveBeenCalled()
    expect(wrapper.emitted('refreshList')).toHaveLength(2)
  })

  it('停止只等待在途文件，继续时自动为边界文件名生成有效标题', async () => {
    const wrapper = editor()
    const first = pendingUpload()
    const upload = vi.mocked(agentAdminApi.upload).mockReturnValueOnce(first.promise)
    const longName = 'a'.repeat(205)
    await selectFiles(wrapper, new File(['a'], 'a.md'), new File(['b'], '.md'), new File(['c'], `${longName}.md`))
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(upload).toHaveBeenCalledTimes(1)
    await wrapper.findAll('button').find(button => button.text() === '停止后续上传')!.trigger('click')
    first.resolve(savedDocument)
    await vi.waitFor(() => expect(wrapper.get('.upload-progress').text()).toBe('1 / 3'))
    expect(upload).toHaveBeenCalledTimes(1)
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.get('.upload-progress').text()).toBe('3 / 3'))
    expect(upload.mock.calls.map(call => call[1].title)).toEqual(['a', '.md', longName.slice(0, 200)])
  })

  it('权限错误停止后续派发，离开弹窗后忽略在途写入结果', async () => {
    const wrapper = editor()
    const upload = vi.mocked(agentAdminApi.upload)
    upload.mockRejectedValueOnce(new V2HttpError(403, { code: 'ROLE_FORBIDDEN', message: '权限不足', retryable: false }))
    await selectFiles(wrapper, new File(['a'], 'a.md'), new File(['b'], 'b.md'), new File(['c'], 'c.md'))
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.text()).toContain('权限不足'))
    expect(upload).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('待上传 2')
    expect(wrapper.emitted('refreshList')).toBeUndefined()
    const inFlight = pendingUpload()
    upload.mockReturnValueOnce(inFlight.promise)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(upload).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    wrappers.pop()
    inFlight.resolve(savedDocument)
    await flushPromises()
    expect(upload).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('refreshList')).toBeUndefined()
  })

  it('未确认结果只计数，未确认的写入和元数据编辑都保留原上传偏好', async () => {
    const pinia = createPinia()
    const store = useKnowledgeUploadStore(pinia)
    store.remember('base-a', { tags: ['remembered'], book_id: 'book-a' })
    const wrapper = editor(pinia)
    await selectFiles(wrapper, new File(['source'], 'source.md'))
    wrapper.findComponent(Select).vm.$emit('update:value', ['unsaved'])
    vi.mocked(agentAdminApi.upload).mockRejectedValueOnce(new Error('上传结果不确定'))
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.text()).toContain('结果未确认 1'))
    expect(wrapper.text()).not.toMatch(/核对|重试失败项/)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(agentAdminApi.upload).toHaveBeenCalledTimes(1)
    expect(store.defaultsFor('base-a')).toEqual({ tags: ['remembered'], book_id: 'book-a' })
    const edit = editor(pinia, { ...savedDocument, tags: ['existing'], book_id: null })
    expect(edit.find('input[type="file"]').exists()).toBe(false)
    expect(edit.findComponent(Select).props('value')).toEqual(['existing'])
    await edit.get('form').trigger('submit')
    await vi.waitFor(() => expect(edit.emitted('saved')).toHaveLength(1))
    expect(store.defaultsFor('base-a')).toEqual({ tags: ['remembered'], book_id: 'book-a' })
  })
})
