import { assets } from './app/assets.ts'
import { defaultSolveCache, defaultStorage, router } from './app/router.ts'

const portArg = process.argv.indexOf('--port')
const rawPort = (portArg >= 0 ? process.argv[portArg + 1] : undefined) ?? process.env.PORT ?? '3150'
const port = Number(rawPort)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('Invalid local port.')
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  maxRequestBodySize: 160 * 1024 * 1024,
  fetch(request) {
    return router.fetch(request)
  },
  error(error) {
    console.error(error)
    return new Response('Internal Server Error', { status: 500 })
  },
})

console.log(`River Workbench: http://${server.hostname}:${server.port} (Remix 3)`)

let shuttingDown = false

async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  await server.stop()
  await assets.close().catch(() => {})
  defaultSolveCache.close()
  defaultStorage.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
