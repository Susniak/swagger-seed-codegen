import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runGenerate } from '../src/cli/runGenerate.ts'
import { generateSeedFiles } from '../src/generate/generateSeedFiles.ts'
import { parseOpenApiDocument } from '../src/parse/parseOpenApiDocument.ts'

const specPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'petstore',
  'openapi.json',
)
const options = { seed: 1, count: 10, counts: {} }

describe('Swagger Petstore', () => {
  it('generates the documented collections and passes --check', async () => {
    const raw = await readFile(specPath, 'utf8')
    const document = parseOpenApiDocument(raw)
    const first = generateSeedFiles(document, options)
    const second = generateSeedFiles(document, options)
    assert.deepEqual(first, second)

    const db = JSON.parse(file(first, 'db.json')) as Record<string, Array<Record<string, unknown>>>
    assert.deepEqual(Object.keys(db), ['order', 'pets', 'user'])
    assert.equal(db.order?.length, 10)
    assert.equal(db.pets?.length, 10)
    assert.equal(db.user?.length, 10)

    const petIds = db.pets?.map((row) => row.id)
    assert.deepEqual(petIds, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert.deepEqual(
      db.order?.map((row) => row.id),
      petIds,
    )
    assert.deepEqual(
      db.user?.map((row) => row.id),
      petIds,
    )

    for (const order of db.order ?? []) {
      assert.deepEqual(Object.keys(order), [
        'id',
        'petId',
        'quantity',
        'shipDate',
        'status',
        'complete',
      ])
      assert.ok(petIds?.includes(order.petId))
      assert.equal(typeof order.quantity, 'number')
      assert.ok(Number(order.quantity) >= 1 && Number(order.quantity) <= 20)
      assert.ok(['placed', 'approved', 'delivered'].includes(String(order.status)))
      assert.match(String(order.shipDate), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
      assert.equal(typeof order.complete, 'boolean')
    }

    for (const pet of db.pets ?? []) {
      assert.deepEqual(Object.keys(pet), ['id', 'name', 'category', 'photoUrls', 'tags', 'status'])
      assert.ok(['available', 'pending', 'sold'].includes(String(pet.status)))
      const category = pet.category as Record<string, unknown>
      assert.equal(typeof category.id, 'number')
      assert.equal(typeof category.name, 'string')
      assert.ok(Array.isArray(pet.photoUrls))
      for (const url of pet.photoUrls as unknown[]) {
        assert.equal(typeof url, 'string')
      }
      assert.ok(Array.isArray(pet.tags))
      for (const tag of pet.tags as Array<Record<string, unknown>>) {
        assert.deepEqual(Object.keys(tag), ['id', 'name'])
      }
    }

    for (const user of db.user ?? []) {
      assert.deepEqual(Object.keys(user), [
        'id',
        'username',
        'firstName',
        'lastName',
        'email',
        'password',
        'phone',
        'userStatus',
      ])
      assert.match(String(user.email), /@/)
      assert.equal(typeof user.phone, 'string')
    }

    const manifest = JSON.parse(file(first, 'manifest.json')) as {
      generator: string
      seed: number
      count: number
      title: string
      source: string
      collections: Array<{ name: string }>
    }
    assert.equal(manifest.generator, 'swagger-seed-codegen')
    assert.equal(manifest.seed, 1)
    assert.equal(manifest.count, 10)
    assert.equal(manifest.title, 'Swagger Petstore - OpenAPI 3.0')
    assert.equal(manifest.source, 'paths')
    assert.deepEqual(
      manifest.collections.map((collection) => collection.name),
      ['order', 'pets', 'user'],
    )

    const outDir = await mkdtemp(path.join(os.tmpdir(), 'seed-petstore-'))
    try {
      const config = {
        input: specPath,
        outDir,
        seed: options.seed,
        count: options.count,
        counts: options.counts,
        serve: false,
        port: 3000,
        routes: {},
      }
      await runGenerate(config)
      await runGenerate(config, { check: true })
      const written = await readFile(path.join(outDir, 'db.json'), 'utf8')
      assert.equal(written, file(first, 'db.json'))
    } finally {
      await rm(outDir, { recursive: true, force: true })
    }
  })
})

function file(files: { relativePath: string; contents: string }[], relativePath: string): string {
  const match = files.find((entry) => entry.relativePath === relativePath)
  assert.ok(match, relativePath)
  return match.contents
}
