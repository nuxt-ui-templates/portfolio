<script setup lang="ts">
const { data: page } = await useAsyncData('index', () => {
  return queryCollection('index').first()
})
if (!page.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Page not found',
    fatal: true
  })
}

const DEFAULT_OG_IMAGE = 'https://tranquilisland.site/market-entry.jpg'

const seo = computed(() => page.value?.seo)
const siteUrl = useRequestURL().origin

useSeoMeta({
  title: seo.value?.title || page.value?.title,
  description: seo.value?.description || page.value?.description,
  ogTitle: seo.value?.title || page.value?.title,
  ogDescription: seo.value?.description || page.value?.description,
  ogImage: seo.value?.ogImage || DEFAULT_OG_IMAGE,
  ogUrl: siteUrl,
  ogType: 'website',
  ogLocale: 'zh_TW',
  twitterCard: 'summary_large_image',
  twitterTitle: seo.value?.title || page.value?.title,
  twitterDescription: seo.value?.description || page.value?.description,
  twitterImage: seo.value?.ogImage || DEFAULT_OG_IMAGE
})

// JSON-LD 結構化資料 - 在地商家/品牌
const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'LocalBusiness',
  'name': '清嶼 Tranquil Island',
  'description': seo.value?.description || '「美好生活，是與內心寧靜相遇。」透過陶藝紀錄日常，並期望作品融入生活，喚起那份安靜而深刻的美好。',
  'url': siteUrl,
  'image': seo.value?.ogImage || DEFAULT_OG_IMAGE,
  'sameAs': ['https://www.instagram.com/tranquil._.island/'],
  'keywords': seo.value?.keywords || '手作陶瓷,陶藝,手捏,盤築,手感器皿,陶瓷'
}

useHead({
  htmlAttrs: { lang: 'zh-TW' },
  meta: seo.value?.keywords ? [{ name: 'keywords', content: String(seo.value.keywords) }] : [],
  link: [{ rel: 'canonical', href: siteUrl }],
  script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(jsonLd) }]
})
</script>

<template>
  <UPage v-if="page">
    <LandingHero :page>
      <!-- 市集入口放在 logo 正下方：進站第一眼就是市集，品牌標題與照片牆往下移 -->
      <template #afterLogo>
        <MarketEntry image="/market-entry.jpg" />
      </template>
    </LandingHero>

    <!-- <LandingMappage :page>
      <LandingWorkExperience :page />
    </LandingMappage> -->
    <!-- <UPageSection
      :ui="{
        container: '!pt-0 lg:grid lg:grid-cols-2 lg:gap-0'
      }"
    >
      <LandingAbout :page />
      <LandingAboutQuote :page />
    </UPageSection> -->

    <LandingInstagram :page />
    <!-- <LandingBlog :page />
    <LandingTestimonials :page /> -->
    <!-- <LandingFAQ :page /> -->
  </UPage>
</template>
