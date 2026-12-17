import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import { isSafeCollectionName } from '@/generate/names.js'
import { isInsideDirectory, resolveInsideDirectory } from '@/generate/resolveInsideDirectory.js'
import { isRecord } from '@/parse/isRecord.js'
import { assertMockFile, normalizeMockRoute } from '@/serve/mockRoute.js'

/**
 * Route path to an absolute JSON file inside `outDir`.
 * A non-empty `routes` map replaces the collection map.
 * An omitted or empty map serves each collection at `GET /<name>`.
 */
export async function loadMockRoutes(
  outDir: string,
  routes: Record<string, string> | undefined,
): Promise<Map<string, string>> {
  const root = await resolveOutputRoot(outDir)
  if (routes !== undefined && Object.keys(routes).length > 0) {
    return await bindRoutes(root, routes)
  }
  return await discoverCollectionRoutes(root)
}

/**
 * Validates a route map from the config file or from `loadGeneratorConfig`.
 * Empty means "use the collection files". File existence is not checked here.
 */
export function parseMockRoutes(value: unknown, label: string): Record<string, string> {
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object of paths to JSON files`)
  }

  const entries: Array<[string, string]> = []
  for (const key of Object.keys(value)) {
    const route = normalizeMockRoute(key)
    entries.push([route, assertMockFile(value[key], route)])
  }
  entries.sort((left, right) => left[0].localeCompare(right[0]))

  const routes: Record<string, string> = {}
  for (const [route, file] of entries) {
    if (Object.prototype.hasOwnProperty.call(routes, route)) {
      throw new Error(`Duplicate mock route "${route}"`)
    }
    routes[route] = file
  }
  return routes
}

async function discoverCollectionRoutes(root: string): Promise<Map<string, string>> {
  const manifestPath = path.join(root, 'manifest.json')
  let names: string[]
  try {
    const raw = await readFile(manifestPath, 'utf8')
    names = collectionNamesFromManifest(raw, manifestPath)
  } catch (error) {
    if (!isEnoent(error)) {
      throw error
    }
    names = await collectionNamesFromDirectory(root)
    if (names.length === 0) {
      throw new Error(`No generated mocks found in ${root}`)
    }
  }

  const routes: Record<string, string> = {}
  for (const name of names) {
    if (!isSafeCollectionName(name)) {
      throw new Error(`Collection name cannot be served: ${name}`)
    }
    const route = `/${name}`
    if (Object.prototype.hasOwnProperty.call(routes, route)) {
      throw new Error(`Duplicate mock route "${route}"`)
    }
    routes[route] = `collections/${name}.json`
  }
  return await bindRoutes(root, routes)
}

function collectionNamesFromManifest(raw: string, filePath: string): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error(`${filePath} is not valid JSON`)
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.collections)) {
    throw new Error(`${filePath} has no collections to serve`)
  }
  if (parsed.collections.length === 0) {
    throw new Error(`${filePath} has no collections to serve`)
  }

  return parsed.collections.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name.trim() === '') {
      throw new Error(`${filePath} collections[${index}] has no name`)
    }
    return entry.name
  })
}

async function collectionNamesFromDirectory(root: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(path.join(root, 'collections'), { withFileTypes: true })
  } catch (error) {
    if (isEnoent(error)) {
      return []
    }
    throw error
  }

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name.slice(0, -'.json'.length))
    .filter((name) => isSafeCollectionName(name))
    .sort((left, right) => left.localeCompare(right))
}

async function bindRoutes(
  root: string,
  routes: Record<string, string>,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const keys = Object.keys(routes).sort((left, right) => left.localeCompare(right))
  for (const key of keys) {
    const route = normalizeMockRoute(key)
    if (map.has(route)) {
      throw new Error(`Duplicate mock route "${route}"`)
    }
    const relative = assertMockFile(routes[key], route)
    const absolute = resolveInsideDirectory(root, relative)
    let realFile: string
    try {
      realFile = await realpath(absolute)
    } catch (error) {
      if (isEnoent(error)) {
        throw new Error(`Mock file not found: ${absolute}`)
      }
      throw error
    }
    const info = await stat(realFile)
    if (!info.isFile()) {
      throw new Error(`Mock file must be a JSON file inside the output directory: ${relative}`)
    }
    if (!isInsideDirectory(root, realFile)) {
      throw new Error(`Mock file must stay inside the output directory: ${relative}`)
    }
    map.set(route, realFile)
  }
  return map
}

async function resolveOutputRoot(outDir: string): Promise<string> {
  const resolved = path.resolve(outDir)
  let real: string
  try {
    real = await realpath(resolved)
  } catch (error) {
    if (isEnoent(error)) {
      return resolved
    }
    throw error
  }
  const info = await stat(real)
  if (!info.isDirectory()) {
    throw new Error(`Output path is not a directory: ${resolved}`)
  }
  return real
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
