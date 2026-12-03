import { expect, test } from 'bun:test'
import { buildSolutionsUrl, parseTrainerUrlParams } from '../../../app/features/practice/public/trainer/links.ts'
import { DEFAULT_TRAINER_SETTINGS } from '../../../app/features/practice/public/trainer/settings/model.ts'
import { pickSpotBlueprint } from '../../../app/features/practice/public/trainer/engine.ts'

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
  const { patch, autoStart } = parseTrainerUrlParams('?fh_start_spot=preflop&depth=40&preflop_actions=F-F&hero_pos=CO&history_spot=2')
  expect(autoStart).toBe(true)
  expect(patch).toMatchObject({ startSpot: 'preflop', heroPos: 'CO' })
  expect(pickSpotBlueprint({ ...DEFAULT_TRAINER_SETTINGS, ...patch }, [])).toMatchObject({
    depth: '40', preflopActions: 'F-F', historySpot: 2, actorPos: 'CO',
  })
  const root = parseTrainerUrlParams('?fh_start_spot=custom_spot&depth=40&history_spot=0').patch
  expect(pickSpotBlueprint({ ...DEFAULT_TRAINER_SETTINGS, ...root }, [])).toMatchObject({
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
  expect(studyUrl.startsWith('/study/strategy?')).toBe(true)
  expect(studyUrl).toContain('board=AsKd7c')
  expect(studyUrl).toContain('flop_actions=X-B33')
  expect(studyUrl).toContain('strategy_view=strategy')
})
