import { PiWebserviceProvider } from '@deltares/fews-pi-requests'
import { createTransformRequestFn } from './createTransformRequestFn.js'
import type { ResolvedWebserviceOptions } from './resolveWebserviceContext.js'

export function createPiWebserviceProvider(
  webservice: ResolvedWebserviceOptions,
  getAbortSignal: () => AbortSignal | undefined = () => undefined,
): PiWebserviceProvider {
  return new PiWebserviceProvider(webservice.baseUrl, {
    transformRequestFn: createTransformRequestFn(
      webservice.getAuthorizationHeaders,
      getAbortSignal,
    ),
    ...(webservice.maxUrlLength !== undefined && {
      maxUrlLength: webservice.maxUrlLength,
    }),
    ...(webservice.explodeQueryParameters !== undefined && {
      explodeQueryParameters: webservice.explodeQueryParameters,
    }),
  })
}
