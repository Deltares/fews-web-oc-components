import { computed, shallowRef, type Ref } from 'vue'

import {
  DocumentFormat,
  type Location as PiLocation,
  type LocationsFilter as PiLocationsFilter,
} from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'
import type { FeatureCollection, Geometry } from 'geojson'
import { convertGeoJsonToPiLocations } from '../lib/locations/convertGeoJsonToPiLocations.js'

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
  const geojson = shallowRef<FeatureCollection<Geometry, PiLocation>>(emptyFeatureCollection)

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.GEO_JSON,
    overrideDocumentFormat: false,
    watchEnabled: false,
    execute: (provider, locationsFilter) => provider.getLocations(locationsFilter),
    onSuccess: (response) => {
      geojson.value = response as unknown as FeatureCollection<Geometry, PiLocation>
    },
    onReset: () => {
      geojson.value = emptyFeatureCollection
    },
    isEmptyData: () => geojson.value.features.length === 0,
  })

  const locations = computed(() => convertGeoJsonToPiLocations(geojson.value))

  return {
    geojson,
    locations,
    ...requestState,
  }
}
