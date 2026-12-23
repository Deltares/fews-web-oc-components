import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type TopologyThresholdFilter,
  type TopologyThresholdNode,
  type TopologyThresholdNodeResponse,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiTopologyThresholds, type UsePiTopologyThresholdsOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const topologyThresholdsUrl = `${baseUrl}/rest/fewspiservice/v1/topology/thresholds`

interface PendingRequest {
  request: Request
  respond: (body: unknown, status?: number) => void
}

const nodeOne: TopologyThresholdNode = {
  id: 'node-1',
  topologyLocationIcon: 'warning.png',
  filterLocationsCount: 3,
  levelThresholdWarningLevels: [
    {
      id: 'warn-1',
      name: 'High',
      severity: 2,
      parameterWarningLevelCount: [{ parameterId: 'H.obs', count: 2 }],
    },
  ],
}

const nodeTwo: TopologyThresholdNode = {
  id: 'node-2',
  filterLocationsCount: 1,
}

const singleNodeResponse: TopologyThresholdNodeResponse = {
  topologyNodes: [nodeOne],
}

const allNodesResponse: TopologyThresholdNodeResponse = {
  topologyNodes: [nodeOne, nodeTwo],
}

const emptyThresholdsResponse: TopologyThresholdNodeResponse = {
  topologyNodes: [],
}

let pending: PendingRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function setup(options: Partial<UsePiTopologyThresholdsOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const result = scope.run(() =>
    usePiTopologyThresholds({
      filter: ref<TopologyThresholdFilter>({ nodeId: 'node-1' }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...result, scope }
}

describe('usePiTopologyThresholds', () => {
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

  it('fetches topology thresholds for a nodeId and exposes topologyNodes', async () => {
    const { fetch, thresholds, loading, refreshing, hasLoaded, hasAttempted, isEmpty } = setup()

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const request = pending[0].request
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe(topologyThresholdsUrl)
    expect(url.searchParams.get('nodeId')).toBe('node-1')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respond(singleNodeResponse)
    await fetchPromise

    expect(thresholds.value).toEqual([nodeOne])
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('fetches all topology thresholds without nodeId when filter is an empty object', async () => {
    const { fetch, thresholds, hasLoaded, isEmpty } = setup({
      filter: ref<TopologyThresholdFilter>({}),
    })

    const fetchPromise = fetch()
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(topologyThresholdsUrl)
    expect(url.searchParams.has('nodeId')).toBe(false)
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respond(allNodesResponse)
    await fetchPromise

    expect(thresholds.value).toEqual([nodeOne, nodeTwo])
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(false)
  })

  it('reports an empty successful result when no topology nodes are returned', async () => {
    const { fetch, isEmpty, hasLoaded, thresholds } = setup()
    const fetchPromise = fetch()
    await flush()
    pending[0].respond(emptyThresholdsResponse)
    await fetchPromise

    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)
    expect(thresholds.value).toEqual([])
  })

  it('defaults thresholds to an empty array when topologyNodes is missing in the response', async () => {
    const { fetch, isEmpty, hasLoaded, thresholds } = setup()
    const fetchPromise = fetch()
    await flush()
    pending[0].respond({})
    await fetchPromise

    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)
    expect(thresholds.value).toEqual([])
  })

  it('supports a reactive getter as filter', async () => {
    const nodeId = ref<string | undefined>('node-1')

    const { fetch, thresholds, hasLoaded } = setup({
      filter: () => (nodeId.value ? { nodeId: nodeId.value } : undefined),
    })

    const fetchPromise = fetch()
    await flush()
    pending[0].respond(singleNodeResponse)
    await fetchPromise
    expect(thresholds.value).toEqual([nodeOne])

    nodeId.value = 'node-2'
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(new URL(pending[1].request.url).searchParams.get('nodeId')).toBe('node-2')
    expect(thresholds.value).toEqual([])
    expect(hasLoaded.value).toBe(false)

    pending[1].respond({ topologyNodes: [nodeTwo] })
    await flush()

    expect(thresholds.value).toEqual([nodeTwo])
    expect(hasLoaded.value).toBe(true)
  })

  it('does not request topology thresholds when filter is undefined or omitted', async () => {
    const filter = ref<TopologyThresholdFilter | undefined>(undefined)
    const { fetch, thresholds, hasLoaded, hasAttempted, isEmpty } = setup({
      filter,
    })

    await fetch()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(thresholds.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)

    const omitted = setup({
      filter: undefined,
      refresh: { policies: [], immediate: true },
    })
    await omitted.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(omitted.thresholds.value).toEqual([])
  })

  it('supports calling usePiTopologyThresholds with no arguments or an omitted filter key', async () => {
    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers(),
    })
    provideHostRefreshContext({
      systemTick: ref<Date | undefined>(undefined),
    })

    const noArgsScope = effectScope()
    scopes.push(noArgsScope)
    const noArgsResult = noArgsScope.run(() => usePiTopologyThresholds())!
    await noArgsResult.fetch()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(noArgsResult.thresholds.value).toEqual([])
    expect(noArgsResult.hasLoaded.value).toBe(false)
    expect(noArgsResult.hasAttempted.value).toBe(false)

    const omittedFilterScope = effectScope()
    scopes.push(omittedFilterScope)
    const omittedFilterResult = omittedFilterScope.run(() =>
      usePiTopologyThresholds({
        webservice: { baseUrl },
        refresh: { policies: [], immediate: true },
      }),
    )!
    await omittedFilterResult.fetch()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(omittedFilterResult.thresholds.value).toEqual([])
    expect(omittedFilterResult.hasLoaded.value).toBe(false)
    expect(omittedFilterResult.hasAttempted.value).toBe(false)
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
    const { fetch, thresholds, error, hasLoaded, hasAttempted, isEmpty } = setup()
    const initialFetch = fetch()
    await flush()
    pending[0].respond(singleNodeResponse)
    await initialFetch

    const refresh = fetch()
    await flush()
    pending[1].respond({}, 500)

    await expect(refresh).rejects.toThrow('Fetch Error')
    expect(thresholds.value).toEqual([nodeOne])
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(error.value).toBeInstanceOf(Error)
  })

  it('fetches and updates its result when the filter changes', async () => {
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch, thresholds, hasLoaded, hasAttempted, loading } = setup({
      filter,
    })
    const fetchPromise = fetch()
    await flush()
    pending[0].respond(singleNodeResponse)
    await fetchPromise

    filter.value = {}
    expect(thresholds.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const refreshedUrl = new URL(pending[1].request.url)
    expect(refreshedUrl.searchParams.has('nodeId')).toBe(false)

    pending[1].respond(allNodesResponse)
    await flush()

    expect(thresholds.value).toEqual([nodeOne, nodeTwo])
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
  })

  it('clears thresholds and aborts pending work when the filter becomes undefined', async () => {
    const filter = ref<TopologyThresholdFilter | undefined>({ nodeId: 'node-1' })
    const { fetch, thresholds, hasLoaded, hasAttempted, loading, refreshing } = setup({ filter })
    const fetchPromise = fetch()
    await flush()
    const firstRequest = pending[0].request

    filter.value = undefined
    await flush()
    await fetchPromise

    expect(firstRequest.signal.aborted).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(thresholds.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('does not reset loaded data when the filter is replaced by an equal object', async () => {
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch, thresholds, hasLoaded } = setup({ filter })
    const promise = fetch()
    await flush()
    pending[0].respond(singleNodeResponse)
    await promise

    filter.value = {
      nodeId: 'node-1',
      documentVersion: undefined,
      documentFormat: DocumentFormat.PI_JSON,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(thresholds.value).toEqual([nodeOne])
    expect(hasLoaded.value).toBe(true)
  })

  it('shares the promise for concurrent identical fetches', async () => {
    const { fetch, thresholds } = setup()
    const firstFetch = fetch()
    await flush()
    const firstRequest = pending[0].request

    const secondFetch = fetch()
    await flush()

    expect(secondFetch).toBe(firstFetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(firstRequest.signal.aborted).toBe(false)
    pending[0].respond(singleNodeResponse)
    await Promise.all([firstFetch, secondFetch])
    expect(thresholds.value).toEqual([nodeOne])
  })

  it('keeps overlapping requests tied to their own signal while authorization resolves', async () => {
    const authorizationResolvers: Array<(headers: Headers) => void> = []
    const getAuthorizationHeaders = vi.fn<() => Promise<Headers>>(
      () =>
        new Promise<Headers>((resolve) => {
          authorizationResolvers.push(resolve)
        }),
    )
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch } = setup({
      filter,
      webservice: { baseUrl, getAuthorizationHeaders },
    })

    const firstFetch = fetch()
    await flush()
    filter.value = { nodeId: 'node-2' }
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

    pending[0].respond(singleNodeResponse)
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
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch, thresholds, loading, error } = setup({ filter })
    const firstPromise = fetch()
    await flush()

    filter.value.nodeId = 'node-2'
    const secondPromise = fetch()
    await flush()
    expect(pending[0].request.signal.aborted).toBe(true)

    pending[0].respond(singleNodeResponse)
    await firstPromise
    expect(thresholds.value).toEqual([])
    expect(loading.value).toBe(true)
    expect(fetch()).toBe(secondPromise)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    pending[1].respond({ topologyNodes: [nodeTwo] })
    await secondPromise
    expect(thresholds.value).toEqual([nodeTwo])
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

    vi.spyOn(PiWebserviceProvider.prototype, 'getTopologyThresholds').mockImplementationOnce(() => {
      throw new Error('Synchronous failure')
    })
    await expect(fetch()).rejects.toThrow('Synchronous failure')

    const retryPromise = fetch()
    expect(loading.value).toBe(true)
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(true)
    await flush()
    pending[pending.length - 1].respond(singleNodeResponse)
    await retryPromise

    expect(error.value).toBeNull()
    expect(loading.value).toBe(false)
    expect(hasLoaded.value).toBe(true)
  })

  it('fetches unchanged filters again for explicit refreshes after completion', async () => {
    const { fetch, requestRefresh, refreshing, lastRefreshAt } = setup()
    const firstPromise = fetch()
    await flush()
    pending[0].respond(singleNodeResponse)
    await firstPromise

    requestRefresh()
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respond(singleNodeResponse)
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
    pending[0].respond(singleNodeResponse)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond(singleNodeResponse)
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
    pending[2].respond(singleNodeResponse)
    await flush()
  })

  it('does not share requests across instances', async () => {
    const first = setup()
    const second = setup()
    const promises = [first.fetch(), second.fetch()]
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending.forEach((request) => request.respond(singleNodeResponse))
    await Promise.all(promises)
  })

  it('does not fetch while disabled', async () => {
    const enabled = ref(false)
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch, loading, requestRefresh } = setup({ enabled, filter })

    await fetch()
    filter.value = { nodeId: 'node-2' }
    requestRefresh()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(loading.value).toBe(false)
  })

  it('aborts requests when its scope is disposed', async () => {
    const filter = ref<TopologyThresholdFilter>({ nodeId: 'node-1' })
    const { fetch, scope, requestRefresh } = setup({ filter })
    const fetchPromise = fetch()
    await flush()
    const request = pending[0].request

    scope.stop()
    await fetchPromise

    expect(request.signal.aborted).toBe(true)
    filter.value = { nodeId: 'node-2' }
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
    pending[0].respond(singleNodeResponse)
    await fetchPromise
  })

  it('enforces PI_JSON documentFormat even when a different format is provided', async () => {
    const filter = ref<TopologyThresholdFilter>({
      nodeId: 'node-1',
      documentFormat: DocumentFormat.PI_XML,
    })
    const { fetch } = setup({ filter })
    const promise = fetch()
    await flush()

    expect(new URL(pending[0].request.url).searchParams.get('documentFormat')).toBe(
      DocumentFormat.PI_JSON,
    )
    pending[0].respond(singleNodeResponse)
    await promise
  })

  it('fetches when enabled toggles false -> true and cancels when true -> false', async () => {
    const enabled = ref(false)
    const filter = ref<TopologyThresholdFilter | undefined>({ nodeId: 'node-1' })
    const { thresholds, loading, error } = setup({ enabled, filter })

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
    pending[1].respond(singleNodeResponse)
    await flush()
    expect(thresholds.value).toEqual([nodeOne])

    enabled.value = false
    filter.value = undefined
    enabled.value = true
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses default refresh policies with the host refresh context when refresh is omitted', async () => {
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const { thresholds, lastTriggerPolicy } = setup({ refresh: undefined })
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respond(singleNodeResponse)
    await flush()
    expect(thresholds.value).toEqual([nodeOne])

    systemTick.value = new Date(1_000)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pending[1].respond(singleNodeResponse)
    await flush()
    expect(lastTriggerPolicy.value).toBe('onSystemTick')
  })

  it('uses the host-provided webservice context when webservice option is omitted', async () => {
    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const { fetch, thresholds } = setup({ webservice: undefined })
    const fetchPromise = fetch()
    await flush()

    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[0].request.url.startsWith(topologyThresholdsUrl)).toBe(true)
    pending[0].respond(singleNodeResponse)
    await fetchPromise
    expect(thresholds.value).toEqual([nodeOne])
  })
})
