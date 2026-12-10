import type { JsonSchema } from '@/models/JsonSchema.js'

/**
 * OpenAPI 3 document, or a Swagger 2 document already normalized into this shape.
 * Swagger `definitions` live in `components.schemas`. Response `schema` fields
 * live under `content.application/json`.
 */
export type OpenApiDocument = {
  openapi: string
  info: {
    title: string
    version: string
  }
  paths?: Record<string, OpenApiPathItem>
  components?: {
    schemas?: Record<string, JsonSchema>
    responses?: Record<string, OpenApiResponse>
  }
}

export type OpenApiPathItem = {
  /** Path-item `$ref` is rejected. A silent skip would drop every operation on that path. */
  $ref?: string
  get?: OpenApiOperation
  put?: OpenApiOperation
  post?: OpenApiOperation
  delete?: OpenApiOperation
  patch?: OpenApiOperation
  options?: OpenApiOperation
  head?: OpenApiOperation
  trace?: OpenApiOperation
}

export type OpenApiOperation = {
  operationId?: string
  responses?: Record<string, OpenApiResponse>
}

export type OpenApiResponse = {
  $ref?: string
  description?: string
  content?: Record<string, OpenApiMediaType>
}

export type OpenApiMediaType = {
  schema?: JsonSchema
}
