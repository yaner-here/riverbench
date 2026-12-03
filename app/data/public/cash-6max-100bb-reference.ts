import { grid as handClasses } from './poker.js'
import { strategyRangeText, type RangeStrategyGrid } from './range-strategies.ts'

// BB defense tables: GTO MAX AI, 2026-10-16. Free to use and share with attribution.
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
// Open frequencies: Poker Practice, Cash_100_GTO (six-handed LJ is UTG here).
// https://github.com/jensbaagaard/poker-practice/blob/449993f78d995c77b72d0bcac418a8507dd6f783/public/ranges/Cash_100_GTO.json
// Each token is a published raise probability. The remaining mass folds in this raise-first-in tree.
function openingChart(raiseToBb: number, rows: readonly string[]) {
  const grid: RangeStrategyGrid = {}
  for (const token of rows.join(' ').split(' ')) {
    const [hand, weight] = token.split(':')
    grid[hand!] = { [`R${raiseToBb}`]: Number(weight ?? 1) }
  }
  const raiseRange = strategyRangeText(grid, 'raise')
  return { raiseToBb, grid, range: raiseRange, raiseRange, callRange: '' }
}

export const SB_FIRST_IN_SOURCE = 'https://www.solvedhand.com/charts/sb-sb-first-in-100bb'

// Solved Hand's 100 BB chipEV model with no ante. Each pair is raise/limp in
// whole percent, in hand-matrix order. Unallocated weight folds.
function smallBlindChart(rows: readonly string[]) {
  const grid: RangeStrategyGrid = {}
  const weights = rows.join(' ').split(' ')
  for (const [i, hand] of handClasses.entries()) {
    const [raise, call] = weights[i]!.split('/').map(Number)
    const cell: Record<string, number> = {}
    if (raise) cell.raise = raise / 100
    if (call) cell.C = call / 100
    if (raise || call) grid[hand] = cell
  }
  return { raiseToBb: 3, grid, range: strategyRangeText(grid, 'continue'),
    raiseRange: strategyRangeText(grid, 'raise'), callRange: strategyRangeText(grid, 'call') }
}

export const CASH_6MAX_100BB_CHARTS = {
  UTG: {
    open: openingChart(2.5, [
      '55:0.169 66:0.344 77:0.367 88 99 65s:0.293 76s:0.134 A2s A3s A4s',
      'A5s A6s A7s A8s A9s AA AJo AJs AKo AKs',
      'AQo AQs ATo ATs JJ JTs K5s:0.986 K7s:0.501 K8s K9s',
      'KJo KJs KK KQo KQs KTo:0.366 KTs QJo:0.323 QJs QQ',
      'QTs T9s:0.301 TT',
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
    open: openingChart(2.5, [
      '44:0.115 55:0.727 66 77 88 99 54s:0.114 65s:0.274 76s:0.231 A2s',
      'A3s A4s A5o:0.348 A5s A6s A7s A8o:0.264 A8s A9o:0.779 A9s',
      'AA AJo AJs AKo AKs AQo AQs ATo ATs J9s',
      'JJ JTs K4s:0.188 K5s K6s K7s K8s K9s KJo KJs',
      'KK KQo KQs KTo KTs Q8s:0.568 Q9s QJo QJs QQ',
      'QTo:0.131 QTs T9s:0.669 TT',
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
    open: openingChart(2.5, [
      '44 55 66 77 88 99 54s:0.248 65s:0.362 76s:0.281 87s:0.145',
      '98s:0.424 A2s A3s A4s A5o A5s A6s A7o:0.626 A7s A8o',
      'A8s A9o A9s AA AJo AJs AKo AKs AQo AQs',
      'ATo ATs J7s:0.177 J8s J9s JJ JTo JTs K3s K4s',
      'K5s K6s K7s K8s K9s KJo KJs KK KQo KQs',
      'KTo KTs Q5s:0.052 Q6s Q7s:0.617 Q8s Q9s QJo QJs QQ',
      'QTo QTs T8s T9s TT',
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
    open: openingChart(2.5, [
      '22:0.754 33 44 55 66 77 88 99 54s:0.904 65s',
      '75s 76s 86s 87s 96s:0.328 97s 98s A2s A3o A3s',
      'A4o A4s A5o A5s A6o A6s A7o A7s A8o A8s',
      'A9o A9s AA AJo AJs AKo AKs AQo AQs ATo',
      'ATs J4s J5s J6s J7s J8s J9o J9s JJ JTo',
      'JTs K2s K3s K4s K5s K6s K7o:0.293 K7s K8o K8s',
      'K9o K9s KJo KJs KK KQo KQs KTo KTs Q3s',
      'Q4s Q5s Q6s Q7s Q8s Q9o Q9s QJo QJs QQ',
      'QTo QTs T6s T7s T8o:0.737 T8s T9o T9s TT',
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
    open: smallBlindChart([
      '50/50 55/45 95/5 95/5 100/0 100/0 100/0 100/0 100/0 100/0 100/0 80/20 55/45',
      '5/95 15/85 70/30 100/0 100/0 100/0 65/35 10/90 0/100 0/100 0/100 0/100 90/10',
      '15/85 60/40 45/55 100/0 100/0 85/15 0/100 5/95 0/100 0/100 15/85 0/100 0/100',
      '95/5 100/0 45/55 60/40 95/5 65/35 0/100 0/100 15/85 0/100 0/100 0/100 0/100',
      '100/0 40/60 0/100 0/100 55/45 15/85 0/100 0/100 0/100 0/100 0/100 0/100 0/100',
      '80/20 100/0 95/5 55/45 0/100 50/50 0/100 0/100 0/100 0/100 0/95 0/55 0/0',
      '10/90 100/0 10/90 0/100 5/95 0/100 75/25 0/100 0/100 0/100 0/25 0/0 0/0',
      '30/70 100/0 0/100 0/100 0/100 0/100 0/100 80/20 0/100 0/95 0/0 0/0 0/0',
      '40/60 70/30 0/100 0/100 0/100 0/100 0/40 0/0 70/30 0/100 0/0 0/0 0/0',
      '25/75 0/100 0/100 0/100 0/20 0/0 0/0 0/0 0/0 60/40 0/35 0/0 0/0',
      '40/60 0/100 0/100 0/100 0/0 0/0 0/0 0/0 0/0 0/0 80/20 0/0 0/0',
      '75/25 0/100 0/100 0/100 0/0 0/0 0/0 0/0 0/0 0/0 0/0 95/5 0/0',
      '90/10 0/100 0/100 0/100 0/0 0/0 0/0 0/0 0/0 0/0 0/0 0/0 95/5',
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
