export const defaultGeneratorConfig = {
  outDir: 'generated',
  seed: 1,
  count: 10,
}

/** Inclusive bounds for `seed`. The generator mixes this into a 32-bit hash. */
export const minSeed = 0
export const maxSeed = 4_294_967_295

/** Inclusive bounds for a collection row count. */
export const minCount = 0
export const maxCount = 10_000

/** Inclusive bounds for the mock server port. `0` asks the OS for a free port. */
export const minPort = 0
export const maxPort = 65_535
export const defaultServerPort = 3000
