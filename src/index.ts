#!/usr/bin/env node
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { CliHelpError, cliHelpText } from '@/cli/cliHelp.js'
import { parseCliArgs } from '@/cli/parseCliArgs.js'
import { runGenerate } from '@/cli/runGenerate.js'
import { loadGeneratorConfig } from '@/config/loadGeneratorConfig.js'
import { serveMocks, type MockServer } from '@/serve/serveMocks.js'

export async function runCli(argv: string[]): Promise<MockServer | undefined> {
  try {
    const args = parseCliArgs(argv)
    const config = await loadGeneratorConfig(args)
    if (args.check && config.serve) {
      throw new Error(
        '--check cannot be combined with the mock server. Remove --serve or set "serve" to false.',
      )
    }
    await runGenerate(config, { check: args.check })
    if (!config.serve) {
      return undefined
    }
    return await serveMocks(config.outDir, { port: config.port, routes: config.routes })
  } catch (error) {
    if (error instanceof CliHelpError) {
      console.log(cliHelpText)
      return undefined
    }
    throw error
  }
}

export function reportCliFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`swagger-seed-codegen failed: ${message}`)
  process.exitCode = 1
}

export function isCliEntryPoint(entry = process.argv[1], moduleUrl = import.meta.url): boolean {
  if (entry === undefined) {
    return false
  }
  return moduleUrl === pathToFileURL(path.resolve(entry)).href
}

if (isCliEntryPoint()) {
  runCli(process.argv.slice(2)).catch(reportCliFailure)
}
