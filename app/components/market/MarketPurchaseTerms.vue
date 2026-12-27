<script setup lang="ts">
/** 全部作品共用的購買須知。文字在 app.config.ts 的 market.purchaseTerms。 */
const terms = useAppConfig().market.purchaseTerms
</script>

<template>
  <section class="space-y-2 rounded-lg bg-neutral-50 p-4 dark:bg-neutral-900">
    <h3 class="text-xs tracking-wide text-neutral-500">
      購買須知
    </h3>
    <ol class="list-decimal space-y-1.5 pl-4 text-[13px] leading-[1.8]">
      <li
        v-for="term in terms"
        :key="term"
      >
        {{ term }}
      </li>
    </ol>
  </section>
</template>
