<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { ToolPolicy } from '@/api/agentToolAdmin'

const props = defineProps<{
  policies: ToolPolicy[] // 最近确认的全局策略快照。
  busy: boolean // 管理页正在读取或保存设置。
}>()
const emit = defineEmits<{
  save: [policy: ToolPolicy, value: ToolPolicy['value']] // 提交对应策略及完整值。
}>()
const quotaKey = 'tool.web_search.quota' // 网页搜索额度的策略键。
const imageQuotaKey = 'tool.image_search.quota' // 图片搜索额度的策略键。
const retentionKey = 'tool.assets.retention' // 文件保留期的策略键。
const retrievalKey = 'knowledge.retrieval' // 知识库检索的全局策略键。
const quota = reactive({ per_user_daily: 0, site_daily: 0 }) // 网页搜索额度的编辑副本。
const imageQuota = reactive({ per_user_daily: 0, site_daily: 0 }) // 图片搜索额度的编辑副本。
const retention = reactive({ download_hours: 0, export_hours: 0 }) // 文件保留期的编辑副本。
const retrieval = reactive({ min_similarity: null as number | null }) // 最低相似度草稿，清空输入时为空。
const imageQuotaPolicy = computed(() => props.policies.find(policy => policy.key === imageQuotaKey)) // 图片搜索额度已提交快照。
const retrievalPolicy = computed(() => props.policies.find(policy => policy.key === retrievalKey)) // 保存时使用的已提交修订。

watch(() => props.policies, (policies, previous) => {
  for (const policy of policies) {
    if (previous?.find(item => item.key === policy.key) === policy) continue
    if (policy.key === quotaKey) Object.assign(quota, policy.value)
    if (policy.key === imageQuotaKey) Object.assign(imageQuota, policy.value)
    if (policy.key === retentionKey) Object.assign(retention, policy.value)
  }
}, { immediate: true })

// 仅在检索策略的服务端快照变化时同步草稿，避免其他策略保存时覆盖输入。
watch(retrievalPolicy, policy => { retrieval.min_similarity = policy?.value.min_similarity ?? null }, { immediate: true })

/** 待保存的有效数值，保留合法的 0，拒绝空值和超出范围的小数。 */
const validSimilarity = computed(() => {
  const value = retrieval.min_similarity
  return value !== null && value >= 0 && value <= 1 && Number(value.toFixed(2)) === value ? value : null
})

/** 仅提交在后端限制内的整数设置。 */
function save(key: typeof quotaKey | typeof imageQuotaKey | typeof retentionKey) {
  const policy = props.policies.find(item => item.key === key)
  if (!policy || props.busy) return
  const within = (number: number, limit: number) => Number.isInteger(number) && number >= 1 && number <= limit
  if (key === quotaKey || key === imageQuotaKey) {
    const target = key === quotaKey ? quota : imageQuota
    if (!within(target.per_user_daily, target.site_daily) || !within(target.site_daily, 1000000)) return
    emit('save', policy, { ...target })
    return
  }
  if (!within(retention.download_hours, 8760) || !within(retention.export_hours, 8760)) return
  emit('save', policy, { ...retention })
}

/** 使用当前策略修订提交经过范围和精度校验的相似度。 */
function saveRetrieval() {
  const policy = retrievalPolicy.value
  const value = validSimilarity.value
  if (policy && !props.busy && value !== null) emit('save', policy, { min_similarity: value })
}
</script>

<template>
  <a-card v-if="policies.length" title="工具策略">
    <a-form :model="quota" layout="vertical" @finish="save(quotaKey)">
      <a-form-item label="每人每日搜索次数" html-for="search-quota-user" extra="按北京时间自然日计算。">
        <a-input-number id="search-quota-user" v-model:value="quota.per_user_daily" :min="1" :max="quota.site_daily" :precision="0" :disabled="busy" />
      </a-form-item>
      <a-form-item label="全站每日搜索次数" html-for="search-quota-site">
        <a-input-number id="search-quota-site" v-model:value="quota.site_daily" :min="1" :max="1000000" :precision="0" :disabled="busy" />
      </a-form-item>
      <a-button html-type="submit" :disabled="busy || !quota.per_user_daily || quota.site_daily < quota.per_user_daily">保存搜索额度</a-button>
    </a-form>
    <template v-if="imageQuotaPolicy">
      <a-divider />
      <a-form :model="imageQuota" layout="vertical" @finish="save(imageQuotaKey)">
        <a-form-item label="每人每日图片搜索次数" html-for="image-search-quota-user" extra="按北京时间自然日计算。">
          <a-input-number id="image-search-quota-user" v-model:value="imageQuota.per_user_daily" :min="1" :max="imageQuota.site_daily" :precision="0" :disabled="busy" />
        </a-form-item>
        <a-form-item label="全站每日图片搜索次数" html-for="image-search-quota-site">
          <a-input-number id="image-search-quota-site" v-model:value="imageQuota.site_daily" :min="1" :max="1000000" :precision="0" :disabled="busy" />
        </a-form-item>
        <a-button html-type="submit" :disabled="busy || !imageQuota.per_user_daily || imageQuota.site_daily < imageQuota.per_user_daily">保存图片搜索额度</a-button>
      </a-form>
    </template>
    <a-divider />
    <a-form :model="retention" layout="vertical" @finish="save(retentionKey)">
      <a-form-item label="下载保留时间（小时）" html-for="download-retention">
        <a-input-number id="download-retention" v-model:value="retention.download_hours" :min="1" :max="8760" :precision="0" :disabled="busy" />
      </a-form-item>
      <a-form-item label="导出保留时间（小时）" html-for="export-retention" extra="修改后仅影响后续接纳的运行。">
        <a-input-number id="export-retention" v-model:value="retention.export_hours" :min="1" :max="8760" :precision="0" :disabled="busy" />
      </a-form-item>
      <a-button html-type="submit" :disabled="busy || !retention.download_hours || !retention.export_hours">保存保留时间</a-button>
    </a-form>
    <template v-if="retrievalPolicy">
      <a-divider />
      <a-form :model="retrieval" layout="vertical" @finish="saveRetrieval">
        <a-form-item label="知识库最低相似度" html-for="knowledge-min-similarity"
          extra="适用于所有知识库。下一次检索只返回达到门槛的片段。">
          <a-input-number id="knowledge-min-similarity" v-model:value="retrieval.min_similarity"
            :min="0" :max="1" :step="0.01" :precision="2" :disabled="busy" />
        </a-form-item>
        <a-button html-type="submit" :disabled="busy || validSimilarity === null">保存最低相似度</a-button>
      </a-form>
    </template>
  </a-card>
</template>
