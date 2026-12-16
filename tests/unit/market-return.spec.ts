import { describe, expect, it } from 'vitest'
import { isMarketPath, MARKET_FALLBACK_PATH, resolveMarketReturn } from '../../app/utils/marketReturn'

/**
 * 「我的訂單」的返回鍵會帶客人回到剛剛瀏覽的市集頁。
 * 路徑存在 sessionStorage，客人（或惡意腳本）可以改它，所以只接受站內的市集路徑。
 */
describe('resolveMarketReturn', () => {
  it('接受市集首頁與活動頁', () => {
    expect(resolveMarketReturn('/market')).toBe('/market')
    expect(resolveMarketReturn('/market/6f7ab875-b890-41a3-a4ce-a5f2b070078d')).toBe('/market/6f7ab875-b890-41a3-a4ce-a5f2b070078d')
  })

  it('保留分類篩選，回去時還是同一個分類', () => {
    expect(resolveMarketReturn('/market/abc-123?c=senya')).toBe('/market/abc-123?c=senya')
  })

  it('沒有紀錄時退回市集首頁', () => {
    expect(resolveMarketReturn(null)).toBe(MARKET_FALLBACK_PATH)
    expect(resolveMarketReturn(undefined)).toBe(MARKET_FALLBACK_PATH)
    expect(resolveMarketReturn('')).toBe(MARKET_FALLBACK_PATH)
  })

  it.each([
    'https://evil.example/market',
    '//evil.example/market',
    '/\\evil.example',
    '/me',
    '/market/../admin',
    '/market/abc#x',
    'javascript:alert(1)',
    '/marketplace',
    '/market/abc?c=<script>'
  ])('不是市集路徑的一律退回首頁：%s', (value) => {
    expect(isMarketPath(value)).toBe(false)
    expect(resolveMarketReturn(value)).toBe(MARKET_FALLBACK_PATH)
  })

  it('不是字串也不會出錯', () => {
    expect(resolveMarketReturn(42)).toBe(MARKET_FALLBACK_PATH)
    expect(resolveMarketReturn({})).toBe(MARKET_FALLBACK_PATH)
  })
})
