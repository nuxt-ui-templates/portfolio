<script setup lang="ts">
import type { IndexCollectionItem } from '@nuxt/content'
import { useCloudinaryStore } from '~/stores/cloudinary'

const { hero, global } = useAppConfig()

const props = defineProps<{
  page: IndexCollectionItem
}>()

/**
 * 市集入口由首頁用具名插槽傳進來，渲染在 logo 正下方。
 *
 * 不在 Hero 裡直接引用 MarketEntry：Hero 是版型元件，不該知道市集的存在。
 * 沒有傳插槽時（例如測試單獨掛載）行為與原本完全一致。
 */
const slots = defineSlots<{
  afterLogo?: () => unknown
}>()

/**
 * 有卡片要放在 logo 下面時，headline 要從「一列置中」改成「直向堆疊」。
 * 下方的間距交給 UPageHero 自己的 mb-4 與 container 的 gap，不另外加，
 * 否則 content/index.yml 沒有 title/description 的現況下會多出一大塊空白。
 */
const headlineClass = computed(() => slots.afterLogo
  ? 'flex flex-col items-center justify-center gap-10 sm:gap-12'
  : 'flex items-center justify-center')

const cloudinaryStore = useCloudinaryStore()

// 在組件掛載時獲取圖片
onMounted(() => {
  cloudinaryStore.fetchImages()
})

/**
 * 只抓 app.config.ts 指定的那個 Cloudinary 資料夾。
 *
 * 原本抓的是「最新的 9 張」，所以後台一上傳作品照就會把首頁精選圖擠掉。
 */
const cloudinaryImages = cloudinaryStore.getFolderImages(hero.cloudinaryFolder)

/**
 * Cloudinary 還沒回來、資料夾不存在或還沒放圖，就用 content/index.yml 的靜態圖。
 *
 * 原本這裡會顯示九塊灰色方塊 —— displayImages 算了卻沒被用到，等於沒有退路。
 */
const heroImages = computed(() => (
  cloudinaryImages.value.length > 0
    ? cloudinaryImages.value
    : props.page.hero.images
))
</script>

<template>
  <!--
    data-snap-page 讓 main.css 在手機／平板寬度對整頁啟用捲動錨點。

    版面分兩塊：上面的 UPageHero 在 lg 以下至少撐滿一個畫面高（100svh 扣掉
    layout 的 pt-10），跑馬燈放在它下面，所以第一屏不會再露出被切一半的照片；
    往下滑時由 snap-start 自動對齊到跑馬燈。lg 以上維持原本的連續版面。
  -->
  <div data-snap-page>
    <UPageHero
      class="max-lg:snap-start"
      :ui="{
        container: 'max-lg:min-h-[calc(100svh-2.5rem)] max-lg:justify-center lg:pb-24',
        headline: headlineClass,
        title: 'text-shadow-md max-w-lg mx-auto',
        links: 'flex-col justify-center items-center'
      }"
    >
      <template #headline>
        <Motion
          :initial="{
            scale: 1.1,
            opacity: 0,
            filter: 'blur(20px)'
          }"
          :animate="{
            scale: 1,
            opacity: 1,
            filter: 'blur(0px)'
          }"
          :transition="{
            duration: 0.6,
            delay: 0.1
          }"
        >
          <NuxtImg
            fit="cover"
            sizes="(max-width: 640px) 128px, (max-width: 1024px) 144px, 152px"
            class="mx-auto w-32 sm:w-36 md:w-38"
            :src="global.picture?.light!"
            :alt="global.picture?.alt!"
            placeholder
            preload
          />
        </Motion>

        <slot name="afterLogo" />
      </template>

      <template #title>
        <Motion
          :initial="{
            scale: 1.1,
            opacity: 0,
            filter: 'blur(20px)'
          }"
          :animate="{
            scale: 1,
            opacity: 1,
            filter: 'blur(0px)'
          }"
          :transition="{
            duration: 0.6,
            delay: 0.1
          }"
        >
          {{ page.title }}
        </Motion>
      </template>

      <template #description>
        <Motion
          :initial="{
            scale: 1.1,
            opacity: 0,
            filter: 'blur(20px)'
          }"
          :animate="{
            scale: 1,
            opacity: 1,
            filter: 'blur(0px)'
          }"
          :transition="{
            duration: 0.6,
            delay: 0.3
          }"
        >
          {{ page.description }}
        </Motion>
      </template>

      <template #links>
        <!-- <Motion
          :initial="{
            scale: 1.1,
            opacity: 0,
            filter: 'blur(20px)'
          }"
          :animate="{
            scale: 1,
            opacity: 1,
            filter: 'blur(0px)'
          }"
          :transition="{
            duration: 0.6,
            delay: 0.5
          }"
        >
          <div
            v-if="page.hero.links"
            class="flex items-center gap-2"
          >
            <UButton v-bind="page.hero.links[0]" />
            <UButton
              :color="global.available ? 'success' : 'error'"
              variant="ghost"
              class="gap-2"
              :to="global.available ? global.meetingLink : ''"
              :label="global.available ? 'Available for new projects' : 'Not available at the moment'"
            >
              <template #leading>
                <span class="relative flex size-2">
                  <span
                    class="absolute inline-flex size-full rounded-full opacity-75"
                    :class="global.available ? 'bg-success animate-ping' : 'bg-error'"
                  />
                  <span
                    class="relative inline-flex size-2 scale-90 rounded-full"
                    :class="global.available ? 'bg-success' : 'bg-error'"
                  />
                </span>
              </template>
            </UButton>
          </div>
        </Motion> -->

        <div class="gap-x-4 inline-flex mt-4">
          <Motion
            v-if="hero?.instagram"
            :initial="{
              scale: 1.1,
              opacity: 0,
              filter: 'blur(20px)'
            }"
            :animate="{
              scale: 1,
              opacity: 1,
              filter: 'blur(0px)'
            }"
            :transition="{
              duration: 0.6,
              delay: 0.5
            }"
          >
            <UButton
              v-bind="{ size: 'md', color: 'neutral', variant: 'ghost', ...hero.instagram }"
            />
          </Motion>
        </div>
      </template>
    </UPageHero>

    <!-- 跑馬燈獨立成一塊：放在滿版的第一屏之下，並且是捲動錨點 -->
    <UContainer class="max-lg:snap-start max-lg:scroll-mt-4 pb-24 sm:pb-32 lg:pb-40">
      <UMarquee
        pause-on-hover
        class="py-2 -mx-8 sm:-mx-12 lg:-mx-16 [--duration:40s] [--gap:0.5rem]"
      >
        <Motion
          v-for="(img, index) in heroImages"
          :key="'img-' + index"
          :initial="{
            scale: 1.1,
            opacity: 0,
            filter: 'blur(20px)'
          }"
          :animate="{
            scale: 1,
            opacity: 1,
            filter: 'blur(0px)'
          }"
          :transition="{
            duration: 0.6,
            delay: index * 0.1
          }"
        >
          <NuxtImg
            width="234"
            height="234"
            class=" aspect-square object-cover"
            v-bind="img"
            placeholder
            preload
          />
        </Motion>
      </UMarquee>
    </UContainer>
  </div>
</template>
