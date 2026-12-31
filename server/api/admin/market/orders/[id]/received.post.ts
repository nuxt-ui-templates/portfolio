import { and, eq } from 'drizzle-orm'
import { marketOrders, shippingRequests } from '../../../../../database/schema'
// 同 shipping：明確匯入，不依賴 Nitro 自動匯入
import { SHIPPABLE_ORDER_STATUSES, summarizeShipment } from '../../../../../utils/shipping'

interface ReceivedBody {
  received?: number
  note?: string
}

/**
 * 調整一筆訂單的「實際已收金額」。
 *
 * 只改已收金額，作品售價與訂金快照保持原樣，之後查帳看得出原價與實收。
 * 訂單已在待出貨的寄貨單上時，同一個 transaction 裡重算代收金額；
 * 已寄出的不能改 —— 包裹上的代收金額已經定了。
 */
export default defineEventHandler(async (event) => {
  const admin = await requireAdminUser(event)
  const orderId = requireUuid(getRouterParam(event, 'id'), 'order id')
  const body = await readBody<ReceivedBody>(event)

  const received = body?.received
  if (typeof received !== 'number' || !Number.isInteger(received) || received < 0) {
    throw createError({ statusCode: 400, statusMessage: '已收金額請填 0 以上的整數' })
  }

  const receivedCents = received * 100
  const note = String(body?.note ?? '').trim().slice(0, 500) || null
  const db = useDb()
  const now = new Date()

  const previous = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(marketOrders)
      .where(eq(marketOrders.id, orderId))
      .for('update')

    if (!order) {
      throw createError({ statusCode: 404, statusMessage: 'Order not found' })
    }

    if (!SHIPPABLE_ORDER_STATUSES.includes(order.status)) {
      throw createError({ statusCode: 409, statusMessage: '請先確認訂金入帳，再調整已收金額' })
    }

    if (receivedCents > order.amountCents) {
      throw createError({ statusCode: 400, statusMessage: '已收金額超過作品金額；合併匯款請分別填到各筆訂單' })
    }

    const [shipment] = order.shippingRequestId
      ? await tx
          .select()
          .from(shippingRequests)
          .where(eq(shippingRequests.id, order.shippingRequestId))
          .for('update')
      : []

    if (shipment?.status === 'shipped') {
      throw createError({ statusCode: 409, statusMessage: '這筆訂單已經寄出，不能再調整已收金額' })
    }

    await tx
      .update(marketOrders)
      .set({ receivedCents, receivedNote: note, updatedAt: now })
      .where(eq(marketOrders.id, orderId))

    if (shipment?.status === 'pending') {
      const orders = await tx
        .select()
        .from(marketOrders)
        .where(eq(marketOrders.shippingRequestId, shipment.id))

      // 保留寄貨單上原本的品項順序與運費，只有金額跟著已收金額變
      const position = new Map(shipment.items.map((item, index) => [item.orderId, index]))
      orders.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))

      const summary = summarizeShipment(orders, shipment.shippingCents)

      await tx
        .update(shippingRequests)
        .set({
          depositPaidCents: summary.depositPaidCents,
          codCents: summary.codCents,
          items: summary.items,
          updatedAt: now
        })
        .where(and(eq(shippingRequests.id, shipment.id), eq(shippingRequests.status, 'pending')))
    }

    return order.receivedCents
  })

  await writeAuditLog({
    actorId: admin.id,
    action: 'order.set_received',
    entityType: 'order',
    entityId: orderId,
    previousValue: { receivedCents: previous },
    newValue: { receivedCents, note }
  })

  return { success: true }
})
