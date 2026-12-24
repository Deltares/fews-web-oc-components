import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  provideHostWebserviceContext,
  resetHostWebserviceContext,
} from '../../shared/hostWebserviceContext.js'
import { resolveWebserviceContext } from './resolveWebserviceContext.js'

describe('resolveWebserviceContext', () => {
  afterEach(() => {
    resetHostWebserviceContext()
  })

  it('resolves PiWebserviceProvider options from host context', () => {
    const getAuthorizationHeaders = async () => new Headers({ Authorization: 'Bearer host-token' })

    provideHostWebserviceContext({
      getBaseUrl: () => 'https://host.localhost/fewswebservices',
      getAuthorizationHeaders,
      maxUrlLength: 2048,
      explodeQueryParameters: false,
    })

    const resolved = resolveWebserviceContext()

    expect(resolved.baseUrl).toBe('https://host.localhost/fewswebservices')
    expect(resolved.getAuthorizationHeaders).toBe(getAuthorizationHeaders)
    expect(resolved.maxUrlLength).toBe(2048)
    expect(resolved.explodeQueryParameters).toBe(false)
  })

  it('leaves optional PiWebserviceProvider options undefined when omitted in host context', () => {
    provideHostWebserviceContext({
      getBaseUrl: () => 'https://host.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
    })

    const resolved = resolveWebserviceContext()

    expect(resolved.maxUrlLength).toBeUndefined()
    expect(resolved.explodeQueryParameters).toBeUndefined()
  })

  it('resolves PiWebserviceProvider options from explicit override', async () => {
    provideHostWebserviceContext({
      getBaseUrl: () => 'https://host.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
      maxUrlLength: 4096,
      explodeQueryParameters: true,
    })

    const resolved = resolveWebserviceContext({
      baseUrl: 'https://override.localhost/fewswebservices',
      maxUrlLength: 1024,
      explodeQueryParameters: false,
    })

    expect(resolved.baseUrl).toBe('https://override.localhost/fewswebservices')
    expect(resolved.maxUrlLength).toBe(1024)
    expect(resolved.explodeQueryParameters).toBe(false)
    expect([...(await resolved.getAuthorizationHeaders()).entries()]).toEqual([])
  })

  it('does not inherit host options when explicit override omits them', () => {
    provideHostWebserviceContext({
      getBaseUrl: () => 'https://host.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
      maxUrlLength: 2048,
      explodeQueryParameters: false,
    })

    const resolved = resolveWebserviceContext({
      baseUrl: 'https://override.localhost/fewswebservices',
    })

    expect(resolved.maxUrlLength).toBeUndefined()
    expect(resolved.explodeQueryParameters).toBeUndefined()
  })
})
