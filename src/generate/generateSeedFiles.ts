import { maxCount, minCount } from '@/config/defaultGeneratorConfig.js'
import { collectCollections } from '@/generate/collectCollections.js'
import { flattenSchema } from '@/generate/flattenSchema.js'
import { formatJson } from '@/generate/formatJson.js'
import {
  detectPrimaryKey,
  generateValue,
  primaryKeyValue,
  type GenerateContext,
  type PlannedCollection,
} from '@/generate/generateValue.js'
import type { JsonSchema } from '@/models/JsonSchema.js'
import type { GeneratedFile } from '@/models/GeneratedFile.js'
import type { OpenApiDocument } from '@/models/OpenApiDocument.js'
import type { SeedCollection } from '@/models/SeedCollection.js'

export type SeedGenerateOptions = {
  seed: number
  count: number
  counts: Record<string, number>
}

/**
 * Builds `db.json`, `collections/<name>.json`, and `manifest.json`.
 * The same document and options always return the same file bytes.
 */
export function generateSeedFiles(
  document: OpenApiDocument,
  options: SeedGenerateOptions,
): GeneratedFile[] {
  const discovered = collectCollections(document)
  const planned = planCollections(discovered.collections, document, options)
  const byName = new Map(planned.map((plan) => [plan.name, plan]))
  const bySchema = new Map<string, PlannedCollection>()
  for (const plan of planned) {
    bySchema.set(plan.schemaName, plan)
  }

  const cache = new Map<string, unknown>()
  const inflight = new Set<string>()

  const generateRecord = (name: string, index: number): unknown => {
    const plan = byName.get(name)
    if (plan === undefined) {
      throw new Error(`Unknown collection "${name}"`)
    }
    const key = `${name}#${index}`
    const cached = cache.get(key)
    if (cached !== undefined) {
      return cached
    }
    if (inflight.has(key)) {
      if (plan.primaryKey !== null) {
        return { [plan.primaryKey]: plan.primaryKeys[index] }
      }
      return {}
    }

    inflight.add(key)
    try {
      const ctx: GenerateContext = {
        seed: options.seed,
        pointer: `${plan.name}[${index}]`,
        document,
        collections: planned,
        bySchema,
        depth: 0,
        stack: [],
        atRecordRoot: true,
        recordForeignKeys: false,
        primaryKeyName: plan.primaryKey ?? undefined,
        primaryKeyValue: plan.primaryKey !== null ? plan.primaryKeys[index] : undefined,
        ownerCollection: plan.name,
        ownerIndex: index,
        embedRow: (collectionName, rowIndex) => generateRecord(collectionName, rowIndex),
      }
      const value = generateValue(plan.schema, ctx)
      cache.set(key, value)
      return value
    } finally {
      inflight.delete(key)
    }
  }

  const rows = new Map<string, unknown[]>()
  for (const plan of planned) {
    const list: unknown[] = []
    for (let index = 0; index < plan.count; index += 1) {
      list.push(generateRecord(plan.name, index))
    }
    rows.set(plan.name, list)
  }

  const ordered = [...planned].sort((left, right) => left.name.localeCompare(right.name))
  const db: Record<string, unknown> = {}
  for (const plan of ordered) {
    db[plan.name] = rows.get(plan.name) ?? []
  }

  const manifest = {
    generator: 'swagger-seed-codegen',
    seed: options.seed,
    count: options.count,
    openapi: document.openapi,
    title: document.info.title,
    version: document.info.version,
    source: discovered.source,
    collections: ordered.map((plan) => ({
      name: plan.name,
      schema: plan.schemaName,
      primaryKey: plan.primaryKey,
      count: plan.count,
    })),
  }

  return [
    { relativePath: 'db.json', contents: formatJson(db) },
    ...ordered.map((plan) => ({
      relativePath: `collections/${plan.name}.json`,
      contents: formatJson(rows.get(plan.name) ?? []),
    })),
    { relativePath: 'manifest.json', contents: formatJson(manifest) },
  ]
}

function planCollections(
  collections: SeedCollection[],
  document: OpenApiDocument,
  options: SeedGenerateOptions,
): PlannedCollection[] {
  const plans = collections.map((collection) => {
    const schema = flattenSchema(collection.schema, document, [])
    const count = resolveCount(collection, schema, options)
    const primaryKey = detectPrimaryKey(schema, collection.name)
    const primaryKeys =
      primaryKey === null
        ? []
        : Array.from({ length: count }, (_, index) =>
            primaryKeyValue(
              collection.name,
              primaryKey,
              schema.properties?.[primaryKey] ?? {},
              index,
              count,
              options.seed,
              document,
            ),
          )
    if (primaryKey !== null) {
      const seen = new Set(primaryKeys.map((value) => JSON.stringify(value)))
      if (seen.size !== primaryKeys.length) {
        throw new Error(
          `Collection "${collection.name}" primary key "${primaryKey}" values are not unique`,
        )
      }
    }
    return {
      name: collection.name,
      schemaName: collection.schemaName,
      schema,
      count,
      primaryKey,
      primaryKeys,
      source: collection.source,
    }
  })

  const matched = new Set<string>()
  for (const plan of plans) {
    if (options.counts[plan.name] !== undefined) {
      matched.add(plan.name)
    }
    if (options.counts[plan.schemaName] !== undefined) {
      matched.add(plan.schemaName)
    }
  }
  for (const key of Object.keys(options.counts)) {
    if (!matched.has(key)) {
      throw new Error(`counts.${key} does not match a collection name or a schema name`)
    }
  }

  return plans
}

function resolveCount(
  collection: SeedCollection,
  schema: JsonSchema,
  options: SeedGenerateOptions,
): number {
  const byName = options.counts[collection.name]
  const bySchema = options.counts[collection.schemaName]
  if (
    byName !== undefined &&
    bySchema !== undefined &&
    byName !== bySchema &&
    collection.name !== collection.schemaName
  ) {
    throw new Error(
      `counts.${collection.name} (${byName}) and counts.${collection.schemaName} (${bySchema}) disagree`,
    )
  }
  if (byName !== undefined) {
    return byName
  }
  if (bySchema !== undefined) {
    return bySchema
  }

  const extension = schema['x-seed-count']
  if (extension !== undefined) {
    if (!isCount(extension)) {
      throw new Error(
        `x-seed-count on ${collection.schemaName} must be an integer from ${minCount} to ${maxCount}`,
      )
    }
    return extension
  }
  return options.count
}

function isCount(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= minCount && value <= maxCount
  )
}
