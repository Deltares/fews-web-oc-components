import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type TaskRun,
  type TaskRunsFilter,
  type TaskRunsResponse,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiTaskRuns, type UsePiTaskRunsOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const taskRunsEndpoint = `${baseUrl}/rest/fewspiservice/v1/taskruns`

interface PendingTaskRunsRequest {
  request: Request
  respondJson: (body: unknown, status?: number) => void
}

const taskRunOne: TaskRun = {
  id: 'task-run-1',
  forecast: true,
  current: true,
  status: 'C',
  workflowId: 'workflow-1',
  dispatchTime: '2026-01-01T00:00:00Z',
  completionTime: '2026-01-01T00:05:00Z',
  time0: '2026-01-01T00:00:00Z',
  user: 'operator',
  description: 'Forecast run 1',
  fssId: 'fss-1',
  outputStartTime: '2026-01-01T00:00:00Z',
  outputEndTime: '2026-01-02T00:00:00Z',
  topologyAssociations: { layerIds: ['layer-1'] },
}

const taskRunTwo: TaskRun = {
  id: 'task-run-2',
  forecast: false,
  current: false,
  status: 'R',
  workflowId: 'workflow-2',
  dispatchTime: '2026-01-02T00:00:00Z',
  completionTime: '',
  time0: '2026-01-02T00:00:00Z',
  user: 'scheduler',
  description: 'Historical run 2',
  fssId: 'fss-2',
  outputStartTime: '2026-01-02T00:00:00Z',
  outputEndTime: '2026-01-03T00:00:00Z',
  topologyAssociations: { layerIds: [] },
}

const singleRunResponse: TaskRunsResponse = {
  draw: 1,
  recordsTotal: 1,
  recordsFiltered: 1,
  taskRuns: [taskRunOne],
}

const twoRunsResponse: TaskRunsResponse = {
  draw: 1,
  recordsTotal: 2,
  recordsFiltered: 2,
  taskRuns: [taskRunOne, taskRunTwo],
}

const emptyRunsResponse: TaskRunsResponse = {
  draw: 1,
  recordsTotal: 0,
  recordsFiltered: 0,
  taskRuns: [],
}

let pending: PendingTaskRunsRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountTaskRuns(options: Partial<UsePiTaskRunsOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const composable = scope.run(() =>
    usePiTaskRuns({
      filter: ref<TaskRunsFilter>({ workflowId: 'workflow-1' }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...composable, scope }
}

describe('usePiTaskRuns', () => {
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
            respondJson: (body, status = 200) =>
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
    vi.useRealTimers()
    scopes.forEach((scope) => scope.stop())
    await flush()
    provideHostWebserviceContext(null as unknown as HostWebserviceContext)
    provideHostRefreshContext(null as unknown as HostRefreshContext)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('starts in an unloaded empty-array initial state', () => {
    const { taskRuns, loading, refreshing, error, hasLoaded, hasAttempted, isEmpty } =
      mountTaskRuns()

    expect(taskRuns.value).toEqual([])
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)
  })

  it('fetches raw PI task runs and enforces DocumentFormat.PI_JSON', async () => {
    const { fetch, taskRuns, loading, refreshing, hasLoaded, hasAttempted, isEmpty } =
      mountTaskRuns({
        filter: ref<TaskRunsFilter>({
          workflowId: 'workflow-1',
          onlyForecasts: true,
          documentFormat: DocumentFormat.PI_XML,
        }),
      })

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(taskRunsEndpoint)
    expect(url.searchParams.get('workflowId')).toBe('workflow-1')
    expect(url.searchParams.get('onlyForecasts')).toBe('true')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respondJson(singleRunResponse)
    await fetchPromise

    expect(taskRuns.value).toEqual([taskRunOne])
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('fetches task runs for an empty filter object with only documentFormat=PI_JSON', async () => {
    const { fetch, taskRuns } = mountTaskRuns({
      filter: {},
    })

    const fetchPromise = fetch()
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(taskRunsEndpoint)
    expect(Array.from(url.searchParams.entries())).toEqual([
      ['documentFormat', DocumentFormat.PI_JSON],
    ])

    pending[0].respondJson(twoRunsResponse)
    await fetchPromise
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
  })

  it('reports isEmpty when taskRuns is empty or missing from response', async () => {
    const { fetch, taskRuns, hasLoaded, isEmpty } = mountTaskRuns()

    const emptyPromise = fetch()
    await flush()
    pending[0].respondJson(emptyRunsResponse)
    await emptyPromise

    expect(taskRuns.value).toEqual([])
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    const missingPromise = fetch()
    await flush()
    pending[1].respondJson({})
    await missingPromise

    expect(taskRuns.value).toEqual([])
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    vi.spyOn(PiWebserviceProvider.prototype, 'getTaskRuns').mockResolvedValueOnce(
      undefined as unknown as TaskRunsResponse,
    )
    await fetch()
    expect(taskRuns.value).toEqual([])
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

    const undefinedFilter = mountTaskRuns({
      filter: ref<TaskRunsFilter | undefined>(undefined),
      refresh: { policies: [], immediate: true },
    })
    await undefinedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(undefinedFilter.taskRuns.value).toEqual([])
    expect(undefinedFilter.hasLoaded.value).toBe(false)
    expect(undefinedFilter.isEmpty.value).toBe(false)

    const noArgsScope = effectScope()
    scopes.push(noArgsScope)
    const noArgs = noArgsScope.run(() => usePiTaskRuns())!
    await noArgs.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(noArgs.taskRuns.value).toEqual([])

    const omittedFilterScope = effectScope()
    scopes.push(omittedFilterScope)
    const omittedFilter = omittedFilterScope.run(() =>
      usePiTaskRuns({
        webservice: { baseUrl },
        refresh: { policies: [], immediate: true },
      }),
    )!
    await omittedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(omittedFilter.taskRuns.value).toEqual([])
  })

  it('updates on reactive filter changes, supports getters, and resets when set to undefined', async () => {
    const workflowId = ref<string | undefined>('workflow-1')
    const { fetch, taskRuns, hasLoaded, hasAttempted, loading } = mountTaskRuns({
      filter: () => (workflowId.value ? { workflowId: workflowId.value } : undefined),
    })

    const initialFetch = fetch()
    await flush()
    pending[0].respondJson(singleRunResponse)
    await initialFetch
    expect(taskRuns.value).toEqual([taskRunOne])

    workflowId.value = 'workflow-2'
    expect(taskRuns.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const secondUrl = new URL(pending[1].request.url)
    expect(secondUrl.searchParams.get('workflowId')).toBe('workflow-2')
    expect(secondUrl.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)
    pending[1].respondJson(twoRunsResponse)
    await flush()
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
    expect(hasLoaded.value).toBe(true)

    workflowId.value = undefined
    await flush()
    expect(taskRuns.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores equivalent filter replacements without refetching or clearing taskRuns', async () => {
    const filter = ref<TaskRunsFilter>({ workflowId: 'workflow-1', onlyForecasts: true })
    const { fetch, taskRuns, hasLoaded } = mountTaskRuns({ filter })

    const promise = fetch()
    await flush()
    pending[0].respondJson(singleRunResponse)
    await promise

    filter.value = {
      onlyForecasts: true,
      workflowId: 'workflow-1',
      scenarioId: undefined,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(taskRuns.value).toEqual([taskRunOne])
    expect(hasLoaded.value).toBe(true)
  })

  it('reports errors, retains stale taskRuns on refresh failure, and resets on filter change', async () => {
    const filter = ref<TaskRunsFilter>({ workflowId: 'workflow-1' })
    const { fetch, taskRuns, error, hasLoaded, hasAttempted, loading } = mountTaskRuns({ filter })

    const failedInitial = fetch()
    await flush()
    pending[0].respondJson({ message: 'Server error' }, 500)
    await expect(failedInitial).rejects.toThrow('Fetch Error')
    expect(error.value).toBeInstanceOf(Error)
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(true)
    expect(loading.value).toBe(false)

    const loadedInitial = fetch()
    await flush()
    pending[1].respondJson(singleRunResponse)
    await loadedInitial
    expect(taskRuns.value).toEqual([taskRunOne])
    expect(error.value).toBeNull()

    const failedRefresh = fetch()
    await flush()
    pending[2].respondJson({ message: 'Server error' }, 500)
    await expect(failedRefresh).rejects.toThrow('Fetch Error')
    expect(taskRuns.value).toEqual([taskRunOne])
    expect(hasLoaded.value).toBe(true)
    expect(error.value).toBeInstanceOf(Error)

    filter.value = { workflowId: 'workflow-2' }
    expect(taskRuns.value).toEqual([])
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    await flush()
    pending[3].respondJson(twoRunsResponse)
    await flush()
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
  })

  it('cancels in-flight requests cleanly, aborts on filter reset or scope dispose, and allows retry', async () => {
    const filter = ref<TaskRunsFilter | undefined>({ workflowId: 'workflow-1' })
    const { fetch, cancel, taskRuns, loading, error, scope } = mountTaskRuns({ filter })

    const cancelledPromise = fetch()
    await flush()
    const firstRequest = pending[0].request
    cancel()
    await cancelledPromise
    expect(firstRequest.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    vi.spyOn(PiWebserviceProvider.prototype, 'getTaskRuns').mockImplementationOnce(() => {
      throw new Error('Sync failure')
    })
    await expect(fetch()).rejects.toThrow('Sync failure')

    const retryPromise = fetch()
    await flush()
    const secondRequest = pending[1].request
    filter.value = undefined
    await retryPromise
    expect(secondRequest.signal.aborted).toBe(true)
    expect(taskRuns.value).toEqual([])

    filter.value = { workflowId: 'workflow-2' }
    await flush()
    const thirdRequest = pending[2].request
    scope.stop()
    await flush()
    expect(thirdRequest.signal.aborted).toBe(true)
  })

  it('toggles fetching and cancellation when enabled changes', async () => {
    const enabled = ref(false)
    const filter = ref<TaskRunsFilter | undefined>({ workflowId: 'workflow-1' })
    const { fetch, taskRuns, loading, error, requestRefresh } = mountTaskRuns({ enabled, filter })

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
    pending[1].respondJson(twoRunsResponse)
    await flush()
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
  })

  it('integrates with refresh coordinator policies, intervalMs, pause/resume, and host refresh context', async () => {
    vi.useFakeTimers()
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const {
      taskRuns,
      refreshing,
      lastRefreshAt,
      lastTriggerPolicy,
      requestRefresh,
      pauseRefresh,
      resumeRefresh,
    } = mountTaskRuns({
      refresh: {
        policies: ['onSystemTick', 'onInterval'],
        intervalMs: 1_000,
        immediate: true,
      },
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respondJson(singleRunResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRuns.value).toEqual([taskRunOne])

    systemTick.value = new Date(1_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respondJson(twoRunsResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
    expect(lastTriggerPolicy.value).toBe('onSystemTick')
    expect(lastRefreshAt.value).toBeInstanceOf(Date)

    pauseRefresh()
    await vi.advanceTimersByTimeAsync(3_000)
    systemTick.value = new Date(2_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    resumeRefresh()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    pending[2].respondJson(singleRunResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(lastTriggerPolicy.value).toBe('onInterval')

    requestRefresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    pending[3].respondJson(twoRunsResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRuns.value).toEqual([taskRunOne, taskRunTwo])
  })

  it('supports webservice override headers and falls back to host webservice context', async () => {
    const override = mountTaskRuns({
      webservice: {
        baseUrl,
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer custom-token' }),
      },
    })
    const overrideFetch = override.fetch()
    await flush()
    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer custom-token')
    pending[0].respondJson(singleRunResponse)
    await overrideFetch
    expect(override.taskRuns.value).toEqual([taskRunOne])

    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const hostBacked = mountTaskRuns({ webservice: undefined })
    const hostFetch = hostBacked.fetch()
    await flush()
    expect(pending[1].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[1].request.url.startsWith(taskRunsEndpoint)).toBe(true)
    pending[1].respondJson(twoRunsResponse)
    await hostFetch
    expect(hostBacked.taskRuns.value).toEqual([taskRunOne, taskRunTwo])
  })
})
