# useWms

> **Alpha** — this API is not yet fully functional; in particular, it does not yet support refresh coordination through `useRefreshCoordinator` or the host-provided `useHostRefreshContext`.

Utilities for loading WMS capabilities, layer time values, legend graphics, and grid maximum values time series.

## Exported APIs

- `useWmsLayerCapabilities(options)`
- `useWmsLegend(options)`
- `fetchWmsLegend(options)`
- `useWmsCapabilities(options)`
- `useWmsMaxValuesTimeSeries(options)`

Default refresh policies differ by composable: `useWmsLayerCapabilities` and `useWmsMaxValuesTimeSeries` refresh on system-time ticks and visibility resume; `useWmsLegend` and `useWmsCapabilities` have no scheduled policies by default. All perform the initial fetch by default.

## Example

```ts
import { computed, ref } from 'vue'
import {
  useWmsLayerCapabilities,
  useWmsLegend,
  useWmsMaxValuesTimeSeries,
} from '@deltares/fews-web-oc-composables'

const enabled = ref(true)
const options = {
  layerName: ref('waterlevel'),
  enabled,
  webservice: { baseUrl: 'https://example.localhost/fewswebservices' },
  refresh: {
    policies: ['onInterval'],
    intervalMs: 30_000,
  },
}

const { capabilities, layerCapabilities, times, loading, error } = useWmsLayerCapabilities(options)

const hasLayer = computed(() => layerCapabilities.value !== undefined)

const { legendGraphic } = useWmsLegend({
  ...options,
  useDisplayUnits: true,
  style: computed(() => layerCapabilities.value?.styles?.[0]),
})

const { timeSeries } = useWmsMaxValuesTimeSeries({
  filter: computed(() => {
    const start = times.value?.at(0)
    const end = times.value?.at(-1)
    if (!start || !end) return undefined
    return {
      layers: 'waterlevel',
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    }
  }),
  enabled,
  webservice: options.webservice,
  refresh: options.refresh,
})
```

## Behavior

- Layer capabilities, legends, and max values time series reload when their reactive options change.
- All composables accept `enabled`, `webservice`, and `refresh` options.
- Scheduled refresh defaults are component-specific; legend/layer option changes remain reactive.
- Request state includes `loading`, `refreshing`, `error`, `hasLoaded`, and
  `hasAttempted`. `hasLoaded` indicates that a successful result is available
  for the current inputs; `hasAttempted` also covers failed requests.
- Automatic refresh can be triggered, paused, and resumed through the returned controls.
- A failed refresh for unchanged inputs is exposed through `error` and retains
  the last successful result. Changing reactive layer/legend inputs clears the
  old result before loading the new one.
