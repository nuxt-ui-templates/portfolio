import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../database/schema'
import { marketOrders, marketProducts, users, waitlistEntries } from '../database/schema'
import type { Market, MarketOrder, MarketProduct, MarketProductStatus } from '../database/schema'

export type MarketDb = PostgresJsDatabase<typeof schema>

/**
 * db.transaction() 交出來的 tx。型別和 db 不同，但這裡用到的 API 一樣。
 * 收 tx 是為了讓呼叫端可以把「保留商品」和自己的其他寫入綁在同一個 transaction，
 * 中間不會出現對外可見的空檔（見後台的取消並釋放）。
 */
export type MarketTx = Parameters<Parameters<MarketDb['transaction']>[0]>[0]

/** Postgres 唯一鍵衝突 */
const UNIQUE_VIOLATION = '23505'

/**
 * 判斷是不是唯一鍵衝突。
 *
 * Drizzle 從 0.44 起會把驅動的錯誤包進 `DrizzleQueryError`，真正帶著 SQLSTATE 的
 * `PostgresError` 掛在 `cause` 上。只比對最外層的 `code` 會永遠得到 false ——
 * 於是「被搶走了」會變成未捕捉的例外（500），而不是乾淨的 409。
 * 所以要沿著 cause 往下找；限制層數只是避免有人做出循環的 cause。
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error

  for (let depth = 0; current && depth < 5; depth++) {
    if ((current as { code?: string }).code === UNIQUE_VIOLATION) {
      return true
    }

    current = (current as { cause?: unknown }).cause
  }

  return false
}

export type ReserveResult
  = | { ok: true, order: MarketOrder }
    | { ok: false, reason: 'taken' | 'duplicate' }

/** 佔用名額的訂單：只有取消的不算（逾期只是標記，名額仍保留） */
async function lockProductAndOrders(tx: MarketTx, productId: string) {
  // FOR UPDATE：同一件作品的下單與狀態變更在這裡排隊，數量才不會超賣
  const [product] = await tx
    .select()
    .from(marketProducts)
    .where(eq(marketProducts.id, productId))
    .for('update')

  if (!product) {
    return null
  }

  const orders = await tx
    .select({ userId: marketOrders.userId, status: marketOrders.status })
    .from(marketOrders)
    .where(and(eq(marketOrders.productId, productId), ne(marketOrders.status, 'cancelled')))

  return { product, orders }
}

/**
 * 依訂單重新算作品狀態：還有名額就開放；名額滿了且全部成交才算售完，否則保留中。
 * 訂單取消或確認售出後呼叫，要和訂單的寫入放在同一個 transaction。
 */
export async function syncProductStatus(
  tx: MarketTx,
  productId: string,
  now: Date = new Date()
): Promise<MarketProductStatus | null> {
  const locked = await lockProductAndOrders(tx, productId)

  if (!locked) {
    return null
  }

  const status = resolveProductStatus(locked.product.quantity, locked.orders.map(order => order.status))

  await tx
    .update(marketProducts)
    .set({ status, updatedAt: now })
    .where(eq(marketProducts.id, productId))

  return status
}

export function resolveProductStatus(
  quantity: number,
  activeOrderStatuses: MarketOrder['status'][]
): MarketProductStatus {
  if (activeOrderStatuses.length < quantity) {
    return 'available'
  }

  return activeOrderStatuses.every(status => status === 'completed') ? 'sold' : 'reserved'
}

/**
 * 取得一個名額並建立訂單 —— 市集唯一會發生競爭的動作。
 *
 * 抽出成獨立函式（而不是留在 event handler 裡）有個實際理由：
 * 「不能超賣、同一人限一個」必須用真正的併發去驗證，
 * 而 h3 handler 需要完整的 event 才能呼叫，在整合測試裡很難直接打。
 *
 * 保護由資料庫負責：
 *   1. 先鎖住作品列（FOR UPDATE）再數有效訂單，併發請求自然排隊。
 *   2. market_orders 上 (user_id, product_id) 的 partial unique index
 *      擋住同一個人拿到第二個。
 */
export async function reserveProductAndCreateOrder(
  db: MarketDb | MarketTx,
  params: {
    userId: string
    market: Pick<Market, 'id' | 'depositDueHours'>
    product: Pick<MarketProduct, 'id' | 'name' | 'priceCents' | 'depositCents' | 'images'>
    now?: Date
  }
): Promise<ReserveResult> {
  const now = params.now ?? new Date()

  let reason: 'taken' | 'duplicate' = 'taken'

  try {
    const order = await db.transaction(async (tx) => {
      const locked = await lockProductAndOrders(tx, params.product.id)

      if (locked?.orders.some(order => order.userId === params.userId)) {
        reason = 'duplicate'

        return null
      }

      // status 也要看：後台可以手動把沒有訂單的作品標成售完
      if (!locked || locked.product.status !== 'available' || locked.orders.length >= locked.product.quantity) {
        return null
      }

      const full = locked.orders.length + 1 >= locked.product.quantity

      await tx
        .update(marketProducts)
        .set({ status: full ? 'reserved' : 'available', updatedAt: now })
        .where(eq(marketProducts.id, params.product.id))

      const [created] = await tx
        .insert(marketOrders)
        .values({
          userId: params.userId,
          marketId: params.market.id,
          productId: params.product.id,
          amountCents: params.product.priceCents,
          depositCents: params.product.depositCents,
          productNameSnapshot: params.product.name,
          productImageSnapshot: params.product.images?.[0]?.src ?? null,
          status: 'pending_deposit',
          expiresAt: new Date(now.getTime() + params.market.depositDueHours * 60 * 60 * 1000)
        })
        .returning()

      if (!created) {
        throw new Error('Failed to create order')
      }

      // 下單者原本就在候補名單裡（通常就是被通知的那位）：標記為已轉單
      await tx
        .update(waitlistEntries)
        .set({ status: 'converted', updatedAt: now })
        .where(and(
          eq(waitlistEntries.productId, params.product.id),
          eq(waitlistEntries.userId, params.userId),
          inArray(waitlistEntries.status, ['waiting', 'notified'])
        ))

      return created
    })

    if (!order) {
      return { ok: false, reason }
    }

    return { ok: true, order }
  } catch (error) {
    // 走到唯一索引代表同一個人已經有一筆了
    if (isUniqueViolation(error)) {
      return { ok: false, reason: 'duplicate' }
    }

    throw error
  }
}

export interface PromotedWaitlistEntry {
  order: MarketOrder
  userId: string
  email: string
}

/**
 * 把作品直接保留給候補第一順位，並建立他的訂單。
 *
 * 抽出來的理由和 reserveProductAndCreateOrder 一樣：這段的正確性
 * （誰排第一、搶輸的時候會怎樣）只有真正的資料庫能驗，而 event handler
 * 需要完整的 event 才叫得動，在整合測試裡打不到。
 *
 * 呼叫端若把自己的 tx 傳進來，整段會和呼叫端的寫入同屬一個 transaction，
 * 商品不會出現對外可見的「開放選購」空檔。
 *
 * 回 null 有兩種情況：沒有人在候補，或商品在這之前就被別人搶走了。
 */
export async function promoteFirstWaitlistEntry(
  db: MarketDb | MarketTx,
  params: {
    market: Pick<Market, 'id' | 'depositDueHours'>
    product: Pick<MarketProduct, 'id' | 'name' | 'priceCents' | 'depositCents' | 'images'>
    now?: Date
  }
): Promise<PromotedWaitlistEntry | null> {
  const now = params.now ?? new Date()

  const [next] = await db
    .select({ entry: waitlistEntries, email: users.email })
    .from(waitlistEntries)
    .innerJoin(users, eq(waitlistEntries.userId, users.id))
    .where(and(
      eq(waitlistEntries.productId, params.product.id),
      eq(waitlistEntries.status, 'waiting')
    ))
    .orderBy(asc(waitlistEntries.createdAt))
    .limit(1)

  if (!next) {
    return null
  }

  // 這支會順便把他的候補紀錄標成 converted
  const reserved = await reserveProductAndCreateOrder(db, {
    userId: next.entry.userId,
    market: params.market,
    product: params.product,
    now
  })

  if (!reserved.ok) {
    return null
  }

  return { order: reserved.order, userId: next.entry.userId, email: next.email }
}
