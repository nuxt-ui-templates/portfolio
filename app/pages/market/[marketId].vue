<script setup lang="ts">
import type { MarketOrder } from '~/stores/market'

definePageMeta({ layout: 'immersive' })

const route = useRoute()
const router = useRouter()
/**
 * 全螢幕瀏覽器沒有一般版面可以放訊息，所以狀態列交給 viewer 畫在頂部。
 * 大部分動作其實看得到結果（愛心會填滿、狀態標籤會改），這裡只留
 * 真正需要說明的事：錯誤、候補順位、未登入時追蹤只存在這個瀏覽器。
 */
const { feedback, succeed, fail, clear: clearFeedback } = useActionFeedback()
const marketStore = useMarketStore()
const { loggedIn } = useUserSession()
const guestFollows = useGuestFollows()

const marketId = computed(() => String(route.params.marketId))

// 記住瀏覽到哪（含分類篩選），「我的訂單」的返回鍵會帶客人回到這裡
const { remember } = useMarketReturn()
watch(() => route.fullPath, path => remember(path), { immediate: true })

const { error: loadError } = await useAsyncData(
  () => `market-${marketId.value}`,
  () => marketStore.fetchMarket(marketId.value)
)

if (loadError.value) {
  // 只有伺服器明確說沒有（404，或網址的 id 格式不對 400）才算找不到。
  // 冷啟動、逾時、資料庫一時連不上也報 404 的話，客人會以為市集被下架了
  const notFound = [400, 404].includes(loadError.value.statusCode ?? 0)

  throw createError({
    statusCode: notFound ? 404 : 503,
    statusMessage: notFound ? '找不到這場市集' : '市集暫時連不上，請重新整理再試一次',
    fatal: true
  })
}

useSeoMeta({
  title: () => marketStore.currentMarket?.title ?? '線上市集',
  description: () => marketStore.currentMarket?.description ?? 'Tranquil Island 線上市集'
})

/* ---------------------------------------------------------------- */
/*  分類篩選                                                         */
/* ---------------------------------------------------------------- */

/**
 * 目前選的分類以網址為準（?c=senya），不另外存一份 state。
 *
 * 這樣「只看森野」這個畫面才貼得給朋友，按上一頁也會回到上一個分類
 * 而不是直接離開市集。不認得的代稱（例如分類改名後的舊連結）
 * 會被收斂成「全部」，不報錯也不給一片空白。
 */
/**
 * 「追蹤中」檢視。
 *
 * followingCount 是整場市集的追蹤數（不受目前篩選影響），決定膠囊要不要出現。
 * followingSnapshot 是切進這個檢視那一刻的名單：在檢視裡取消追蹤，
 * 那件作品要留在原地（愛心變空心），而不是立刻從眼前消失、畫面跳到別件。
 */
const followingCount = computed(() => marketStore.products.filter(product => product.isFollowing).length)
const followingSnapshot = ref<ReadonlySet<string>>(new Set())

watch(() => route.query.c, (value) => {
  if (String(Array.isArray(value) ? value[0] : value ?? '') === FOLLOWING_CATEGORY) {
    followingSnapshot.value = new Set(
      marketStore.products.filter(product => product.isFollowing).map(product => product.id)
    )
  }
}, { immediate: true })

const activeCategory = computed(() => normalizeCategoryQuery(
  route.query.c,
  marketStore.categories.map(category => category.slug),
  marketStore.uncategorizedCount > 0,
  followingCount.value > 0 || followingSnapshot.value.size > 0
))

const visibleProducts = computed(() =>
  filterByCategory(marketStore.products, activeCategory.value, followingSnapshot.value)
)

/**
 * 從登入頁回來時要停在登入前那一件（?p=）。
 * 只在進頁面時讀一次：之後viewer 自己管目前是哪一件，網址上的 p 用完就拿掉，
 * 免得滑到別件之後網址還指著舊的那件。
 */
const initialProductId = typeof route.query.p === 'string' ? route.query.p : null

onMounted(() => {
  if (route.query.p !== undefined) {
    const { p: _consumed, ...rest } = route.query

    router.replace({ query: rest })
  }
})

function selectCategory(value: string | null) {
  router.push({ query: { ...route.query, c: value ?? undefined } })
}

// 登入後把登入前按下的追蹤搬進帳號（需求 7）。愛心填滿就是結果，不另外講一次
onMounted(async () => {
  if (!loggedIn.value) {
    return
  }

  const synced = await marketStore.syncGuestFollows()

  if (synced > 0) {
    await marketStore.refreshStatuses(marketId.value)
  }
})

/* ---------------------------------------------------------------- */
/*  下單確認流程                                                     */
/* ---------------------------------------------------------------- */

const confirmProductId = ref<string | null>(null)
const placing = ref(false)
const placedOrder = ref<MarketOrder | null>(null)

const confirmProduct = computed(() =>
  marketStore.products.find(product => product.id === confirmProductId.value) ?? null
)

/**
 * 需要帳號的動作（追蹤、下單、候補）一律直接帶去登入，不是跳出一段說明。
 * 登入完會回到同一個畫面、同一件作品（?p=），保留分類篩選。
 */
function requireLogin(productId: string): boolean {
  if (loggedIn.value) {
    return true
  }

  const back = router.resolve({ query: { ...route.query, p: productId } }).fullPath

  navigateTo(`/auth/google?redirect=${encodeURIComponent(back)}`, { external: true })

  return false
}

async function onFollow(productId: string) {
  if (!requireLogin(productId)) {
    // 先記下是哪一件：登入回來後 syncGuestFollows 會自動把它變成帳號的追蹤，不必再點一次
    guestFollows.toggle(productId, true)

    return
  }

  try {
    await marketStore.toggleFollow(productId, true)
    clearFeedback()
  } catch {
    fail(marketStore.error ?? '操作失敗')
  }
}

/** 開賣前 30 分鐘提醒的開關。提醒要掛在帳號上，所以未登入時先帶去登入 */
async function onRemind(productId: string) {
  if (!requireLogin(productId)) {
    guestFollows.toggle(productId, true)

    return
  }

  const product = marketStore.products.find(item => item.id === productId)

  try {
    await marketStore.setReminder(productId, !(product?.remindBeforeOpen ?? false))
    clearFeedback()
  } catch {
    fail(marketStore.error ?? '操作失敗')
  }
}

function onOrder(productId: string) {
  if (!requireLogin(productId)) {
    return
  }

  confirmProductId.value = productId
}

async function confirmOrder() {
  if (!confirmProductId.value) {
    return
  }

  placing.value = true

  try {
    const order = await marketStore.placeOrder(confirmProductId.value)
    confirmProductId.value = null
    placedOrder.value = order
  } catch {
    // 搶輸的情況 store 已經把商品狀態改成保留中，這裡只要說明原因
    confirmProductId.value = null
    fail(marketStore.error ?? '下單失敗', '可以改為加入候補排隊，有機會在釋出時收到通知')
  } finally {
    placing.value = false
  }
}

async function onWaitlist(productId: string) {
  if (!requireLogin(productId)) {
    return
  }

  try {
    const entry = await marketStore.joinWaitlist(productId)

    succeed('已加入候補名單', entry.position ? `目前是第 ${entry.position} 順位` : undefined)
  } catch {
    fail(marketStore.error ?? '加入候補失敗')
  }
}

function goBack() {
  if (window.history.length > 1) {
    router.back()

    return
  }

  navigateTo('/market')
}
</script>

<template>
  <div>
    <div
      v-if="marketStore.productsLoading && marketStore.products.length === 0"
      class="flex h-dvh items-center justify-center bg-white text-neutral-400"
    >
      <UIcon
        name="i-lucide-loader-circle"
        class="size-6 animate-spin"
      />
    </div>

    <div
      v-else-if="marketStore.products.length === 0"
      class="flex h-dvh flex-col items-center justify-center gap-4 bg-white px-6 text-center text-neutral-500"
    >
      <UIcon
        name="i-lucide-package-open"
        class="size-8"
      />
      <p class="text-sm">
        這場市集還沒有上架任何作品。
      </p>
      <UButton
        to="/market"
        color="neutral"
        variant="outline"
      >
        回到市集列表
      </UButton>
    </div>

    <MarketStoryViewer
      v-else-if="marketStore.currentMarket"
      :market="marketStore.currentMarket"
      :products="visibleProducts"
      :categories="marketStore.categories"
      :active-category="activeCategory"
      :uncategorized-count="marketStore.uncategorizedCount"
      :following-count="followingCount"
      :initial-product-id="initialProductId"
      :feedback="feedback"
      :on-dismiss-feedback="clearFeedback"
      @back="goBack"
      @follow="onFollow"
      @remind="onRemind"
      @order="onOrder"
      @waitlist="onWaitlist"
      @select-category="selectCategory"
    />

    <!-- 下單前確認：金額與訂金必須在送出前就讓人看清楚 -->
    <UModal
      :open="Boolean(confirmProduct)"
      title="確認送出訂單"
      @update:open="value => { if (!value) confirmProductId = null }"
    >
      <template #body>
        <div
          v-if="confirmProduct"
          class="space-y-4"
        >
          <div class="flex gap-4">
            <img
              v-if="confirmProduct.images[0]?.src"
              :src="confirmProduct.images[0].src"
              :alt="confirmProduct.name"
              class="size-20 shrink-0 rounded-lg object-cover"
            >
            <div class="min-w-0">
              <p class="truncate">
                {{ confirmProduct.name }}
              </p>
              <p
                v-if="confirmProduct.code"
                class="text-xs text-neutral-500"
              >
                作品編號 {{ confirmProduct.code }}
              </p>
            </div>
          </div>

          <dl class="space-y-2 rounded-lg bg-neutral-50 p-4 text-sm dark:bg-neutral-900">
            <div class="flex justify-between">
              <dt class="text-neutral-500">
                作品金額
              </dt>
              <dd>
                <MarketPrice
                  :price="confirmProduct.price"
                  :original-price="confirmProduct.specifications?.originalPrice"
                  amount-class="text-sm"
                />
              </dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-neutral-500">
                應付訂金
              </dt>
              <dd class="text-primary-600 dark:text-primary-400">
                NT$ {{ confirmProduct.deposit.toLocaleString('zh-TW') }}
              </dd>
            </div>
          </dl>

          <p class="text-xs leading-relaxed text-neutral-500">
            送出後這件作品會為你保留，並需要在
            {{ marketStore.currentMarket?.depositDueHours ?? 48 }} 小時內完成訂金匯款。
            匯款後請回到「我的訂單」填寫帳號末五碼，我們核對入帳後會再與你聯繫。
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full gap-2">
          <UButton
            color="neutral"
            variant="outline"
            class="flex-1 justify-center"
            @click="confirmProductId = null"
          >
            再想想
          </UButton>
          <UButton
            color="primary"
            class="flex-1 justify-center"
            :loading="placing"
            @click="confirmOrder"
          >
            確認送出
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- 下單成功：直接把匯款資訊帶出來 -->
    <UModal
      :open="Boolean(placedOrder)"
      title="訂單已成立，請完成訂金付款"
      @update:open="value => { if (!value) placedOrder = null }"
    >
      <template #body>
        <div
          v-if="placedOrder"
          class="space-y-4 text-sm"
        >
          <dl class="space-y-2">
            <div class="flex justify-between">
              <dt class="text-neutral-500">
                訂單編號
              </dt>
              <dd class="font-mono text-xs">
                {{ placedOrder.id.slice(0, 8).toUpperCase() }}
              </dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-neutral-500">
                作品
              </dt>
              <dd>{{ placedOrder.productName }}</dd>
            </div>
            <div class="flex justify-between">
              <dt class="text-neutral-500">
                應付訂金
              </dt>
              <dd class="text-primary-600 dark:text-primary-400">
                NT$ {{ placedOrder.deposit.toLocaleString('zh-TW') }}
              </dd>
            </div>
            <div
              v-if="placedOrder.expiresAt"
              class="flex justify-between"
            >
              <dt class="text-neutral-500">
                付款期限
              </dt>
              <dd>{{ new Date(placedOrder.expiresAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) }}</dd>
            </div>
          </dl>

          <MarketBankInfo />

          <MarketPurchaseTerms />
        </div>
      </template>

      <template #footer>
        <div class="flex w-full gap-2">
          <UButton
            color="neutral"
            variant="outline"
            class="flex-1 justify-center"
            @click="placedOrder = null"
          >
            繼續逛市集
          </UButton>
          <UButton
            to="/me"
            color="primary"
            class="flex-1 justify-center"
          >
            前往填寫匯款資料
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
