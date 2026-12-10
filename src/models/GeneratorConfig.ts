export type GeneratorConfig = {
  /** OpenAPI or Swagger JSON URL or local file path. */
  input: string
  /** Directory for generated JSON seed files. */
  outDir: string
  /** Deterministic random seed. Same spec and seed rewrite the same bytes. */
  seed: number
  /** Default number of rows in each collection. */
  count: number
  /**
   * Row counts keyed by collection name or schema name.
   * A collection name wins when both keys are present and equal.
   * Differing values for the same collection stop the run.
   */
  counts: Record<string, number>
  /** When true, the CLI serves the generated JSON after writing it. Default false. */
  serve: boolean
  /** TCP port for the mock server. Default 3000. `0` picks a free port. */
  port: number
  /**
   * HTTP path to a JSON file inside `outDir`.
   * A non-empty map replaces the automatic `/<collection>` routes.
   */
  routes: Record<string, string>
}
