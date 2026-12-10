import { readFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import path from 'node:path'

import express, { type Request, type Response } from 'express'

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

export type MockServer = {
  port: number
  /** `http://127.0.0.1:<port>` */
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
  const app = express()
  app.disable('x-powered-by')
  app.all(/.*/, (request, response, next) => {
    void respondWithMock(request, response, routes).catch(next)
  })

  const server = await listen(app, port)
  const address = server.address()
  if (address === null || typeof address === 'string') {
    await closeServer(server)
    throw new Error('Mock server did not bind a TCP port')
  }

  const actualPort = address.port
  const url = `http://127.0.0.1:${actualPort}`
  const root = path.resolve(outDir)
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
  request: Request,
  response: Response,
  routes: Map<string, string>,
): Promise<void> {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  response.setHeader('Access-Control-Allow-Headers', '*')
  response.setHeader('Cache-Control', 'no-store')

  if (request.method === 'OPTIONS') {
    response.status(204).end()
    return
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.status(405).json({ error: 'Method not allowed' })
    return
  }

  const route = matchMockRoute(request.path)
  const file = route === undefined ? undefined : routes.get(route)
  if (file === undefined) {
    response.status(404).json({ error: 'No mock for this route' })
    return
  }

  let body: Buffer
  try {
    body = await readFile(file)
  } catch {
    response.status(404).json({ error: 'No mock for this route' })
    return
  }

  response.status(200)
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Length', body.length)
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  response.end(body)
}

function listen(app: ReturnType<typeof express>, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1')
    const onError = (error: Error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolve(server)
    }
    server.once('error', onError)
    server.once('listening', onListening)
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
