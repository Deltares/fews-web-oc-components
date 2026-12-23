import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createPiWebserviceProvider } from './createPiWebserviceProvider.js'

type TransformRequest = (request: Request) => Promise<Request>

interface ProviderOptions {
  maxUrlLength?: number
  explodeQueryParameters?: boolean
  transformRequestFn?: TransformRequest
}

const mocks = vi.hoisted(() => ({
  constructors: [] as Array<{
    baseUrl: string
    options?: ProviderOptions
  }>,
}))

vi.mock('@deltares/fews-pi-requests', () => ({
  PiWebserviceProvider: class {
    constructor(baseUrl: string, options?: ProviderOptions) {
      mocks.constructors.push({ baseUrl, options })
    }
  },
}))

describe('createPiWebserviceProvider', () => {
  beforeEach(() => {
    mocks.constructors.length = 0
  })

  it('configures authorization headers and the active abort signal', async () => {
    const abortController = new AbortController()
    createPiWebserviceProvider(
      {
        baseUrl: 'https://example.localhost/fewswebservices',
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer example-token' }),
      },
      () => abortController.signal,
    )

    const call = mocks.constructors[0]
    expect(call.baseUrl).toBe('https://example.localhost/fewswebservices')
    expect(call.options?.transformRequestFn).toBeDefined()

    const transformRequestFn = call.options?.transformRequestFn
    if (!transformRequestFn) {
      throw new Error('Expected PI provider request transform')
    }

    const request = await transformRequestFn(
      new Request('https://example.localhost/fewswebservices/rest/fewspiservice/v1/locations'),
    )

    expect(request.headers.get('Authorization')).toBe('Bearer example-token')
    expect(request.signal.aborted).toBe(false)

    abortController.abort()
    expect(request.signal.aborted).toBe(true)
  })

  it('forwards maxUrlLength and explodeQueryParameters when defined', () => {
    createPiWebserviceProvider({
      baseUrl: 'https://example.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
      maxUrlLength: 2048,
      explodeQueryParameters: false,
    })

    const call = mocks.constructors[0]
    expect(call.options?.maxUrlLength).toBe(2048)
    expect(call.options?.explodeQueryParameters).toBe(false)
  })

  it('omits maxUrlLength and explodeQueryParameters when undefined', () => {
    createPiWebserviceProvider({
      baseUrl: 'https://example.localhost/fewswebservices',
      getAuthorizationHeaders: async () => new Headers(),
    })

    const call = mocks.constructors[0]
    expect(call.options).toBeDefined()
    expect('maxUrlLength' in call.options!).toBe(false)
    expect('explodeQueryParameters' in call.options!).toBe(false)
  })
})
