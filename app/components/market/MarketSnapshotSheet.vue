<script setup lang="ts">
import type { MarketProduct } from '~/stores/market'

/**
 * 商品快照列表（需求 5.3）。
 *
 * 高度刻意只佔畫面下半部：
 * 需求要求「不能遮蔽所有操作，也不能讓使用者失去目前瀏覽位置」，
 * 所以目前這件商品的照片在列表開啟時仍然看得見。
 *
 * 上半部不加任何遮罩。先前有一層 15% 的暗色蓋在畫面上方 45%，
 * 在照片中間留下一條看得見的水平分界，像是多了一層半透明的東西。
 * 點上半部（照片）一樣會關閉列表，不需要靠遮罩暗示。
 */
const props = defineProps<{
  open: boolean
  /** 已經依分類篩選過的清單 */
  products: MarketProduct[]
  currentIndex: number
  viewed: Set<number>
  categories?: Array<{ id: string, name: string, slug: string, productCount: number }>
  /** 目前選的分類代稱；OTHER_CATEGORY 代表「其他（未分類）」，null 代表全部 */
  activeCategory?: string | null
  uncategorizedCount?: number
  /** 這場市集裡我追蹤的作品數（不受目前篩選影響），大於 0 才會出現「追蹤中」膠囊 */
  followingCount?: number
}>()

const emit = defineEmits<{
  select: [number]
  close: []
  selectCategory: [string | null]
}>()

const categories = computed(() => props.categories ?? [])
const uncategorizedCount = computed(() => props.uncategorizedCount ?? 0)
const followingCount = computed(() => props.followingCount ?? 0)

/**
 * 分類膠囊。
 *
 * 「全部」永遠排第一而且預設選它 —— 客人不該為了開始看東西先做一次選擇。
 * 件數只標在「全部」和「追蹤中」；分類膠囊只放名稱，畫面比較乾淨。
 */
const chips = computed(() => {
  const total = categories.value.reduce((sum, category) => sum + category.productCount, 0)
    + uncategorizedCount.value

  const items: Array<{ key: string, label: string, count?: number, value: string | null }> = [
    { key: 'all', label: '全部', count: total, value: null as string | null }
  ]

  // 「追蹤中」緊接在「全部」後面：它是客人自己的檢視，不是店家的分類。
  // 正在看這個檢視時，就算最後一件被取消追蹤也要留著，膠囊不能在手指底下消失。
  if (followingCount.value > 0 || props.activeCategory === FOLLOWING_CATEGORY) {
    items.push({
      key: FOLLOWING_CATEGORY,
      label: '追蹤中',
      count: followingCount.value,
      value: FOLLOWING_CATEGORY as string | null
    })
  }

  items.push(...categories.value.map(category => ({
    key: category.slug,
    label: category.name,
    value: category.slug as string | null
  })))

  // 未分類的作品要看得見，不能因為沒分類就從畫面上消失
  if (uncategorizedCount.value > 0) {
    items.push({
      key: OTHER_CATEGORY,
      label: '其他',
      value: OTHER_CATEGORY as string | null
    })
  }

  return items
})

const marketImage = useMarketImage()

const activeKey = computed(() => props.activeCategory ?? 'all')

const scroller = ref<HTMLElement | null>(null)
const itemRefs = ref<HTMLElement[]>([])

/** 開啟時把目前商品捲到可視範圍，使用者才不會迷失位置 */
watch(() => [props.open, props.currentIndex] as const, async ([open]) => {
  if (!open) {
    return
  }

  await nextTick()
  itemRefs.value[props.currentIndex]?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    inline: 'center',
    block: 'nearest'
  })
}, { immediate: true })

function onSelect(index: number) {
  // 點目前這件就是關閉列表（需求 5.3）
  if (index === props.currentIndex) {
    emit('close')

    return
  }

  emit('select', index)
}

const statusTone: Record<MarketProduct['status'], string> = {
  available: 'bg-primary-500/90 text-white',
  reserved: 'bg-amber-500/90 text-white',
  sold: 'bg-neutral-700/90 text-white'
}

/* 拖曳把手：向下拖超過 60px 就關閉 */
const dragStartY = ref<number | null>(null)
const dragOffset = ref(0)

function onHandleDown(event: PointerEvent) {
  dragStartY.value = event.clientY
  dragOffset.value = 0;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onHandleMove(event: PointerEvent) {
  if (dragStartY.value === null) {
    return
  }

  dragOffset.value = Math.max(0, event.clientY - dragStartY.value)
}

function onHandleUp() {
  if (dragStartY.value === null) {
    return
  }

  if (dragOffset.value > 60) {
    emit('close')
  }

  dragStartY.value = null
  dragOffset.value = 0
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="market-animated transition-opacity duration-200"
      leave-active-class="market-animated transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="props.open"
        class="fixed inset-0 z-40"
        @click.self="emit('close')"
      >
        <Transition
          enter-active-class="market-animated transition-transform duration-300 ease-out"
          leave-active-class="market-animated transition-transform duration-200 ease-in"
          enter-from-class="translate-y-full"
          leave-to-class="translate-y-full"
          appear
        >
          <section
            v-if="props.open"
            class="absolute inset-x-0 bottom-0 rounded-t-xl border-t border-neutral-200 bg-paper text-neutral-900 shadow-[0_-6px_20px_rgba(74,73,66,0.08)]"
            :style="{
              transform: dragOffset ? `translateY(${dragOffset}px)` : undefined,
              paddingBottom: 'calc(1rem + var(--market-safe-bottom))'
            }"
            role="dialog"
            aria-label="本次活動商品快照"
          >
            <div
              class="flex justify-center py-3 cursor-grab active:cursor-grabbing"
              style="touch-action: none"
              @pointerdown="onHandleDown"
              @pointermove="onHandleMove"
              @pointerup="onHandleUp"
              @pointercancel="onHandleUp"
            >
              <span class="h-1.5 w-12 rounded-full bg-neutral-300" />
            </div>

            <header class="flex items-center justify-between px-5 pb-3">
              <h2 class="text-sm tracking-wide text-neutral-500">
                <template v-if="activeKey === 'all'">
                  本次作品 {{ props.products.length }} 件
                </template>
                <template v-else>
                  {{ chips.find(chip => chip.key === activeKey)?.label }}．{{ props.products.length }} 件
                </template>
              </h2>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                aria-label="關閉商品列表"
                @click="emit('close')"
              />
            </header>

            <!--
              分類膠囊。touch-action: pan-x 讓這一列走瀏覽器原生水平捲動，
              事件不會冒泡到 viewer 的手勢層，自然不會誤切商品。
            -->
            <div
              v-if="chips.length > 1"
              class="flex gap-2 overflow-x-auto px-5 pb-3"
              style="touch-action: pan-x; scrollbar-width: none"
              role="group"
              aria-label="依分類篩選"
            >
              <button
                v-for="chip in chips"
                :key="chip.key"
                type="button"
                class="shrink-0 rounded-full border px-3 py-1.5 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                :class="chip.key === activeKey
                  ? 'border-primary-500 bg-primary-500 text-white'
                  : 'border-neutral-200 text-neutral-600 hover:border-neutral-300'"
                :aria-pressed="chip.key === activeKey"
                @click="emit('selectCategory', chip.key === activeKey ? null : chip.value)"
              >
                <MarketHeart
                  v-if="chip.key === FOLLOWING_CATEGORY"
                  filled
                  class="mr-1 -mt-px inline-block size-3 align-middle"
                />
                {{ chip.label }}
                <span
                  v-if="chip.count !== undefined"
                  class="ml-1 tabular-nums opacity-70"
                >{{ chip.count }}</span>
              </button>
            </div>

            <!--
              網格而不是單列：50 件排成一列是 6,200px，375px 的手機上要滑 17 個螢幕。
              touch-action: pan-y 讓它走原生的垂直捲動。
            -->
            <div
              ref="scroller"
              class="grid max-h-[46vh] grid-cols-3 gap-3 overflow-y-auto px-5 pb-4 sm:grid-cols-4"
              style="touch-action: pan-y; scrollbar-width: none"
            >
              <p
                v-if="props.products.length === 0"
                class="col-span-full py-10 text-center text-sm text-neutral-500"
              >
                這個分類目前沒有作品。
              </p>

              <button
                v-for="(product, index) in props.products"
                :key="product.id"
                :ref="el => { if (el) itemRefs[index] = el as HTMLElement }"
                type="button"
                class="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 rounded-xl"
                :aria-current="index === props.currentIndex ? 'true' : undefined"
                @click="onSelect(index)"
              >
                <div
                  class="relative aspect-square overflow-hidden rounded-xl bg-neutral-100 ring-2 transition-all"
                  :class="index === props.currentIndex ? 'ring-primary-500' : 'ring-transparent'"
                >
                  <img
                    v-if="product.images[0]?.src"
                    :src="marketImage(product.images[0].src, MARKET_IMAGE_WIDTH.thumb)"
                    :alt="product.name"
                    loading="lazy"
                    decoding="async"
                    class="size-full object-cover"
                    :class="props.viewed.has(index) || index === props.currentIndex ? '' : 'opacity-60'"
                  >
                  <!-- 這幾個標記都疊在照片上，照片深淺不一，所以維持實色底 + 白字 -->
                  <span
                    class="absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] leading-none"
                    :class="statusTone[product.status]"
                  >
                    {{ (product.quantity ?? 1) > 1 && product.status === 'available' ? `剩 ${product.remaining}` : product.statusLabel }}
                  </span>
                  <!-- 追蹤標記。放右下角，不跟左上的狀態打架 -->
                  <span
                    v-if="product.isFollowing"
                    class="absolute bottom-1 right-1 rounded-full bg-white/85 p-1"
                    aria-label="已追蹤"
                    title="已追蹤"
                  >
                    <MarketHeart
                      filled
                      class="size-3 text-brand-700"
                    />
                  </span>
                </div>
                <p class="mt-2 truncate text-xs text-neutral-800">
                  {{ product.name }}
                </p>
                <p class="text-xs text-neutral-500">
                  <MarketPrice
                    :price="product.price"
                    :original-price="product.specifications?.originalPrice"
                    amount-class="text-[13px]"
                    class="!justify-start"
                  />
                </p>
              </button>
            </div>
          </section>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>
