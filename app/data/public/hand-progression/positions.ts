export const POSTFLOP_SEAT_ORDER = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'] as const

export function orderPostflopPositions(positions: readonly string[]): string[] {
  return [...positions].sort((a, b) => {
    const ia = POSTFLOP_SEAT_ORDER.indexOf(a as (typeof POSTFLOP_SEAT_ORDER)[number])
    const ib = POSTFLOP_SEAT_ORDER.indexOf(b as (typeof POSTFLOP_SEAT_ORDER)[number])
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
}

export function holdemActorRole(actorPos: string, villainPos: string): 'OOP' | 'IP' {
  if (actorPos === 'OOP' || actorPos === 'IP') return actorPos
  if (villainPos === 'OOP') return 'IP'
  if (villainPos === 'IP') return 'OOP'
  return orderPostflopPositions([actorPos, villainPos])[1] === actorPos ? 'IP' : 'OOP'
}

export function formatPostflopSeatLabel(seatPos: string): string {
  if (seatPos === 'OOP') return '玩家 1'
  if (seatPos === 'IP') return '玩家 2'
  return seatPos
}

export function getTableSeatsForPlayers(playersCount = 6): string[] {
  if (playersCount === 2) return ['BTN', 'BB']
  if (playersCount === 3) return ['BTN', 'SB', 'BB']
  if (playersCount === 4) return ['CO', 'BTN', 'SB', 'BB']
  if (playersCount === 5) return ['HJ', 'CO', 'BTN', 'SB', 'BB']
  if (playersCount === 8) return ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
  if (playersCount === 9) return ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
  return ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']
}

export function inferPlayersCountFromGametype(gametype: string): number {
  const id = String(gametype ?? '')
  if (/Hu|2m/i.test(id)) return 2
  if (/3m|Spins/i.test(id)) return 3
  if (/4m/i.test(id)) return 4
  if (/8m/i.test(id)) return 8
  if (/9m/i.test(id)) return 9
  return 6
}
