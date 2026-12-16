<script setup lang="ts">
import type { ActionFeedback } from '~/composables/useActionFeedback'

/**
 * 動作結果列（後台與前台共用）。
 *
 * 排在版面裡而不是浮在上面：不會蓋住正在看的那一列，捲動時也跟著走。
 * aria-live="polite" 讓螢幕閱讀器照樣會念出來 —— 這是彈出式通知
 * 原本在無障礙上唯一真正的優勢，拿掉 toast 不該把它一起拿掉。
 */
defineProps<{
  feedback: ActionFeedback | null
  /** 錯誤訊息不會自己消失，給一個手動關掉的方式 */
  onDismiss?: () => void
  /**
   * 沒有訊息時不佔任何高度（預設會保留一行避免版面跳動）。
   * 版面很緊的前台頁面用這個：寧可訊息出現時內容往下推一點，也不要平時就空一大塊。
   */
  compact?: boolean
}>()

const TONE_CLASS: Record<string, string> = {
  success: 'border-primary-300 bg-primary-50 text-primary-900 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-primary-200',
  error: 'border-red-300 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200',
  info: 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300'
}

const TONE_ICON: Record<string, string> = {
  success: 'i-lucide-check',
  error: 'i-lucide-triangle-alert',
  info: 'i-lucide-info'
}
</script>

<template>
  <!-- 預設保留一行高度，訊息出現與消失時版面不會上下跳 -->
  <div
    :class="compact ? (feedback ? 'my-4' : '') : 'mb-4 min-h-10'"
    aria-live="polite"
  >
    <Transition
      enter-active-class="transition-opacity duration-150"
      leave-active-class="transition-opacity duration-150"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="feedback"
        :key="feedback.at"
        class="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
        :class="TONE_CLASS[feedback.tone]"
      >
        <UIcon
          :name="TONE_ICON[feedback.tone] ?? 'i-lucide-info'"
          class="mt-0.5 size-4 shrink-0"
        />
        <div class="min-w-0 flex-1">
          <p>{{ feedback.title }}</p>
          <p
            v-if="feedback.detail"
            class="mt-0.5 text-xs opacity-80"
          >
            {{ feedback.detail }}
          </p>
        </div>
        <button
          v-if="onDismiss"
          type="button"
          class="shrink-0 rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
          aria-label="關閉訊息"
          @click="onDismiss"
        >
          <UIcon
            name="i-lucide-x"
            class="size-4"
          />
        </button>
      </div>
    </Transition>
  </div>
</template>
