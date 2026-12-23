import { computed, ref, shallowRef, type Ref, watch } from 'vue'

import {
  DocumentFormat,
  type Location as PiLocation,
  type LocationsFilter as PiLocationsFilter,
} from '@deltares/fews-pi-requests'

import { type RefreshPolicy, useRefreshCoordinator } from '../useRefreshCoordinator/index.js'
import { resolveWebserviceContext } from '../lib/requests/resolveWebserviceContext.js'
import { createPiWebserviceProvider } from '../lib/requests/createPiWebserviceProvider.js'
import { createRequestRunner } from '../lib/requests/createRequestRunner.js'
import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import type { FeatureCollection, Geometry } from 'geojson'
import { convertGeoJsonToPiLocations } from '../lib/locations/convertGeoJsonToPiLocations.js'

const DEFAULT_REFRESH_POLICIES: RefreshPolicy[] = [
  'onSystemTick',
  'onInterval',
  'onVisibilityResume',
]

const DEFAULT_REFRESH_INTERVAL_MS = 300_000

export interface UsePiLocationsOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching locations. When undefined, no request
   * is made and the result is empty.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch locations
   * for the new filter automatically. Equivalent replacements are ignored.
   */
  filter: Ref<PiLocationsFilter | undefined>
}

export interface UsePiLocationsReturn extends UsePiRequestReturn {
  /**
   * The currently loaded locations.
   */
  locations: Readonly<Ref<PiLocation[]>>

  /**
   * The currently loaded locations as geojson.
   */
  geojson: Readonly<Ref<FeatureCollection<Geometry, PiLocation>>>
}

const emptyFeatureCollection: FeatureCollection<Geometry, PiLocation> = {
  type: 'FeatureCollection',
  features: [],
}

/**
 * @beta
 *
 * Fetches FEWS PI locations matching a reactive filter, and keeps them
 * up to date automatically via a {@link useRefreshCoordinator}.
 *
 * @param options Configuration for the locations request and automatic
 *   refreshing. See {@link UsePiLocationsOptions}.
 * @returns Reactive locations/geojson data, loading/error state, and controls
 *   for fetching and refreshing. See {@link UsePiLocationsReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiLocations } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ filterId: 'example-filter' })
 *
 * const { locations, loading, error, isEmpty } = usePiLocations({ filter })
 * ```
 *
 * @example
 * ```ts
 * // Standalone usage, with custom refresh configuration
 * const { locations, requestRefresh } = usePiLocations({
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
export function usePiLocations(options: UsePiLocationsOptions): UsePiLocationsReturn {
  const { filter, enabled = ref(true), webservice } = options

  const webserviceContext = resolveWebserviceContext(webservice)

  const geojson = shallowRef<FeatureCollection<Geometry, PiLocation>>(emptyFeatureCollection)
  const request = createRequestRunner(enabled)

  const isEmpty = computed(() => request.hasLoaded.value && geojson.value.features.length === 0)

  const requestKey = computed(() => {
    if (filter.value === undefined) return undefined

    const parameters = {
      documentFormat: DocumentFormat.GEO_JSON,
      ...Object.fromEntries(
        Object.entries(filter.value).filter(([, value]) => value !== undefined),
      ),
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
      geojson.value = emptyFeatureCollection
      void fetch().catch(() => {})
    },
    { flush: 'sync' },
  )

  function fetch(): Promise<void> {
    const key = requestKey.value
    if (key === undefined) {
      request.reset()
      geojson.value = emptyFeatureCollection
      return Promise.resolve()
    }
    if (!enabled.value) return Promise.resolve()

    const locationsFilter: PiLocationsFilter = JSON.parse(key)
    return request.run(
      (signal) => {
        const provider = createPiWebserviceProvider(webserviceContext, () => signal)
        return provider.getLocations(locationsFilter)
      },
      (response) => {
        geojson.value = response as unknown as FeatureCollection<Geometry, PiLocation>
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

  const locations = computed(() => convertGeoJsonToPiLocations(geojson.value))

  return {
    geojson,
    locations,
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
