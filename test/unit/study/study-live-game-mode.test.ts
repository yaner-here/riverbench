import { expect, test } from 'bun:test'

import { DEFAULT_GAME_MODES, withOfflineGameModes } from '../../../app/features/study/public/game-modes/catalog.ts'
import { getStudyGameModeDestination, parseStudySearchParams } from '../../../app/features/study/public/url.ts'
import { simulateHandProgression } from '../../../app/data/public/hand-progression.ts'

const nl100 = '?gametype=Cash6mGeneral_6mNL100R100&depth=100'
const nl50 = DEFAULT_GAME_MODES.find(({ id }) => id === 'Cash6mGeneral_6mNL50R50')!
const fourMax = DEFAULT_GAME_MODES.find(({ id }) => id === 'Cash4mGeneral_4mNL50R50')!

test('Study retains live game modes and merges available offline node counts', () => {
  const nl50Offline = { ...nl50, nodeCount: 49, spotCount: 13 }
  const offlineOnly = { ...nl50Offline, id: 'offline-only' }
  expect(withOfflineGameModes([])).toEqual(DEFAULT_GAME_MODES)
  const modes = withOfflineGameModes([nl50Offline, offlineOnly])
  expect(modes.filter(({ id }) => id === nl50.id)).toEqual([nl50Offline])
  expect(modes).toContain(offlineOnly)
  expect(modes).toContain(fourMax)
  expect(fourMax.nodeCount).toBe(0)
})

test('Study game mode selection respects history reset and resets incompatible seats', () => {
  const current = parseStudySearchParams(`${nl100}&preflop_actions=F&history_spot=1`, 'strategy')
  const retained = getStudyGameModeDestination(current, nl50, false)
  expect(retained).toMatchObject({ gametype: nl50.id, preflopActions: 'F', historySpot: 1 })
  expect(simulateHandProgression(retained).actorPos).toBe('HJ')
  const reset = getStudyGameModeDestination(current, nl50, true)
  expect(reset).toMatchObject({ gametype: nl50.id, preflopActions: '', historySpot: 0 })
  expect(simulateHandProgression(reset).actorPos).toBe('UTG')
  expect(getStudyGameModeDestination(current, fourMax, false)).toMatchObject({
    gametype: fourMax.id, preflopActions: '', historySpot: 0,
  })
})

test('Study game mode selection retains a compatible postflop decision', () => {
  const current = parseStudySearchParams(
    `${nl100}&board=AsAhAd9c7s&preflop_actions=F-F-F-R2.5-F-C&flop_actions=X-X&turn_actions=X-X&river_actions=X&history_spot=5`,
    'strategy',
  )
  const retained = getStudyGameModeDestination(current, nl50, false)
  expect(retained).toMatchObject({
    gametype: nl50.id,
    board: 'AsAhAd9c7s',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-X',
    turnActions: 'X-X',
    riverActions: 'X',
    historySpot: 5,
  })
  expect(simulateHandProgression(retained).actorPos).toBe('BTN')
})
