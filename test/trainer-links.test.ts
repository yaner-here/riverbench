import { expect, test } from 'bun:test'
import { buildSolutionsUrl, DEFAULT_TRAINER_SETTINGS, parseTrainerUrlParams } from '../app/actions/practice/public/practice-types.ts'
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

test('URL deep-link parsing & Solutions link building preserve spot parameters', () => {
  const parsed = parseTrainerUrlParams(
    '?gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3s&preflop_actions=F-F-R2.5-F-F-R7-C&fh_trainer_tables=2&potType=3bet',
  )
  expect(parsed.patch.gametype).toBe('Cash6mGeneral_6mNL25R25')
  expect(parsed.patch.depth).toBe('30')
  expect(parsed.patch.tablesCount).toBe(2)
  expect(parsed.patch.preflopAction).toBe('3bet')
  expect(parsed.patch.specificBoard).toEqual(['Ts', '7h', '3s', '', ''])
  expect(parsed.autoStart).toBe(true)

  const studyUrl = buildSolutionsUrl({
    gametype: 'Cash6mGeneral_6mNL50R50',
    depth: '100',
    board: 'As Kd 7c',
    preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-B33',
    historySpot: 2,
  })
  expect(studyUrl).toContain('/solutions?')
  expect(studyUrl).toContain('board=AsKd7c')
  expect(studyUrl).toContain('flop_actions=X-B33')
  expect(studyUrl).toContain('strategy_view=strategy')
})

test('preflop deep links automatically start in the requested seat', () => {
  const pfInit = parseTrainerUrlParams('?fh_start_spot=preflop&preflop_actions=F-F&hero_pos=CO')
  expect(pfInit.patch.startSpot).toBe('preflop')
  expect(pfInit.patch.heroPos).toBe('CO')
  expect(pfInit.autoStart).toBe(true)
})
