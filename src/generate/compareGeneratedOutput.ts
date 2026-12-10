import { lstat, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { assertSafeOutputDirectory } from '@/generate/assertSafeOutputDirectory.js'
import { resolveInsideDirectory } from '@/generate/resolveInsideDirectory.js'
import type { GeneratedFile } from '@/models/GeneratedFile.js'

export type GeneratedOutputDiff = {
  /** `outDir` is not on disk. */
  directoryMissing: boolean
  missing: string[]
  changed: string[]
  extra: string[]
}

/**
 * Compares an in-memory generation with `outDir`.
 * A root `.gitkeep` is ignored, because a normal run leaves it in place.
 * Anything else the next run would add, change, or delete is a difference.
 */
export async function diffGeneratedOutput(
  outDir: string,
  files: GeneratedFile[],
): Promise<GeneratedOutputDiff> {
  const root = await assertSafeOutputDirectory(outDir)
  const expected = new Map<string, string>()
  for (const file of files) {
    resolveInsideDirectory(root, file.relativePath)
    if (expected.has(file.relativePath)) {
      throw new Error(`Duplicate generated path: ${file.relativePath}`)
    }
    expected.set(file.relativePath, file.contents)
  }

  const actual = await readOutputTree(root)
  if (actual.directoryMissing) {
    return { directoryMissing: true, missing: [], changed: [], extra: [] }
  }

  const missing: string[] = []
  const changed: string[] = []
  for (const [relativePath, contents] of expected) {
    const onDisk = actual.files.get(relativePath)
    if (onDisk === undefined) {
      missing.push(relativePath)
      continue
    }
    if (onDisk !== contents) {
      changed.push(relativePath)
    }
  }

  const extra = [...actual.extras]
  for (const relativePath of actual.files.keys()) {
    if (!expected.has(relativePath)) {
      extra.push(relativePath)
    }
  }

  missing.sort((a, b) => a.localeCompare(b))
  changed.sort((a, b) => a.localeCompare(b))
  extra.sort((a, b) => a.localeCompare(b))
  return { directoryMissing: false, missing, changed, extra }
}

export function formatGeneratedOutputDiff(outDir: string, diff: GeneratedOutputDiff): string {
  if (diff.directoryMissing) {
    return `Generated output differs from ${outDir}: directory does not exist`
  }

  const lines = [`Generated output differs from ${outDir}:`]
  for (const file of diff.missing) {
    lines.push(`missing ${file}`)
  }
  for (const file of diff.changed) {
    lines.push(`changed ${file}`)
  }
  for (const file of diff.extra) {
    lines.push(`extra ${file}`)
  }
  return lines.join('\n')
}

export async function assertGeneratedOutputMatches(
  outDir: string,
  files: GeneratedFile[],
): Promise<void> {
  const diff = await diffGeneratedOutput(outDir, files)
  if (
    !diff.directoryMissing &&
    diff.missing.length === 0 &&
    diff.changed.length === 0 &&
    diff.extra.length === 0
  ) {
    return
  }
  throw new Error(formatGeneratedOutputDiff(outDir, diff))
}

type OutputTree = {
  directoryMissing: boolean
  files: Map<string, string>
  extras: string[]
}

async function readOutputTree(root: string): Promise<OutputTree> {
  try {
    await lstat(root)
  } catch (error) {
    if (isEnoent(error)) {
      return { directoryMissing: true, files: new Map(), extras: [] }
    }
    throw error
  }

  const files = new Map<string, string>()
  const extras: string[] = []
  await walk(root, root, files, extras)
  return { directoryMissing: false, files, extras }
}

/** Returns true when the directory holds something a run would keep or replace, other than a root `.gitkeep`. */
async function walk(
  directory: string,
  root: string,
  files: Map<string, string>,
  extras: string[],
): Promise<boolean> {
  const entries = await readdir(directory, { withFileTypes: true })
  let kept = false

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name)
    const relative = toPosix(path.relative(root, absolute))

    if (entry.isSymbolicLink()) {
      extras.push(relative)
      kept = true
      continue
    }

    if (entry.isDirectory()) {
      const childKept = await walk(absolute, root, files, extras)
      if (!childKept) {
        extras.push(`${relative}/`)
      }
      kept = true
      continue
    }

    if (!entry.isFile()) {
      extras.push(relative)
      kept = true
      continue
    }

    if (relative === '.gitkeep') {
      continue
    }

    files.set(relative, await readFile(absolute, 'utf8'))
    kept = true
  }

  return kept
}

function toPosix(relative: string): string {
  return relative.split(path.sep).join('/')
}

function isEnoent(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
