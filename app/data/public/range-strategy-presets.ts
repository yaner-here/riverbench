import { handClass, parseRange } from './poker.js'
import type { RangeStrategyGrid, RangeStrategyInput } from './range-strategies.ts'

interface RangeStrategyPreset extends Omit<RangeStrategyInput, 'name'> {
  id: string
  name: { zh: string; en: string }
}

function preset(
  spotId: string,
  name: RangeStrategyPreset['name'],
  ranges: Record<string, string>,
): RangeStrategyPreset {
  const grid: RangeStrategyGrid = {}
  for (const [action, range] of Object.entries(ranges)) {
    for (const { a, b, w } of parseRange(range)) {
      const cell = grid[handClass(a, b)] ??= {}
      cell[action] = w
    }
  }
  return { id: spotId, name, gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', spotId, grid }
}

// Editable reference ranges for 6-max cash games with 100 BB stacks.
export const RANGE_STRATEGY_PRESETS: readonly RangeStrategyPreset[] = [
  preset('utg-rfi', { zh: 'UTG 开池参考', en: 'UTG open reference' }, {
    'R2.5': '66+,ATs+,KJs+,QJs,JTs,T9s,A5s:0.5,AJo:0.5,AQo+',
  }),
  preset('co-rfi', { zh: 'CO 开池参考', en: 'CO open reference' }, {
    'R2.5': '44+,A2s+,K9s+,Q9s+,J9s+,T8s+,98s,87s,A9o:0.5,ATo+,KJo+,QJo:0.5',
  }),
  preset('btn-rfi', { zh: 'BTN 开池参考', en: 'BTN open reference' }, {
    'R2.5': '22+,A2s+,K5s+,Q7s+,J7s+,T7s+,97s+,86s+,75s+,65s,54s,A2o+,K9o+,Q9o+,J9o+,T9o,98o:0.5',
  }),
  preset('bb-vs-btn-srp', { zh: 'BB 对 BTN 防守参考', en: 'BB defense vs BTN reference' }, {
    'R10.5': 'QQ+,AKs,AKo,JJ:0.5,TT:0.25,AQs:0.75,AJs:0.5,A5s:0.5,KQs:0.25',
    C: '99,88,77,66,55,44,33,22,JJ:0.5,TT:0.75,AQs:0.25,AJs:0.5,A5s:0.25,KQs:0.75,ATs,A9s,A8s,A7s,A6s,A4s,A3s,A2s,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,AQo,AJo,ATo:0.5,KQo,KJo,QJo:0.5',
  }),
]
