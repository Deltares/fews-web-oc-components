import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type ForecastTimesFilter,
  type WorkflowForecastTimesResponse,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiForecastTimes, type UsePiForecastTimesOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const forecastTimesUrl = `${baseUrl}/rest/fewspiservice/v1/workflows/forecasttimes`

interface PendingRequest {
  request: Request
  respond: (body: unknown, status?: number) => void
}

const forecastTimesResponse: WorkflowForecastTimesResponse = {
  selectedTimeZero: '2026-01-01T12:00:00Z',
  previousTimeZeros: ['2026-01-01T06:00:00Z', '2026-01-01T00:00:00Z'],
  nextTimeZeros: ['2026-01-01T18:00:00Z'],
  valid: true,
}

const emptyForecastTimesResponse: WorkflowForecastTimesResponse = {
  selectedTimeZero: '',
  previousTimeZeros: [],
  nextTimeZeros: [],
  valid: false,
}

let pending: PendingRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function setup(options: Partial<UsePiForecastTimesOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const result = scope.run(() =>
    usePiForecastTimes({
      filter: ref<ForecastTimesFilter>({
        workflowId: 'workflow-1',
        timeZero: '2026-01-01T12:00:00Z',
      }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...result, scope }
}

describe('usePiForecastTimes', () => {
  beforeEach(() => {
    pending = []
    scopes = []
    fetchMock = vi.fn<(request: Request) => Promise<Response>>(
      (request: Request) =>
        new Promise<Response>((resolve, reject) => {
          if (request.signal.aborted) {
            reject(new DOMException('Aborted', 'AbortError'))
            return
          }
          request.signal.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
          pending.push({
            request,
            respond: (body, status = 200) =>
              resolve(
                new Response(JSON.stringify(body), {
                  status,
                  headers: { 'Content-Type': 'application/json' },
                }),
              ),
          })
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(async () => {
    scopes.forEach((scope) => scope.stop())
    await flush()
    provideHostWebserviceContext(null as unknown as HostWebserviceContext)
    provideHostRefreshContext(null as unknown as HostRefreshContext)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('fetches forecast times using the current filter and exposes the raw response', async () => {
    const { fetch, forecastTimes, loading, refreshing, hasLoaded, hasAttempted, isEmpty } = setup()

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const request = pending[0].request
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe(forecastTimesUrl)
    expect(url.searchParams.get('workflowId')).toBe('workflow-1')
    expect(url.searchParams.get('timeZero')).toBe('2026-01-01T12:00:00Z')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respond(forecastTimesResponse)
    await fetchPromise

    expect(forecastTimes.value).toEqual(forecastTimesResponse)
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('reports an empty successful result when no time zeros are returned', async () => {
    const { fetch, isEmpty, hasLoaded, forecastTimes } = setup()
    const fetchPromise = fetch()
    await flush()
    pending[0].respond(emptyForecastTimesResponse)
    await fetchPromise

    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)
    expect(forecastTimes.value).toEqual(emptyForecastTimesResponse)
  })

  it('reports non-empty when previous or next time zeros are present', async () => {
    const { fetch, isEmpty, hasLoaded } = setup()
    const fetchPromise = fetch()
    await flush()
    pending[0].respond({
      selectedTimeZero: '',
      previousTimeZeros: ['2026-01-01T06:00:00Z'],
      nextTimeZeros: [],
      valid: false,
    })
    await fetchPromise

    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(false)
  })

  it('supports a reactive getter as filter', async () => {
    const workflowId = ref<string | undefined>('workflow-1')
    const timeZero = ref<string | undefined>('2026-01-01T12:00:00Z')

    const { fetch, forecastTimes, hasLoaded } = setup({
      filter: () =>
        workflowId.value && timeZero.value
          ? { workflowId: workflowId.value, timeZero: timeZero.value }
          : undefined,
    })

    const fetchPromise = fetch()
    await flush()
    pending[0].respond(forecastTimesResponse)
    await fetchPromise
    expect(forecastTimes.value).toEqual(forecastTimesResponse)

    timeZero.value = '2026-01-01T18:00:00Z'
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(new URL(pending[1].request.url).searchParams.get('timeZero')).toBe(
      '2026-01-01T18:00:00Z',
    )
    expect(forecastTimes.value).toBeUndefined()
    expect(hasLoaded.value).toBe(false)

    const updatedResponse: WorkflowForecastTimesResponse = {
      selectedTimeZero: '2026-01-01T18:00:00Z',
      previousTimeZeros: ['2026-01-01T12:00:00Z'],
      nextTimeZeros: [],
      valid: true,
    }
    pending[1].respond(updatedResponse)
    await flush()

    expect(forecastTimes.value).toEqual(updatedResponse)
    expect(hasLoaded.value).toBe(true)
  })

  it('does not request forecast times when the filter is undefined', async () => {
    const filter = ref<ForecastTimesFilter | undefined>(undefined)
    const { fetch, forecastTimes, hasLoaded, hasAttempted, isEmpty } = setup({
      filter,
    })

    await fetch()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(forecastTimes.value).toBeUndefined()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)
  })

  it('does not fetch an initially undefined filter even when immediate is true', async () => {
    const { fetch } = setup({
      filter: ref<ForecastTimesFilter | undefined>(undefined),
      refresh: { policies: [], immediate: true },
    })
    await fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports request errors and rethrows them', async () => {
    const { fetch, error, hasLoaded, hasAttempted, isEmpty, loading } = setup()
    const fetchPromise = fetch()
    await flush()
    pending[0].respond({}, 500)

    await expect(fetchPromise).rejects.toThrow('Fetch Error')
    expect(error.value).toBeInstanceOf(Error)
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
  })

  it('retains the last successful result when a refresh fails', async () => {
    const { fetch, forecastTimes, error, hasLoaded, hasAttempted, isEmpty } = setup()
    const initialFetch = fetch()
    await flush()
    pending[0].respond(forecastTimesResponse)
    await initialFetch

    const refresh = fetch()
    await flush()
    pending[1].respond({}, 500)

    await expect(refresh).rejects.toThrow('Fetch Error')
    expect(forecastTimes.value).toEqual(forecastTimesResponse)
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(error.value).toBeInstanceOf(Error)
  })

  it('fetches and updates its result when the filter changes', async () => {
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, forecastTimes, hasLoaded, hasAttempted, loading } = setup({
      filter,
    })
    const fetchPromise = fetch()
    await flush()
    pending[0].respond(forecastTimesResponse)
    await fetchPromise

    filter.value = {
      workflowId: 'workflow-2',
      timeZero: '2026-01-02T00:00:00Z',
    }
    expect(forecastTimes.value).toBeUndefined()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const refreshedUrl = new URL(pending[1].request.url)
    expect(refreshedUrl.searchParams.get('workflowId')).toBe('workflow-2')
    expect(refreshedUrl.searchParams.get('timeZero')).toBe('2026-01-02T00:00:00Z')

    pending[1].respond(forecastTimesResponse)
    await flush()

    expect(forecastTimes.value).toEqual(forecastTimesResponse)
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
  })

  it('clears forecast times and aborts pending work when the filter becomes undefined', async () => {
    const filter = ref<ForecastTimesFilter | undefined>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, forecastTimes, hasLoaded, hasAttempted, loading, refreshing } = setup({ filter })
    const fetchPromise = fetch()
    await flush()
    const firstRequest = pending[0].request

    filter.value = undefined
    await flush()
    await fetchPromise

    expect(firstRequest.signal.aborted).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(forecastTimes.value).toBeUndefined()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('does not reset loaded data when the filter is replaced by an equal object', async () => {
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, forecastTimes, hasLoaded } = setup({ filter })
    const promise = fetch()
    await flush()
    pending[0].respond(forecastTimesResponse)
    await promise

    filter.value = {
      timeZero: '2026-01-01T12:00:00Z',
      workflowId: 'workflow-1',
      documentVersion: undefined,
      documentFormat: DocumentFormat.PI_JSON,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(forecastTimes.value).toEqual(forecastTimesResponse)
    expect(hasLoaded.value).toBe(true)
  })

  it('shares the promise for concurrent identical fetches', async () => {
    const { fetch, forecastTimes } = setup()
    const firstFetch = fetch()
    await flush()
    const firstRequest = pending[0].request

    const secondFetch = fetch()
    await flush()

    expect(secondFetch).toBe(firstFetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(firstRequest.signal.aborted).toBe(false)
    pending[0].respond(forecastTimesResponse)
    await Promise.all([firstFetch, secondFetch])
    expect(forecastTimes.value).toEqual(forecastTimesResponse)
  })

  it('keeps overlapping requests tied to their own signal while authorization resolves', async () => {
    const authorizationResolvers: Array<(headers: Headers) => void> = []
    const getAuthorizationHeaders = vi.fn<() => Promise<Headers>>(
      () =>
        new Promise<Headers>((resolve) => {
          authorizationResolvers.push(resolve)
        }),
    )
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch } = setup({
      filter,
      webservice: { baseUrl, getAuthorizationHeaders },
    })

    const firstFetch = fetch()
    await flush()
    filter.value = {
      workflowId: 'workflow-2',
      timeZero: '2026-01-01T12:00:00Z',
    }
    const secondFetch = fetch()
    await flush()

    authorizationResolvers[0](new Headers())
    await flush()
    const firstRequest = fetchMock.mock.calls[0][0] as Request
    authorizationResolvers[1](new Headers())
    await flush()
    const secondRequest = pending[0].request

    expect(firstRequest.signal.aborted).toBe(true)
    expect(secondRequest.signal.aborted).toBe(false)

    pending[0].respond(forecastTimesResponse)
    await Promise.all([firstFetch, secondFetch])
  })

  it('cancels the current request without reporting an error', async () => {
    const { fetch, cancel, loading, refreshing, error } = setup()
    const fetchPromise = fetch()
    await flush()
    const request = pending[0].request

    cancel()
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
    await fetchPromise

    expect(request.signal.aborted).toBe(true)
    expect(error.value).toBeNull()
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('supersedes changed parameters and ignores stale responses', async () => {
    fetchMock.mockImplementationOnce(
      (request: Request) =>
        new Promise<Response>((resolve) => {
          pending.push({
            request,
            respond: (body) => resolve(new Response(JSON.stringify(body))),
          })
        }),
    )
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, forecastTimes, loading, error } = setup({ filter })
    const firstPromise = fetch()
    await flush()

    filter.value.workflowId = 'workflow-2'
    const secondPromise = fetch()
    await flush()
    expect(pending[0].request.signal.aborted).toBe(true)

    pending[0].respond(forecastTimesResponse)
    await firstPromise
    expect(forecastTimes.value).toBeUndefined()
    expect(loading.value).toBe(true)
    expect(fetch()).toBe(secondPromise)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    pending[1].respond(emptyForecastTimesResponse)
    await secondPromise
    expect(forecastTimes.value).toEqual(emptyForecastTimesResponse)
    expect(error.value).toBeNull()
  })

  it('permits retry after failure, synchronous provider failure, and cancellation', async () => {
    const { fetch, cancel, error, loading, hasLoaded, hasAttempted } = setup()

    const firstPromise = fetch()
    await flush()
    pending[0].respond({}, 500)
    await expect(firstPromise).rejects.toThrow('Fetch Error')

    const cancelPromise = fetch()
    await flush()
    cancel()
    await cancelPromise

    vi.spyOn(PiWebserviceProvider.prototype, 'getForecastTimes').mockImplementationOnce(() => {
      throw new Error('Synchronous failure')
    })
    await expect(fetch()).rejects.toThrow('Synchronous failure')

    const retryPromise = fetch()
    expect(loading.value).toBe(true)
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(true)
    await flush()
    pending[pending.length - 1].respond(forecastTimesResponse)
    await retryPromise

    expect(error.value).toBeNull()
    expect(loading.value).toBe(false)
    expect(hasLoaded.value).toBe(true)
  })

  it('fetches unchanged filters again for explicit refreshes after completion', async () => {
    const { fetch, requestRefresh, refreshing, lastRefreshAt } = setup()
    const firstPromise = fetch()
    await flush()
    pending[0].respond(forecastTimesResponse)
    await firstPromise

    requestRefresh()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respond(forecastTimesResponse)
    await flush()
    expect(refreshing.value).toBe(false)
    expect(lastRefreshAt.value).toBeInstanceOf(Date)
  })

  it('retains queued policy refreshes and supports pauseRefresh/resumeRefresh', async () => {
    const systemTick = ref<Date>()
    const { pauseRefresh, resumeRefresh, lastTriggerPolicy } = setup({
      refresh: { policies: ['onSystemTick'], systemTick, immediate: true },
    })
    await flush()
    systemTick.value = new Date(1_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respond(forecastTimesResponse)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond(forecastTimesResponse)
    await flush()
    expect(lastTriggerPolicy.value).toBe('onSystemTick')

    pauseRefresh()
    systemTick.value = new Date(2_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    resumeRefresh()
    systemTick.value = new Date(3_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    pending[2].respond(forecastTimesResponse)
    await flush()
  })

  it('does not share requests across instances', async () => {
    const first = setup()
    const second = setup()
    const promises = [first.fetch(), second.fetch()]
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending.forEach((request) => request.respond(forecastTimesResponse))
    await Promise.all(promises)
  })

  it('does not fetch while disabled', async () => {
    const enabled = ref(false)
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, loading, requestRefresh } = setup({ enabled, filter })

    await fetch()
    filter.value = {
      workflowId: 'workflow-2',
      timeZero: '2026-01-01T12:00:00Z',
    }
    requestRefresh()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(loading.value).toBe(false)
  })

  it('aborts requests when its scope is disposed', async () => {
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { fetch, scope, requestRefresh } = setup({ filter })
    const fetchPromise = fetch()
    await flush()
    const request = pending[0].request

    scope.stop()
    await fetchPromise

    expect(request.signal.aborted).toBe(true)
    filter.value = {
      workflowId: 'workflow-2',
      timeZero: '2026-01-01T12:00:00Z',
    }
    requestRefresh()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('uses authorization headers from the webservice options', async () => {
    const { fetch } = setup({
      webservice: {
        baseUrl,
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer token' }),
      },
    })
    const fetchPromise = fetch()
    await flush()

    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer token')
    pending[0].respond(forecastTimesResponse)
    await fetchPromise
  })

  it('enforces PI_JSON documentFormat even when a different format is provided', async () => {
    const filter = ref<ForecastTimesFilter>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
      documentFormat: DocumentFormat.PI_XML,
    })
    const { fetch } = setup({ filter })
    const promise = fetch()
    await flush()

    expect(new URL(pending[0].request.url).searchParams.get('documentFormat')).toBe(
      DocumentFormat.PI_JSON,
    )
    pending[0].respond(forecastTimesResponse)
    await promise
  })

  it('fetches when enabled toggles false -> true and cancels when true -> false', async () => {
    const enabled = ref(false)
    const filter = ref<ForecastTimesFilter | undefined>({
      workflowId: 'workflow-1',
      timeZero: '2026-01-01T12:00:00Z',
    })
    const { forecastTimes, loading, error } = setup({ enabled, filter })

    await flush()
    expect(fetchMock).not.toHaveBeenCalled()

    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(loading.value).toBe(true)

    const inFlightRequest = pending[0].request
    enabled.value = false
    await flush()
    expect(inFlightRequest.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond(forecastTimesResponse)
    await flush()
    expect(forecastTimes.value).toEqual(forecastTimesResponse)

    enabled.value = false
    filter.value = undefined
    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses default refresh policies with the host refresh context when refresh is omitted', async () => {
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const { forecastTimes, lastTriggerPolicy } = setup({ refresh: undefined })
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respond(forecastTimesResponse)
    await flush()
    expect(forecastTimes.value).toEqual(forecastTimesResponse)

    systemTick.value = new Date(1_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond(forecastTimesResponse)
    await flush()
    expect(lastTriggerPolicy.value).toBe('onSystemTick')
  })

  it('uses the host-provided webservice context when webservice option is omitted', async () => {
    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const { fetch, forecastTimes } = setup({ webservice: undefined })
    const fetchPromise = fetch()
    await flush()

    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[0].request.url.startsWith(forecastTimesUrl)).toBe(true)
    pending[0].respond(forecastTimesResponse)
    await fetchPromise
    expect(forecastTimes.value).toEqual(forecastTimesResponse)
  })

  it('handles automatic refresh failures without unhandled rejections while direct fetch() still rejects', async () => {
    const systemTick = ref<Date>()
    const { fetch, error, lastRefreshAt, lastTriggerPolicy } = setup({
      refresh: { policies: ['onSystemTick'], systemTick, immediate: true },
    })

    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respond({}, 500)
    await flush()

    const firstError = error.value
    expect(firstError).toBeInstanceOf(Error)
    expect(lastRefreshAt.value).toBeUndefined()
    expect(lastTriggerPolicy.value).toBeUndefined()

    systemTick.value = new Date(1_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond({}, 503)
    await flush()

    expect(error.value).toBeInstanceOf(Error)
    expect(error.value).not.toBe(firstError)
    expect(lastRefreshAt.value).toBeUndefined()
    expect(lastTriggerPolicy.value).toBeUndefined()

    const directFetch = fetch()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    pending[2].respond({}, 500)
    await expect(directFetch).rejects.toThrow('Fetch Error')
  })
})
