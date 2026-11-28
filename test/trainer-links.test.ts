import { expect, test } from 'bun:test'
import { DEFAULT_TRAINER_SETTINGS, parseTrainerUrlParams } from '../app/actions/practice/public/practice-types.ts'
import { pickSpotBlueprint } from '../app/actions/practice/public/trainer-engine.ts'

test('a study link uses its requested stack depth and action node', () => {
  const { patch } = parseTrainerUrlParams(
    '?fh_start_spot=custom_spot&depth=40&board=AsKd7c4h&preflop_actions=F-F-R2.5-R7.5-F-F-C&flop_actions=X-B33-C&turn_actions=X&history_spot=4&fh_groups=BTN_vs_CO&fh_groups_selection=manual',
  )
  expect(pickSpotBlueprint({ ...DEFAULT_TRAINER_SETTINGS, ...patch }, [])).toMatchObject({
    depth: '40',
    preflopActions: 'F-F-R2.5-R7.5-F-F-C',
    flopActions: 'X-B33-C',
    turnActions: 'X',
    historySpot: 4,
    actorPos: 'BTN',
    villainPos: 'CO',
  })
  expect(patch.manualHands).toBeUndefined()
})

test('a linked preflop action and an empty preflop root remain exact', () => {
  const settingsFor = (query: string) => ({ ...DEFAULT_TRAINER_SETTINGS, ...parseTrainerUrlParams(query).patch })
  expect(pickSpotBlueprint(settingsFor('?fh_start_spot=preflop&depth=40&preflop_actions=F-F&hero_pos=CO&history_spot=2'), [])).toMatchObject({
    depth: '40', preflopActions: 'F-F', historySpot: 2, actorPos: 'CO',
  })
  expect(pickSpotBlueprint(settingsFor('?fh_start_spot=custom_spot&depth=40&history_spot=0'), [])).toMatchObject({
    depth: '40', preflopActions: '', historySpot: 0,
  })
})
