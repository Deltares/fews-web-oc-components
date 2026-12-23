import type { ComputedRef, Ref } from 'vue'
import type { RefreshPolicy } from '../../useRefreshCoordinator/index.js'
import type { PiWebserviceOptions } from './resolveWebserviceContext.js'

export interface UsePiRefreshOptions {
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

export interface UsePiRequestOptions {
  /**
   * Controls whether data may be fetched.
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
   * Configuration for automatic refreshing.
   */
  refresh?: UsePiRefreshOptions
}

export interface UsePiRequestReturn {
  /**
   * Whether a request is in progress without a successful result for the current filter.
   */
  loading: Readonly<Ref<boolean>>

  /**
   * Whether a request is in progress with a successful result for the current filter.
   */
  refreshing: Readonly<Ref<boolean>>

  /**
   * The error from the most recent request, or null when there is no error.
   */
  error: Readonly<Ref<Error | null>>

  /** Whether a successful result is available for the current filter. */
  hasLoaded: Readonly<Ref<boolean>>

  /** Whether a request has completed for the current filter, successfully or not. */
  hasAttempted: Readonly<Ref<boolean>>

  /**
   * Whether data has been loaded successfully and the result is empty.
   */
  isEmpty: ComputedRef<boolean>

  /**
   * Fetches data immediately using the current filter.
   *
   * Identical pending requests within this instance share the same promise.
   *
   * @returns A promise that resolves when the request completes or is cancelled.
   */
  fetch: () => Promise<void>

  /**
   * Cancels the currently running request, if any.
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
