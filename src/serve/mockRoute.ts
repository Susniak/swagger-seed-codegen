import path from 'node:path'

/**
 * Canonical URL path for a mock file.
 * A trailing slash is removed, percent-escapes are decoded, and `.` and `..` segments are rejected.
 */
export function normalizeMockRoute(route: string): string {
  if (route.includes('\0') || route.includes('\\') || route.includes('?') || route.includes('#')) {
    throw new Error(`Mock route contains an unsupported character: ${route}`)
  }
  if (!route.startsWith('/')) {
    throw new Error(`Mock route must start with "/": ${route}`)
  }

  const trimmed = route.length > 1 && route.endsWith('/') ? route.slice(0, -1) : route
  const segments = trimmed.split('/')
  if (segments.length < 2) {
    throw new Error(`Mock route is not a stable path: ${route}`)
  }

  const decodedSegments: string[] = []
  for (let index = 1; index < segments.length; index += 1) {
    const segment = segments[index]
    if (segment === undefined || segment === '' || segment === '.' || segment === '..') {
      throw new Error(`Mock route is not a stable path: ${route}`)
    }
    let decoded = segment
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      throw new Error(`Mock route has an invalid escape: ${route}`)
    }
    if (
      decoded === '' ||
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      decoded.includes('?') ||
      decoded.includes('#')
    ) {
      throw new Error(`Mock route is not a stable path: ${route}`)
    }
    decodedSegments.push(decoded)
  }

  return `/${decodedSegments.join('/')}`
}

/**
 * Lookup key for a request path. An unusable path does not match a file.
 */
export function matchMockRoute(pathname: string): string | undefined {
  try {
    return normalizeMockRoute(pathname)
  } catch {
    return undefined
  }
}

/** Relative JSON path that a route may point at. Existence is checked later. */
export function assertMockFile(file: unknown, route: string): string {
  if (typeof file !== 'string' || file.trim() === '') {
    throw new Error(`Mock file for "${route}" must be a JSON file inside the output directory`)
  }
  if (file.includes('\0') || file.includes('\\') || path.isAbsolute(file)) {
    throw new Error(`Mock file must stay inside the output directory: ${file}`)
  }
  if (!file.endsWith('.json')) {
    throw new Error(`Mock file must be a JSON file inside the output directory: ${file}`)
  }
  const segments = file.split(/[\\/]/)
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Mock file must stay inside the output directory: ${file}`)
  }
  return file
}
