<script setup lang="ts">
import type { MarketProduct, MarketSummary } from '~/stores/market'
import type { ActionFeedback } from '~/composables/useActionFeedback'

/**
 * 全螢幕商品瀏覽器（需求 4、5）。
 *
 * 這個元件是整個市集唯一的手勢來源。所有 pointer 事件都在這裡收斂，
 * 再交給 resolveGestureIntent 依優先權裁決要縮放、拖曳照片、捲動快照列表
 * 還是切換商品 —— 子元件一律不自己監聽 pointer，避免同一個手勢被處理兩次。
 */
const props = defineProps<{
  market: MarketSummary
  /** 已經依分類篩選過的清單；分類的 UI 在快照列表裡 */
  products: MarketProduct[]
  categories?: Array<{ id: string, name: string, slug: string, productCount: number }>
  activeCategory?: string | null
  uncategorizedCount?: number
  followingCount?: number
  /** 一進來就停在這一件（登入回來時用）；找不到就從第一件開始 */
  initialProductId?: string | null
  /**
   * 動作結果。全螢幕版面沒有一般的內容流可以放訊息，
   * 所以由這裡畫在頂部標題底下 —— 仍然在版面裡，不是浮在上面。
   */
  feedback?: ActionFeedback | null
  onDismissFeedback?: () => void
}>()

const emit = defineEmits<{
  back: []
  follow: [string]
  remind: [string]
  order: [string]
  waitlist: [string]
  selectCategory: [string | null]
}>()

const marketStore = useMarketStore()
const { loggedIn } = useUserSession()

const index = ref(Math.max(0, props.products.findIndex(product => product.id === props.initialProductId)))
const sheetOpen = ref(false)
const detailOpen = ref(false)
const photoLoaded = ref(false)
const zoomed = ref(false)
const viewed = ref(new Set<number>([0]))

const zoomRef = ref<{
  applyPinch: (scale: number, focal: Point) => void
  pan: (dx: number, dy: number) => void
  toggleZoom: (focal: Point) => void
  reset: () => void
  currentScale: () => number
} | null>(null)

const surface = ref<HTMLElement | null>(null)

const current = computed(() => props.products[index.value] ?? null)
const total = computed(() => props.products.length)

const currentSrc = computed(() => current.value?.images[0]?.src ?? '')

/** 前後各一件的主圖：放進 DOM 讓瀏覽器先下載，切換時就不會白一下（需求 14） */
const preloadSrcs = computed(() =>
  preloadWindow(index.value, total.value)
    .filter(position => position !== index.value)
    .map(position => props.products[position]?.images[0]?.src)
    .filter((src): src is string => Boolean(src))
    .map(src => marketImage(src, MARKET_IMAGE_WIDTH.full))
)

/**
 * 進場後在背景把清單裡每件作品的縮圖與主圖抓進瀏覽器快取，
 * 之後切分類、切作品就不用再等。一次一張，不跟眼前這張搶頻寬；
 * 客人開了省流量模式就不做。
 */
const marketImage = useMarketImage()
const cached = new Set<string>()
const queue: string[] = []
let caching = false
let stopped = false

function cacheNext() {
  const url = stopped ? undefined : queue.shift()
  caching = Boolean(url)

  if (!url) {
    return
  }

  const image = new Image()
  image.onload = image.onerror = cacheNext
  image.src = url
}

function cacheProductImages() {
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) {
    return
  }

  const sources = props.products
    .map(product => product.images[0]?.src)
    .filter((src): src is string => Boolean(src))

  // 縮圖小，整批先抓；主圖接著排
  for (const width of [MARKET_IMAGE_WIDTH.thumb, MARKET_IMAGE_WIDTH.full]) {
    for (const src of sources) {
      const url = marketImage(src, width)

      if (!cached.has(url)) {
        cached.add(url)
        queue.push(url)
      }
    }
  }

  if (!caching) {
    cacheNext()
  }
}

onMounted(cacheProductImages)
watch(() => props.products, cacheProductImages)
onBeforeUnmount(() => {
  stopped = true
})

/**
 * 切換分類時 products 會換成另一批，index 必須跟著搬。
 *
 * 目前這件如果還在新清單裡就停在它身上（從「全部」切到它自己的分類時，
 * 畫面不該跳走）；不在就回到第一件。不處理的話 index 會指到不存在的位置，
 * 畫面直接變成空白。
 */
watch(() => props.products.map(product => product.id), (nextIds, previousIds) => {
  const previousId = previousIds?.[index.value]
  const nextIndex = previousId ? nextIds.indexOf(previousId) : -1

  index.value = nextIndex >= 0 ? nextIndex : 0
  viewed.value = new Set([index.value])
  zoomRef.value?.reset()
})

/** 切換時先淡出再淡入。prefers-reduced-motion 由 .market-animated 統一關掉動畫 */
const switching = ref(false)
let switchTimer: ReturnType<typeof setTimeout> | undefined

function goTo(next: number) {
  const target = clampIndex(next, total.value)

  if (target === index.value) {
    return
  }

  switching.value = true
  index.value = target
  viewed.value = new Set(viewed.value).add(target)
  zoomRef.value?.reset()

  clearTimeout(switchTimer)
  switchTimer = setTimeout(() => (switching.value = false), 120)
}

function goPrev() {
  if (canGoPrev(index.value)) {
    goTo(index.value - 1)
  }
}

function goNext() {
  if (canGoNext(index.value, total.value)) {
    goTo(index.value + 1)
  }
}

/* ------------------------------------------------------------------ */
/*  手勢                                                               */
/* ------------------------------------------------------------------ */

interface TrackedPointer { x: number, y: number }

const pointers = new Map<number, TrackedPointer>()

let startX = 0
let startY = 0
let lastX = 0
let lastY = 0
let startDistance = 0
let startScale = 1
let pinching = false
let moved = false
let lastTapAt = 0

function centerOf(element: HTMLElement) {
  const rect = element.getBoundingClientRect()

  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function onPointerDown(event: PointerEvent) {
  // 詳細資訊面板開啟時，手勢完全交給面板自己捲動
  if (detailOpen.value) {
    return
  }

  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)

  if (pointers.size === 1) {
    startX = event.clientX
    startY = event.clientY
    lastX = event.clientX
    lastY = event.clientY
    moved = false

    return
  }

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]

    if (a && b) {
      pinching = true
      startDistance = distanceBetween(a, b)
      startScale = zoomRef.value?.currentScale() ?? 1
    }
  }
}

function onPointerMove(event: PointerEvent) {
  const previous = pointers.get(event.pointerId)

  if (!previous) {
    return
  }

  const currentPoint = { x: event.clientX, y: event.clientY }
  pointers.set(event.pointerId, currentPoint)

  // 兩指：縮放。優先權最高，單指邏輯一律不介入
  if (pointers.size >= 2 && pinching && startDistance > 0) {
    const [a, b] = [...pointers.values()]

    if (!a || !b || !surface.value) {
      return
    }

    const nextScale = startScale * (distanceBetween(a, b) / startDistance)
    const center = centerOf(surface.value)
    const focus = midpoint(a, b)

    zoomRef.value?.applyPinch(nextScale, {
      x: focus.x - center.x,
      y: focus.y - center.y
    })
    moved = true

    return
  }

  if (pointers.size !== 1) {
    return
  }

  const dx = currentPoint.x - previous.x
  const dy = currentPoint.y - previous.y
  lastX = currentPoint.x
  lastY = currentPoint.y

  if (Math.abs(currentPoint.x - startX) > 6 || Math.abs(currentPoint.y - startY) > 6) {
    moved = true
  }

  // 照片已放大：單指拖曳一律用來移動照片（需求 5.4 第一順位）
  if (zoomed.value) {
    zoomRef.value?.pan(dx, dy)
  }
}

function onPointerUp(event: PointerEvent) {
  if (!pointers.has(event.pointerId)) {
    return
  }

  pointers.delete(event.pointerId)

  if (pointers.size < 2) {
    pinching = false
  }

  // 還有手指在畫面上就先不做判斷
  if (pointers.size > 0) {
    return
  }

  const totalDx = lastX - startX
  const totalDy = lastY - startY

  if (!moved) {
    handleTap(event)

    return
  }

  const intent = resolveGestureIntent({
    zoomed: zoomed.value,
    sheetOpen: sheetOpen.value,
    pointers: 1,
    dx: totalDx,
    dy: totalDy
  })

  switch (intent) {
    case 'next-product':
      goNext()
      break
    case 'prev-product':
      goPrev()
      break
    case 'open-sheet':
      sheetOpen.value = true
      break
    case 'close-sheet':
      sheetOpen.value = false
      break
    // pan-image 在 pointermove 當下就處理完了；scroll-sheet 交給列表的原生捲動
    default:
      break
  }
}

function handleTap(event: PointerEvent) {
  if (sheetOpen.value || !surface.value) {
    return
  }

  // 已放大時左右區不切換商品（需求 5.4），所以一律當成中央區處理
  const zone = zoomed.value
    ? 'none'
    : resolveTapZone(event.clientX, surface.value.getBoundingClientRect())

  /*
   * 左右區直接換商品，而且刻意「不參與雙擊判定」。
   * 否則連續點兩下右側會被當成雙擊縮放，使用者就無法像翻限時動態那樣
   * 快速連點翻閱 —— 這是實際點過才會發現的問題。
   */
  if (zone === 'prev') {
    lastTapAt = 0
    goPrev()

    return
  }

  if (zone === 'next') {
    lastTapAt = 0
    goNext()

    return
  }

  // 中央區（以及已放大時的任何位置）：雙擊切換縮放
  const now = Date.now()

  if (now - lastTapAt < 300) {
    lastTapAt = 0

    const center = centerOf(surface.value)
    zoomRef.value?.toggleZoom({ x: event.clientX - center.x, y: event.clientY - center.y })

    return
  }

  lastTapAt = now
}

/*
 * 照片以外的地方（頂部列、商品資訊區）也能上滑開啟列表，整個畫面都算數。
 * 這裡只認「上滑」：左右切換與縮放仍限定在照片上。
 * 刻意不做 pointer capture，否則按鈕的 click 會被搶走。
 */
let outsideStart: { id: number, x: number, y: number } | null = null

function onOutsidePointerDown(event: PointerEvent) {
  const inSurface = surface.value?.contains(event.target as Node)

  // 第二根手指放下就放棄：那不是單指上滑
  outsideStart = inSurface || outsideStart || sheetOpen.value || detailOpen.value
    ? null
    : { id: event.pointerId, x: event.clientX, y: event.clientY }
}

function onOutsidePointerUp(event: PointerEvent) {
  const start = outsideStart
  outsideStart = null

  if (!start || start.id !== event.pointerId) {
    return
  }

  const intent = resolveGestureIntent({
    zoomed: false,
    sheetOpen: false,
    pointers: 1,
    dx: event.clientX - start.x,
    dy: event.clientY - start.y
  })

  if (intent === 'open-sheet') {
    sheetOpen.value = true
  }
}

/* ------------------------------------------------------------------ */
/*  鍵盤與輪詢                                                         */
/* ------------------------------------------------------------------ */

function onKeydown(event: KeyboardEvent) {
  if (detailOpen.value) {
    return
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    goPrev()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    goNext()
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    sheetOpen.value = true
  } else if (event.key === 'ArrowDown' || event.key === 'Escape') {
    event.preventDefault()
    sheetOpen.value = false
  }
}

const visibility = useDocumentVisibility()

// 狀態輪詢：只在分頁可見時跑，切到背景就停，避免無意義的請求
const { pause, resume } = useIntervalFn(() => {
  marketStore.refreshStatuses(props.market.id)
}, 20000, { immediate: false })

watch(visibility, (state) => {
  if (state === 'visible') {
    marketStore.refreshStatuses(props.market.id)
    resume()
  } else {
    pause()
  }
}, { immediate: true })

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  clearTimeout(switchTimer)
  pause()
})

/* ------------------------------------------------------------------ */
/*  底部操作                                                           */
/* ------------------------------------------------------------------ */

// 細框小字徽章（樣式定義在 main.css 的 .market-badge），不用整塊實色，才不會搶過作品名稱
const statusTone: Record<MarketProduct['status'], string> = {
  available: 'market-badge--available',
  reserved: 'market-badge--reserved',
  sold: 'market-badge--sold'
}

/* -------------------------------------------------------------------------- */
/*  開賣前：顯示開放時間、提供詢問管道                                         */
/* -------------------------------------------------------------------------- */

const contact = useAppConfig().market.contact

const isUpcoming = computed(() => props.market.status === 'upcoming')
const opensAtLabel = computed(() => formatOpensAt(props.market.startsAt))

/**
 * 開放時間一到就立刻重抓狀態，不用等 20 秒一次的輪詢，
 * 停在頁面上的客人看到按鈕馬上變成可以下單。
 *
 * 用一次性的計時器而不是每秒跳動的 ticker：畫面上已經沒有倒數要更新了。
 * setTimeout 的上限約 24.8 天，更遠的開放時間先睡到上限再重算。
 * 時間到了但伺服器仍說 upcoming（兩邊時鐘有落差）時不再重排，交給輪詢接手，免得原地空轉。
 */
const MAX_TIMEOUT_MS = 2 ** 31 - 1
let openingTimer: ReturnType<typeof setTimeout> | undefined

function scheduleOpeningRefresh() {
  clearTimeout(openingTimer)

  if (!isUpcoming.value) {
    return
  }

  const wait = new Date(props.market.startsAt).getTime() - Date.now()

  if (wait <= 0) {
    marketStore.refreshStatuses(props.market.id)

    return
  }

  openingTimer = setTimeout(scheduleOpeningRefresh, Math.min(wait, MAX_TIMEOUT_MS))
}

onMounted(scheduleOpeningRefresh)
watch([isUpcoming, () => props.market.startsAt], scheduleOpeningRefresh)
onBeforeUnmount(() => clearTimeout(openingTimer))

/** 開賣前「開放選購」的作品還不能買，徽章改說實話，不要跟按鈕互相矛盾 */
const statusBadge = computed(() => {
  const product = current.value

  if (product && isUpcoming.value && product.status === 'available') {
    return '即將開放'
  }

  if (product && (product.quantity ?? 1) > 1 && product.status === 'available') {
    return `${product.statusLabel}．剩 ${product.remaining} 個`
  }

  return product?.statusLabel ?? ''
})

const primaryAction = computed(() => {
  const product = current.value

  if (!product) {
    return null
  }

  if (product.myOrderId) {
    return { kind: 'my-order' as const, label: '查看我的訂單（待付訂金）', icon: 'i-lucide-receipt' }
  }

  if (product.canPurchase) {
    return { kind: 'order' as const, label: '送出訂單', icon: 'i-lucide-shopping-bag' }
  }

  if (product.myWaitlistId) {
    return {
      kind: 'queued' as const,
      label: product.waitlistPosition ? `候補中．第 ${product.waitlistPosition} 順位` : '候補中',
      icon: 'i-lucide-clock'
    }
  }

  if (product.canWaitlist) {
    return { kind: 'waitlist' as const, label: '排隊候補', icon: 'i-lucide-user-plus' }
  }

  if (product.status === 'sold') {
    return { kind: 'sold' as const, label: '已售完', icon: 'i-lucide-check-circle' }
  }

  if (product.priorityWindowActive) {
    return { kind: 'locked' as const, label: '候補優先購買時段', icon: 'i-lucide-lock' }
  }

  // 開賣前所有作品都是 available 但不能下單，不能落到下面的「保留中」
  if (isUpcoming.value && product.status === 'available') {
    return { kind: 'upcoming' as const, label: `${opensAtLabel.value} 開放預訂`, icon: 'i-lucide-calendar-clock' }
  }

  return { kind: 'locked' as const, label: '保留中', icon: 'i-lucide-lock' }
})

function onPrimaryAction() {
  const product = current.value
  const action = primaryAction.value

  if (!product || !action) {
    return
  }

  if (action.kind === 'order') {
    emit('order', product.id)
  } else if (action.kind === 'waitlist') {
    emit('waitlist', product.id)
  } else if (action.kind === 'my-order') {
    navigateTo('/me')
  }
}
</script>

<template>
  <div
    class="relative flex h-dvh w-full flex-col bg-paper text-neutral-800"
    :style="{ paddingTop: 'var(--market-safe-top)', paddingBottom: 'var(--market-safe-bottom)' }"
    @pointerdown="onOutsidePointerDown"
    @pointerup="onOutsidePointerUp"
    @pointercancel="outsideStart = null"
  >
    <!--
      頂部：進度線 + 品牌與活動名稱。
      圖示一律 18px（lucide 的線寬 2 縮到這個尺寸約等於 1.5px），
      觸控範圍 40px 但用負 margin 把圖示本體對齊頁面左右 20px 的邊界。
    -->
    <header class="relative z-20 shrink-0 touch-none px-5 pt-2.5">
      <div
        class="flex gap-[3px]"
        role="progressbar"
        :aria-valuenow="index + 1"
        :aria-valuemax="total"
      >
        <span
          v-for="(product, i) in props.products"
          :key="product.id"
          class="h-[2px] flex-1 overflow-hidden bg-neutral-200"
        >
          <span
            class="block h-full market-animated transition-all duration-300"
            :class="i === index ? 'bg-brand-600' : 'bg-brand-300'"
            :style="{ width: i <= index ? '100%' : '0%' }"
          />
        </span>
      </div>

      <!-- 開啟列表的按鈕移到圖片右下角，所以這一列只剩返回與標題 -->
      <div class="mt-1 grid grid-cols-[6.75rem_minmax(0,1fr)_6.75rem] items-center">
        <div class="-ml-[11px] flex">
          <button
            type="button"
            class="grid size-10 place-items-center text-neutral-600 transition-colors hover:text-neutral-900"
            aria-label="返回活動頁"
            @click="emit('back')"
          >
            <UIcon
              name="i-lucide-chevron-left"
              class="size-[18px]"
            />
          </button>
        </div>

        <div class="min-w-0 text-center leading-none">
          <p class="mr-[-0.34em] text-[10px] tracking-[0.34em] text-neutral-500">
            Tranquil Island
          </p>
          <p class="mt-1.5 truncate text-[13px] tracking-[0.1em] text-neutral-800">
            {{ props.market.title }}
          </p>
        </div>

        <!--
          全螢幕瀏覽器沒有站台導覽列，進來之後只有「返回」一條路。
          這裡補上回首頁與我的訂單，免得客人被困在市集裡。
        -->
        <div class="-mr-[9px] flex justify-end">
          <!-- 三顆 36px 並排（108px = 6.75rem），左右欄等寬，標題才會維持置中 -->
          <NotificationBell
            v-if="loggedIn"
            size="sm"
          />
          <NuxtLink
            to="/"
            class="grid size-9 place-items-center text-neutral-600 transition-colors hover:text-neutral-900"
            aria-label="回首頁"
          >
            <UIcon
              name="i-lucide-house"
              class="size-[18px]"
            />
          </NuxtLink>
          <NuxtLink
            to="/me"
            class="grid size-9 place-items-center text-neutral-600 transition-colors hover:text-neutral-900"
            aria-label="我的訂單"
          >
            <UIcon
              name="i-lucide-receipt"
              class="size-[18px]"
            />
          </NuxtLink>
        </div>
      </div>

      <ActionFeedback
        v-if="props.feedback"
        class="mt-2 !mb-0"
        :feedback="props.feedback"
        :on-dismiss="props.onDismissFeedback"
      />
    </header>

    <!--
      手勢層。Desktop 用 max-w 限制中央內容寬度，不是把手機畫面直接放大（需求 4.1）。
      market-gesture-surface 負責關掉瀏覽器的預設觸控行為與 Safari 邊緣返回。
    -->
    <div
      ref="surface"
      class="market-gesture-surface relative z-10 mx-auto flex w-full max-w-md flex-1 items-center justify-center overflow-hidden sm:max-w-lg lg:max-w-xl"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @contextmenu.prevent
    >
      <!--
        只掛一個 MarketZoomImage 並換 src，不隨 v-for 重建：
        ref 放進 v-for 會變成陣列，而且每切一次就重建元件，縮放狀態與動畫都會跳掉。
      -->
      <div
        class="absolute inset-x-0 inset-y-2 market-animated transition-opacity duration-150"
        :class="switching ? 'opacity-0' : 'opacity-100'"
      >
        <MarketZoomImage
          ref="zoomRef"
          :src="currentSrc"
          :alt="current?.name ?? ''"
          priority="eager"
          @zoom-change="zoomed = $event"
          @loaded="photoLoaded = true"
        />
      </div>

      <MarketZoomHint
        :ready="photoLoaded"
        :zoomed="zoomed"
      />

      <!-- 前後各一件先下載，但不佔版面也不接手勢 -->
      <img
        v-for="src in preloadSrcs"
        :key="src"
        :src="src"
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        class="pointer-events-none absolute size-px opacity-0"
      >

      <!-- 左右點擊區。中間 40% 留空，不會蓋到底部按鈕（需求 5.4 第 5 點） -->
      <div class="pointer-events-none absolute inset-0 flex justify-between">
        <span
          class="h-full w-[30%]"
          :class="canGoPrev(index) && !zoomed ? 'opacity-100' : 'opacity-0'"
        />
        <span
          class="h-full w-[30%]"
          :class="canGoNext(index, total) && !zoomed ? 'opacity-100' : 'opacity-0'"
        />
      </div>

      <!--
        開啟商品列表。疊在照片右下角：暖白半透明底 + 一條細框，不用陰影，
        深淺照片上都讀得到，又不會像浮在照片上的 App 按鈕。
        pointerdown / pointerup 必須 .stop：它落在右側的切換商品點擊區內，
        不擋住事件的話按一下會同時跳到下一件。
      -->
      <button
        type="button"
        aria-label="開啟商品列表"
        class="absolute bottom-3 right-5 z-20 grid size-9 place-items-center rounded-sm border border-neutral-800/10 bg-paper/80 text-neutral-600 backdrop-blur-sm transition-colors hover:bg-paper hover:text-neutral-900 active:bg-paper-deep"
        @pointerdown.stop
        @pointerup.stop
        @click.stop="sheetOpen = true"
      >
        <UIcon
          name="i-lucide-layout-grid"
          class="size-4"
        />
      </button>
    </div>

    <!--
      商品資訊 + 操作。版面由上而下：編號與狀態（最輕）→ 作品名稱（主角）→
      價格（第二焦點）→ 開賣提示 → 三顆按鈕。名稱用 300 字重加大字距，
      價格數字放大、「NT$」與訂金縮小，同一行裡就分出三個層級。
    -->
    <footer
      v-if="current"
      class="relative z-20 shrink-0 touch-none select-none bg-paper px-5 pb-3 pt-5"
    >
      <div class="mx-auto w-full max-w-md sm:max-w-lg lg:max-w-xl">
        <div class="flex min-h-[1.375rem] items-center justify-between gap-3">
          <!-- 左上角：分類（有的話）與作品編號。分類稍微深一點，編號維持低調 -->
          <p
            v-if="current.category || current.code"
            class="flex min-w-0 items-center gap-2 text-[10.5px] tracking-[0.18em] text-neutral-500"
          >
            <span
              v-if="current.category"
              class="truncate text-[11px] text-neutral-700"
            >{{ current.category.name }}</span>
            <span
              v-if="current.category && current.code"
              class="h-2.5 w-px shrink-0 bg-neutral-300"
              aria-hidden="true"
            />
            <span
              v-if="current.code"
              class="whitespace-nowrap"
            >作品編號 {{ current.code }}</span>
          </p>
          <span
            class="market-badge ml-auto"
            :class="statusTone[current.status]"
          >
            {{ statusBadge }}
          </span>
        </div>

        <h1 class="mt-2 line-clamp-2 text-[1.3125rem] font-light leading-[1.4] tracking-[0.06em] text-neutral-900">
          {{ current.name }}
        </h1>

        <p class="mt-3 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
          <MarketPrice
            :price="current.price"
            :original-price="current.specifications?.originalPrice"
          />
          <span class="text-[11px] tracking-[0.08em] text-neutral-500">訂金 NT$ {{ current.deposit.toLocaleString('zh-TW') }}</span>
          <span
            v-if="(current.quantity ?? 1) > 1"
            class="text-[11px] tracking-[0.08em] text-neutral-500"
          >共 {{ current.quantity }} 個．每人限購 1 個</span>
        </p>

        <!-- 開賣前：只說還不能訂，並給客人詢問細節的管道。開放時間只出現在下面的按鈕上 -->
        <div
          v-if="isUpcoming"
          class="market-note mt-5"
        >
          <p>尚未開放訂購，</p>
          <a
            :href="contact.url"
            target="_blank"
            rel="noopener noreferrer"
          >
            <UIcon
              name="i-simple-icons-instagram"
              class="size-3.5"
            />
            如果需要了解細節，請到{{ contact.shortLabel }}私訊詢問
            <UIcon
              name="i-lucide-arrow-up-right"
              class="size-3.5"
            />
          </a>
        </div>

        <!--
          開賣前提醒：只有「還沒開賣、而且作品開放預訂」才有意義。
          提醒是追蹤的附加選項（預設關閉），按下去會一併追蹤這件作品。
          提醒只會在客人開著網站、開賣前 30 分鐘內出現在鈴鐺 —— 不會寄信或推播，這裡也不暗示會。
        -->
        <button
          v-if="isUpcoming && current.status === 'available'"
          type="button"
          class="market-remind mt-3"
          :data-active="current.remindBeforeOpen"
          :aria-pressed="current.remindBeforeOpen"
          @click="emit('remind', current.id)"
        >
          <UIcon
            :name="current.remindBeforeOpen ? 'i-lucide-bell-ring' : 'i-lucide-bell'"
            class="size-3.5"
          />
          {{ current.remindBeforeOpen ? '開賣前 30 分鐘會在通知提醒你' : '開賣前 30 分鐘提醒我' }}
        </button>

        <!-- 三顆同高（44px）同圓角：追蹤與詳細資訊是細框次要，主要動作用品牌綠並佔滿剩餘寬度 -->
        <div class="mt-5 flex items-stretch gap-2">
          <button
            type="button"
            class="market-btn market-btn--quiet market-btn--icon shrink-0"
            :data-active="current.isFollowing"
            :aria-label="current.isFollowing ? '取消追蹤' : '追蹤這件作品'"
            @click="emit('follow', current.id)"
          >
            <MarketHeart
              :filled="current.isFollowing"
              class="size-[18px]"
              :class="current.isFollowing ? 'text-brand-700' : ''"
            />
          </button>
          <button
            type="button"
            class="market-btn market-btn--quiet shrink-0"
            aria-label="查看商品詳細資訊"
            @click="detailOpen = true"
          >
            詳細資訊
          </button>
          <button
            type="button"
            class="market-btn market-btn--primary min-w-0 flex-1"
            :data-kind="primaryAction?.kind"
            :disabled="primaryAction?.kind === 'sold' || primaryAction?.kind === 'locked' || primaryAction?.kind === 'queued' || primaryAction?.kind === 'upcoming'"
            @click="onPrimaryAction"
          >
            <UIcon
              v-if="primaryAction?.icon"
              :name="primaryAction.icon"
              class="size-4 shrink-0 max-[389px]:hidden"
            />
            {{ primaryAction?.label }}
          </button>
        </div>

        <button
          type="button"
          class="mx-auto mt-3 flex w-full items-center justify-center gap-1 text-[10.5px] tracking-[0.2em] text-neutral-500 transition-colors hover:text-neutral-800"
          aria-label="開啟商品列表"
          @click="sheetOpen = true"
        >
          <UIcon
            name="i-lucide-chevron-up"
            class="size-3.5"
          />
          上滑查看本次全部作品
        </button>
      </div>
    </footer>

    <MarketSnapshotSheet
      :open="sheetOpen"
      :products="props.products"
      :current-index="index"
      :viewed="viewed"
      :categories="props.categories"
      :active-category="props.activeCategory"
      :uncategorized-count="props.uncategorizedCount"
      :following-count="props.followingCount"
      @select="goTo($event); sheetOpen = false"
      @select-category="emit('selectCategory', $event)"
      @close="sheetOpen = false"
    />

    <MarketProductDetail
      :open="detailOpen"
      :product="current"
      @close="detailOpen = false"
    />
  </div>
</template>
