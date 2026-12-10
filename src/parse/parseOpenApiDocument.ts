import type { JsonSchema } from '@/models/JsonSchema.js'
import type {
  OpenApiDocument,
  OpenApiOperation,
  OpenApiPathItem,
  OpenApiResponse,
} from '@/models/OpenApiDocument.js'
import { isRecord } from '@/parse/isRecord.js'

const operationMethods = [
  'get',
  'put',
  'post',
  'delete',
  'patch',
  'options',
  'head',
  'trace',
] as const

/**
 * Parses OpenAPI 3 or Swagger 2 JSON into one document model.
 * Swagger 2 `definitions` become `components.schemas`. A response `schema`
 * becomes `content.application/json.schema`.
 */
export function parseOpenApiDocument(rawJson: string): OpenApiDocument {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson) as unknown
  } catch {
    throw new Error('OpenAPI input is not valid JSON')
  }

  if (!isRecord(parsed)) {
    throw new Error('OpenAPI document must be a JSON object')
  }

  if (typeof parsed.openapi === 'string' && parsed.openapi !== '') {
    return parseOpenApi3(parsed)
  }

  if (parsed.swagger === '2.0') {
    return parseSwagger2(parsed)
  }

  throw new Error(
    'Document must be OpenAPI 3 JSON (string field "openapi") or Swagger 2 JSON ("swagger": "2.0"). YAML is not read.',
  )
}

function parseOpenApi3(doc: Record<string, unknown>): OpenApiDocument {
  const info = readInfo(doc)
  const components = isRecord(doc.components) ? doc.components : undefined
  return {
    openapi: doc.openapi as string,
    info,
    paths: isRecord(doc.paths) ? (doc.paths as OpenApiDocument['paths']) : undefined,
    components: components
      ? {
          schemas: isRecord(components.schemas)
            ? (components.schemas as Record<string, JsonSchema>)
            : undefined,
          responses: isRecord(components.responses)
            ? (components.responses as Record<string, OpenApiResponse>)
            : undefined,
        }
      : undefined,
  }
}

function parseSwagger2(doc: Record<string, unknown>): OpenApiDocument {
  const info = readInfo(doc)
  const schemas = isRecord(doc.definitions)
    ? (doc.definitions as Record<string, JsonSchema>)
    : undefined
  const responses = isRecord(doc.responses)
    ? (doc.responses as Record<string, OpenApiResponse>)
    : undefined

  return {
    openapi: '2.0',
    info,
    paths: isRecord(doc.paths) ? convertSwaggerPaths(doc.paths) : undefined,
    components: schemas || responses ? { schemas, responses } : undefined,
  }
}

function readInfo(doc: Record<string, unknown>): OpenApiDocument['info'] {
  if (!isRecord(doc.info)) {
    throw new Error('OpenAPI document is missing object field "info"')
  }
  if (typeof doc.info.title !== 'string' || typeof doc.info.version !== 'string') {
    throw new Error('OpenAPI info must include string "title" and "version"')
  }
  return { title: doc.info.title, version: doc.info.version }
}

function convertSwaggerPaths(paths: Record<string, unknown>): Record<string, OpenApiPathItem> {
  const converted: Record<string, OpenApiPathItem> = {}
  for (const [pathname, item] of Object.entries(paths)) {
    if (!isRecord(item)) {
      continue
    }
    if (typeof item.$ref === 'string') {
      converted[pathname] = { $ref: item.$ref }
      continue
    }
    const pathItem: OpenApiPathItem = {}
    for (const method of operationMethods) {
      const operation = item[method]
      if (!isRecord(operation)) {
        continue
      }
      pathItem[method] = convertSwaggerOperation(operation)
    }
    converted[pathname] = pathItem
  }
  return converted
}

function convertSwaggerOperation(operation: Record<string, unknown>): OpenApiOperation {
  return {
    operationId: typeof operation.operationId === 'string' ? operation.operationId : undefined,
    responses: isRecord(operation.responses)
      ? convertSwaggerResponses(operation.responses)
      : undefined,
  }
}

function convertSwaggerResponses(
  responses: Record<string, unknown>,
): Record<string, OpenApiResponse> {
  const converted: Record<string, OpenApiResponse> = {}
  for (const [status, response] of Object.entries(responses)) {
    if (!isRecord(response)) {
      continue
    }
    if (typeof response.$ref === 'string') {
      converted[status] = { $ref: response.$ref }
      continue
    }
    converted[status] = {
      description: typeof response.description === 'string' ? response.description : undefined,
      content:
        response.schema !== undefined
          ? { 'application/json': { schema: response.schema as JsonSchema } }
          : undefined,
    }
  }
  return converted
}
