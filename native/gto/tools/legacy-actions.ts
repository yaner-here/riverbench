import { integer } from './batch-validation.ts'

export function legalLegacyLabel(action: string, legacyAction: string, cap: number, chipsPerBb: number) {
  const simple = { fold: 'F', check: 'X', call: 'C' } as const
  if (Object.hasOwn(simple, action)) return simple[action as keyof typeof simple] === legacyAction
  const matched = /^raise:([1-9][0-9]*)$/.exec(action)
  if (!matched) return false
  const target = integer(Number(matched[1]), 'native raise target', 1)
  if (legacyAction === 'RAI' || legacyAction === 'AI') return target === cap
  const legacy = /^R([0-9]+)(?:\.([0-9]+))?$/.exec(legacyAction)
  if (!legacy || legacyAction.length > 32) return false
  const places = legacy[2] ?? ''
  return BigInt(target) * 10n ** BigInt(places.length) === BigInt(legacy[1]! + places) * BigInt(chipsPerBb)
}

export function legalPostflopLegacyLabel(
  action: string,
  legacyAction: string,
  potBeforeActionChips: number,
  currentPriceChips: number,
  capChips: number,
  chipsPerBb: number,
) {
  if (legalLegacyLabel(action, legacyAction, capChips, chipsPerBb)) return true
  const matched = /^raise:([1-9][0-9]*)$/.exec(action)
  const betPct = /^B([1-9][0-9]*)$/.exec(legacyAction)
  if (!matched || !betPct || currentPriceChips !== 0) return false
  const target = integer(Number(matched[1]), 'native bet target', 1)
  const pct = Number(betPct[1]!)
  const raw = Math.floor((potBeforeActionChips * pct) / 100 + Number.EPSILON * potBeforeActionChips)
  const expected = Math.min(capChips, raw)
  return target === expected
}
