import { and, eq } from 'drizzle-orm'
import { marketProducts, markets, productFollows } from '../../../database/schema'

interface ReminderBody {
  productId?: string
  remind?: boolean
}

/**
 * 開賣前 30 分鐘提醒的開關。
 *
 * 提醒綁在追蹤上（同一列的 remind_before_open），所以開啟時會順便把作品加進追蹤；
 * 取消追蹤時整列刪掉，提醒也一起消失，不會留下「沒追蹤卻還在提醒」的狀態。
 * 只有活動還沒開賣才有意義，開賣後不再接受。
 */
export default defineEventHandler(async (event) => {
  const user = await requireDbUser(event)
  const body = await readBody<ReminderBody>(event)
  const productId = requireUuid(body?.productId, 'product id')

  if (typeof body?.remind !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'remind must be a boolean' })
  }

  const db = useDb()

  const [row] = await db
    .select({ startsAt: markets.startsAt, marketStatus: markets.status })
    .from(marketProducts)
    .innerJoin(markets, eq(marketProducts.marketId, markets.id))
    .where(eq(marketProducts.id, productId))
    .limit(1)

  if (!row || row.marketStatus === 'draft') {
    throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  }

  if (body.remind && row.startsAt.getTime() <= Date.now()) {
    throw createError({ statusCode: 409, statusMessage: '這個市集已經開賣了，不需要開賣提醒' })
  }

  if (body.remind) {
    await db
      .insert(productFollows)
      .values({ userId: user.id, productId, remindBeforeOpen: true })
      .onConflictDoUpdate({
        target: [productFollows.userId, productFollows.productId],
        set: { remindBeforeOpen: true }
      })
  } else {
    await db
      .update(productFollows)
      .set({ remindBeforeOpen: false })
      .where(and(eq(productFollows.userId, user.id), eq(productFollows.productId, productId)))
  }

  return { success: true, productId, following: body.remind ? true : undefined, remindBeforeOpen: body.remind }
})
