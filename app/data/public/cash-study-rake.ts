import { NL25_LIMP_PROFILE, NL25_LIMP_RAKE, NL25_RAKE, NL25_SB_COMPLETE_PROFILE } from './nl25-game-modes.ts'

export const RAKE_SCHEDULES = {
  NL25: NL25_RAKE,
  NL50: { fraction: 0.05, capBb: 2.5, noFlopNoDrop: true },
  NL100: { fraction: 0.05, capBb: 2, noFlopNoDrop: true },
  HU_NL100: { fraction: 0.05, capBb: 1, noFlopNoDrop: true },
  NL500: { fraction: 0.05, capBb: 0.6, noFlopNoDrop: true },
  PLO500: { fraction: 0.05, capBb: 0.6, noFlopNoDrop: true },
}

export function cashStudyRake(profile: string) {
  if (profile === NL25_LIMP_PROFILE) return NL25_LIMP_RAKE
  if (profile === NL25_SB_COMPLETE_PROFILE) return NL25_RAKE
  if (profile.startsWith('PLO')) return RAKE_SCHEDULES.PLO500
  if (!profile.startsWith('Cash')) return undefined
  if (/CashHu.*NL100/.test(profile)) return RAKE_SCHEDULES.HU_NL100
  const stake = profile.match(/NL(?:25|50|100|500)(?!\d)/)?.[0] as keyof typeof RAKE_SCHEDULES | undefined
  return stake && RAKE_SCHEDULES[stake]
}
