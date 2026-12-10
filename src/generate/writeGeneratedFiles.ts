import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { assertSafeOutputDirectory } from '@/generate/assertSafeOutputDirectory.js'
import { resolveInsideDirectory } from '@/generate/resolveInsideDirectory.js'
import type { GeneratedFile } from '@/models/GeneratedFile.js'

/**
 * Clears previous generated output (keeps `.gitkeep`) and writes the new file set.
 * Every path is checked before anything is deleted. A `relativePath` that would
 * leave `outDir` is rejected, and `outDir` itself must be a dedicated folder.
 */
export async function writeGeneratedFiles(outDir: string, files: GeneratedFile[]): Promise<void> {
  const root = await assertSafeOutputDirectory(outDir)
  const writes = files.map((file) => ({
    file,
    absolutePath: resolveInsideDirectory(root, file.relativePath),
  }))

  await mkdir(root, { recursive: true })
  await clearOutputDirectory(root)

  for (const { absolutePath, file } of writes) {
    await mkdir(path.dirname(absolutePath), { recursive: true })
    await writeFile(absolutePath, file.contents, 'utf8')
  }
}

async function clearOutputDirectory(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '.gitkeep' || entry.name === '.' || entry.name === '..') {
      continue
    }
    const target = resolveInsideDirectory(root, entry.name)
    await rm(target, { recursive: true, force: true })
  }
}
