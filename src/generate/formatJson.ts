/** Stable pretty JSON. Key order is the order the generator inserted. */
export function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}
