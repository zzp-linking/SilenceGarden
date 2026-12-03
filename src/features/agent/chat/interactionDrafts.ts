/** ask_user 单题未提交草稿状态。 */
export interface AskUserQuestionDraft {
  skipped: boolean // 是否已标记跳过此题。
  selectedValues: string[] // 已选中的预设选项值。
  customText: string // 已填写的自定义输入或自由文本内容。
  useCustom: boolean // 单选或多选题是否展开了自定义输入区。
}

/** 单次待回答交互的本地持久化草稿。 */
export interface AskUserInteractionDraft {
  currentIndex: number // 当前停留在第几题（从 0 开始）。
  answers: Record<string, AskUserQuestionDraft> // 按 question_id 索引的逐题草稿。
  updatedAt: number // 最近编辑的毫秒时间戳，用于过期清理。
}

const DRAFT_PREFIX = 'sg:agent:ask_draft:'
const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000 // 默认保留 30 天，超期自动清理。

/** 构造草稿在 localStorage 中的稳定键名。 */
function draftKey(chatId: string, interactionId: string): string {
  return `${DRAFT_PREFIX}${chatId}:${interactionId}`
}

/** 安全获取浏览器 localStorage，在 SSR 或隐私模式禁用时返回 undefined。 */
function getStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

/** 读取指定会话与交互的本地草稿，不存在或解析失败返回 undefined。 */
export function loadInteractionDraft(chatId: string, interactionId: string): AskUserInteractionDraft | undefined {
  const storage = getStorage()
  if (!storage || !chatId || !interactionId) return undefined
  try {
    const raw = storage.getItem(draftKey(chatId, interactionId))
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as Partial<AskUserInteractionDraft>
    if (typeof parsed.currentIndex !== 'number' || !parsed.answers || typeof parsed.answers !== 'object') return undefined
    return {
      currentIndex: Math.max(0, Math.floor(parsed.currentIndex)),
      answers: parsed.answers,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
    }
  } catch {
    return undefined
  }
}

/** 将答题草稿持久化到 localStorage，容量不足等异常静默降级不影响界面操作。 */
export function saveInteractionDraft(chatId: string, interactionId: string, draft: AskUserInteractionDraft): void {
  const storage = getStorage()
  if (!storage || !chatId || !interactionId) return
  try {
    storage.setItem(draftKey(chatId, interactionId), JSON.stringify(draft))
  } catch {
    /* 浏览器配额不足或禁用存储时安全降级为内存状态。 */
  }
}

/** 清理单次交互对应的答题草稿。 */
export function clearInteractionDraft(chatId: string, interactionId: string): void {
  const storage = getStorage()
  if (!storage || !chatId || !interactionId) return
  try {
    storage.removeItem(draftKey(chatId, interactionId))
  } catch {
    /* 忽略清理异常。 */
  }
}

/** 清理指定会话下的全部答题草稿（删除会话时调用）。 */
export function clearChatInteractionDrafts(chatId: string): void {
  const storage = getStorage()
  if (!storage || !chatId) return
  const prefix = `${DRAFT_PREFIX}${chatId}:`
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && key.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  } catch {
    /* 忽略清理异常。 */
  }
}

/** 清理当前浏览器中的全部 ask_user 答题草稿（退出登录或切换账号时调用）。 */
export function clearAllInteractionDrafts(): void {
  const storage = getStorage()
  if (!storage) return
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && key.startsWith(DRAFT_PREFIX)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  } catch {
    /* 忽略清理异常。 */
  }
}

/** 清理超过 maxAgeMs 的过期孤儿草稿，避免长期占用本地存储空间。 */
export function pruneExpiredInteractionDrafts(maxAgeMs = DEFAULT_MAX_AGE_MS): void {
  const storage = getStorage()
  if (!storage) return
  const now = Date.now()
  try {
    const stale: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key || !key.startsWith(DRAFT_PREFIX)) continue
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? '') as Partial<AskUserInteractionDraft>
        if (typeof parsed.updatedAt !== 'number' || now - parsed.updatedAt > maxAgeMs) stale.push(key)
      } catch {
        stale.push(key)
      }
    }
    for (const key of stale) storage.removeItem(key)
  } catch {
    /* 忽略清理异常。 */
  }
}
