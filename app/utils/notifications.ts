/**
 * 通知中心的前台純函式（沒有 Vue、沒有網路，所以可以直接單元測試）。
 * 伺服器端的文案與事件在 server/utils/notifications.ts。
 */

export interface AppNotification {
  id: string
  kind: string
  title: string
  body: string | null
  /** 站內相對路徑 */
  link: string | null
  read: boolean
  createdAt: string
}

export interface NotificationKindMeta {
  /** 類型標籤：候補／追蹤／訂單／寄貨 */
  label: string
  icon: string
  /** 按鈕文字；沒有 link 的通知不會顯示 */
  cta: string
}

const KIND_META: Record<string, NotificationKindMeta> = {
  waitlist_turn: { label: '候補', icon: 'i-lucide-hourglass', cta: '立即前往預訂' },
  waitlist_reserved: { label: '候補', icon: 'i-lucide-hourglass', cta: '查看我的訂單' },
  follow_opened: { label: '追蹤', icon: 'i-lucide-sprout', cta: '查看作品' },
  opening_reminder: { label: '追蹤', icon: 'i-lucide-bell-ring', cta: '查看作品' },
  deposit_confirmed: { label: '訂單', icon: 'i-lucide-receipt-text', cta: '填寫寄貨單' },
  shipping_created: { label: '寄貨', icon: 'i-lucide-package', cta: '查看寄貨單' },
  shipping_shipped: { label: '寄貨', icon: 'i-lucide-package-check', cta: '查看寄貨單' },
  shipping_cancelled: { label: '寄貨', icon: 'i-lucide-package-x', cta: '查看寄貨單' }
}

const FALLBACK_META: NotificationKindMeta = { label: '通知', icon: 'i-lucide-bell', cta: '前往查看' }

/** 不認得的種類（例如伺服器比前台新）也要能顯示，不能讓整個面板壞掉 */
export function notificationMeta(kind: string): NotificationKindMeta {
  return KIND_META[kind] ?? FALLBACK_META
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** 「剛剛」「5 分鐘前」「3 小時前」「昨天」「2 天前」，一週以上改顯示日期 */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const time = new Date(iso).getTime()

  if (Number.isNaN(time)) {
    return ''
  }

  const diff = Math.max(0, now - time)

  if (diff < MINUTE) {
    return '剛剛'
  }

  if (diff < HOUR) {
    return `${Math.floor(diff / MINUTE)} 分鐘前`
  }

  if (diff < DAY) {
    return `${Math.floor(diff / HOUR)} 小時前`
  }

  if (diff < 2 * DAY) {
    return '昨天'
  }

  if (diff < 7 * DAY) {
    return `${Math.floor(diff / DAY)} 天前`
  }

  const date = new Date(time)

  return `${date.getMonth() + 1}/${date.getDate()}`
}

/**
 * 這次撈回來的通知裡，「之前沒看過、而且還沒讀」的那幾則 —— 要跳 Toast 的就是它們。
 * 用「看過的 id」而不是時間比較：伺服器時鐘與裝置時鐘不一致時，時間比較會漏掉或重複。
 */
export function pickFreshUnread(items: AppNotification[], seen: ReadonlySet<string>): AppNotification[] {
  return items.filter(item => !item.read && !seen.has(item.id))
}

/**
 * 站內連結才允許導向。伺服器寫入時已經擋過一次，這裡再擋一次是因為
 * 它是 router.push 的來源 —— 資料庫裡有什麼都不該讓使用者被帶去別的網站。
 */
export function safeInternalLink(link: string | null | undefined): string | null {
  if (!link || !link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\')) {
    return null
  }

  return link
}
