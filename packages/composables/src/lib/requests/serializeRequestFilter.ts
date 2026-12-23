import type { DocumentFormat } from '@deltares/fews-pi-requests'

export function serializeRequestFilter(
  filter: object | undefined,
  documentFormat?: DocumentFormat,
  overrideDocumentFormat = true,
): string | undefined {
  if (filter === undefined) return undefined

  const definedEntries = Object.fromEntries(
    Object.entries(filter).filter(([, value]) => value !== undefined),
  )
  let parameters = definedEntries
  if (documentFormat !== undefined) {
    parameters = overrideDocumentFormat
      ? { ...definedEntries, documentFormat }
      : { documentFormat, ...definedEntries }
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
}
