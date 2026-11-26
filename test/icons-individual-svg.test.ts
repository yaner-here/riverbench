import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { jsx } from 'remix/component/jsx-runtime'
import { renderToStream } from 'remix/component/server'

import { COACHING_SESSIONS, WEEKLY_PRACTICE_ARCHIVE, STUDY_PLANS } from '../app/actions/study/public/study-gmf.ts'
import { router } from '../app/router.ts'
import {
  CardMini,
  GradeBadgeIcon,
  WorkbenchIcon,
  RiverWordmarkSvg,
  ICON_NAMES,
  RiverToolsLogoSvg,
  type GradeKind,
} from '../app/ui/public/icons.tsx'

const ROOT_DIR = join(import.meta.dir, '..')
const PUBLIC_SVG_DIR = join(ROOT_DIR, 'public', 'svg')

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
  test('legacy sprite public/svg/icons.svg and scraped public are removed while fonts remain', async () => {
    expect(existsSync(join(PUBLIC_SVG_DIR, 'icons.svg'))).toBe(false)
    expect(existsSync(join(ROOT_DIR, 'public', 'workbench', 'images'))).toBe(false)
    expect(existsSync(join(ROOT_DIR, 'public', 'workbench', 'favicon.ico'))).toBe(false)
    expect(existsSync(join(ROOT_DIR, 'public', 'workbench', 'fonts'))).toBe(true)
    expect(readdirSync(join(ROOT_DIR, 'public', 'workbench', 'fonts')).length).toBeGreaterThan(0)

    const sprite404 = await router.fetch(new Request('http://127.0.0.1/svg/icons.svg'))
    expect(sprite404.status).toBe(404)

    for (const rel of [
      'app/ui/public/icons.tsx',
      'app/ui/public/styles/tokens.css',
      'app/actions/public/dashboard-view.tsx',
      'app/actions/study/public/study-gmf.ts',
    ]) {
      const src = readFileSync(join(ROOT_DIR, rel), 'utf8')
      expect(src).not.toContain('/workbench/images/')
      expect(src).not.toContain('icons.svg')
      expect(src).not.toContain('favicon.ico')
    }
  })

  test('every IconName (41), suit (s/h/d/c), grade badge (4), and brand mark exists standalone and renders visibly', async () => {
    expect(ICON_NAMES).toHaveLength(41)

    for (const name of ICON_NAMES) {
      const urlPath = `/svg/icon-${name}.svg`
      const diskPath = join(PUBLIC_SVG_DIR, `icon-${name}.svg`)
      expect(existsSync(diskPath)).toBe(true)
      const svg = await fetchSvgAsset(urlPath)
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('#1f2937')
      expect(svg).not.toContain('currentColor')
    }

    for (const suit of ['s', 'h', 'd', 'c'] as const) {
      const urlPath = `/svg/suit-${suit}.svg`
      const diskPath = join(PUBLIC_SVG_DIR, `suit-${suit}.svg`)
      expect(existsSync(diskPath)).toBe(true)
      const svg = await fetchSvgAsset(urlPath)
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('fill="#1f2937"')
      expect(svg).not.toContain('currentColor')
    }

    for (const grade of ['best', 'correct', 'alert', 'blunder'] as const) {
      const urlPath = `/svg/grade-${grade}.svg`
      const diskPath = join(PUBLIC_SVG_DIR, `grade-${grade}.svg`)
      expect(existsSync(diskPath)).toBe(true)
      const svg = await fetchSvgAsset(urlPath)
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('fill="#1f2937"')
      expect(svg).not.toContain('currentColor')
    }

    for (const logo of ['logo-river-wordmark.svg', 'logo-river-tools.svg']) {
      const urlPath = `/svg/${logo}`
      expect(existsSync(join(PUBLIC_SVG_DIR, logo))).toBe(true)
      const svg = await fetchSvgAsset(urlPath)
      expect(svg).toContain('#82ded1')
      expect(svg).not.toContain('currentColor')
    }
  })

  test('every art SVG referenced in dashboard-view.tsx and study-gmf.ts exists and serves 200 image/svg+xml', async () => {
    const dashboardSrc = readFileSync(join(ROOT_DIR, 'app/actions/public/dashboard-view.tsx'), 'utf8')
    const dashboardArtRefs = [...dashboardSrc.matchAll(/\/svg\/art\/[a-z0-9-]+\.svg/g)].map((m) => m[0])
    expect(dashboardArtRefs.length).toBeGreaterThanOrEqual(15)

    const studyArtRefs = [
      ...STUDY_PLANS.map((p) => p.img),
      ...COACHING_SESSIONS.map((c) => c.img),
      ...WEEKLY_PRACTICE_ARCHIVE.map((s) => s.img),
    ]
    const allRefs = Array.from(new Set([...dashboardArtRefs, ...studyArtRefs]))
    expect(allRefs.length).toBeGreaterThanOrEqual(27)

    for (const urlPath of allRefs) {
      expect(urlPath.startsWith('/svg/art/')).toBe(true)
      expect(urlPath.endsWith('.svg')).toBe(true)
      const rel = urlPath.replace(/^\//, '')
      expect(existsSync(join(ROOT_DIR, 'public', rel))).toBe(true)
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
