import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../database/schema'
import { notifications } from '../database/schema'
import type { Notification } from '../database/schema'

/**
 * 站內通知。
 *
 * 只有「站內」：訊息寫進 notifications 表，客人打開網站、鈴鐺撈到才看得見。
 * 不寄信、不推播。以後要加推播或 Email，是在「寫入之後」多接一個送出管道，
 * 這張表仍然是唯一的事實來源，不需要改事件這一側。
 *
 * 這個檔案刻意不用 Nitro 的自動匯入（db 由呼叫端傳進來）：
 * 資料庫測試可以直接拿測試庫呼叫，不必起整個伺服器。
 */

export type NotificationDb = PostgresJsDatabase<typeof schema>

export type NotificationKind
  = | 'waitlist_turn' // 候補輪到、可以下單（優先購買窗口）
    | 'waitlist_reserved' // 候補輪到、系統已直接幫你保留
    | 'follow_opened' // 追蹤的作品開賣
    | 'opening_reminder' // 開賣前 30 分鐘提醒
    | 'deposit_confirmed' // 訂金確認
    | 'shipping_created' // 寄貨單送出
    | 'shipping_shipped' // 寄貨單寄出
    | 'shipping_cancelled' // 寄貨單被取消

/** 開賣前多久提醒（分鐘） */
export const REMINDER_LEAD_MINUTES = 30

/** 鈴鐺一次最多撈幾則。再舊的就不顯示了，鈴鐺不是歷史紀錄 */
export const NOTIFICATION_LIST_LIMIT = 30

export interface NewNotification {
  userId: string
  kind: NotificationKind
  title: string
  body?: string
  /** 站內相對路徑；不是 / 開頭的一律丟掉 */
  link?: string
  /** 同一個使用者、同一個事件只會有一則。沒有給就不去重 */
  dedupeKey?: string
  createdAt?: Date
}

/* ------------------------------------------------------------------ */
/*  文案（純函式，沒有資料庫相依）                                      */
/* ------------------------------------------------------------------ */

const taipeiTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Taipei',
  hourCycle: 'h23',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

/** 「12/30 20:00」。一律用台北時間，不論伺服器在哪個時區 */
export function formatTaipeiTime(date: Date): string {
  const parts = Object.fromEntries(taipeiTime.formatToParts(date).map(part => [part.type, part.value]))

  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`
}

/** 商品頁。?p= 讓市集瀏覽器直接停在這一件 */
export function productLink(marketId: string, productId: string): string {
  return `/market/${marketId}?p=${productId}`
}

/** 候補輪到，管理員已開啟優先購買窗口：客人要自己去商品頁預訂 */
export function waitlistTurnNotice(input: {
  userId: string
  entryId: string
  productName: string
  marketId: string
  productId: string
}): NewNotification {
  return {
    userId: input.userId,
    kind: 'waitlist_turn',
    title: '你候補的作品有機會購買了！',
    body: `你候補的「${input.productName}」現在可以預訂，請前往商品頁完成操作。`,
    link: productLink(input.marketId, input.productId),
    dedupeKey: `waitlist-turn:${input.entryId}`
  }
}

/**
 * 候補輪到，而且系統已經直接幫他保留（取消並釋放時的第一順位）。
 * 這時訂單已經存在，所以不是「去預訂」，而是「去付訂金」。
 */
export function waitlistReservedNotice(input: {
  userId: string
  orderId: string
  productName: string
  expiresAt: Date | null
}): NewNotification {
  const deadline = input.expiresAt ? `，請在 ${formatTaipeiTime(input.expiresAt)} 前完成訂金匯款` : '，請盡快完成訂金匯款'

  return {
    userId: input.userId,
    kind: 'waitlist_reserved',
    title: '你候補的作品已為你保留！',
    body: `輪到你了，「${input.productName}」已經保留給你${deadline}。`,
    link: '/me',
    dedupeKey: `waitlist-reserved:${input.orderId}`
  }
}

export function depositConfirmedNotice(input: {
  userId: string
  orderId: string
  productName: string
  /** 這次確認發生的時間；退回再重新確認時，兩次是不同的事件 */
  at: Date
}): NewNotification {
  return {
    userId: input.userId,
    kind: 'deposit_confirmed',
    title: '訂金已確認',
    body: `「${input.productName}」的訂金已入帳。可以填寫寄貨單，安排取貨了。`,
    link: '/me?tab=shipping',
    dedupeKey: `order:${input.orderId}:deposit_confirmed:${input.at.getTime()}`
  }
}

export function shippingNotice(input: {
  userId: string
  requestId: string
  status: 'created' | 'shipped' | 'cancelled'
  itemCount?: number
}): NewNotification {
  const base = { userId: input.userId, link: '/me?tab=shipping' }

  if (input.status === 'created') {
    return {
      ...base,
      kind: 'shipping_created',
      title: '寄貨單已送出',
      body: `我們收到你的寄貨單${input.itemCount ? `（${input.itemCount} 件作品）` : ''}，出貨後會在這裡通知你。`,
      dedupeKey: `shipping:${input.requestId}:created`
    }
  }

  if (input.status === 'shipped') {
    return {
      ...base,
      kind: 'shipping_shipped',
      title: '寄貨單已寄出',
      body: '你的作品已經寄出，請留意 7-ELEVEN 的取貨通知簡訊。',
      dedupeKey: `shipping:${input.requestId}:shipped`
    }
  }

  return {
    ...base,
    kind: 'shipping_cancelled',
    title: '寄貨單已取消',
    body: '這張寄貨單已經取消，作品回到可以安排寄送的清單，可以重新填寫。',
    dedupeKey: `shipping:${input.requestId}:cancelled`
  }
}

/* ------------------------------------------------------------------ */
/*  寫入                                                               */
/* ------------------------------------------------------------------ */

function internalLink(link: string | undefined): string | null {
  // 通知只會導向站內。// 與 /\ 會被瀏覽器當成別的網站，一律不收
  if (!link || !link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\')) {
    return null
  }

  return link
}

/**
 * 寫入通知，回傳實際新增幾則。
 * 同一個使用者 + 同一個 dedupeKey 已經有了就直接略過 —— 重複的事件（重送、
 * 重新整理、兩個分頁同時輪詢）不會變成兩則訊息。
 */
export async function createNotifications(db: NotificationDb, items: NewNotification[]): Promise<number> {
  if (items.length === 0) {
    return 0
  }

  const inserted = await db
    .insert(notifications)
    .values(items.map(item => ({
      userId: item.userId,
      kind: item.kind,
      title: item.title,
      body: item.body ?? null,
      link: internalLink(item.link),
      dedupeKey: item.dedupeKey ?? null,
      ...(item.createdAt ? { createdAt: item.createdAt } : {})
    })))
    .onConflictDoNothing()
    .returning({ id: notifications.id })

  return inserted.length
}

/**
 * 通知是附加的：訂金都確認了，不該因為訊息寫不進去就讓整個操作失敗。
 * 失敗只留在伺服器日誌。
 *
 * 一定要在 transaction「之外」呼叫 —— Postgres 的 transaction 裡只要有一句失敗，
 * 後面全部都會被中止，通知表如果還沒 migrate，連帶把訂單轉換一起打掉。
 */
export async function notifySafely(context: string, action: () => Promise<unknown>): Promise<void> {
  try {
    await action()
  } catch (error) {
    console.error('[notifications] failed to create notification', { context, error })
  }
}

/* ------------------------------------------------------------------ */
/*  追蹤的作品：開賣與開賣前提醒                                        */
/* ------------------------------------------------------------------ */

/**
 * 補上「追蹤的作品開賣」與「開賣前 30 分鐘」兩種通知。
 *
 * 這兩種不是某個人按了什麼按鈕才發生的事件，而是「時間到了」。
 * 沒有排程、也不寄信，所以改成在客人撈通知的時候才對帳：
 * 客人在線上，就把他該收到、還沒收到的補進去；去重鍵保證每件作品每種各一則。
 *
 * 這剛好符合「只在客人開著網站時通知」—— 沒開網站的人，本來就沒有任何管道能通知。
 * 代價是：開賣前提醒只有在那 30 分鐘內打開網站的人才收得到。
 *
 * 共同的篩選條件（兩種都要）：
 * - 追蹤者本人，而且沒有已經買下這件（有任何未取消的訂單就不再提醒）
 * - 作品現在仍然是開放選購 —— 被別人訂走的作品，通知「開賣了」只會讓人白跑
 * - 活動不是草稿
 */
export async function syncFollowNotifications(db: NotificationDb, userId: string, now: Date = new Date()): Promise<void> {
  const at = now.toISOString()

  // 開賣：活動進行中，而且是開賣「之前」就追蹤的（開賣後才追蹤的人沒有等過，不需要被告知）
  await db.execute(sql`
    insert into notifications (user_id, kind, title, body, link, dedupe_key, created_at)
    select f.user_id,
           'follow_opened',
           '你追蹤的作品已經開賣！',
           '「' || p.name || '」現在已開放預訂。',
           '/market/' || m.id || '?p=' || p.id,
           'follow-open:' || p.id,
           m.starts_at
      from product_follows f
      join market_products p on p.id = f.product_id
      join markets m on m.id = p.market_id
     where f.user_id = ${userId}::uuid
       and m.status <> 'draft'
       and m.starts_at <= ${at}::timestamptz
       and m.ends_at > ${at}::timestamptz
       and f.created_at <= m.starts_at
       and p.status = 'available'
       and not exists (
         select 1 from market_orders o
          where o.product_id = p.id and o.user_id = f.user_id and o.status <> 'cancelled'
       )
    on conflict do nothing
  `)

  // 開賣前提醒：只有「開著提醒」的人，而且只在開賣前 30 分鐘內。已經開賣就不再補，提醒沒有意義了
  await db.execute(sql`
    insert into notifications (user_id, kind, title, body, link, dedupe_key, created_at)
    select f.user_id,
           'opening_reminder',
           '你追蹤的作品即將開賣',
           '「' || p.name || '」將於 ' || to_char(m.starts_at at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI') || ' 開放預訂。',
           '/market/' || m.id || '?p=' || p.id,
           'follow-remind:' || p.id,
           m.starts_at - make_interval(mins => ${REMINDER_LEAD_MINUTES})
      from product_follows f
      join market_products p on p.id = f.product_id
      join markets m on m.id = p.market_id
     where f.user_id = ${userId}::uuid
       and f.remind_before_open
       and m.status <> 'draft'
       and ${at}::timestamptz >= m.starts_at - make_interval(mins => ${REMINDER_LEAD_MINUTES})
       and ${at}::timestamptz < m.starts_at
       and p.status = 'available'
       and not exists (
         select 1 from market_orders o
          where o.product_id = p.id and o.user_id = f.user_id and o.status <> 'cancelled'
       )
    on conflict do nothing
  `)
}

/* ------------------------------------------------------------------ */
/*  讀取與已讀                                                         */
/* ------------------------------------------------------------------ */

export interface ApiNotification {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  read: boolean
  createdAt: string
}

export function toApiNotification(row: Notification): ApiNotification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    link: row.link,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString()
  }
}

export async function countUnread(db: NotificationDb, userId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))

  return row?.count ?? 0
}

/** 這個使用者自己的通知，新的在前。userId 永遠由 session 決定，不接受客戶端指定 */
export async function listNotifications(db: NotificationDb, userId: string, limit: number = NOTIFICATION_LIST_LIMIT) {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit)

  return {
    items: rows.map(toApiNotification),
    unreadCount: await countUnread(db, userId)
  }
}

/**
 * 標已讀。ids 沒給就是全部。
 * where 一律帶 userId：就算客戶端送來別人的通知 id，也只會對自己的列生效（變成 0 筆）。
 */
export async function markNotificationsRead(db: NotificationDb, userId: string, ids?: string[]): Promise<number> {
  const conditions = [eq(notifications.userId, userId), isNull(notifications.readAt)]

  if (ids) {
    if (ids.length === 0) {
      return 0
    }

    conditions.push(inArray(notifications.id, ids))
  }

  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(...conditions))
    .returning({ id: notifications.id })

  return updated.length
}
