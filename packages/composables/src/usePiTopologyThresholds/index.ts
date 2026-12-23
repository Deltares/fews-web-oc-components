import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import {
  DocumentFormat,
  type TopologyThresholdFilter,
  type TopologyThresholdNode,
} from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

export interface UsePiTopologyThresholdsOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching topology thresholds (optional `nodeId`).
   * When undefined or omitted, no request is made and the result is empty.
   * Pass an empty object (`{}`) to fetch thresholds for all topology nodes.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch topology
   * thresholds for the new filter automatically. Equivalent replacements are
   * ignored.
   */
  filter?: MaybeRefOrGetter<TopologyThresholdFilter | undefined>
}

export interface UsePiTopologyThresholdsReturn extends UsePiRequestReturn {
  /**
   * The currently loaded topology threshold nodes.
   */
  thresholds: Readonly<Ref<TopologyThresholdNode[]>>
}

/**
 * @beta
 *
 * Fetches FEWS PI topology thresholds matching a reactive filter, and keeps
 * them up to date automatically via a {@link useRefreshCoordinator}.
 *
 * @param options Configuration for the topology thresholds request and
 *   automatic refreshing. See {@link UsePiTopologyThresholdsOptions}.
 * @returns Reactive topology threshold nodes, loading/error state, and controls
 *   for fetching and refreshing. See {@link UsePiTopologyThresholdsReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiTopologyThresholds } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ nodeId: 'example-node' })
 *
 * const { thresholds, loading, error, isEmpty } = usePiTopologyThresholds({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Fetch thresholds for all topology nodes with custom refresh configuration
 * const { thresholds, requestRefresh } = usePiTopologyThresholds({
 *   filter: {},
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
export function usePiTopologyThresholds(
  options: UsePiTopologyThresholdsOptions = {},
): UsePiTopologyThresholdsReturn {
  const thresholds = shallowRef<TopologyThresholdNode[]>([])

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.PI_JSON,
    execute: (provider, topologyFilter) => provider.getTopologyThresholds(topologyFilter),
    onSuccess: (response) => {
      thresholds.value = response.topologyNodes ?? []
    },
    onReset: () => {
      thresholds.value = []
    },
    isEmptyData: () => thresholds.value.length === 0,
  })

  return {
    thresholds,
    ...requestState,
  }
}
