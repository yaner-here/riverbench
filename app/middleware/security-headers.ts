import type { Middleware } from 'remix/router'

const DEFAULT_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Cross-Origin-Opener-Policy', 'same-origin-allow-popups'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  [
    'Permissions-Policy',
    'camera=(), geolocation=(), microphone=(), focus-without-user-activation=()',
  ],
]

export function securityHeaders(): Middleware {
  return async (_context, next) => {
    let response = await next()
    for (const [name, value] of DEFAULT_SECURITY_HEADERS) {
      if (!response.headers.has(name)) {
        response.headers.set(name, value)
      }
    }
    return response
  }
}
