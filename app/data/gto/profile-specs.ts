import { RAKE_SCHEDULES } from '../public/cash-study-rake.ts'
import { maxPreflopSizeChips, maxPreflopSizeOverrides, maxPreflopSizes, validatePreflopSizeHistory, type PreflopSizeOverride } from './preflop-sizes.ts'
import { NL25_LIMP_PROFILE, NL25_RAKE, NL25_LIMP_RAKE, NL25_SB_COMPLETE_PROFILE } from '../public/nl25-game-modes.ts'

export type VariantKind = 'nlhe' | 'plo4' | 'plo5'
export type FormatKind = 'cash' | 'tournament' | 'spin' | 'heads_up_sng'
export type TableRuleKind = 'regular' | 'ante' | 'straddle_ante' | 'pko'
export type UtilityKind = 'chip_ev' | 'icm' | 'pko' | 'chip_ev_pko'
export type TreeStyleKind = 'General' | 'Simple' | 'Research' | 'SingleSize'
export type AlgorithmKind = 'vanilla' | 'cfr_plus' | 'dcfr'
export type ContinuationModeKind = 'full' | 'compact_trunk'

export type SizeSpec =
  | { kind: 'to'; chips: number }
  | { kind: 'bb'; bb: number }
  | { kind: 'pot'; fraction: number }
  | { kind: 'allin' }
  | { kind: 'minraise' }

export interface StreetTreeSpec {
  maxRaises: number | null
  bets?: readonly SizeSpec[] | null
  oopBets?: readonly SizeSpec[] | null
  ipBets?: readonly SizeSpec[] | null
  raises?: readonly SizeSpec[] | null
  oopRaises?: readonly SizeSpec[] | null
  ipRaises?: readonly SizeSpec[] | null
}

export interface RakeScheduleSpec {
  fraction: number
  capBb: number
  noFlopNoDrop: boolean
}

export interface AnteSpec {
  kind: 'none' | 'bb_ante' | 'per_seat'
  totalBb: number
}

export interface StraddleSpec {
  seatPos: string
  seatIndex: number
  amountBb: number
}

export interface BountyModelSpec {
  cashFraction: number
  progressiveFactor: number
  startingBounties: readonly number[]
}

export interface TournamentModelSpec {
  prizes: readonly number[]
  offTableStacksBb: readonly number[]
  bounties: BountyModelSpec | null
}

export interface ProfileSpec {
  id: string
  variant: VariantKind
  potLimit: boolean
  format: FormatKind
  tableRule: TableRuleKind
  treeStyle: TreeStyleKind
  stakesLabel: string
  seats: readonly string[]
  buttonIndex: number
  smallBlindIndex: number
  bigBlindIndex: number
  firstPreflopIndex: number
  postflopFirstIndex: number
  defaultChipsPerBb: number
  smallBlindBb: number
  bigBlindBb: number
  ante: AnteSpec
  straddle: StraddleSpec | null
  allowLimp: boolean
  allowSmallBlindComplete: boolean
  allowColdCall: boolean
  openSizeBb: number
  defaultDepthBb: number
  depthsBb: readonly number[]
  rake: RakeScheduleSpec | null
  defaultUtility: UtilityKind
  tournament: TournamentModelSpec | null
  streets: readonly [StreetTreeSpec, StreetTreeSpec, StreetTreeSpec, StreetTreeSpec]
}

const pot = (fraction: number): SizeSpec => ({ kind: 'pot', fraction })
const toBb = (bb: number): SizeSpec => ({ kind: 'bb', bb })
const allin: SizeSpec = { kind: 'allin' }

export function nl25OpeningSizeOverrides(spec: ProfileSpec, actor = spec.firstPreflopIndex): PreflopSizeOverride<SizeSpec>[] {
  if (spec.id !== NL25_SB_COMPLETE_PROFILE || actor > spec.smallBlindIndex) return []
  let publicHistory = ''
  return spec.seats.slice(actor, spec.smallBlindIndex + 1).map((_, offset) => {
    const seat = actor + offset
    const rule = { publicHistory, sizes: [toBb(seat === spec.smallBlindIndex ? 3 : spec.openSizeBb), allin] }
    publicHistory += `/${seat}=fold`
    return rule
  })
}

const PREFLOP_GENERAL_NLHE: StreetTreeSpec = {
  maxRaises: 4,
  raises: [
    toBb(2),
    toBb(2.1),
    toBb(2.25),
    toBb(2.5),
    toBb(3),
    toBb(3.5),
    toBb(4),
    toBb(6.5),
    toBb(7),
    toBb(7.5),
    toBb(9),
    toBb(9.5),
    toBb(10),
    toBb(10.5),
    toBb(11),
    toBb(14),
    toBb(19),
    toBb(21),
    toBb(22),
    toBb(24),
    toBb(36),
    allin,
  ],
  oopRaises: [
    toBb(3),
    toBb(3.5),
    toBb(4),
    toBb(7),
    toBb(9),
    toBb(9.5),
    toBb(10),
    toBb(10.5),
    toBb(11),
    toBb(14),
    toBb(19),
    toBb(21),
    toBb(24),
    allin,
  ],
  ipRaises: [
    toBb(2),
    toBb(2.1),
    toBb(2.25),
    toBb(2.5),
    toBb(3.5),
    toBb(4),
    toBb(6.5),
    toBb(7.5),
    toBb(19),
    toBb(22),
    toBb(24),
    toBb(36),
    allin,
  ],
}

const PREFLOP_PLO: StreetTreeSpec = {
  maxRaises: 4,
  raises: [toBb(2.5), toBb(3), toBb(7), toBb(7.5), toBb(19), pot(1), allin],
  oopRaises: [toBb(3), toBb(7), toBb(8), toBb(8.5), toBb(19), pot(1), allin],
  ipRaises: [toBb(2.5), toBb(3), toBb(7.5), toBb(9), toBb(19), pot(1), allin],
}

const POSTFLOP_TREES: Record<TreeStyleKind, readonly [StreetTreeSpec, StreetTreeSpec, StreetTreeSpec]> = {
  General: [
    // Flop: OOP uses compact donk/probe sizes; IP gets 33/75/125% c-bet; raises separated from bets.
    {
      maxRaises: 3,
      oopBets: [pot(0.33), pot(0.75)],
      ipBets: [pot(0.33), pot(0.75), pot(1.25)],
      oopRaises: [pot(0.75), pot(1.25), allin],
      ipRaises: [pot(0.75), pot(1.25), allin],
    },
    // Turn
    {
      maxRaises: 3,
      oopBets: [pot(0.33), pot(0.75), pot(1.25)],
      ipBets: [pot(0.33), pot(0.75), pot(1.25)],
      oopRaises: [pot(0.75), allin],
      ipRaises: [pot(0.75), allin],
    },
    // River
    {
      maxRaises: 3,
      oopBets: [pot(0.33), pot(0.75), pot(1.25), allin],
      ipBets: [pot(0.33), pot(0.75), pot(1.25), allin],
      oopRaises: [pot(0.75), allin],
      ipRaises: [pot(0.75), allin],
    },
  ],
  Simple: [
    // Simple: OOP checks 100% on flop (oopBets explicitly empty []), IP c-bets 33% or 75%, maxRaises=2.
    {
      maxRaises: 2,
      oopBets: [],
      ipBets: [pot(0.33), pot(0.75)],
      oopRaises: [pot(0.75), allin],
      ipRaises: [pot(0.75), allin],
    },
    {
      maxRaises: 2,
      oopBets: [pot(0.75)],
      ipBets: [pot(0.75)],
      oopRaises: [pot(0.75), allin],
      ipRaises: [pot(0.75), allin],
    },
    {
      maxRaises: 2,
      oopBets: [pot(0.75), allin],
      ipBets: [pot(0.75), allin],
      oopRaises: [pot(0.75), allin],
      ipRaises: [pot(0.75), allin],
    },
  ],
  Research: [
    // Research: multi-size geometric & overbet grid, maxRaises=4.
    {
      maxRaises: 4,
      oopBets: [pot(0.25), pot(0.5), pot(0.75), pot(1.25)],
      ipBets: [pot(0.25), pot(0.5), pot(0.75), pot(1.25)],
      oopRaises: [pot(0.5), pot(1.0), allin],
      ipRaises: [pot(0.5), pot(1.0), allin],
    },
    {
      maxRaises: 4,
      oopBets: [pot(0.33), pot(0.67), pot(1.0), pot(1.5), allin],
      ipBets: [pot(0.33), pot(0.67), pot(1.0), pot(1.5), allin],
      oopRaises: [pot(0.67), pot(1.0), allin],
      ipRaises: [pot(0.67), pot(1.0), allin],
    },
    {
      maxRaises: 4,
      oopBets: [pot(0.33), pot(0.67), pot(1.0), pot(1.5), allin],
      ipBets: [pot(0.33), pot(0.67), pot(1.0), pot(1.5), allin],
      oopRaises: [pot(0.67), pot(1.0), allin],
      ipRaises: [pot(0.67), pot(1.0), allin],
    },
  ],
  SingleSize: [
    // Pot-Limit Omaha SingleSize: strictly <= 1.0 pot bets and pot-sized raises, maxRaises=2.
    {
      maxRaises: 2,
      oopBets: [pot(0.75)],
      ipBets: [pot(0.75)],
      oopRaises: [pot(1.0)],
      ipRaises: [pot(1.0)],
    },
    {
      maxRaises: 2,
      oopBets: [pot(0.75)],
      ipBets: [pot(0.75)],
      oopRaises: [pot(1.0)],
      ipRaises: [pot(1.0)],
    },
    {
      maxRaises: 2,
      oopBets: [pot(1.0)],
      ipBets: [pot(1.0)],
      oopRaises: [pot(1.0)],
      ipRaises: [pot(1.0)],
    },
  ],
}

export const TRUNK_CONTINUATION_NLHE: StreetTreeSpec = {
  maxRaises: 1,
  bets: [pot(0.75), allin],
  raises: [allin],
}

export const TRUNK_CONTINUATION_PLO: StreetTreeSpec = {
  maxRaises: 1,
  bets: [pot(0.75)],
  raises: [pot(1.0)],
}

const SEATS_2M = ['BTN', 'BB'] as const
const SEATS_3M = ['BTN', 'SB', 'BB'] as const
const SEATS_4M = ['CO', 'BTN', 'SB', 'BB'] as const
const SEATS_6M = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const
const SEATS_8M = ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const
const SEATS_9M = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const

export const MTT_8M_FT_ICM_MODEL: TournamentModelSpec = {
  prizes: [30.0, 20.0, 14.5, 10.8, 8.0, 6.2, 5.5, 5.0],
  offTableStacksBb: [],
  bounties: null,
}

// Linear cEV + PKO model normalized to a 100-unit prize pool (single-prize pool proportional
// to chips, zero ICM bubble distortion, with starting head bounties in matching pool units).
export const MTT_8M_CEV_PKO_MODEL: TournamentModelSpec = {
  prizes: [100.0],
  offTableStacksBb: [],
  bounties: {
    cashFraction: 0.5,
    progressiveFactor: 0.5,
    startingBounties: [8.0, 8.0, 8.0, 8.0, 8.0, 8.0, 8.0, 8.0],
  },
}

export const WTA_TOURNAMENT_MODEL: TournamentModelSpec = {
  prizes: [100.0],
  offTableStacksBb: [],
  bounties: null,
}

function makeSpec(params: {
  id: string
  variant: VariantKind
  format: FormatKind
  tableRule: TableRuleKind
  treeStyle: TreeStyleKind
  stakesLabel: string
  seats: readonly string[]
  allowLimp?: boolean
  allowSmallBlindComplete?: boolean
  allowColdCall?: boolean
  openSizeBb: number
  defaultDepthBb: number
  depthsBb: readonly number[]
  rake: RakeScheduleSpec | null
  defaultUtility: UtilityKind
  tournament: TournamentModelSpec | null
}): ProfileSpec {
  const n = params.seats.length
  const buttonIndex = n === 2 ? 0 : n - 3
  const smallBlindIndex = n === 2 ? 0 : n - 2
  const bigBlindIndex = n === 2 ? 1 : n - 1
  const straddle: StraddleSpec | null =
    params.tableRule === 'straddle_ante' ? { seatPos: params.seats[0]!, seatIndex: 0, amountBb: 2.0 } : null
  const firstPreflopIndex = straddle ? 1 : 0
  const postflopFirstIndex = (buttonIndex + 1) % n
  const ante: AnteSpec =
    params.tableRule === 'straddle_ante'
      ? { kind: 'bb_ante', totalBb: 0.5 }
      : params.tableRule === 'ante' || params.tableRule === 'pko'
        ? { kind: 'bb_ante', totalBb: 1.0 }
        : { kind: 'none', totalBb: 0 }
  const potLimit = params.variant === 'plo4' || params.variant === 'plo5'
  const preflopTree = potLimit ? PREFLOP_PLO : PREFLOP_GENERAL_NLHE
  const postflop = POSTFLOP_TREES[params.treeStyle]
  return {
    id: params.id,
    variant: params.variant,
    potLimit,
    format: params.format,
    tableRule: params.tableRule,
    treeStyle: params.treeStyle,
    stakesLabel: params.stakesLabel,
    seats: params.seats,
    buttonIndex,
    smallBlindIndex,
    bigBlindIndex,
    firstPreflopIndex,
    postflopFirstIndex,
    defaultChipsPerBb: 100,
    smallBlindBb: 0.5,
    bigBlindBb: 1.0,
    ante,
    straddle,
    allowLimp: params.allowLimp ?? true,
    allowSmallBlindComplete: params.allowSmallBlindComplete ?? false,
    allowColdCall: params.allowColdCall ?? true,
    openSizeBb: params.openSizeBb,
    defaultDepthBb: params.defaultDepthBb,
    depthsBb: params.depthsBb,
    rake: params.rake,
    defaultUtility: params.defaultUtility,
    tournament: params.tournament,
    streets: [preflopTree, postflop[0], postflop[1], postflop[2]],
  }
}

export const PROFILE_SPECS_LIST: readonly ProfileSpec[] = [
  makeSpec({
    id: NL25_LIMP_PROFILE,
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL25',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 30,
    depthsBb: [20, 30, 50, 100],
    rake: NL25_LIMP_RAKE,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mGeneral_6mNL50R50',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL50',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [20, 30, 50, 100, 150, 200],
    rake: RAKE_SCHEDULES.NL50!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mGeneral_6mNL100R100',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL100',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [30, 50, 100, 150, 200],
    rake: RAKE_SCHEDULES.NL100!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mGeneral_6mNL500R500',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL500',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100, 150, 200],
    rake: RAKE_SCHEDULES.NL500!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mSimple_6mNL50R50',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'Simple',
    stakesLabel: 'NL50',
    seats: SEATS_6M,
    allowColdCall: false,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100, 200],
    rake: RAKE_SCHEDULES.NL50!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mResearch_6mNL500R500',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'Research',
    stakesLabel: 'NL500',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [100, 150, 200],
    rake: RAKE_SCHEDULES.NL500!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash4mGeneral_4mNL50R50',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL50',
    seats: SEATS_4M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100, 200],
    rake: RAKE_SCHEDULES.NL50!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash4mGeneral_4mNL100R100',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL100',
    seats: SEATS_4M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100],
    rake: RAKE_SCHEDULES.NL100!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'CashHuGeneral_HuNL100R100',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'NL100',
    seats: SEATS_2M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100, 200],
    rake: RAKE_SCHEDULES.HU_NL100!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash9mAnte_9mNL100R100',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'ante',
    treeStyle: 'General',
    stakesLabel: 'NL100',
    seats: SEATS_9M,
    openSizeBb: 2.25,
    defaultDepthBb: 100,
    depthsBb: [50, 100, 150],
    rake: RAKE_SCHEDULES.NL100!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Cash6mStraddleAnte_6mNL100',
    variant: 'nlhe',
    format: 'cash',
    tableRule: 'straddle_ante',
    treeStyle: 'General',
    stakesLabel: 'NL100',
    seats: SEATS_6M,
    openSizeBb: 4.0,
    defaultDepthBb: 100,
    depthsBb: [100, 200],
    rake: RAKE_SCHEDULES.NL100!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'Mtt8mClassic_Ante40',
    variant: 'nlhe',
    format: 'tournament',
    tableRule: 'ante',
    treeStyle: 'General',
    stakesLabel: 'cEV',
    seats: SEATS_8M,
    openSizeBb: 2.1,
    defaultDepthBb: 40,
    depthsBb: [15, 25, 40, 60, 72],
    rake: null,
    defaultUtility: 'chip_ev',
    tournament: MTT_8M_FT_ICM_MODEL,
  }),
  makeSpec({
    id: 'Mtt8mClassic_Regular25',
    variant: 'nlhe',
    format: 'tournament',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'cEV',
    seats: SEATS_8M,
    openSizeBb: 2.1,
    defaultDepthBb: 25,
    depthsBb: [15, 25, 40],
    rake: null,
    defaultUtility: 'chip_ev',
    tournament: MTT_8M_FT_ICM_MODEL,
  }),
  makeSpec({
    id: 'Mtt8mAnte_60bb',
    variant: 'nlhe',
    format: 'tournament',
    tableRule: 'ante',
    treeStyle: 'Research',
    stakesLabel: 'cEV',
    seats: SEATS_8M,
    openSizeBb: 2.1,
    defaultDepthBb: 60,
    depthsBb: [25, 40, 60, 72],
    rake: null,
    defaultUtility: 'chip_ev',
    tournament: MTT_8M_FT_ICM_MODEL,
  }),
  makeSpec({
    id: 'Mtt8mPko_Pko40',
    variant: 'nlhe',
    format: 'tournament',
    tableRule: 'pko',
    treeStyle: 'General',
    stakesLabel: 'cEV',
    seats: SEATS_8M,
    openSizeBb: 2.1,
    defaultDepthBb: 40,
    depthsBb: [15, 25, 40, 60, 72],
    rake: null,
    defaultUtility: 'chip_ev_pko',
    tournament: MTT_8M_CEV_PKO_MODEL,
  }),
  makeSpec({
    id: 'Spins3mGeneral_NoLimp',
    variant: 'nlhe',
    format: 'spin',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'Spins',
    seats: SEATS_3M,
    allowLimp: false,
    openSizeBb: 2.0,
    defaultDepthBb: 20,
    depthsBb: [15, 20, 25],
    rake: null,
    defaultUtility: 'icm',
    tournament: WTA_TOURNAMENT_MODEL,
  }),
  makeSpec({
    id: 'HuSngGeneral_Hu20',
    variant: 'nlhe',
    format: 'heads_up_sng',
    tableRule: 'regular',
    treeStyle: 'General',
    stakesLabel: 'HuSnG',
    seats: SEATS_2M,
    openSizeBb: 2.0,
    defaultDepthBb: 20,
    depthsBb: [15, 20, 25],
    rake: null,
    defaultUtility: 'icm',
    tournament: WTA_TOURNAMENT_MODEL,
  }),
  makeSpec({
    id: 'PLO4Cash6m500zSimpleAI',
    variant: 'plo4',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'SingleSize',
    stakesLabel: 'PLO500',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100],
    rake: RAKE_SCHEDULES.PLO500!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
  makeSpec({
    id: 'PLO5Cash6m500zSimpleAI',
    variant: 'plo5',
    format: 'cash',
    tableRule: 'regular',
    treeStyle: 'SingleSize',
    stakesLabel: 'PLO500',
    seats: SEATS_6M,
    openSizeBb: 2.5,
    defaultDepthBb: 100,
    depthsBb: [50, 100],
    rake: RAKE_SCHEDULES.PLO500!,
    defaultUtility: 'chip_ev',
    tournament: null,
  }),
]

const nl25SbCompleteSpec = makeSpec({
  id: NL25_SB_COMPLETE_PROFILE,
  variant: 'nlhe',
  format: 'cash',
  tableRule: 'regular',
  treeStyle: 'General',
  stakesLabel: 'NL25',
  seats: SEATS_6M,
  allowLimp: false,
  allowSmallBlindComplete: true,
  openSizeBb: 2.5,
  defaultDepthBb: 30,
  depthsBb: [30],
  rake: NL25_RAKE,
  defaultUtility: 'chip_ev',
  tournament: null,
})

export const PROFILE_SPECS: ReadonlyMap<string, ProfileSpec> = new Map(
  [...PROFILE_SPECS_LIST, nl25SbCompleteSpec].map((spec) => [spec.id, spec]),
)

export function getProfileSpec(id: string): ProfileSpec {
  const spec = PROFILE_SPECS.get(id)
  if (!spec) throw new Error(`Unknown GTO profile spec: ${id}`)
  return spec
}

export interface PublicSeatState {
  stack: number
  committed: number // Live wagers across all streets. Native total also includes deadCommitted.
  streetCommitted: number
  deadCommitted: number
  folded: boolean
  lastActedBet: number | null
}

export interface PublicTreeNode {
  id: number
  street: number
  kind: 'decision' | 'next_street' | 'fold_terminal' | 'showdown'
  actorSeat?: number
  actorPos?: string
  isInPosition?: boolean
  potChips: number
  currentBet: number
  usedRaises: number
  actions: Array<{ label: string; kind: 'fold' | 'check' | 'call' | 'bet' | 'raise'; targetChips: number; childId: number }>
}

export interface BuildTreeOptions {
  profileId: string
  depthBb?: number
  chipsPerBb?: number
  startingStreet?: 0 | 1 | 2 | 3
  singleStreetOnly?: boolean
  continuationMode?: ContinuationModeKind
  initialSeats?: PublicSeatState[]
  firstToAct?: number
  currentBet?: number
  lastFullRaise?: number
  deadPot?: number
  initialStreetRaises?: number
  streetOverrides?: Partial<Record<0 | 1 | 2 | 3, StreetTreeSpec>>
  maxNodes?: number
}

export function marginalPrizePerBbForSpec(spec: ProfileSpec, depthBb: number): number {
  if (spec.defaultUtility === 'chip_ev' || spec.defaultUtility === 'chip_ev_pko' || !spec.tournament) return 1
  const totalPool = spec.tournament.prizes.reduce((a, b) => a + b, 0)
  const totalBb = spec.seats.length * depthBb + spec.tournament.offTableStacksBb.reduce((a, b) => a + b, 0)
  return totalBb > 0 ? totalPool / totalBb : 1
}

function resolveSizeChips(size: SizeSpec, chipsPerBb: number): { kind: 'to'; to: number } | { kind: 'pot'; fraction: number } | { kind: 'allin' } | { kind: 'minraise' } {
  if (size.kind === 'allin' || size.kind === 'minraise') return size
  if (size.kind === 'pot') return { kind: 'pot', fraction: size.fraction }
  if (size.kind === 'to') return { kind: 'to', to: size.chips }
  const chips = Math.round(size.bb * chipsPerBb)
  if (chips <= 0 || Math.abs(chips - size.bb * chipsPerBb) > 1e-6) {
    throw new Error(`BB size ${size.bb} is not an integer multiple of chipsPerBb=${chipsPerBb}`)
  }
  return { kind: 'to', to: chips }
}

function floorScaledChips(chips: number, fraction: number): number {
  const prod = chips * fraction
  return Math.floor(prod + Number.EPSILON * Math.max(1, Math.abs(prod)))
}

export function createInitialForcedSeats(spec: ProfileSpec, depthBb: number, chipsPerBb = spec.defaultChipsPerBb): {
  seats: PublicSeatState[]
  currentBet: number
  lastFullRaise: number
  firstToAct: number
} {
  if (!spec.depthsBb.includes(depthBb)) {
    throw new Error(`Depth ${depthBb}bb is not supported by profile ${spec.id}`)
  }
  const n = spec.seats.length
  const totalStart = Math.round(depthBb * chipsPerBb)
  const anteTotalChips = Math.round(spec.ante.totalBb * chipsPerBb)
  const sbChips = Math.round(spec.smallBlindBb * chipsPerBb)
  const bbChips = Math.round(spec.bigBlindBb * chipsPerBb)

  const seats: PublicSeatState[] = spec.seats.map((_, idx) => {
    const dead =
      spec.ante.kind === 'bb_ante'
        ? idx === spec.bigBlindIndex
          ? anteTotalChips
          : 0
        : spec.ante.kind === 'per_seat'
          ? Math.floor(anteTotalChips / n)
          : 0
    const funded = totalStart - dead
    let posted = 0
    if (idx === spec.smallBlindIndex) posted = Math.min(funded, sbChips)
    else if (idx === spec.bigBlindIndex) posted = Math.min(funded, bbChips)
    else if (spec.straddle && idx === spec.straddle.seatIndex) {
      posted = Math.min(funded, Math.round(spec.straddle.amountBb * chipsPerBb))
    }
    return {
      stack: funded - posted,
      committed: posted,
      streetCommitted: posted,
      deadCommitted: dead,
      folded: false,
      lastActedBet: null,
    }
  })

  const currentBet = spec.straddle ? Math.round(spec.straddle.amountBb * chipsPerBb) : bbChips
  return {
    seats,
    currentBet,
    lastFullRaise: currentBet,
    firstToAct: spec.firstPreflopIndex,
  }
}

function resolveStreetSpec(
  spec: ProfileSpec,
  opts: Pick<BuildTreeOptions, 'streetOverrides' | 'continuationMode'>,
  startStreet: number,
  street: 0 | 1 | 2 | 3,
): StreetTreeSpec {
  if (opts.streetOverrides?.[street]) return opts.streetOverrides[street]!
  if (opts.continuationMode === 'compact_trunk' && startStreet >= 1 && street > startStreet) {
    return spec.potLimit ? TRUNK_CONTINUATION_PLO : TRUNK_CONTINUATION_NLHE
  }
  return spec.streets[street]
}

export function buildPublicBettingTree(opts: BuildTreeOptions): PublicTreeNode[] {
  const spec = getProfileSpec(opts.profileId)
  const depthBb = opts.depthBb ?? spec.defaultDepthBb
  const chipsPerBb = opts.chipsPerBb ?? spec.defaultChipsPerBb
  const minBet = Math.round(spec.bigBlindBb * chipsPerBb)
  const startStreet = opts.startingStreet ?? 0
  const maxNodes = opts.maxNodes ?? 50_000

  const forced = createInitialForcedSeats(spec, depthBb, chipsPerBb)
  const initialSeats = opts.initialSeats
    ? opts.initialSeats.map((s) => ({ ...s }))
    : forced.seats
  const deadPot = (opts.deadPot ?? 0) + initialSeats.reduce((acc, s) => acc + s.deadCommitted, 0)
  const nodes: PublicTreeNode[] = []

  const seatCount = spec.seats.length
  const postflopOrder = (p: number) => (p + seatCount - spec.postflopFirstIndex) % seatCount

  const isIp = (seats: PublicSeatState[], player: number) => {
    let maxOrd = 0
    for (let p = 0; p < seatCount; p++) {
      if (!seats[p]!.folded) maxOrd = Math.max(maxOrd, postflopOrder(p))
    }
    return postflopOrder(player) === maxOrd
  }

  const nextPos = (seats: PublicSeatState[], street: number, price: number, first: number) => {
    let live = 0
    let solvent = 0
    let fundedPrice = 0
    for (const s of seats) {
      if (s.folded) continue
      live++
      if (s.stack > 0) solvent++
      fundedPrice = Math.max(fundedPrice, s.streetCommitted)
    }
    if (live === 1) return { kind: 'fold_terminal' as const, player: 0, solvent, price: 0 }
    const effPrice = solvent < 2 ? fundedPrice : price
    for (let i = 0; i < seatCount; i++) {
      const p = (first + i) % seatCount
      const s = seats[p]!
      if (s.folded || s.stack === 0) continue
      if (s.streetCommitted < effPrice || (solvent >= 2 && s.lastActedBet === null)) {
        return { kind: 'action' as const, player: p, solvent, price: effPrice }
      }
    }
    return {
      kind: (street === 3 ? 'showdown' : 'next_street') as 'showdown' | 'next_street',
      player: 0,
      solvent,
      price: effPrice,
    }
  }

  const selectSizes = (street: 0 | 1 | 2 | 3, inPos: boolean, facingNoBet: boolean): readonly SizeSpec[] => {
    const st = resolveStreetSpec(spec, opts, startStreet, street)
    if (facingNoBet) {
      if (inPos && st.ipBets !== undefined && st.ipBets !== null) return st.ipBets
      if (!inPos && st.oopBets !== undefined && st.oopBets !== null) return st.oopBets
      if (st.bets !== undefined && st.bets !== null) return st.bets
      return st.raises ?? []
    }
    if (inPos && st.ipRaises !== undefined && st.ipRaises !== null) return st.ipRaises
    if (!inPos && st.oopRaises !== undefined && st.oopRaises !== null) return st.oopRaises
    return st.raises ?? []
  }

  const visit = (
    seats: PublicSeatState[],
    street: 0 | 1 | 2 | 3,
    price: number,
    fullRaise: number,
    usedRaises: number,
    first: number,
  ): number => {
    if (nodes.length >= maxNodes) throw new Error(`Public tree exceeded maxNodes=${maxNodes}`)
    const pos = nextPos(seats, street, price, first)
    const potChips = deadPot + seats.reduce((acc, s) => acc + s.committed, 0)
    const id = nodes.length

    if (pos.kind === 'fold_terminal' || pos.kind === 'showdown') {
      nodes.push({ id, street, kind: pos.kind, potChips, currentBet: price, usedRaises, actions: [] })
      return id
    }
    if (pos.kind === 'next_street') {
      if (opts.singleStreetOnly) {
        nodes.push({ id, street, kind: 'next_street', potChips, currentBet: price, usedRaises, actions: [] })
        return id
      }
      const nextSeats = seats.map((s) => ({ ...s, streetCommitted: 0, lastActedBet: null }))
      nodes.push({ id, street, kind: 'next_street', potChips, currentBet: price, usedRaises, actions: [] })
      const childId = visit(nextSeats, (street + 1) as 1 | 2 | 3, 0, minBet, 0, spec.postflopFirstIndex)
      nodes[id]!.actions.push({ label: 'deal', kind: 'check', targetChips: 0, childId })
      return id
    }

    const player = pos.player
    const seat = seats[player]!
    const inPos = isIp(seats, player)
    const owed = Math.max(0, pos.price - seat.streetCommitted)
    const call = Math.min(owed, seat.stack)
    const forcedPreflopPrice =
      street === 0 && spec.straddle ? Math.round(spec.straddle.amountBb * chipsPerBb) : minBet
    const openingPreflop = street === 0 && price <= forcedPreflopPrice
    const cold = street === 0 && !openingPreflop && seat.lastActedBet === null && seat.streetCommitted < minBet
    const canLimp = spec.allowLimp || (spec.allowSmallBlindComplete && player === spec.smallBlindIndex)

    const rawMoves: Array<{ label: string; kind: 'fold' | 'check' | 'call' | 'bet' | 'raise'; targetChips: number }> = []
    if (owed > 0) rawMoves.push({ label: 'fold', kind: 'fold', targetChips: seat.streetCommitted })
    if (
      owed === 0 ||
      pos.solvent === 1 ||
      ((!cold || spec.allowColdCall) && (!openingPreflop || canLimp))
    ) {
      rawMoves.push({
        label: owed === 0 ? 'check' : 'call',
        kind: owed === 0 ? 'check' : 'call',
        targetChips: seat.streetCommitted + call,
      })
    }

    const stSpec = resolveStreetSpec(spec, opts, startStreet, street)
    const capOk = stSpec.maxRaises === null || usedRaises < stSpec.maxRaises
    const canReopen = seat.lastActedBet === null || price - seat.lastActedBet >= fullRaise
    if (pos.solvent >= 2 && call < seat.stack && canReopen && capOk) {
      const potAfterCall = potChips + call
      const allIn = seat.streetCommitted + seat.stack
      const maximum = spec.potLimit ? Math.min(allIn, price + potAfterCall) : allIn
      const minimum = price + fullRaise
      const targets = new Set<number>()
      const sizes = openingPreflop && usedRaises === 0 && spec.id === NL25_SB_COMPLETE_PROFILE && player !== spec.bigBlindIndex
        ? [toBb(player === spec.smallBlindIndex ? 3 : spec.openSizeBb), allin] : selectSizes(street, inPos, price === 0)
      for (const sz of sizes) {
        const resolved = resolveSizeChips(sz, chipsPerBb)
        let target = allIn
        if (resolved.kind === 'minraise') target = Math.min(allIn, minimum)
        else if (resolved.kind === 'to') target = resolved.to
        else if (resolved.kind === 'pot') {
          const raiseBy = floorScaledChips(potAfterCall, resolved.fraction)
          if (raiseBy > maximum - price) continue
          target = price + raiseBy
        }
        if (target > price && target <= maximum && (target >= minimum || target === allIn)) {
          targets.add(target)
        }
      }
      for (const target of [...targets].sort((a, b) => a - b)) {
        rawMoves.push({
          label: `raise:${target}`,
          kind: price === 0 ? 'bet' : 'raise',
          targetChips: target,
        })
      }
    }

    nodes.push({
      id,
      street,
      kind: 'decision',
      actorSeat: player,
      actorPos: spec.seats[player],
      isInPosition: inPos,
      potChips,
      currentBet: price,
      usedRaises,
      actions: [],
    })

    for (const mv of rawMoves) {
      const after = seats.map((s) => ({ ...s }))
      const cur = after[player]!
      let nextPrice = price
      let nextFullRaise = fullRaise
      let nextUsedRaises = usedRaises
      if (mv.kind === 'fold') {
        cur.folded = true
      } else {
        const debit = mv.targetChips - cur.streetCommitted
        cur.stack -= debit
        cur.committed += debit
        cur.streetCommitted = mv.targetChips
        if (mv.kind === 'bet' || mv.kind === 'raise') {
          const inc = mv.targetChips - price
          if (inc >= fullRaise) nextFullRaise = inc
          nextPrice = mv.targetChips
          if (price > 0) nextUsedRaises++
        }
        cur.lastActedBet = nextPrice
      }
      const childId = visit(after, street, nextPrice, nextFullRaise, nextUsedRaises, (player + 1) % seatCount)
      nodes[id]!.actions.push({ ...mv, childId })
    }
    return id
  }

  visit(
    initialSeats,
    startStreet,
    opts.currentBet ?? (startStreet === 0 ? forced.currentBet : 0),
    opts.lastFullRaise ?? (startStreet === 0 ? forced.lastFullRaise : minBet),
    opts.initialStreetRaises ?? 0,
    opts.firstToAct ?? (startStreet === 0 ? forced.firstToAct : spec.postflopFirstIndex),
  )
  return nodes
}

export interface ModelLockSpec {
  player: number
  hand?: string
  publicHistory?: string
  probabilities: readonly number[]
}

export interface EmitModelOptions {
  profileId: string
  depthBb?: number
  chipsPerBb?: number
  utility?: UtilityKind
  tournamentOverride?: TournamentModelSpec | null
  rakeOverride?: RakeScheduleSpec | null
  algorithm?: AlgorithmKind
  spotBackend?: string
  iterations?: number
  threads?: number
  maxNodes?: number | 'unlimited'
  maxWork?: number
  maxDepth?: number
  maxJointHands?: number
  board?: readonly string[]
  deck?: readonly string[]
  seats?: Array<PublicSeatState & { hands: Array<{ cards: readonly string[]; weight: number }> }>
  firstToAct?: number
  currentBet?: number
  lastFullRaise?: number
  externalDeadPot?: number
  initialStreetRaises?: number
  continuationMode?: ContinuationModeKind
  streetOverrides?: Partial<Record<0 | 1 | 2 | 3, StreetTreeSpec>>
  locks?: readonly ModelLockSpec[]
  preflopSizes?: readonly PreflopSizeOverride<SizeSpec>[]
  formatVersion?: 1 | 2
}

function serializeSizeList(list: readonly SizeSpec[] | null | undefined, chipsPerBb: number): string {
  if (list === undefined || list === null) return '0'
  const tokens: string[] = ['1', String(list.length)]
  for (const s of list) {
    const r = resolveSizeChips(s, chipsPerBb)
    if (r.kind === 'allin' || r.kind === 'minraise') tokens.push(r.kind)
    else if (r.kind === 'pot') tokens.push('pot', String(r.fraction))
    else tokens.push('to', String(r.to))
  }
  return tokens.join(' ')
}

function serializePreflopSizes(rules: readonly PreflopSizeOverride<SizeSpec>[], chipsPerBb: number, seatCount: number) {
  if (rules.length > maxPreflopSizeOverrides) throw new Error('Invalid preflop sizing override count')
  const histories = new Set<string>()
  const rows = rules.map(({ publicHistory, sizes }) => {
    validatePreflopSizeHistory(publicHistory, seatCount)
    if (histories.has(publicHistory)) throw new Error('Duplicate preflop sizing public history')
    histories.add(publicHistory)
    if (sizes.length > maxPreflopSizes) throw new Error('Invalid preflop override size count')
    const tokens = sizes.map((size) => {
      const resolved = resolveSizeChips(size, chipsPerBb)
      if (resolved.kind === 'allin' || resolved.kind === 'minraise') return resolved.kind
      if (resolved.kind === 'to') {
        if (!Number.isSafeInteger(resolved.to) || resolved.to <= 0 || resolved.to > maxPreflopSizeChips) {
          throw new Error('Invalid preflop override raise-to amount')
        }
        return `to ${resolved.to}`
      }
      if (!Number.isFinite(resolved.fraction) || resolved.fraction <= 0) throw new Error('Invalid preflop override pot fraction')
      return `pot ${resolved.fraction}`
    })
    return ['preflop_size', publicHistory || '-', sizes.length, ...tokens].join(' ')
  })
  return [`preflop_sizes ${rules.length}`, ...rows]
}

export function emitProfileGtoModel(opts: EmitModelOptions): string {
  return serializeProfileGtoModel(opts, 'includes-ante')
}

// The catalog/replay ABI stores live contributions and dead antes separately.
export function emitCatalogGtoModel(opts: EmitModelOptions): string {
  return serializeProfileGtoModel(opts, 'excludes-ante')
}

function serializeProfileGtoModel(opts: EmitModelOptions, commitment: 'includes-ante' | 'excludes-ante'): string {
  const spec = getProfileSpec(opts.profileId)
  const depthBb = opts.depthBb ?? spec.defaultDepthBb
  const chipsPerBb = opts.chipsPerBb ?? spec.defaultChipsPerBb
  const minBet = Math.round(spec.bigBlindBb * chipsPerBb)
  const board = opts.board ?? []
  const deck = opts.deck ?? []
  const version = opts.formatVersion ?? 2
  const preflopSizes = opts.preflopSizes ?? (version === 2 && board.length === 0 && !opts.initialStreetRaises
    ? nl25OpeningSizeOverrides(spec, opts.firstToAct) : [])
  if (preflopSizes.length > 0 && (version !== 2 || board.length !== 0)) {
    throw new Error('Preflop sizing overrides require a v2 preflop model')
  }
  const utility = opts.utility ?? spec.defaultUtility
  const tournament =
    utility === 'chip_ev' ? null : (opts.tournamentOverride !== undefined ? opts.tournamentOverride : spec.tournament)
  if (utility !== 'chip_ev' && !tournament) {
    throw new Error(`Utility ${utility} requires a tournament payout model for ${spec.id}`)
  }

  const forced = createInitialForcedSeats(spec, depthBb, chipsPerBb)
  const seats =
    opts.seats ??
    forced.seats.map((s) => ({
      ...s,
      hands: [],
    }))
  if (seats.length !== spec.seats.length) {
    throw new Error(`Profile ${spec.id} requires ${spec.seats.length} seats, got ${seats.length}`)
  }

  const firstToAct = opts.firstToAct ?? (board.length === 0 ? forced.firstToAct : spec.postflopFirstIndex)
  const currentBet = opts.currentBet ?? (board.length === 0 ? forced.currentBet : 0)
  const lastFullRaise = opts.lastFullRaise ?? (board.length === 0 ? forced.lastFullRaise : minBet)
  const deadPot = opts.externalDeadPot ?? 0
  const initRaises = opts.initialStreetRaises ?? 0

  const lines: string[] = []
  lines.push(version === 1 ? 'river-gto-v1' : 'river-gto-v2')
  lines.push(`mode ${spec.id} ${depthBb} ${chipsPerBb}`)
  lines.push(`variant ${spec.variant}`)
  lines.push(`utility ${utility}`)
  lines.push(
    `limits ${opts.iterations ?? 1000} ${opts.threads ?? 2} ${opts.maxNodes ?? 1000000} ${opts.maxWork ?? 2000000000} ${opts.maxDepth ?? 512} ${opts.maxJointHands ?? 100000}`,
  )
  if (opts.spotBackend !== undefined) {
    if (version !== 2 || commitment !== 'includes-ante' || !opts.spotBackend || /\s/.test(opts.spotBackend)) {
      throw new Error('A named spot backend requires a v2 spot model and a single-token name')
    }
    lines.push(`backend ${opts.spotBackend}`)
    if (opts.spotBackend === 'mccfr' && opts.algorithm) lines.push(`update_rule ${opts.algorithm}`)
  } else if (version === 2) {
    lines.push(`algorithm ${opts.algorithm ?? 'dcfr'}`)
  }
  const stateTail = version === 2 ? ` ${initRaises}` : ''
  const openingLimp = spec.allowLimp ? 1 : spec.allowSmallBlindComplete ? 2 : 0
  lines.push(
    `state ${firstToAct} ${spec.postflopFirstIndex} ${spec.postflopFirstIndex} ${minBet} ${currentBet} ${lastFullRaise} ${deadPot} ${openingLimp} ${spec.allowColdCall ? 1 : 0}${stateTail}`,
  )
  if (spec.straddle) {
    lines.push(`straddle ${spec.straddle.seatIndex} ${Math.round(spec.straddle.amountBb * chipsPerBb)}`)
  } else {
    lines.push('straddle -1 0')
  }

  const rake = spec.format === 'cash' ? (opts.rakeOverride !== undefined ? opts.rakeOverride : spec.rake) : null
  if (spec.format === 'cash') {
    const r = rake ?? { fraction: 0, capBb: 0, noFlopNoDrop: true }
    lines.push(`rake 1 ${r.fraction} ${Math.round(r.capBb * chipsPerBb)} ${r.noFlopNoDrop ? 1 : 0}`)
  } else {
    lines.push('rake 0')
  }

  lines.push(board.length ? `board ${board.length} ${board.join(' ')}` : 'board 0')
  lines.push(deck.length ? `deck ${deck.length} ${deck.join(' ')}` : 'deck 0')
  lines.push(`seats ${seats.length}`)
  for (const s of seats) {
    const committed = commitment === 'includes-ante' ? s.committed + s.deadCommitted : s.committed
    lines.push(
      `seat ${s.stack} ${committed} ${s.streetCommitted} ${s.deadCommitted} ${s.folded ? 1 : 0} ${s.lastActedBet ?? -1} ${s.hands.length}`,
    )
    for (const h of s.hands) {
      lines.push(`hand ${h.weight} ${h.cards.join(' ')}`)
    }
  }

  const startStreet = board.length === 0 ? 0 : ((board.length - 2) as 1 | 2 | 3)
  if (version === 1) {
    for (const street of [0, 1, 2, 3] as const) {
      const st = resolveStreetSpec(spec, opts, startStreet, street)
      const merged = [
        ...(st.bets ?? []),
        ...(st.oopBets ?? []),
        ...(st.ipBets ?? []),
        ...(st.raises ?? []),
        ...(st.oopRaises ?? []),
        ...(st.ipRaises ?? []),
      ]
      const tokens: string[] = []
      for (const s of merged) {
        const r = resolveSizeChips(s, chipsPerBb)
        if (r.kind === 'allin' || r.kind === 'minraise') tokens.push(r.kind)
        else if (r.kind === 'pot') tokens.push(`pot ${r.fraction}`)
        else tokens.push(`to ${r.to}`)
      }
      const unique = [...new Set(tokens)]
      lines.push(unique.length ? `raises ${street} ${unique.length} ${unique.join(' ')}` : `raises ${street} 0`)
    }
  } else {
    for (const street of [0, 1, 2, 3] as const) {
      const st = resolveStreetSpec(spec, opts, startStreet, street)
      lines.push(`street_tree ${street} max_raises ${st.maxRaises ?? -1}`)
      lines.push(`bets ${serializeSizeList(st.bets, chipsPerBb)}`)
      lines.push(`oop_bets ${serializeSizeList(st.oopBets, chipsPerBb)}`)
      lines.push(`ip_bets ${serializeSizeList(st.ipBets, chipsPerBb)}`)
      lines.push(`raises ${serializeSizeList(st.raises, chipsPerBb)}`)
      lines.push(`oop_raises ${serializeSizeList(st.oopRaises, chipsPerBb)}`)
      lines.push(`ip_raises ${serializeSizeList(st.ipRaises, chipsPerBb)}`)
    }
    const locks = opts.locks ?? []
    lines.push(`locks ${locks.length}`)
    for (const lk of locks) {
      const hand = lk.hand && lk.hand.trim() ? lk.hand.trim() : '*'
      const hist = lk.publicHistory && lk.publicHistory.trim() ? lk.publicHistory.trim() : '-'
      lines.push(`lock ${lk.player} ${hand} ${hist} ${lk.probabilities.length} ${lk.probabilities.join(' ')}`)
    }
    if (preflopSizes.length > 0) lines.push(...serializePreflopSizes(preflopSizes, chipsPerBb, seats.length))
  }

  if (tournament) {
    if (utility === 'chip_ev_pko') {
      if (!tournament.bounties) throw new Error('chip_ev_pko utility requires bounties')
      const chipBounties = tournament.bounties.startingBounties.map((b) => Math.round(b * chipsPerBb * 1000) / 1000)
      lines.push(
        `bounties ${tournament.bounties.cashFraction} ${tournament.bounties.progressiveFactor} ${chipBounties.join(' ')}`,
      )
    } else {
      lines.push(`prizes ${tournament.prizes.length} ${tournament.prizes.join(' ')}`)
      const offChips = tournament.offTableStacksBb.map((bb) => Math.round(bb * chipsPerBb))
      lines.push(offChips.length ? `outside ${offChips.length} ${offChips.join(' ')}` : 'outside 0')
      if (utility === 'pko') {
        if (!tournament.bounties) throw new Error('PKO tournament model requires bounties')
        lines.push(
          `bounties ${tournament.bounties.cashFraction} ${tournament.bounties.progressiveFactor} ${tournament.bounties.startingBounties.join(' ')}`,
        )
      }
    }
  }

  return `${lines.join('\n')}\n`
}

export type ReplayTraceStepSpec =
  | { kind: 'act'; seatPos: string; action: string }
  | { kind: 'flop'; cards: readonly [string, string, string] }
  | { kind: 'turn'; card: string }
  | { kind: 'river'; card: string }

export function emitProfileReplayTrace(
  params:
    | {
        profileId: string
        chipsPerBb?: number
        actions: ReadonlyArray<{ seatPos: string; action: string }>
        target:
          | { kind: 'preflop'; expectedActorPos: string }
          | { kind: 'flop'; cards: readonly [string, string, string] }
      }
    | {
        profileId: string
        chipsPerBb?: number
        steps: ReadonlyArray<ReplayTraceStepSpec>
        stop: { street: 'preflop' | 'flop' | 'turn' | 'river'; expectedActorPos?: string }
      },
): string {
  const spec = getProfileSpec(params.profileId)
  const chipsPerBb = params.chipsPerBb ?? spec.defaultChipsPerBb
  const sbChips = Math.round(spec.smallBlindBb * chipsPerBb)
  const bbChips = Math.round(spec.bigBlindBb * chipsPerBb)
  const btnName = spec.seats[spec.buttonIndex]!
  const sbName = spec.seats[spec.smallBlindIndex]!
  const bbName = spec.seats[spec.bigBlindIndex]!

  if ('steps' in params) {
    const lines: string[] = [
      'river-gto-trace-v2',
      `seats ${spec.seats.length} ${spec.seats.join(' ')}`,
      `forced ${btnName} ${sbName} ${bbName} ${sbChips} ${bbChips}`,
      `steps ${params.steps.length}`,
      ...params.steps.map((s) => {
        if (s.kind === 'act') return `act ${s.seatPos} ${s.action}`
        if (s.kind === 'flop') return `flop ${s.cards.join(' ')}`
        return `${s.kind} ${s.card}`
      }),
      `stop ${params.stop.street} ${params.stop.expectedActorPos ?? '*'}`,
    ]
    return `${lines.join('\n')}\n`
  }

  const lines: string[] = [
    'river-gto-trace-v1',
    `seats ${spec.seats.length} ${spec.seats.join(' ')}`,
    `forced ${btnName} ${sbName} ${bbName} ${sbChips} ${bbChips}`,
    `actions ${params.actions.length}`,
    ...params.actions.map((a) => `act ${a.seatPos} ${a.action}`),
  ]
  if (params.target.kind === 'preflop') {
    lines.push(`preflop ${params.target.expectedActorPos}`)
  } else {
    lines.push(`flop 3 ${params.target.cards.join(' ')}`)
  }
  return `${lines.join('\n')}\n`
}
