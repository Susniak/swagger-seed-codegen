import { flattenSchema } from '@/generate/flattenSchema.js'
import {
  collectionNameFromPath,
  isSafeCollectionName,
  namesMatch,
  pluralize,
} from '@/generate/names.js'
import { responseRefName, schemaRefName } from '@/generate/schemaRef.js'
import type { JsonSchema } from '@/models/JsonSchema.js'
import type {
  OpenApiDocument,
  OpenApiOperation,
  OpenApiResponse,
} from '@/models/OpenApiDocument.js'
import type { SeedCollection, SeedSource } from '@/models/SeedCollection.js'

const resourceMethods = ['delete', 'get', 'patch', 'post', 'put'] as const
const wrapperKeys = ['content', 'data', 'items', 'records', 'results', 'rows']

type EntityHit = {
  schema: JsonSchema
  schemaName?: string
  array: boolean
}

type Candidate = {
  name: string
  schemaName?: string
  schema: JsonSchema
  rank: number
  path: string
}

/**
 * Chooses the mock-database tables.
 * Resource paths win: a list or item JSON body becomes a collection, and a
 * request-only schema such as `UpdatePet` stays out. When no path yields a
 * table, every object schema under `components.schemas` becomes one.
 */
export function collectCollections(document: OpenApiDocument): {
  collections: SeedCollection[]
  source: SeedSource
} {
  const fromPaths = dedupeCandidates(collectFromPaths(document))
  if (fromPaths.length > 0) {
    return { collections: fromPaths, source: 'paths' }
  }

  const fromSchemas = collectFromSchemas(document)
  if (fromSchemas.length === 0) {
    throw new Error(
      'No database collections found in the OpenAPI document. Add a JSON success response that returns an object schema, or define object schemas under components.schemas.',
    )
  }
  return { collections: fromSchemas, source: 'schemas' }
}

function collectFromPaths(document: OpenApiDocument): Candidate[] {
  const candidates: Candidate[] = []
  const paths = document.paths ?? {}

  for (const [pathname, item] of Object.entries(paths)) {
    if (item === undefined) {
      continue
    }
    if (typeof item.$ref === 'string') {
      throw new Error(`Unsupported path $ref: ${item.$ref}`)
    }

    const pathInfo = collectionNameFromPath(pathname)
    for (const method of resourceMethods) {
      const operation = item[method]
      if (operation?.responses === undefined) {
        continue
      }
      const entity = entityFromOperation(operation, document)
      if (entity === undefined) {
        continue
      }

      if (entity.array && entity.schemaName !== undefined) {
        const name =
          pathInfo !== undefined && namesMatch(pathInfo.name, entity.schemaName)
            ? pathInfo.name
            : schemaCollectionName(entity.schemaName)
        candidates.push({
          name,
          schemaName: entity.schemaName,
          schema: entity.schema,
          rank: rankName(name, entity.schemaName),
          path: pathname,
        })
        continue
      }

      if (pathInfo === undefined) {
        continue
      }
      if (entity.array && entity.schemaName === undefined && pathInfo.nested) {
        continue
      }
      if (
        pathInfo.nested &&
        (entity.schemaName === undefined || !namesMatch(pathInfo.name, entity.schemaName))
      ) {
        continue
      }
      if (
        !pathInfo.nested &&
        pathInfo.staticCount > 1 &&
        (entity.schemaName === undefined || !namesMatch(pathInfo.name, entity.schemaName))
      ) {
        continue
      }
      if (!isSafeCollectionName(pathInfo.name)) {
        continue
      }

      candidates.push({
        name: pathInfo.name,
        schemaName: entity.schemaName,
        schema: entity.schema,
        rank: entity.schemaName === undefined ? 2 : rankName(pathInfo.name, entity.schemaName),
        path: pathname,
      })
    }
  }

  return candidates
}

function dedupeCandidates(candidates: Candidate[]): SeedCollection[] {
  const groups = new Map<string, Candidate[]>()
  for (const candidate of candidates) {
    const key = candidate.schemaName ?? `inline:${candidate.name}`
    const list = groups.get(key) ?? []
    list.push(candidate)
    groups.set(key, list)
  }

  const chosen: SeedCollection[] = []
  const usedNames = new Set<string>()
  const keys = [...groups.keys()].sort((left, right) => left.localeCompare(right))
  for (const key of keys) {
    const group = groups.get(key) ?? []
    group.sort(
      (left, right) =>
        left.rank - right.rank ||
        left.name.localeCompare(right.name) ||
        left.path.localeCompare(right.path),
    )
    const best = group[0]
    if (best === undefined) {
      continue
    }
    const name = uniqueCollectionName(best.name, best.schemaName, usedNames)
    usedNames.add(name)
    chosen.push({
      name,
      schemaName: best.schemaName ?? name,
      schema: best.schema,
      source: 'paths',
    })
  }

  chosen.sort((left, right) => left.name.localeCompare(right.name))
  return chosen
}

function collectFromSchemas(document: OpenApiDocument): SeedCollection[] {
  const schemas = document.components?.schemas ?? {}
  const collections: SeedCollection[] = []
  const usedNames = new Set<string>()

  for (const schemaName of Object.keys(schemas).sort((left, right) => left.localeCompare(right))) {
    const schema = schemas[schemaName]
    if (schema === undefined || !isEntitySchema(schema, document)) {
      continue
    }
    const name = uniqueCollectionName(schemaCollectionName(schemaName), schemaName, usedNames)
    usedNames.add(name)
    collections.push({ name, schemaName, schema, source: 'schemas' })
  }

  return collections
}

function entityFromOperation(
  operation: OpenApiOperation,
  document: OpenApiDocument,
): EntityHit | undefined {
  const responses = operation.responses ?? {}
  const successCodes = Object.keys(responses)
    .filter((code) => /^2\d\d$/.test(code) || code.toUpperCase() === '2XX')
    .sort((left, right) => left.localeCompare(right))

  const selected =
    successCodes.length > 0 ? successCodes : responses.default !== undefined ? ['default'] : []

  for (const code of selected) {
    const response = responses[code]
    if (response === undefined) {
      continue
    }
    const entity = entityFromResponse(response, document)
    if (entity !== undefined) {
      return entity
    }
  }
  return undefined
}

function entityFromResponse(
  response: OpenApiResponse,
  document: OpenApiDocument,
): EntityHit | undefined {
  const resolved = resolveResponse(response, document, [])
  const schema = pickJsonSchema(resolved.content)
  if (schema === undefined) {
    return undefined
  }
  return unwrapEntity(schema, document, [])
}

function resolveResponse(
  response: OpenApiResponse,
  document: OpenApiDocument,
  stack: string[],
): OpenApiResponse {
  if (typeof response.$ref !== 'string') {
    return response
  }
  const name = responseRefName(response.$ref)
  if (name === undefined) {
    throw new Error(`Unsupported response $ref: ${response.$ref}`)
  }
  if (stack.includes(name)) {
    throw new Error(`Cyclic $ref: ${response.$ref}`)
  }
  const target = document.components?.responses?.[name]
  if (target === undefined) {
    throw new Error(`Unresolved $ref: ${response.$ref}`)
  }
  return resolveResponse(target, document, [...stack, name])
}

function pickJsonSchema(content: OpenApiResponse['content']): JsonSchema | undefined {
  if (content === undefined) {
    return undefined
  }
  const json = Object.entries(content).flatMap(([rawType, media]) => {
    const contentType = parseMediaType(rawType)
    if (contentType === undefined) {
      return []
    }
    if (contentType !== 'application/json' && !contentType.endsWith('+json')) {
      return []
    }
    return [{ contentType, media }]
  })
  const withSchema = json.filter((entry) => entry.media.schema !== undefined)
  const pool = withSchema.length > 0 ? withSchema : json
  const chosen = pool.find((entry) => entry.contentType === 'application/json') ?? pool[0]
  return chosen?.media.schema
}

function unwrapEntity(
  schema: JsonSchema,
  document: OpenApiDocument,
  stack: string[],
): EntityHit | undefined {
  const refName = typeof schema.$ref === 'string' ? schemaRefName(schema.$ref) : undefined
  if (typeof schema.$ref === 'string' && refName === undefined) {
    throw new Error(`Unsupported schema $ref: ${schema.$ref}`)
  }

  let current = schema
  let nextStack = stack
  if (refName !== undefined) {
    if (stack.includes(refName)) {
      throw new Error(`Cyclic $ref: ${schema.$ref}`)
    }
    const target = document.components?.schemas?.[refName]
    if (target === undefined) {
      throw new Error(`Unresolved $ref: ${schema.$ref}`)
    }
    current = target
    nextStack = [...stack, refName]
  }

  if (current.allOf !== undefined && current.allOf.length > 0) {
    const flat = flattenSchema(current, document, nextStack)
    if (!isObjectLike(flat)) {
      return undefined
    }
    const named = refName ?? allOfSchemaName(current)
    return { schema: schema.$ref !== undefined ? schema : current, schemaName: named, array: false }
  }

  if (isArraySchema(current)) {
    const items = arrayItemsSchema(current)
    if (items === undefined) {
      return undefined
    }
    const inner = unwrapEntity(items, document, nextStack)
    if (inner === undefined) {
      return undefined
    }
    return { ...inner, array: true }
  }

  const wrapper = wrapperArraySchema(current)
  if (wrapper !== undefined) {
    const inner = unwrapEntity(wrapper, document, nextStack)
    if (inner !== undefined) {
      return { ...inner, array: true }
    }
  }

  const flat = flattenSchema(current, document, nextStack)
  if (!isObjectLike(flat)) {
    return undefined
  }
  return {
    schema: schema.$ref !== undefined ? schema : current,
    schemaName: refName,
    array: false,
  }
}

function allOfSchemaName(schema: JsonSchema): string | undefined {
  for (const part of schema.allOf ?? []) {
    if (typeof part.$ref === 'string') {
      return schemaRefName(part.$ref)
    }
  }
  return undefined
}

function wrapperArraySchema(schema: JsonSchema): JsonSchema | undefined {
  if (schema.properties === undefined || hasIdentityProperty(schema)) {
    return undefined
  }
  for (const key of wrapperKeys) {
    const property = schema.properties[key]
    if (property !== undefined && isArraySchema(property)) {
      return property
    }
  }
  const keys = Object.keys(schema.properties)
  if (keys.length === 1) {
    const only = schema.properties[keys[0] ?? '']
    if (only !== undefined && isArraySchema(only)) {
      return only
    }
  }
  return undefined
}

function hasIdentityProperty(schema: JsonSchema): boolean {
  const properties = schema.properties ?? {}
  return 'id' in properties || '_id' in properties || 'uuid' in properties
}

function isArraySchema(schema: JsonSchema): boolean {
  return schemaTypes(schema).includes('array') || schema.items !== undefined
}

function arrayItemsSchema(schema: JsonSchema): JsonSchema | undefined {
  if (Array.isArray(schema.items)) {
    return undefined
  }
  return schema.items
}

function isEntitySchema(schema: JsonSchema, document: OpenApiDocument): boolean {
  try {
    const flat = flattenSchema(schema, document, [])
    if (
      flat.enum !== undefined &&
      flat.properties === undefined &&
      !schemaTypes(flat).includes('object')
    ) {
      return false
    }
    return isObjectLike(flat)
  } catch {
    return false
  }
}

function isObjectLike(schema: JsonSchema): boolean {
  if (schema.properties !== undefined && Object.keys(schema.properties).length > 0) {
    return true
  }
  if (schema.allOf !== undefined && schema.allOf.length > 0) {
    return true
  }
  const types = schemaTypes(schema)
  if (types.includes('object') && !types.includes('array')) {
    return schema.properties !== undefined || schema.additionalProperties === undefined
  }
  return false
}

function schemaTypes(schema: JsonSchema): string[] {
  if (Array.isArray(schema.type)) {
    return schema.type.filter((item): item is string => typeof item === 'string')
  }
  if (typeof schema.type === 'string') {
    return [schema.type]
  }
  return []
}

function schemaCollectionName(schemaName: string): string {
  const plural = pluralize(schemaName)
  if (isSafeCollectionName(plural)) {
    return plural
  }
  const cleaned = `schema-${schemaName.replace(/[^A-Za-z0-9._-]/g, '-')}`
  if (!isSafeCollectionName(cleaned)) {
    throw new Error(`Schema name "${schemaName}" cannot be a collection file name`)
  }
  return cleaned
}

function uniqueCollectionName(
  preferred: string,
  schemaName: string | undefined,
  usedNames: Set<string>,
): string {
  if (!usedNames.has(preferred) && isSafeCollectionName(preferred)) {
    return preferred
  }
  const suffix = schemaName ?? 'item'
  let candidate = `${preferred}-${suffix}`
  let number = 2
  while (usedNames.has(candidate) || !isSafeCollectionName(candidate)) {
    candidate = `${preferred}-${suffix}-${number}`
    number += 1
    if (number > 1000) {
      throw new Error(`Could not name a collection for "${preferred}"`)
    }
  }
  return candidate
}

function rankName(collectionName: string, schemaName: string): number {
  if (collectionName.toLowerCase() === pluralize(schemaName).toLowerCase()) {
    return 0
  }
  if (collectionName.toLowerCase() === schemaName.toLowerCase()) {
    return 1
  }
  if (namesMatch(collectionName, schemaName)) {
    return 2
  }
  return 3
}

function parseMediaType(value: string): string | undefined {
  const base = value.split(';')[0]?.trim().toLowerCase() ?? ''
  if (!/^[\w!#$&^_.+-]+\/[\w!#$&^_.+-]+$/.test(base)) {
    return undefined
  }
  return base
}
