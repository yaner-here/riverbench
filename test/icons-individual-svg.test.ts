import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { jsx } from 'remix/component/jsx-runtime'
import { renderToStream } from 'remix/component/server'

import { router } from '../app/router.ts'
import {
  CardMini,
  GradeBadgeIcon,
  ICON_NAMES,
  RiverToolsLogoSvg,
  RiverWordmarkSvg,
  WorkbenchIcon,
  type GradeKind,
} from '../app/ui/public/icons.tsx'

const ROOT_DIR = join(import.meta.dir, '..')

async function fetchSvgAsset(urlPath: string) {
  const res = await router.fetch(new Request(`http://127.0.0.1${urlPath}`))
  expect({ urlPath, status: res.status }).toEqual({ urlPath, status: 200 })
  expect(res.headers.get('Content-Type')).toMatch(/image\/svg\+xml/)
  const body = await res.text()
  expect(body).toContain('<svg')
  expect(body).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(body).not.toContain('<symbol')
  expect(body).not.toContain('</symbol>')
  return body
}

describe('Individual @tabler/icons SVGs & original SVG art assets', () => {
  test('retired sprite returns 404 and local fonts are available', async () => {
    expect(readdirSync(join(ROOT_DIR, 'public', 'fonts')).length).toBeGreaterThan(0)
    const sprite404 = await router.fetch(new Request('http://127.0.0.1/svg/icons.svg'))
    expect(sprite404.status).toBe(404)
  })

  test('the icon catalog, suits, grade badges and brand marks are served as standalone SVGs', async () => {
    for (const name of ICON_NAMES) {
      const svg = await fetchSvgAsset(`/svg/icon-${name}.svg`)
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('#1f2937')
      expect(svg).not.toContain('currentColor')
    }

    for (const asset of ['suit-s', 'suit-h', 'suit-d', 'suit-c', 'grade-best', 'grade-correct', 'grade-alert', 'grade-blunder']) {
      const svg = await fetchSvgAsset(`/svg/${asset}.svg`)
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('fill="#1f2937"')
      expect(svg).not.toContain('currentColor')
    }

    for (const logo of ['logo-river-wordmark', 'logo-river-tools']) {
      const svg = await fetchSvgAsset(`/svg/${logo}.svg`)
      expect(svg).toContain('#82ded1')
      expect(svg).not.toContain('currentColor')
    }
  })

  test('every art SVG referenced by the dashboard exists and serves 200 image/svg+xml', async () => {
    const dashboardSrc = ['dashboard-view.tsx', 'dashboard-panels.tsx']
      .map((file) => readFileSync(join(ROOT_DIR, 'app/actions/public', file), 'utf8'))
      .join('\n')
    const dashboardArtRefs = [...dashboardSrc.matchAll(/\/svg\/art\/[a-z0-9-]+\.svg/g)].map((m) => m[0])
    const allRefs = Array.from(new Set(dashboardArtRefs))
    expect(allRefs.length).toBeGreaterThanOrEqual(14)

    for (const urlPath of allRefs) {
      await fetchSvgAsset(urlPath)
    }
  })

  test('icon components render CSS mask-image spans and brand <img> tags with zero inline <path>', async () => {
    const grades: GradeKind[] = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder']
    const node = jsx('div', {
      children: [
        jsx(RiverWordmarkSvg, {}),
        jsx(RiverToolsLogoSvg, {}),
        jsx(WorkbenchIcon, { name: 'study', class: 'h-5 w-5' }),
        jsx(WorkbenchIcon, { name: 'hands' }),
        jsx(CardMini, { rank: 'A', suit: 's' }),
        jsx(CardMini, { rank: 'K', suit: 'h', tall: true }),
        ...grades.map((g) => jsx(GradeBadgeIcon, { grade: g }, g)),
      ],
    })
    const html = await new Response(renderToStream(node)).text()
    expect(html).not.toContain('<path')
    expect(html).not.toContain('<use')
    expect(html).not.toContain('icons.svg')
    expect(html).toContain('src="/svg/logo-river-wordmark.svg"')
    expect(html).toContain('src="/svg/logo-river-tools.svg"')
    expect(html).toContain('class="rw-svg-icon h-5 w-5"')
    expect(html).toContain('mask-image: url(/svg/icon-study.svg)')
    expect(html).toContain('mask-image: url(/svg/icon-hands.svg)')
    expect(html).toContain('mask-image: url(/svg/suit-s.svg)')
    expect(html).toContain('mask-image: url(/svg/suit-h.svg)')
    expect(html).toContain('mask-image: url(/svg/grade-best.svg)')
    expect(html).toContain('mask-image: url(/svg/grade-correct.svg)')
    expect(html).toContain('mask-image: url(/svg/grade-alert.svg)')
    expect(html).toContain('mask-image: url(/svg/grade-blunder.svg)')
  })
})
