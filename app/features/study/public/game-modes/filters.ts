import type { GtoGameMode } from '../../../../data/public/gto-library-types.ts'

export interface GmfFilters {
  format: 'all' | 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number | 'all'
  postflop: 'all' | 'SingleSize' | 'MultiSize'
  stackBb: number | 'all'
  preflopStyle: string
  stakes: string
  openSize: string
  cashDrop: string
}

export function defaultGmfFilters(): GmfFilters {
  return {
    format: 'all',
    gameType: 'all',
    players: 'all',
    postflop: 'all',
    stackBb: 'all',
    preflopStyle: 'all',
    stakes: 'all',
    openSize: 'all',
    cashDrop: 'all',
  }
}

export function filterGameModes(
  modes: readonly GtoGameMode[],
  filters: GmfFilters,
  search: string,
  starredIds: ReadonlySet<string>,
  onlyStarred: boolean,
  displayName?: (mode: GtoGameMode) => string,
): GtoGameMode[] {
  const q = search.trim().toLowerCase()
  return modes.filter((m) => {
    if (onlyStarred && !starredIds.has(m.id)) return false
    if (filters.format !== 'all' && m.format !== filters.format) return false
    if (filters.gameType !== 'all' && m.gameType !== filters.gameType) return false
    if (filters.players !== 'all' && m.players !== filters.players) return false
    if (filters.postflop === 'SingleSize' && m.treeStyle !== 'SingleSize') return false
    if (filters.postflop === 'MultiSize' && m.treeStyle === 'SingleSize') return false
    if (filters.stackBb !== 'all' && m.stackBb !== filters.stackBb) return false
    if (filters.preflopStyle !== 'all' && m.treeStyle !== filters.preflopStyle) return false
    if (filters.stakes !== 'all' && m.stakes !== filters.stakes) return false
    if (filters.openSize !== 'all' && m.openSize !== filters.openSize) return false
    if (filters.cashDrop !== 'all' && m.cashDrop !== filters.cashDrop) return false
    if (q) {
      const hay = `${m.id} ${m.name} ${displayName?.(m) ?? ''} ${m.format} ${m.stakes} ${m.treeStyle} ${m.stackBb}bb`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}
