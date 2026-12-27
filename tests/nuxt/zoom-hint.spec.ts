import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MarketZoomHint from '../../app/components/market/MarketZoomHint.vue'

describe('放大提示', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function mountHint() {
    const wrapper = await mountSuspended(MarketZoomHint, { props: { ready: false, zoomed: false } })
    vi.useFakeTimers()

    return wrapper
  }

  async function advance(wrapper: Awaited<ReturnType<typeof mountHint>>, ms: number) {
    vi.advanceTimersByTime(ms)
    await wrapper.vm.$nextTick()
  }

  it('照片載入一秒後出現，幾秒後自己消失', async () => {
    const wrapper = await mountHint()
    await wrapper.setProps({ ready: true })

    await advance(wrapper, 1000)
    expect(wrapper.text()).toContain('放大看細節')

    await advance(wrapper, 4000)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('出現過兩次就不再出現', async () => {
    window.localStorage.setItem('market-zoom-hint', JSON.stringify({ shown: 2 }))
    const wrapper = await mountHint()
    await wrapper.setProps({ ready: true })

    await advance(wrapper, 1000)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('放大過就收掉並記住', async () => {
    const wrapper = await mountHint()
    await wrapper.setProps({ ready: true })
    await advance(wrapper, 1000)

    await wrapper.setProps({ zoomed: true })

    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(window.localStorage.getItem('market-zoom-hint')).toContain('"learned":true')
  })
})
