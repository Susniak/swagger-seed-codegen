import { createRandom, hashSeed, type Random } from '@/generate/createRandom.js'
import { flattenSchema } from '@/generate/flattenSchema.js'
import { foreignKeyStem, singularize } from '@/generate/names.js'
import { schemaRefName } from '@/generate/schemaRef.js'
import type { JsonSchema } from '@/models/JsonSchema.js'
import type { OpenApiDocument } from '@/models/OpenApiDocument.js'
import type { SeedSource } from '@/models/SeedCollection.js'

const maxArrayItems = 30
const adjectives = ['amber', 'bright', 'calm', 'dusty', 'eager', 'gentle', 'quiet', 'silver']
const nouns = ['birch', 'harbor', 'meadow', 'pebble', 'river', 'sparrow', 'willow', 'cedar']
const firstNames = ['Agnes', 'Bartosz', 'Clara', 'Diego', 'Elena', 'Farid', 'Gina', 'Hugo']
const lastNames = ['Nowak', 'Berg', 'Costa', 'Diallo', 'Evans', 'Farouk', 'Gomez', 'Hansen']
const cities = ['Krakow', 'Lisbon', 'Oslo', 'Quito', 'Riga', 'Sofia', 'Tunis', 'Utrecht']
const countries = [
  'Poland',
  'Portugal',
  'Norway',
  'Ecuador',
  'Latvia',
  'Bulgaria',
  'Tunisia',
  'Netherlands',
]
const streets = ['Maple St', 'Oak Ave', 'Pine Rd', 'Cedar Ln']
const dayMs = 86_400_000
const firstDay = Date.UTC(2020, 0, 1)
const daySpan = Math.floor((Date.UTC(2030, 11, 31) - firstDay) / dayMs)

export type PlannedCollection = {
  name: string
  schemaName: string
  schema: JsonSchema
  count: number
  primaryKey: string | null
  primaryKeys: unknown[]
  source: SeedSource
}

export type GenerateContext = {
  seed: number
  pointer: string
  document: OpenApiDocument
  collections: PlannedCollection[]
  bySchema: Map<string, PlannedCollection>
  depth: number
  stack: string[]
  /** True only while generating the collection row itself, not a nested value. */
  atRecordRoot: boolean
  /** True for direct properties of the collection row. */
  recordForeignKeys: boolean
  primaryKeyName?: string
  primaryKeyValue?: unknown
  ownerCollection?: string
  ownerIndex?: number
  embedRow: (collectionName: string, index: number) => unknown
}

/**
 * One JSON value for `schema`. The draw depends on `ctx.seed` and `ctx.pointer`,
 * so adding a sibling field does not reshuffle this one.
 */
export function generateValue(schema: JsonSchema, ctx: GenerateContext): unknown {
  if (typeof schema.$ref === 'string') {
    return generateRef(schema.$ref, ctx)
  }

  if (schema.allOf !== undefined && schema.allOf.length > 0) {
    return generateValue(flattenSchema(schema, ctx.document, ctx.stack), ctx)
  }

  const random = createRandom(hashSeed(ctx.seed, ctx.pointer))

  if (schema.const !== undefined) {
    return structuredClone(schema.const)
  }

  const seeded = readSeedValues(schema, ctx.pointer)
  if (seeded !== undefined) {
    return structuredClone(random.pick(seeded))
  }

  if (allowsNull(schema) && !ctx.atRecordRoot && random.int(0, 7) === 0) {
    return null
  }

  if (schema.enum !== undefined && schema.enum.length > 0) {
    return structuredClone(random.pick(schema.enum))
  }

  if (
    schema.discriminator?.propertyName !== undefined &&
    schema.discriminator.mapping !== undefined
  ) {
    return generateDiscriminated(schema, ctx, random)
  }

  if (schema.oneOf !== undefined && schema.oneOf.length > 0) {
    const index = random.int(0, schema.oneOf.length - 1)
    const branch = schema.oneOf[index]
    if (branch === undefined) {
      throw new Error(`${ctx.pointer} oneOf index ${index} is missing`)
    }
    return generateValue(branch, childContext(ctx, `${ctx.pointer}.oneOf${index}`))
  }

  if (schema.anyOf !== undefined && schema.anyOf.length > 0) {
    const index = random.int(0, schema.anyOf.length - 1)
    const branch = schema.anyOf[index]
    if (branch === undefined) {
      throw new Error(`${ctx.pointer} anyOf index ${index} is missing`)
    }
    return generateValue(branch, childContext(ctx, `${ctx.pointer}.anyOf${index}`))
  }

  const types = schemaTypes(schema)
  if (types.includes('object') || schema.properties !== undefined) {
    return generateObject(schema, ctx)
  }
  if (types.includes('array') || schema.items !== undefined) {
    return generateArray(schema, ctx, random)
  }
  if (
    types.includes('boolean') &&
    !types.includes('string') &&
    !types.includes('integer') &&
    !types.includes('number')
  ) {
    return random.int(0, 1) === 1
  }
  if (types.includes('integer')) {
    return generateInteger(schema, ctx, random)
  }
  if (types.includes('number')) {
    return generateNumber(schema, ctx, random)
  }
  if (types.includes('string') || schema.format !== undefined) {
    return generateString(schema, ctx, random)
  }
  if (types.length === 1 && types[0] === 'null') {
    return null
  }
  if (schema.example !== undefined) {
    return structuredClone(schema.example)
  }
  if (schema.default !== undefined) {
    return structuredClone(schema.default)
  }
  return generateString(schema, ctx, random)
}

/** Property used as the row id, or `null` when the object has no identity field. */
export function detectPrimaryKey(schema: JsonSchema, collectionName: string): string | null {
  const properties = schema.properties ?? {}
  const extension = schema['x-seed-primary-key']
  if (extension !== undefined) {
    if (typeof extension !== 'string' || extension.trim() === '') {
      throw new Error(
        `Collection "${collectionName}" x-seed-primary-key must be a non-empty string`,
      )
    }
    if (properties[extension] === undefined) {
      throw new Error(
        `Collection "${collectionName}" x-seed-primary-key "${extension}" is not a property`,
      )
    }
    return extension
  }

  for (const name of ['id', '_id', 'uuid']) {
    if (properties[name] !== undefined) {
      return name
    }
  }

  const camel = `${singularize(collectionName)}Id`
  const match = Object.keys(properties).find((name) => name.toLowerCase() === camel.toLowerCase())
  return match ?? null
}

/** Stable unique value for row `index`. Integers start at `minimum` or 1. */
export function primaryKeyValue(
  collectionName: string,
  propertyName: string,
  property: JsonSchema,
  index: number,
  count: number,
  seed: number,
  document: OpenApiDocument,
): unknown {
  const flat = flattenSchema(property, document, [])
  const where = `Collection "${collectionName}" primary key "${propertyName}"`
  if (flat.const !== undefined) {
    if (count > 1) {
      throw new Error(`${where} is const, so count must be 1`)
    }
    return structuredClone(flat.const)
  }
  if (flat.enum !== undefined && flat.enum.length > 0) {
    if (flat.enum.length < count) {
      throw new Error(
        `${where} has ${flat.enum.length} enum values, which is fewer than count ${count}`,
      )
    }
    return structuredClone(flat.enum[index])
  }

  const types = schemaTypes(flat)
  if (types.includes('integer') || (types.includes('number') && flat.format !== 'uuid')) {
    const { min, max } = integerBounds(flat)
    const start = min ?? 1
    const value = start + index
    if (max !== undefined && value > max) {
      throw new Error(`${where} exceeds maximum ${max} at row ${index + 1}`)
    }
    return value
  }

  if (flat.format === 'uuid') {
    return uuidFrom(createRandom(hashSeed(seed, `${collectionName}[${index}].${propertyName}`)))
  }

  if (types.includes('string') || types.length === 0) {
    return fitLength(
      `${singularize(collectionName)}-${index + 1}`,
      flat,
      `${collectionName}.${propertyName}`,
    )
  }

  throw new Error(`${where} has an unsupported type`)
}

function generateRef(ref: string, ctx: GenerateContext): unknown {
  const name = schemaRefName(ref)
  if (name === undefined) {
    throw new Error(`Unsupported schema $ref: ${ref}`)
  }

  const collection = ctx.bySchema.get(name)
  if (collection !== undefined && !ctx.atRecordRoot) {
    if (collection.count === 0) {
      return generateValue(flattenSchema({ $ref: ref }, ctx.document, ctx.stack), {
        ...ctx,
        atRecordRoot: false,
      })
    }
    const random = createRandom(hashSeed(ctx.seed, ctx.pointer))
    const exclude = collection.name === ctx.ownerCollection ? ctx.ownerIndex : undefined
    return ctx.embedRow(collection.name, pickIndex(collection.count, random, exclude))
  }

  if (ctx.stack.includes(name)) {
    return {}
  }
  const target = ctx.document.components?.schemas?.[name]
  if (target === undefined) {
    throw new Error(`Unresolved $ref: ${ref}`)
  }
  return generateValue(target, { ...ctx, stack: [...ctx.stack, name] })
}

function generateDiscriminated(schema: JsonSchema, ctx: GenerateContext, random: Random): unknown {
  const propertyName = schema.discriminator?.propertyName
  const mapping = schema.discriminator?.mapping
  if (propertyName === undefined || mapping === undefined) {
    throw new Error(`${ctx.pointer} discriminator is missing propertyName or mapping`)
  }
  const keys = Object.keys(mapping).sort((left, right) => left.localeCompare(right))
  if (keys.length === 0) {
    throw new Error(`${ctx.pointer} discriminator mapping is empty`)
  }
  const key = random.pick(keys)
  const raw = mapping[key]
  if (raw === undefined) {
    throw new Error(`${ctx.pointer} discriminator key "${key}" has no schema`)
  }
  const ref = raw.startsWith('#') ? raw : `#/components/schemas/${raw}`
  const branch = generateValue({ $ref: ref }, childContext(ctx, `${ctx.pointer}.${key}`))
  if (branch === null || typeof branch !== 'object' || Array.isArray(branch)) {
    throw new Error(`${ctx.pointer} discriminator branch ${ref} did not produce an object`)
  }
  return { ...branch, [propertyName]: key }
}

function generateObject(schema: JsonSchema, ctx: GenerateContext): Record<string, unknown> {
  if (ctx.depth > 8) {
    return {}
  }
  const properties = schema.properties ?? {}
  const names = Object.keys(properties)
  if (names.length === 0) {
    return generateMap(schema, ctx)
  }

  const result: Record<string, unknown> = {}
  for (const name of names) {
    const property = properties[name]
    if (property === undefined) {
      continue
    }
    const pointer = `${ctx.pointer}.${name}`
    if (ctx.atRecordRoot && ctx.primaryKeyName === name && ctx.primaryKeyValue !== undefined) {
      result[name] = ctx.primaryKeyValue
      continue
    }
    const child = childContext(ctx, pointer)
    child.recordForeignKeys = ctx.atRecordRoot
    const foreignKey = foreignKeyValue(name, property, child)
    if (foreignKey !== undefined) {
      result[name] = foreignKey
      continue
    }
    result[name] = generateValue(property, child)
  }
  return result
}

function generateMap(schema: JsonSchema, ctx: GenerateContext): Record<string, unknown> {
  const extra = schema.additionalProperties
  if (extra === undefined || extra === false) {
    return {}
  }
  const valueSchema: JsonSchema = extra === true ? { type: 'string' } : extra
  const random = createRandom(hashSeed(ctx.seed, ctx.pointer))
  const length = random.int(1, 2)
  const result: Record<string, unknown> = {}
  for (let index = 0; index < length; index += 1) {
    const key = `key${index + 1}`
    result[key] = generateValue(valueSchema, childContext(ctx, `${ctx.pointer}.${key}`))
  }
  return result
}

function generateArray(schema: JsonSchema, ctx: GenerateContext, random: Random): unknown[] {
  if (Array.isArray(schema.items)) {
    return schema.items.map((item, index) =>
      generateValue(item, childContext(ctx, `${ctx.pointer}[${index}]`)),
    )
  }

  const min = schema.minItems ?? 1
  const declaredMax = schema.maxItems ?? Math.max(min, 3)
  if (min > declaredMax) {
    throw new Error(`${ctx.pointer} has minItems ${min} greater than maxItems ${declaredMax}`)
  }
  if (min > maxArrayItems) {
    throw new Error(`${ctx.pointer} minItems ${min} is above the seed cap of ${maxArrayItems}`)
  }
  const max = Math.min(declaredMax, maxArrayItems)
  const length = random.int(min, max)
  const itemSchema = schema.items ?? {}
  const values: unknown[] = []
  const seen = new Set<string>()
  let attempts = 0
  while (values.length < length) {
    attempts += 1
    if (schema.uniqueItems === true && attempts > length * 8) {
      throw new Error(`${ctx.pointer} could not satisfy uniqueItems`)
    }
    const slot = schema.uniqueItems === true ? attempts : values.length
    const value = generateValue(itemSchema, childContext(ctx, `${ctx.pointer}[${slot}]`))
    if (schema.uniqueItems === true) {
      const encoded = JSON.stringify(value)
      if (seen.has(encoded)) {
        continue
      }
      seen.add(encoded)
    }
    values.push(value)
  }
  return values
}

function generateInteger(schema: JsonSchema, ctx: GenerateContext, random: Random): number {
  const bounds = integerBounds(schema)
  let min = bounds.min
  let max = bounds.max
  if (
    min === undefined &&
    max === undefined &&
    schema.exclusiveMinimum !== true &&
    typeof schema.exclusiveMinimum !== 'number' &&
    schema.exclusiveMaximum !== true &&
    typeof schema.exclusiveMaximum !== 'number'
  ) {
    const leaf = pointerLeaf(ctx.pointer)
    if (leaf === 'age') {
      min = 18
      max = 80
    } else if (leaf === 'quantity' || leaf === 'qty' || leaf === 'count') {
      min = 1
      max = 20
    }
  }
  if (min === undefined) {
    min = 0
  }
  if (max === undefined) {
    max = min + 1000
  }
  if (min > max) {
    throw new Error(`${ctx.pointer} has minimum greater than maximum`)
  }
  if (schema.multipleOf !== undefined) {
    return randomOnGrid(random, min, max, schema.multipleOf, ctx.pointer)
  }
  return random.int(min, max)
}

function generateNumber(schema: JsonSchema, ctx: GenerateContext, random: Random): number {
  if (schema.multipleOf !== undefined && !(schema.multipleOf > 0)) {
    throw new Error(`${ctx.pointer} multipleOf must be greater than 0`)
  }
  const step = schema.multipleOf ?? 0.01
  const bounds = numberBounds(schema)
  let min = bounds.min
  let max = bounds.max
  const leaf = pointerLeaf(ctx.pointer).toLowerCase()
  if (
    min === undefined &&
    max === undefined &&
    (leaf === 'price' || leaf === 'amount' || leaf === 'cost' || leaf === 'total')
  ) {
    min = 1
    max = 200
  }
  if (min === undefined) {
    min = 0
  }
  if (max === undefined) {
    max = min + 1000
  }
  if (bounds.minExclusive) {
    min += step
  }
  if (bounds.maxExclusive) {
    max -= step
  }
  if (min > max) {
    throw new Error(`${ctx.pointer} has minimum greater than maximum`)
  }
  if (schema.multipleOf !== undefined) {
    return randomOnGrid(random, min, max, schema.multipleOf, ctx.pointer)
  }
  return Number((min + random.next() * (max - min)).toFixed(2))
}

function generateString(schema: JsonSchema, ctx: GenerateContext, random: Random): string {
  if (typeof schema.pattern === 'string' && typeof schema.example === 'string') {
    return fitLength(schema.example, schema, ctx.pointer)
  }
  if (schema.format !== undefined) {
    const formatted = formatString(schema.format, random)
    if (formatted !== undefined) {
      return fitLength(formatted, schema, ctx.pointer)
    }
  }
  const hinted = hintString(pointerLeaf(ctx.pointer), random)
  if (hinted !== undefined) {
    return fitLength(hinted, schema, ctx.pointer)
  }

  const min = schema.minLength ?? 4
  const preferredMax = schema.maxLength ?? Math.max(min, 12)
  if (schema.maxLength !== undefined && min > schema.maxLength) {
    throw new Error(`${ctx.pointer} has minLength greater than maxLength`)
  }
  const max = Math.min(preferredMax, Math.max(min, 24))
  const length = random.int(min, Math.max(min, max))
  let text = ''
  while (text.length < length) {
    if (text.length > 0) {
      text += ' '
    }
    text += random.pick(nouns)
  }
  return fitLength(text.slice(0, length), schema, ctx.pointer)
}

function foreignKeyValue(
  name: string,
  property: JsonSchema,
  ctx: GenerateContext,
): unknown | undefined {
  let flat: JsonSchema
  try {
    flat = flattenSchema(property, ctx.document, [])
  } catch {
    return undefined
  }
  if (isComposite(flat)) {
    return undefined
  }

  const target = findForeignCollection(name, ctx)
  if (target === undefined || target.count === 0 || target.primaryKey === null) {
    return undefined
  }
  const sample = target.primaryKeys[0]
  if (coerceForeignKey(flat, sample) === undefined) {
    return undefined
  }

  const random = createRandom(hashSeed(ctx.seed, ctx.pointer))
  const exclude = target.name === ctx.ownerCollection ? ctx.ownerIndex : undefined
  const index = pickIndex(target.count, random, exclude)
  return coerceForeignKey(flat, target.primaryKeys[index])
}

function findForeignCollection(name: string, ctx: GenerateContext): PlannedCollection | undefined {
  const stem = foreignKeyStem(name)
  if (stem !== undefined) {
    const match = ctx.collections.find((collection) => collectionMatchesStem(collection, stem))
    if (match !== undefined) {
      return match
    }
  }
  if (
    ctx.recordForeignKeys &&
    (name === 'parentId' || name === 'parent_id') &&
    ctx.ownerCollection !== undefined
  ) {
    return ctx.collections.find((collection) => collection.name === ctx.ownerCollection)
  }
  return undefined
}

function collectionMatchesStem(collection: PlannedCollection, stem: string): boolean {
  const needle = stem.toLowerCase().replaceAll('_', '')
  const schema = collection.schemaName.toLowerCase().replaceAll('_', '')
  const singular = singularize(collection.name).replaceAll('_', '')
  return schema === needle || singular === needle
}

function coerceForeignKey(schema: JsonSchema, value: unknown): unknown | undefined {
  const types = schemaTypes(schema)
  if (
    typeof value === 'number' &&
    (types.length === 0 || types.includes('integer') || types.includes('number'))
  ) {
    return value
  }
  if (typeof value === 'string' && (types.length === 0 || types.includes('string'))) {
    return value
  }
  if (typeof value === 'number' && types.includes('string')) {
    return String(value)
  }
  return undefined
}

function isComposite(schema: JsonSchema): boolean {
  if (schema.properties !== undefined || schema.items !== undefined) {
    return true
  }
  const types = schemaTypes(schema)
  return types.includes('object') || types.includes('array')
}

function childContext(ctx: GenerateContext, pointer: string): GenerateContext {
  return {
    ...ctx,
    pointer,
    depth: ctx.depth + 1,
    atRecordRoot: false,
    recordForeignKeys: false,
    primaryKeyName: undefined,
    primaryKeyValue: undefined,
  }
}

function pickIndex(count: number, random: Random, exclude: number | undefined): number {
  if (count <= 1 || exclude === undefined || exclude < 0 || exclude >= count) {
    return random.int(0, Math.max(count - 1, 0))
  }
  const pool: number[] = []
  for (let index = 0; index < count; index += 1) {
    if (index !== exclude) {
      pool.push(index)
    }
  }
  return random.pick(pool)
}

function readSeedValues(schema: JsonSchema, pointer: string): unknown[] | undefined {
  const value = schema['x-seed-values']
  if (value === undefined) {
    return undefined
  }
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${pointer} x-seed-values must be a non-empty array`)
  }
  return value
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

function allowsNull(schema: JsonSchema): boolean {
  return schema.nullable === true || schemaTypes(schema).includes('null')
}

function integerBounds(schema: JsonSchema): { min?: number; max?: number } {
  let min = typeof schema.minimum === 'number' ? Math.ceil(schema.minimum) : undefined
  let max = typeof schema.maximum === 'number' ? Math.floor(schema.maximum) : undefined
  if (schema.exclusiveMinimum === true && min !== undefined && min === schema.minimum) {
    min += 1
  }
  if (schema.exclusiveMaximum === true && max !== undefined && max === schema.maximum) {
    max -= 1
  }
  if (typeof schema.exclusiveMinimum === 'number') {
    const exclusive = Math.floor(schema.exclusiveMinimum) + 1
    min = min === undefined ? exclusive : Math.max(min, exclusive)
  }
  if (typeof schema.exclusiveMaximum === 'number') {
    const exclusive = Math.ceil(schema.exclusiveMaximum) - 1
    max = max === undefined ? exclusive : Math.min(max, exclusive)
  }
  return { min, max }
}

function numberBounds(schema: JsonSchema): {
  min?: number
  max?: number
  minExclusive: boolean
  maxExclusive: boolean
} {
  let min = typeof schema.minimum === 'number' ? schema.minimum : undefined
  let max = typeof schema.maximum === 'number' ? schema.maximum : undefined
  let minExclusive = schema.exclusiveMinimum === true
  let maxExclusive = schema.exclusiveMaximum === true
  if (typeof schema.exclusiveMinimum === 'number') {
    if (min === undefined || schema.exclusiveMinimum >= min) {
      min = schema.exclusiveMinimum
      minExclusive = true
    }
  }
  if (typeof schema.exclusiveMaximum === 'number') {
    if (max === undefined || schema.exclusiveMaximum <= max) {
      max = schema.exclusiveMaximum
      maxExclusive = true
    }
  }
  return { min, max, minExclusive, maxExclusive }
}

function randomOnGrid(
  random: Random,
  min: number,
  max: number,
  step: number,
  pointer: string,
): number {
  if (!(step > 0)) {
    throw new Error(`${pointer} multipleOf must be greater than 0`)
  }
  const start = Math.ceil((min - 1e-9) / step) * step
  const end = Math.floor((max + 1e-9) / step) * step
  if (start > end + 1e-9) {
    throw new Error(`${pointer} has no multiple of ${step} between ${min} and ${max}`)
  }
  const steps = Math.round((end - start) / step)
  const picked = start + random.int(0, steps) * step
  return Number(picked.toFixed(Math.min(decimalPlaces(step) + 1, 8)))
}

function decimalPlaces(step: number): number {
  const text = step.toString()
  const scientific = /e-(\d+)$/.exec(text)
  if (scientific?.[1] !== undefined) {
    return Number(scientific[1])
  }
  const dot = text.indexOf('.')
  return dot === -1 ? 0 : text.length - dot - 1
}

function fitLength(value: string, schema: JsonSchema, pointer: string): string {
  const min = schema.minLength ?? 0
  const max = schema.maxLength
  if (max !== undefined && min > max) {
    throw new Error(`${pointer} has minLength ${min} greater than maxLength ${max}`)
  }
  let text = value
  if (max !== undefined && text.length > max) {
    text = text.slice(0, max)
  }
  if (text.length < min) {
    text = text.padEnd(min, '0')
  }
  if (max !== undefined && text.length > max) {
    throw new Error(`${pointer} cannot satisfy minLength ${min} and maxLength ${max}`)
  }
  return text
}

function formatString(format: string, random: Random): string | undefined {
  if (format === 'uuid') {
    return uuidFrom(random)
  }
  if (format === 'email' || format === 'idn-email') {
    return `user${random.int(1000, 9999)}@example.com`
  }
  if (format === 'date-time') {
    return randomDate(random).toISOString()
  }
  if (format === 'date') {
    return randomDate(random).toISOString().slice(0, 10)
  }
  if (format === 'uri' || format === 'url' || format === 'uri-reference') {
    return `https://example.com/${random.pick(nouns)}`
  }
  if (format === 'hostname') {
    return `host-${random.int(1, 999)}.example.com`
  }
  if (format === 'ipv4') {
    return `10.${random.int(0, 255)}.${random.int(0, 255)}.${random.int(1, 254)}`
  }
  if (format === 'ipv6') {
    const group = () => random.int(0, 65535).toString(16)
    return `2001:db8:${group()}:${group()}::${group()}`
  }
  if (format === 'byte' || format === 'binary') {
    return Buffer.from(Array.from({ length: 8 }, () => random.int(0, 255))).toString('base64')
  }
  if (format === 'password') {
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    return Array.from(
      { length: 12 },
      () => alphabet[random.int(0, alphabet.length - 1)] ?? 'a',
    ).join('')
  }
  return undefined
}

function hintString(leaf: string, random: Random): string | undefined {
  const key = leaf.toLowerCase()
  if (key === 'email' || key.endsWith('email')) {
    return `user${random.int(1000, 9999)}@example.com`
  }
  if (key === 'firstname' || key === 'givenname') {
    return random.pick(firstNames)
  }
  if (key === 'lastname' || key === 'familyname' || key === 'surname') {
    return random.pick(lastNames)
  }
  if (key === 'username' || key === 'login') {
    return `${random.pick(nouns)}${random.int(1, 99)}`
  }
  if (key === 'name' || key === 'title' || key === 'label') {
    return `${capitalize(random.pick(adjectives))} ${capitalize(random.pick(nouns))}`
  }
  if (
    key === 'description' ||
    key === 'summary' ||
    key === 'bio' ||
    key === 'comment' ||
    key === 'notes' ||
    key === 'note'
  ) {
    const words = Array.from({ length: random.int(3, 6) }, () => random.pick(nouns))
    return `${capitalize(words[0] ?? 'note')} ${words.slice(1).join(' ')}.`
  }
  if (key === 'phone' || key === 'phonenumber' || key === 'telephone') {
    return `+1-555-${String(random.int(0, 9999)).padStart(4, '0')}`
  }
  if (key === 'city') {
    return random.pick(cities)
  }
  if (key === 'country') {
    return random.pick(countries)
  }
  if (key === 'address' || key === 'street' || key === 'streetaddress') {
    return `${random.int(1, 200)} ${random.pick(streets)}`
  }
  if (key === 'postalcode' || key === 'zip' || key === 'zipcode') {
    return String(random.int(10000, 99999))
  }
  if (
    key === 'url' ||
    key === 'uri' ||
    key === 'website' ||
    key === 'href' ||
    key === 'avatar' ||
    key === 'image' ||
    key === 'photo'
  ) {
    return `https://example.com/${random.pick(nouns)}`
  }
  if (key === 'status' || key === 'state') {
    return random.pick(['active', 'pending', 'archived'])
  }
  if (key === 'color' || key === 'colour') {
    const channel = () => random.int(0, 255).toString(16).padStart(2, '0')
    return `#${channel()}${channel()}${channel()}`
  }
  if (/At$/.test(leaf) && leaf.length > 2) {
    return randomDate(random).toISOString()
  }
  if (/Date$/.test(leaf) && leaf !== 'Date') {
    return randomDate(random).toISOString().slice(0, 10)
  }
  return undefined
}

function uuidFrom(random: Random): string {
  const bytes = Array.from({ length: 16 }, () => random.int(0, 255))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function randomDate(random: Random): Date {
  const day = random.int(0, daySpan)
  const hours = random.int(0, 23)
  const minutes = random.int(0, 59)
  const seconds = random.int(0, 59)
  return new Date(firstDay + day * dayMs + ((hours * 60 + minutes) * 60 + seconds) * 1000)
}

function pointerLeaf(pointer: string): string {
  const match = /([A-Za-z_][A-Za-z0-9_-]*)(?:\[\d+\])?$/.exec(pointer)
  return match?.[1] ?? ''
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
