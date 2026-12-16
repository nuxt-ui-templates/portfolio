/**
 * 「回到剛剛瀏覽的市集」的路徑判斷。
 *
 * 路徑存在 sessionStorage，理論上使用者可以自己改，所以拿出來用之前一律驗證：
 * 只接受 /market 或 /market/<活動 id>，可以帶查詢字串（例如分類 ?c=...），
 * 其他一律當作無效，退回市集首頁。
 */
export const MARKET_FALLBACK_PATH = '/market'

const MARKET_PATH = /^\/market(?:\/[\w-]+)?(?:\?[\w=&%.~-]*)?$/

export function isMarketPath(path: unknown): path is string {
  return typeof path === 'string' && MARKET_PATH.test(path)
}

export function resolveMarketReturn(stored: unknown): string {
  return isMarketPath(stored) ? stored : MARKET_FALLBACK_PATH
}
