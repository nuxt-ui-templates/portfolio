/**
 * 開賣前（活動狀態 upcoming）畫面要用的時間文字。純函式，好測試。
 */

const TAIPEI_PARTS = new Intl.DateTimeFormat('en-GB', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Taipei'
})

/** 開放時間，固定用台北時間顯示，例如「12/20 20:00」 */
export function formatOpensAt(startsAt: string | Date): string {
  const parts = Object.fromEntries(
    TAIPEI_PARTS.formatToParts(new Date(startsAt)).map(part => [part.type, part.value])
  ) as Record<string, string>

  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`
}
