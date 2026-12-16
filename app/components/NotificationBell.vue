<script setup lang="ts">
/**
 * 通知鈴鐺：圖示按鈕 + 未讀數。點開之後的面板在 NotificationSheet。
 *
 * 只在登入時渲染（由上層 v-if="loggedIn" 決定）。資料與輪詢都在 useNotifications。
 * 沒有彩色警示徽章 —— 未讀數是一顆細小的品牌綠圓點。
 */
withDefaults(defineProps<{
  /** 圖示按鈕的邊長；導覽列用小的，市集全螢幕標題列用 36/40 */
  size?: 'sm' | 'md'
}>(), { size: 'md' })

const { user } = useUserSession()
const { state, start } = useNotifications()

const trigger = ref<HTMLButtonElement | null>(null)

let stopPolling: (() => void) | undefined

onMounted(() => {
  stopPolling = start((user.value as { email?: string } | undefined)?.email ?? 'me')
})

onBeforeUnmount(() => stopPolling?.())

const unread = computed(() => state.value.unreadCount)
const badge = computed(() => (unread.value > 9 ? '9+' : String(unread.value)))
const label = computed(() => unread.value > 0 ? `通知，${unread.value} 則未讀` : '通知')

function toggle() {
  state.value.open = !state.value.open
}

// 關閉時把焦點還給鈴鐺，鍵盤與讀螢幕軟體的人才不會迷路
watch(() => state.value.open, (isOpen) => {
  if (!isOpen && (document.activeElement === document.body || document.activeElement?.closest('[role="dialog"]'))) {
    trigger.value?.focus()
  }
})
</script>

<template>
  <span class="relative inline-flex">
    <!--
      視覺上是 36/40px 的圖示，但點擊區用 after 往外撐到至少 44px，
      手機上不容易點不到，也不必把導覽列撐高。
    -->
    <button
      ref="trigger"
      type="button"
      class="relative grid place-items-center text-neutral-600 transition-colors after:absolute after:-inset-1 after:content-[''] hover:text-neutral-900 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
      :class="size === 'sm' ? 'size-9' : 'size-10'"
      :aria-label="label"
      aria-haspopup="dialog"
      :aria-expanded="state.open"
      @click="toggle"
    >
      <UIcon
        name="i-lucide-bell"
        class="size-[18px]"
      />
      <!-- 數字徽章：小、細、品牌綠，不是紅色警示 -->
      <span
        v-if="unread > 0"
        class="absolute right-1 top-1 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-brand-500 px-1 text-[9px] font-medium leading-none tabular-nums text-neutral-900 ring-2 ring-paper"
        aria-hidden="true"
      >
        {{ badge }}
      </span>
    </button>

    <NotificationSheet :anchor="trigger" />
  </span>
</template>
