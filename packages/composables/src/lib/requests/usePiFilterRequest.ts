import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { DocumentFormat, PiWebserviceProvider } from '@deltares/fews-pi-requests'

import { type RefreshPolicy, useRefreshCoordinator } from '../../useRefreshCoordinator/index.js'
import { createPiWebserviceProvider } from './createPiWebserviceProvider.js'
import { createRequestRunner } from './createRequestRunner.js'
import type { UsePiRequestOptions, UsePiRequestReturn } from './piRequestTypes.js'
import { resolveWebserviceContext } from './resolveWebserviceContext.js'
import { serializeRequestFilter } from './serializeRequestFilter.js'

const DEFAULT_REFRESH_POLICIES: RefreshPolicy[] = [
  'onSystemTick',
  'onInterval',
  'onVisibilityResume',
]

const DEFAULT_REFRESH_INTERVAL_MS = 300_000

export interface UsePiFilterRequestConfig<TFilter extends object, TResponse> {
  filter: MaybeRefOrGetter<TFilter | undefined>
  options: UsePiRequestOptions
  documentFormat?: DocumentFormat
  overrideDocumentFormat?: boolean
  watchEnabled?: boolean
  execute: (provider: PiWebserviceProvider, filter: TFilter) => Promise<TResponse>
  onSuccess: (response: TResponse) => void
  onReset: () => void
  isEmptyData: () => boolean
}

export function usePiFilterRequest<TFilter extends object, TResponse>(
  config: UsePiFilterRequestConfig<TFilter, TResponse>,
): UsePiRequestReturn {
  const {
    filter,
    options,
    documentFormat,
    overrideDocumentFormat = true,
    watchEnabled = true,
    execute,
    onSuccess,
    onReset,
    isEmptyData,
  } = config
  const { enabled = ref(true), webservice } = options

  const webserviceContext = resolveWebserviceContext(webservice)
  const request = createRequestRunner(enabled)

  const isEmpty = computed(() => request.hasLoaded.value && isEmptyData())

  const requestKey = computed(() =>
    serializeRequestFilter(toValue(filter), documentFormat, overrideDocumentFormat),
  )

  watch(
    requestKey,
    () => {
      request.reset()
      onReset()
      void fetch().catch(() => {})
    },
    { flush: 'sync' },
  )

  function fetch(): Promise<void> {
    const key = requestKey.value
    if (key === undefined) {
      request.reset()
      onReset()
      return Promise.resolve()
    }
    if (!enabled.value) return Promise.resolve()

    const parsedFilter: TFilter = JSON.parse(key)
    return request.run(
      (signal) => {
        const provider = createPiWebserviceProvider(webserviceContext, () => signal)
        return execute(provider, parsedFilter)
      },
      onSuccess,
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

  if (watchEnabled) {
    watch(enabled, (isEnabled) => {
      if (isEnabled) {
        void fetch().catch(() => {})
      } else {
        request.cancel()
      }
    })
  }

  return {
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
