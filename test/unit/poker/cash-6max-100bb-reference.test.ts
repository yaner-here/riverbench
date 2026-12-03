import { expect, test } from 'bun:test'
import { studyHoldemSeatRanges, type StudyRangesByStreet } from '../../../app/features/study/public/ranges/range-overview.tsx'
import { CASH_6MAX_100BB_CHARTS as charts, CASH_6MAX_100BB_OPENERS as openers } from '../../../app/data/public/cash-6max-100bb-reference.ts'
import { analyzePreflopActions, simulateHandProgression } from '../../../app/data/public/hand-progression.ts'
import { parseRange } from '../../../app/data/public/poker.js'
import { BB_VS_BTN_PRESET_ID, RANGE_STRATEGY_PRESETS, STUDY_OPENING_PRESETS, BTN_VS_BB_THREE_BET_PRESET_ID } from '../../../app/data/public/range-strategy-presets.ts'
import { BB_VS_BTN_REFERENCE, BTN_VS_BB_THREE_BET_REFERENCE } from '../../../app/data/public/bb-vs-btn-reference.ts'
import { studyHoldemPresetRange } from '../../../app/data/public/study-holdem-ranges.ts'
import { parseRangeStrategyGrid, strategyRangeText } from '../../../app/data/public/range-strategies.ts'

const context = { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100' }

test('6-max 100 BB templates retain the published action combo counts and legal starting nodes', () => {
  expect(RANGE_STRATEGY_PRESETS.map(({ actorPos }) => actorPos)).toEqual([...openers, 'BB', 'BTN'])
  const expected = [
    [256, 86, 204],
    [334, 86, 256],
    [394, 118, 288],
    [574, 188, 342],
    [958, 236, 458],
  ]
  for (const [index, seat] of openers.entries()) {
    const { open, bbDefense } = charts[seat]
    expect([
      parseRange(open.range).length,
      parseRange(strategyRangeText(bbDefense.grid, 'raise')).length,
      parseRange(bbDefense.callRange).length,
    ]).toEqual(expected[index]!)
  }
  for (const preset of RANGE_STRATEGY_PRESETS) {
    expect(() => parseRangeStrategyGrid(preset.grid)).not.toThrow()
    const node = analyzePreflopActions(preset.preflopActions, 6, Number(preset.depth), preset.gametype)
    expect(node.invalidAction).toBeUndefined()
    expect(node.actorPos).toBe(preset.actorPos)
    expect(node.steps).toHaveLength(preset.historySpot)
  }
})

test('Study uses BB’s 3-bet and BTN’s actual call ranges on the matching heads-up line', () => {
  const nl25 = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30' }
  const drafts: StudyRangesByStreet = { preflop: {}, flop: {}, turn: {}, river: {} }
  const preset = RANGE_STRATEGY_PRESETS.find(({ id }) => id === BTN_VS_BB_THREE_BET_PRESET_ID)!
  expect(preset.grid.A4s).toEqual({ raise: 0.216, call: 0.784 })
  expect(strategyRangeText(preset.grid, 'call')).toBe(BTN_VS_BB_THREE_BET_REFERENCE.callRange)
  for (const [mode, preflopActions] of [[context, preset.preflopActions], [nl25, 'F-F-F-R2.5-F-R8'], [nl25, 'F-F-F-R2.5-F-R10']] as const) {
    const pending = simulateHandProgression({ ...mode, preflopActions })
    expect(studyHoldemSeatRanges(pending, drafts, mode)).toEqual({ BTN: charts.BTN.open.range, BB: BB_VS_BTN_REFERENCE.raiseRange })
    const called = simulateHandProgression({ ...mode, preflopActions: `${preflopActions}-C`, board: 'Ts7h3s' })
    expect(studyHoldemSeatRanges(called, drafts, mode)).toEqual({ BTN: BTN_VS_BB_THREE_BET_REFERENCE.callRange, BB: BB_VS_BTN_REFERENCE.raiseRange })
  }
  for (const line of ['F-F-F-R2.5-C-R10-C-F', 'F-F-F-R2.5-F-RAI-C', 'F-F-F-R2.5-F-R8-R18-C']) {
    const preflop = analyzePreflopActions(line, 6, 30, nl25.gametype)
    expect(preflop.invalidAction).toBeUndefined()
    expect(studyHoldemPresetRange(preflop, 'BB', nl25)).toBeUndefined()
    expect(studyHoldemPresetRange(preflop, 'BTN', nl25)).toBeUndefined()
  }
})

test('Study and the preset library share the sourced BB mix for a clean 2.5 BB BTN open', () => {
  const spot = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30' }
  const drafts: StudyRangesByStreet = { preflop: {}, flop: {}, turn: {}, river: {} }
  const preset = RANGE_STRATEGY_PRESETS.find(({ id }) => id === BB_VS_BTN_PRESET_ID)!
  const { preflopActions } = preset
  expect(preset.defaultImportAction).toBe('call')
  expect(strategyRangeText(preset.grid, 'call')).toBe(BB_VS_BTN_REFERENCE.callRange)
  expect(strategyRangeText(preset.grid, 'continue')).toBe(BB_VS_BTN_REFERENCE.range)
  expect(preset.grid.AA).toEqual({ raise: 1 })
  for (const mode of [spot, context]) {
    const decision = simulateHandProgression({ ...mode, preflopActions })
    const called = simulateHandProgression({ ...mode, preflopActions: `${preflopActions}-C`, board: 'Ts7h3s' })
    expect(studyHoldemSeatRanges(decision, drafts, mode).BB).toBe(BB_VS_BTN_REFERENCE.range)
    expect(studyHoldemSeatRanges(called, drafts, mode).BB).toBe(BB_VS_BTN_REFERENCE.callRange)
  }
  expect(BB_VS_BTN_REFERENCE.range).toContain('A4o:0.615')
  expect(BB_VS_BTN_REFERENCE.callRange).toContain('A4o:0.382')

  const larger = simulateHandProgression({ ...spot, preflopActions: 'F-F-F-R3-F' })
  expect(studyHoldemSeatRanges(larger, drafts, spot).BB).toBe('*')
  drafts.flop.BB = 'AA'
  const called = simulateHandProgression({ ...spot, preflopActions: `${preflopActions}-C`, board: 'Ts7h3s' })
  expect(studyHoldemSeatRanges(called, drafts, spot).BB).toBe('AA')
})

test('Study shares the five opening presets and selects BB defense by the preflop action', () => {
  const drafts: StudyRangesByStreet = { preflop: {}, flop: {}, turn: {}, river: {} }
  const opening = simulateHandProgression(context)
  const defaults = studyHoldemSeatRanges(opening, drafts, context)
  expect(Object.keys(defaults).sort()).toEqual(['BB', 'BTN', 'CO', 'HJ', 'SB', 'UTG'])
  for (const [i, seat] of openers.entries()) {
    expect(defaults[seat]).toBe(charts[seat].open.range)
    const opened = simulateHandProgression({ ...context, preflopActions: [...Array(i).fill('F'), 'R2.5'].join('-') })
    expect(studyHoldemSeatRanges(opened, drafts, context)[seat]).toBe(charts[seat].open.raiseRange)
  }
  expect(defaults.BB).toBe(BB_VS_BTN_REFERENCE.callRange)

  const vsCo = 'F-F-R2.5-F-F'
  const bbDecision = simulateHandProgression({ ...context, preflopActions: vsCo })
  expect(studyHoldemSeatRanges(bbDecision, drafts, context).BB).toBe('*')
  const bbCalled = simulateHandProgression({ ...context, preflopActions: `${vsCo}-C`, board: 'AsKd7c' })
  expect(studyHoldemSeatRanges(bbCalled, drafts, context).BB).toBe(charts.CO.bbDefense.callRange)

  const short = { ...context, depth: '30' }
  expect(studyHoldemSeatRanges(simulateHandProgression(short), drafts, short).UTG).toBe('*')
  drafts.preflop.UTG = 'AA'
  expect(studyHoldemSeatRanges(opening, drafts, context).UTG).toBe('AA')
})

test('Study has six seat charts and keeps real raise, limp, call and fold frequencies', () => {
  expect(STUDY_OPENING_PRESETS.map(p => p.actorPos)).toEqual([...openers, 'BB'])
  expect(charts.BTN.open.grid['22']).toEqual({ 'R2.5': 0.754 })
  expect(charts.SB.open.grid.AA).toEqual({ raise: 0.5, C: 0.5 })
  const limp = analyzePreflopActions('F-F-F-F-C-X', 6, 100, context.gametype)
  expect(studyHoldemPresetRange(limp, 'SB', context)).toBe(charts.SB.open.callRange)
})
