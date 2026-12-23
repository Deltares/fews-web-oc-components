import { useHostWebserviceContext } from '../../shared/hostWebserviceContext.js'

/**
 * Webservice configuration for standalone usage of the data-fetching
 * composables.
 */
export interface PiWebserviceOptions {
  /**
   * FEWS Web Services base URL.
   */
  baseUrl: string

  /**
   * Optional authentication headers.
   *
   * If omitted, requests are sent without authentication.
   */
  getAuthorizationHeaders?: () => Promise<Headers>

  /**
   * Maximum length of a request URL before `PiWebserviceProvider` splits
   * requests. When omitted, `PiWebserviceProvider` uses its default.
   */
  maxUrlLength?: number

  /**
   * Controls how `PiWebserviceProvider` serializes array query parameters
   * such as `taskRunIds`. When omitted, `PiWebserviceProvider` uses its
   * default.
   */
  explodeQueryParameters?: boolean
}

export interface ResolvedWebserviceOptions {
  baseUrl: string
  getAuthorizationHeaders: () => Promise<Headers>
  maxUrlLength?: number
  explodeQueryParameters?: boolean
}

/**
 * Resolves the webservice configuration from an explicit `override` or,
 * when omitted, from the host-provided webservice context.
 *
 * @throws {Error} When `override` is omitted and no host context has been provided.
 */
export function resolveWebserviceContext(
  override?: PiWebserviceOptions,
): ResolvedWebserviceOptions {
  if (override) {
    return {
      baseUrl: override.baseUrl,
      getAuthorizationHeaders:
        override.getAuthorizationHeaders ?? (() => Promise.resolve(new Headers())),
      maxUrlLength: override.maxUrlLength,
      explodeQueryParameters: override.explodeQueryParameters,
    }
  }

  const hostContext = useHostWebserviceContext()

  return {
    baseUrl: hostContext.getBaseUrl(),
    getAuthorizationHeaders: hostContext.getAuthorizationHeaders,
    maxUrlLength: hostContext.maxUrlLength,
    explodeQueryParameters: hostContext.explodeQueryParameters,
  }
}
