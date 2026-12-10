import { lstat, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { isInsideDirectory } from '@/generate/resolveInsideDirectory.js'

/**
 * Refuses to replace the filesystem root, the home directory (or a parent of it),
 * and the current working directory (or a parent of it). A dedicated folder
 * such as `src/seeds` is allowed.
 */
export function assertDirectoryIsSafeToReplace(directory: string, cwd: string, home: string): void {
  const resolved = path.resolve(directory)
  const root = path.parse(resolved).root
  if (resolved === root) {
    throw new Error(
      `Refusing to replace the filesystem root (${resolved}). Choose a dedicated output directory.`,
    )
  }

  const resolvedHome = path.resolve(home)
  if (resolved === resolvedHome || isInsideDirectory(resolved, resolvedHome)) {
    throw new Error(
      `Refusing to replace ${resolved} because it is the home directory or contains it. Choose a dedicated output directory.`,
    )
  }

  const resolvedCwd = path.resolve(cwd)
  if (resolved === resolvedCwd || isInsideDirectory(resolved, resolvedCwd)) {
    throw new Error(
      `Refusing to replace ${resolved} because it is the current working directory or a parent of it. Pass --out with a dedicated folder.`,
    )
  }
}

/**
 * Resolves `outDir` through the nearest existing ancestor so a symlink
 * cannot point the replace at a forbidden directory. Missing leaf folders
 * are fine: the writer creates them.
 */
export async function assertSafeOutputDirectory(outDir: string): Promise<string> {
  const resolved = path.resolve(outDir)
  const realResolved = await realpathOfExistingPrefix(resolved)
  const realCwd = await realpath(process.cwd())
  const realHome = await realpath(os.homedir())
  assertDirectoryIsSafeToReplace(realResolved, realCwd, realHome)
  await assertIsDirectoryOrMissing(realResolved)
  return realResolved
}

async function realpathOfExistingPrefix(target: string): Promise<string> {
  let current = target
  const root = path.parse(target).root
  const missing: string[] = []

  while (true) {
    try {
      await lstat(current)
      break
    } catch (error) {
      if (!isEnoent(error)) {
        throw error
      }
      if (current === root) {
        break
      }
      missing.push(path.basename(current))
      const parent = path.dirname(current)
      if (parent === current) {
        break
      }
      current = parent
    }
  }

  const realBase = await realpath(current)
  if (missing.length === 0) {
    return realBase
  }
  return path.join(realBase, ...missing.reverse())
}

async function assertIsDirectoryOrMissing(target: string): Promise<void> {
  let stat: Awaited<ReturnType<typeof lstat>>
  try {
    stat = await lstat(target)
  } catch (error) {
    if (isEnoent(error)) {
      return
    }
    throw error
  }
  if (!stat.isDirectory()) {
    throw new Error(`Output path is not a directory: ${target}`)
  }
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
