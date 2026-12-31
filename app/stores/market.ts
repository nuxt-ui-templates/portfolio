import { defineStore } from 'pinia'

export interface MarketProductImage {
  src: string
  alt?: string
  kind?: 'front' | 'side' | 'back' | 'bottom' | 'detail' | 'process'
}

export interface MarketSummary {
  id: string
  title: string
  description: string | null
  coverImage: string | null
  startsAt: string
  endsAt: string
  status: 'draft' | 'upcoming' | 'live' | 'ended'
  statusLabel: string
  productCount: number
  waitlistWindowHours: number
  depositDueHours: number
}

export interface MarketCategory {
  id: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  productCount: number
}

export interface MarketProduct {
  id: string
  code: string | null
  /** 所屬分類（品項）。null = 未分類 */
  category: { id: string, name: string, slug: string } | null
  name: string
  description: string | null
  price: number
  /** 這款可以賣幾個；大於 1 時每位客人限一個 */
  quantity?: number
  /** 還剩幾個可下單 */
  remaining?: number
  deposit: number
  images: MarketProductImage[]
  specifications: Record<string, string | undefined>
  story: string | null
  purchaseNotes: string | null
  status: 'available' | 'reserved' | 'sold'
  statusLabel: string
  sortOrder: number
  isFollowing: boolean
  /** 開賣前 30 分鐘提醒我；只有追蹤中才可能是 true */
  remindBeforeOpen: boolean
  myOrderId: string | null
  myWaitlistId: string | null
  waitlistPosition: number | null
  canPurchase: boolean
  canWaitlist: boolean
  priorityWindowActive: boolean
}

export interface MarketOrder {
  id: string
  marketId: string
  marketTitle: string | null
  productId: string
  productName: string
  productImage: string | null
  amount: number
  deposit: number
  /** 實際已收金額；沒調整過就是訂金 */
  received: number
  status: 'pending_deposit' | 'payment_submitted' | 'deposit_confirmed' | 'completed' | 'expired' | 'cancelled'
  statusLabel: string
  expiresAt: string | null
  createdAt: string
  payment: {
    bankLast5: string
    paidAmount: number
    paidAt: string
    note: string | null
    submittedAt: string
  } | null
}

export interface MarketFollow {
  id: string
  productId: string
  productName: string
  productImage: string | null
  price: number
  status: 'available' | 'reserved' | 'sold'
  statusLabel: string
  marketId: string
  marketTitle: string
  createdAt: string
}

export interface MarketWaitlistEntry {
  id: string
  productId: string
  productName: string
  productImage: string | null
  marketId: string
  status: 'waiting' | 'notified' | 'converted' | 'expired' | 'cancelled'
  position: number | null
  notifiedAt: string | null
  windowExpiresAt: string | null
  createdAt: string
}

export interface ShippingItem {
  orderId: string
  productName: string
  amount: number
  deposit: number
  received: number
}

export interface ShippingRequest {
  id: string
  recipientName: string
  recipientPhone: string
  storeName: string
  storeCode: string | null
  note: string | null
  /** 作品金額合計 */
  itemTotal: number
  /** 已付訂金合計 */
  depositPaid: number
  /** 運費（由伺服器決定，前端不寫死） */
  shipping: number
  /** 貨到付款時要收的金額 */
  cod: number
  items: ShippingItem[]
  status: 'pending' | 'shipped' | 'cancelled'
  statusLabel: string
  canEdit: boolean
  shippedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ShippableOrder extends MarketOrder {
  /** 是否已經被目前這張寄貨單收走 */
  includedInCurrent: boolean
}

export interface ShippingOverview {
  shippingFee: number
  /** 原價運費；比 shippingFee 高時畫面顯示劃掉的原價 */
  shippingOriginalFee: number
  current: ShippingRequest | null
  history: ShippingRequest[]
  eligibleOrders: ShippableOrder[]
}

export interface ShippingPayload {
  orderIds: string[]
  recipientName: string
  recipientPhone: string
  storeName: string
  storeCode?: string
  note?: string
}

export const useMarketStore = defineStore('market', () => {
  const markets = ref<MarketSummary[]>([])
  const marketsLoading = ref(false)

  const currentMarket = ref<MarketSummary | null>(null)
  const products = ref<MarketProduct[]>([])
  /** 這場市集實際用到的分類（空分類不會回傳），含件數 */
  const categories = ref<MarketCategory[]>([])
  const uncategorizedCount = ref(0)
  const productsLoading = ref(false)

  const myOrders = ref<MarketOrder[]>([])
  const myFollows = ref<MarketFollow[]>([])
  const myWaitlist = ref<MarketWaitlistEntry[]>([])
  const shipping = ref<ShippingOverview | null>(null)

  const error = ref<string | null>(null)

  const guestFollows = useGuestFollows()

  function readError(err: unknown): string {
    const typed = err as {
      statusMessage?: string
      data?: { statusMessage?: string, message?: string }
      statusCode?: number
      response?: { status?: number }
    }

    return typed?.data?.statusMessage
      ?? typed?.data?.message
      ?? typed?.statusMessage
      ?? '操作失敗，請稍後再試'
  }

  function statusOf(err: unknown): number | null {
    const typed = err as { statusCode?: number, response?: { status?: number }, data?: { statusCode?: number } }

    return typed?.statusCode ?? typed?.response?.status ?? typed?.data?.statusCode ?? null
  }

  async function fetchMarkets() {
    marketsLoading.value = true
    error.value = null

    try {
      markets.value = await $fetch<MarketSummary[]>('/api/market/markets')
    } catch (err) {
      error.value = readError(err)
    } finally {
      marketsLoading.value = false
    }
  }

  /** 進場時一次拿完整資料；之後切換商品不再打 API（需求 14）。 */
  async function fetchMarket(marketId: string) {
    productsLoading.value = true
    error.value = null

    try {
      const data = await $fetch<{
        market: MarketSummary
        products: MarketProduct[]
        categories: MarketCategory[]
        uncategorizedCount: number
      }>(`/api/market/markets/${marketId}`, {
        // 剛進站常遇到 serverless 與資料庫冷啟動，隔一下再試通常就好。
        // 404 不在 ofetch 的重試名單裡，不會多打
        retry: 2,
        retryDelay: 800
      })

      currentMarket.value = data.market
      categories.value = data.categories ?? []
      uncategorizedCount.value = data.uncategorizedCount ?? 0
      products.value = data.products.map(product => ({
        ...product,
        // 未登入期間的追蹤存在瀏覽器，這裡合併回畫面狀態
        isFollowing: product.isFollowing || guestFollows.has(product.id)
      }))
    } catch (err) {
      error.value = readError(err)
      throw err
    } finally {
      productsLoading.value = false
    }
  }

  /**
   * 只重抓狀態欄位，不動圖片與文案。
   * 別人把作品買走時，瀏覽中的使用者需要看到狀態變成「保留中」。
   */
  async function refreshStatuses(marketId: string) {
    try {
      const data = await $fetch<{
        marketStatus: MarketSummary['status']
        products: Array<Pick<MarketProduct,
        'id' | 'status' | 'statusLabel' | 'remaining' | 'isFollowing' | 'remindBeforeOpen' | 'myOrderId' | 'myWaitlistId'
        | 'waitlistPosition' | 'canPurchase' | 'canWaitlist' | 'priorityWindowActive'>>
      }>(`/api/market/markets/${marketId}/statuses`)

      const byId = new Map(data.products.map(item => [item.id, item]))

      products.value = products.value.map((product) => {
        const next = byId.get(product.id)

        if (!next) {
          return product
        }

        return {
          ...product,
          ...next,
          isFollowing: next.isFollowing || guestFollows.has(product.id)
        }
      })

      if (currentMarket.value) {
        currentMarket.value = { ...currentMarket.value, status: data.marketStatus }
      }
    } catch {
      // 輪詢失敗不打擾使用者，畫面維持上一次的狀態
    }
  }

  function patchProduct(productId: string, patch: Partial<MarketProduct>) {
    products.value = products.value.map(product =>
      product.id === productId ? { ...product, ...patch } : product
    )
  }

  /**
   * 追蹤 / 取消追蹤。
   * 未登入時只寫瀏覽器暫存，登入後由 syncGuestFollows 一次搬進帳號 —— 需求 7。
   */
  async function toggleFollow(productId: string, loggedIn: boolean) {
    const product = products.value.find(item => item.id === productId)
    const next = !(product?.isFollowing ?? false)

    // 取消追蹤時提醒一併消失（伺服器端是同一列）
    patchProduct(productId, next ? { isFollowing: true } : { isFollowing: false, remindBeforeOpen: false })

    if (!loggedIn) {
      guestFollows.toggle(productId, next)

      return { following: next, guest: true }
    }

    try {
      const result = await $fetch<{ following: boolean }>('/api/market/follows', {
        method: 'POST',
        body: { productId, following: next }
      })

      patchProduct(productId, { isFollowing: result.following })

      return { following: result.following, guest: false }
    } catch (err) {
      patchProduct(productId, { isFollowing: !next })
      error.value = readError(err)
      throw err
    }
  }

  /**
   * 開賣前 30 分鐘提醒。需要登入（呼叫端負責導去登入）；
   * 開啟時伺服器會順便把作品加進追蹤，所以畫面也一起改成追蹤中。
   */
  async function setReminder(productId: string, remind: boolean) {
    const product = products.value.find(item => item.id === productId)
    const before = { isFollowing: product?.isFollowing ?? false, remindBeforeOpen: product?.remindBeforeOpen ?? false }

    patchProduct(productId, remind ? { isFollowing: true, remindBeforeOpen: true } : { remindBeforeOpen: false })

    try {
      await $fetch('/api/market/follows/reminder', { method: 'POST', body: { productId, remind } })
    } catch (err) {
      patchProduct(productId, before)
      error.value = readError(err)
      throw err
    }
  }

  /** 登入後把瀏覽器暫存的追蹤同步進帳號，成功才清空本機。 */
  async function syncGuestFollows() {
    const pending = guestFollows.list()

    if (pending.length === 0) {
      return 0
    }

    try {
      const result = await $fetch<{ synced: number }>('/api/market/follows/sync', {
        method: 'POST',
        body: { productIds: pending }
      })

      guestFollows.clear()

      return result.synced
    } catch {
      return 0
    }
  }

  async function placeOrder(productId: string) {
    error.value = null

    try {
      const result = await $fetch<{ order: MarketOrder }>('/api/market/orders', {
        method: 'POST',
        body: { productId }
      })

      const left = Math.max(0, (products.value.find(item => item.id === productId)?.remaining ?? 1) - 1)

      patchProduct(productId, {
        // 多個數量的作品還有剩時，整款仍是開放選購
        ...(left > 0 ? {} : { status: 'reserved' as const, statusLabel: '保留中' }),
        remaining: left,
        myOrderId: result.order.id,
        canPurchase: false,
        canWaitlist: false
      })

      myOrders.value = [result.order, ...myOrders.value]

      return result.order
    } catch (err) {
      // 搶輸了：把這件商品的狀態同步成最新，讓畫面立刻顯示「保留中」
      const product = products.value.find(item => item.id === productId)

      if (statusOf(err) === 409 && (product?.quantity ?? 1) > 1) {
        // 可能是賣完，也可能是限購，直接向伺服器問最新狀態
        if (currentMarket.value) {
          await refreshStatuses(currentMarket.value.id)
        }
      } else if (statusOf(err) === 409) {
        patchProduct(productId, {
          status: 'reserved',
          statusLabel: '保留中',
          canPurchase: false,
          canWaitlist: true
        })
      }

      error.value = readError(err)
      throw err
    }
  }

  async function joinWaitlist(productId: string) {
    error.value = null

    try {
      const result = await $fetch<{ entry: { id: string, position: number | null } }>('/api/market/waitlist', {
        method: 'POST',
        body: { productId }
      })

      patchProduct(productId, {
        myWaitlistId: result.entry.id,
        waitlistPosition: result.entry.position,
        canWaitlist: false
      })

      return result.entry
    } catch (err) {
      error.value = readError(err)
      throw err
    }
  }

  async function cancelWaitlist(entryId: string, productId?: string) {
    try {
      await $fetch(`/api/market/waitlist/${entryId}`, { method: 'DELETE' })

      if (productId) {
        patchProduct(productId, { myWaitlistId: null, waitlistPosition: null, canWaitlist: true })
      }

      myWaitlist.value = myWaitlist.value.filter(entry => entry.id !== entryId)
    } catch (err) {
      error.value = readError(err)
      throw err
    }
  }

  async function submitPayment(orderId: string, payload: {
    bankLast5: string
    paidAmount: number
    paidAt: string
    note?: string
  }) {
    const result = await $fetch<{ order: MarketOrder }>(`/api/market/orders/${orderId}/payment`, {
      method: 'POST',
      body: payload
    })

    myOrders.value = myOrders.value.map(order => order.id === orderId ? result.order : order)

    return result.order
  }

  async function fetchMyOrders() {
    myOrders.value = await $fetch<MarketOrder[]>('/api/market/orders')
  }

  async function fetchMyFollows() {
    myFollows.value = await $fetch<MarketFollow[]>('/api/market/follows')
  }

  async function fetchMyWaitlist() {
    myWaitlist.value = await $fetch<MarketWaitlistEntry[]>('/api/market/waitlist')
  }

  /* ---------------------------------------------------------------- */
  /*  寄貨單                                                           */
  /* ---------------------------------------------------------------- */

  async function fetchShipping() {
    shipping.value = await $fetch<ShippingOverview>('/api/market/shipping')
  }

  /**
   * 送出或修改寄貨單。
   *
   * 成功後整包重抓而不是就地改 —— 送出會連帶改變「哪些訂單還可以勾選」，
   * 在前端自己推算那份清單遲早會跟伺服器不一致。
   */
  async function submitShipping(payload: ShippingPayload) {
    error.value = null

    try {
      const result = await $fetch<{ request: ShippingRequest }>('/api/market/shipping', {
        method: 'POST',
        body: payload
      })

      await fetchShipping()

      return result.request
    } catch (err) {
      error.value = readError(err)
      throw err
    }
  }

  async function cancelShipping(requestId: string) {
    error.value = null

    try {
      await $fetch(`/api/market/shipping/${requestId}`, { method: 'DELETE' })
      await fetchShipping()
    } catch (err) {
      error.value = readError(err)
      throw err
    }
  }

  return {
    markets,
    marketsLoading,
    currentMarket,
    products,
    categories,
    uncategorizedCount,
    productsLoading,
    myOrders,
    myFollows,
    myWaitlist,
    shipping,
    error,
    fetchMarkets,
    fetchMarket,
    refreshStatuses,
    toggleFollow,
    setReminder,
    syncGuestFollows,
    placeOrder,
    joinWaitlist,
    cancelWaitlist,
    submitPayment,
    fetchMyOrders,
    fetchMyFollows,
    fetchMyWaitlist,
    fetchShipping,
    submitShipping,
    cancelShipping
  }
})
