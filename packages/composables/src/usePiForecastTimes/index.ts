import { computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'

import {
  DocumentFormat,
  type ForecastTimesFilter,
  type WorkflowForecastTimesResponse,
} from '@deltares/fews-pi-requests'

import { type RefreshPolicy, useRefreshCoordinator } from '../useRefreshCoordinator/index.js'
import { resolveWebserviceContext } from '../lib/requests/resolveWebserviceContext.js'
import { createPiWebserviceProvider } from '../lib/requests/createPiWebserviceProvider.js'
import { createRequestRunner } from '../lib/requests/createRequestRunner.js'
import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'

const DEFAULT_REFRESH_POLICIES: RefreshPolicy[] = [
  'onSystemTick',
  'onInterval',
  'onVisibilityResume',
]

const DEFAULT_REFRESH_INTERVAL_MS = 300_000

export interface UsePiForecastTimesOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching forecast times (`workflowId` and
   * `timeZero`). When undefined, no request is made and the result is empty.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch forecast
   * times for the new filter automatically. Equivalent replacements are
   * ignored.
   */
  filter: MaybeRefOrGetter<ForecastTimesFilter | undefined>
}

export interface UsePiForecastTimesReturn extends UsePiRequestReturn {
  /**
   * The raw forecast times response (`selectedTimeZero`, `previousTimeZeros`,
   * `nextTimeZeros`, `valid`), or undefined when no result is available.
   */
  forecastTimes: Readonly<Ref<WorkflowForecastTimesResponse | undefined>>
}

/**
 * @beta
 *
 * Fetches FEWS PI workflow forecast times matching a reactive filter, and keeps
 * them up to date automatically via a {@link useRefreshCoordinator}.
 *
 * @param options Configuration for the forecast times request and automatic
 *   refreshing. See {@link UsePiForecastTimesOptions}.
 * @returns Reactive forecast times response, loading/error state, and controls
 *   for fetching and refreshing. See {@link UsePiForecastTimesReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiForecastTimes } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({
 *   workflowId: 'example-workflow',
 *   timeZero: '2026-01-01T00:00:00Z',
 * })
 *
 * const { forecastTimes, loading, error, isEmpty } = usePiForecastTimes({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Standalone usage, with custom refresh configuration
 * const { forecastTimes, requestRefresh } = usePiForecastTimes({
 *   filter,
 *   webservice: { baseUrl: 'https://example.localhost/fewswebservices' },
 *   refresh: {
 *     policies: ['onInterval'],
 *     intervalMs: 30_000,
 *     immediate: true,
 *   },
 * })
 * ```
 * @group Composables
 */
export function usePiForecastTimes(options: UsePiForecastTimesOptions): UsePiForecastTimesReturn {
  const { filter, enabled = ref(true), webservice } = options

  const webserviceContext = resolveWebserviceContext(webservice)

  const forecastTimes = shallowRef<WorkflowForecastTimesResponse | undefined>(undefined)
  const request = createRequestRunner(enabled)

  const isEmpty = computed(() => {
    if (!request.hasLoaded.value) return false
    const value = forecastTimes.value
    if (!value) return true
    return (
      !value.selectedTimeZero &&
      (value.previousTimeZeros?.length ?? 0) === 0 &&
      (value.nextTimeZeros?.length ?? 0) === 0
    )
  })

  const requestKey = computed(() => {
    const currentFilter = toValue(filter)
    if (currentFilter === undefined) return undefined

    const parameters = {
      ...Object.fromEntries(
        Object.entries(currentFilter).filter(([, value]) => value !== undefined),
      ),
      documentFormat: DocumentFormat.PI_JSON,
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

  watch(
    requestKey,
    () => {
      request.reset()
      forecastTimes.value = undefined
      void fetch().catch(() => {})
    },
    { flush: 'sync' },
  )

  function fetch(): Promise<void> {
    const key = requestKey.value
    if (key === undefined) {
      request.reset()
      forecastTimes.value = undefined
      return Promise.resolve()
    }
    if (!enabled.value) return Promise.resolve()

    const forecastTimesFilter: ForecastTimesFilter = JSON.parse(key)
    return request.run(
      (signal) => {
        const provider = createPiWebserviceProvider(webserviceContext, () => signal)
        return provider.getForecastTimes(forecastTimesFilter)
      },
      (response) => {
        forecastTimes.value = response
      },
      undefined,
      key,
    )
  }

  const {
    policies = DEFAULT_REFRESH_POLICIES,
    intervalMs = DEFAULT_REFRESH_INTERVAL_MS,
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

  watch(enabled, (isEnabled) => {
    if (isEnabled) {
      void fetch().catch(() => {})
    } else {
      request.cancel()
    }
  })

  return {
    forecastTimes,
    loading: request.loading,
    refreshing: request.refreshing,
    error: request.error,
    hasLoaded: request.hasLoaded,
    hasAttempted: request.hasAttempted,
    isEmpty,

    fetch,
    cancel: request.cancel,

    requestRefresh: refreshCoordinator.trigger,
    pauseRefresh: refreshCoordinator.pause,
    resumeRefresh: refreshCoordinator.resume,

    lastRefreshAt: refreshCoordinator.lastRefreshAt,
    lastTriggerPolicy: refreshCoordinator.lastTriggerPolicy,
  }
}
