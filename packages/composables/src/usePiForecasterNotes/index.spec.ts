import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref, type EffectScope } from 'vue'
import {
  DocumentFormat,
  PiWebserviceProvider,
  type ForecasterNoteGroup,
  type ForecasterNotesFilter,
  type ForecasterNotesResponse,
} from '@deltares/fews-pi-requests'
import { provideHostRefreshContext, type HostRefreshContext } from '../shared/hostRefreshContext.js'
import {
  provideHostWebserviceContext,
  type HostWebserviceContext,
} from '../shared/hostWebserviceContext.js'
import { usePiForecasterNotes, type UsePiForecasterNotesOptions } from './index.js'

const baseUrl = 'https://example.localhost/fewswebservices'
const forecasterNotesEndpoint = `${baseUrl}/rest/fewspiservice/v1/forecasternotes`

interface PendingForecasterNotesRequest {
  request: Request
  respondJson: (body: unknown, status?: number) => void
}

const noteGroupOne: ForecasterNoteGroup = {
  id: 'group-1',
  name: 'General Notes',
  note: {
    eventCodeId: 'event-1',
    maxNumberOfLines: 10,
    maxNumberOfCharactersInLine: 80,
    messageTemplateId: 'template-1',
    messageTemplate: {
      message: 'Initial forecast note',
      messageHeight: 100,
      messageWidth: 300,
    },
  },
}

const noteGroupTwo: ForecasterNoteGroup = {
  id: 'group-2',
  name: 'Operations Notes',
  note: {
    eventCodeId: 'event-2',
    maxNumberOfLines: 20,
    maxNumberOfCharactersInLine: 120,
    messageTemplateId: 'template-2',
    messageTemplate: {
      message: 'Operations handover note',
      messageHeight: 150,
      messageWidth: 400,
    },
  },
}

const singleGroupResponse: ForecasterNotesResponse = {
  noteGroups: [noteGroupOne],
}

const twoGroupsResponse: ForecasterNotesResponse = {
  noteGroups: [noteGroupOne, noteGroupTwo],
}

const emptyGroupsResponse: ForecasterNotesResponse = {
  noteGroups: [],
}

let pending: PendingForecasterNotesRequest[]
let fetchMock: ReturnType<typeof vi.fn>
let scopes: EffectScope[]

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountForecasterNotes(options: Partial<UsePiForecasterNotesOptions> = {}) {
  const scope = effectScope()
  scopes.push(scope)
  const composable = scope.run(() =>
    usePiForecasterNotes({
      filter: ref<ForecasterNotesFilter>({ noteGroupId: 'group-1' }),
      webservice: { baseUrl },
      refresh: { policies: [], immediate: false },
      ...options,
    }),
  )!
  return { ...composable, scope }
}

describe('usePiForecasterNotes', () => {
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
    const { noteGroups, loading, refreshing, error, hasLoaded, hasAttempted, isEmpty } =
      mountForecasterNotes()

    expect(noteGroups.value).toEqual([])
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(isEmpty.value).toBe(false)
  })

  it('fetches raw PI forecaster note groups for a noteGroupId filter and enforces DocumentFormat.PI_JSON', async () => {
    const { fetch, noteGroups, loading, refreshing, hasLoaded, hasAttempted, isEmpty } =
      mountForecasterNotes({
        filter: ref<ForecasterNotesFilter>({
          noteGroupId: 'group-1',
          documentFormat: DocumentFormat.PI_XML,
        }),
      })

    const fetchPromise = fetch()
    expect(loading.value).toBe(true)
    expect(refreshing.value).toBe(false)
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(forecasterNotesEndpoint)
    expect(url.searchParams.get('noteGroupId')).toBe('group-1')
    expect(url.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)

    pending[0].respondJson(singleGroupResponse)
    await fetchPromise

    expect(noteGroups.value).toEqual([noteGroupOne])
    expect(hasLoaded.value).toBe(true)
    expect(hasAttempted.value).toBe(true)
    expect(isEmpty.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(refreshing.value).toBe(false)
  })

  it('fetches all forecaster note groups for an empty filter object with only documentFormat=PI_JSON', async () => {
    const { fetch, noteGroups } = mountForecasterNotes({
      filter: {},
    })

    const fetchPromise = fetch()
    await flush()

    const url = new URL(pending[0].request.url)
    expect(`${url.origin}${url.pathname}`).toBe(forecasterNotesEndpoint)
    expect(Array.from(url.searchParams.entries())).toEqual([
      ['documentFormat', DocumentFormat.PI_JSON],
    ])

    pending[0].respondJson(twoGroupsResponse)
    await fetchPromise
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
  })

  it('reports isEmpty when noteGroups is empty or missing from response', async () => {
    const { fetch, noteGroups, hasLoaded, isEmpty } = mountForecasterNotes()

    const emptyPromise = fetch()
    await flush()
    pending[0].respondJson(emptyGroupsResponse)
    await emptyPromise

    expect(noteGroups.value).toEqual([])
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    const missingPromise = fetch()
    await flush()
    pending[1].respondJson({})
    await missingPromise

    expect(noteGroups.value).toEqual([])
    expect(hasLoaded.value).toBe(true)
    expect(isEmpty.value).toBe(true)

    vi.spyOn(PiWebserviceProvider.prototype, 'getForecasterNotes').mockResolvedValueOnce(
      undefined as unknown as ForecasterNotesResponse,
    )
    await fetch()
    expect(noteGroups.value).toEqual([])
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

    const undefinedFilter = mountForecasterNotes({
      filter: ref<ForecasterNotesFilter | undefined>(undefined),
      refresh: { policies: [], immediate: true },
    })
    await undefinedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(undefinedFilter.noteGroups.value).toEqual([])
    expect(undefinedFilter.hasLoaded.value).toBe(false)
    expect(undefinedFilter.isEmpty.value).toBe(false)

    const noArgsScope = effectScope()
    scopes.push(noArgsScope)
    const noArgs = noArgsScope.run(() => usePiForecasterNotes())!
    await noArgs.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(noArgs.noteGroups.value).toEqual([])

    const omittedFilterScope = effectScope()
    scopes.push(omittedFilterScope)
    const omittedFilter = omittedFilterScope.run(() =>
      usePiForecasterNotes({
        webservice: { baseUrl },
        refresh: { policies: [], immediate: true },
      }),
    )!
    await omittedFilter.fetch()
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(omittedFilter.noteGroups.value).toEqual([])
  })

  it('updates on reactive filter changes, supports getters, and resets when set to undefined', async () => {
    const noteGroupId = ref<string | undefined>('group-1')
    const { fetch, noteGroups, hasLoaded, hasAttempted, loading } = mountForecasterNotes({
      filter: () => (noteGroupId.value ? { noteGroupId: noteGroupId.value } : undefined),
    })

    const initialFetch = fetch()
    await flush()
    pending[0].respondJson(singleGroupResponse)
    await initialFetch
    expect(noteGroups.value).toEqual([noteGroupOne])

    noteGroupId.value = 'group-2'
    expect(noteGroups.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(true)
    await flush()

    const secondUrl = new URL(pending[1].request.url)
    expect(secondUrl.searchParams.get('noteGroupId')).toBe('group-2')
    expect(secondUrl.searchParams.get('documentFormat')).toBe(DocumentFormat.PI_JSON)
    pending[1].respondJson(twoGroupsResponse)
    await flush()
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
    expect(hasLoaded.value).toBe(true)

    noteGroupId.value = undefined
    await flush()
    expect(noteGroups.value).toEqual([])
    expect(hasLoaded.value).toBe(false)
    expect(hasAttempted.value).toBe(false)
    expect(loading.value).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores equivalent filter replacements without refetching or clearing noteGroups', async () => {
    const filter = ref<ForecasterNotesFilter>({ noteGroupId: 'group-1' })
    const { fetch, noteGroups, hasLoaded } = mountForecasterNotes({ filter })

    const promise = fetch()
    await flush()
    pending[0].respondJson(singleGroupResponse)
    await promise

    filter.value = {
      noteGroupId: 'group-1',
      documentVersion: undefined,
    }
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(noteGroups.value).toEqual([noteGroupOne])
    expect(hasLoaded.value).toBe(true)
  })

  it('reports errors, retains stale noteGroups on refresh failure, and resets on filter change', async () => {
    const filter = ref<ForecasterNotesFilter>({ noteGroupId: 'group-1' })
    const { fetch, noteGroups, error, hasLoaded, hasAttempted, loading } = mountForecasterNotes({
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
    pending[1].respondJson(singleGroupResponse)
    await loadedInitial
    expect(noteGroups.value).toEqual([noteGroupOne])
    expect(error.value).toBeNull()

    const failedRefresh = fetch()
    await flush()
    pending[2].respondJson({ message: 'Server error' }, 500)
    await expect(failedRefresh).rejects.toThrow('Fetch Error')
    expect(noteGroups.value).toEqual([noteGroupOne])
    expect(hasLoaded.value).toBe(true)
    expect(error.value).toBeInstanceOf(Error)

    filter.value = { noteGroupId: 'group-2' }
    expect(noteGroups.value).toEqual([])
    expect(error.value).toBeNull()
    expect(hasLoaded.value).toBe(false)
    await flush()
    pending[3].respondJson(twoGroupsResponse)
    await flush()
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
  })

  it('cancels in-flight requests cleanly, aborts on filter reset or scope dispose, and allows retry', async () => {
    const filter = ref<ForecasterNotesFilter | undefined>({ noteGroupId: 'group-1' })
    const { fetch, cancel, noteGroups, loading, error, scope } = mountForecasterNotes({ filter })

    const cancelledPromise = fetch()
    await flush()
    const firstRequest = pending[0].request
    cancel()
    await cancelledPromise
    expect(firstRequest.signal.aborted).toBe(true)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()

    vi.spyOn(PiWebserviceProvider.prototype, 'getForecasterNotes').mockImplementationOnce(() => {
      throw new Error('Sync failure')
    })
    await expect(fetch()).rejects.toThrow('Sync failure')

    const retryPromise = fetch()
    await flush()
    const secondRequest = pending[1].request
    filter.value = undefined
    await retryPromise
    expect(secondRequest.signal.aborted).toBe(true)
    expect(noteGroups.value).toEqual([])

    filter.value = { noteGroupId: 'group-2' }
    await flush()
    const thirdRequest = pending[2].request
    scope.stop()
    await flush()
    expect(thirdRequest.signal.aborted).toBe(true)
  })

  it('toggles fetching and cancellation when enabled changes', async () => {
    const enabled = ref(false)
    const filter = ref<ForecasterNotesFilter | undefined>({ noteGroupId: 'group-1' })
    const { fetch, noteGroups, loading, error, requestRefresh } = mountForecasterNotes({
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
    pending[1].respondJson(twoGroupsResponse)
    await flush()
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
  })

  it('integrates with refresh coordinator policies, intervalMs, pause/resume, and host refresh context', async () => {
    vi.useFakeTimers()
    const systemTick = ref<Date | undefined>(undefined)
    provideHostRefreshContext({ systemTick })

    const {
      noteGroups,
      refreshing,
      lastRefreshAt,
      lastTriggerPolicy,
      requestRefresh,
      pauseRefresh,
      resumeRefresh,
    } = mountForecasterNotes({
      refresh: {
        policies: ['onSystemTick', 'onInterval'],
        intervalMs: 1_000,
        immediate: true,
      },
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    pending[0].respondJson(singleGroupResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(noteGroups.value).toEqual([noteGroupOne])

    systemTick.value = new Date(1_000)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshing.value).toBe(true)
    pending[1].respondJson(twoGroupsResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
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
    pending[2].respondJson(singleGroupResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(lastTriggerPolicy.value).toBe('onInterval')

    requestRefresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    pending[3].respondJson(twoGroupsResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
  })

  it('supports webservice override headers and falls back to host webservice context', async () => {
    const override = mountForecasterNotes({
      webservice: {
        baseUrl,
        getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer custom-token' }),
      },
    })
    const overrideFetch = override.fetch()
    await flush()
    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer custom-token')
    pending[0].respondJson(singleGroupResponse)
    await overrideFetch
    expect(override.noteGroups.value).toEqual([noteGroupOne])

    provideHostWebserviceContext({
      getBaseUrl: () => baseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer host-token' }),
    })

    const hostBacked = mountForecasterNotes({ webservice: undefined })
    const hostFetch = hostBacked.fetch()
    await flush()
    expect(pending[1].request.headers.get('Authorization')).toBe('Bearer host-token')
    expect(pending[1].request.url.startsWith(forecasterNotesEndpoint)).toBe(true)
    pending[1].respondJson(twoGroupsResponse)
    await hostFetch
    expect(hostBacked.noteGroups.value).toEqual([noteGroupOne, noteGroupTwo])
  })
})
