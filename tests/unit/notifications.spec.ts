import { describe, expect, it } from 'vitest'
import {
  formatRelativeTime,
  notificationMeta,
  pickFreshUnread,
  safeInternalLink
} from '../../app/utils/notifications'
import type { AppNotification } from '../../app/utils/notifications'
import {
  depositConfirmedNotice,
  formatTaipeiTime,
  productLink,
  shippingNotice,
  waitlistReservedNotice,
  waitlistTurnNotice
} from '../../server/utils/notifications'

const NOW = new Date('2026-12-16T10:00:00.000Z').getTime()
const ago = (ms: number) => new Date(NOW - ms).toISOString()

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

function item(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return { id, kind: 'follow_opened', title: id, body: null, link: null, read: false, createdAt: ago(0), ...overrides }
}

describe('formatRelativeTime', () => {
  it.each([
    [0, '剛剛'],
    [30_000, '剛剛'],
    [5 * MINUTE, '5 分鐘前'],
    [59 * MINUTE, '59 分鐘前'],
    [HOUR, '1 小時前'],
    [23 * HOUR, '23 小時前'],
    [DAY, '昨天'],
    [47 * HOUR, '昨天'],
    [3 * DAY, '3 天前']
  ])('%i ms 前 → %s', (elapsed, expected) => {
    expect(formatRelativeTime(ago(elapsed), NOW)).toBe(expected)
  })

  it('一週以上改顯示日期，不再用「N 天前」', () => {
    expect(formatRelativeTime(new Date(2026, 10, 3, 12).toISOString(), new Date(2026, 11, 16).getTime())).toBe('11/3')
  })

  it('時間在未來（裝置時鐘比伺服器慢）時不會出現負數，顯示「剛剛」', () => {
    expect(formatRelativeTime(ago(-10 * MINUTE), NOW)).toBe('剛剛')
  })

  it('壞掉的日期回空字串，不顯示 Invalid Date', () => {
    expect(formatRelativeTime('not-a-date', NOW)).toBe('')
  })
})

describe('notificationMeta', () => {
  it('每一種事件都有類型標籤與按鈕文字', () => {
    expect(notificationMeta('waitlist_turn')).toMatchObject({ label: '候補', cta: '立即前往預訂' })
    expect(notificationMeta('follow_opened')).toMatchObject({ label: '追蹤', cta: '查看作品' })
    expect(notificationMeta('opening_reminder')).toMatchObject({ label: '追蹤', cta: '查看作品' })
    expect(notificationMeta('deposit_confirmed').label).toBe('訂單')
    expect(notificationMeta('shipping_created').label).toBe('寄貨')
  })

  it('不認得的種類（伺服器比前台新）退回通用樣式，不會讓面板壞掉', () => {
    expect(notificationMeta('some_future_kind')).toMatchObject({ label: '通知', cta: '前往查看' })
  })
})

describe('pickFreshUnread（決定哪些要跳 Toast）', () => {
  it('只挑「沒看過、而且未讀」的', () => {
    const items = [item('a'), item('b'), item('c', { read: true }), item('d')]

    expect(pickFreshUnread(items, new Set(['a'])).map(entry => entry.id)).toEqual(['b', 'd'])
  })

  it('同一批資料再來一次，不會重複跳', () => {
    const items = [item('a'), item('b')]
    const seen = new Set<string>()

    expect(pickFreshUnread(items, seen)).toHaveLength(2)

    for (const entry of items) {
      seen.add(entry.id)
    }

    expect(pickFreshUnread(items, seen)).toHaveLength(0)
  })

  it('已讀的不跳（在別台裝置看過了）', () => {
    expect(pickFreshUnread([item('a', { read: true })], new Set())).toHaveLength(0)
  })
})

describe('safeInternalLink', () => {
  it.each([
    ['/market/abc?p=1', '/market/abc?p=1'],
    ['/me?tab=shipping', '/me?tab=shipping']
  ])('站內路徑 %s 原樣通過', (input, expected) => {
    expect(safeInternalLink(input)).toBe(expected)
  })

  it.each([
    ['https://evil.example'],
    ['//evil.example'],
    ['/\\evil.example'],
    ['javascript:alert(1)'],
    ['market/abc'],
    [''],
    [null],
    [undefined]
  ])('%s 一律不導向', (input) => {
    expect(safeInternalLink(input as string | null | undefined)).toBeNull()
  })
})

describe('伺服器端通知文案', () => {
  it('台北時間：不論伺服器在哪個時區都顯示 UTC+8', () => {
    expect(formatTaipeiTime(new Date('2026-12-30T12:00:00.000Z'))).toBe('12/30 20:00')
    expect(formatTaipeiTime(new Date('2026-12-30T17:30:00.000Z'))).toBe('12/31 01:30')
  })

  it('商品連結帶 ?p=，市集瀏覽器會直接停在那一件', () => {
    expect(productLink('m1', 'p1')).toBe('/market/m1?p=p1')
  })

  it('候補輪到（優先購買窗口）：標題與內容照規格，連到商品頁', () => {
    const notice = waitlistTurnNotice({ userId: 'u', entryId: 'e1', productName: '手捏湯碗', marketId: 'm1', productId: 'p1' })

    expect(notice).toMatchObject({
      userId: 'u',
      kind: 'waitlist_turn',
      title: '你候補的作品有機會購買了！',
      body: '你候補的「手捏湯碗」現在可以預訂，請前往商品頁完成操作。',
      link: '/market/m1?p=p1',
      dedupeKey: 'waitlist-turn:e1'
    })
  })

  it('候補輪到（系統已保留）：說明付款期限，連到我的訂單', () => {
    const notice = waitlistReservedNotice({ userId: 'u', orderId: 'o1', productName: '手捏湯碗', expiresAt: new Date('2026-12-30T12:00:00.000Z') })

    expect(notice.kind).toBe('waitlist_reserved')
    expect(notice.body).toContain('「手捏湯碗」已經保留給你')
    expect(notice.body).toContain('12/30 20:00')
    expect(notice.link).toBe('/me')
    expect(notice.dedupeKey).toBe('waitlist-reserved:o1')
  })

  it('候補輪到（系統已保留）：沒有期限時不會寫出 "null"', () => {
    const notice = waitlistReservedNotice({ userId: 'u', orderId: 'o1', productName: '碗', expiresAt: null })

    expect(notice.body).not.toContain('null')
    expect(notice.body).toContain('盡快完成訂金匯款')
  })

  it('訂金確認：引導去填寫寄貨單；事件識別含確認時間，退回後再確認算新事件', () => {
    const at = new Date('2026-12-16T10:00:00.000Z')
    const first = depositConfirmedNotice({ userId: 'u', orderId: 'o1', productName: '碗', at })
    const again = depositConfirmedNotice({ userId: 'u', orderId: 'o1', productName: '碗', at: new Date(at.getTime() + 1000) })

    expect(first.link).toBe('/me?tab=shipping')
    expect(first.dedupeKey).not.toBe(again.dedupeKey)
  })

  it('寄貨單：建立、寄出、取消各有自己的事件識別', () => {
    const keys = (['created', 'shipped', 'cancelled'] as const)
      .map(status => shippingNotice({ userId: 'u', requestId: 'r1', status }).dedupeKey)

    expect(new Set(keys).size).toBe(3)
  })
})
