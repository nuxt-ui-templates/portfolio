<script setup lang="ts">
import type { MarketOrder } from '~/stores/market'

/**
 * 我的訂單（個人頁，需求 11）。
 *
 * 分頁刻意分開而不是混成一張清單：
 * 「我訂購的」「我只是追蹤的」「我正在排隊的」在使用者心裡是完全不同的承諾，
 * 混在一起最容易讓人以為追蹤就等於買到了。
 * 「寄貨單」獨立一頁，是因為它跨多筆訂單 —— 掛在任何一筆訂單底下都會讓人
 * 以為要一件一件各填一次。
 */
const marketStore = useMarketStore()
const { loggedIn } = useUserSession()
const loginLink = useLoginLink()
/** 不用彈出式通知：結果寫在版面裡的狀態列（見 useActionFeedback） */
const { feedback, succeed, fail, clear: clearFeedback } = useActionFeedback()

useSeoMeta({ title: '我的訂單', robots: 'noindex' })

type TabKey = 'orders' | 'shipping' | 'follows' | 'waitlist'

const TAB_KEYS: TabKey[] = ['orders', 'shipping', 'follows', 'waitlist']

/** 通知會帶 ?tab=shipping 之類的連結過來；不認得的值一律回到第一個分頁 */
const requestedTab = useRoute().query.tab
const tab = ref<TabKey>(TAB_KEYS.find(key => key === requestedTab) ?? 'orders')

/** 剛剛瀏覽的市集頁（含分類篩選）。返回鍵帶客人回到那裡，沒有紀錄就回市集首頁 */
const { backTo } = useMarketReturn()

/**
 * 這一頁的資料全部需要登入者的 cookie，所以一律在客戶端載入。
 *
 * 原本是在 setup 裡直接 await。SSR 時 Nuxt 的內部 $fetch 不會帶上瀏覽器的
 * session cookie，伺服器端打 /api/market/orders 會拿到 401，整頁因此變成
 * 錯誤頁 —— 已登入的人直接開網址（而不是從站內點進來）就會踩到。
 *
 * 這是私人頁面（robots: noindex），SSR 沒有任何好處，搬到客戶端最單純。
 */
const loading = ref(loggedIn.value)

onMounted(async () => {
  if (!loggedIn.value) {
    return
  }

  try {
    await Promise.all([
      marketStore.fetchMyOrders(),
      marketStore.fetchMyFollows(),
      marketStore.fetchMyWaitlist(),
      marketStore.fetchShipping()
    ])
  } catch {
    fail('資料載入失敗', '請重新整理頁面再試一次')
  } finally {
    loading.value = false
  }
})

/** 需求 11 要求的四個訂單區塊 */
const ORDER_GROUPS = [
  { key: 'pending_deposit', title: '待付訂金', hint: '請在期限前完成匯款並填寫末五碼' },
  { key: 'payment_submitted', title: '待人工核對', hint: '我們正在比對銀行入帳，核對完成會再通知你' },
  { key: 'deposit_confirmed', title: '已確認訂金', hint: '訂金已入帳，可以填寄貨單安排出貨了' },
  { key: 'completed', title: '已完成訂單', hint: '' }
] as const

const groupedOrders = computed(() =>
  ORDER_GROUPS.map(group => ({
    ...group,
    orders: marketStore.myOrders.filter(order => order.status === group.key)
  }))
)

const otherOrders = computed(() =>
  marketStore.myOrders.filter(order => order.status === 'expired' || order.status === 'cancelled')
)

/* ------------------------------------------------------------------ */
/*  匯款資料填寫                                                       */
/* ------------------------------------------------------------------ */

const paymentOrderId = ref<string | null>(null)
const submitting = ref(false)

function localDateTimeValue(date: Date) {
  // datetime-local 需要本地時間字串，直接用 toISOString 會變成 UTC
  const offset = date.getTimezoneOffset() * 60000

  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

const form = reactive({
  bankLast5: '',
  paidAmount: 0,
  paidAt: localDateTimeValue(new Date()),
  note: ''
})

const formError = ref<string | null>(null)

/**
 * 購買須知每場市集只要同意一次。
 * 這場已經送過任何一筆匯款資料，就代表同意過了。
 */
const needsTerms = computed(() => {
  const current = marketStore.myOrders.find(order => order.id === paymentOrderId.value)

  if (!current) {
    return false
  }

  return !marketStore.myOrders.some(order => order.marketId === current.marketId && order.payment)
})
const termsAccepted = ref(false)

function openPaymentForm(order: MarketOrder) {
  paymentOrderId.value = order.id
  form.bankLast5 = order.payment?.bankLast5 ?? ''
  form.paidAmount = order.payment?.paidAmount ?? order.deposit
  form.paidAt = localDateTimeValue(order.payment ? new Date(order.payment.paidAt) : new Date())
  form.note = order.payment?.note ?? ''
  formError.value = null
  termsAccepted.value = false
}

async function submitPayment() {
  if (!paymentOrderId.value) {
    return
  }

  if (needsTerms.value && !termsAccepted.value) {
    formError.value = '請先閱讀並勾選同意購買須知'

    return
  }

  if (!/^\d{5}$/.test(form.bankLast5.trim())) {
    formError.value = '請輸入匯款帳號末五碼（5 位數字）'

    return
  }

  if (!(form.paidAmount > 0)) {
    formError.value = '請輸入匯款金額'

    return
  }

  submitting.value = true
  formError.value = null

  try {
    await marketStore.submitPayment(paymentOrderId.value, {
      bankLast5: form.bankLast5.trim(),
      paidAmount: Number(form.paidAmount),
      paidAt: new Date(form.paidAt).toISOString(),
      note: form.note.trim()
    })

    paymentOrderId.value = null
    succeed('已收到你的匯款資料', '我們核對銀行入帳後會更新訂單狀態')
  } catch (error) {
    formError.value = (error as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? '送出失敗，請稍後再試'
  } finally {
    submitting.value = false
  }
}

async function cancelWaitlist(entryId: string) {
  try {
    await marketStore.cancelWaitlist(entryId)
    succeed('已取消候補')
  } catch {
    fail(marketStore.error ?? '取消失敗')
  }
}

function formatTime(value: string) {
  return new Date(value).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })
}

/** 細框小字徽章，樣式在 main.css 的 .market-badge */
const productStatusTone: Record<string, string> = {
  available: 'market-badge--available',
  reserved: 'market-badge--reserved',
  sold: 'market-badge--sold'
}

/**
 * 頁面標題已經叫「我的訂單」，第一個分頁就不再重複同樣的字。
 * 四個短標籤也讓 375px 寬度下每個分頁都有足夠的空間，不會擠壓換行。
 */
const tabs = computed<Array<{ key: TabKey, label: string, count: number }>>(() => [
  { key: 'orders', label: '訂單', count: marketStore.myOrders.length },
  { key: 'shipping', label: '寄貨單', count: marketStore.shipping?.eligibleOrders.length ?? 0 },
  { key: 'follows', label: '追蹤', count: marketStore.myFollows.length },
  { key: 'waitlist', label: '候補', count: marketStore.myWaitlist.length }
])
</script>

<template>
  <!--
    頁面上緣只留「固定導覽列的高度 + 一點呼吸」。導覽列是 fixed、不佔版面，
    上方的空間由 layout 的 pt-10 加這裡的 pt-10 組成（共 80px，導覽列底約 52px）。
    先前這裡是 py-20，上面空了 120px、下面又疊上 80px，才會顯得內容和頁尾都離得很遠。
  -->
  <div class="pb-10 pt-10 sm:pt-12">
    <NuxtLink
      :to="backTo"
      class="-ml-1 inline-flex h-9 items-center gap-1 pr-2 text-[12px] tracking-[0.12em] text-neutral-500 transition-colors hover:text-neutral-900"
    >
      <UIcon
        name="i-lucide-chevron-left"
        class="size-4"
      />
      返回市集
    </NuxtLink>

    <header class="mt-3">
      <p class="text-[10px] tracking-[0.34em] text-neutral-500">
        Tranquil Island
      </p>
      <h1 class="mt-2 text-[1.625rem] font-light leading-[1.3] tracking-[0.08em] text-neutral-900">
        我的訂單
      </h1>
    </header>

    <ActionFeedback
      compact
      :feedback="feedback"
      :on-dismiss="clearFeedback"
    />

    <div
      v-if="!loggedIn"
      class="mx-auto mt-4 max-w-xs py-10 text-center"
    >
      <p class="text-[13px] leading-[1.9] tracking-[0.06em] text-neutral-600">
        請先登入才能查看你的訂單、追蹤與候補。
      </p>
      <a
        :href="loginLink"
        class="market-btn market-btn--primary mt-6"
      >
        <UIcon
          name="i-simple-icons-google"
          class="size-4"
        />
        使用 Google 登入
      </a>
    </div>

    <template v-else>
      <div
        class="mt-7 grid grid-cols-4 border-b border-neutral-200"
        role="tablist"
        aria-label="我的訂單分類"
      >
        <button
          v-for="item in tabs"
          :key="item.key"
          type="button"
          role="tab"
          class="market-tab"
          :aria-selected="tab === item.key"
          @click="tab = item.key"
        >
          {{ item.label }}
          <span class="market-tab-count">{{ item.count }}</span>
        </button>
      </div>

      <p
        v-if="loading"
        class="py-10 text-center text-[13px] tracking-[0.1em] text-neutral-500"
      >
        載入中…
      </p>

      <template v-else>
        <!-- 我的訂單 -->
        <div
          v-if="tab === 'orders'"
          class="mt-7 space-y-9"
        >
          <MarketEmptyState
            v-if="marketStore.myOrders.length === 0"
            title="還沒有市集訂單。"
            description="看到喜歡的作品，開賣時就能直接下單。"
          />

          <section
            v-for="group in groupedOrders"
            v-show="group.orders.length > 0"
            :key="group.key"
          >
            <div class="mb-3">
              <h2 class="text-[15px] tracking-[0.08em] text-neutral-900">
                {{ group.title }}
              </h2>
              <p
                v-if="group.hint"
                class="mt-0.5 text-[12px] leading-[1.8] tracking-[0.04em] text-neutral-500"
              >
                {{ group.hint }}
              </p>
              <button
                v-if="group.key === 'deposit_confirmed'"
                type="button"
                class="mt-1.5 inline-flex items-center gap-1 text-[12px] tracking-[0.08em] text-brand-800 underline decoration-brand-300 underline-offset-[5px] transition-colors hover:decoration-brand-700"
                @click="tab = 'shipping'"
              >
                去填寄貨單
                <UIcon
                  name="i-lucide-arrow-right"
                  class="size-3.5"
                />
              </button>
            </div>

            <div class="border-b border-neutral-200">
              <article
                v-for="order in group.orders"
                :key="order.id"
                class="border-t border-neutral-200 py-4"
              >
                <div class="flex gap-4">
                  <img
                    v-if="order.productImage"
                    :src="order.productImage"
                    :alt="order.productName"
                    loading="lazy"
                    class="size-20 shrink-0 rounded-xs object-cover"
                  >
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-[15px] tracking-[0.04em] text-neutral-900">
                      {{ order.productName }}
                    </p>
                    <p class="mt-0.5 text-[11px] leading-[1.7] tracking-[0.06em] text-neutral-500">
                      {{ order.marketTitle }}．訂單 {{ order.id.slice(0, 8).toUpperCase() }}
                    </p>
                    <p class="mt-2 text-[14px] tracking-[0.04em] tabular-nums text-neutral-800">
                      NT$ {{ order.amount.toLocaleString('zh-TW') }}
                      <span class="text-[12px] text-neutral-500">
                        ．訂金 NT$ {{ order.deposit.toLocaleString('zh-TW') }}
                        <template v-if="order.received !== order.deposit">
                          ．{{ order.received >= order.amount ? '已全額付清' : `已收 NT$ ${order.received.toLocaleString('zh-TW')}` }}
                        </template>
                      </span>
                    </p>
                    <p
                      v-if="order.expiresAt && order.status === 'pending_deposit'"
                      class="mt-1 text-[12px] tracking-[0.04em] text-[#7a6232]"
                    >
                      付款期限 {{ formatTime(order.expiresAt) }}
                    </p>
                    <p
                      v-if="order.payment"
                      class="mt-1 text-[12px] leading-[1.8] tracking-[0.04em] text-neutral-500"
                    >
                      已填末五碼 {{ order.payment.bankLast5 }}．
                      匯款 NT$ {{ order.payment.paidAmount.toLocaleString('zh-TW') }}．
                      {{ formatTime(order.payment.paidAt) }}
                    </p>

                    <button
                      v-if="order.status === 'pending_deposit' || order.status === 'expired'"
                      type="button"
                      class="market-btn market-btn--primary market-btn--sm mt-3"
                      @click="openPaymentForm(order)"
                    >
                      {{ order.payment ? '重新填寫匯款資料' : '填寫匯款資料' }}
                    </button>
                  </div>
                </div>
              </article>
            </div>
          </section>

          <section v-if="otherOrders.length > 0">
            <h2 class="mb-3 text-[15px] tracking-[0.08em] text-neutral-500">
              已逾期 / 已取消
            </h2>
            <div class="border-b border-neutral-200">
              <article
                v-for="order in otherOrders"
                :key="order.id"
                class="flex items-center justify-between gap-4 border-t border-neutral-200 py-3.5 text-[13px]"
              >
                <span class="truncate text-neutral-500">{{ order.productName }}</span>
                <span class="market-badge market-badge--sold shrink-0">
                  {{ order.statusLabel }}
                </span>
              </article>
            </div>
          </section>

          <div v-if="groupedOrders.some(g => g.key === 'pending_deposit' && g.orders.length > 0)">
            <MarketBankInfo />
          </div>
        </div>

        <!-- 寄貨單 -->
        <div
          v-else-if="tab === 'shipping'"
          class="mt-7"
        >
          <MarketShippingForm />
        </div>

        <!-- 我的追蹤 -->
        <div
          v-else-if="tab === 'follows'"
          class="mt-7 space-y-5"
        >
          <p class="market-note">
            追蹤只是收藏，不會保留庫存，也不會取得購買優先權。追蹤的作品開賣時，右上角的通知會告訴你。
          </p>

          <MarketEmptyState
            v-if="marketStore.myFollows.length === 0"
            title="還沒有追蹤任何作品。"
            description="在市集裡點愛心，就會收藏在這裡。"
          />

          <div
            v-else
            class="border-b border-neutral-200"
          >
            <NuxtLink
              v-for="follow in marketStore.myFollows"
              :key="follow.id"
              :to="`/market/${follow.marketId}`"
              class="group flex items-center gap-4 border-t border-neutral-200 py-4"
            >
              <img
                v-if="follow.productImage"
                :src="follow.productImage"
                :alt="follow.productName"
                loading="lazy"
                class="size-16 shrink-0 rounded-xs object-cover"
              >
              <div class="min-w-0 flex-1">
                <p class="truncate text-[15px] tracking-[0.04em] text-neutral-900 group-hover:underline group-hover:decoration-neutral-300 group-hover:underline-offset-[5px]">
                  {{ follow.productName }}
                </p>
                <p class="mt-0.5 text-[12px] tracking-[0.04em] text-neutral-500">
                  {{ follow.marketTitle }}．<span class="whitespace-nowrap tabular-nums">NT$ {{ follow.price.toLocaleString('zh-TW') }}</span>
                </p>
              </div>
              <span
                class="market-badge shrink-0"
                :class="productStatusTone[follow.status]"
              >
                {{ follow.statusLabel }}
              </span>
            </NuxtLink>
          </div>
        </div>

        <!-- 我的候補排隊 -->
        <div
          v-else
          class="mt-7 space-y-5"
        >
          <p class="market-note">
            候補不是訂單，也不會保留商品。作品釋出時我們會依順位通知，
            被通知後會有一段只開放給你下單的優先購買時間。
          </p>

          <MarketEmptyState
            v-if="marketStore.myWaitlist.length === 0"
            title="目前沒有候補中的作品。"
            description="作品被保留時，可以在市集裡排隊候補。"
          />

          <div
            v-else
            class="border-b border-neutral-200"
          >
            <article
              v-for="entry in marketStore.myWaitlist"
              :key="entry.id"
              class="flex items-center gap-4 border-t border-neutral-200 py-4"
            >
              <img
                v-if="entry.productImage"
                :src="entry.productImage"
                :alt="entry.productName"
                loading="lazy"
                class="size-16 shrink-0 rounded-xs object-cover"
              >
              <div class="min-w-0 flex-1">
                <NuxtLink
                  :to="`/market/${entry.marketId}`"
                  class="block truncate text-[15px] tracking-[0.04em] text-neutral-900 hover:underline hover:decoration-neutral-300 hover:underline-offset-[5px]"
                >
                  {{ entry.productName }}
                </NuxtLink>
                <p class="mt-0.5 text-[12px] leading-[1.7] tracking-[0.04em] text-neutral-500">
                  <template v-if="entry.status === 'waiting'">
                    目前第 {{ entry.position ?? '—' }} 順位
                  </template>
                  <template v-else-if="entry.status === 'notified'">
                    已通知，優先購買至 {{ entry.windowExpiresAt ? formatTime(entry.windowExpiresAt) : '—' }}
                  </template>
                  <template v-else-if="entry.status === 'converted'">
                    已轉為訂單
                  </template>
                  <template v-else>
                    候補已結束
                  </template>
                </p>
              </div>

              <NuxtLink
                v-if="entry.status === 'notified'"
                :to="`/market/${entry.marketId}`"
                class="market-btn market-btn--primary market-btn--sm shrink-0"
              >
                前往選購
              </NuxtLink>
              <button
                v-else-if="entry.status === 'waiting'"
                type="button"
                class="market-btn market-btn--quiet market-btn--sm shrink-0"
                @click="cancelWaitlist(entry.id)"
              >
                取消候補
              </button>
            </article>
          </div>
        </div>
      </template>
    </template>

    <!-- 匯款資料表單 -->
    <UModal
      :open="Boolean(paymentOrderId)"
      title="填寫匯款資料"
      @update:open="value => { if (!value) paymentOrderId = null }"
    >
      <template #body>
        <div class="space-y-4">
          <MarketBankInfo />

          <template v-if="needsTerms">
            <MarketPurchaseTerms />
            <UCheckbox
              v-model="termsAccepted"
              label="我已閱讀並同意購買須知"
              required
            />
          </template>

          <UFormField
            label="匯款帳號末五碼"
            required
          >
            <UInput
              v-model="form.bankLast5"
              placeholder="12345"
              inputmode="numeric"
              maxlength="5"
            />
          </UFormField>

          <UFormField
            label="匯款金額"
            required
          >
            <UInput
              v-model.number="form.paidAmount"
              type="number"
              min="1"
            />
          </UFormField>

          <UFormField
            label="匯款日期與時間"
            required
          >
            <UInput
              v-model="form.paidAt"
              type="datetime-local"
            />
          </UFormField>

          <UFormField label="付款備註">
            <UTextarea
              v-model="form.note"
              :rows="2"
              placeholder="例如：使用家人的帳戶匯款"
            />
          </UFormField>

          <p
            v-if="formError"
            class="text-sm text-red-600"
          >
            {{ formError }}
          </p>

          <p class="text-xs leading-relaxed text-neutral-500">
            送出後訂單會變成「待人工核對」。填寫末五碼不代表付款完成，
            我們確認銀行實際入帳後才會更新為「已確認訂金」。
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full gap-2">
          <UButton
            color="neutral"
            variant="outline"
            class="flex-1 justify-center"
            @click="paymentOrderId = null"
          >
            取消
          </UButton>
          <UButton
            color="primary"
            class="flex-1 justify-center"
            :loading="submitting"
            :disabled="needsTerms && !termsAccepted"
            @click="submitPayment"
          >
            送出
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
