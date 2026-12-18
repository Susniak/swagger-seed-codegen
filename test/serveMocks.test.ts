import assert from 'node:assert/strict'
import { access, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { runGenerate } from '../src/cli/runGenerate.ts'
import { runCli } from '../src/index.ts'
import type { MockServer } from '../src/serve/serveMocks.ts'
import { serveMocks } from '../src/serve/serveMocks.ts'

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
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { id: { type: 'integer' }, title: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
}

describe('serveMocks', () => {
  it('serves each generated collection file and nothing else', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-serve-'))
    const input = path.join(root, 'openapi.json')
    const outDir = path.join(root, 'seeds')
    let server: MockServer | undefined
    try {
      await writeFile(input, JSON.stringify(spec))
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
      const file = await readFile(path.join(outDir, 'collections', 'notes.json'))
      server = await serveMocks(outDir, { port: 0 })
      assert.equal(server.url, `http://127.0.0.1:${server.port}`)

      const response = await fetch(`${server.url}/notes`)
      assert.equal(response.status, 200)
      assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
      assert.equal(response.headers.get('access-control-allow-origin'), '*')
      assert.equal(Buffer.compare(Buffer.from(await response.arrayBuffer()), file), 0)

      const trailing = await fetch(`${server.url}/notes/`)
      assert.equal(trailing.status, 200)

      const missing = await fetch(`${server.url}/notes/1`)
      assert.equal(missing.status, 404)
      assert.deepEqual(await missing.json(), { error: 'No mock for this route' })

      const denied = await fetch(`${server.url}/notes`, { method: 'POST' })
      assert.equal(denied.status, 405)

      const options = await fetch(`${server.url}/notes`, { method: 'OPTIONS' })
      assert.equal(options.status, 204)
    } finally {
      await server?.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('serves only the routes that were named', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-serve-routes-'))
    const outDir = path.join(root, 'seeds', 'collections')
    let server: MockServer | undefined
    try {
      await mkdir(outDir, { recursive: true })
      await writeFile(path.join(outDir, 'notes.json'), '[{"id":1}]\n')
      server = await serveMocks(path.join(root, 'seeds'), {
        port: 0,
        routes: { '/api/notes': 'collections/notes.json' },
      })

      const mapped = await fetch(`${server.url}/api/notes`)
      assert.equal(mapped.status, 200)
      assert.deepEqual(await mapped.json(), [{ id: 1 }])

      const automatic = await fetch(`${server.url}/notes`)
      assert.equal(automatic.status, 404)
    } finally {
      await server?.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('decodes a percent-encoded route and refuses a symlink that leaves the output directory', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-serve-escape-'))
    const outDir = path.join(root, 'seeds')
    let server: MockServer | undefined
    try {
      await mkdir(path.join(outDir, 'collections'), { recursive: true })
      await writeFile(path.join(outDir, 'collections', 'notes.json'), '[{"id":1}]\n')
      server = await serveMocks(outDir, {
        port: 0,
        routes: { '/%6Eotes': 'collections/notes.json' },
      })
      const decoded = await fetch(`${server.url}/notes`)
      assert.equal(decoded.status, 200)
      const encoded = await fetch(`${server.url}/%6Eotes`)
      assert.equal(encoded.status, 200)
      await server.close()
      server = undefined

      const outside = path.join(root, 'secret.json')
      await writeFile(outside, '{"secret":true}\n')
      await symlink(outside, path.join(outDir, 'collections', 'secret.json'))
      await assert.rejects(
        () => serveMocks(outDir, { port: 0, routes: { '/secret': 'collections/secret.json' } }),
        /output directory/,
      )
    } finally {
      await server?.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('stops before listening when a route leaves the output directory or no file exists', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-serve-bad-'))
    try {
      await assert.rejects(() => serveMocks(root, { port: 0 }), /No generated mocks found/)
      await assert.rejects(
        () => serveMocks(root, { port: 0, routes: { '/x': '../secret.json' } }),
        /output directory/,
      )

      const outDir = path.join(root, 'seeds')
      await mkdir(path.join(outDir, 'collections'), { recursive: true })
      await assert.rejects(
        () => serveMocks(outDir, { port: 0, routes: { '/notes': 'collections/notes.json' } }),
        /Mock file not found/,
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('runCli serve', () => {
  it('writes the files and serves them when --serve is set', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-cli-serve-'))
    const input = path.join(root, 'openapi.json')
    const outDir = path.join(root, 'seeds')
    let server: MockServer | undefined
    try {
      await writeFile(input, JSON.stringify(spec))
      server = await runCli([
        '--input',
        input,
        '--out',
        outDir,
        '--seed',
        '1',
        '--count',
        '1',
        '--serve',
        '--port',
        '0',
      ])
      assert.ok(server)
      const response = await fetch(`${server.url}/notes`)
      assert.equal(response.status, 200)
      const body = (await response.json()) as Array<{ id: number }>
      assert.equal(body.length, 1)
      assert.equal(body[0]?.id, 1)
    } finally {
      await server?.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('refuses to serve during --check and writes nothing', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-cli-serve-check-'))
    const input = path.join(root, 'openapi.json')
    const outDir = path.join(root, 'seeds')
    try {
      await writeFile(input, JSON.stringify(spec))
      await assert.rejects(
        () => runCli(['--input', input, '--out', outDir, '--check', '--serve']),
        /cannot be combined/,
      )
      await assert.rejects(access(outDir))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
