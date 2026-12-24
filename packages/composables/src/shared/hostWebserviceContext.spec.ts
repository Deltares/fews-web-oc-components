import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  provideHostWebserviceContext,
  useHostWebserviceContext,
  type HostWebserviceContext,
} from './hostWebserviceContext.js'

describe('hostWebserviceContext', () => {
  afterEach(() => {
    provideHostWebserviceContext(null)
  })

  it('throws when no host webservice context has been provided', () => {
    expect(() => useHostWebserviceContext()).toThrow(
      '@deltares/fews-web-oc-composables host webservice context was not provided.',
    )
  })

  it('returns the provided host webservice context', () => {
    const context: HostWebserviceContext = {
      getBaseUrl: () => 'https://example.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
    }

    provideHostWebserviceContext(context)

    expect(useHostWebserviceContext()).toBe(context)
  })

  it('resets the context when provided with null so subsequent reads throw', () => {
    const context: HostWebserviceContext = {
      getBaseUrl: () => 'https://example.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
    }

    provideHostWebserviceContext(context)
    expect(useHostWebserviceContext()).toBe(context)

    provideHostWebserviceContext(null)

    expect(() => useHostWebserviceContext()).toThrow(
      '@deltares/fews-web-oc-composables host webservice context was not provided.',
    )
  })
})
