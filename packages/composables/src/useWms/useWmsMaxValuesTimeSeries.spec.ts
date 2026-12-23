import {
  DocumentFormat,
  type TimeSeriesGridMaxValuesFilter,
  type TimeSeriesResponse,
} from '@deltares/fews-pi-requests'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { provideHostWebserviceContext } from '../shared/hostWebserviceContext.js'
import { useWmsMaxValuesTimeSeries } from './useWmsMaxValuesTimeSeries.js'

const mocks = vi.hoisted(() => ({
  getTimeSeriesGridMaxValues: vi.fn<(filter: TimeSeriesGridMaxValuesFilter) => Promise<unknown>>(),
  providerCalls: [] as Array<{
    baseUrl: string
    transformRequestFn?: (request: Request) => Promise<Request>
  }>,
}))

vi.mock('@deltares/fews-pi-requests', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deltares/fews-pi-requests')>()
  return {
    ...actual,
    PiWebserviceProvider: class {
      constructor(
        baseUrl: string,
        options?: { transformRequestFn?: (request: Request) => Promise<Request> },
      ) {
        mocks.providerCalls.push({ baseUrl, transformRequestFn: options?.transformRequestFn })
      }

      getTimeSeriesGridMaxValues(filter: TimeSeriesGridMaxValuesFilter) {
        return mocks.getTimeSeriesGridMaxValues(filter)
      }
    },
  }
})

const webservice = { baseUrl: 'https://example.localhost/fewswebservices' }
const refresh = { policies: [], immediate: false }
const baseFilter: TimeSeriesGridMaxValuesFilter = {
  layers: 'waterlevel',
  startTime: '2025-01-01T00:00:00Z',
  endTime: '2025-01-02T00:00:00Z',
}

const sampleResponse: TimeSeriesResponse = {
  version: '1.33',
  timeSeries: [
    {
      header: {
        type: 'instantaneous',
        locationId: 'grid',
        parameterId: 'H.obs',
        startDate: { date: '2025-01-01', time: '00:00:00' },
        endDate: { date: '2025-01-02', time: '00:00:00' },
        missVal: '-999',
      },
      events: [
        { date: '2025-01-01', time: '00:00:00', value: '1.25', flag: '0' },
        { date: '2025-01-01', time: '06:00:00', value: '0', flag: '2' },
        { date: '2025-01-01', time: '12:00:00', value: '-999', flag: '9' },
        { date: '2025-01-01', time: '18:00:00', value: '-2.5', flag: '3' },
        { date: '2025-01-02', time: '00:00:00', value: 'not-a-number', flag: '6' },
        { date: '2025-01-02', time: '06:00:00', value: 'Infinity', flag: '6' },
        { date: '2025-01-02', time: '12:00:00', value: '   ', flag: '6' },
        { date: '2025-01-02', time: '18:00:00', value: null as unknown as string, flag: '6' },
        { date: 'invalid-date', time: '00:00:00', value: '5', flag: '0' },
      ],
    },
  ],
}

let scopes: EffectScope[]

function inScope<T>(callback: () => T): T {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(callback)!
}

describe('useWmsMaxValuesTimeSeries', () => {
  beforeEach(() => {
    scopes = []
    mocks.getTimeSeriesGridMaxValues.mockReset()
    mocks.providerCalls.length = 0
  })

  afterEach(() => {
    scopes.forEach((scope) => scope.stop())
    provideHostWebserviceContext({
      getBaseUrl: () => webservice.baseUrl,
      getAuthorizationHeaders: async () => new Headers(),
    })
  })

  it('fetches max values time series and maps dates, numeric values, missing values, and flags', async () => {
    mocks.getTimeSeriesGridMaxValues.mockResolvedValue(sampleResponse)
    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh,
      }),
    )

    const fetchPromise = result.fetch()
    expect(result.loading.value).toBe(true)
    await fetchPromise

    expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledWith({
      documentFormat: DocumentFormat.PI_JSON,
      ...baseFilter,
    })
    expect(result.timeSeries.value).toEqual([
      { x: new Date('2025-01-01T00:00:00Z'), y: 1.25, flag: '0' },
      { x: new Date('2025-01-01T06:00:00Z'), y: 0, flag: '2' },
      { x: new Date('2025-01-01T12:00:00Z'), y: null, flag: '9' },
      { x: new Date('2025-01-01T18:00:00Z'), y: -2.5, flag: '3' },
      { x: new Date('2025-01-02T00:00:00Z'), y: null, flag: '6' },
      { x: new Date('2025-01-02T06:00:00Z'), y: null, flag: '6' },
      { x: new Date('2025-01-02T12:00:00Z'), y: null, flag: '6' },
      { x: new Date('2025-01-02T18:00:00Z'), y: null, flag: '6' },
    ])
    expect(result.loading.value).toBe(false)
    expect(result.refreshing.value).toBe(false)
    expect(result.hasLoaded.value).toBe(true)
    expect(result.hasAttempted.value).toBe(true)
    expect(result.error.value).toBeNull()
  })

  it('applies response.timeZone offsets including negative and fractional hours', async () => {
    mocks.getTimeSeriesGridMaxValues
      .mockResolvedValueOnce({
        version: '1.33',
        timeZone: '2.0',
        timeSeries: [
          {
            events: [{ date: '2025-01-01', time: '02:00:00', value: '1', flag: '0' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        version: '1.33',
        timeZone: '-5.5',
        timeSeries: [
          {
            events: [{ date: '2025-01-01', time: '00:00:00', value: '2', flag: '0' }],
          },
        ],
      })

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh,
      }),
    )

    await result.fetch()
    expect(result.timeSeries.value[0]?.x).toEqual(new Date('2025-01-01T00:00:00Z'))

    await result.fetch()
    expect(result.timeSeries.value[0]?.x).toEqual(new Date('2025-01-01T05:30:00Z'))
  })

  it('returns an empty array when the response has no timeSeries or events', async () => {
    mocks.getTimeSeriesGridMaxValues
      .mockResolvedValueOnce({ version: '1.33', timeSeries: [] })
      .mockResolvedValueOnce({ version: '1.33', timeSeries: [{}] })

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh,
      }),
    )

    await result.fetch()
    expect(result.timeSeries.value).toEqual([])
    expect(result.hasLoaded.value).toBe(true)

    await result.fetch()
    expect(result.timeSeries.value).toEqual([])
  })

  it('does not fetch when filter is undefined or enabled is false', async () => {
    const enabled = ref(false)
    const disabledResult = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        enabled,
        webservice,
        refresh,
      }),
    )
    const undefinedFilterResult = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref<TimeSeriesGridMaxValuesFilter | undefined>(undefined),
        webservice,
        refresh,
      }),
    )

    await Promise.all([disabledResult.fetch(), undefinedFilterResult.fetch()])

    expect(mocks.getTimeSeriesGridMaxValues).not.toHaveBeenCalled()
    expect(disabledResult.timeSeries.value).toEqual([])
    expect(disabledResult.loading.value).toBe(false)
    expect(undefinedFilterResult.timeSeries.value).toEqual([])
    expect(undefinedFilterResult.hasLoaded.value).toBe(false)
  })

  it('reloads reactively when filter changes and clears data when filter becomes undefined', async () => {
    let resolveSecond: (response: unknown) => void = () => {}
    mocks.getTimeSeriesGridMaxValues.mockResolvedValueOnce(sampleResponse).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSecond = resolve
        }),
    )

    const filter = ref<TimeSeriesGridMaxValuesFilter | undefined>(baseFilter)
    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter,
        webservice,
        refresh,
      }),
    )

    await result.fetch()
    expect(result.timeSeries.value).toHaveLength(8)

    // Equivalent filter replacement should not clear data or trigger a refetch.
    filter.value = { ...baseFilter }
    await nextTick()
    expect(result.timeSeries.value).toHaveLength(8)
    expect(result.hasLoaded.value).toBe(true)
    expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledTimes(1)

    const nextFilter: TimeSeriesGridMaxValuesFilter = {
      ...baseFilter,
      layers: 'rainfall',
    }
    filter.value = nextFilter
    await nextTick()

    expect(result.timeSeries.value).toEqual([])
    expect(result.hasLoaded.value).toBe(false)
    expect(result.hasAttempted.value).toBe(false)

    resolveSecond({
      version: '1.33',
      timeSeries: [
        {
          header: { missVal: '-999' },
          events: [{ date: '2025-01-01', time: '00:00:00', value: '42', flag: '0' }],
        },
      ],
    })
    await vi.waitFor(() => {
      expect(result.timeSeries.value).toHaveLength(1)
    })

    expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenLastCalledWith({
      documentFormat: DocumentFormat.PI_JSON,
      ...nextFilter,
    })
    expect(result.timeSeries.value[0]?.y).toBe(42)

    filter.value = undefined
    await nextTick()

    expect(result.timeSeries.value).toEqual([])
    expect(result.hasLoaded.value).toBe(false)
    expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledTimes(2)
  })

  it('cancels in-flight requests and ignores stale responses', async () => {
    let resolveFirst: (response: unknown) => void = () => {}
    let resolveSecond: (response: unknown) => void = () => {}
    mocks.getTimeSeriesGridMaxValues
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve
          }),
      )

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh,
      }),
    )

    const firstFetch = result.fetch()
    const firstRequest = await mocks.providerCalls[0].transformRequestFn?.(
      new Request(`${webservice.baseUrl}/timeseries/grid/maxvalues`),
    )
    const secondFetch = result.fetch()

    expect(firstRequest?.signal?.aborted).toBe(true)

    resolveSecond({
      version: '1.33',
      timeSeries: [
        {
          header: { missVal: '-999' },
          events: [{ date: '2025-01-02', time: '00:00:00', value: '9.5', flag: '0' }],
        },
      ],
    })
    await secondFetch

    resolveFirst(sampleResponse)
    await firstFetch

    expect(result.timeSeries.value).toEqual([
      { x: new Date('2025-01-02T00:00:00Z'), y: 9.5, flag: '0' },
    ])
    expect(result.loading.value).toBe(false)
  })

  it('exposes errors and retains previous timeSeries when a same-filter refresh fails', async () => {
    const refreshError = new Error('PI request failed')
    let rejectRefresh: (error: Error) => void = () => {}
    mocks.getTimeSeriesGridMaxValues.mockResolvedValueOnce(sampleResponse).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectRefresh = reject
        }),
    )

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh,
      }),
    )

    await result.fetch()
    expect(result.timeSeries.value).toHaveLength(8)
    expect(result.hasLoaded.value).toBe(true)

    const refreshPromise = result.fetch()
    expect(result.loading.value).toBe(false)
    expect(result.refreshing.value).toBe(true)

    rejectRefresh(refreshError)
    await expect(refreshPromise).rejects.toBe(refreshError)

    expect(result.timeSeries.value).toHaveLength(8)
    expect(result.error.value).toBe(refreshError)
    expect(result.loading.value).toBe(false)
    expect(result.refreshing.value).toBe(false)
    expect(result.hasLoaded.value).toBe(true)
    expect(result.hasAttempted.value).toBe(true)
  })

  it('uses the host webservice context when webservice option is omitted', async () => {
    const hostBaseUrl = 'https://host.example/fewswebservices'
    provideHostWebserviceContext({
      getBaseUrl: () => hostBaseUrl,
      getAuthorizationHeaders: async () => new Headers({ Authorization: 'Bearer token' }),
    })
    mocks.getTimeSeriesGridMaxValues.mockResolvedValue(sampleResponse)

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        refresh,
      }),
    )

    await result.fetch()

    expect(mocks.providerCalls[0]?.baseUrl).toBe(hostBaseUrl)
    const transformedRequest = await mocks.providerCalls[0]?.transformRequestFn?.(
      new Request(`${hostBaseUrl}/timeseries/grid/maxvalues`),
    )
    expect(transformedRequest?.headers.get('Authorization')).toBe('Bearer token')
  })

  it('integrates with the refresh coordinator for scheduled refreshes', async () => {
    mocks.getTimeSeriesGridMaxValues.mockResolvedValue(sampleResponse)
    const systemTick = ref<Date | undefined>(new Date('2025-01-01T00:00:00Z'))

    const result = inScope(() =>
      useWmsMaxValuesTimeSeries({
        filter: ref(baseFilter),
        webservice,
        refresh: {
          policies: ['onSystemTick'],
          immediate: false,
          systemTick,
        },
      }),
    )

    systemTick.value = new Date('2025-01-01T00:05:00Z')
    await vi.waitFor(() => {
      expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledTimes(1)
    })
    expect(result.lastTriggerPolicy.value).toBe('onSystemTick')
    expect(result.lastRefreshAt.value).toBeInstanceOf(Date)

    result.pauseRefresh()
    systemTick.value = new Date('2025-01-01T00:10:00Z')
    await nextTick()
    expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledTimes(1)

    result.resumeRefresh()
    result.requestRefresh()
    await vi.waitFor(() => {
      expect(mocks.getTimeSeriesGridMaxValues).toHaveBeenCalledTimes(2)
    })
  })
})
