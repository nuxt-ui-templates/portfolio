import { desc, eq, inArray } from 'drizzle-orm'
import { marketOrders, marketProducts, shippingRequests, users } from '../../../database/schema'
import type { ShippingStatus } from '../../../database/schema'
// Nitro 的自動匯入沒有把這個模組的輸出帶進正式 build（本機 dev 正常，
// 線上是 ReferenceError: ... is not defined）。明確匯入，不依賴自動匯入。
import { toApiShippingRequest } from '../../../utils/shipping'

const SHIPPING_STATUSES: ShippingStatus[] = ['pending', 'shipped', 'cancelled']

/**
 * 後台寄貨單列表。
 *
 * 預設只看「待出貨」—— 後台打開這一頁的目的就是「現在有哪幾張要寄」，
 * 把已寄出的混在一起只會讓人每次都要先篩選一次。
 */
export default defineEventHandler(async (event) => {
  await requireAdminUser(event)

  const query = getQuery(event)
  const raw = String(query.status ?? 'pending').trim()
  const statusFilter = SHIPPING_STATUSES.includes(raw as ShippingStatus)
    ? (raw as ShippingStatus)
    : null

  const db = useDb()

  const rows = await db
    .select({
      request: shippingRequests,
      buyerEmail: users.email,
      buyerName: users.name
    })
    .from(shippingRequests)
    .innerJoin(users, eq(shippingRequests.userId, users.id))
    .where(statusFilter ? eq(shippingRequests.status, statusFilter) : undefined)
    .orderBy(desc(shippingRequests.createdAt))
    .limit(500)

  /**
   * 商品編號不在寄貨單的快照裡，讀取時用訂單回查商品 —— 這樣舊的寄貨單也看得到，
   * 事後補填或改過編號也會跟著更新，對得上手邊實物的標籤。
   * 用快照的 orderId 查：取消的寄貨單雖然解除了訂單連結，一樣查得到。
   */
  const orderIds = rows.flatMap(row => (row.request.items ?? []).map(item => item.orderId))
  const codeRows = orderIds.length === 0
    ? []
    : await db
        .select({ orderId: marketOrders.id, code: marketProducts.code })
        .from(marketOrders)
        .innerJoin(marketProducts, eq(marketOrders.productId, marketProducts.id))
        .where(inArray(marketOrders.id, orderIds))
  const codeByOrderId = new Map(codeRows.map(row => [row.orderId, row.code]))

  return rows.map((row) => {
    const request = toApiShippingRequest(row.request)

    return {
      ...request,
      items: request.items.map(item => ({
        ...item,
        productCode: codeByOrderId.get(item.orderId) ?? null
      })),
      buyerEmail: row.buyerEmail,
      buyerName: row.buyerName,
      itemCount: request.items.length
    }
  })
})
