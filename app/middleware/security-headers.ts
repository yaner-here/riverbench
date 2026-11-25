import type { Middleware } from 'remix/router'

export function securityHeaders(): Middleware {
  return async (_context, next) => {
    let response = await next()
    response.headers.set('X-Content-Type-Options', 'nosniff')
    return response
  }
}
