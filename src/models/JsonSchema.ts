/**
 * JSON Schema / OpenAPI schema subset the seed generator reads.
 * `x-seed-*` extensions override count, primary key, and value lists.
 */
export type JsonSchema = {
  $ref?: string
  type?: string | string[]
  enum?: unknown[]
  const?: unknown
  nullable?: boolean
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema | JsonSchema[]
  additionalProperties?: boolean | JsonSchema
  oneOf?: JsonSchema[]
  anyOf?: JsonSchema[]
  allOf?: JsonSchema[]
  description?: string
  format?: string
  pattern?: string
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  minimum?: number
  maximum?: number
  exclusiveMinimum?: boolean | number
  exclusiveMaximum?: boolean | number
  multipleOf?: number
  uniqueItems?: boolean
  example?: unknown
  default?: unknown
  discriminator?: {
    propertyName?: string
    mapping?: Record<string, string>
  }
  'x-seed-count'?: unknown
  'x-seed-primary-key'?: unknown
  'x-seed-values'?: unknown
}
