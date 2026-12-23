import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type TaskRunStatusFilter,
  type TaskRunStatusResponse,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiTaskRunStatus, type UsePiTaskRunStatusOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const taskRunStatusEndpoint = `${baseUrl}/rest/fewspiservice/v1/taskrunstatus`

interface PendingStatusRequest {
  request: Request
  respondJson: (body: unknown, status?: number) => void
}

const runningStatus: TaskRunStatusResponse = {
  version: '1.33',
  code: 'R',
  description: 'Running',
  taskRunId: 'task-run-1',
}

const completedStatus: TaskRunStatusResponse = {
  version: '1.33',
  code: 'C',
  description: 'Completed fully successful',
  taskRunId: 'task-run-1',
}

let pending: PendingStatusRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountTaskRunStatus(options: Partial<UsePiTaskRunStatusOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const composable = scope.run(() =>
    usePiTaskRunStatus({
      filter: ref<TaskRunStatusFilter>({ taskId: 'task-1' }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...composable, scope }
}

describe('usePiTaskRunStatus', () => {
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

  it('starts in an unloaded null initial state', () => {
    const { taskRunStatus, loading, refreshing, error, hasLoaded, hasAttempted, isEmpty } =
      mountTaskRunStatus()

    expect(taskRunStatus.value).toBeNull()
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)
  })

  it('fetches raw PI task run status and enforces DocumentFormat.PI_JSON', async () => {
    const { fetch, taskRunStatus, loading, refreshing, hasLoaded, hasAttempted, isEmpty } =
      mountTaskRunStatus({
        filter: ref<TaskRunStatusFilter>({
          taskId: 'task-1',
          maxWaitMillis: '5000',
          documentFormat: DocumentFormat.PI_XML,
        }),
      })

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(taskRunStatusEndpoint)
    expect(url.searchParams.get('taskId')).toBe('task-1')
    expect(url.searchParams.get('maxWaitMillis')).toBe('5000')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respondJson(runningStatus)
    await fetchPromise

    expect(taskRunStatus.value).toEqual(runningStatus)
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('normalizes missing or null responses to null and marks isEmpty', async () => {
    const { fetch, taskRunStatus, hasLoaded, isEmpty } = mountTaskRunStatus()

    const nullPromise = fetch()
    await flush()
    pending[0].respondJson(null)
    await nullPromise

    expect(taskRunStatus.value).toBeNull()
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    vi.spyOn(PiWebserviceProvider.prototype, 'getTaskRunStatus').mockResolvedValueOnce(
      undefined as unknown as TaskRunStatusResponse,
    )
    await fetch()

    expect(taskRunStatus.value).toBeNull()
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

    const undefinedFilter = mountTaskRunStatus({
      filter: ref<TaskRunStatusFilter | undefined>(undefined),
      refresh: { policies: [], immediate: true },
    })
    await undefinedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(undefinedFilter.taskRunStatus.value).toBeNull()
    expect(undefinedFilter.hasLoaded.value).toBe(false)
    expect(undefinedFilter.isEmpty.value).toBe(false)

    const noArgsScope = effectScope()
    scopes.push(noArgsScope)
    const noArgs = noArgsScope.run(() => usePiTaskRunStatus())!
    await noArgs.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(noArgs.taskRunStatus.value).toBeNull()

    const omittedFilterScope = effectScope()
    scopes.push(omittedFilterScope)
    const omittedFilter = omittedFilterScope.run(() =>
      usePiTaskRunStatus({
        webservice: { baseUrl },
        refresh: { policies: [], immediate: true },
      }),
    )!
    await omittedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(omittedFilter.taskRunStatus.value).toBeNull()
  })

  it('updates on reactive filter changes, supports getters, and resets when set to undefined', async () => {
    const taskId = ref<string | undefined>('task-1')
    const { fetch, taskRunStatus, hasLoaded, hasAttempted, loading } = mountTaskRunStatus({
      filter: () => (taskId.value ? { taskId: taskId.value } : undefined),
    })

    const initialFetch = fetch()
    await flush()
    pending[0].respondJson(runningStatus)
    await initialFetch
    expect(taskRunStatus.value).toEqual(runningStatus)

    taskId.value = 'task-2'
    expect(taskRunStatus.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const secondUrl = new URL(pending[1].request.url)
    expect(secondUrl.searchParams.get('taskId')).toBe('task-2')
    expect(secondUrl.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)
    pending[1].respondJson(completedStatus)
    await flush()
    expect(taskRunStatus.value).toEqual(completedStatus)
    expect(hasLoaded.value).toBe(true)

    taskId.value = undefined
    await flush()
    expect(taskRunStatus.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores equivalent filter replacements without refetching or clearing taskRunStatus', async () => {
    const filter = ref<TaskRunStatusFilter>({ taskId: 'task-1', maxWaitMillis: '1000' })
    const { fetch, taskRunStatus, hasLoaded } = mountTaskRunStatus({ filter })

    const promise = fetch()
    await flush()
    pending[0].respondJson(runningStatus)
    await promise

    filter.value = {
      maxWaitMillis: '1000',
      taskId: 'task-1',
      documentVersion: undefined,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(taskRunStatus.value).toEqual(runningStatus)
    expect(hasLoaded.value).toBe(true)
  })

  it('reports errors, retains stale taskRunStatus on refresh failure, and resets on filter change', async () => {
    const filter = ref<TaskRunStatusFilter>({ taskId: 'task-1' })
    const { fetch, taskRunStatus, error, hasLoaded, hasAttempted, loading } = mountTaskRunStatus({
      filter,
    })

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
    pending[1].respondJson(runningStatus)
    await loadedInitial
    expect(taskRunStatus.value).toEqual(runningStatus)
    expect(error.value).toBeNull()

    const failedRefresh = fetch()
    await flush()
    pending[2].respondJson({ message: 'Server error' }, 500)
    await expect(failedRefresh).rejects.toThrow('Fetch Error')
    expect(taskRunStatus.value).toEqual(runningStatus)
    expect(hasLoaded.value).toBe(true)
    expect(error.value).toBeInstanceOf(Error)

    filter.value = { taskId: 'task-2' }
    expect(taskRunStatus.value).toBeNull()
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    await flush()
    pending[3].respondJson(completedStatus)
    await flush()
    expect(taskRunStatus.value).toEqual(completedStatus)
  })

  it('cancels in-flight requests cleanly, aborts on filter reset or scope dispose, and allows retry', async () => {
    const filter = ref<TaskRunStatusFilter | undefined>({ taskId: 'task-1' })
    const { fetch, cancel, taskRunStatus, loading, error, scope } = mountTaskRunStatus({ filter })

    const cancelledPromise = fetch()
    await flush()
    const firstRequest = pending[0].request
    cancel()
    await cancelledPromise
    expect(firstRequest.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    vi.spyOn(PiWebserviceProvider.prototype, 'getTaskRunStatus').mockImplementationOnce(() => {
      throw new Error('Sync failure')
    })
    await expect(fetch()).rejects.toThrow('Sync failure')

    const retryPromise = fetch()
    await flush()
    const secondRequest = pending[1].request
    filter.value = undefined
    await retryPromise
    expect(secondRequest.signal.aborted).toBe(true)
    expect(taskRunStatus.value).toBeNull()

    filter.value = { taskId: 'task-2' }
    await flush()
    const thirdRequest = pending[2].request
    scope.stop()
    await flush()
    expect(thirdRequest.signal.aborted).toBe(true)
  })

  it('toggles fetching and cancellation when enabled changes', async () => {
    const enabled = ref(false)
    const filter = ref<TaskRunStatusFilter | undefined>({ taskId: 'task-1' })
    const { fetch, taskRunStatus, loading, error, requestRefresh } = mountTaskRunStatus({
      enabled,
      filter,
    })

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
    pending[1].respondJson(completedStatus)
    await flush()
    expect(taskRunStatus.value).toEqual(completedStatus)
  })

  it('integrates with refresh coordinator policies, intervalMs, pause/resume, and host refresh context', async () => {
    vi.useFakeTimers()
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const {
      taskRunStatus,
      refreshing,
      lastRefreshAt,
      lastTriggerPolicy,
      requestRefresh,
      pauseRefresh,
      resumeRefresh,
    } = mountTaskRunStatus({
      refresh: {
        policies: ['onSystemTick', 'onInterval'],
        intervalMs: 1_000,
        immediate: true,
      },
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respondJson(runningStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRunStatus.value).toEqual(runningStatus)

    resumeRefresh()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respondJson(completedStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRunStatus.value).toEqual(completedStatus)
    expect(lastTriggerPolicy.value).toBe('onInterval')
    expect(lastRefreshAt.value).toBeInstanceOf(Date)

    pauseRefresh()
    await vi.advanceTimersByTimeAsync(3_000)
    systemTick.value = new Date(1_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    resumeRefresh()
    systemTick.value = new Date(2_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    pending[2].respondJson(runningStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(lastTriggerPolicy.value).toBe('onSystemTick')

    requestRefresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    pending[3].respondJson(completedStatus)
    await vi.advanceTimersByTimeAsync(0)
    expect(taskRunStatus.value).toEqual(completedStatus)
  })

  it('supports webservice override headers and falls back to host webservice context', async () => {
    const override = mountTaskRunStatus({
      webservice: {
        baseUrl,
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer custom-token' }),
      },
    })
    const overrideFetch = override.fetch()
    await flush()
    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer custom-token')
    pending[0].respondJson(runningStatus)
    await overrideFetch
    expect(override.taskRunStatus.value).toEqual(runningStatus)

    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const hostBacked = mountTaskRunStatus({ webservice: undefined })
    const hostFetch = hostBacked.fetch()
    await flush()
    expect(pending[1].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[1].request.url.startsWith(taskRunStatusEndpoint)).toBe(true)
    pending[1].respondJson(completedStatus)
    await hostFetch
    expect(hostBacked.taskRunStatus.value).toEqual(completedStatus)
  })
})
