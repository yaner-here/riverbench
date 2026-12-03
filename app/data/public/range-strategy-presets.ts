import { CASH_6MAX_100BB_CHARTS, CASH_6MAX_100BB_OPENERS } from './cash-6max-100bb-reference.ts'
import type { RangeStrategyGrid, RangeStrategyInput } from './range-strategies.ts'

interface RangeStrategyPreset extends Omit<RangeStrategyInput, 'name'> {
  id: string
  name: { zh: string; en: string }
  actorPos: string
  preflopActions: string
  historySpot: number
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

export const RANGE_STRATEGY_PRESETS: readonly RangeStrategyPreset[] =
  CASH_6MAX_100BB_OPENERS.map((seat, index) => preset(
    `${seat.toLowerCase()}-rfi`, { zh: `${seat} 开池参考`, en: `${seat} open reference` }, seat,
    Array<string>(index).fill('F').join('-'), index, CASH_6MAX_100BB_CHARTS[seat].open.grid,
  ))
