import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type LocationsTooltipFilter,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiLocationTooltip, type UsePiLocationTooltipOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const tooltipEndpoint = `${baseUrl}/rest/fewspiservice/v1/locations/tooltip`

interface PendingTooltipRequest {
  request: Request
  respondText: (body: string, status?: number, contentType?: string) => void
}

const htmlTooltip = '<div><strong>Station A</strong><br/>Level: 1.25 m</div>'
const plainTooltip = 'Station B\nLevel: 2.10 m'

let pending: PendingTooltipRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountTooltip(options: Partial<UsePiLocationTooltipOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const composable = scope.run(() =>
    usePiLocationTooltip({
      filter: ref<LocationsTooltipFilter>({ filterId: 'filter-1', locationId: 'loc-1' }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...composable, scope }
}

describe('usePiLocationTooltip', () => {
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
            respondText: (body, status = 200, contentType = 'text/plain') =>
              resolve(
                new Response(body, {
                  status,
                  headers: { 'Content-Type': contentType },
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

  it('starts in an unloaded empty-null initial state', () => {
    const { tooltip, loading, refreshing, error, hasLoaded, hasAttempted, isEmpty } = mountTooltip()

    expect(tooltip.value).toBeNull()
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)
  })

  it('fetches raw HTML tooltip without forcing documentFormat', async () => {
    const { fetch, tooltip, loading, refreshing, hasLoaded, hasAttempted, isEmpty } = mountTooltip()

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(tooltipEndpoint)
    expect(url.searchParams.get('filterId')).toBe('filter-1')
    expect(url.searchParams.get('locationId')).toBe('loc-1')
    expect(url.searchParams.has('documentFormat')).toBe(false)

    pending[0].respondText(htmlTooltip, 200, 'text/html')
    await fetchPromise

    expect(tooltip.value).toBe(htmlTooltip)
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('preserves explicit documentFormat when provided in filter', async () => {
    const { fetch, tooltip } = mountTooltip({
      filter: ref<LocationsTooltipFilter>({
        locationId: 'loc-1',
        documentFormat: DocumentFormat.PI_XML,
      }),
    })

    const fetchPromise = fetch()
    await flush()

    const url = new URL(pending[0].request.url)
    expect(url.searchParams.get('locationId')).toBe('loc-1')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_XML)

    pending[0].respondText(plainTooltip)
    await fetchPromise
    expect(tooltip.value).toBe(plainTooltip)
  })

  it('normalizes empty and whitespace-only responses to null and marks isEmpty', async () => {
    const { fetch, tooltip, hasLoaded, isEmpty } = mountTooltip()

    const emptyPromise = fetch()
    await flush()
    pending[0].respondText('')
    await emptyPromise

    expect(tooltip.value).toBeNull()
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    const whitespacePromise = fetch()
    await flush()
    pending[1].respondText('   \n\t  ')
    await whitespacePromise

    expect(tooltip.value).toBeNull()
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)
  })

  it('does not fetch when filter is undefined, omitted, or options are omitted', async () => {
    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers(),
    })
    provideHostRefreshContext({
      systemTick: ref<Date | undefined>(undefined),
    })

    const undefinedFilter = mountTooltip({
      filter: ref<LocationsTooltipFilter | undefined>(undefined),
      refresh: { policies: [], immediate: true },
    })
    await undefinedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(undefinedFilter.tooltip.value).toBeNull()
    expect(undefinedFilter.hasLoaded.value).toBe(false)
    expect(undefinedFilter.isEmpty.value).toBe(false)

    const noArgsScope = effectScope()
    scopes.push(noArgsScope)
    const noArgs = noArgsScope.run(() => usePiLocationTooltip())!
    await noArgs.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(noArgs.tooltip.value).toBeNull()

    const omittedFilterScope = effectScope()
    scopes.push(omittedFilterScope)
    const omittedFilter = omittedFilterScope.run(() =>
      usePiLocationTooltip({
        webservice: { baseUrl },
        refresh: { policies: [], immediate: true },
      }),
    )!
    await omittedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(omittedFilter.tooltip.value).toBeNull()
  })

  it('updates on reactive filter changes, supports getters, and resets when set to undefined', async () => {
    const locationId = ref<string | undefined>('loc-1')
    const { fetch, tooltip, hasLoaded, hasAttempted, loading } = mountTooltip({
      filter: () =>
        locationId.value ? { filterId: 'filter-1', locationId: locationId.value } : undefined,
    })

    const initialFetch = fetch()
    await flush()
    pending[0].respondText(htmlTooltip)
    await initialFetch
    expect(tooltip.value).toBe(htmlTooltip)

    locationId.value = 'loc-2'
    expect(tooltip.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const secondUrl = new URL(pending[1].request.url)
    expect(secondUrl.searchParams.get('locationId')).toBe('loc-2')
    pending[1].respondText(plainTooltip)
    await flush()
    expect(tooltip.value).toBe(plainTooltip)
    expect(hasLoaded.value).toBe(true)

    locationId.value = undefined
    await flush()
    expect(tooltip.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores equivalent filter replacements without refetching or clearing tooltip', async () => {
    const filter = ref<LocationsTooltipFilter>({ filterId: 'filter-1', locationId: 'loc-1' })
    const { fetch, tooltip, hasLoaded } = mountTooltip({ filter })

    const promise = fetch()
    await flush()
    pending[0].respondText(htmlTooltip)
    await promise

    filter.value = {
      locationId: 'loc-1',
      filterId: 'filter-1',
      documentVersion: undefined,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(tooltip.value).toBe(htmlTooltip)
    expect(hasLoaded.value).toBe(true)
  })

  it('reports errors, retains stale tooltip on refresh failure, and resets on filter change', async () => {
    const filter = ref<LocationsTooltipFilter>({ locationId: 'loc-1' })
    const { fetch, tooltip, error, hasLoaded, hasAttempted, loading } = mountTooltip({ filter })

    const failedInitial = fetch()
    await flush()
    pending[0].respondText('Server error', 500)
    await expect(failedInitial).rejects.toThrow('Fetch Error')
    expect(error.value).toBeInstanceOf(Error)
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(true)
    expect(loading.value).toBe(false)

    const loadedInitial = fetch()
    await flush()
    pending[1].respondText(htmlTooltip)
    await loadedInitial
    expect(tooltip.value).toBe(htmlTooltip)
    expect(error.value).toBeNull()

    const failedRefresh = fetch()
    await flush()
    pending[2].respondText('Server error', 500)
    await expect(failedRefresh).rejects.toThrow('Fetch Error')
    expect(tooltip.value).toBe(htmlTooltip)
    expect(hasLoaded.value).toBe(true)
    expect(error.value).toBeInstanceOf(Error)

    filter.value = { locationId: 'loc-2' }
    expect(tooltip.value).toBeNull()
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    await flush()
    pending[3].respondText(plainTooltip)
    await flush()
    expect(tooltip.value).toBe(plainTooltip)
  })

  it('cancels in-flight requests cleanly, aborts on filter reset or scope dispose, and allows retry', async () => {
    const filter = ref<LocationsTooltipFilter | undefined>({ locationId: 'loc-1' })
    const { fetch, cancel, tooltip, loading, error, scope } = mountTooltip({ filter })

    const cancelledPromise = fetch()
    await flush()
    const firstRequest = pending[0].request
    cancel()
    await cancelledPromise
    expect(firstRequest.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    vi.spyOn(PiWebserviceProvider.prototype, 'getLocationsTooltip').mockImplementationOnce(() => {
      throw new Error('Sync failure')
    })
    await expect(fetch()).rejects.toThrow('Sync failure')

    const retryPromise = fetch()
    await flush()
    const secondRequest = pending[1].request
    filter.value = undefined
    await retryPromise
    expect(secondRequest.signal.aborted).toBe(true)
    expect(tooltip.value).toBeNull()

    filter.value = { locationId: 'loc-2' }
    await flush()
    const thirdRequest = pending[2].request
    scope.stop()
    await flush()
    expect(thirdRequest.signal.aborted).toBe(true)
  })

  it('toggles fetching and cancellation when enabled changes', async () => {
    const enabled = ref(false)
    const filter = ref<LocationsTooltipFilter | undefined>({ locationId: 'loc-1' })
    const { fetch, tooltip, loading, error, requestRefresh } = mountTooltip({ enabled, filter })

    await fetch()
    requestRefresh()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()

    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(loading.value).toBe(true)

    const inFlight = pending[0].request
    enabled.value = false
    await flush()
    expect(inFlight.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respondText(plainTooltip)
    await flush()
    expect(tooltip.value).toBe(plainTooltip)
  })

  it('integrates with refresh coordinator policies, pause/resume, and host refresh context', async () => {
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const {
      tooltip,
      refreshing,
      lastRefreshAt,
      lastTriggerPolicy,
      requestRefresh,
      pauseRefresh,
      resumeRefresh,
    } = mountTooltip({ refresh: undefined })
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respondText(htmlTooltip)
    await flush()
    expect(tooltip.value).toBe(htmlTooltip)

    systemTick.value = new Date(1_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respondText(plainTooltip)
    await flush()
    expect(tooltip.value).toBe(plainTooltip)
    expect(lastTriggerPolicy.value).toBe('onSystemTick')
    expect(lastRefreshAt.value).toBeInstanceOf(Date)

    pauseRefresh()
    systemTick.value = new Date(2_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    resumeRefresh()
    requestRefresh()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    pending[2].respondText(htmlTooltip)
    await flush()
    expect(tooltip.value).toBe(htmlTooltip)
  })

  it('supports webservice override headers and falls back to host webservice context', async () => {
    const override = mountTooltip({
      webservice: {
        baseUrl,
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer custom-token' }),
      },
    })
    const overrideFetch = override.fetch()
    await flush()
    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer custom-token')
    pending[0].respondText(htmlTooltip)
    await overrideFetch
    expect(override.tooltip.value).toBe(htmlTooltip)

    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const hostBacked = mountTooltip({ webservice: undefined })
    const hostFetch = hostBacked.fetch()
    await flush()
    expect(pending[1].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[1].request.url.startsWith(tooltipEndpoint)).toBe(true)
    pending[1].respondText(plainTooltip)
    await hostFetch
    expect(hostBacked.tooltip.value).toBe(plainTooltip)
  })
})
