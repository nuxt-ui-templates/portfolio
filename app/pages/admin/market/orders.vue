<script setup lang="ts">
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: '市集訂單管理', robots: 'noindex' })

interface AdminOrder {
  id: string
  marketId: string
  marketTitle: string | null
  productId: string
  productName: string
  productImage: string | null
  productCode: string | null
  productStatus: 'available' | 'reserved' | 'sold'
  amount: number
  deposit: number
  received: number
  receivedAdjusted: boolean
  receivedNote: string | null
  status: 'pending_deposit' | 'payment_submitted' | 'deposit_confirmed' | 'completed' | 'expired' | 'cancelled'
  statusLabel: string
  expiresAt: string | null
  createdAt: string
  overdue: boolean
  buyerEmail: string
  buyerName: string | null
  /** 這筆訂單被收進哪一張寄貨單。null = 客人還沒填 */
  shipping: {
    status: 'pending' | 'shipped' | 'cancelled'
    statusLabel: string
    recipientName: string | null
    shippedAt: string | null
  } | null
  payment: {
    bankLast5: string
    paidAmount: number
    paidAt: string
    note: string | null
    submittedAt: string
  } | null
}

/**
 * 不用彈出式通知：結果直接寫在版面裡的狀態列。
 * 成功的事多半看得到（那一列的狀態當場就改了），這裡主要承接
 * 錯誤、批次統計，以及「釋放後直接保留給候補」這種看不見的副作用。
 */
const { feedback, succeed, fail, inform, clear: clearFeedback } = useActionFeedback()

/** 取代 window.confirm：第一次點擊切成「再按一次」，不跳對話框 */
const { isArmed, confirmStep, disarm } = useTwoStepConfirm()

/**
 * reka-ui 的 SelectItem 不接受空字串當 value（會直接丟錯），
 * 所以「全部狀態」要有自己的代號，送出查詢前再轉回「不帶這個參數」。
 */
const ALL_STATUSES = 'all'

const statusFilter = ref(ALL_STATUSES)

const statusQuery = computed(() => statusFilter.value === ALL_STATUSES ? undefined : statusFilter.value)

const { data: orders, refresh, status } = await useFetch<AdminOrder[]>('/api/admin/market/orders', {
  query: { status: statusQuery }
})

/** 客人填的匯款金額跟應付訂金對不上（含合併匯款），需要人工看一眼 */
function isMismatch(order: AdminOrder) {
  return !!order.payment && order.payment.paidAmount !== order.deposit
}

const mismatchOnly = ref(false)
const mismatchCount = computed(() => (orders.value ?? []).filter(isMismatch).length)
const visibleOrders = computed(() =>
  (orders.value ?? []).filter(order => !mismatchOnly.value || isMismatch(order))
)

// 篩選範圍變了，看不到的訂單不能還留在選取裡被批次處理
watch([mismatchOnly, statusFilter], () => {
  selectedIds.value = []
})

/* ------------------------------ 已收金額 ------------------------------ */

const editingId = ref<string | null>(null)
const savingReceived = ref(false)
const receivedForm = reactive({ received: 0, note: '' })

function canEditReceived(order: AdminOrder) {
  return (order.status === 'deposit_confirmed' || order.status === 'completed')
    && order.shipping?.status !== 'shipped'
}

function openReceived(order: AdminOrder) {
  editingId.value = order.id
  receivedForm.received = order.received
  receivedForm.note = order.receivedNote ?? ''
}

async function saveReceived(order: AdminOrder) {
  savingReceived.value = true

  try {
    await $fetch(`/api/admin/market/orders/${order.id}/received`, {
      method: 'POST',
      body: { received: receivedForm.received, note: receivedForm.note }
    })

    editingId.value = null
    await refresh()
    succeed('已更新已收金額', `${order.productName}．取貨尾款 NT$ ${(order.amount - receivedForm.received).toLocaleString('zh-TW')}`)
  } catch (error) {
    fail((error as { data?: { statusMessage?: string } })?.data?.statusMessage ?? '儲存失敗', order.productName)
  } finally {
    savingReceived.value = false
  }
}

const STATUS_OPTIONS = [
  { value: ALL_STATUSES, label: '全部狀態' },
  { value: 'pending_deposit', label: '待付訂金' },
  { value: 'payment_submitted', label: '待人工核對' },
  { value: 'deposit_confirmed', label: '已確認訂金' },
  { value: 'completed', label: '已完成' },
  { value: 'expired', label: '已逾期' },
  { value: 'cancelled', label: '已取消' }
]

/**
 * 每個狀態下可用的動作。
 * 「確認訂金」與「確認售出」刻意分成兩步，對應兩個不同的人工確認時點。
 */
const ACTIONS: Record<string, Array<{ action: string, label: string, color: 'primary' | 'neutral' | 'error', confirm?: string }>> = {
  pending_deposit: [
    { action: 'confirm_deposit', label: '確認訂金入帳', color: 'primary' },
    { action: 'mark_expired', label: '標記逾期', color: 'neutral' },
    { action: 'cancel', label: '取消並釋放商品', color: 'error', confirm: '取消訂單並釋放作品？有人候補的話會直接保留給第一順位。' }
  ],
  payment_submitted: [
    { action: 'confirm_deposit', label: '確認訂金入帳', color: 'primary' },
    { action: 'revert_payment', label: '退回重填', color: 'neutral' },
    { action: 'cancel', label: '取消並釋放商品', color: 'error', confirm: '取消訂單並釋放作品？有人候補的話會直接保留給第一順位。' }
  ],
  deposit_confirmed: [
    { action: 'confirm_sold', label: '確認售出', color: 'primary', confirm: '確認售出後作品會變成已售完，候補名單也會結束。' },
    { action: 'cancel', label: '取消並釋放商品', color: 'error', confirm: '取消訂單並釋放作品？有人候補的話會直接保留給第一順位。' }
  ],
  expired: [
    { action: 'confirm_deposit', label: '確認訂金入帳', color: 'primary' },
    { action: 'cancel', label: '取消並釋放商品', color: 'error', confirm: '取消訂單並釋放作品？有人候補的話會直接保留給第一順位。' }
  ]
}

const busy = ref<string | null>(null)

interface TransitionResult {
  status: AdminOrder['status']
  statusLabel: string
  productStatus: AdminOrder['productStatus']
  waitingCount: number
  /** 取消並釋放時，作品若直接保留給候補第一順位，這裡會帶回新訂單 */
  promoted: { orderId: string, userEmail: string } | null
}

/** 釋放之後作品可能已經有新主人，別再叫管理員去發通知。 */
function describeTransition(result: TransitionResult): string | undefined {
  if (result.promoted) {
    const base = `已直接保留給候補第一順位（${result.promoted.userEmail}）`

    return result.waitingCount > 0 ? `${base}，後面還有 ${result.waitingCount} 人候補` : base
  }

  return result.waitingCount > 0
    ? `這件作品有 ${result.waitingCount} 人候補，可到商品管理發送通知`
    : undefined
}

/**
 * 把結果就地寫回那一列，而不是整頁重抓。
 *
 * 整頁重抓會讓畫面整個閃一下、捲動位置跑掉，連續處理十幾筆訂單時特別難用。
 * 伺服器已經回傳新的訂單狀態與商品狀態，足夠更新這一列。
 */
function applyResult(orderId: string, result: TransitionResult) {
  const list = orders.value

  if (!list) {
    return
  }

  const target = list.find(item => item.id === orderId)

  if (!target) {
    return
  }

  target.status = result.status
  target.statusLabel = result.statusLabel
  target.productStatus = result.productStatus
  // 狀態一旦推進，原本的「已過期限」紅框就不該再留著
  target.overdue = result.status === 'pending_deposit' && target.overdue
}

async function transition(order: AdminOrder, actionName: string): Promise<TransitionResult> {
  const result = await $fetch<TransitionResult>(
    `/api/admin/market/orders/${order.id}/transition`,
    { method: 'POST', body: { action: actionName } }
  )

  applyResult(order.id, result)

  return result
}

async function runAction(order: AdminOrder, action: { action: string, label: string, confirm?: string }) {
  if (action.confirm && !confirmStep(`${order.id}:${action.action}`)) {
    inform('再按一次「' + action.label + '」確認', action.confirm)

    return
  }

  busy.value = order.id

  try {
    const result = await transition(order, action.action)

    // 釋放後直接保留給候補者時會產生一筆新訂單，那一筆只能靠重抓才看得到
    if (result.promoted) {
      await refresh()
    }

    succeed(`已更新為「${result.statusLabel}」`, describeTransition(result))
  } catch (error) {
    fail(
      (error as { data?: { statusMessage?: string } })?.data?.statusMessage ?? '操作失敗',
      `${order.productName}（訂單 ${order.id.slice(0, 8).toUpperCase()}）`
    )
  } finally {
    busy.value = null
  }
}

/* ------------------------------ 批次處理 ------------------------------ */

/**
 * 只有「往前推進」的兩個動作開放批次。
 *
 * 取消並釋放、標記逾期都要逐筆判斷（有沒有候補、要不要通知），
 * 做成批次只會讓人一次按錯十筆，而那是不可逆的。
 */
const BATCH_ACTIONS = [
  { action: 'confirm_deposit', label: '確認訂金入帳', confirm: null as string | null },
  { action: 'confirm_sold', label: '確認售出', confirm: '這些作品會全部變成已售完，候補名單也會結束。確定嗎？' }
]

const selectedIds = ref<string[]>([])
const batching = ref(false)
const batchProgress = ref('')

const selectedOrders = computed(() =>
  (orders.value ?? []).filter(order => selectedIds.value.includes(order.id))
)

/**
 * 只有「選取的訂單全部都能做這個動作」時才開放，不做靜默略過。
 * 混選不同狀態時寧可讓按鈕消失，也不要讓人以為十筆都處理了、其實只動了三筆。
 */
const availableBatchActions = computed(() => {
  const picked = selectedOrders.value

  if (picked.length === 0) {
    return []
  }

  return BATCH_ACTIONS.filter(batch =>
    picked.every(order => (ACTIONS[order.status] ?? []).some(item => item.action === batch.action))
  )
})

function toggleSelected(orderId: string) {
  selectedIds.value = selectedIds.value.includes(orderId)
    ? selectedIds.value.filter(id => id !== orderId)
    : [...selectedIds.value, orderId]
}

function toggleAll() {
  const visible = visibleOrders.value.map(order => order.id)

  selectedIds.value = selectedIds.value.length === visible.length ? [] : visible
  // 選取範圍變了，先前那顆「再按一次」就不該還算數
  disarm()
}

async function runBatch(batch: typeof BATCH_ACTIONS[number]) {
  const picked = [...selectedOrders.value]

  if (picked.length === 0) {
    return
  }

  if (batch.confirm && !confirmStep(`batch:${batch.action}`)) {
    inform(`再按一次「${batch.label}」確認（共 ${picked.length} 筆）`, batch.confirm)

    return
  }

  batching.value = true

  const failed: string[] = []
  let promotedAny = false

  try {
    // 逐筆送，不開新的批次端點：每一筆都要留自己的 audit log，
    // 而且其中一筆失敗時其他筆不該跟著 rollback。
    for (const [index, order] of picked.entries()) {
      batchProgress.value = `${index + 1} / ${picked.length}`

      try {
        const result = await transition(order, batch.action)

        if (result.promoted) {
          promotedAny = true
        }
      } catch (error) {
        const message = (error as { data?: { statusMessage?: string } })?.data?.statusMessage ?? '失敗'
        failed.push(`${order.productName}：${message}`)
      }
    }

    if (promotedAny) {
      await refresh()
    }

    selectedIds.value = failed.length > 0 ? selectedIds.value : []

    const done = picked.length - failed.length

    if (failed.length > 0) {
      fail(`${done} / ${picked.length} 筆已更新，${failed.length} 筆失敗`, failed.slice(0, 3).join('；'))
    } else {
      succeed(`${done} 筆已更新`)
    }
  } finally {
    batching.value = false
    batchProgress.value = ''
  }
}

function formatTime(value: string) {
  return new Date(value).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })
}

const statusTone: Record<string, string> = {
  pending_deposit: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  payment_submitted: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300',
  deposit_confirmed: 'bg-primary-100 text-primary-800 dark:bg-primary-500/15 dark:text-primary-300',
  completed: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
  expired: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  cancelled: 'bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-500'
}
</script>

<template>
  <div class="py-20 sm:py-24">
    <header class="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div>
        <UButton
          to="/admin/market"
          variant="link"
          color="neutral"
          icon="i-lucide-chevron-left"
          class="-ml-3"
        >
          回到活動列表
        </UButton>
        <h1 class="mt-1 text-2xl">
          訂單管理
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          :color="mismatchOnly ? 'primary' : 'neutral'"
          :variant="mismatchOnly ? 'solid' : 'outline'"
          :aria-pressed="mismatchOnly"
          @click="mismatchOnly = !mismatchOnly"
        >
          與應付訂金不符（{{ mismatchCount }}）
        </UButton>
        <USelect
          v-model="statusFilter"
          :items="STATUS_OPTIONS"
          value-key="value"
          class="w-44"
        />
      </div>
    </header>

    <div class="mb-6 rounded-lg bg-neutral-50 p-4 text-xs leading-relaxed text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
      使用者填寫的末五碼只是待核對資訊，不代表已付款。
      請先在銀行確認實際入帳，再按「確認訂金入帳」；作品要等「確認售出」才會變成已售完。
    </div>

    <ActionFeedback
      :feedback="feedback"
      :on-dismiss="clearFeedback"
    />

    <p
      v-if="status === 'pending'"
      class="py-20 text-center text-sm text-neutral-500"
    >
      載入中…
    </p>

    <p
      v-else-if="visibleOrders.length === 0"
      class="py-20 text-center text-sm text-neutral-500"
    >
      沒有符合條件的訂單。
    </p>

    <div
      v-if="orders && orders.length > 0"
      class="mb-3 flex flex-wrap items-center gap-2"
    >
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        @click="toggleAll"
      >
        {{ selectedIds.length === visibleOrders.length ? '取消全選' : '全選' }}
      </UButton>

      <template v-if="selectedIds.length > 0">
        <span class="text-sm text-neutral-500">
          已選 {{ selectedIds.length }} 筆
          <span
            v-if="batchProgress"
            class="ml-1 tabular-nums"
          >（處理中 {{ batchProgress }}）</span>
        </span>

        <UButton
          v-for="batch in availableBatchActions"
          :key="batch.action"
          size="xs"
          color="primary"
          :loading="batching"
          @click="runBatch(batch)"
        >
          {{ isArmed(`batch:${batch.action}`) ? '再按一次確認' : batch.label }}
        </UButton>

        <span
          v-if="availableBatchActions.length === 0"
          class="text-xs text-amber-600"
        >
          選取的訂單狀態不一致，沒有共同可執行的動作
        </span>

        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          @click="selectedIds = []"
        >
          取消選取
        </UButton>
      </template>
    </div>

    <ul
      v-if="orders && orders.length > 0"
      class="space-y-3"
    >
      <li
        v-for="order in visibleOrders"
        :key="order.id"
        class="rounded-xl border p-4"
        :class="[
          order.overdue ? 'border-red-300 dark:border-red-500/40' : 'border-neutral-200 dark:border-neutral-800',
          selectedIds.includes(order.id) ? 'bg-primary-50/40 dark:bg-primary-500/5' : ''
        ]"
      >
        <div class="flex flex-wrap gap-4">
          <input
            type="checkbox"
            class="mt-1 size-4 shrink-0 accent-primary-500"
            :checked="selectedIds.includes(order.id)"
            :aria-label="`選取 ${order.productName} 的訂單`"
            @change="toggleSelected(order.id)"
          >
          <img
            v-if="order.productImage"
            :src="order.productImage"
            :alt="order.productName"
            loading="lazy"
            class="size-20 shrink-0 rounded-lg object-cover"
          >

          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <p class="truncate">
                {{ order.productName }}
              </p>
              <span
                class="shrink-0 rounded-full px-2 py-0.5 text-xs"
                :class="statusTone[order.status]"
              >
                {{ order.statusLabel }}
              </span>
              <span
                v-if="order.receivedAdjusted"
                class="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800 dark:bg-violet-500/15 dark:text-violet-300"
              >
                {{ order.received >= order.amount ? '已付清' : '已調整' }}
              </span>
              <span
                v-if="order.overdue"
                class="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700 dark:bg-red-500/15 dark:text-red-300"
              >
                已過期限
              </span>
              <!--
                「已確認訂金」與「已確認訂金而且寄出了」在訂單狀態上是同一個值，
                差別在寄貨單。不標出來的話這兩種情況在畫面上長得一模一樣。
              -->
              <span
                v-if="order.shipping"
                class="shrink-0 rounded-full px-2 py-0.5 text-xs"
                :class="order.shipping.status === 'shipped'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300'"
              >
                寄貨單．{{ order.shipping.statusLabel }}
              </span>
            </div>

            <p class="text-xs text-neutral-500">
              {{ order.marketTitle }}．訂單 {{ order.id.slice(0, 8).toUpperCase() }}．
              建立於 {{ formatTime(order.createdAt) }}
            </p>
            <p class="text-xs text-neutral-500">
              買家 {{ order.buyerName || '—' }}（{{ order.buyerEmail }}）
            </p>
            <p class="text-sm">
              NT$ {{ order.amount.toLocaleString('zh-TW') }}．
              應付訂金 NT$ {{ order.deposit.toLocaleString('zh-TW') }}
            </p>
            <p
              v-if="order.receivedAdjusted"
              class="text-sm"
            >
              已收 NT$ {{ order.received.toLocaleString('zh-TW') }}．
              取貨尾款 NT$ {{ (order.amount - order.received).toLocaleString('zh-TW') }}
              <span
                v-if="order.receivedNote"
                class="text-xs text-neutral-500"
              >（{{ order.receivedNote }}）</span>
            </p>
            <p
              v-if="order.shipping"
              class="text-xs text-neutral-500"
            >
              寄給 {{ order.shipping.recipientName || '—' }}
              <template v-if="order.shipping.shippedAt">
                ．已於 {{ formatTime(order.shipping.shippedAt) }} 寄出
              </template>
              <template v-else>
                ．尚未寄出
              </template>
            </p>

            <div
              v-if="order.payment"
              class="mt-2 rounded-lg bg-neutral-50 p-3 text-xs dark:bg-neutral-900"
            >
              <p>
                末五碼
                <span class="font-mono text-sm">{{ order.payment.bankLast5 }}</span>
                ．匯款 NT$ {{ order.payment.paidAmount.toLocaleString('zh-TW') }}
                <span
                  v-if="order.payment.paidAmount !== order.deposit"
                  class="ml-1 text-amber-600"
                >（與應付訂金不符）</span>
              </p>
              <p class="mt-0.5 text-neutral-500">
                匯款時間 {{ formatTime(order.payment.paidAt) }}．
                填寫於 {{ formatTime(order.payment.submittedAt) }}
              </p>
              <p
                v-if="order.payment.note"
                class="mt-0.5 text-neutral-500"
              >
                備註：{{ order.payment.note }}
              </p>
            </div>
            <p
              v-else-if="order.status === 'pending_deposit'"
              class="text-xs text-neutral-400"
            >
              買家尚未填寫匯款資料
              <span v-if="order.expiresAt">．期限 {{ formatTime(order.expiresAt) }}</span>
            </p>
          </div>
        </div>

        <form
          v-if="editingId === order.id"
          class="mt-4 flex flex-wrap items-end gap-2 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-900"
          @submit.prevent="saveReceived(order)"
        >
          <UFormField label="已收金額">
            <UInput
              v-model.number="receivedForm.received"
              type="number"
              min="0"
              :max="order.amount"
              step="1"
              class="w-32"
            />
          </UFormField>
          <UButton
            color="neutral"
            variant="outline"
            @click="receivedForm.received = order.amount"
          >
            填入全額
          </UButton>
          <UFormField
            label="備註（只有後台看得到）"
            class="min-w-48 flex-1"
          >
            <UInput
              v-model="receivedForm.note"
              class="w-full"
            />
          </UFormField>
          <UButton
            type="submit"
            :loading="savingReceived"
          >
            儲存
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            @click="editingId = null"
          >
            不改了
          </UButton>
        </form>

        <div
          v-if="ACTIONS[order.status] || canEditReceived(order)"
          class="mt-4 flex flex-wrap gap-2"
        >
          <UButton
            v-if="canEditReceived(order)"
            size="sm"
            color="neutral"
            variant="outline"
            @click="openReceived(order)"
          >
            修改已收金額
          </UButton>
          <UButton
            v-for="action in ACTIONS[order.status]"
            :key="action.action"
            size="sm"
            :color="action.color"
            :variant="isArmed(`${order.id}:${action.action}`)
              ? 'solid'
              : (action.color === 'primary' ? 'solid' : 'outline')"
            :loading="busy === order.id"
            @click="runAction(order, action)"
          >
            {{ isArmed(`${order.id}:${action.action}`) ? '再按一次確認' : action.label }}
          </UButton>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            :to="`/admin/market/${order.marketId}`"
          >
            查看商品
          </UButton>
        </div>
      </li>
    </ul>
  </div>
</template>
