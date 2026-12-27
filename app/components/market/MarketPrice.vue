<script setup lang="ts">
/**
 * 作品價格。有填原價且高於售價時，顯示劃掉的原價加特價；否則只顯示售價。
 */
const props = withDefaults(defineProps<{
  price: number
  /** 後台選填，存在 specifications.originalPrice（字串） */
  originalPrice?: string
  amountClass?: string
}>(), {
  originalPrice: '',
  amountClass: 'text-[1.1875rem]'
})

const original = computed(() => Number(props.originalPrice))
const onSale = computed(() => original.value > props.price)
</script>

<template>
  <span class="inline-flex flex-wrap items-baseline justify-end gap-x-2.5">
    <span
      v-if="onSale"
      class="text-[12px] tracking-[0.04em] text-neutral-400 line-through tabular-nums"
    >
      原價 NT$ {{ original.toLocaleString('zh-TW') }}
    </span>
    <span :class="onSale ? 'text-[#b4533c]' : 'text-neutral-800'">
      <span
        v-if="onSale"
        class="mr-1.5 text-[11px] tracking-[0.14em]"
      >特價</span><span
        class="mr-1 text-[11px] tracking-[0.14em]"
        :class="onSale ? '' : 'text-neutral-500'"
      >NT$</span><span
        class="tracking-[0.04em] tabular-nums"
        :class="props.amountClass"
      >{{ props.price.toLocaleString('zh-TW') }}</span>
    </span>
  </span>
</template>
