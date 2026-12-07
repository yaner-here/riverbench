const studySections = new Set([
  'strategy',
  'ranges',
  'breakdown',
  'reports',
  'custom',
  'plo',
  'guide',
])

export function isStudySection(section: string): boolean {
  return studySections.has(section)
}
