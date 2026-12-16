// @vitest-environment nuxt
import { afterEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import MarketSnapshotSheet from '../../app/components/market/MarketSnapshotSheet.vue'
import type { MarketProduct } from '../../app/stores/market'
import { FOLLOWING_CATEGORY } from '../../app/utils/categoryFilter'

/** 對應需求 15 的測試項目 10、11。 */

function makeProduct(id: string, overrides: Partial<MarketProduct> = {}): MarketProduct {
  return {
    id,
    code: null,
    name: `作品 ${id}`,
    description: null,
    price: 1800,
    deposit: 500,
    images: [{ src: `https://example.com/${id}.jpg` }],
    specifications: {},
    story: null,
    purchaseNotes: null,
    status: 'available',
    statusLabel: '開放選購',
    sortOrder: 0,
    isFollowing: false,
    myOrderId: null,
    myWaitlistId: null,
    waitlistPosition: null,
    canPurchase: true,
    canWaitlist: false,
    priorityWindowActive: false,
    ...overrides
  }
}

const products = [makeProduct('a'), makeProduct('b'), makeProduct('c')]

// 這個元件用 Teleport 把內容掛到 body，不會隨 wrapper 自動消失，
// 殘留下來會讓下一個測試查到上一個測試的 DOM。
let mounted: Array<{ unmount: () => void }> = []

afterEach(() => {
  for (const wrapper of mounted) {
    wrapper.unmount()
  }

  mounted = []
  document.body.innerHTML = ''
})

async function mountSheet(props: {
  open?: boolean
  products?: MarketProduct[]
  currentIndex?: number
  viewed?: Set<number>
  categories?: Array<{ id: string, name: string, slug: string, productCount: number }>
  activeCategory?: string | null
  followingCount?: number
} = {}) {
  const wrapper = await mountSuspended(MarketSnapshotSheet, {
    props: {
      open: props.open ?? true,
      products: props.products ?? products,
      currentIndex: props.currentIndex ?? 0,
      viewed: props.viewed ?? new Set([0]),
      categories: props.categories,
      activeCategory: props.activeCategory,
      followingCount: props.followingCount
    },
    attachTo: document.body
  })

  mounted.push(wrapper)

  return wrapper
}

function thumbnails() {
  return [...document.body.querySelectorAll('button')].filter(button => button.querySelector('img'))
}

describe('測試項目 10：點擊快照跳轉商品', () => {
  it('點其他商品的縮圖會送出該商品的索引', async () => {
    const wrapper = await mountSheet({ currentIndex: 1 })
    const thumbs = thumbnails()

    expect(thumbs).toHaveLength(products.length)

    thumbs[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('select')?.[0]).toEqual([2])
  })

  it('點第一件會回到索引 0', async () => {
    const wrapper = await mountSheet({ currentIndex: 2 })

    thumbnails()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('select')?.[0]).toEqual([0])
  })
})

describe('測試項目 11：關閉後回到正確商品', () => {
  it('點目前這件商品等於關閉列表，不會跳到別件', async () => {
    const wrapper = await mountSheet({ currentIndex: 1 })

    thumbnails()[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('close')).toBeTruthy()
    // 關鍵：不能同時送出 select，否則目前索引會被重設
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('目前商品的縮圖帶 aria-current，使用者不會失去位置', async () => {
    await mountSheet({ currentIndex: 2 })
    const current = document.body.querySelector('button[aria-current="true"]')

    expect(current).not.toBeNull()
    expect(current?.textContent).toContain('作品 c')
  })
})

describe('快照列表內容', () => {
  it('列出本次全部商品，含名稱、價格與狀態', async () => {
    await mountSheet()
    const text = document.body.textContent ?? ''

    expect(text).toContain('本次作品 3 件')
    expect(text).toContain('作品 a')
    expect(text).toContain('作品 b')
    expect(text).toContain('作品 c')
    expect(text).toContain('1,800')
    expect(text).toContain('開放選購')
  })

  it('保留中與已售完的狀態標籤正確顯示', async () => {
    await mountSheet({
      products: [
        makeProduct('x', { status: 'reserved', statusLabel: '保留中' }),
        makeProduct('y', { status: 'sold', statusLabel: '已售完' })
      ]
    })

    const text = document.body.textContent ?? ''

    expect(text).toContain('保留中')
    expect(text).toContain('已售完')
  })

  it('關閉時不渲染任何縮圖', async () => {
    await mountSheet({ open: false })

    expect(thumbnails()).toHaveLength(0)
  })
})

describe('分類膠囊裡的「追蹤中」', () => {
  const categories = [{ id: 'c1', name: '森野', slug: 'senya', productCount: 3 }]

  function chipLabels() {
    return [...document.body.querySelectorAll('[role="group"] button')].map(item => item.textContent?.replace(/\s+/g, ' ').trim())
  }

  it('有追蹤的作品時，「追蹤中」緊接在「全部」後面並帶件數', async () => {
    await mountSheet({ categories, followingCount: 2 })

    expect(chipLabels()).toEqual(['全部 3', '追蹤中 2', '森野 3'])
  })

  it('沒有追蹤任何作品時不顯示，免得點進去是一片空白', async () => {
    await mountSheet({ categories, followingCount: 0 })

    expect(chipLabels()).toEqual(['全部 3', '森野 3'])
  })

  it('點「追蹤中」會送出對應的代稱，再點一次回到全部', async () => {
    const wrapper = await mountSheet({ categories, followingCount: 2 })
    const chip = () => [...document.body.querySelectorAll('[role="group"] button')].find(item => item.textContent?.includes('追蹤中'))!

    chip().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('selectCategory')?.[0]).toEqual([FOLLOWING_CATEGORY])

    await wrapper.setProps({ activeCategory: FOLLOWING_CATEGORY })
    chip().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('selectCategory')?.[1]).toEqual([null])
  })

  it('正在看「追蹤中」時，最後一件被取消追蹤也不讓膠囊消失', async () => {
    await mountSheet({ categories, followingCount: 0, activeCategory: FOLLOWING_CATEGORY })

    expect(chipLabels()).toContain('追蹤中 0')
  })

  it('標題顯示目前在看哪一個檢視', async () => {
    await mountSheet({ categories, followingCount: 2, activeCategory: FOLLOWING_CATEGORY })

    expect(document.body.textContent).toContain('追蹤中．3 件')
  })
})

describe('列表沒有半透明遮罩', () => {
  it('上方不再蓋一層暗色，面板本身是不透明的紙色', async () => {
    await mountSheet()
    const dialog = document.body.querySelector('[role="dialog"]')!

    // 先前上方 45% 有一層 bg-neutral-900/15，在照片中間留下一條水平分界
    expect(document.body.innerHTML).not.toContain('bg-neutral-900/15')
    expect(dialog.className).toContain('bg-paper')
    expect(dialog.className).not.toContain('backdrop-blur')
  })
})

describe('縮圖上的標記', () => {
  it('追蹤中的作品顯示實心愛心', async () => {
    await mountSheet({
      products: [makeProduct('a', { isFollowing: true }), makeProduct('b')]
    })

    const badges = document.body.querySelectorAll('[aria-label="已追蹤"]')

    expect(badges).toHaveLength(1)
    // 實心靠 MarketHeart 把路徑填滿（fill=currentColor）；lucide 的 UIcon 在這個專案填不起來
    expect(badges[0]?.querySelector('svg')?.getAttribute('fill')).toBe('currentColor')
  })

  it('沒追蹤的作品不顯示愛心，也不帶陰影', async () => {
    await mountSheet({ products: [makeProduct('a')] })

    expect(document.body.querySelectorAll('[aria-label="已追蹤"]')).toHaveLength(0)
    expect(document.body.innerHTML).not.toContain('shadow-sm')
  })

  it('看過的作品不再標示已瀏覽', async () => {
    await mountSheet({ viewed: new Set([0, 1]), currentIndex: 2 })

    expect(document.body.querySelectorAll('[aria-label="已瀏覽"]')).toHaveLength(0)
  })
})

/**
 * 分類膠囊（森野／其他／全部）。
 *
 * 這一層出錯的後果是客人以為作品賣完了，所以「點了哪一顆、送出什麼」
 * 要一個一個鎖住。
 */
const CATEGORIES = [
  { id: 'c1', name: '森野', slug: 'senya', productCount: 2 },
  { id: 'c2', name: '林間', slug: 'rinkan', productCount: 3 }
]

async function mountWithChips(overrides: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(MarketSnapshotSheet, {
    props: {
      open: true,
      products,
      currentIndex: 0,
      viewed: new Set([0]),
      categories: CATEGORIES,
      activeCategory: null,
      uncategorizedCount: 1,
      ...overrides
    },
    attachTo: document.body
  })

  mounted.push(wrapper)

  return wrapper
}

function chipButtons() {
  return [...document.body.querySelectorAll('[aria-label="依分類篩選"] button')] as HTMLButtonElement[]
}

describe('分類膠囊', () => {
  it('全部排第一，每一顆都帶件數', async () => {
    await mountWithChips()
    const labels = chipButtons().map(button => button.textContent?.replace(/\s+/g, ' ').trim())

    // 2 + 3 + 未分類 1 = 6
    expect(labels[0]).toBe('全部 6')
    expect(labels[1]).toBe('森野 2')
    expect(labels[2]).toBe('林間 3')
  })

  it('有未分類的作品時多一顆「其他」，不讓它們消失', async () => {
    await mountWithChips()

    expect(chipButtons().map(b => b.textContent?.replace(/\s+/g, ' ').trim())).toContain('其他 1')
  })

  it('沒有未分類的作品時不顯示「其他」', async () => {
    await mountWithChips({ uncategorizedCount: 0 })

    expect(chipButtons().map(b => b.textContent?.replace(/\s+/g, ' ').trim())).not.toContain('其他 0')
  })

  it('點一顆分類會送出它的代稱', async () => {
    const wrapper = await mountWithChips()

    chipButtons()[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('selectCategory')?.[0]).toEqual(['senya'])
  })

  it('再點一次目前選的分類會回到全部', async () => {
    const wrapper = await mountWithChips({ activeCategory: 'senya' })

    const active = chipButtons().find(button => button.getAttribute('aria-pressed') === 'true')

    active?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.emitted('selectCategory')?.[0]).toEqual([null])
  })

  it('選中的那顆帶 aria-pressed，不只靠顏色', async () => {
    await mountWithChips({ activeCategory: 'rinkan' })

    const pressed = chipButtons().filter(button => button.getAttribute('aria-pressed') === 'true')

    expect(pressed).toHaveLength(1)
    expect(pressed[0]?.textContent?.replace(/\s+/g, ' ').trim()).toBe('林間 3')
  })

  it('完全沒有分類時不顯示膠囊列，版面不多一條空白', async () => {
    await mountWithChips({ categories: [], uncategorizedCount: 0 })

    expect(chipButtons()).toHaveLength(0)
  })

  it('篩選後沒有作品時說清楚，而不是一片空白', async () => {
    await mountWithChips({ products: [], activeCategory: 'senya' })

    expect(document.body.textContent).toContain('這個分類目前沒有作品')
  })
})
