import { expect, test } from 'bun:test'

import { DEFAULT_GAME_MODES } from '../app/actions/study/public/study-gmf.ts'
import { getStudyGameModeDestination, parseStudySearchParams } from '../app/actions/study/public/study-url.ts'

const nl100 = '?gametype=Cash6mGeneral_6mNL100R100&depth=100'
const nl50 = DEFAULT_GAME_MODES.find(({ id }) => id === 'Cash6mGeneral_6mNL50R50')!
const fourMax = DEFAULT_GAME_MODES.find(({ id }) => id === 'Cash4mGeneral_4mNL50R50')!

test('Study game mode selection respects history reset and resets incompatible seats', () => {
  const current = parseStudySearchParams(`${nl100}&preflop_actions=F&history_spot=1`, 'strategy')
  expect(getStudyGameModeDestination(current, nl50, false)).toMatchObject({
    history: 'retained',
    location: { gametype: nl50.id, preflopActions: 'F', historySpot: 1 },
    progression: { actorPos: 'HJ' },
  })
  expect(getStudyGameModeDestination(current, nl50, true)).toMatchObject({
    history: 'reset',
    location: { gametype: nl50.id, preflopActions: '', historySpot: 0 },
    progression: { actorPos: 'UTG' },
  })
  expect(getStudyGameModeDestination(current, fourMax, false)).toMatchObject({
    history: 'incompatible',
    location: { gametype: fourMax.id, preflopActions: '', historySpot: 0 },
  })
})

test('Study game mode selection retains a compatible postflop decision', () => {
  const current = parseStudySearchParams(
    `${nl100}&board=AsAhAd9c7s&preflop_actions=F-F-F-R2.5-F-C&flop_actions=X-X&turn_actions=X-X&river_actions=X&history_spot=5`,
    'strategy',
  )
  expect(getStudyGameModeDestination(current, nl50, false)).toMatchObject({
    history: 'retained',
    location: {
      gametype: nl50.id,
      board: 'AsAhAd9c7s',
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: 'X-X',
      turnActions: 'X-X',
      riverActions: 'X',
      historySpot: 5,
    },
    progression: { actorPos: 'BTN' },
  })
})
