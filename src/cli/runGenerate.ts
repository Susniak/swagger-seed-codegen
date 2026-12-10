import { assertGeneratedOutputMatches } from '@/generate/compareGeneratedOutput.js'
import { generateSeedFiles } from '@/generate/generateSeedFiles.js'
import { writeGeneratedFiles } from '@/generate/writeGeneratedFiles.js'
import { loadOpenApiSpec } from '@/load/loadOpenApiSpec.js'
import type { GeneratorConfig } from '@/models/GeneratorConfig.js'
import { parseOpenApiDocument } from '@/parse/parseOpenApiDocument.js'

export type RunGenerateOptions = {
  /**
   * Build the JSON in memory and compare it with `outDir`.
   * Writes nothing. Throws when the directory does not match.
   */
  check?: boolean
}

/**
 * End-to-end pipeline: load → parse → generate seed JSON → write.
 * With `check`, the files stay in memory and are compared with `outDir`.
 */
export async function runGenerate(
  config: GeneratorConfig,
  options: RunGenerateOptions = {},
): Promise<void> {
  console.log(`Loading OpenAPI from ${config.input}`)
  const raw = await loadOpenApiSpec(config.input)
  const document = parseOpenApiDocument(raw)

  console.log(
    `Parsed ${document.info.title} (${document.info.version}, OpenAPI ${document.openapi})`,
  )

  const files = generateSeedFiles(document, {
    seed: config.seed,
    count: config.count,
    counts: config.counts,
  })

  if (options.check === true) {
    await assertGeneratedOutputMatches(config.outDir, files)
    console.log(`Output matches ${config.outDir} (${files.length} file(s))`)
    return
  }

  await writeGeneratedFiles(config.outDir, files)

  console.log(`Wrote ${files.length} file(s) to ${config.outDir}`)
  for (const file of files) {
    console.log(`  - ${file.relativePath}`)
  }
}
