import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { CliHelpError } from '../src/cli/cliHelp.ts'
import { parseCliArgs } from '../src/cli/parseCliArgs.ts'

describe('parseCliArgs', () => {
  it('reads flags and leaves omitted ones unset', () => {
    assert.deepEqual(parseCliArgs([]), { check: false })
    assert.deepEqual(
      parseCliArgs([
        '--config',
        'swagger-seed-codegen.config.json',
        '--input',
        './openapi.json',
        '--out',
        'src/seeds',
        '--seed',
        '0',
        '--count',
        '25',
        '--serve',
        '--port',
        '0',
        '--check',
      ]),
      {
        check: true,
        configPath: 'swagger-seed-codegen.config.json',
        input: './openapi.json',
        outDir: 'src/seeds',
        seed: 0,
        count: 25,
        serve: true,
        port: 0,
      },
    )
  })

  it('rejects unknown flags, bare paths, missing values, and bad integers', () => {
    assert.throws(() => parseCliArgs(['--help']), CliHelpError)
    assert.throws(() => parseCliArgs(['--nope']), /Unknown option/)
    assert.throws(() => parseCliArgs(['openapi.json']), /Unexpected argument/)
    assert.throws(() => parseCliArgs(['--seed']), /needs a value/)
    assert.throws(() => parseCliArgs(['--port']), /needs a value/)
    assert.throws(() => parseCliArgs(['--count', '1.5']), /integer/)
    assert.throws(() => parseCliArgs(['--seed', '4294967296']), /integer/)
    assert.throws(() => parseCliArgs(['--port', '65536']), /integer/)
  })
})
