import path from 'node:path'

/**
 * True when `child` is strictly inside `parent`.
 * A sibling named `..hidden` stays inside; `..` and `../x` do not.
 */
export function isInsideDirectory(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child))
  if (relative === '' || relative === '.') {
    return false
  }
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

/**
 * Resolves `relativePath` against `rootDir` and refuses absolute paths,
 * null bytes, and any path that normalizes outside `rootDir`.
 */
export function resolveInsideDirectory(rootDir: string, relativePath: string): string {
  if (relativePath.includes('\0')) {
    throw new Error(`Path contains a null byte: ${relativePath}`)
  }
  if (relativePath.trim() === '') {
    throw new Error('Path must not be empty')
  }
  if (path.isAbsolute(relativePath)) {
    throw new Error(`Path must stay inside the directory: ${relativePath}`)
  }

  const root = path.resolve(rootDir)
  const absolutePath = path.resolve(root, relativePath)
  if (!isInsideDirectory(root, absolutePath)) {
    throw new Error(`Path escapes the directory: ${relativePath}`)
  }
  return absolutePath
}
