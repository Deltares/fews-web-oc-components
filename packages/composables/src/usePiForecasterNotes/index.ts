import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import {
  DocumentFormat,
  type ForecasterNoteGroup,
  type ForecasterNotesFilter,
} from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

export interface UsePiForecasterNotesOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching forecaster notes (for example `noteGroupId`).
   * When undefined or omitted, no request is made and `noteGroups` remains empty.
   * Pass an empty object (`{}`) to fetch all forecaster note groups.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch forecaster
   * notes for the new filter automatically. Equivalent replacements are ignored.
   */
  filter?: MaybeRefOrGetter<ForecasterNotesFilter | undefined>
}

export interface UsePiForecasterNotesReturn extends UsePiRequestReturn {
  /**
   * The currently loaded raw PI forecaster note groups.
   */
  noteGroups: Readonly<Ref<ForecasterNoteGroup[]>>
}

/**
 * @beta
 *
 * Fetches FEWS PI forecaster note groups matching a reactive filter, and keeps
 * them up to date automatically via a {@link useRefreshCoordinator}.
 *
 * Always requests `DocumentFormat.PI_JSON` and exposes the raw PI
 * `ForecasterNoteGroup` records without client-side conversion.
 *
 * @param options Configuration for the forecaster notes request and automatic
 *   refreshing. See {@link UsePiForecasterNotesOptions}.
 * @returns Reactive forecaster note groups, loading/error state, and controls
 *   for fetching and refreshing. See {@link UsePiForecasterNotesReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiForecasterNotes } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ noteGroupId: 'example-group' })
 *
 * const { noteGroups, loading, error, isEmpty } = usePiForecasterNotes({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Fetch all forecaster note groups with custom refresh configuration
 * const { noteGroups, requestRefresh } = usePiForecasterNotes({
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
export function usePiForecasterNotes(
  options: UsePiForecasterNotesOptions = {},
): UsePiForecasterNotesReturn {
  const noteGroups = shallowRef<ForecasterNoteGroup[]>([])

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.PI_JSON,
    overrideDocumentFormat: true,
    execute: (provider, forecasterNotesFilter) =>
      provider.getForecasterNotes(forecasterNotesFilter),
    onSuccess: (response) => {
      noteGroups.value = response?.noteGroups ?? []
    },
    onReset: () => {
      noteGroups.value = []
    },
    isEmptyData: () => noteGroups.value.length === 0,
  })

  return {
    noteGroups,
    ...requestState,
  }
}
