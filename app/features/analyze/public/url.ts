import type { AnalyzeSection } from './types.ts'

export function normalizeAnalyzeSection(raw: string | undefined): AnalyzeSection {
  if (raw === 'uploads') return 'uploads'
  if (raw === 'reports') return 'reports'
  return 'hands'
}

export function parseSectionFromLocation(pathname: string): AnalyzeSection | null {
  if (pathname === '/analyze/reports' || pathname.startsWith('/analyze/reports/')) return 'reports'
  if (pathname === '/analyze/uploads') return 'uploads'
  if (pathname === '/analyze/hands' || pathname === '/analyze') return 'hands'
  return null
}

export function parseReportParamsFromPath(pathname: string): {
  street?: 'all' | 'preflop' | 'flop' | 'turn' | 'river'
  statKey?: string
} {
  const parts = pathname.split('/').filter(Boolean)
  // /analyze/reports/:group/:street/:stat
  if (parts[0] === 'analyze' && parts[1] === 'reports') {
    const rawStreet = parts[3]
    const street =
      rawStreet === 'all' || rawStreet === 'preflop' || rawStreet === 'flop' || rawStreet === 'turn' || rawStreet === 'river'
        ? rawStreet
        : undefined
    const stat = parts[4]
    return { street, statKey: stat || 'VPIP' }
  }
  return {}
}
