import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { generateSeedFiles } from '../src/generate/generateSeedFiles.ts'
import { parseOpenApiDocument } from '../src/parse/parseOpenApiDocument.ts'

type Row = Record<string, unknown>

const shop = {
  openapi: '3.0.3',
  info: { title: 'Shop', version: '1.0.0' },
  paths: {
    '/pets': {
      get: {
        responses: {
          '200': {
            description: 'list',
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } },
              },
            },
          },
        },
      },
    },
    '/pets/{id}': {
      get: {
        responses: {
          '200': {
            description: 'one',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Pet' } },
            },
          },
        },
      },
    },
    '/categories': {
      get: {
        responses: {
          '200': {
            description: 'wrapped list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Category' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/pet/findByStatus': {
      get: {
        responses: {
          '200': {
            description: 'same pets, not a new table',
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } },
              },
            },
          },
        },
      },
    },
    '/pets/{id}/photos': {
      post: {
        responses: {
          '200': {
            description: 'action result',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/UploadResult' } },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        required: ['id', 'name', 'categoryId'],
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          status: { type: 'string', enum: ['available', 'pending', 'sold'] },
          categoryId: { type: 'integer' },
          category: { $ref: '#/components/schemas/Category' },
          tag: { $ref: '#/components/schemas/Tag' },
          email: { type: 'string', format: 'email', nullable: true },
          createdAt: { type: 'string' },
          photoUrls: { type: 'array', items: { type: 'string', format: 'uri' } },
          score: { type: 'integer', minimum: 5, maximum: 5 },
          price: { type: 'number', minimum: 0, maximum: 50, multipleOf: 10 },
        },
      },
      Category: {
        type: 'object',
        'x-seed-count': 4,
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          parentId: { type: 'integer' },
        },
      },
      Tag: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
        },
      },
      UploadResult: {
        type: 'object',
        properties: {
          code: { type: 'integer' },
          message: { type: 'string' },
        },
      },
      UpdatePet: {
        type: 'object',
        properties: { name: { type: 'string' } },
      },
    },
  },
}

describe('generateSeedFiles', () => {
  it('builds linked collections and ignores request-only and action schemas', () => {
    const document = parseOpenApiDocument(JSON.stringify(shop))
    const first = generateSeedFiles(document, { seed: 1, count: 2, counts: {} })
    const second = generateSeedFiles(document, { seed: 1, count: 2, counts: {} })
    assert.deepEqual(first, second)

    const different = generateSeedFiles(document, { seed: 2, count: 2, counts: {} })
    assert.notEqual(file(first, 'db.json'), file(different, 'db.json'))

    const db = readDb(first)
    assert.deepEqual(Object.keys(db), ['categories', 'pets'])
    assert.equal(db.categories.length, 4)
    assert.equal(db.pets.length, 2)

    const categoryIds = db.categories.map((row) => row.id)
    assert.deepEqual(categoryIds, [1, 2, 3, 4])
    for (const category of db.categories) {
      assert.equal(typeof category.name, 'string')
      assert.notEqual(category.parentId, category.id)
      assert.ok(categoryIds.includes(category.parentId))
    }

    assert.deepEqual(
      db.pets.map((row) => row.id),
      [1, 2],
    )
    for (const pet of db.pets) {
      assert.equal(typeof pet.name, 'string')
      assert.ok(['available', 'pending', 'sold'].includes(String(pet.status)))
      assert.ok(categoryIds.includes(pet.categoryId))
      assert.equal(pet.score, 5)
      assert.equal(Number(pet.price) % 10, 0)
      assert.match(String(pet.createdAt), /^\d{4}-\d{2}-\d{2}T/)
      assert.ok(pet.email === null || String(pet.email).endsWith('@example.com'))
      assert.ok(Array.isArray(pet.photoUrls))
      for (const url of pet.photoUrls as unknown[]) {
        assert.match(String(url), /^https:\/\/example.com\//)
      }
      const tag = pet.tag as Row
      assert.equal(typeof tag.name, 'string')
      assert.equal(typeof tag.id, 'number')
      const embedded = pet.category as Row
      assert.ok(
        db.categories.some((category) => JSON.stringify(category) === JSON.stringify(embedded)),
      )
    }

    const manifest = JSON.parse(file(first, 'manifest.json')) as {
      generator: string
      seed: number
      count: number
      source: string
      collections: Array<{ name: string; schema: string; primaryKey: string | null; count: number }>
    }
    assert.equal(manifest.generator, 'swagger-seed-codegen')
    assert.equal(manifest.seed, 1)
    assert.equal(manifest.count, 2)
    assert.equal(manifest.source, 'paths')
    assert.deepEqual(
      manifest.collections.map((collection) => collection.name),
      ['categories', 'pets'],
    )
    assert.equal(file(first, 'collections/pets.json'), `${JSON.stringify(db.pets, null, 2)}\n`)
  })

  it('lets counts override x-seed-count and rejects an unknown key', () => {
    const document = parseOpenApiDocument(JSON.stringify(shop))
    const files = generateSeedFiles(document, { seed: 1, count: 2, counts: { Pet: 1 } })
    const db = readDb(files)
    assert.equal(db.pets.length, 1)
    assert.equal(db.categories.length, 4)

    assert.throws(
      () => generateSeedFiles(document, { seed: 1, count: 2, counts: { pets: 1, Pet: 2 } }),
      /disagree/,
    )
    assert.throws(
      () => generateSeedFiles(document, { seed: 1, count: 2, counts: { missing: 1 } }),
      /does not match/,
    )
  })

  it('falls back to object schemas when no path returns a collection', () => {
    const document = parseOpenApiDocument(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Models', version: '1' },
        paths: {
          '/ping': { get: { responses: { '204': { description: 'empty' } } } },
        },
        components: {
          schemas: {
            Pet: {
              type: 'object',
              properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } },
            },
            PetStatus: { type: 'string', enum: ['available', 'sold'] },
          },
        },
      }),
    )
    const files = generateSeedFiles(document, { seed: 3, count: 2, counts: {} })
    const db = readDb(files)
    assert.deepEqual(Object.keys(db), ['pets'])
    assert.match(
      String(db.pets[0]?.id),
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    assert.notEqual(db.pets[0]?.id, db.pets[1]?.id)
    const manifest = JSON.parse(file(files, 'manifest.json')) as { source: string }
    assert.equal(manifest.source, 'schemas')
  })

  it('reads a Swagger 2 document and stops on an empty one', () => {
    const swagger = parseOpenApiDocument(
      JSON.stringify({
        swagger: '2.0',
        info: { title: 'Store', version: '1' },
        paths: {
          '/orders': {
            get: {
              responses: {
                '200': {
                  description: 'list',
                  schema: { type: 'array', items: { $ref: '#/definitions/Order' } },
                },
              },
            },
          },
        },
        definitions: {
          Order: {
            type: 'object',
            properties: {
              id: { type: 'integer', minimum: 10 },
              total: { type: 'number' },
            },
          },
        },
      }),
    )
    const db = readDb(generateSeedFiles(swagger, { seed: 1, count: 2, counts: {} }))
    assert.deepEqual(
      db.orders.map((row) => row.id),
      [10, 11],
    )
    assert.equal(typeof db.orders[0]?.total, 'number')

    assert.throws(
      () =>
        generateSeedFiles(
          parseOpenApiDocument(
            JSON.stringify({ openapi: '3.0.3', info: { title: 'Empty', version: '1' } }),
          ),
          { seed: 1, count: 1, counts: {} },
        ),
      /No database collections/,
    )
  })

  it('finishes when a row embeds its own schema', () => {
    const document = parseOpenApiDocument(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'People', version: '1' },
        paths: {
          '/persons': {
            get: {
              responses: {
                '200': {
                  description: 'list',
                  content: {
                    'application/json': {
                      schema: { type: 'array', items: { $ref: '#/components/schemas/Person' } },
                    },
                  },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            Person: {
              type: 'object',
              properties: {
                id: { type: 'integer' },
                friend: { $ref: '#/components/schemas/Person' },
              },
            },
          },
        },
      }),
    )
    const db = readDb(generateSeedFiles(document, { seed: 1, count: 2, counts: {} }))
    assert.equal(db.persons.length, 2)
    const friend = db.persons[0]?.friend as Row
    assert.equal(typeof friend.id, 'number')
  })

  it('rejects a path item $ref and a primary key that cannot fit', () => {
    assert.throws(
      () =>
        generateSeedFiles(
          parseOpenApiDocument(
            JSON.stringify({
              openapi: '3.0.3',
              info: { title: 'Ref', version: '1' },
              paths: { '/pets': { $ref: './pets.json' } },
            }),
          ),
          { seed: 1, count: 1, counts: {} },
        ),
      /Unsupported path \$ref/,
    )

    assert.throws(
      () =>
        generateSeedFiles(
          parseOpenApiDocument(
            JSON.stringify({
              openapi: '3.0.3',
              info: { title: 'Tight', version: '1' },
              paths: {
                '/widgets': {
                  get: {
                    responses: {
                      '200': {
                        description: 'list',
                        content: {
                          'application/json': {
                            schema: {
                              type: 'array',
                              items: { $ref: '#/components/schemas/Widget' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
              components: {
                schemas: {
                  Widget: {
                    type: 'object',
                    properties: {
                      id: { type: 'integer', minimum: 1, maximum: 1 },
                      name: { type: 'string' },
                    },
                  },
                },
              },
            }),
          ),
          { seed: 1, count: 2, counts: {} },
        ),
      /exceeds maximum/,
    )
  })

  it('keeps the tighter numeric bound and treats exclusive false as inclusive', () => {
    const db = readDb(
      generateSeedFiles(
        parseOpenApiDocument(
          JSON.stringify(
            widgetSpec({
              id: { type: 'integer', minimum: 10, exclusiveMinimum: 1 },
              score: { type: 'integer', exclusiveMinimum: 5.2, maximum: 6 },
              cap: { type: 'integer', minimum: 5, exclusiveMaximum: 5.2 },
              price: { type: 'number', minimum: 0, maximum: 0, exclusiveMinimum: false },
              total: { type: 'number', minimum: 5, maximum: 5, exclusiveMinimum: 1 },
              age: { type: 'integer', exclusiveMinimum: false },
              label: { $ref: '#/components/schemas/A%7E0B' },
              group: { $ref: '#/components/schemas/A%7E1B' },
            }),
          ),
        ),
        { seed: 1, count: 1, counts: {} },
      ),
    )
    const row = db.widgets?.[0]
    assert.equal(row?.id, 10)
    assert.equal(row?.score, 6)
    assert.equal(row?.cap, 5)
    assert.equal(row?.price, 0)
    assert.equal(row?.total, 5)
    assert.equal(row?.label, 'tilde')
    assert.equal(row?.group, 'slash')
    const age = row?.age
    assert.equal(typeof age, 'number')
    assert.ok(typeof age === 'number' && age >= 18 && age <= 80)
  })

  it('starts an integer primary key just above an exclusive minimum', () => {
    const db = readDb(
      generateSeedFiles(
        parseOpenApiDocument(
          JSON.stringify(
            widgetSpec({
              id: { type: 'integer', minimum: 10, exclusiveMinimum: true },
            }),
          ),
        ),
        { seed: 1, count: 2, counts: {} },
      ),
    )
    assert.deepEqual(
      db.widgets.map((row) => row.id),
      [11, 12],
    )
  })
})

function widgetSpec(properties: Record<string, unknown>): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: { title: 'Bounds', version: '1' },
    paths: {
      '/widgets': {
        get: {
          responses: {
            '200': {
              description: 'list',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Widget' } },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Widget: { type: 'object', properties },
        'A~B': { type: 'string', const: 'tilde' },
        'A/B': { type: 'string', const: 'slash' },
      },
    },
  }
}

function file(files: { relativePath: string; contents: string }[], relativePath: string): string {
  const match = files.find((entry) => entry.relativePath === relativePath)
  assert.ok(match, relativePath)
  return match.contents
}

function readDb(files: { relativePath: string; contents: string }[]): Record<string, Row[]> {
  return JSON.parse(file(files, 'db.json')) as Record<string, Row[]>
}
