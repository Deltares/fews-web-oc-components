import { shallowRef, type MaybeRefOrGetter, type Ref } from 'vue'

import { DocumentFormat, type TaskRun, type TaskRunsFilter } from '@deltares/fews-pi-requests'

import type { UsePiRequestOptions, UsePiRequestReturn } from '../lib/requests/piRequestTypes.js'
import { usePiFilterRequest } from '../lib/requests/usePiFilterRequest.js'

export interface UsePiTaskRunsOptions extends UsePiRequestOptions {
  /**
   * Reactive filter used when fetching task runs (for example `workflowId`,
   * `topologyNodeId`, `taskRunIds`, `onlyForecasts`, or time bounds).
   * When undefined or omitted, no request is made and `taskRuns` remains empty.
   * Pass an empty object (`{}`) to fetch task runs without filter parameters.
   *
   * The current value is read when fetch() is executed.
   * Meaningful parameter changes clear the current result and fetch task runs
   * for the new filter automatically. Equivalent replacements are ignored.
   */
  filter?: MaybeRefOrGetter<TaskRunsFilter | undefined>
}

export interface UsePiTaskRunsReturn extends UsePiRequestReturn {
  /**
   * The currently loaded raw PI task runs.
   */
  taskRuns: Readonly<Ref<TaskRun[]>>
}

/**
 * @beta
 *
 * Fetches FEWS PI task runs matching a reactive filter, and keeps them up to
 * date automatically via a {@link useRefreshCoordinator}.
 *
 * Always requests `DocumentFormat.PI_JSON` and exposes the raw PI `TaskRun`
 * records without client-side conversion.
 *
 * @param options Configuration for the task runs request and automatic
 *   refreshing. See {@link UsePiTaskRunsOptions}.
 * @returns Reactive task runs, loading/error state, and controls for fetching
 *   and refreshing. See {@link UsePiTaskRunsReturn}.
 *
 * @example
 * ```ts
 * import { ref } from 'vue'
 * import { usePiTaskRuns } from '@deltares/fews-web-oc-composables'
 *
 * const filter = ref({ workflowId: 'example-workflow', onlyForecasts: true })
 *
 * const { taskRuns, loading, error, isEmpty } = usePiTaskRuns({
 *   filter,
 * })
 * ```
 *
 * @example
 * ```ts
 * // Standalone usage with custom refresh configuration
 * const { taskRuns, requestRefresh } = usePiTaskRuns({
 *   filter: { topologyNodeId: 'node-1', taskRunCount: 10 },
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
export function usePiTaskRuns(options: UsePiTaskRunsOptions = {}): UsePiTaskRunsReturn {
  const taskRuns = shallowRef<TaskRun[]>([])

  const requestState = usePiFilterRequest({
    filter: options.filter,
    options,
    documentFormat: DocumentFormat.PI_JSON,
    overrideDocumentFormat: true,
    execute: (provider, taskRunsFilter) => provider.getTaskRuns(taskRunsFilter),
    onSuccess: (response) => {
      taskRuns.value = response?.taskRuns ?? []
    },
    onReset: () => {
      taskRuns.value = []
    },
    isEmptyData: () => taskRuns.value.length === 0,
  })

  return {
    taskRuns,
    ...requestState,
  }
}
