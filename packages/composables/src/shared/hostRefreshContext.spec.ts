import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ref } from 'vue'
import {
  provideHostRefreshContext,
  resetHostRefreshContext,
  useHostRefreshContext,
  type HostRefreshContext,
} from './hostRefreshContext.js'

describe('hostRefreshContext', () => {
  afterEach(() => {
    resetHostRefreshContext()
  })

  it('throws when no host refresh context has been provided', () => {
    expect(() => useHostRefreshContext()).toThrow(
      '@deltares/fews-web-oc-composables host refresh context was not provided.',
    )
  })

  it('returns the provided host refresh context', () => {
    const context: HostRefreshContext = {
      systemTick: ref<Date | undefined>(undefined),
    }

    provideHostRefreshContext(context)

    expect(useHostRefreshContext()).toBe(context)
  })

  it('resets the context when resetHostRefreshContext is called so subsequent reads throw', () => {
    const context: HostRefreshContext = {
      systemTick: ref<Date | undefined>(undefined),
    }

    provideHostRefreshContext(context)
    expect(useHostRefreshContext()).toBe(context)

    resetHostRefreshContext()

    expect(() => useHostRefreshContext()).toThrow(
      '@deltares/fews-web-oc-composables host refresh context was not provided.',
    )
  })
})
