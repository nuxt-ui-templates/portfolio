const STORAGE_KEY = 'tranquil:market-last-path'

/**
 * 記住使用者最後瀏覽的市集頁（含分類篩選），讓「我的訂單」能一鍵回去。
 *
 * 用 sessionStorage 而不是網址參數：從導覽列頭像、瀏覽器內的訂單圖示、
 * 下單成功的連結進 /me，每一條路都會自動有回程，不必每個入口各自帶參數。
 *
 * 讀取放在 onMounted：伺服器端渲染拿不到 sessionStorage，
 * 第一次渲染兩邊都用預設值（市集首頁），掛載後才換成真正的路徑，不會 hydration 不一致。
 */
export function useMarketReturn() {
  const lastPath = useState<string | null>('market:last-path', () => null)

  onMounted(() => {
    lastPath.value = sessionStorage.getItem(STORAGE_KEY)
  })

  /** 目前能回去的路徑；沒有紀錄或紀錄無效時退回市集首頁 */
  const backTo = computed(() => resolveMarketReturn(lastPath.value))

  function remember(path: string) {
    if (!import.meta.client || !isMarketPath(path)) {
      return
    }

    lastPath.value = path
    sessionStorage.setItem(STORAGE_KEY, path)
  }

  return { backTo, remember }
}
