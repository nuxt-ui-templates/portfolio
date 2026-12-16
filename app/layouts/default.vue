<script setup lang="ts">
</script>

<template>
  <!--
    整個版面是一條至少一個畫面高的直欄，主內容（UMain）吃掉剩下的高度，
    頁尾因此「內容少時貼在畫面底部、內容多時自然接在內容後面」。
    不能用固定高度撐開：UMain 預設的 min-h-screen 已經在 app.vue 拿掉，
    否則頁尾永遠會被推到第二個畫面之外。
  -->
  <div class="min-h-dvh">
    <UContainer class="flex min-h-dvh flex-col pt-10">
      <AppHeader :links="navLinks" />
      <slot />
      <AppFooter />
    </UContainer>
  </div>
</template>
