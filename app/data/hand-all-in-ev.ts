type ReplayAction = {
  street: string
  player: string
  type: string
  allIn?: boolean
  shownCards?: string[]
}

const bettingStreets = ['preflop', 'flop', 'turn', 'river']
const commitments = new Set(['call', 'bet', 'raise'])
const participantActions = new Set([...commitments, 'check', 'fold', 'ante', 'small-blind', 'big-blind', 'dead-blind', 'straddle'])

/** Undefined means the observed result needs no adjustment. Null means equity is unavailable. */
export function resolveAllInEvSpot(
  actions: ReplayAction[],
  hero: string,
  hole: string[],
  board: string[],
  rawText: string,
): { villain: string[]; board: string[] } | null | undefined {
  const lock = actions.find((action) =>
    action.allIn && commitments.has(action.type) && bettingStreets.slice(0, -1).includes(action.street),
  )
  if (!lock || actions.some((action) => action.player === hero && action.type === 'fold')) return undefined

  const lockStreet = bettingStreets.indexOf(lock.street)
  const contenders = new Set<string>()
  const foldedByLock = new Set<string>()
  const folded = new Set<string>()
  for (const action of actions) {
    if (participantActions.has(action.type)) contenders.add(action.player)
    const street = bettingStreets.indexOf(action.street)
    if (action.type === 'fold') {
      folded.add(action.player)
      if (street >= 0 && street <= lockStreet) foldedByLock.add(action.player)
    }
  }

  if (![...contenders].some((player) => player !== hero && !folded.has(player))) return undefined
  for (const player of foldedByLock) contenders.delete(player)
  if (hole.length !== 2 || contenders.size !== 2 || !contenders.has(hero)) return null
  if (actions.some((action) => bettingStreets.indexOf(action.street) > lockStreet && commitments.has(action.type)) ||
    /^(?:Total pot .*\bside pot\b|.+ collected .+ from side pot\b)/im.test(rawText)) return null

  const opponent = [...contenders].find((player) => player !== hero)
  const villain = actions.find((action) => action.type === 'show' && action.player === opponent)?.shownCards
  const boardCount = [0, 3, 4][lockStreet]!
  if (villain?.length !== 2 || board.length < boardCount) return null
  return { villain, board: board.slice(0, boardCount) }
}

/** Preserve unknown EV in SQLite even though the legacy numeric column is required. */
export function markAllInEvUnavailable(replayJson: string): string {
  try {
    const replay = JSON.parse(replayJson)
    if (replay?.allInEvUnavailable === true) return replayJson
    return JSON.stringify({ ...replay, allInEvUnavailable: true })
  } catch {
    return JSON.stringify({ rawReplay: replayJson, allInEvUnavailable: true })
  }
}

/** Interpret replay data saved before unavailable All-in EV was tracked. */
export function readStoredAllInEv(value: number, replayJson: string, hero: string, rawText: string): number | null {
  if (!/"allInEvUnavailable":\s*true|"allIn":\s*true/.test(replayJson)) return value
  try {
    const replay = JSON.parse(replayJson) as {
      allInEvUnavailable?: boolean
      steps?: ReplayAction[]
      hole?: string[]
      board?: string[]
    }
    if (replay.allInEvUnavailable !== undefined) return replay.allInEvUnavailable ? null : value
    return resolveAllInEvSpot(replay.steps ?? [], hero, replay.hole ?? [], replay.board ?? [], rawText) === null ? null : value
  } catch {
    return null
  }
}

export function addKnownEv(sum: number | null, value: number | null) {
  return sum === null || value === null ? null : sum + value
}

export function roundKnownEv(value: number | null) {
  return value === null ? null : Number(value.toFixed(2))
}
