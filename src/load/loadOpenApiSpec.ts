import { readFile } from 'node:fs/promises'

const maxOpenApiBytes = 20 * 1024 * 1024
const maxRedirects = 5
const fetchTimeoutMs = 30_000

/**
 * Loads an OpenAPI or Swagger document as raw JSON text from a local file or HTTP(S) URL.
 * Remote loads stay on http(s), refuse credentials in the URL, cap redirects
 * and body size, and time out. Other schemes (`file:`, `data:`) are rejected.
 */
export async function loadOpenApiSpec(input: string): Promise<string> {
  if (isHttpUrl(input)) {
    return await fetchOpenApiSpec(input)
  }
  if (hasUnsupportedScheme(input)) {
    throw new Error(
      `Unsupported OpenAPI input "${input}". Use an http(s) URL or a local file path.`,
    )
  }
  return await readFile(input, 'utf8')
}

async function fetchOpenApiSpec(input: string): Promise<string> {
  let current = parseHttpUrl(input)

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(fetchTimeoutMs),
      headers: { accept: 'application/json, text/plain, */*' },
    })

    if (isRedirect(response.status)) {
      if (hop === maxRedirects) {
        throw new Error(`Too many redirects while fetching OpenAPI spec from ${input}`)
      }
      const location = response.headers.get('location')
      if (location === null || location.trim() === '') {
        throw new Error(`Redirect from ${current.href} has no Location header`)
      }
      current = parseHttpUrl(new URL(location, current).href)
      continue
    }

    if (!response.ok) {
      throw new Error(`Failed to fetch OpenAPI spec from ${current.href} (${response.status})`)
    }

    return await readLimitedText(response, maxOpenApiBytes)
  }

  throw new Error(`Too many redirects while fetching OpenAPI spec from ${input}`)
}

function isHttpUrl(input: string): boolean {
  return /^https?:\/\//i.test(input)
}

function hasUnsupportedScheme(input: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(input)
}

function parseHttpUrl(input: string): URL {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Error(`Invalid OpenAPI URL: ${input}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`OpenAPI URL must use http or https: ${input}`)
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(
      'OpenAPI URL must not include credentials. Download the file and pass a local path.',
    )
  }
  return url
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const declared = response.headers.get('content-length')
  if (declared !== null && Number(declared) > maxBytes) {
    throw new Error(`OpenAPI document exceeds ${maxBytes} bytes`)
  }

  const reader = response.body?.getReader()
  if (reader === undefined) {
    const text = await response.text()
    if (Buffer.byteLength(text) > maxBytes) {
      throw new Error(`OpenAPI document exceeds ${maxBytes} bytes`)
    }
    return text
  }

  const chunks: Uint8Array[] = []
  let received = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (value === undefined) {
      continue
    }
    received += value.byteLength
    if (received > maxBytes) {
      await reader.cancel()
      throw new Error(`OpenAPI document exceeds ${maxBytes} bytes`)
    }
    chunks.push(value)
  }

  return Buffer.concat(chunks).toString('utf8')
}
