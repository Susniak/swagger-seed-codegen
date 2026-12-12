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
