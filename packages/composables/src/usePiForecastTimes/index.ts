import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import {
  DocumentFormat,
  type ForecastTimesFilter,
  type WorkflowForecastTimesResponse,
} from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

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
  const forecastTimes = shallowRef<WorkflowForecastTimesResponse | undefined>(undefined)

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.PI_JSON,
    execute: (provider, forecastTimesFilter) => provider.getForecastTimes(forecastTimesFilter),
    onSuccess: (response) => {
      forecastTimes.value = response
    },
    onReset: () => {
      forecastTimes.value = undefined
    },
    isEmptyData: () => {
      const value = forecastTimes.value
      if (!value) return true
      return (
        !value.selectedTimeZero &&
        (value.previousTimeZeros?.length ?? 0) === 0 &&
        (value.nextTimeZeros?.length ?? 0) === 0
      )
    },
  })

  return {
    forecastTimes,
    ...requestState,
  }
}
