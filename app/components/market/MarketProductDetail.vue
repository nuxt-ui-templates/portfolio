<script setup lang="ts">
import type { MarketProduct } from '~/stores/market'

/**
 * 商品詳細資訊面板（需求 6）。
 *
 * 做成覆蓋在瀏覽器之上的面板而不是另一個路由：
 * 需求要求關閉後必須回到原本正在瀏覽的商品並保留瀏覽進度，
 * 換頁再回來就得想辦法還原狀態，覆蓋面板則天生不會丟失。
 */
const props = defineProps<{
  open: boolean
  product: MarketProduct | null
}>()

const emit = defineEmits<{ close: [] }>()

const contact = useAppConfig().market.contact

const SPEC_LABELS: Record<string, string> = {
  dimensions: '尺寸',
  weight: '重量',
  material: '材質',
  technique: '製作方式',
  firingTemperature: '燒成溫度',
  glaze: '釉色與表面特色',
  variation: '手工製作的自然差異'
}

const IMAGE_GROUP_LABELS: Record<string, string> = {
  front: '正面',
  side: '側面',
  back: '背面',
  bottom: '底部',
  detail: '陶土細節',
  process: '製作過程'
}

const specs = computed(() =>
  Object.entries(SPEC_LABELS)
    .map(([key, label]) => ({ key, label, value: props.product?.specifications?.[key] }))
    .filter(item => Boolean(item.value))
)

/** 有標 kind 的照片分組顯示；沒標的集中在「作品照片」 */
const groupedImages = computed(() => {
  const product = props.product

  if (!product) {
    return []
  }

  const groups = new Map<string, { label: string, images: MarketProduct['images'] }>()

  for (const image of product.images) {
    const key = image.kind ?? 'gallery'
    const label = image.kind ? (IMAGE_GROUP_LABELS[image.kind] ?? image.kind) : '作品照片'
    const bucket = groups.get(key) ?? { label, images: [] }
    bucket.images.push(image)
    groups.set(key, bucket)
  }

  return [...groups.values()]
})

// 面板開啟時鎖住背景捲動，避免 iOS 把捲動傳遞到底下的瀏覽器
watch(() => props.open, (open) => {
  if (!import.meta.client) {
    return
  }

  document.body.style.overflow = open ? 'hidden' : ''
})

onUnmounted(() => {
  if (import.meta.client) {
    document.body.style.overflow = ''
  }
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="market-animated transition-all duration-300 ease-out"
      leave-active-class="market-animated transition-all duration-200 ease-in"
      enter-from-class="opacity-0 translate-y-6"
      leave-to-class="opacity-0 translate-y-6"
    >
      <div
        v-if="props.open && props.product"
        class="fixed inset-0 z-50 overflow-y-auto bg-paper text-neutral-800"
        role="dialog"
        aria-label="商品詳細資訊"
        :style="{ paddingTop: 'var(--market-safe-top)', paddingBottom: 'var(--market-safe-bottom)' }"
      >
        <header
          class="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-200 bg-paper/90 px-5 py-3 backdrop-blur"
        >
          <div class="min-w-0">
            <p class="truncate text-base font-light tracking-[0.06em] text-neutral-900">
              {{ props.product.name }}
            </p>
            <p
              v-if="props.product.category || props.product.code"
              class="mt-0.5 flex items-center gap-2 text-[10.5px] tracking-[0.18em] text-neutral-500"
            >
              <span
                v-if="props.product.category"
                class="text-[11px] text-neutral-700"
              >{{ props.product.category.name }}</span>
              <span
                v-if="props.product.category && props.product.code"
                class="h-2.5 w-px bg-neutral-300"
                aria-hidden="true"
              />
              <span v-if="props.product.code">作品編號 {{ props.product.code }}</span>
            </p>
          </div>
          <button
            type="button"
            class="-mr-[11px] grid size-10 place-items-center text-neutral-600 transition-colors hover:text-neutral-900"
            aria-label="關閉詳細資訊"
            @click="emit('close')"
          >
            <UIcon
              name="i-lucide-x"
              class="size-[18px]"
            />
          </button>
        </header>

        <div class="mx-auto max-w-2xl space-y-9 px-5 py-6">
          <section
            v-for="group in groupedImages"
            :key="group.label"
            class="space-y-3"
          >
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              {{ group.label }}
            </h2>
            <div class="grid grid-cols-2 gap-3">
              <img
                v-for="(image, index) in group.images"
                :key="image.src + index"
                :src="image.src"
                :alt="image.alt ?? props.product.name"
                loading="lazy"
                decoding="async"
                class="aspect-square w-full rounded-xs object-cover bg-paper-deep"
              >
            </div>
          </section>

          <section
            v-if="props.product.description"
            class="space-y-2"
          >
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              作品介紹
            </h2>
            <p class="whitespace-pre-line text-[15px] leading-[1.9] tracking-[0.04em]">
              {{ props.product.description }}
            </p>
          </section>

          <section
            v-if="specs.length > 0"
            class="space-y-3"
          >
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              作品規格
            </h2>
            <dl class="divide-y divide-neutral-200">
              <div
                v-for="spec in specs"
                :key="spec.key"
                class="grid grid-cols-3 gap-3 py-2.5 text-sm"
              >
                <dt class="text-neutral-500">
                  {{ spec.label }}
                </dt>
                <dd class="col-span-2">
                  {{ spec.value }}
                </dd>
              </div>
            </dl>
          </section>

          <section
            v-if="props.product.story"
            class="space-y-2"
          >
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              作品故事
            </h2>
            <p class="whitespace-pre-line text-[15px] leading-[1.9] tracking-[0.04em] text-neutral-700">
              {{ props.product.story }}
            </p>
          </section>

          <section
            v-if="props.product.purchaseNotes"
            class="market-note space-y-2 !py-4"
          >
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              購買須知
            </h2>
            <p class="whitespace-pre-line text-[13px] leading-[1.9]">
              {{ props.product.purchaseNotes }}
            </p>
          </section>

          <section class="market-note space-y-3 !py-4">
            <h2 class="text-[11px] tracking-[0.22em] text-neutral-500">
              想進一步了解這件作品？
            </h2>
            <p class="text-[13px] leading-[1.9]">
              尺寸、色澤、使用方式或其他細節，歡迎到 {{ contact.label }} 私訊詢問。
            </p>
            <a
              :href="contact.url"
              target="_blank"
              rel="noopener noreferrer"
              class="market-btn market-btn--quiet !h-10 !no-underline"
            >
              <UIcon
                name="i-simple-icons-instagram"
                class="size-3.5"
              />
              私訊 {{ contact.label }} 詢問
            </a>
          </section>

          <div class="flex items-baseline justify-between border-t border-neutral-200 pt-5">
            <span class="text-[11px] tracking-[0.22em] text-neutral-500">售價</span>
            <span class="text-[1.375rem] tracking-[0.04em] tabular-nums">NT$ {{ props.product.price.toLocaleString('zh-TW') }}</span>
          </div>
          <div class="flex items-baseline justify-between -mt-4">
            <span class="text-[11px] tracking-[0.22em] text-neutral-500">應付訂金</span>
            <span class="text-[15px] tracking-[0.04em] tabular-nums text-neutral-600">
              NT$ {{ props.product.deposit.toLocaleString('zh-TW') }}
            </span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
