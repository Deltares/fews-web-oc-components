import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ref } from 'vue'
import {
  provideHostRefreshContext,
  useHostRefreshContext,
  type HostRefreshContext,
} from './hostRefreshContext.js'

describe('hostRefreshContext', () => {
  afterEach(() => {
    provideHostRefreshContext(null)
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

  it('resets the context when provided with null so subsequent reads throw', () => {
    const context: HostRefreshContext = {
      systemTick: ref<Date | undefined>(undefined),
    }

    provideHostRefreshContext(context)
    expect(useHostRefreshContext()).toBe(context)

    provideHostRefreshContext(null)

    expect(() => useHostRefreshContext()).toThrow(
      '@deltares/fews-web-oc-composables host refresh context was not provided.',
    )
  })
})
