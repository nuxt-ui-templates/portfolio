/** 市集照片要用的兩種寬度（需在 @nuxt/image 的 screens 預設值裡，Vercel 才接受） */
export const MARKET_IMAGE_WIDTH = { thumb: 320, full: 1280 } as const

/**
 * 市集照片走圖片最佳化（正式站是 Vercel），不直接載入好幾 MB 的原圖。
 * Cloudinary 帳號不允許轉檔網址（回 401），所以不能用它縮圖。
 * 其他來源的網址原樣回傳。
 */
export function useMarketImage() {
  const image = useImage()

  return (src: string, width: number) => src.startsWith('https://res.cloudinary.com/')
    ? image(src, { width, quality: 80 })
    : src
}
