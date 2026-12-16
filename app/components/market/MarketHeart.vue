<script setup lang="ts">
/**
 * 追蹤用的愛心。
 *
 * 自己畫成內嵌 SVG 而不是用 lucide 的 UIcon：UIcon 預設是 CSS mask 模式，
 * 只有單色輪廓，沒辦法填滿；svg 模式在這個專案的本機圖示集下也填不起來
 * （縮圖列表的「已追蹤」標記就是這樣一直是空心）。
 * 路徑與 lucide 的 heart 相同，所以空心與實心兩種狀態的輪廓完全一致，切換時不會跳動。
 * 顏色一律跟著 currentColor，由外層決定。
 */
defineProps<{ filled?: boolean }>()
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    :fill="filled ? 'currentColor' : 'none'"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  </svg>
</template>
