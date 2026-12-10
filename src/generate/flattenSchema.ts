import type { JsonSchema } from '@/models/JsonSchema.js'
import type { OpenApiDocument } from '@/models/OpenApiDocument.js'
import { schemaRefName } from '@/generate/schemaRef.js'

const extensionKeys = ['x-seed-count', 'x-seed-primary-key', 'x-seed-values'] as const

/**
 * Follows local schema `$ref`s and merges `allOf` into one schema.
 * Nested property schemas stay as they are. A cycle becomes `{ type: 'object' }`.
 * Keywords on the schema that contains `allOf` win over the branches.
 */
export function flattenSchema(
  schema: JsonSchema,
  document: OpenApiDocument,
  stack: string[] = [],
): JsonSchema {
  if (typeof schema.$ref === 'string') {
    const name = schemaRefName(schema.$ref)
    if (name === undefined) {
      throw new Error(`Unsupported schema $ref: ${schema.$ref}`)
    }
    if (stack.includes(name)) {
      return { type: 'object' }
    }
    const target = document.components?.schemas?.[name]
    if (target === undefined) {
      throw new Error(`Unresolved $ref: ${schema.$ref}`)
    }
    return flattenSchema(target, document, [...stack, name])
  }

  if (schema.allOf === undefined || schema.allOf.length === 0) {
    return schema
  }

  const merged: JsonSchema = {}
  for (const part of schema.allOf) {
    mergeInto(merged, flattenSchema(part, document, stack))
  }
  const siblings: JsonSchema = { ...schema }
  delete siblings.allOf
  mergeInto(merged, siblings)
  return merged
}

function mergeInto(target: JsonSchema, source: JsonSchema): void {
  if (source.type !== undefined) {
    target.type = source.type
  }
  if (source.format !== undefined) {
    target.format = source.format
  }
  if (source.nullable !== undefined) {
    target.nullable = source.nullable
  }
  if (source.description !== undefined) {
    target.description = source.description
  }
  if (source.pattern !== undefined) {
    target.pattern = source.pattern
  }
  if (source.minLength !== undefined) {
    target.minLength = source.minLength
  }
  if (source.maxLength !== undefined) {
    target.maxLength = source.maxLength
  }
  if (source.minItems !== undefined) {
    target.minItems = source.minItems
  }
  if (source.maxItems !== undefined) {
    target.maxItems = source.maxItems
  }
  if (source.minimum !== undefined) {
    target.minimum = source.minimum
  }
  if (source.maximum !== undefined) {
    target.maximum = source.maximum
  }
  if (source.exclusiveMinimum !== undefined) {
    target.exclusiveMinimum = source.exclusiveMinimum
  }
  if (source.exclusiveMaximum !== undefined) {
    target.exclusiveMaximum = source.exclusiveMaximum
  }
  if (source.multipleOf !== undefined) {
    target.multipleOf = source.multipleOf
  }
  if (source.uniqueItems !== undefined) {
    target.uniqueItems = source.uniqueItems
  }
  if (source.const !== undefined) {
    target.const = source.const
  }
  if (source.enum !== undefined) {
    target.enum = source.enum
  }
  if (source.example !== undefined) {
    target.example = source.example
  }
  if (source.default !== undefined) {
    target.default = source.default
  }
  if (source.items !== undefined) {
    target.items = source.items
  }
  if (source.additionalProperties !== undefined) {
    target.additionalProperties = source.additionalProperties
  }
  if (source.oneOf !== undefined) {
    target.oneOf = source.oneOf
  }
  if (source.anyOf !== undefined) {
    target.anyOf = source.anyOf
  }
  if (source.discriminator !== undefined) {
    target.discriminator = source.discriminator
  }
  if (source.properties !== undefined) {
    target.properties = { ...target.properties, ...source.properties }
  }
  if (source.required !== undefined) {
    target.required = [...(target.required ?? []), ...source.required]
  }
  for (const key of extensionKeys) {
    if (source[key] !== undefined) {
      target[key] = source[key]
    }
  }
}
