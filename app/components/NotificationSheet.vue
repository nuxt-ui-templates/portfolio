<script setup lang="ts">
import { formatRelativeTime, notificationMeta, safeInternalLink } from '~/utils/notifications'
import type { AppNotification } from '~/utils/notifications'

/**
 * 通知中心：手機是從底部升起的面板（Bottom Sheet），桌機是貼在鈴鐺下方的小卡。
 *
 * 版面分三塊，只有中間那塊會捲動：
 *   1. 標題列 —— 「通知」與關閉鈕（任何尺寸都看得到、有 44px 的點擊區）
 *   2. 工具列 —— 未讀數與「全部標為已讀」
 *   3. 卡片清單 —— 每則通知一張卡，操作是卡片內的實體按鈕（不是一段可點的文字）
 *
 * 互動只靠實體 <button>：卡片本身不可點，所以不會有「點卡片」與「點按鈕」搶事件的問題。
 */
const props = defineProps<{
  /** 鈴鐺按鈕；桌機版靠它定位 */
  anchor: HTMLElement | null
}>()

const { state, markAllRead, open: openItem } = useNotifications()

const panel = ref<HTMLElement | null>(null)
const route = useRoute()

const unread = computed(() => state.value.unreadCount)
const unreadItems = computed(() => state.value.items.filter(item => !item.read))
const readItems = computed(() => state.value.items.filter(item => item.read))
const groups = computed(() => [
  { key: 'unread', label: '未讀', items: unreadItems.value },
  { key: 'read', label: '已讀', items: readItems.value }
])
/** 兩組同時存在才分段標示；只有一組時多一個標題只是雜訊 */
const showSections = computed(() => unreadItems.value.length > 0 && readItems.value.length > 0)

function close() {
  state.value.open = false
}

/* ---------------------------------------------------------------- */
/*  相對時間（每分鐘重算，「5 分鐘前」會自己變成「6 分鐘前」）        */
/* ---------------------------------------------------------------- */

const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  clock = setInterval(() => (now.value = Date.now()), 60_000)
})

onBeforeUnmount(() => clearInterval(clock))

/* ---------------------------------------------------------------- */
/*  手機 / 桌機                                                       */
/* ---------------------------------------------------------------- */

const DESKTOP_MIN = 640
const PANEL_WIDTH = 384
const EDGE = 8

const isMobile = ref(true)
const panelStyle = ref<Record<string, string>>({})

/** 桌機：面板貼在鈴鐺正下方（導覽列是置中的膠囊，鈴鐺不在視窗邊上）。手機是底部面板，不需要定位。 */
function place() {
  isMobile.value = window.innerWidth < DESKTOP_MIN

  if (isMobile.value || !props.anchor) {
    panelStyle.value = {}

    return
  }

  const rect = props.anchor.getBoundingClientRect()
  const left = Math.min(Math.max(rect.right - PANEL_WIDTH + 12, EDGE), window.innerWidth - PANEL_WIDTH - EDGE)

  panelStyle.value = { top: `${Math.round(rect.bottom + 10)}px`, left: `${Math.round(left)}px` }
}

function onResize() {
  if (state.value.open) {
    place()
    syncScrollLock()
  }
}

/**
 * 手機版開著面板時鎖住背後頁面的捲動：只有清單可以捲，頁面不會跟著動。
 * 桌機是不遮背景的小卡，鎖了反而讓頁面抖一下（捲軸消失），所以不鎖。
 */
function syncScrollLock() {
  document.documentElement.classList.toggle('notif-scroll-lock', state.value.open && isMobile.value)
}

watch(() => state.value.open, async (isOpen) => {
  if (isOpen) {
    place()
    syncScrollLock()
    dragY.value = 0
    await nextTick()
    panel.value?.focus()
  } else {
    document.documentElement.classList.remove('notif-scroll-lock')
  }
})

watch(() => route.fullPath, close)

/* ---------------------------------------------------------------- */
/*  鍵盤：Esc 關閉、Tab 不跑出面板                                    */
/* ---------------------------------------------------------------- */

function onKeydown(event: KeyboardEvent) {
  if (!state.value.open) {
    return
  }

  if (event.key === 'Escape') {
    close()

    return
  }

  // 手機是 modal，焦點不該跑到背後被遮住的頁面；桌機的小卡不遮背景，不限制
  if (event.key !== 'Tab' || !isMobile.value || !panel.value) {
    return
  }

  const focusable = [...panel.value.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')]
  const first = focusable[0]
  const last = focusable[focusable.length - 1]

  if (!first || !last) {
    return
  }

  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
  document.documentElement.classList.remove('notif-scroll-lock')
})

/* ---------------------------------------------------------------- */
/*  下拉關閉（拖曳指示條與標題列）                                    */
/* ---------------------------------------------------------------- */

const CLOSE_DISTANCE = 96
const CLOSE_VELOCITY = 0.6 // px / ms

const dragY = ref(0)
const dragging = ref(false)

let startY = 0
let startTime = 0

function onDragStart(event: PointerEvent) {
  // 按在按鈕上是要按按鈕，不是要拖
  if (!isMobile.value || (event.target as HTMLElement).closest('button')) {
    return
  }

  dragging.value = true
  startY = event.clientY
  startTime = event.timeStamp
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onDragMove(event: PointerEvent) {
  if (!dragging.value) {
    return
  }

  // 只允許往下拉；往上拉沒有意義
  dragY.value = Math.max(0, event.clientY - startY)
}

function onDragEnd(event: PointerEvent) {
  if (!dragging.value) {
    return
  }

  dragging.value = false

  const velocity = dragY.value / Math.max(1, event.timeStamp - startTime)

  if (dragY.value > CLOSE_DISTANCE || (dragY.value > 24 && velocity > CLOSE_VELOCITY)) {
    // 先順著手勢滑出去，滑完再真的關掉（不然會從原位重新播一次離場動畫）
    dragY.value = panel.value?.offsetHeight ?? window.innerHeight
    setTimeout(close, 180)

    return
  }

  dragY.value = 0
}

const sheetStyle = computed(() => ({
  ...panelStyle.value,
  ...(dragY.value > 0 || dragging.value
    ? { transform: `translateY(${dragY.value}px)`, transition: dragging.value ? 'none' : 'transform 180ms ease-out' }
    : {})
}))

/* ---------------------------------------------------------------- */

function hasLink(item: AppNotification) {
  return safeInternalLink(item.link) !== null
}
</script>

<template>
  <Teleport to="body">
    <Transition
      name="notif"
      :duration="260"
    >
      <!--
        整個面板是一個全螢幕容器：遮罩在下、面板在上，同一個層疊內順序固定，
        所以遮罩不可能蓋到面板裡的按鈕。容器關閉時整個移除，不會留下攔截點擊的透明層。
      -->
      <div
        v-if="state.open"
        class="notif-root market-animated fixed inset-0 z-[90]"
      >
        <!-- 遮罩：手機明顯壓暗，讓面板與頁面有清楚的前後關係；桌機透明，只負責「點外面就收起來」 -->
        <div
          class="notif-backdrop absolute inset-0 bg-neutral-900/40 sm:bg-transparent"
          aria-hidden="true"
          @click="close"
        />

        <section
          ref="panel"
          tabindex="-1"
          role="dialog"
          aria-labelledby="notif-title"
          :aria-modal="isMobile"
          :style="sheetStyle"
          class="notif-sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-neutral-200 bg-paper outline-none shadow-[0_-8px_24px_rgba(74,73,66,0.1)] sm:inset-x-auto sm:bottom-auto sm:max-h-[min(34rem,calc(100dvh-6rem))] sm:w-[24rem] sm:rounded-sm sm:border sm:shadow-[0_8px_28px_rgba(74,73,66,0.12)]"
        >
          <!-- 標題列（同時是下拉關閉的把手）。只有手機看得到拖曳指示條 -->
          <div
            class="shrink-0 select-none"
            :class="isMobile ? 'touch-none' : ''"
            @pointerdown="onDragStart"
            @pointermove="onDragMove"
            @pointerup="onDragEnd"
            @pointercancel="onDragEnd"
          >
            <div class="flex justify-center pt-2.5 sm:hidden">
              <span
                class="h-1 w-10 rounded-full bg-neutral-300"
                aria-hidden="true"
              />
            </div>

            <header class="flex items-center justify-between gap-3 px-5 pb-1 pt-2 sm:pt-4">
              <div class="min-w-0">
                <p class="text-[10px] tracking-[0.34em] text-neutral-500">
                  Tranquil Island
                </p>
                <h2
                  id="notif-title"
                  class="mt-1 text-[16px] tracking-[0.12em] text-neutral-900"
                >
                  通知
                </h2>
              </div>

              <button
                type="button"
                class="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-sm text-neutral-600 transition-colors hover:bg-paper-deep hover:text-neutral-900 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-brand-700"
                aria-label="關閉通知"
                @click="close"
              >
                <UIcon
                  name="i-lucide-x"
                  class="size-5"
                />
              </button>
            </header>
          </div>

          <!-- 工具列：未讀數 + 全部標為已讀。固定在清單上方，不會被捲走 -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200 px-5 pb-3 pt-1">
            <p
              class="text-[12px] tracking-[0.08em]"
              :class="unread > 0 ? 'text-neutral-800' : 'text-neutral-500'"
            >
              <template v-if="unread > 0">
                <span class="mr-1.5 inline-block size-1.5 rounded-full bg-brand-600 align-middle" />{{ unread }} 則未讀
              </template>
              <template v-else>
                全部都讀過了
              </template>
            </p>

            <button
              type="button"
              class="market-btn market-btn--quiet market-btn--sm !h-11 shrink-0 gap-1.5"
              :disabled="unread === 0"
              @click="markAllRead"
            >
              <UIcon
                name="i-lucide-check-check"
                class="size-4"
              />
              全部標為已讀
            </button>
          </div>

          <!-- 清單：只有這一塊會捲動。底部留白含 iOS Safe Area，最後一張卡的按鈕不會貼著螢幕邊緣 -->
          <div
            v-if="state.items.length > 0"
            class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <template
              v-for="(group, groupIndex) in groups"
              :key="group.key"
            >
              <section
                v-if="group.items.length > 0"
                :class="groupIndex > 0 ? 'mt-6' : ''"
              >
                <h3
                  v-if="showSections"
                  class="mb-2.5 px-1 text-[11px] tracking-[0.2em] text-neutral-500"
                >
                  {{ group.label }}
                </h3>

                <ul class="space-y-3">
                  <li
                    v-for="item in group.items"
                    :key="item.id"
                  >
                    <article
                      class="notif-card rounded-md border p-4"
                      :class="item.read
                        ? 'border-neutral-200 bg-transparent'
                        : 'border-brand-300 border-l-[3px] border-l-brand-500 bg-white'"
                      :data-unread="!item.read"
                    >
                      <div class="flex items-start gap-3">
                        <span
                          class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full"
                          :class="item.read ? 'bg-neutral-100 text-neutral-500' : 'bg-brand-100 text-brand-800'"
                          aria-hidden="true"
                        >
                          <UIcon
                            :name="notificationMeta(item.kind).icon"
                            class="size-4"
                          />
                        </span>

                        <div class="min-w-0 flex-1">
                          <p class="flex items-center gap-1.5 text-[11px] tracking-[0.08em] text-neutral-500">
                            <span>{{ notificationMeta(item.kind).label }}</span>
                            <span aria-hidden="true">·</span>
                            <time :datetime="item.createdAt">{{ formatRelativeTime(item.createdAt, now) }}</time>
                            <span
                              v-if="!item.read"
                              class="ml-auto shrink-0 rounded-xs border border-brand-300 bg-brand-50 px-1.5 py-px text-[10px] leading-[1.4] text-brand-800"
                            >未讀</span>
                          </p>

                          <h4
                            class="mt-1.5 text-[14px] leading-[1.6] tracking-[0.04em]"
                            :class="item.read ? 'text-neutral-600' : 'font-medium text-neutral-900'"
                          >
                            {{ item.title }}
                          </h4>

                          <p
                            v-if="item.body"
                            class="mt-1 text-[12.5px] leading-[1.8] tracking-[0.03em] text-neutral-600"
                          >
                            {{ item.body }}
                          </p>
                        </div>
                      </div>

                      <!-- 操作：一顆實體按鈕，44px 高、佔滿卡片寬度。未讀用品牌綠，已讀退成細框 -->
                      <button
                        v-if="hasLink(item)"
                        type="button"
                        data-cta
                        class="market-btn mt-3.5 w-full justify-between"
                        :class="item.read ? 'market-btn--quiet' : 'market-btn--primary'"
                        @click="openItem(item)"
                      >
                        {{ notificationMeta(item.kind).cta }}
                        <UIcon
                          name="i-lucide-arrow-right"
                          class="size-4 shrink-0"
                        />
                      </button>
                    </article>
                  </li>
                </ul>
              </section>
            </template>
          </div>

          <div
            v-else
            class="px-8 pt-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-center"
          >
            <UIcon
              name="i-lucide-bell"
              class="size-8 text-neutral-300"
            />
            <p class="mt-4 text-[13px] tracking-[0.08em] text-neutral-700">
              目前沒有新的通知
            </p>
            <p class="mt-2 text-[12px] leading-[1.9] tracking-[0.04em] text-neutral-500">
              你追蹤、候補的作品有消息，或訂單、寄貨有進度時，會在這裡告訴你。
            </p>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
