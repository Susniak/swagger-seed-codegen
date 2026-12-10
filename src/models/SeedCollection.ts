import type { JsonSchema } from '@/models/JsonSchema.js'

export type SeedSource = 'paths' | 'schemas'

/** One mock-database table derived from the spec. */
export type SeedCollection = {
  /** Key in `db.json` and the file name under `collections/`. */
  name: string
  /** `components.schemas` / `definitions` name, or the collection name for an inline schema. */
  schemaName: string
  schema: JsonSchema
  source: SeedSource
}
