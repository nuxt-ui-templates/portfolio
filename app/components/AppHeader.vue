<script setup lang="ts">
const { loggedIn, user, clear } = useUserSession()
const loginLink = useLoginLink()

/**
 * 導覽列只留真正會用到的入口。
 *
 * Products 與 My Orders 是範本留下的舊購物車流程，市集不走那條；
 * 購物車圖示同理。深淺色切換也拿掉了 —— app.vue 固定 light mode，
 * 那顆按鈕按了不會有任何反應。
 */
const navItems = [
  { label: 'Home', to: '/' },
  { label: '市集', to: '/market' }
]

// 後台入口只是顯示與否，真正的授權在伺服器端的 requireAdminUser
const isAdmin = computed(() => user.value?.role === 'admin')
</script>

<template>
  <!-- max-w 讓導覽列在窄螢幕不會超出畫面；放不下時整列可以水平捲動，而不是被切掉 -->
  <div class="fixed top-2 sm:top-4 mx-auto left-1/2 transform -translate-x-1/2 z-10 max-w-[calc(100vw-1rem)]">
    <nav
      class="bg-muted/80 backdrop-blur-sm rounded-full px-2 sm:px-4 border border-muted/50 shadow-lg shadow-neutral-950/5 overflow-x-auto"
      style="scrollbar-width: none"
    >
      <div class="flex items-center gap-1 sm:gap-2 w-max">
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="whitespace-nowrap px-2 sm:px-3 py-2 rounded-md text-sm font-medium transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
          active-class="bg-gray-100 dark:bg-gray-800"
        >
          {{ item.label }}
        </NuxtLink>

        <div
          v-if="loggedIn"
          class="flex items-center gap-2 ml-2"
        >
          <NuxtLink
            v-if="isAdmin"
            to="/admin/market"
            class="px-2 py-2 rounded-md text-sm transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
            aria-label="後台管理"
          >
            <UIcon
              name="i-lucide-settings"
              class="w-4 h-4"
            />
          </NuxtLink>
          <NotificationBell size="sm" />
          <NuxtLink
            to="/me"
            aria-label="我的訂單"
          >
            <UAvatar
              :src="user?.avatar ?? undefined"
              :alt="user?.name ?? undefined"
              size="xs"
            />
          </NuxtLink>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-arrow-right-on-rectangle"
            @click="clear"
          />
        </div>
        <UButton
          v-else
          :to="loginLink"
          external
          icon="i-simple-icons-google"
          color="neutral"
          variant="ghost"
          size="xs"
          class="ml-2"
        >
          Login
        </UButton>
      </div>
    </nav>
  </div>
</template>
