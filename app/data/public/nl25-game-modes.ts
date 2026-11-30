import type { GtoGameMode } from './gto-library-types.ts'

export const NL25_LIMP_PROFILE = 'Cash6mGeneral_6mNL25R25'
export const NL25_SB_COMPLETE_PROFILE = 'Cash6mGeneralSbComplete_6mNL25R25'
export const NL25_LIMP_LABEL = 'Cash • 6Max • NL25 • 可首入跟注 · 2.5x'
export const NL25_RAKE = { fraction: 0.05, capBb: 3, noFlopNoDrop: true }
export const NL25_LIMP_RAKE = { ...NL25_RAKE, capBb: 4 }
export const NL25_SB_COMPLETE_MODE: GtoGameMode = {
  id: NL25_SB_COMPLETE_PROFILE,
  variant: 'nlholdem',
  format: 'Cash',
  gameType: 'regular',
  players: 6,
  stackBb: 30,
  treeStyle: 'General',
  stakes: 'NL25',
  openSize: '2.5x',
  cashDrop: 'none',
  name: 'Cash • 6Max • NL25 • 仅 SB 可首入跟注 · 2.5x',
  isDefault: false,
  nodeCount: 0,
  spotCount: 0,
}
