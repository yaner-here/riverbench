import { BB_VS_BTN_REFERENCE, BB_VS_BTN_REFERENCE_SOURCE, BB_VS_BTN_THREE_BET_SIZE, BTN_VS_BB_THREE_BET_REFERENCE } from './bb-vs-btn-reference.ts'
import { CASH_6MAX_100BB_CHARTS, CASH_6MAX_100BB_OPENERS, SB_FIRST_IN_SOURCE } from './cash-6max-100bb-reference.ts'
import type { RangeStrategyAction, RangeStrategyGrid, RangeStrategyInput } from './range-strategies.ts'

interface RangeStrategyPreset extends Omit<RangeStrategyInput, 'name'> {
  id: string
  name: { zh: string; en: string }
  actorPos: string
  preflopActions: string
  historySpot: number
  defaultImportAction?: RangeStrategyAction
  raiseAction?: '3-bet' | '4-bet'
}

function preset(
  spotId: string, name: RangeStrategyPreset['name'], actorPos: string,
  preflopActions: string, historySpot: number, grid: RangeStrategyGrid,
): RangeStrategyPreset {
  return {
    id: spotId, name, gametype: 'Cash6mGeneral_6mNL50R50', depth: '100',
    spotId, actorPos, preflopActions, historySpot, grid,
  }
}

export const BB_VS_BTN_PRESET_ID = 'bb-vs-btn-srp'
export const BTN_VS_BB_THREE_BET_PRESET_ID = 'btn-vs-bb-3bet'

export const RANGE_STRATEGY_PRESET_SOURCES = [
  { name: 'UTG–BTN / BB · Poker Practice', url: BB_VS_BTN_REFERENCE_SOURCE },
  { name: 'SB · Solved Hand', url: SB_FIRST_IN_SOURCE },
]

export const RANGE_STRATEGY_PRESETS: readonly RangeStrategyPreset[] = [
  ...CASH_6MAX_100BB_OPENERS.map((seat, index) => preset(
    `${seat.toLowerCase()}-rfi`, { zh: `${seat} 开池参考`, en: `${seat} open reference` }, seat,
    Array<string>(index).fill('F').join('-'), index, CASH_6MAX_100BB_CHARTS[seat].open.grid,
  )),
  {
    ...preset(BB_VS_BTN_PRESET_ID, { zh: 'BB 对 BTN 2.5BB 开池', en: 'BB vs BTN 2.5 BB open' }, 'BB',
      'F-F-F-R2.5-F', 5, BB_VS_BTN_REFERENCE.grid),
    defaultImportAction: 'call',
    raiseAction: '3-bet',
  },
  {
    ...preset(BTN_VS_BB_THREE_BET_PRESET_ID, { zh: 'BTN 对 BB 3-bet', en: 'BTN vs BB 3-bet' }, 'BTN',
      `F-F-F-R2.5-F-R${BB_VS_BTN_THREE_BET_SIZE}`, 6, BTN_VS_BB_THREE_BET_REFERENCE.grid),
    defaultImportAction: 'call',
    raiseAction: '4-bet',
  },
]

export const STUDY_OPENING_PRESETS = RANGE_STRATEGY_PRESETS.filter(p => p.id !== BTN_VS_BB_THREE_BET_PRESET_ID)
