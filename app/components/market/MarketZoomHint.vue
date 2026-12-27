<script setup lang="ts">
/**
 * 第一次進市集時，在照片下方提示可以放大。
 * 自己淡出、點不到、不擋手勢；客人一碰畫面就收掉。
 * 同一支裝置最多出現兩次，放大過一次之後就不再出現。
 */
const props = defineProps<{
  /** 照片已經載入。照片還沒出來就提示，客人不知道在說什麼 */
  ready: boolean
  zoomed: boolean
}>()

const STORAGE_KEY = 'market-zoom-hint'
const MAX_SHOWS = 2
const DELAY = 1000
const DURATION = 4000

function read(): { shown: number, learned: boolean } {
  try {
    return { shown: 0, learned: false, ...JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return { shown: 0, learned: false }
  }
}

function write(patch: Partial<ReturnType<typeof read>>) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...read(), ...patch }))
  } catch {
    // 無痕模式等寫不進去就算了，頂多下次再提示一次
  }
}

const visible = ref(false)
const touch = ref(false)
/** 這次進場已經排過或取消過，不再重來 */
let done = false
let timer: ReturnType<typeof setTimeout> | undefined

function dismiss() {
  done = true
  visible.value = false
  clearTimeout(timer)
}

function schedule() {
  const state = read()

  if (done || !props.ready || state.learned || state.shown >= MAX_SHOWS) {
    return
  }

  done = true
  timer = setTimeout(() => {
    visible.value = true
    write({ shown: read().shown + 1 })
    timer = setTimeout(() => (visible.value = false), DURATION)
  }, DELAY)
}

onMounted(() => {
  touch.value = window.matchMedia('(pointer: coarse)').matches
  window.addEventListener('pointerdown', dismiss, true)
  schedule()
})

watch(() => props.ready, schedule)

watch(() => props.zoomed, (zoomed) => {
  if (zoomed) {
    write({ learned: true })
    dismiss()
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', dismiss, true)
  clearTimeout(timer)
})
</script>

<template>
  <Transition
    enter-active-class="transition-opacity duration-300"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-300"
    leave-to-class="opacity-0"
  >
    <p
      v-if="visible"
      role="status"
      class="market-animated pointer-events-none absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-neutral-900/70 px-3.5 py-1.5 text-[11px] tracking-[0.12em] text-white backdrop-blur-sm"
    >
      <UIcon
        name="i-lucide-zoom-in"
        class="size-3.5"
      />
      {{ touch ? '雙指放大看細節' : '點兩下放大看細節' }}
    </p>
  </Transition>
</template>
