<script setup lang="ts">
/**
 * 空狀態：一只線條畫的碗、一句話、一個下一步。
 *
 * 沒有卡片、沒有插畫、沒有虛構商品 —— 只是在一片留白裡把「現在為什麼是空的」
 * 和「接下來可以去哪裡」說清楚。碗用 neutral-300 的細線，刻意低調。
 */
const props = withDefaults(defineProps<{
  title: string
  description?: string
  /** 不傳就是回到剛剛瀏覽的市集 */
  to?: string
  actionLabel?: string
  /** 有些空狀態（例如候補）下一步不是回市集，可以關掉 */
  hideAction?: boolean
}>(), {
  description: '',
  to: undefined,
  actionLabel: '回市集逛逛',
  hideAction: false
})

const { backTo } = useMarketReturn()
const target = computed(() => props.to ?? backTo.value)
</script>

<template>
  <div class="mx-auto flex max-w-xs flex-col items-center py-10 text-center">
    <!-- 一只碗：碗口、碗身、碗足 -->
    <svg
      viewBox="0 0 48 48"
      class="size-12 text-neutral-300"
      fill="none"
      stroke="currentColor"
      stroke-width="1.25"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 19h38" />
      <path d="M7 19c.6 9.6 7.4 17 17 17s16.4-7.4 17-17" />
      <path d="M17 41h14" />
      <path d="M20 36v5M28 36v5" />
    </svg>

    <p class="mt-5 text-[14px] leading-[1.7] tracking-[0.08em] text-neutral-700">
      {{ title }}
    </p>
    <p
      v-if="description"
      class="mt-1.5 text-[12px] leading-[1.9] tracking-[0.06em] text-neutral-500"
    >
      {{ description }}
    </p>

    <NuxtLink
      v-if="!hideAction"
      :to="target"
      class="market-btn market-btn--quiet market-btn--sm mt-6"
    >
      {{ actionLabel }}
    </NuxtLink>
  </div>
</template>
