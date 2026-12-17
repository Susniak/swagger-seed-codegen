import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { loadGeneratorConfig } from '../src/config/loadGeneratorConfig.ts'

const fileName = 'swagger-seed-codegen.config.json'

describe('loadGeneratorConfig', () => {
  it('resolves paths from the config file and lets overrides win', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-config-'))
    const nested = path.join(root, 'nested')
    await mkdir(nested)
    await writeFile(
      path.join(root, fileName),
      JSON.stringify({
        input: './specs/openapi.json',
        outDir: 'src/seeds',
        seed: 4,
        count: 3,
        counts: { Pet: 8 },
      }),
    )
    await writeFile(path.join(nested, fileName), JSON.stringify({ input: './local.json' }))

    const fromFile = await loadGeneratorConfig({ cwd: root })
    assert.equal(fromFile.input, path.join(root, 'specs/openapi.json'))
    assert.equal(fromFile.outDir, path.join(root, 'src/seeds'))
    assert.equal(fromFile.seed, 4)
    assert.equal(fromFile.count, 3)
    assert.deepEqual(fromFile.counts, { Pet: 8 })
    assert.equal(fromFile.serve, false)
    assert.equal(fromFile.port, 3000)
    assert.deepEqual(fromFile.routes, {})

    const nearest = await loadGeneratorConfig({ cwd: nested })
    assert.equal(nearest.input, path.join(nested, 'local.json'))
    assert.equal(nearest.outDir, path.join(nested, 'generated'))
    assert.equal(nearest.seed, 1)
    assert.equal(nearest.count, 10)
    assert.deepEqual(nearest.counts, {})

    const overridden = await loadGeneratorConfig({
      cwd: nested,
      input: './override.json',
      outDir: 'out',
      seed: 0,
      count: 0,
      counts: { pets: 2 },
    })
    assert.equal(overridden.input, path.join(nested, 'override.json'))
    assert.equal(overridden.outDir, path.join(nested, 'out'))
    assert.equal(overridden.seed, 0)
    assert.equal(overridden.count, 0)
    assert.deepEqual(overridden.counts, { pets: 2 })

    const absolute = await loadGeneratorConfig({
      cwd: root,
      configPath: path.join(root, fileName),
      input: 'https://example.com/openapi.json',
      outDir: path.join(root, 'absolute-out'),
    })
    assert.equal(absolute.input, 'https://example.com/openapi.json')
    assert.equal(absolute.outDir, path.join(root, 'absolute-out'))
    assert.equal(absolute.seed, 4)

    const upperScheme = await loadGeneratorConfig({
      cwd: root,
      input: 'HTTP://example.com/openapi.json',
    })
    assert.equal(upperScheme.input, 'HTTP://example.com/openapi.json')
  })

  it('uses built-in defaults when no config file exists', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-config-none-'))
    const config = await loadGeneratorConfig({ cwd: root, input: 'openapi.json' })
    assert.equal(config.input, path.join(root, 'openapi.json'))
    assert.equal(config.outDir, path.join(root, 'generated'))
    assert.equal(config.seed, 1)
    assert.equal(config.count, 10)
    assert.equal(config.serve, false)
    assert.equal(config.port, 3000)
    assert.deepEqual(config.routes, {})
  })

  it('stops when input is missing, the file is missing, or the file is not strict', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-config-bad-'))
    await assert.rejects(() => loadGeneratorConfig({ cwd: root }), /Missing OpenAPI input/)
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: 'missing.json', input: 'openapi.json' }),
      /Config file not found/,
    )

    const filePath = path.join(root, fileName)
    await writeFile(filePath, '{')
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: filePath }),
      /not valid JSON/,
    )

    await writeFile(filePath, '[]')
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: filePath }),
      /JSON object/,
    )

    await writeFile(filePath, JSON.stringify({ input: './openapi.json', extra: true }))
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: filePath }),
      /unknown field/,
    )

    await writeFile(filePath, JSON.stringify({ input: './openapi.json', seed: -1 }))
    await assert.rejects(() => loadGeneratorConfig({ cwd: root, configPath: filePath }), /"seed"/)

    await writeFile(filePath, JSON.stringify({ input: './openapi.json', counts: { '': 1 } }))
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: filePath }),
      /empty key/,
    )

    await writeFile(filePath, JSON.stringify({ input: './openapi.json', serve: 'yes' }))
    await assert.rejects(() => loadGeneratorConfig({ cwd: root, configPath: filePath }), /"serve"/)

    await writeFile(filePath, JSON.stringify({ input: './openapi.json', port: 65536 }))
    await assert.rejects(() => loadGeneratorConfig({ cwd: root, configPath: filePath }), /"port"/)

    await writeFile(
      filePath,
      JSON.stringify({ input: './openapi.json', routes: { '/pets': '../secret.json' } }),
    )
    await assert.rejects(
      () => loadGeneratorConfig({ cwd: root, configPath: filePath }),
      /output directory/,
    )
  })

  it('reads the mock server fields and lets overrides replace them', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'seed-config-serve-'))
    const filePath = path.join(root, fileName)
    await writeFile(
      filePath,
      JSON.stringify({
        input: './openapi.json',
        serve: true,
        port: 4010,
        routes: { '/pets/': 'collections/pets.json', '/tags': 'collections/tags.json' },
      }),
    )

    const fromFile = await loadGeneratorConfig({ cwd: root, configPath: filePath })
    assert.equal(fromFile.serve, true)
    assert.equal(fromFile.port, 4010)
    assert.deepEqual(fromFile.routes, {
      '/pets': 'collections/pets.json',
      '/tags': 'collections/tags.json',
    })

    const overridden = await loadGeneratorConfig({
      cwd: root,
      configPath: filePath,
      serve: false,
      port: 0,
      routes: { '/only': 'collections/only.json' },
    })
    assert.equal(overridden.serve, false)
    assert.equal(overridden.port, 0)
    assert.deepEqual(overridden.routes, { '/only': 'collections/only.json' })
  })
})
