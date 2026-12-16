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
const { feedback, succeed, fail, inform, clear: clearFeedback } = useActionFeedback()
const marketStore = useMarketStore()
const { loggedIn } = useUserSession()
const loginLink = useLoginLink()

const marketId = computed(() => String(route.params.marketId))

// 記住瀏覽到哪（含分類篩選），「我的訂單」的返回鍵會帶客人回到這裡
const { remember } = useMarketReturn()
watch(() => route.fullPath, path => remember(path), { immediate: true })

const { error: loadError } = await useAsyncData(
  () => `market-${marketId.value}`,
  () => marketStore.fetchMarket(marketId.value)
)

if (loadError.value) {
  throw createError({ statusCode: 404, statusMessage: '找不到這場市集', fatal: true })
}

useSeoMeta({
  title: () => marketStore.currentMarket?.title ?? '線上市集',
  description: () => marketStore.currentMarket?.description ?? '清嶼手記線上市集'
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
const activeCategory = computed(() => normalizeCategoryQuery(
  route.query.c,
  marketStore.categories.map(category => category.slug),
  marketStore.uncategorizedCount > 0
))

const visibleProducts = computed(() => filterByCategory(marketStore.products, activeCategory.value))

function selectCategory(value: string | null) {
  router.push({ query: { ...route.query, c: value ?? undefined } })
}

// 登入後把未登入期間暫存的追蹤搬進帳號（需求 7）
onMounted(async () => {
  if (!loggedIn.value) {
    return
  }

  const synced = await marketStore.syncGuestFollows()

  if (synced > 0) {
    await marketStore.refreshStatuses(marketId.value)
    succeed(`已將 ${synced} 件追蹤的作品同步到你的帳號`)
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

function requireLogin(): boolean {
  if (loggedIn.value) {
    return true
  }

  inform('請先登入才能繼續', '登入後會回到這一件作品')
  navigateTo(loginLink.value, { external: true })

  return false
}

async function onFollow(productId: string) {
  try {
    const result = await marketStore.toggleFollow(productId, loggedIn.value)

    /*
     * 追蹤與否看愛心就知道了，不必再用文字說一次。
     * 只有「未登入時追蹤只存在這個瀏覽器」這件事看不出來，才需要講。
     */
    if (result.guest && result.following) {
      inform('已加入追蹤', '目前存在這個瀏覽器，登入後會自動同步到你的帳號')
    } else {
      clearFeedback()
    }
  } catch {
    fail(marketStore.error ?? '操作失敗')
  }
}

function onOrder(productId: string) {
  if (!requireLogin()) {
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
  if (!requireLogin()) {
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
      :feedback="feedback"
      :on-dismiss-feedback="clearFeedback"
      @back="goBack"
      @follow="onFollow"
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
              <dd>NT$ {{ confirmProduct.price.toLocaleString('zh-TW') }}</dd>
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
