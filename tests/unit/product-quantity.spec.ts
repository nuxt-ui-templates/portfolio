import { describe, expect, it } from 'vitest'
import { resolveProductStatus } from '../../server/utils/marketOrders'

describe('多個數量的作品狀態', () => {
  it('還有名額就是開放選購', () => {
    expect(resolveProductStatus(3, ['completed', 'pending_deposit'])).toBe('available')
  })

  it('名額滿了但還沒全部成交是保留中', () => {
    expect(resolveProductStatus(2, ['completed', 'deposit_confirmed'])).toBe('reserved')
    // 逾期只是標記，名額仍佔著
    expect(resolveProductStatus(1, ['expired'])).toBe('reserved')
  })

  it('名額滿了而且全部成交才是售完', () => {
    expect(resolveProductStatus(2, ['completed', 'completed'])).toBe('sold')
  })
})
