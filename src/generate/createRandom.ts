export type Random = {
  /** Float in `[0, 1)`. */
  next(): number
  /** Integer in `[min, max]`, both ends included. */
  int(min: number, max: number): number
  pick<T>(items: readonly T[]): T
}

/**
 * Mulberry32 stream. `seed` is mixed to a uint32 so `0` is a valid starting state.
 * Draws from the same seed and the same call order return the same numbers.
 */
export function createRandom(seed: number): Random {
  let state = seed >>> 0

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    int(min: number, max: number): number {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new Error(`Invalid integer range ${min}..${max}`)
      }
      const span = max - min + 1
      return min + Math.floor(next() * span)
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new Error('Cannot pick from an empty list')
      }
      const item = items[Math.floor(next() * items.length)]
      if (item === undefined) {
        throw new Error('Cannot pick from an empty list')
      }
      return item
    },
  }
}

/** FNV-1a of `seed` plus `text`. The same pair always returns the same uint32. */
export function hashSeed(seed: number, text: string): number {
  let hash = 0x811c9dc5
  const input = `${seed >>> 0}:${text}`
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}
