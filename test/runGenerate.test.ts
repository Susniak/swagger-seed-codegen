import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { assertDirectoryIsSafeToReplace } from '../src/generate/assertSafeOutputDirectory.ts'
import { resolveInsideDirectory } from '../src/generate/resolveInsideDirectory.ts'
import { loadOpenApiSpec } from '../src/load/loadOpenApiSpec.ts'
import { runGenerate } from '../src/cli/runGenerate.ts'

const spec = {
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
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
        },
      },
    },
  },
}

describe('runGenerate', () => {
  it('writes the seed tree, checks it, and replaces leftovers except .gitkeep', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-run-'))
    const input = path.join(root, 'openapi.json')
    const outDir = path.join(root, 'seeds')
    try {
      await writeFile(input, JSON.stringify(spec))
      await runGenerate({
        input,
        outDir,
        seed: 1,
        count: 2,
        counts: {},
        serve: false,
        port: 3000,
        routes: {},
      })
      const db = JSON.parse(await readFile(path.join(outDir, 'db.json'), 'utf8')) as {
        notes: Array<{ id: number }>
      }
      assert.deepEqual(
        db.notes.map((note) => note.id),
        [1, 2],
      )
      await writeFile(path.join(outDir, '.gitkeep'), '')
      await writeFile(path.join(outDir, 'leftover.txt'), 'x')
      await runGenerate({
        input,
        outDir,
        seed: 1,
        count: 2,
        counts: {},
        serve: false,
        port: 3000,
        routes: {},
      })
      await assert.rejects(readFile(path.join(outDir, 'leftover.txt'), 'utf8'))
      assert.equal(await readFile(path.join(outDir, '.gitkeep'), 'utf8'), '')

      await runGenerate(
        { input, outDir, seed: 1, count: 2, counts: {}, serve: false, port: 3000, routes: {} },
        { check: true },
      )
      await writeFile(path.join(outDir, 'db.json'), '{}\n')
      await assert.rejects(
        () =>
          runGenerate(
            { input, outDir, seed: 1, count: 2, counts: {}, serve: false, port: 3000, routes: {} },
            { check: true },
          ),
        /changed db.json/,
      )
      assert.equal(await readFile(path.join(outDir, 'db.json'), 'utf8'), '{}\n')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('refuses to replace the working directory and rejects unsafe inputs', async () => {
    assert.throws(
      () => assertDirectoryIsSafeToReplace(process.cwd(), process.cwd(), os.homedir()),
      /working directory/,
    )
    assert.throws(() => resolveInsideDirectory(os.tmpdir(), '../outside'), /escapes the directory/)
    await assert.rejects(
      () => loadOpenApiSpec('file:///tmp/openapi.json'),
      /Unsupported OpenAPI input/,
    )
    await assert.rejects(
      () => loadOpenApiSpec('http://user:secret@example.com/openapi.json'),
      /credentials/,
    )
  })
})
