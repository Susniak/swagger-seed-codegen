const SAFE_COLLECTION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** True when `name` can be a `db.json` key and a file name under `collections/`. */
export function isSafeCollectionName(name: string): boolean {
  return SAFE_COLLECTION_NAME.test(name)
}

/**
 * English plural used when a collection name comes from a schema rather than a path.
 * The first character is lower-case so `Pet` becomes `pets`.
 */
export function pluralize(name: string): string {
  let plural: string
  if (/(ch|sh|s|x|z)$/i.test(name)) {
    plural = `${name}es`
  } else if (/[bcdfghjklmnpqrstvwxyz]y$/i.test(name)) {
    plural = `${name.slice(0, -1)}ies`
  } else {
    plural = `${name}s`
  }
  return plural.charAt(0).toLowerCase() + plural.slice(1)
}

/** Lower-case singular. `categories` becomes `category`, `pets` becomes `pet`. */
export function singularize(name: string): string {
  const value = name.toLowerCase()
  if (value.endsWith('ies') && value.length > 4) {
    return `${value.slice(0, -3)}y`
  }
  if (value.endsWith('es') && value.length > 4 && /(ch|sh|s|x|z)es$/.test(value)) {
    return value.slice(0, -2)
  }
  if (value.endsWith('s') && !value.endsWith('ss') && value.length > 1) {
    return value.slice(0, -1)
  }
  return value
}

/**
 * True when a path segment and a schema name refer to the same resource.
 * `pets` matches `Pet`, `order` matches `Order`, `categories` matches `Category`.
 */
export function namesMatch(collectionName: string, schemaName: string): boolean {
  const collection = collectionName.toLowerCase()
  const schema = schemaName.toLowerCase()
  return (
    collection === schema ||
    collection === pluralize(schemaName).toLowerCase() ||
    singularize(collection) === schema ||
    singularize(collection) === singularize(schema)
  )
}

/**
 * Stem of a foreign-key property. `categoryId` and `category_id` become `category`.
 * `id`, `uuid`, and `valid` do not: the suffix has to be `Id` or `_id`.
 */
export function foreignKeyStem(propertyName: string): string | undefined {
  if (propertyName.endsWith('_id') && propertyName.length > 3) {
    const stem = propertyName.slice(0, -3).replace(/_+$/, '')
    return stem === '' ? undefined : stem
  }
  if (propertyName.endsWith('Id') && propertyName.length > 2) {
    return propertyName.slice(0, -2)
  }
  return undefined
}

export type PathCollectionName = {
  /** Last static path segment, after a trailing `{param}` is removed. */
  name: string
  /** A `{param}` sits before that segment, as in `/pets/{id}/photos`. */
  nested: boolean
  /** Static segments that remain after the trailing parameter is removed. */
  staticCount: number
}

/** Collection name implied by a path, or `undefined` when the path has no static segment. */
export function collectionNameFromPath(pathname: string): PathCollectionName | undefined {
  const segments = pathname.split('/').filter((segment) => segment !== '')
  if (segments.length === 0) {
    return undefined
  }

  let end = segments.length
  const last = segments[end - 1]
  if (last !== undefined && isTemplateSegment(last)) {
    end -= 1
  }
  if (end <= 0) {
    return undefined
  }

  const name = segments[end - 1]
  if (name === undefined || isTemplateSegment(name) || !isSafeCollectionName(name)) {
    return undefined
  }

  let nested = false
  let staticCount = 0
  for (let index = 0; index < end; index += 1) {
    const segment = segments[index]
    if (segment !== undefined && isTemplateSegment(segment)) {
      nested = true
    } else {
      staticCount += 1
    }
  }

  return { name, nested, staticCount }
}

function isTemplateSegment(segment: string): boolean {
  return segment.startsWith('{') && segment.endsWith('}')
}
