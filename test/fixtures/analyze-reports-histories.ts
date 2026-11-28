import { SAMPLE_POKERSTARS_HAND } from './sample-hand-history.ts'

export const CASH_HAND = SAMPLE_POKERSTARS_HAND
export const SECOND_CASH_HAND = CASH_HAND.replace('#876543210', '#876543220')
export const SHORT_MTT_HAND = CASH_HAND.replace('#876543210', '#876543221')
  .replace('Workbench Demo', 'Workbench MTT')
export const OMAHA_HAND = CASH_HAND.replace('#876543210', '#876543222')
  .replace("Hold'em No Limit", 'Omaha Pot Limit')
  .replaceAll('[As Kd]', '[As Kd 9s 8s]').replaceAll('[Ah Qc]', '[Ah Qc Jc Td]')

function headsUpPrefix(id: number, hero: string) {
  return [
    `PokerStars Hand #${id}: Hold'em No Limit ($0.50/$1.00 USD) - 2025/02/08 19:01:00 ET`,
    "Table 'Workbench Demo' 2-max Seat #1 is the button",
    'Seat 1: A ($100 in chips)', 'Seat 2: B ($100 in chips)',
    'A: posts small blind $0.50', 'B: posts big blind $1', '*** HOLE CARDS ***',
    `Dealt to ${hero} [As Kd]`,
  ]
}

export const LIMP_RERAISE_HAND = [
  ...headsUpPrefix(876543223, 'A'),
  'A: calls $0.50', 'B: raises $3 to $4', 'A: raises $8 to $12', 'B: folds',
  'Uncalled bet ($8) returned to A', 'A collected $8 from pot',
  '*** SUMMARY ***', 'Total pot $8 | Rake $0',
].join('\n')

export const BB_ISO_HAND = [
  ...headsUpPrefix(876543224, 'B'),
  'A: calls $0.50', 'B: raises $3 to $4', 'A: folds',
  'Uncalled bet ($3) returned to B', 'B collected $2 from pot',
  '*** SUMMARY ***', 'Total pot $2 | Rake $0',
].join('\n')

export const MULTIWAY_ALL_IN_HAND = [
  "PokerStars Hand #876543225: Hold'em No Limit ($0.50/$1.00 USD) - 2025/02/08 19:01:00 ET",
  "Table 'Workbench Demo' 3-max Seat #1 is the button",
  'Seat 1: A ($10 in chips)', 'Seat 2: B ($100 in chips)', 'Seat 3: C ($100 in chips)',
  'B: posts small blind $0.50', 'C: posts big blind $1', '*** HOLE CARDS ***', 'Dealt to A [As Ad]',
  'A: raises $9 to $10 and is all-in', 'B: calls $9.50', 'C: calls $9',
  '*** FLOP *** [2s 3h 4d]', 'B: bets $2', 'C: folds', 'Uncalled bet ($2) returned to B',
  '*** TURN *** [2s 3h 4d] [Ks]', '*** RIVER *** [2s 3h 4d Ks] [Kh]',
  '*** SHOW DOWN ***', 'B: shows [Qc Qd]', 'A: shows [As Ad]', 'A collected $30 from pot',
  '*** SUMMARY ***', 'Total pot $30 | Rake $0', 'Board [2s 3h 4d Ks Kh]',
].join('\n')
