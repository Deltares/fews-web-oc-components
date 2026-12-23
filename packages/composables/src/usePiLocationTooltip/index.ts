import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import type { LocationsTooltipFilter } from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

export interface UsePiLocationTooltipOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching a location tooltip (`filterId`,
   * `locationId`). When undefined or omitted, no request is made and `tooltip`
   * remains `null`.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch the tooltip
   * for the new filter automatically. Equivalent replacements are ignored.
   */
  filter?: MaybeRefOrGetter<LocationsTooltipFilter | undefined>
}

export interface UsePiLocationTooltipReturn extends UsePiRequestReturn {
  /**
   * The raw location tooltip string (HTML or plain text), or `null` when
   * unloaded, cleared, or when the response is empty or whitespace-only.
   */
  tooltip: Readonly<Ref<string | null>>
}

/**
 * @beta
 *
 * Fetches a FEWS PI location tooltip matching a reactive filter, and keeps it
 * up to date automatically via a {@link useRefreshCoordinator}.
 *
 * The raw tooltip string returned by the service (HTML or plain text) is
 * exposed directly without HTML parsing or formatting. Empty or
 * whitespace-only responses normalize to `null` and report `isEmpty` as `true`.
 *
 * @param options Configuration for the location tooltip request and automatic
 *   refreshing. See {@link UsePiLocationTooltipOptions}.
 * @returns Reactive tooltip string, loading/error state, and controls for
 *   fetching and refreshing. See {@link UsePiLocationTooltipReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiLocationTooltip } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ filterId: 'example-filter', locationId: 'loc-1' })
 *
 * const { tooltip, loading, error, isEmpty } = usePiLocationTooltip({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Standalone usage with custom refresh configuration
 * const { tooltip, requestRefresh } = usePiLocationTooltip({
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
export function usePiLocationTooltip(
  options: UsePiLocationTooltipOptions = {},
): UsePiLocationTooltipReturn {
  const tooltip = shallowRef<string | null>(null)

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    execute: (provider, tooltipFilter) => provider.getLocationsTooltip(tooltipFilter),
    onSuccess: (response) => {
      tooltip.value = typeof response === 'string' && response.trim().length > 0 ? response : null
    },
    onReset: () => {
      tooltip.value = null
    },
    isEmptyData: () => tooltip.value === null || tooltip.value.trim().length === 0,
  })

  return {
    tooltip,
    ...requestState,
  }
}
