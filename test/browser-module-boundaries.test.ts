import { expect, test } from 'bun:test'
import { join, posix } from 'node:path'
import config from '../remix.json' with { type: 'json' }

// Typechecking also resolves server files. A browser import must resolve inside
// Remix's public asset boundary or hydration will fail when the browser fetches it.
test('local runtime imports of browser modules are served by Remix', async () => {
  const root = join(import.meta.dir, '..')
  const allow = config.assets.allowFiles.map((pattern) => new Bun.Glob(pattern))
  const deny = config.assets.denyFiles.map((pattern) => new Bun.Glob(pattern))
  const isPublic = (file: string) =>
    allow.some((glob) => glob.match(file)) && !deny.some((glob) => glob.match(file))
  const parser = new Bun.Transpiler({ loader: 'tsx' })
  const invalid: string[] = []

  for (const path of new Bun.Glob('app/**/*.{ts,tsx,js}').scanSync(root)) {
    const file = path.replaceAll('\\', '/')
    if (!isPublic(file)) continue
    const source = await Bun.file(join(root, file)).text()
    for (const entry of parser.scanImports(source)) {
      if (!entry.path.startsWith('.')) continue
      const dependency = posix.join(posix.dirname(file), entry.path)
      if (!isPublic(dependency)) invalid.push(`${file} -> ${dependency}`)
    }
  }

  expect(invalid).toEqual([])
})
