export default defineAppConfig({
  hero: {
    /**
     * 首頁 Hero 跑馬燈要抓 Cloudinary 哪一個資料夾。
     *
     * 不指定資料夾的話抓的是「最新的 N 張」—— 後台每上傳一張作品照，
     * 首頁的精選圖就會被擠掉一張，所以這裡必須固定一個資料夾。
     * 資料夾不存在或還沒放圖，會退回 content/index.yml 的靜態圖
     * （那組是範本附的風景照，不是陶藝照，所以不該長期靠它）。
     *
     * TQ001 本來是商品資料夾，現在暫時兼任首頁精選。想換成專門的首頁相簿時，
     * 在 Cloudinary 開一個資料夾把圖放進去，改這裡一個字串就好。
     */
    cloudinaryFolder: 'TQ001',
    instagram: {
      'icon': 'i-simple-icons-instagram',
      'to': 'https://www.instagram.com/tranquil._.island/',
      'target': '_blank',
      'aria-label': 'Tranquil Island on Instagram'
    }
  },
  /**
   * 線上市集的匯款資訊。放在 app.config 而不是寫死在元件裡，
   * 換銀行或換帳號時只要改這裡一處。
   * 這些是對外公開的收款資訊，不是機密，不需要走環境變數。
   */
  market: {
    /** 全部作品共用的購買須知。每場市集第一次送匯款資料時要勾選同意。 */
    purchaseTerms: [
      '作品皆為手工製作保有手感肌理，作品的尺寸存在些微誤差。',
      '作品在燒製過程中會產生小黑點、裂紋開片、氣孔、顆粒皆屬於正常現象不影響使用。',
      '商品會因觀看螢幕不同與實際作品存在些微的色差。',
      '乾燥花不另外附上。'
    ],
    /**
     * 客人想先了解作品細節時的詢問管道（開賣前尤其常用）。
     * 要換成 Facebook 粉專或 LINE，只要改這裡的網址與名稱。
     */
    contact: {
      label: 'Instagram',
      /** 句子裡用的簡稱，例如「請到IG私訊詢問」 */
      shortLabel: 'IG',
      url: 'https://www.instagram.com/tranquil._.island/'
    },
    bank: {
      bankName: '國泰銀行',
      bankCode: '013',
      accountName: '詹O霖',
      accountNumber: '117506213813',
      note: '匯款後請回到「我的訂單」填寫帳號末五碼，我們核對入帳後會再與你聯繫。'
    }
  },
  global: {
    picture: {
      dark: '/hero/logo.jpg',
      light: '/hero/logo.jpg',
      alt: 'My profile picture'
    },
    meetingLink: 'https://cal.com/',
    email: 'ui-pro@nuxt.com',
    available: true
  },
  ui: {
    // 主要按鈕（實心品牌色）一律白字，含「確認送出」
    button: {
      compoundVariants: [
        { color: 'primary', variant: 'solid', class: 'text-white' }
      ]
    },
    colors: {
      // brand 的 500 就是品牌色 #a7be8c（定義在 assets/css/main.css 的 @theme）。
      // 先前用 Tailwind 內建的 green 只是近似值，與實際品牌色有明顯色偏。
      primary: 'brand',
      neutral: 'stone' // 中性色：米灰色 (#f5f5f0)
    },
    /**
     * 站內通知的 Toast：暖白紙色、一條細框、很淡的陰影，沒有彩色。
     * 進度條（倒數）用品牌綠的細線。
     */
    toast: {
      slots: {
        root: 'rounded-md bg-paper shadow-[0_6px_20px_rgba(74,73,66,0.1)] ring-neutral-200 py-3 pl-4 pr-2 gap-3 items-start',
        title: 'text-[13px] leading-[1.6] tracking-[0.05em] text-neutral-900',
        description: 'line-clamp-2 text-[12px] leading-[1.7] tracking-[0.03em] text-neutral-600',
        icon: 'size-4 mt-[3px] text-brand-700',
        // 關閉鈕：視覺是個小叉，點擊區 44px（-my 把多出來的高度收回去，不撐高 Toast）
        close: 'size-11 -my-3 shrink-0 justify-center text-neutral-500 hover:text-neutral-900'
      }
    },
    pageHero: {
      slots: {
        container: 'py-18 sm:py-24 lg:py-32',
        title: 'mx-auto max-w-xl text-pretty text-3xl sm:text-4xl lg:text-5xl',
        description: 'mt-2 text-md mx-auto max-w-2xl text-pretty sm:text-md text-muted',
        footer: 'mt-0'
      }
    }
  },
  footer: {
    credits: `Built with Tranquil Island • © ${new Date().getFullYear()}`,
    colorMode: false,
    links: [
      { label: '隱私政策', to: '/privacy' },
      { label: '用戶資料刪除', to: '/data-deletion' },
      {
        'icon': 'i-simple-icons-instagram',
        'to': 'https://www.instagram.com/tranquil._.island/',
        'target': '_blank',
        'aria-label': 'Tranquil Island on Instagram'
      }
    ]
  }
})
