import { pickFreshUnread, notificationMeta, safeInternalLink } from '~/utils/notifications'
import type { AppNotification } from '~/utils/notifications'

interface NotificationState {
  items: AppNotification[]
  unreadCount: number
  /** 第一次載入完成之前，不跳 Toast —— 一進站就把舊的未讀全彈出來只會嚇到人 */
  loaded: boolean
  open: boolean
}

/** 站在網頁上才輪詢，所以間隔可以短一點；分頁在背景時完全不打 */
const POLL_INTERVAL = 30_000
/** Toast 停留多久。短暫提醒而已，完整內容與操作都在通知中心 */
const TOAST_DURATION = 5000

// 模組層級：整個分頁只有一份輪詢，不論有幾個元件（兩種版面的鈴鐺）掛載
let subscribers = 0
let timer: ReturnType<typeof setInterval> | undefined
let seen = new Set<string>()
let inFlight: Promise<void> | null = null
let visibilityHandler: (() => void) | undefined
/** 目前這份通知屬於誰；換了人（同一個分頁登出再登入別的帳號）就要清空 */
let owner: string | null = null

/**
 * 站內通知。
 *
 * 只有「客人開著網站」才會有通知：沒有 Service Worker、沒有推播、沒有 Email。
 * 輪詢只在分頁可見時進行，切回來時立刻補撈一次。
 */
export function useNotifications() {
  const state = useState<NotificationState>('notifications', () => ({
    items: [],
    unreadCount: 0,
    loaded: false,
    open: false
  }))

  const toast = useToast()
  const router = useRouter()

  async function refresh() {
    // 兩個觸發點（計時器與切回分頁）撞在一起時只送一次
    if (inFlight) {
      return inFlight
    }

    inFlight = (async () => {
      try {
        const data = await $fetch<{ items: AppNotification[], unreadCount: number }>('/api/notifications')
        const fresh = pickFreshUnread(data.items, seen)

        for (const item of data.items) {
          seen.add(item.id)
        }

        state.value.items = data.items
        state.value.unreadCount = data.unreadCount

        // 面板開著就是在看，不再多彈一層
        if (state.value.loaded && !state.value.open && fresh.length > 0) {
          announce(fresh)
        }

        state.value.loaded = true
      } catch {
        // 輪詢失敗不打擾使用者；下一輪再試
      } finally {
        inFlight = null
      }
    })()

    return inFlight
  }

  /**
   * Toast 只負責「告訴你有新消息」：標題、一句描述、關閉鈕，沒有任何操作按鈕。
   * 要前往作品頁等操作都在通知中心的卡片裡；點一下 Toast 本身會打開通知中心。
   * 一次來好幾則就合併成一則，不疊成一落。
   */
  function announce(fresh: AppNotification[]) {
    const single = fresh.length === 1 ? fresh[0]! : null

    toast.add({
      title: single ? single.title : `你有 ${fresh.length} 則新通知`,
      description: single ? single.body ?? undefined : '點一下查看通知',
      icon: single ? notificationMeta(single.kind).icon : 'i-lucide-bell',
      duration: TOAST_DURATION,
      class: 'cursor-pointer',
      onClick: () => { state.value.open = true }
    })
  }

  /** 標已讀（先改畫面、再通知伺服器；失敗就重撈一次校正） */
  async function markRead(ids: string[]) {
    const target = new Set(ids)
    const changed = state.value.items.filter(item => target.has(item.id) && !item.read).length

    if (changed === 0) {
      return
    }

    state.value.items = state.value.items.map(item => target.has(item.id) ? { ...item, read: true } : item)
    state.value.unreadCount = Math.max(0, state.value.unreadCount - changed)

    try {
      const result = await $fetch<{ unreadCount: number }>('/api/notifications/read', { method: 'POST', body: { ids } })

      state.value.unreadCount = result.unreadCount
    } catch {
      await refresh()
    }
  }

  async function markAllRead() {
    if (state.value.unreadCount === 0) {
      return
    }

    state.value.items = state.value.items.map(item => ({ ...item, read: true }))
    state.value.unreadCount = 0

    try {
      await $fetch('/api/notifications/read', { method: 'POST', body: {} })
    } catch {
      await refresh()
    }
  }

  /** 點一則通知：標已讀、關面板、前往對應頁面 */
  async function open(item: AppNotification) {
    state.value.open = false
    void markRead([item.id])

    const link = safeInternalLink(item.link)

    if (link) {
      await router.push(link)
    }
  }

  /** 換了登入的人就整份清空，免得看到前一位的訊息，也免得把前一位看過的 id 當成這一位看過的 */
  function reset() {
    seen = new Set()
    state.value = { items: [], unreadCount: 0, loaded: false, open: false }
  }

  /**
   * 登入中的畫面掛載時呼叫；回傳收掉的函式。
   * ownerKey 用來辨認是誰（email）。
   */
  function start(ownerKey: string) {
    if (owner !== ownerKey) {
      reset()
      owner = ownerKey
    }

    subscribers++

    if (subscribers === 1) {
      void refresh()
      visibilityHandler = () => {
        if (document.visibilityState === 'visible') {
          void refresh()
        }
      }
      timer = setInterval(() => visibilityHandler?.(), POLL_INTERVAL)
      document.addEventListener('visibilitychange', visibilityHandler)
    }

    return stop
  }

  function stop() {
    subscribers = Math.max(0, subscribers - 1)

    if (subscribers === 0) {
      clearInterval(timer)
      timer = undefined

      if (visibilityHandler) {
        document.removeEventListener('visibilitychange', visibilityHandler)
        visibilityHandler = undefined
      }
    }
  }

  return { state, refresh, markRead, markAllRead, open, start }
}
