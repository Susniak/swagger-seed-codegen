import { readFile, realpath } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import path from 'node:path'

import { defaultServerPort, maxPort, minPort } from '@/config/defaultGeneratorConfig.js'
import { loadMockRoutes } from '@/serve/loadMockRoutes.js'
import { matchMockRoute } from '@/serve/mockRoute.js'

export type ServeMocksOptions = {
  /** TCP port. `0` asks the operating system for a free port. Default 3000. */
  port?: number
  /**
   * HTTP path to a JSON file inside `outDir`.
   * A non-empty map replaces the automatic `/<collection>` routes.
   */
  routes?: Record<string, string>
}

const loopbackHost = '127.0.0.1'

export type MockServer = {
  port: number
  /** Loopback origin of this server, including the bound port. */
  url: string
  close: () => Promise<void>
}

/**
 * Serves generated JSON files on `127.0.0.1`.
 * One route looks the request path up in a map and returns that file.
 * The process stays alive until `close`.
 */
export async function serveMocks(
  outDir: string,
  options: ServeMocksOptions = {},
): Promise<MockServer> {
  const port = options.port ?? defaultServerPort
  if (!Number.isInteger(port) || port < minPort || port > maxPort) {
    throw new Error(`port must be an integer from ${minPort} to ${maxPort}`)
  }

  const routes = await loadMockRoutes(outDir, options.routes)
  const root = await realpath(path.resolve(outDir))
  const server = createServer((request, response) => {
    void respondWithMock(request, response, routes).catch(() => {
      if (response.headersSent || response.writableEnded) {
        response.end()
        return
      }
      sendJson(response, 500, { error: 'Mock server failed' }, request.method ?? 'GET')
    })
  })

  await listen(server, port)
  const address = server.address()
  if (address === null || typeof address === 'string') {
    await closeServer(server)
    throw new Error('Mock server did not bind a TCP port')
  }

  const actualPort = address.port
  const url = loopbackOrigin(actualPort)
  console.log(`Serving mocks at ${url}`)
  for (const [route, file] of routes) {
    const relative = path.relative(root, file).split(path.sep).join('/')
    console.log(`  GET ${route} -> ${relative}`)
  }

  return {
    port: actualPort,
    url,
    close: () => closeServer(server),
  }
}

async function respondWithMock(
  request: IncomingMessage,
  response: ServerResponse,
  routes: Map<string, string>,
): Promise<void> {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  response.setHeader('Access-Control-Allow-Headers', '*')
  response.setHeader('Cache-Control', 'no-store')

  const method = request.method ?? 'GET'
  if (method === 'OPTIONS') {
    response.statusCode = 204
    response.end()
    return
  }
  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(response, 405, { error: 'Method not allowed' }, method)
    return
  }

  const route = matchMockRoute(requestPath(request))
  const file = route === undefined ? undefined : routes.get(route)
  if (file === undefined) {
    sendJson(response, 404, { error: 'No mock for this route' }, method)
    return
  }

  let body: Buffer
  try {
    body = await readFile(file)
  } catch {
    sendJson(response, 404, { error: 'No mock for this route' }, method)
    return
  }

  response.statusCode = 200
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Length', body.length)
  if (method === 'HEAD') {
    response.end()
    return
  }
  response.end(body)
}

/** Pathname without the query string. An unusable URL does not match a file. */
function requestPath(request: IncomingMessage): string {
  try {
    return new URL(request.url ?? '/', loopbackOrigin()).pathname
  } catch {
    return '/'
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown, method: string): void {
  const payload = Buffer.from(JSON.stringify(body))
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Length', payload.length)
  if (method === 'HEAD') {
    response.end()
    return
  }
  response.end(payload)
}

/** Origin on the loopback address. A port makes the URL the server prints and returns. */
function loopbackOrigin(port?: number): string {
  const origin = `http://${loopbackHost}`
  return port === undefined ? origin : `${origin}:${port}`
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, loopbackHost)
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })
}
