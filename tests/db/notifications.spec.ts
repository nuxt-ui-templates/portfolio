import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import * as schema from '../../server/database/schema'
import {
  marketOrders,
  marketProducts,
  markets,
  notifications,
  productFollows,
  users,
  waitlistEntries
} from '../../server/database/schema'
import { promoteFirstWaitlistEntry } from '../../server/utils/marketOrders'
import {
  countUnread,
  createNotifications,
  depositConfirmedNotice,
  listNotifications,
  markNotificationsRead,
  shippingNotice,
  syncFollowNotifications,
  waitlistReservedNotice,
  waitlistTurnNotice
} from '../../server/utils/notifications'

/**
 * 站內通知的資料庫保證。
 *
 * 通知的對錯有一半在 SQL 裡（誰該收到、收幾次、誰看得到），
 * 所以這裡直接對真的 Postgres 驗，而不是 mock。
 *
 * 執行方式：
 *   DATABASE_URL_TEST=postgres://... pnpm run test:db
 */
const CONNECTION = process.env.DATABASE_URL_TEST

const MARKET_TITLES = ['通知測試場（進行中）', '通知測試場（即將開賣）']

const MINUTE = 60_000
const HOUR = 60 * MINUTE

describe.skipIf(!CONNECTION)('站內通知', () => {
  let client: postgres.Sql
  let db: ReturnType<typeof drizzle<typeof schema>>

  const ids = {
    alice: '',
    bob: '',
    carol: '',
    liveMarket: '',
    soonMarket: '',
    /** 進行中活動的兩件作品 */
    live: [] as string[],
    /** 即將開賣活動的兩件作品 */
    soon: [] as string[]
  }

  beforeAll(async () => {
    client = postgres(CONNECTION!, { max: 5, prepare: false })
    db = drizzle(client, { schema })

    await migrate(db, { migrationsFolder: './server/database/migrations' })

    const people = await db
      .insert(users)
      .values([
        { email: 'notify-alice@test.local', name: 'Alice' },
        { email: 'notify-bob@test.local', name: 'Bob' },
        { email: 'notify-carol@test.local', name: 'Carol' }
      ])
      .onConflictDoUpdate({ target: users.email, set: { updatedAt: new Date() } })
      .returning()

    const byEmail = Object.fromEntries(people.map(person => [person.email, person.id]))
    ids.alice = byEmail['notify-alice@test.local']!
    ids.bob = byEmail['notify-bob@test.local']!
    ids.carol = byEmail['notify-carol@test.local']!

    // 兩場活動的開賣時間都在 beforeEach 重設；這裡只要建出來
    const [live, soon] = await db
      .insert(markets)
      .values([
        { title: MARKET_TITLES[0]!, startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() + 24 * HOUR), status: 'live' },
        { title: MARKET_TITLES[1]!, startsAt: new Date(Date.now() + 2 * HOUR), endsAt: new Date(Date.now() + 48 * HOUR), status: 'upcoming' }
      ])
      .returning()

    ids.liveMarket = live!.id
    ids.soonMarket = soon!.id

    const liveProducts = await db
      .insert(marketProducts)
      .values([
        { marketId: ids.liveMarket, name: '進行中茶杯', priceCents: 160000, depositCents: 50000 },
        { marketId: ids.liveMarket, name: '進行中花器', priceCents: 240000, depositCents: 80000 }
      ])
      .returning()

    const soonProducts = await db
      .insert(marketProducts)
      .values([
        { marketId: ids.soonMarket, name: '預告茶碗', priceCents: 120000, depositCents: 40000 },
        { marketId: ids.soonMarket, name: '預告湯匙', priceCents: 30000, depositCents: 10000 }
      ])
      .returning()

    ids.live = liveProducts.map(product => product.id)
    ids.soon = soonProducts.map(product => product.id)
  })

  const everyone = () => [ids.alice, ids.bob, ids.carol]
  const everyProduct = () => [...ids.live, ...ids.soon]

  afterAll(async () => {
    // market_orders 對使用者／活動／商品都是 restrict，要先刪；通知與追蹤、候補跟著使用者 cascade
    await db.delete(marketOrders).where(inArray(marketOrders.userId, everyone()))
    await db.delete(markets).where(inArray(markets.title, MARKET_TITLES))
    await db.delete(users).where(inArray(users.id, everyone()))
    await client.end()
  })

  beforeEach(async () => {
    await db.delete(notifications).where(inArray(notifications.userId, everyone()))
    await db.delete(productFollows).where(inArray(productFollows.userId, everyone()))
    await db.delete(waitlistEntries).where(inArray(waitlistEntries.userId, everyone()))
    await db.delete(marketOrders).where(inArray(marketOrders.userId, everyone()))
    await db.update(marketProducts).set({ status: 'available' }).where(inArray(marketProducts.id, everyProduct()))

    // 進行中：兩小時前開賣；即將開賣：兩小時後開賣
    await db.update(markets).set({ startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() + 24 * HOUR), status: 'live' }).where(eq(markets.id, ids.liveMarket))
    await db.update(markets).set({ startsAt: new Date(Date.now() + 2 * HOUR), endsAt: new Date(Date.now() + 48 * HOUR), status: 'upcoming' }).where(eq(markets.id, ids.soonMarket))
  })

  async function follow(userId: string, productId: string, options: { remind?: boolean, at?: Date } = {}) {
    await db.insert(productFollows).values({
      userId,
      productId,
      remindBeforeOpen: options.remind ?? false,
      ...(options.at ? { createdAt: options.at } : {})
    })
  }

  /** 追蹤要發生在「開賣之前」才算數，所以測試裡把追蹤時間設成開賣前 */
  const beforeOpening = () => new Date(Date.now() - 5 * HOUR)

  async function createOrder(userId: string, productIndex: number, status: 'pending_deposit' | 'cancelled' = 'pending_deposit') {
    const [product] = await db.select().from(marketProducts).where(eq(marketProducts.id, ids.live[productIndex]!)).limit(1)

    const [order] = await db
      .insert(marketOrders)
      .values({
        userId,
        marketId: ids.liveMarket,
        productId: product!.id,
        amountCents: product!.priceCents,
        depositCents: product!.depositCents,
        productNameSnapshot: product!.name,
        status
      })
      .returning()

    return order!
  }

  async function titlesFor(userId: string) {
    const { items } = await listNotifications(db, userId)

    return items.map(item => item.kind)
  }

  /* ---------------------------------------------------------------- */

  describe('追蹤的作品開賣', () => {
    it('開賣前就追蹤的人，會收到「你追蹤的作品已經開賣！」，內容與連結指向那件作品', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)

      const { items, unreadCount } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(1)
      expect(unreadCount).toBe(1)
      expect(items[0]).toMatchObject({
        kind: 'follow_opened',
        title: '你追蹤的作品已經開賣！',
        body: '「進行中茶杯」現在已開放預訂。',
        link: `/market/${ids.liveMarket}?p=${ids.live[0]}`,
        read: false
      })
    })

    it('只通知「追蹤這件作品」的人，沒追蹤的人不會收到', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)
      await syncFollowNotifications(db, ids.bob)

      expect(await titlesFor(ids.alice)).toEqual(['follow_opened'])
      expect(await titlesFor(ids.bob)).toEqual([])
    })

    it('追蹤的是別件作品，不會因為這件開賣而收到通知', async () => {
      await follow(ids.alice, ids.live[1]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)

      const { items } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(1)
      expect(items[0]!.body).toContain('進行中花器')
    })

    it('活動還沒開賣時不會有「已經開賣」', async () => {
      await follow(ids.alice, ids.soon[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('開賣之後才追蹤的人沒有等過，不需要被告知「已經開賣」', async () => {
      await follow(ids.alice, ids.live[0]!) // 追蹤時間 = 現在，晚於開賣時間

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('作品已被別人訂走（不是開放預訂）時不通知，免得讓人白跑一趟', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })
      await db.update(marketProducts).set({ status: 'reserved' }).where(eq(marketProducts.id, ids.live[0]!))

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('草稿（未上架）的活動不會通知', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })
      await db.update(markets).set({ status: 'draft' }).where(eq(markets.id, ids.liveMarket))

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })
  })

  describe('已經買了就不再提醒', () => {
    it('自己已經訂下這件作品，不會再收到「已經開賣」', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })
      await createOrder(ids.alice, 0)
      // 就算商品被改回開放（例如資料不一致），有效訂單仍然擋得住
      await db.update(marketProducts).set({ status: 'available' }).where(eq(marketProducts.id, ids.live[0]!))

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('自己已經訂下這件作品，不會再收到開賣前提醒', async () => {
      await db.update(markets).set({ startsAt: new Date(Date.now() + 20 * MINUTE) }).where(eq(markets.id, ids.soonMarket))
      await follow(ids.alice, ids.soon[0]!, { remind: true })

      const [product] = await db.select().from(marketProducts).where(eq(marketProducts.id, ids.soon[0]!)).limit(1)

      await db.insert(marketOrders).values({
        userId: ids.alice,
        marketId: ids.soonMarket,
        productId: product!.id,
        amountCents: product!.priceCents,
        depositCents: product!.depositCents,
        productNameSnapshot: product!.name
      })

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('訂單已取消就算沒買：仍然會收到通知', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })
      await createOrder(ids.alice, 0, 'cancelled')

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual(['follow_opened'])
    })
  })

  describe('開賣前 30 分鐘提醒', () => {
    const remindWindow = async (minutesBeforeOpening: number) =>
      db.update(markets).set({ startsAt: new Date(Date.now() + minutesBeforeOpening * MINUTE) }).where(eq(markets.id, ids.soonMarket))

    it('有開啟提醒、而且已進入開賣前 30 分鐘，會收到提醒', async () => {
      await remindWindow(20)
      await follow(ids.alice, ids.soon[0]!, { remind: true })

      await syncFollowNotifications(db, ids.alice)

      const { items } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({
        kind: 'opening_reminder',
        title: '你追蹤的作品即將開賣',
        link: `/market/${ids.soonMarket}?p=${ids.soon[0]}`
      })
      expect(items[0]!.body).toContain('預告茶碗')
    })

    it('還沒進入 30 分鐘內（還有兩小時）不提醒', async () => {
      await remindWindow(120)
      await follow(ids.alice, ids.soon[0]!, { remind: true })

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('沒有開啟提醒（只是追蹤）就不提醒 —— 追蹤只是書籤', async () => {
      await remindWindow(20)
      await follow(ids.alice, ids.soon[0]!, { remind: false })

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('已經開賣就不再補發提醒（提醒的時機已過）', async () => {
      await follow(ids.alice, ids.live[0]!, { remind: true, at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).not.toContain('opening_reminder')
    })

    it('只提醒開啟提醒的那位，同樣追蹤但沒開提醒的人不會收到', async () => {
      await remindWindow(20)
      await follow(ids.alice, ids.soon[0]!, { remind: true })
      await follow(ids.bob, ids.soon[0]!, { remind: false })

      await syncFollowNotifications(db, ids.alice)
      await syncFollowNotifications(db, ids.bob)

      expect(await titlesFor(ids.alice)).toEqual(['opening_reminder'])
      expect(await titlesFor(ids.bob)).toEqual([])
    })
  })

  describe('候補輪到', () => {
    async function joinWaitlist(userId: string, productId: string, minutesAgo: number) {
      const [entry] = await db
        .insert(waitlistEntries)
        .values({ userId, productId, createdAt: new Date(Date.now() - minutesAgo * MINUTE) })
        .returning()

      return entry!
    }

    it('釋出名額時，只有「第一順位」被輪到並收到通知，後面的人不會', async () => {
      const first = await joinWaitlist(ids.alice, ids.live[0]!, 30)
      await joinWaitlist(ids.bob, ids.live[0]!, 10)

      const [market] = await db.select().from(markets).where(eq(markets.id, ids.liveMarket)).limit(1)
      const [product] = await db.select().from(marketProducts).where(eq(marketProducts.id, ids.live[0]!)).limit(1)

      const promoted = await promoteFirstWaitlistEntry(db, { market: market!, product: product! })

      expect(promoted?.userId).toBe(ids.alice)

      // 伺服器的作法：只對「真的被輪到」的人寫通知
      await createNotifications(db, [
        waitlistReservedNotice({
          userId: promoted!.userId,
          orderId: promoted!.order.id,
          productName: promoted!.order.productNameSnapshot,
          expiresAt: promoted!.order.expiresAt
        })
      ])

      const alice = await listNotifications(db, ids.alice)

      expect(alice.items).toHaveLength(1)
      expect(alice.items[0]).toMatchObject({ kind: 'waitlist_reserved', link: '/me' })
      expect(alice.items[0]!.title).toBe('你候補的作品已為你保留！')
      expect(first.id).toBeTruthy()

      expect(await titlesFor(ids.bob)).toEqual([])
    })

    it('通知窗口（notify）：只通知被選中的前 N 位，內容是「有機會購買了」並導向商品頁', async () => {
      const first = await joinWaitlist(ids.alice, ids.live[0]!, 30)
      await joinWaitlist(ids.bob, ids.live[0]!, 10)

      await createNotifications(db, [
        waitlistTurnNotice({
          userId: ids.alice,
          entryId: first.id,
          productName: '進行中茶杯',
          marketId: ids.liveMarket,
          productId: ids.live[0]!
        })
      ])

      const alice = await listNotifications(db, ids.alice)

      expect(alice.items[0]).toMatchObject({
        kind: 'waitlist_turn',
        title: '你候補的作品有機會購買了！',
        body: '你候補的「進行中茶杯」現在可以預訂，請前往商品頁完成操作。',
        link: `/market/${ids.liveMarket}?p=${ids.live[0]}`
      })

      expect(await titlesFor(ids.bob)).toEqual([])
    })

    it('同一筆候補被通知兩次（重送）只會留下一則', async () => {
      const entry = await joinWaitlist(ids.alice, ids.live[0]!, 30)

      const notice = waitlistTurnNotice({
        userId: ids.alice,
        entryId: entry.id,
        productName: '進行中茶杯',
        marketId: ids.liveMarket,
        productId: ids.live[0]!
      })

      expect(await createNotifications(db, [notice])).toBe(1)
      expect(await createNotifications(db, [notice])).toBe(0)

      expect((await listNotifications(db, ids.alice)).items).toHaveLength(1)
    })
  })

  describe('訂金確認與寄貨單', () => {
    it('訂金確認：通知可以進行下一步（填寫寄貨單）', async () => {
      const order = await createOrder(ids.alice, 0)

      await createNotifications(db, [
        depositConfirmedNotice({ userId: ids.alice, orderId: order.id, productName: order.productNameSnapshot, at: new Date() })
      ])

      const { items } = await listNotifications(db, ids.alice)

      expect(items[0]).toMatchObject({ kind: 'deposit_confirmed', title: '訂金已確認', link: '/me?tab=shipping' })
      expect(items[0]!.body).toContain('進行中茶杯')
    })

    it('寄貨單建立：通知相關狀態；同一張單的「建立」只通知一次', async () => {
      const requestId = crypto.randomUUID()
      const notice = shippingNotice({ userId: ids.alice, requestId, status: 'created', itemCount: 2 })

      await createNotifications(db, [notice])
      await createNotifications(db, [notice])

      const { items } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({ kind: 'shipping_created', title: '寄貨單已送出', link: '/me?tab=shipping' })
      expect(items[0]!.body).toContain('2 件')
    })

    it('同一張寄貨單的不同狀態（送出、寄出）是不同事件，各一則', async () => {
      const requestId = crypto.randomUUID()

      await createNotifications(db, [
        shippingNotice({ userId: ids.alice, requestId, status: 'created' }),
        shippingNotice({ userId: ids.alice, requestId, status: 'shipped' })
      ])

      expect(await titlesFor(ids.alice)).toHaveLength(2)
    })

    it('訂金被退回後再次確認是新的事件，會再通知一次', async () => {
      const order = await createOrder(ids.alice, 0)
      const first = new Date(Date.now() - HOUR)
      const second = new Date()

      await createNotifications(db, [depositConfirmedNotice({ userId: ids.alice, orderId: order.id, productName: 'x', at: first })])
      await createNotifications(db, [depositConfirmedNotice({ userId: ids.alice, orderId: order.id, productName: 'x', at: second })])
      // 同一個時間點重送則不會多一則
      await createNotifications(db, [depositConfirmedNotice({ userId: ids.alice, orderId: order.id, productName: 'x', at: second })])

      expect(await titlesFor(ids.alice)).toHaveLength(2)
    })
  })

  describe('重複事件不會重複通知', () => {
    it('反覆對帳（鈴鐺每 30 秒輪詢一次）只會有一則「已經開賣」', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)
      await syncFollowNotifications(db, ids.alice)
      await syncFollowNotifications(db, ids.alice)

      expect(await titlesFor(ids.alice)).toEqual(['follow_opened'])
    })

    it('兩個分頁同時輪詢（併發）也只會有一則', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await Promise.all(Array.from({ length: 6 }, () => syncFollowNotifications(db, ids.alice)))

      expect(await titlesFor(ids.alice)).toEqual(['follow_opened'])
    })

    it('標成已讀之後再對帳，不會把同一則又變成未讀、也不會再多一則', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)
      await markNotificationsRead(db, ids.alice)
      await syncFollowNotifications(db, ids.alice)

      const { items, unreadCount } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(1)
      expect(unreadCount).toBe(0)
    })

    it('沒有 dedupeKey 的訊息彼此不互相去重', async () => {
      const bare = { userId: ids.alice, kind: 'deposit_confirmed' as const, title: '一般訊息' }

      await createNotifications(db, [bare, bare])

      expect((await listNotifications(db, ids.alice)).items).toHaveLength(2)
    })
  })

  describe('已讀與未讀數', () => {
    async function seed(count: number) {
      await createNotifications(db, Array.from({ length: count }, (_, index) => ({
        userId: ids.alice,
        kind: 'deposit_confirmed' as const,
        title: `第 ${index + 1} 則`,
        dedupeKey: `seed:${index}`,
        createdAt: new Date(Date.now() - index * MINUTE)
      })))

      return (await listNotifications(db, ids.alice)).items
    }

    it('標一則已讀，未讀數少一', async () => {
      const items = await seed(3)

      expect(await countUnread(db, ids.alice)).toBe(3)

      await markNotificationsRead(db, ids.alice, [items[0]!.id])

      const after = await listNotifications(db, ids.alice)

      expect(after.unreadCount).toBe(2)
      expect(after.items.find(item => item.id === items[0]!.id)?.read).toBe(true)
    })

    it('全部標為已讀，未讀數歸零', async () => {
      await seed(4)

      expect(await markNotificationsRead(db, ids.alice)).toBe(4)
      expect(await countUnread(db, ids.alice)).toBe(0)
    })

    it('重複標同一則不會把未讀數算錯，回傳的更新筆數也是 0', async () => {
      const items = await seed(2)

      await markNotificationsRead(db, ids.alice, [items[0]!.id])

      expect(await markNotificationsRead(db, ids.alice, [items[0]!.id])).toBe(0)
      expect(await countUnread(db, ids.alice)).toBe(1)
    })

    it('傳空的 id 清單不會被當成「全部」', async () => {
      await seed(2)

      expect(await markNotificationsRead(db, ids.alice, [])).toBe(0)
      expect(await countUnread(db, ids.alice)).toBe(2)
    })

    it('新的在前，最多回傳 30 則，未讀數仍然是真實總數', async () => {
      await seed(35)

      const { items, unreadCount } = await listNotifications(db, ids.alice)

      expect(items).toHaveLength(30)
      expect(unreadCount).toBe(35)
      expect(items[0]!.title).toBe('第 1 則')
    })
  })

  describe('權限隔離', () => {
    it('只看得到自己的通知', async () => {
      await createNotifications(db, [
        { userId: ids.alice, kind: 'deposit_confirmed', title: 'Alice 的訊息', dedupeKey: 'a' },
        { userId: ids.bob, kind: 'deposit_confirmed', title: 'Bob 的訊息', dedupeKey: 'b' }
      ])

      const alice = await listNotifications(db, ids.alice)
      const bob = await listNotifications(db, ids.bob)

      expect(alice.items.map(item => item.title)).toEqual(['Alice 的訊息'])
      expect(bob.items.map(item => item.title)).toEqual(['Bob 的訊息'])
      expect(alice.unreadCount).toBe(1)
      expect(bob.unreadCount).toBe(1)
    })

    it('拿別人的通知 id 來標已讀：沒有任何效果，對方的仍然是未讀', async () => {
      await createNotifications(db, [{ userId: ids.bob, kind: 'deposit_confirmed', title: 'Bob 的訊息', dedupeKey: 'b' }])

      const [bobsRow] = (await listNotifications(db, ids.bob)).items

      expect(await markNotificationsRead(db, ids.alice, [bobsRow!.id])).toBe(0)

      const bob = await listNotifications(db, ids.bob)

      expect(bob.unreadCount).toBe(1)
      expect(bob.items[0]!.read).toBe(false)
    })

    it('全部標為已讀只會動到自己的', async () => {
      await createNotifications(db, [
        { userId: ids.alice, kind: 'deposit_confirmed', title: 'A', dedupeKey: 'a' },
        { userId: ids.bob, kind: 'deposit_confirmed', title: 'B', dedupeKey: 'b' }
      ])

      await markNotificationsRead(db, ids.alice)

      expect(await countUnread(db, ids.alice)).toBe(0)
      expect(await countUnread(db, ids.bob)).toBe(1)
    })

    it('對帳只替「自己」補通知：別人追蹤的作品，不會因為我撈通知而替他產生', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.bob)

      expect(await titlesFor(ids.alice)).toEqual([])
    })

    it('同樣的事件對兩個人各自獨立：dedupeKey 只在「同一個使用者」內去重', async () => {
      await follow(ids.alice, ids.live[0]!, { at: beforeOpening() })
      await follow(ids.bob, ids.live[0]!, { at: beforeOpening() })

      await syncFollowNotifications(db, ids.alice)
      await syncFollowNotifications(db, ids.bob)

      expect(await titlesFor(ids.alice)).toEqual(['follow_opened'])
      expect(await titlesFor(ids.bob)).toEqual(['follow_opened'])
    })
  })

  describe('連結只能是站內路徑', () => {
    it.each([
      ['https://evil.example/phish'],
      ['//evil.example/phish'],
      ['javascript:alert(1)'],
      ['/\\evil.example']
    ])('%s 不會被存進去', async (link) => {
      await createNotifications(db, [{ userId: ids.alice, kind: 'deposit_confirmed', title: 'x', link }])

      const { items } = await listNotifications(db, ids.alice)

      expect(items[0]!.link).toBeNull()
    })

    it('站內路徑原樣保留', async () => {
      await createNotifications(db, [{ userId: ids.alice, kind: 'deposit_confirmed', title: 'x', link: '/me?tab=shipping' }])

      expect((await listNotifications(db, ids.alice)).items[0]!.link).toBe('/me?tab=shipping')
    })
  })
})
