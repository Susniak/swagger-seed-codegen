import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { isCliEntryPoint, reportCliFailure, runCli } from '../src/index.ts'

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

describe('runCli', () => {
  it('prints help and reports a failure without exiting the process', async () => {
    const lines: string[] = []
    const originalLog = console.log
    const originalError = console.error
    const originalExit = process.exitCode
    console.log = (message?: unknown) => {
      lines.push(String(message))
    }
    console.error = (message?: unknown) => {
      lines.push(String(message))
    }
    try {
      await runCli(['--help'])
      const help = lines.join('\n')
      assert.match(help, /Usage:/)
      assert.match(help, /"serve", "port", and "routes"/)
      reportCliFailure(new Error('boom'))
      reportCliFailure('plain')
      assert.match(lines.join('\n'), /swagger-seed-codegen failed: boom/)
      assert.match(lines.join('\n'), /swagger-seed-codegen failed: plain/)
      assert.equal(process.exitCode, 1)
    } finally {
      console.log = originalLog
      console.error = originalError
      process.exitCode = originalExit
    }
  })

  it('writes seed JSON from absolute flags', async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), 'seed-cli-'))
    const input = path.join(parent, 'openapi.json')
    const outDir = path.join(parent, 'seeds')
    try {
      await writeFile(input, JSON.stringify(spec))
      await runCli(['--input', input, '--out', outDir, '--seed', '1', '--count', '1'])
      const db = JSON.parse(await readFile(path.join(outDir, 'db.json'), 'utf8')) as {
        notes: unknown[]
      }
      assert.equal(db.notes.length, 1)
      await runCli(['--input', input, '--out', outDir, '--seed', '1', '--count', '1', '--check'])
    } finally {
      await rm(parent, { recursive: true, force: true })
    }
  })

  it('recognizes this file as the process entry only when argv points at it', () => {
    const saved = process.argv.slice()
    process.argv = [saved[0] ?? 'node']
    try {
      assert.equal(isCliEntryPoint(), false)
    } finally {
      process.argv = saved
    }
    assert.equal(isCliEntryPoint('not-the-entry', import.meta.url), false)
    assert.equal(isCliEntryPoint(fileURLToPath(import.meta.url), import.meta.url), true)
  })
})
