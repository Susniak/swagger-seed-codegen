import { access, readFile } from 'node:fs/promises'
import path from 'node:path'

import {
  defaultGeneratorConfig,
  defaultServerPort,
  maxCount,
  maxPort,
  maxSeed,
  minCount,
  minPort,
  minSeed,
} from '@/config/defaultGeneratorConfig.js'
import type { GeneratorConfig } from '@/models/GeneratorConfig.js'
import { parseMockRoutes } from '@/serve/loadMockRoutes.js'

export const generatorConfigFileName = 'swagger-seed-codegen.config.json'

const configKeys = new Set([
  'input',
  'outDir',
  'seed',
  'count',
  'counts',
  'serve',
  'port',
  'routes',
])

export type GeneratorConfigOverrides = {
  /** Directory the search starts from. Defaults to `process.cwd()`. */
  cwd?: string
  /** Explicit config file. Skips the parent-directory search. */
  configPath?: string
  /** Wins over the config file and the built-in default. */
  input?: string
  /** Wins over the config file and the built-in default. */
  outDir?: string
  /** Wins over the config file and the built-in default. */
  seed?: number
  /** Wins over the config file and the built-in default. */
  count?: number
  /** Replaces the config file map. Does not merge key by key. */
  counts?: Record<string, number>
  /** Wins over the config file. Default false. */
  serve?: boolean
  /** Wins over the config file. Default 3000. */
  port?: number
  /** Replaces the config file map. Does not merge key by key. */
  routes?: Record<string, string>
}

type ConfigFileValues = {
  input?: string
  outDir?: string
  seed?: number
  count?: number
  counts?: Record<string, number>
  serve?: boolean
  port?: number
  routes?: Record<string, string>
}

/**
 * Resolves generator settings from overrides, then
 * `swagger-seed-codegen.config.json`, then the built-in defaults.
 * Relative paths in the file are resolved from the file's directory.
 * Relative override paths are resolved from `cwd`.
 * `seed` `0`, `count` `0`, `port` `0`, and `serve` `false` count as set.
 */
export async function loadGeneratorConfig(
  overrides: GeneratorConfigOverrides = {},
): Promise<GeneratorConfig> {
  const cwd = path.resolve(overrides.cwd ?? process.cwd())
  const configFile = await resolveConfigFile(cwd, overrides.configPath)
  const fromFile = configFile === undefined ? {} : await readConfigFile(configFile)
  const configBaseDir = configFile === undefined ? cwd : path.dirname(configFile)

  const input = firstDefined(overrides.input, fromFile.input)
  if (input === undefined) {
    throw new Error(
      'Missing OpenAPI input. Set "input" in swagger-seed-codegen.config.json or pass --input.',
    )
  }
  const outDir = firstDefined(overrides.outDir, fromFile.outDir, defaultGeneratorConfig.outDir)
  if (outDir === undefined) {
    throw new Error('Missing output directory. Set "outDir" or pass --out.')
  }
  const inputBaseDir = overrides.input !== undefined ? cwd : configBaseDir
  const outBaseDir = overrides.outDir !== undefined ? cwd : configBaseDir

  return {
    input: resolveLocation(input, inputBaseDir),
    outDir: resolveLocation(outDir, outBaseDir),
    seed: firstDefinedNumber(overrides.seed, fromFile.seed, defaultGeneratorConfig.seed),
    count: firstDefinedNumber(overrides.count, fromFile.count, defaultGeneratorConfig.count),
    counts: overrides.counts ?? fromFile.counts ?? {},
    serve: firstDefinedBoolean(overrides.serve, fromFile.serve, false),
    port: firstDefinedNumber(overrides.port, fromFile.port, defaultServerPort),
    routes:
      overrides.routes !== undefined
        ? parseMockRoutes(overrides.routes, 'routes')
        : (fromFile.routes ?? {}),
  }
}

async function resolveConfigFile(
  cwd: string,
  configPath: string | undefined,
): Promise<string | undefined> {
  if (configPath !== undefined) {
    const absolute = path.resolve(cwd, configPath)
    try {
      await access(absolute)
    } catch {
      throw new Error(`Config file not found: ${absolute}`)
    }
    return absolute
  }

  return await findConfigFile(cwd)
}

async function findConfigFile(startDir: string): Promise<string | undefined> {
  let dir = path.resolve(startDir)
  const root = path.parse(dir).root

  while (true) {
    const candidate = path.join(dir, generatorConfigFileName)
    try {
      await access(candidate)
      return candidate
    } catch {
      if (dir === root) {
        return undefined
      }
      const parent = path.dirname(dir)
      if (parent === dir) {
        return undefined
      }
      dir = parent
    }
  }
}

async function readConfigFile(filePath: string): Promise<ConfigFileValues> {
  const rawText = await readFile(filePath, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText) as unknown
  } catch {
    throw new Error(`${filePath} is not valid JSON`)
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      `${filePath} must be a JSON object with "input", "outDir", "seed", "count", "counts", "serve", "port", and "routes"`,
    )
  }

  const record = parsed as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!configKeys.has(key)) {
      throw new Error(
        `${filePath} has unknown field "${key}". Use "input", "outDir", "seed", "count", "counts", "serve", "port", and "routes" only.`,
      )
    }
  }

  return {
    input: readConfigString(record.input, 'input', filePath),
    outDir: readConfigString(record.outDir, 'outDir', filePath),
    seed: readConfigInteger(record.seed, 'seed', filePath, minSeed, maxSeed),
    count: readConfigInteger(record.count, 'count', filePath, minCount, maxCount),
    counts: readConfigCounts(record.counts, filePath),
    serve: readConfigBoolean(record.serve, 'serve', filePath),
    port: readConfigInteger(record.port, 'port', filePath, minPort, maxPort),
    routes:
      record.routes === undefined
        ? undefined
        : parseMockRoutes(record.routes, `${filePath} field "routes"`),
  }
}

function readConfigString(value: unknown, key: string, filePath: string): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${filePath} field "${key}" must be a non-empty string`)
  }
  return value
}

function readConfigInteger(
  value: unknown,
  key: string,
  filePath: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined) {
    return undefined
  }
  if (!isBoundedInteger(value, min, max)) {
    throw new Error(`${filePath} field "${key}" must be an integer from ${min} to ${max}`)
  }
  return value
}

function readConfigBoolean(value: unknown, key: string, filePath: string): boolean | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw new Error(`${filePath} field "${key}" must be true or false`)
  }
  return value
}

function readConfigCounts(value: unknown, filePath: string): Record<string, number> | undefined {
  if (value === undefined) {
    return undefined
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${filePath} field "counts" must be an object of collection or schema names`)
  }
  const counts: Record<string, number> = {}
  for (const [key, count] of Object.entries(value)) {
    if (key.trim() === '') {
      throw new Error(`${filePath} field "counts" has an empty key`)
    }
    if (!isBoundedInteger(count, minCount, maxCount)) {
      throw new Error(
        `${filePath} field "counts.${key}" must be an integer from ${minCount} to ${maxCount}`,
      )
    }
    counts[key] = count
  }
  return counts
}

function isBoundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function firstDefined(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (value !== undefined) {
      return value
    }
  }
  return undefined
}

function firstDefinedNumber(...values: Array<number | undefined>): number {
  for (const value of values) {
    if (value !== undefined) {
      return value
    }
  }
  return defaultGeneratorConfig.count
}

function firstDefinedBoolean(...values: Array<boolean | undefined>): boolean {
  for (const value of values) {
    if (value !== undefined) {
      return value
    }
  }
  return false
}

function resolveLocation(value: string, baseDir: string): string {
  if (value.startsWith('http://') || value.startsWith('https://') || path.isAbsolute(value)) {
    return value
  }
  return path.resolve(baseDir, value)
}
