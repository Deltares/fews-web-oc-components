import {
  DocumentFormat,
  type TimeSeriesGridMaxValuesFilter,
  type TimeSeriesResponse,
} from '@deltares/fews-pi-requests'
import { computed, type MaybeRefOrGetter, ref, type Ref, toValue, watch } from 'vue'
import { createPiWebserviceProvider } from '../lib/requests/createPiWebserviceProvider.js'
import { createRequestRunner } from '../lib/requests/createRequestRunner.js'
import { resolveWebserviceContext } from '../lib/requests/resolveWebserviceContext.js'
import { type RefreshPolicy, useRefreshCoordinator } from '../useRefreshCoordinator/index.js'
import {
  DEFAULT_WMS_REFRESH_INTERVAL_MS,
  type UseWmsOptions,
  type UseWmsRequestReturn,
} from './options.js'

const DEFAULT_REFRESH_POLICIES: RefreshPolicy[] = ['onSystemTick', 'onVisibilityResume']

export interface WmsMaxValuesTimeSeriesPoint {
  x: Date
  y: number | null
  flag?: string
}

export interface UseWmsMaxValuesTimeSeriesOptions extends UseWmsOptions {
  /**
   * Filter for the grid max values time series request. When `undefined`,
   * no request is made and `timeSeries` is cleared.
   */
  filter: MaybeRefOrGetter<TimeSeriesGridMaxValuesFilter | undefined>
}

export interface UseWmsMaxValuesTimeSeriesReturn extends UseWmsRequestReturn {
  /**
   * The grid max values time series data points, or an empty array when no
   * filter is provided or the response contains no events.
   */
  timeSeries: Readonly<Ref<WmsMaxValuesTimeSeriesPoint[]>>
}

function formatTimeZoneOffset(timeZone: string | number | undefined): string {
  if (timeZone === undefined) {
    return 'Z'
  }
  const offset = Number(timeZone)
  if (!Number.isFinite(offset) || offset === 0) {
    return 'Z'
  }
  const sign = offset < 0 ? '-' : '+'
  const totalMinutes = Math.round(Math.abs(offset) * 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${sign}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function parseFewsPiDate(date: string, time: string, timeZoneSuffix: string): Date | undefined {
  if (!date || !time) {
    return undefined
  }
  const parsed = new Date(`${date}T${time}${timeZoneSuffix}`)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

function mapMaxValuesTimeSeries(response: TimeSeriesResponse): WmsMaxValuesTimeSeriesPoint[] {
  if (!response?.timeSeries?.length) {
    return []
  }

  // There is always only one series of maximum values for a layer.
  const series = response.timeSeries[0]
  if (!series.events) {
    return []
  }

  const timeZoneSuffix = formatTimeZoneOffset(response.timeZone)
  const missingValue = series.header?.missVal ?? ''
  const points: WmsMaxValuesTimeSeriesPoint[] = []

  for (const event of series.events) {
    const date = parseFewsPiDate(event.date, event.time, timeZoneSuffix)
    if (!date) {
      continue
    }

    let value: number | null
    if (event.value == null || event.value.trim() === '' || event.value === missingValue) {
      value = null
    } else {
      const numericValue = Number(event.value)
      value = Number.isFinite(numericValue) ? numericValue : null
    }

    points.push({
      x: date,
      y: value,
      flag: event.flag,
    })
  }

  return points
}

/**
 * @alpha This API is not yet stable and may change in future versions.
 *
 * Loads the grid maximum values time series for a WMS layer via the FEWS PI
 * web service (`getTimeSeriesGridMaxValues`), reactively reloading when the
 * filter changes and supporting automatic refresh through `refresh`.
 *
 * By default, refreshes on system-time ticks and when visibility resumes.
 * Changing the filter clears the previous result before loading the new one;
 * a failed refresh for the same filter retains the last successful result.
 *
 * @param options Request configuration. See {@link UseWmsMaxValuesTimeSeriesOptions}.
 * @returns The max values time series and request state. See {@link UseWmsMaxValuesTimeSeriesReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { useWmsMaxValuesTimeSeries } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({
 *   layers: 'waterlevel',
 *   startTime: '2025-01-01T00:00:00Z',
 *   endTime: '2025-01-02T00:00:00Z',
 * })
 *
 * const { timeSeries, loading, error } = useWmsMaxValuesTimeSeries({
 *   filter,
 *   webservice: { baseUrl: 'https://example.localhost/fewswebservices' },
 * })
 * ```
 * @group Composables
 */
export function useWmsMaxValuesTimeSeries(
  options: UseWmsMaxValuesTimeSeriesOptions,
): UseWmsMaxValuesTimeSeriesReturn {
  const enabled = options.enabled ?? ref(true)
  const webserviceContext = resolveWebserviceContext(options.webservice)
  const timeSeries = ref<WmsMaxValuesTimeSeriesPoint[]>([])
  const request = createRequestRunner(enabled)

  const requestKey = computed(() => {
    const filter = toValue(options.filter)
    if (filter === undefined) return undefined

    const parameters = {
      documentFormat: DocumentFormat.PI_JSON,
      ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined)),
    }

    return JSON.stringify(parameters, (_key, value) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(
          Object.keys(value)
            .sort((leftKey, rightKey) => leftKey.localeCompare(rightKey))
            .map((key) => [key, value[key]]),
        )
      }
      return value
    })
  })

  async function fetch(): Promise<void> {
    if (!enabled.value) {
      return
    }

    const filter = toValue(options.filter)
    if (!filter) {
      request.reset()
      timeSeries.value = []
      return
    }

    await request.run(
      (signal) => {
        const piProvider = createPiWebserviceProvider(webserviceContext, () => signal)
        return piProvider.getTimeSeriesGridMaxValues({
          documentFormat: DocumentFormat.PI_JSON,
          ...filter,
        })
      },
      (response) => {
        timeSeries.value = mapMaxValuesTimeSeries(response)
      },
    )
  }

  const {
    policies = DEFAULT_REFRESH_POLICIES,
    intervalMs = DEFAULT_WMS_REFRESH_INTERVAL_MS,
    immediate = true,
    systemTick,
  } = options.refresh ?? {}
  const refreshCoordinator = useRefreshCoordinator(fetch, {
    policies,
    intervalMs,
    immediateCallback: immediate,
    enabled,
    systemTick,
  })

  watch(requestKey, () => {
    request.reset()
    timeSeries.value = []
    refreshCoordinator.trigger()
  })

  return {
    timeSeries,
    loading: request.loading,
    refreshing: request.refreshing,
    error: request.error,
    hasLoaded: request.hasLoaded,
    hasAttempted: request.hasAttempted,
    fetch,
    cancel: request.cancel,
    requestRefresh: refreshCoordinator.trigger,
    pauseRefresh: refreshCoordinator.pause,
    resumeRefresh: refreshCoordinator.resume,
    lastRefreshAt: refreshCoordinator.lastRefreshAt,
    lastTriggerPolicy: refreshCoordinator.lastTriggerPolicy,
  }
}
