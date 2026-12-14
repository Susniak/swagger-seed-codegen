import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { runGenerate } from '../src/cli/runGenerate.ts'
import { generateSeedFiles } from '../src/generate/generateSeedFiles.ts'
import { parseOpenApiDocument } from '../src/parse/parseOpenApiDocument.ts'
import { serveMocks, type MockServer } from '../src/serve/serveMocks.ts'

type Row = Record<string, unknown>

describe('contract rules', () => {
  it('keeps properties through eight nested levels and returns an empty object at level 9', () => {
    const document = parseOpenApiDocument(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Nest', version: '1' },
        paths: {
          '/nodes': {
            get: {
              responses: {
                '200': {
                  description: 'list',
                  content: {
                    'application/json': {
                      schema: { type: 'array', items: nestedObject(9) },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    )
    const db = readDb(generateSeedFiles(document, { seed: 1, count: 1, counts: {} }))
    let node = db.nodes?.[0]
    assert.equal(typeof node?.label, 'string')
    for (let level = 1; level <= 8; level += 1) {
      node = node?.next as Row
      assert.equal(typeof node?.label, 'string', `level ${level}`)
    }
    assert.deepEqual(node?.next, {})
  })

  it('names Person as persons', () => {
    const document = parseOpenApiDocument(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'People', version: '1' },
        components: {
          schemas: {
            Person: {
              type: 'object',
              properties: { id: { type: 'integer' }, name: { type: 'string' } },
            },
            Child: {
              type: 'object',
              properties: { id: { type: 'integer' }, name: { type: 'string' } },
            },
          },
        },
      }),
    )
    const db = readDb(generateSeedFiles(document, { seed: 1, count: 1, counts: {} }))
    assert.deepEqual(Object.keys(db), ['childs', 'persons'])
  })

  it('serves /pets when the document mounts the API at /api/v3', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-servers-'))
    const input = path.join(root, 'openapi.json')
    const outDir = path.join(root, 'seeds')
    let server: MockServer | undefined
    try {
      await writeFile(
        input,
        JSON.stringify({
          openapi: '3.0.3',
          info: { title: 'Shop', version: '1' },
          servers: [{ url: '/api/v3' }, { url: 'https://petstore3.swagger.io/api/v3' }],
          paths: {
            '/pets': {
              get: {
                responses: {
                  '200': {
                    description: 'list',
                    content: {
                      'application/json': {
                        schema: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/Pet' },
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
              Pet: {
                type: 'object',
                properties: { id: { type: 'integer' }, name: { type: 'string' } },
              },
            },
          },
        }),
      )
      await runGenerate({
        input,
        outDir,
        seed: 1,
        count: 1,
        counts: {},
        serve: false,
        port: 3000,
        routes: {},
      })
      server = await serveMocks(outDir, { port: 0 })

      const pets = await fetch(`${server.url}/pets`)
      assert.equal(pets.status, 200)
      const mounted = await fetch(`${server.url}/api/v3/pets`)
      assert.equal(mounted.status, 404)
    } finally {
      await server?.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('draws null on the pinned rows and keeps the collection row itself', () => {
    const db = readDb(generateSeedFiles(notesDocument(), { seed: 1, count: 64, counts: {} }))
    const notes = db.notes
    assert.ok(notes)
    assert.equal(notes.length, 64)
    for (const [index, note] of notes.entries()) {
      assert.equal(typeof note, 'object')
      assert.equal(note.id, index + 1)
      assert.equal(typeof note.plain, 'string')
      if (note.nickname !== null) {
        assert.equal(typeof note.nickname, 'string')
      }
      if (note.title !== null) {
        assert.equal(typeof note.title, 'string')
      }
    }
    assert.deepEqual(
      nullIndexes(notes, 'nickname'),
      [14, 16, 19, 25, 28, 29, 33, 36, 38, 42, 44, 52, 54],
    )
    assert.deepEqual(nullIndexes(notes, 'title'), [10, 13, 16, 19, 21, 27, 30, 33, 62])
  })

  it('lets keywords on the schema that contains allOf win, then discriminator, oneOf, and anyOf', () => {
    const db = readDb(generateSeedFiles(widgetDocument(false), { seed: 1, count: 2, counts: {} }))
    assert.deepEqual(Object.keys(db), ['widgets'])
    assert.deepEqual(db.widgets, [
      {
        name: 'parent',
        extra: 'from-branch',
        id: 1,
        code: 4,
        span: 6,
        pet: { meow: 'mew', kind: 'cat' },
        exclusive: 'from-oneOf',
        loose: 'from-anyOf-b',
        tags: ['item', 'item'],
      },
      {
        name: 'parent',
        extra: 'from-branch',
        id: 2,
        code: 4,
        span: 6,
        pet: { bark: 'woof', kind: 'dog' },
        exclusive: 'from-oneOf-b',
        loose: 'from-anyOf-b',
        tags: ['item', 'item'],
      },
    ])
  })

  it('ignores not, if, then, else, and prefixItems', () => {
    const plain = generateSeedFiles(widgetDocument(false), { seed: 1, count: 2, counts: {} })
    const ignored = generateSeedFiles(widgetDocument(true), { seed: 1, count: 2, counts: {} })
    assert.deepEqual(
      ignored.map((file) => [file.relativePath, file.contents]),
      plain.map((file) => [file.relativePath, file.contents]),
    )
  })
})

/** `levelsBelow` objects sit under this one. Level 9 under the row is the empty object. */
function nestedObject(levelsBelow: number): Record<string, unknown> {
  if (levelsBelow === 0) {
    return { type: 'object', properties: { label: { type: 'string' } } }
  }
  return {
    type: 'object',
    properties: {
      label: { type: 'string' },
      next: nestedObject(levelsBelow - 1),
    },
  }
}

function readDb(files: { relativePath: string; contents: string }[]): Record<string, Row[]> {
  const db = files.find((file) => file.relativePath === 'db.json')
  assert.ok(db)
  return JSON.parse(db.contents) as Record<string, Row[]>
}

function nullIndexes(rows: Row[], key: string): number[] {
  return rows.flatMap((row, index) => (row[key] === null ? [index] : []))
}

function notesDocument() {
  return parseOpenApiDocument(
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Notes', version: '1' },
      paths: {
        '/notes': {
          get: {
            responses: {
              '200': {
                description: 'list',
                content: {
                  'application/json': {
                    schema: { type: 'array', items: { $ref: '#/components/schemas/Note' } },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Note: {
            type: 'object',
            nullable: true,
            properties: {
              id: { type: 'integer' },
              nickname: { type: 'string', nullable: true },
              title: { type: ['string', 'null'] },
              plain: { type: 'string' },
            },
          },
        },
      },
    }),
  )
}

function widgetDocument(ignoredKeywords: boolean) {
  const name: Record<string, unknown> = { const: 'parent' }
  const tags: Record<string, unknown> = {
    type: 'array',
    minItems: 2,
    maxItems: 2,
    items: { const: 'item' },
  }
  if (ignoredKeywords) {
    name.not = { const: 'parent' }
    name.if = { const: 'parent' }
    name.then = { const: 'then' }
    name.else = { const: 'else' }
    tags.prefixItems = [{ const: 'prefix' }]
    tags.not = { const: 'item' }
    tags.if = { type: 'array' }
    tags.then = { maxItems: 0 }
    tags.else = { const: 'else' }
  }

  return parseOpenApiDocument(
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Choices', version: '1' },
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
          Widget: {
            allOf: [
              {
                type: 'string',
                properties: {
                  name: { const: 'branch-name' },
                  extra: { const: 'from-branch' },
                },
              },
            ],
            type: 'object',
            properties: {
              id: { type: 'integer' },
              name,
              code: {
                allOf: [{ type: 'string', const: 'branch', minimum: 1, maximum: 1 }],
                type: 'integer',
                const: 4,
                minimum: 9,
                maximum: 9,
              },
              span: {
                allOf: [{ type: 'string', minLength: 8 }],
                type: 'integer',
                minimum: 6,
                maximum: 6,
              },
              pet: {
                discriminator: {
                  propertyName: 'kind',
                  mapping: {
                    dog: '#/components/schemas/Dog',
                    cat: '#/components/schemas/Cat',
                  },
                },
                oneOf: [{ type: 'object', properties: { source: { const: 'oneOf' } } }],
                anyOf: [{ type: 'object', properties: { source: { const: 'anyOf' } } }],
              },
              exclusive: {
                oneOf: [{ const: 'from-oneOf' }, { const: 'from-oneOf-b' }],
                anyOf: [{ const: 'from-anyOf' }, { const: 'from-anyOf-b' }],
              },
              loose: {
                anyOf: [{ const: 'from-anyOf' }, { const: 'from-anyOf-b' }],
              },
              tags,
            },
          },
          Dog: { type: 'object', properties: { bark: { const: 'woof' } } },
          Cat: { type: 'object', properties: { meow: { const: 'mew' } } },
        },
      },
    }),
  )
}
