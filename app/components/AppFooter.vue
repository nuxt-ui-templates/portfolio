<script setup lang="ts">
const { footer } = useAppConfig()
</script>

<template>
  <!--
    連結在上、版權在下，兩者都置中並用細線和內容隔開。
    UFooter 的 DOM 順序是 右 → 中 → 左，所以直排時不用 reverse，
    桌面版再把 lg:order 換成「連結 → 版權」，兩個尺寸看起來一致。
    底部多留 safe-area，手機的 Home 指示條不會壓到文字。
  -->
  <UFooter
    class="z-10 mt-10 border-t border-neutral-200 bg-default pb-[env(safe-area-inset-bottom)]"
    :ui="{
      container: 'flex flex-col items-center gap-y-2 py-5 lg:flex lg:flex-col lg:items-center lg:py-6',
      left: 'mt-0 flex-none text-[10.5px] tracking-[0.12em] text-neutral-500 lg:order-2 lg:mt-0 lg:flex-none lg:justify-center',
      right: 'flex-none flex-wrap gap-x-4 gap-y-1 lg:order-1 lg:flex-none lg:justify-center'
    }"
  >
    <template #left>
      {{ footer.credits }}
    </template>

    <template #right>
      <template v-if="footer?.links">
        <UButton
          v-for="(link, index) of footer?.links"
          :key="index"
          v-bind="{ size: 'xs', color: 'neutral', variant: 'link', class: 'px-0 text-[12px] tracking-[0.1em] text-neutral-600', ...link }"
        />
      </template>
    </template>
  </UFooter>
</template>
