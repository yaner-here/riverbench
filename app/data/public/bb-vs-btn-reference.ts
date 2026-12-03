import { strategyRangeText, type RangeStrategyGrid } from './range-strategies.ts'

export const BB_VS_BTN_REFERENCE_SOURCE = 'https://github.com/jensbaagaard/poker-practice#range-data'

// Poker Practice Cash_100_GTO, 6-max cash, no ante, BTN opens to 2.5 BB.
// The BB vs BTN and BTN vs BB 3-bet entries from public/ranges/Cash_100_GTO.json.
// The source sizes BB's 3-bet at 5 × the open and BTN's 4-bet at 2 × the 3-bet.
export const BB_VS_BTN_THREE_BET_SIZE = 12.5

function reference(frequencies: { raise: readonly string[]; call: readonly string[] }) {
  const grid: RangeStrategyGrid = {}
  for (const [action, rows] of Object.entries(frequencies)) {
    for (const entry of rows.join(',').split(',')) {
      const [hand, weight = '1'] = entry.split(':')
      const cell = grid[hand] ??= {}
      cell[action] = Number(weight)
    }
  }
  return {
    grid,
    raiseRange: strategyRangeText(grid, 'raise'),
    callRange: strategyRangeText(grid, 'call'),
    range: strategyRangeText(grid, 'continue'),
  }
}

export const BB_VS_BTN_REFERENCE = reference({
  raise: [
    '66:0.152,77:0.18,99:0.39,54s:0.721,65s,76s:0.78,87s:0.509,98s:0.221',
    'A4o:0.233,A4s:0.108,A5o:0.698,A5s,A7o:0.599,AA,AJo:0.133,AJs:0.634,AKo,AKs,AQo,AQs,ATo:0.25',
    'J5s:0.097,J6s:0.536,J7s:0.211,J9o:0.471,JJ,JTo:0.52,JTs:0.881',
    'K2s:0.388,K3s:0.384,K6s:0.367,K9o:0.641,KJo:0.813,KJs:0.31,KK,KQo:0.221,KQs,KTo:0.527',
    'QJo:0.214,QJs:0.408,QQ,QTo:0.349,T6s:0.639,T9s,TT',
  ],
  call: [
    '22,33,44,55,66:0.848,77:0.82,88,99:0.61,43s,52s,53s,54s:0.279,63s,64s,74s,75s,76s:0.22,85s,86s,87s:0.491,96s,97s,98s:0.779',
    'A2s,A3s,A4o:0.382,A4s:0.892,A5o:0.302,A6s,A7o:0.401,A7s,A8o,A8s,A9o,A9s,AJo:0.867,AJs:0.366,ATo:0.75,ATs',
    'J4s,J5s:0.903,J6s:0.464,J7s:0.789,J8s,J9o:0.529,J9s,JTo:0.48,JTs:0.119',
    'K2s:0.612,K3s:0.616,K4s,K5s,K6s:0.633,K7s,K8s,K9o:0.359,K9s,KJo:0.187,KJs:0.69,KQo:0.779,KTo:0.473,KTs',
    'Q2s,Q3s,Q4s,Q5s,Q6s,Q7s,Q8s,Q9s,QJo:0.786,QJs:0.592,QTo:0.651,QTs,T6s:0.361,T7s,T8s,T9o',
  ],
})

// Every hand with a positive response frequency opens BTN at full weight in this source.
export const BTN_VS_BB_THREE_BET_REFERENCE = reference({
  raise: [
    'A3s:0.297,A4s:0.216,A6s,A7s:0.815,A8s:0.58,AA:0.766,AJo:0.457,AKo,AKs,AQo:0.383',
    'JJ,K5s:0.221,K8s:0.211,K9s:0.353,KK,KQo:0.286,QQ',
  ],
  call: [
    '44:0.289,55:0.573,66,77,88,99,65s:0.447,76s:0.481,87s:0.408,A4s:0.784,A5s,A8s:0.42,A9s,AA:0.234',
    'AJo:0.381,AJs,AQo:0.617,AQs,ATs,J9s:0.651,JTs,K9s:0.503,KJs,KQo:0.714,KQs,KTs,QJs,QTs,T9s,TT',
  ],
})
