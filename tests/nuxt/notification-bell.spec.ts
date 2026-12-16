// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import NotificationBell from '../../app/components/NotificationBell.vue'
import { useNotifications } from '../../app/composables/useNotifications'
import type { AppNotification } from '../../app/utils/notifications'

/**
 * 通知鈴鐺：未讀數、列表內容、已讀、導向、空狀態，以及「在線時的 Toast」。
 * 面板用 Teleport 掛在 body 上，所以斷言都對 document.body 做。
 */

const { session, toastAdd } = vi.hoisted(() => ({
  session: { email: 'bell-1@test.local' },
  toastAdd: vi.fn()
}))

mockNuxtImport('useUserSession', () => () => ({
  loggedIn: ref(true),
  user: ref({ email: session.email, name: 'Tester' }),
  fetch: async () => {}
}))

mockNuxtImport('useToast', () => () => ({ add: toastAdd }))

const MARKET = '33333333-3333-4333-8333-333333333333'

let store: AppNotification[] = []
let readCalls: Array<{ ids?: string[] }> = []

function note(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id,
    kind: 'follow_opened',
    title: `標題 ${id}`,
    body: `內容 ${id}`,
    link: `/market/${MARKET}?p=${id}`,
    read: false,
    createdAt: new Date().toISOString(),
    ...overrides
  }
}

registerEndpoint('/api/notifications', () => ({
  items: store,
  unreadCount: store.filter(entry => !entry.read).length
}))

registerEndpoint('/api/notifications/read', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody<{ ids?: string[] }>(event)
    readCalls.push(body ?? {})

    store = store.map(entry => !body?.ids || body.ids.includes(entry.id) ? { ...entry, read: true } : entry)

    return { success: true, unreadCount: store.filter(entry => !entry.read).length }
  }
})

let wrapper: Awaited<ReturnType<typeof mountSuspended>> | null = null
let counter = 0

async function mountBell() {
  // 每個案例換一個「人」，composable 才會重置（模組層級的狀態會跨案例留著）
  session.email = `bell-${++counter}@test.local`

  wrapper = await mountSuspended(NotificationBell, { attachTo: document.body })
  await vi.waitFor(() => expect(useNotifications().state.value.loaded).toBe(true))
  await nextTick()

  return wrapper
}

const body = () => document.body
const trigger = () => body().querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
const panel = () => body().querySelector<HTMLElement>('[role="dialog"]')

function findButton(text: string) {
  return [...(panel()?.querySelectorAll('button') ?? [])].find(button => button.textContent?.includes(text))
}

async function openPanel() {
  trigger().click()
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  store = []
  readCalls = []
  toastAdd.mockClear()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('鈴鐺的未讀數', () => {
  it('有未讀時顯示數字，並寫進 aria-label', async () => {
    store = [note('a'), note('b'), note('c', { read: true })]
    await mountBell()

    expect(trigger().getAttribute('aria-label')).toBe('通知，2 則未讀')
    expect(trigger().textContent).toContain('2')
  })

  it('全部已讀時沒有數字', async () => {
    store = [note('a', { read: true })]
    await mountBell()

    expect(trigger().getAttribute('aria-label')).toBe('通知')
    expect(trigger().textContent?.trim()).toBe('')
  })

  it('超過 9 則顯示 9+，不讓徽章撐開版面', async () => {
    store = Array.from({ length: 12 }, (_, i) => note(`n${i}`))
    await mountBell()

    expect(trigger().textContent).toContain('9+')
  })
})

describe('通知中心（底部面板）', () => {
  it('預設是收起的；點鈴鐺才展開，再點一次收起', async () => {
    store = [note('a')]
    await mountBell()

    expect(panel()).toBeNull()

    await openPanel()
    expect(panel()).not.toBeNull()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')

    await openPanel()
    await vi.waitFor(() => expect(panel()).toBeNull())
  })

  it('標題是「通知」，並顯示未讀數與「全部標為已讀」', async () => {
    store = [note('a'), note('b', { read: true })]
    await mountBell()
    await openPanel()

    const text = panel()!.textContent!

    expect(panel()!.querySelector('h2')?.textContent?.trim()).toBe('通知')
    expect(text).toContain('1 則未讀')
    expect(findButton('全部標為已讀')).toBeTruthy()
  })

  it('每一則是一張卡片：類型、相對時間、標題、描述都在，未讀與已讀用 data-unread 與文字標籤區分', async () => {
    store = [
      note('a', { kind: 'waitlist_turn', title: '你候補的作品有機會購買了！', body: '你候補的「手捏湯碗」現在可以預訂，請前往商品頁完成操作。' }),
      note('b', { read: true, kind: 'deposit_confirmed', title: '訂金已確認', link: '/me?tab=shipping' })
    ]
    await mountBell()
    await openPanel()

    const cards = [...panel()!.querySelectorAll('article')]

    expect(cards).toHaveLength(2)

    const unreadCard = cards.find(card => card.getAttribute('data-unread') === 'true')!
    const readCard = cards.find(card => card.getAttribute('data-unread') === 'false')!

    expect(unreadCard.textContent).toContain('你候補的作品有機會購買了！')
    expect(unreadCard.textContent).toContain('你候補的「手捏湯碗」現在可以預訂')
    expect(unreadCard.textContent).toContain('候補')
    expect(unreadCard.textContent).toContain('剛剛')
    expect(unreadCard.textContent).toContain('未讀')
    expect(readCard.textContent).not.toContain('未讀')
    expect(readCard.textContent).toContain('訂單')
  })

  it('未讀與已讀都有時分段標示，而且未讀排在前面', async () => {
    store = [note('old', { read: true }), note('new')]
    await mountBell()
    await openPanel()

    const headings = [...panel()!.querySelectorAll('h3')].map(heading => heading.textContent?.trim())

    expect(headings).toEqual(['未讀', '已讀'])

    const order = [...panel()!.querySelectorAll('article')].map(card => card.getAttribute('data-unread'))

    expect(order).toEqual(['true', 'false'])
  })

  it('只有一組（全是未讀）時不顯示分段標題', async () => {
    store = [note('a'), note('b')]
    await mountBell()
    await openPanel()

    expect(panel()!.querySelectorAll('h3')).toHaveLength(0)
  })

  it('操作是卡片裡一顆實體按鈕，文字依種類不同，而且卡片裡沒有巢狀的連結或第二顆按鈕', async () => {
    store = [
      note('a', { kind: 'follow_opened' }),
      note('b', { kind: 'waitlist_turn', link: `/market/${MARKET}?p=b` }),
      note('c', { kind: 'shipping_created', link: '/me?tab=shipping' })
    ]
    await mountBell()
    await openPanel()

    const labels = [...panel()!.querySelectorAll('article')].map(card => card.querySelector('button[data-cta]')?.textContent?.trim())

    expect(labels).toEqual(['查看作品', '立即前往預訂', '查看寄貨單'])

    for (const card of panel()!.querySelectorAll('article')) {
      expect(card.querySelectorAll('button')).toHaveLength(1)
      expect(card.querySelectorAll('a')).toHaveLength(0)
    }
  })

  it('沒有連結的通知不顯示操作按鈕（不放一顆按了沒反應的按鈕）', async () => {
    store = [note('a', { link: null })]
    await mountBell()
    await openPanel()

    expect(panel()!.querySelector('button[data-cta]')).toBeNull()
  })

  it('沒有通知時顯示空狀態，而且「全部標為已讀」不能按', async () => {
    await mountBell()
    await openPanel()

    expect(panel()!.textContent).toContain('目前沒有新的通知')
    expect(findButton('全部標為已讀')!.disabled).toBe(true)
  })

  it('有關閉按鈕（aria-label 明確），按下就收起', async () => {
    store = [note('a')]
    await mountBell()
    await openPanel()

    const close = panel()!.querySelector<HTMLButtonElement>('button[aria-label="關閉通知"]')

    expect(close).not.toBeNull()
    expect(close!.className).toContain('size-11') // 44px 的點擊區

    close!.click()
    await vi.waitFor(() => expect(panel()).toBeNull())
  })

  it('點遮罩收起；遮罩與面板是兄弟，面板在後（疊在遮罩上面，不會被遮住）', async () => {
    store = [note('a')]
    await mountBell()
    await openPanel()

    const backdrop = body().querySelector<HTMLElement>('.notif-backdrop')!
    const sheet = body().querySelector<HTMLElement>('.notif-sheet')!

    expect(backdrop.parentElement).toBe(sheet.parentElement)
    expect(backdrop.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    backdrop.click()
    await vi.waitFor(() => expect(panel()).toBeNull())
  })

  it('按 Esc 收起', async () => {
    store = [note('a')]
    await mountBell()
    await openPanel()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await vi.waitFor(() => expect(panel()).toBeNull())
  })

  it('面板打開時鎖住頁面捲動（手機），關閉後解除', async () => {
    store = [note('a')]
    await mountBell()

    const original = window.innerWidth

    // 手機寬度（< 640）才鎖；桌機的小卡不遮背景，不鎖
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })

    try {
      await openPanel()
      expect(document.documentElement.classList.contains('notif-scroll-lock')).toBe(true)

      await openPanel()
      await vi.waitFor(() => expect(document.documentElement.classList.contains('notif-scroll-lock')).toBe(false))

      Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true, writable: true })
      await openPanel()
      expect(document.documentElement.classList.contains('notif-scroll-lock')).toBe(false)
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: original, configurable: true, writable: true })
    }
  })

  it('清單區塊自己捲動（overflow-y-auto），整個面板不超出畫面高度', async () => {
    store = Array.from({ length: 12 }, (_, i) => note(`n${i}`))
    await mountBell()
    await openPanel()

    expect(body().querySelector('.notif-sheet')!.className).toContain('max-h-[85dvh]')
    expect(panel()!.querySelector('.overflow-y-auto')).not.toBeNull()
  })
})

describe('已讀', () => {
  it('全部標為已讀：數字消失、伺服器收到「全部」的請求', async () => {
    store = [note('a'), note('b')]
    await mountBell()
    await openPanel()

    findButton('全部標為已讀')!.click()
    await vi.waitFor(() => expect(readCalls).toHaveLength(1))
    await nextTick()

    expect(readCalls[0]).toEqual({})
    expect(trigger().getAttribute('aria-label')).toBe('通知')
    expect(panel()!.querySelectorAll('[data-unread="true"]')).toHaveLength(0)
    expect(findButton('全部標為已讀')!.disabled).toBe(true)
  })

  it('按卡片的操作按鈕：只把那一則標已讀、未讀數少一、面板收起並前往連結', async () => {
    store = [note('a'), note('b')]
    await mountBell()
    await openPanel()

    const router = useRouter()
    const push = vi.spyOn(router, 'push').mockResolvedValue(undefined)

    panel()!.querySelectorAll<HTMLButtonElement>('button[data-cta]')[0]!.click()
    await vi.waitFor(() => expect(readCalls).toHaveLength(1))
    await nextTick()

    expect(readCalls[0]!.ids).toHaveLength(1)
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0]![0]).toMatch(new RegExp(`^/market/${MARKET}\\?p=`))
    await vi.waitFor(() => expect(panel()).toBeNull())
    expect(trigger().getAttribute('aria-label')).toBe('通知，1 則未讀')

    push.mockRestore()
  })

  it('連結不是站內路徑的通知：沒有操作按鈕，不可能被導去別的網站', async () => {
    store = [note('a', { link: 'https://evil.example/phish' })]
    await mountBell()
    await openPanel()

    expect(panel()!.querySelector('button[data-cta]')).toBeNull()
  })
})

describe('在線時的 Toast', () => {
  it('第一次載入不跳（不把舊的未讀一進站就全彈出來）', async () => {
    store = [note('old-1'), note('old-2')]
    await mountBell()

    expect(toastAdd).not.toHaveBeenCalled()
  })

  it('之後出現新的未讀才跳；同一則不會跳第二次', async () => {
    store = [note('old')]
    await mountBell()

    store = [note('new', { kind: 'follow_opened', title: '你追蹤的作品已經開賣！', body: '「手捏湯碗」現在已開放預訂。' }), ...store]
    await useNotifications().refresh()

    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd.mock.calls[0]![0]).toMatchObject({
      title: '你追蹤的作品已經開賣！',
      description: '「手捏湯碗」現在已開放預訂。'
    })

    await useNotifications().refresh()

    expect(toastAdd).toHaveBeenCalledTimes(1)
  })

  it('Toast 只有標題與描述：沒有任何操作按鈕（操作都在通知中心的卡片裡）', async () => {
    await mountBell()

    store = [note('new')]
    await useNotifications().refresh()

    const options = toastAdd.mock.calls[0]![0]

    expect(options.actions).toBeUndefined()
    expect(options.duration).toBeLessThanOrEqual(5000)
  })

  it('點一下 Toast 會打開通知中心', async () => {
    await mountBell()

    store = [note('new')]
    await useNotifications().refresh()

    expect(panel()).toBeNull()

    toastAdd.mock.calls[0]![0].onClick()
    await nextTick()
    await nextTick()

    expect(panel()).not.toBeNull()
  })

  it('一次來很多則，合併成一則摘要，不疊成一落', async () => {
    await mountBell()

    store = [note('a'), note('b'), note('c'), note('d')]
    await useNotifications().refresh()

    expect(toastAdd).toHaveBeenCalledTimes(1)
    expect(toastAdd.mock.calls[0]![0].title).toBe('你有 4 則新通知')
  })

  it('面板開著就是正在看，不再多彈', async () => {
    await mountBell()
    await openPanel()

    store = [note('a')]
    await useNotifications().refresh()

    expect(toastAdd).not.toHaveBeenCalled()
  })
})
