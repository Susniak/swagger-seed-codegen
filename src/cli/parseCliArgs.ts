import { CliHelpError } from '@/cli/cliHelp.js'
import {
  maxCount,
  maxPort,
  maxSeed,
  minCount,
  minPort,
  minSeed,
} from '@/config/defaultGeneratorConfig.js'
import type { GeneratorConfigOverrides } from '@/config/loadGeneratorConfig.js'

export type ParsedCliArgs = GeneratorConfigOverrides & {
  /** Compare the generated JSON with `outDir` and write nothing. */
  check: boolean
}

/**
 * Parses `--config`, `--input`, `--out`, `--seed`, `--count`, `--serve`, `--port`, and `--check`.
 * `--help` / `-h` throw `CliHelpError` so the CLI can print usage and exit 0.
 * Omitted flags stay unset so the config file and built-in defaults can apply.
 */
export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const overrides: ParsedCliArgs = { check: false }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === undefined) {
      continue
    }

    if (arg === '--help' || arg === '-h') {
      throw new CliHelpError()
    }

    if (arg === '--check') {
      overrides.check = true
      continue
    }

    if (arg === '--serve') {
      overrides.serve = true
      continue
    }

    if (
      arg === '--config' ||
      arg === '--input' ||
      arg === '--out' ||
      arg === '--seed' ||
      arg === '--count' ||
      arg === '--port'
    ) {
      const value = readOptionValue(arg, argv[i + 1])
      if (arg === '--config') {
        overrides.configPath = value
      } else if (arg === '--input') {
        overrides.input = value
      } else if (arg === '--out') {
        overrides.outDir = value
      } else if (arg === '--seed') {
        overrides.seed = readCliInteger(arg, value, minSeed, maxSeed)
      } else if (arg === '--count') {
        overrides.count = readCliInteger(arg, value, minCount, maxCount)
      } else {
        overrides.port = readCliInteger(arg, value, minPort, maxPort)
      }
      i += 1
      continue
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option "${arg}". Run swagger-seed-codegen --help.`)
    }

    throw new Error(
      `Unexpected argument "${arg}". Use --config, --input, --out, --seed, --count, --serve, --port, and --check. See swagger-seed-codegen --help.`,
    )
  }

  return overrides
}

function readOptionValue(flag: string, next: string | undefined): string {
  if (next === undefined || next.startsWith('-')) {
    throw new Error(`${flag} needs a value. Example: ${flag} ./openapi.json`)
  }
  return next
}

function readCliInteger(flag: string, value: string, min: number, max: number): number {
  if (!/^\d+$/.test(value)) {
    throw new Error(`${flag} must be an integer from ${min} to ${max}`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${flag} must be an integer from ${min} to ${max}`)
  }
  return parsed
}
