import {
  computed,
  ref,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue'

import {
  DocumentFormat,
  PiWebserviceProvider,
  type ForecastTimesFilter,
  type WorkflowForecastTimesResponse,
} from '@deltares/fews-pi-requests'

import {
  type RefreshPolicy,
  useRefreshCoordinator,
} from '../useRefreshCoordinator/index.js'
import {
  type PiWebserviceOptions,
  resolveWebserviceContext,
} from '../lib/requests/resolveWebserviceContext.js'
import { createRequestRunner } from '../lib/requests/createRequestRunner.js'
import { createTransformRequestFn } from '../lib/requests/createTransformRequestFn.js'

const DEFAULT_REFRESH_POLICIES: RefreshPolicy[] = [
  'onSystemTick',
  'onInterval',
  'onVisibilityResume',
]

const DEFAULT_REFRESH_INTERVAL_MS = 300_000

export interface UsePiForecastTimesOptions {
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

  /**
   * Controls whether forecast times may be fetched.
   *
   * When false, requests are skipped, in-flight requests are cancelled,
   * and refresh-coordinator triggers are ignored. Flipping from false to
   * true fetches forecast times for the current filter automatically.
   *
   * @default ref(true)
   */
  enabled?: Ref<boolean>

  /**
   * Optional webservice configuration for standalone usage.
   *
   * When omitted, the host-provided webservice context is used.
   */
  webservice?: PiWebserviceOptions

  /**
   * Configuration for automatic forecast times refreshing.
   */
  refresh?: {
    /**
     * Policies that trigger an automatic refresh.
     *
     * @default ['onSystemTick', 'onInterval', 'onVisibilityResume']
     */
    policies?: RefreshPolicy[]

    /**
     * Interval between automatic refreshes when 'onInterval' is enabled.
     *
     * @default 300000 (5 minutes)
     */
    intervalMs?: number

    /**
     * The system-time synchronization signal used by the `onSystemTick`
     * refresh policy.
     *
     * Standalone applications can provide their own system tick.
     *
     * @default
     * When omitted, the host-provided system tick is used.
     */
    systemTick?: Ref<Date | undefined>

    /**
     * Whether to fetch immediately when the composable is created.
     *
     * @default true
     */
    immediate?: boolean
  }
}

export interface UsePiForecastTimesReturn {
  /**
   * The raw forecast times response (`selectedTimeZero`, `previousTimeZeros`,
   * `nextTimeZeros`, `valid`), or undefined when no result is available.
   */
  forecastTimes: Readonly<Ref<WorkflowForecastTimesResponse | undefined>>

  /**
   * Whether a request is in progress without a successful result for the current filter.
   */
  loading: Readonly<Ref<boolean>>

  /**
   * Whether a request is in progress with a successful result for the current filter.
   */
  refreshing: Readonly<Ref<boolean>>

  /**
   * The error from the most recent forecast times request, or null when there is no error.
   */
  error: Readonly<Ref<Error | null>>

  /** Whether a successful result is available for the current filter. */
  hasLoaded: Readonly<Ref<boolean>>

  /** Whether a request has completed for the current filter, successfully or not. */
  hasAttempted: Readonly<Ref<boolean>>

  /**
   * Whether forecast times have been loaded successfully and the result contains no time zeros.
   */
  isEmpty: ComputedRef<boolean>

  /**
   * Fetches forecast times immediately using the current filter.
   *
   * Identical pending requests within this instance share the same promise.
   *
   * @returns A promise that resolves when the request completes or is cancelled.
   */
  fetch: () => Promise<void>

  /**
   * Cancels the currently running forecast times request, if any.
   */
  cancel: () => void

  /**
   * Requests a refresh through the refresh coordinator.
   */
  requestRefresh: () => void

  /**
   * Pauses automatic refreshes.
   */
  pauseRefresh: () => void

  /**
   * Resumes automatic refreshes after they have been paused.
   */
  resumeRefresh: () => void

  /**
   * The time at which the most recent refresh completed successfully.
   */
  lastRefreshAt: Readonly<Ref<Date | undefined>>

  /**
   * The policy that caused the most recent refresh.
   */
  lastTriggerPolicy: Readonly<Ref<RefreshPolicy | undefined>>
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
export function usePiForecastTimes(
  options: UsePiForecastTimesOptions,
): UsePiForecastTimesReturn {
  const { filter, enabled = ref(true), webservice } = options

  const webserviceContext = resolveWebserviceContext(webservice)

  const forecastTimes = shallowRef<WorkflowForecastTimesResponse | undefined>(
    undefined,
  )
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
        const provider = new PiWebserviceProvider(webserviceContext.baseUrl, {
          transformRequestFn: createTransformRequestFn(
            webserviceContext.getAuthorizationHeaders,
            () => signal,
          ),
        })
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
