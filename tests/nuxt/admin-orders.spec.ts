// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import AdminOrdersPage from '../../app/pages/admin/market/orders.vue'

/**
 * 後台訂單管理。
 *
 * 三件事要鎖住：
 * 1. 「已確認訂金」與「已確認訂金而且寄出了」在畫面上必須分得出來
 * 2. 批次動作只在選取的訂單狀態一致時出現，不做靜默略過
 * 3. 按完動作只更新那一列，不整頁重抓
 */

const ORDER_A = '11111111-1111-4111-8111-111111111111'
const ORDER_B = '22222222-2222-4222-8222-222222222222'

function makeOrder(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    marketId: '33333333-3333-4333-8333-333333333333',
    marketTitle: '清嶼冬季線上',
    productId: 'product-' + id,
    productName: '森野 0' + id.slice(0, 1),
    productImage: null,
    productCode: null,
    productStatus: 'reserved',
    amount: 890,
    deposit: 600,
    received: 600,
    receivedAdjusted: false,
    receivedNote: null,
    status: 'deposit_confirmed',
    statusLabel: '已確認訂金',
    expiresAt: null,
    createdAt: '2026-11-27T10:00:00.000Z',
    overdue: false,
    buyerEmail: 'buyer@test.local',
    buyerName: '買家',
    payment: null,
    shipping: null,
    ...overrides
  }
}

let orders: ReturnType<typeof makeOrder>[] = []
let listCalls = 0
let transitionBody: Record<string, unknown> | null = null

registerEndpoint('/api/admin/market/orders', () => {
  listCalls += 1

  return orders
})

registerEndpoint(`/api/admin/market/orders/${ORDER_A}/transition`, async (event) => {
  transitionBody = await readBody(event)

  return {
    success: true,
    status: 'completed',
    statusLabel: '已完成',
    productId: 'product-a',
    productStatus: 'sold',
    waitingCount: 0,
    promoted: null
  }
})

async function mountPage() {
  clearNuxtData()
  listCalls = 0
  transitionBody = null

  return await mountSuspended(AdminOrdersPage)
}

beforeEach(() => {
  orders = [makeOrder(ORDER_A), makeOrder(ORDER_B)]
})

describe('寄貨狀態要看得出來', () => {
  it('還沒填寄貨單時不顯示徽章', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).not.toContain('寄貨單．')
  })

  it('已經填了但還沒寄出，標成「待出貨」', async () => {
    orders = [makeOrder(ORDER_A, {
      shipping: { status: 'pending', statusLabel: '待出貨', recipientName: '王小明', shippedAt: null }
    })]

    const wrapper = await mountPage()
    const text = wrapper.text()

    expect(text).toContain('寄貨單．待出貨')
    expect(text).toContain('寄給 王小明')
    expect(text).toContain('尚未寄出')
  })

  it('已寄出的訂單跟只是確認訂金的長得不一樣', async () => {
    orders = [makeOrder(ORDER_A, {
      shipping: { status: 'shipped', statusLabel: '已寄出', recipientName: '王小明', shippedAt: '2026-11-29T02:00:00.000Z' }
    })]

    const wrapper = await mountPage()
    const text = wrapper.text()

    // 訂單狀態仍然是「已確認訂金」，差別只在寄貨單那一欄
    expect(text).toContain('已確認訂金')
    expect(text).toContain('寄貨單．已寄出')
    expect(text).toContain('寄出')
  })
})

describe('批次動作', () => {
  function checkboxes(wrapper: Awaited<ReturnType<typeof mountPage>>) {
    return wrapper.findAll('input[type="checkbox"]')
  }

  it('沒選東西時不顯示批次按鈕', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).not.toContain('已選')
  })

  it('選取狀態一致的訂單時，出現共同可做的動作', async () => {
    const wrapper = await mountPage()

    await checkboxes(wrapper)[0]!.setValue(true)
    await checkboxes(wrapper)[1]!.setValue(true)
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('已選 2 筆')
    expect(wrapper.text()).toContain('確認售出')
  })

  it('混選不同狀態時不給批次，而不是默默只做一半', async () => {
    orders = [makeOrder(ORDER_A), makeOrder(ORDER_B, { status: 'pending_deposit', statusLabel: '待付訂金' })]

    const wrapper = await mountPage()

    await checkboxes(wrapper)[0]!.setValue(true)
    await checkboxes(wrapper)[1]!.setValue(true)
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('狀態不一致')
  })
})

/**
 * 不可逆的動作改成兩段式確認（取代 window.confirm）：
 * 第一次點擊只是把按鈕切成「再按一次確認」，不會送出任何請求。
 */
describe('兩段式確認', () => {
  it('第一次點擊不送出，只把按鈕切成待確認', async () => {
    const wrapper = await mountPage()
    const sold = wrapper.findAll('button').find(button => button.text() === '確認售出')

    await sold!.trigger('click')
    await wrapper.vm.$nextTick()

    expect(transitionBody).toBeNull()
    expect(wrapper.text()).toContain('再按一次確認')
    // 提示寫在版面裡，不是彈出式通知
    expect(wrapper.text()).toContain('已售完')
  })
})

describe('按完動作不整頁重抓', () => {
  it('第二次點擊才送出，而且只更新那一列', async () => {
    const wrapper = await mountPage()
    const callsAfterMount = listCalls

    const sold = wrapper.findAll('button').find(button => button.text() === '確認售出')

    expect(sold).toBeTruthy()

    // 第一次：進入待確認
    await sold!.trigger('click')
    await wrapper.vm.$nextTick()

    expect(transitionBody).toBeNull()

    // 第二次：真的送出
    const armed = wrapper.findAll('button').find(button => button.text() === '再按一次確認')

    await armed!.trigger('click')
    await vi.waitFor(() => expect(transitionBody).not.toBeNull())
    await wrapper.vm.$nextTick()

    expect(transitionBody).toMatchObject({ action: 'confirm_sold' })
    // 關鍵：清單端點沒有被重打
    expect(listCalls).toBe(callsAfterMount)
    expect(wrapper.text()).toContain('已完成')
  })
})

describe('與應付訂金不符', () => {
  const payment = (paidAmount: number) => ({
    bankLast5: '12345',
    paidAmount,
    paidAt: '2026-11-27T10:00:00.000Z',
    note: null,
    submittedAt: '2026-11-27T10:00:00.000Z'
  })

  it('篩選後只留下匯款金額對不上的訂單', async () => {
    orders = [
      makeOrder(ORDER_A, { payment: payment(890) }),
      makeOrder(ORDER_B, { payment: payment(600) })
    ]

    const page = await mountPage()
    const filter = page.findAll('button').find(button => button.text().includes('與應付訂金不符（1）'))!

    await filter.trigger('click')

    expect(page.text()).toContain('森野 01')
    expect(page.text()).not.toContain('森野 02')
  })
})
