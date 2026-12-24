import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import {
  DocumentFormat,
  type TaskRunStatusFilter,
  type TaskRunStatusResponse,
} from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

export interface UsePiTaskRunStatusOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching a task run status (`taskId`, optional
   * `maxWaitMillis`). When undefined or omitted, no request is made and
   * `taskRunStatus` remains `null`.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch the task
   * run status for the new filter automatically. Equivalent replacements are
   * ignored.
   */
  filter?: MaybeRefOrGetter<TaskRunStatusFilter | undefined>
}

export interface UsePiTaskRunStatusReturn extends UsePiRequestReturn {
  /**
   * The currently loaded raw PI task run status response, or `null` when
   * unloaded, cleared, or missing.
   */
  taskRunStatus: Readonly<Ref<TaskRunStatusResponse | null>>
}

/**
 * @beta
 *
 * Fetches the FEWS PI task run status matching a reactive filter, and keeps it
 * up to date automatically via a {@link useRefreshCoordinator}.
 *
 * Always requests `DocumentFormat.PI_JSON` and exposes the raw PI
 * `TaskRunStatusResponse` directly.
 *
 * @param options Configuration for the task run status request and automatic
 *   refreshing. See {@link UsePiTaskRunStatusOptions}.
 * @returns Reactive task run status, loading/error state, and controls for
 *   fetching and refreshing. See {@link UsePiTaskRunStatusReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiTaskRunStatus } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ taskId: 'task-123' })
 *
 * const { taskRunStatus, loading, error, isEmpty } = usePiTaskRunStatus({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Standalone usage polling task run status on an interval
 * const { taskRunStatus, pauseRefresh, resumeRefresh } = usePiTaskRunStatus({
 *   filter: { taskId: 'task-123', maxWaitMillis: '5000' },
 *   webservice: { baseUrl: 'https://example.localhost/fewswebservices' },
 *   refresh: {
 *     policies: ['onInterval'],
 *     intervalMs: 5_000,
 *     immediate: true,
 *   },
 * })
 * ```
 * @group Composables
 */
export function usePiTaskRunStatus(
  options: UsePiTaskRunStatusOptions = {},
): UsePiTaskRunStatusReturn {
  const taskRunStatus = shallowRef<TaskRunStatusResponse | null>(null)

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.PI_JSON,
    overrideDocumentFormat: true,
    execute: (provider, taskRunStatusFilter) => provider.getTaskRunStatus(taskRunStatusFilter),
    onSuccess: (response) => {
      taskRunStatus.value = response ?? null
    },
    onReset: () => {
      taskRunStatus.value = null
    },
    isEmptyData: () => taskRunStatus.value === null,
  })

  return {
    taskRunStatus,
    ...requestState,
  }
}
