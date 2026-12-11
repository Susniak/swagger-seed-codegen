import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runGenerate } from '../src/cli/runGenerate.ts'
import { generateSeedFiles } from '../src/generate/generateSeedFiles.ts'
import type { GeneratedFile } from '../src/models/GeneratedFile.ts'
import type { OpenApiDocument } from '../src/models/OpenApiDocument.ts'
import { parseOpenApiDocument } from '../src/parse/parseOpenApiDocument.ts'

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const goldenOptions = { seed: 1, count: 2, counts: {} }

describe('golden seed bytes', () => {
  it('rewrites the OpenAPI 3 fixture identically on two runs', async () => {
    await assertGolden('openapi3')
  })

  it('rewrites the Swagger 2 fixture identically on two runs', async () => {
    await assertGolden('swagger2')
  })

  it('keeps integer primary keys when the seed changes', async () => {
    for (const name of ['openapi3', 'swagger2'] as const) {
      const document = await parseFixture(name)
      const first = readDb(generateSeedFiles(document, goldenOptions))
      const second = readDb(generateSeedFiles(document, { seed: 2, count: 2, counts: {} }))
      assert.notDeepEqual(first, second)
      for (const key of Object.keys(first)) {
        assert.deepEqual(
          first[key]?.map((row) => row.id),
          second[key]?.map((row) => row.id),
        )
      }
    }
  })

  it('keeps the other field values when a sibling property is added or removed', () => {
    const without = readDb(generateSeedFiles(petDocument(false), goldenOptions))
    const withNote = readDb(generateSeedFiles(petDocument(true), goldenOptions))

    assert.equal(without.pets?.length, 2)
    assert.equal(withNote.pets?.length, 2)
    for (let index = 0; index < 2; index += 1) {
      const earlier = without.pets?.[index]
      const later = withNote.pets?.[index]
      assert.equal(later?.id, earlier?.id)
      assert.equal(later?.name, earlier?.name)
      assert.equal(later?.status, earlier?.status)
      assert.equal(earlier?.note, undefined)
      assert.equal(typeof later?.note, 'string')
    }
  })
})

async function assertGolden(name: 'openapi3' | 'swagger2'): Promise<void> {
  const root = path.join(fixturesDir, name)
  const input = path.join(root, 'document.json')
  const document = parseOpenApiDocument(await readFile(input, 'utf8'))
  const first = generateSeedFiles(document, goldenOptions)
  const second = generateSeedFiles(document, goldenOptions)
  assert.deepEqual(first, second)

  const expected = await readTree(path.join(root, 'expected'))
  assert.deepEqual(first.map((file) => file.relativePath).sort(), [...expected.keys()].sort())
  for (const file of first) {
    assert.equal(file.contents, expected.get(file.relativePath), file.relativePath)
  }

  const left = await mkdtemp(path.join(os.tmpdir(), 'seed-golden-a-'))
  const right = await mkdtemp(path.join(os.tmpdir(), 'seed-golden-b-'))
  try {
    await runGenerate(config(input, left))
    await runGenerate(config(input, right))
    assert.deepEqual(await readTree(left), await readTree(right))
    assert.deepEqual(await readTree(left), expected)
  } finally {
    await rm(left, { recursive: true, force: true })
    await rm(right, { recursive: true, force: true })
  }
}

async function parseFixture(name: 'openapi3' | 'swagger2'): Promise<OpenApiDocument> {
  const raw = await readFile(path.join(fixturesDir, name, 'document.json'), 'utf8')
  return parseOpenApiDocument(raw)
}

function config(input: string, outDir: string) {
  return {
    input,
    outDir,
    seed: goldenOptions.seed,
    count: goldenOptions.count,
    counts: goldenOptions.counts,
    serve: false,
    port: 3000,
    routes: {},
  }
}

function petDocument(includeNote: boolean): OpenApiDocument {
  const properties: Record<string, { type: string; enum?: string[] }> = {
    id: { type: 'integer' },
    name: { type: 'string' },
    status: { type: 'string', enum: ['available', 'pending', 'sold'] },
  }
  if (includeNote) {
    return parseOpenApiDocument(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Sibling', version: '1' },
        paths: listPath(),
        components: {
          schemas: {
            Pet: {
              type: 'object',
              properties: {
                id: properties.id,
                note: { type: 'string' },
                name: properties.name,
                status: properties.status,
              },
            },
          },
        },
      }),
    )
  }
  return parseOpenApiDocument(
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Sibling', version: '1' },
      paths: listPath(),
      components: { schemas: { Pet: { type: 'object', properties } } },
    }),
  )
}

function listPath() {
  return {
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
  }
}

function readDb(files: GeneratedFile[]): Record<string, Array<Record<string, unknown>>> {
  const db = files.find((file) => file.relativePath === 'db.json')
  assert.ok(db)
  return JSON.parse(db.contents) as Record<string, Array<Record<string, unknown>>>
}

async function readTree(directory: string): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  await walk(directory, directory, files)
  return files
}

async function walk(directory: string, root: string, files: Map<string, string>): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      await walk(absolute, root, files)
      continue
    }
    const relative = path.relative(root, absolute).split(path.sep).join('/')
    files.set(relative, await readFile(absolute, 'utf8'))
  }
}
