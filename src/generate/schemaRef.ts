const SCHEMA_REF = /^#\/(?:components\/schemas|definitions)\/([^/]+)$/
const RESPONSE_REF = /^#\/(?:components\/responses|responses)\/([^/]+)$/

/** Decodes a local schema `$ref`, or `undefined` when the ref is not local. */
export function schemaRefName(ref: string): string | undefined {
  const match = SCHEMA_REF.exec(ref)
  const token = match?.[1]
  if (token === undefined) {
    return undefined
  }
  return decodeJsonPointerToken(token)
}

/** Decodes a local response `$ref`, or `undefined` when the ref is not local. */
export function responseRefName(ref: string): string | undefined {
  const match = RESPONSE_REF.exec(ref)
  const token = match?.[1]
  if (token === undefined) {
    return undefined
  }
  return decodeJsonPointerToken(token)
}

function decodeJsonPointerToken(token: string): string {
  let decoded: string
  try {
    decoded = decodeURIComponent(token)
  } catch {
    throw new Error(`Invalid $ref escape: ${token}`)
  }
  return decoded.replaceAll('~1', '/').replaceAll('~0', '~')
}
