import { grid as handClasses } from './poker.js'
import { strategyRangeText, type RangeStrategyGrid } from './range-strategies.ts'

// GTO MAX AI, 2026-10-16. Free to use and share with attribution.
// Source data: https://gtomax.ai/free-poker-rta-charts/charts.json
export const CASH_6MAX_100BB_SOURCE = 'https://gtomax.ai/free-poker-rta-charts/'

export const CASH_6MAX_100BB_OPENERS = ['UTG', 'HJ', 'CO', 'BTN', 'SB'] as const

type Opener = (typeof CASH_6MAX_100BB_OPENERS)[number]

function chart(raiseToBb: number, rows: readonly string[]) {
  const grid: RangeStrategyGrid = {}
  const decisions = rows.join('')
  for (const [index, hand] of handClasses.entries()) {
    const action = decisions[index]
    if (action === 'R') grid[hand] = { [`R${raiseToBb}`]: 1 }
    if (action === 'C') grid[hand] = { C: 1 }
  }
  return {
    raiseToBb,
    grid,
    range: strategyRangeText(grid, 'continue'),
    callRange: strategyRangeText(grid, 'call'),
  }
}

// Rows and columns run A through 2. Pairs sit on the diagonal, suited hands above it,
// and offsuit hands below it. R = raise, C = call, F = fold.
export const CASH_6MAX_100BB_CHARTS = {
  UTG: {
    open: chart(2.5, [
      'RRRRRFFFFRRRR', // A
      'RRRRRFFFFFFFF', // K
      'RRRRRFFFFFFFF', // Q
      'RFFRRFFFFFFFF', // J
      'FFFFRRFFFFFFF', // T
      'FFFFFRRFFFFFF', // 9
      'FFFFFFRFFFFFF', // 8
      'FFFFFFFRFFFFF', // 7
      'FFFFFFFFRFFFF', // 6
      'FFFFFFFFFRFFF', // 5
      'FFFFFFFFFFRFF', // 4
      'FFFFFFFFFFFRF', // 3
      'FFFFFFFFFFFFR', // 2
    ]),
    bbDefense: chart(12.5, [
      'RRRCCCCCCRRCC', // A
      'RRCCCCCCCCFFF', // K
      'RRRCCCFFFFFFF', // Q
      'CFFCCCFFFFFFF', // J
      'FFFFCCCCFFFFF', // T
      'FFFFFCCCCFFFF', // 9
      'FFFFFFCRCCFFF', // 8
      'FFFFFFFCRCFFF', // 7
      'FFFFFFFFCRCFF', // 6
      'FFFFFFFFFCRCF', // 5
      'FFFFFFFFFFCCF', // 4
      'FFFFFFFFFFFCF', // 3
      'FFFFFFFFFFFFC', // 2
    ]),
  },
  HJ: {
    open: chart(2.5, [
      'RRRRRRRRRRRRR', // A
      'RRRRRRFFFFFFF', // K
      'RRRRRRFFFFFFF', // Q
      'RRFRRRFFFFFFF', // J
      'RFFFRRRFFFFFF', // T
      'FFFFFRRFFFFFF', // 9
      'FFFFFFRRFFFFF', // 8
      'FFFFFFFRFFFFF', // 7
      'FFFFFFFFRFFFF', // 6
      'FFFFFFFFFRFFF', // 5
      'FFFFFFFFFFRFF', // 4
      'FFFFFFFFFFFRF', // 3
      'FFFFFFFFFFFFR', // 2
    ]),
    bbDefense: chart(12.5, [
      'RRRCCCCCCRRCC', // A
      'RRCCCCCCCCCCF', // K
      'RRRCCCCFFFFFF', // Q
      'CCCCCCCFFFFFF', // J
      'CFFFCCCCFFFFF', // T
      'FFFFFCCCCFFFF', // 9
      'FFFFFFCRCCFFF', // 8
      'FFFFFFFCRCFFF', // 7
      'FFFFFFFFCRCFF', // 6
      'FFFFFFFFFCRCF', // 5
      'FFFFFFFFFFCCF', // 4
      'FFFFFFFFFFFCF', // 3
      'FFFFFFFFFFFFC', // 2
    ]),
  },
  CO: {
    open: chart(2.5, [
      'RRRRRRRRRRRRR', // A
      'RRRRRRRRRRFFF', // K
      'RRRRRRRFFFFFF', // Q
      'RRRRRRRFFFFFF', // J
      'RRFFRRRFFFFFF', // T
      'RFFFFRRRFFFFF', // 9
      'RFFFFFRRFFFFF', // 8
      'FFFFFFFRRFFFF', // 7
      'FFFFFFFFRRFFF', // 6
      'FFFFFFFFFRRFF', // 5
      'FFFFFFFFFFRFF', // 4
      'FFFFFFFFFFFRF', // 3
      'FFFFFFFFFFFFR', // 2
    ]),
    bbDefense: chart(12.5, [
      'RRRCCCCCCRRRR', // A
      'RRCCCCCCCCCCC', // K
      'RRRCCCCCCCCFF', // Q
      'RCCRCCCFFFFFF', // J
      'CCFCRCCCFFFFF', // T
      'CFFFFCCCCFFFF', // 9
      'FFFFFFCRCCFFF', // 8
      'FFFFFFFCRCCFF', // 7
      'FFFFFFFFCRCCF', // 6
      'FFFFFFFFFCRCF', // 5
      'FFFFFFFFFFCCF', // 4
      'FFFFFFFFFFFCF', // 3
      'FFFFFFFFFFFFC', // 2
    ]),
  },
  BTN: {
    open: chart(2.5, [
      'RRRRRRRRRRRRR', // A
      'RRRRRRRRRRRRR', // K
      'RRRRRRRRRRRFF', // Q
      'RRRRRRRRRFFFF', // J
      'RRRRRRRRRFFFF', // T
      'RRRRRRRRRRFFF', // 9
      'RRFFFRRRRRFFF', // 8
      'RFFFFFFRRRFFF', // 7
      'RFFFFFFFRRRFF', // 6
      'RFFFFFFFFRRFF', // 5
      'RFFFFFFFFFRFF', // 4
      'RFFFFFFFFFFRF', // 3
      'RFFFFFFFFFFFR', // 2
    ]),
    bbDefense: chart(12.5, [
      'RRRRCCCCCRRRR', // A
      'RRRRCCCCCCCCC', // K
      'RRRRCCCCCCCCC', // Q
      'RCCRRCCCCCCFF', // J
      'CCCCRRCCCFFFF', // T
      'CCFCCRRCCFFFF', // 9
      'CFFFFFCRCCFFF', // 8
      'RFFFFFFCRCCFF', // 7
      'RFFFFFFFCRCCF', // 6
      'RFFFFFFFFCRCF', // 5
      'FFFFFFFFFFCCF', // 4
      'FFFFFFFFFFFCF', // 3
      'FFFFFFFFFFFFC', // 2
    ]),
  },
  SB: {
    open: chart(3, [
      'RRRRRRRRRRRRR', // A
      'RRRRRRRRRRRRR', // K
      'RRRRRRRRRRRFF', // Q
      'RRRRRRRRRRFFF', // J
      'RRRRRRRRRFFFF', // T
      'RRRRRRRRRFFFF', // 9
      'RRFFFRRRRRFFF', // 8
      'RFFFFFFRRRRFF', // 7
      'RFFFFFFFRRRFF', // 6
      'RFFFFFFFFRRRF', // 5
      'RFFFFFFFFFRRF', // 4
      'RFFFFFFFFFFRF', // 3
      'RFFFFFFFFFFFR', // 2
    ]),
    bbDefense: chart(15, [
      'RRRRRCCCCRRRR', // A
      'RRRRRCCCCCCCC', // K
      'RRRRRCCCCCCCC', // Q
      'RCCRRCCCCCCCC', // J
      'CCCCRRCCCCCCC', // T
      'CCCCCRRCCCFFF', // 9
      'CCFFCCCRCCCFF', // 8
      'RFFFFFCCRCCFF', // 7
      'RFFFFFFCCRCCF', // 6
      'RFFFFFFFCCRCC', // 5
      'RFFFFFFFFFCCC', // 4
      'RFFFFFFFFFFCC', // 3
      'RFFFFFFFFFFFC', // 2
    ]),
  },
} satisfies Record<Opener, { open: ReturnType<typeof chart>; bbDefense: ReturnType<typeof chart> }>

export function cash6Max100BbChart(seat: string) {
  return Object.hasOwn(CASH_6MAX_100BB_CHARTS, seat) ? CASH_6MAX_100BB_CHARTS[seat as Opener] : undefined
}
