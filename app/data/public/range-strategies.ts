import { grid as holdemGrid } from './poker.js'

export type RangeStrategyGrid = Record<string, Record<string, number>>
export type RangeStrategyAction = 'continue' | 'raise' | 'call' | 'check'

export interface RangeStrategyInput {
  name: string
  gametype: string
  depth: string
  spotId: string
  grid: RangeStrategyGrid
}

export interface RangeStrategyRecord extends RangeStrategyInput {
  id: string
  createdAt: number
  updatedAt: number
}

type RangeStrategyActionKind = Exclude<RangeStrategyAction, 'continue'> | 'fold'

const HAND_CLASSES = new Set(holdemGrid)
const ACTIONS = ['continue', 'raise', 'call', 'check'] as const

export function rangeStrategyActionKind(code: string): RangeStrategyActionKind | undefined {
  if (/^(?:f|fold)$/i.test(code)) return 'fold'
  if (/^(?:c|call)$/i.test(code)) return 'call'
  if (/^(?:x|check)$/i.test(code)) return 'check'
  if (/^(?:raise|bet|rai|ai|all[- ]?in)$/i.test(code)) return 'raise'
  const size = Number(/^[rb](\d+(?:\.\d+)?)$/i.exec(code)?.[1])
  if (Number.isFinite(size) && size > 0) return 'raise'
}

export function rangeCellBoundaries(cell: Record<string, number> | undefined) {
  const weights = { raise: 0, call: 0, check: 0 }
  for (const [action, weight] of Object.entries(cell ?? {})) {
    const kind = rangeStrategyActionKind(action)
    if (kind && kind !== 'fold') weights[kind] += weight
  }

  const raise = Math.min(1, Math.max(0, weights.raise))
  const call = Math.min(1, raise + Math.max(0, weights.call))
  const check = Math.min(1, call + Math.max(0, weights.check))
  return [raise, call, check] as const
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function parseRangeStrategyGrid(value: unknown): RangeStrategyGrid {
  if (!isRecord(value)) throw new Error('grid 必须为手牌与行动频率组成的对象。')
  for (const [hand, cell] of Object.entries(value)) {
    if (!HAND_CLASSES.has(hand) || !isRecord(cell)) {
      throw new Error('grid 必须使用合法的德州手牌类型，例如 AKs。')
    }
    const actions = Object.entries(cell)
    let total = 0
    for (const [action, weight] of actions) {
      if (!rangeStrategyActionKind(action)) throw new Error(`${hand} 包含无效的行动代码。`)
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1) {
        throw new Error(`${hand} 的行动频率必须介于 0 和 1。`)
      }
      total += weight
    }
    // Decimal frequencies can sum to slightly more than 1 in binary floating point.
    if (total > 1 + Number.EPSILON * actions.length) {
      throw new Error(`${hand} 的行动频率总和不能超过 1。`)
    }
  }
  return value as RangeStrategyGrid
}

function actionWeight(cell: Record<string, number> | undefined, action: RangeStrategyAction): number {
  let weight = 0
  for (const [code, frequency] of Object.entries(cell ?? {})) {
    const kind = rangeStrategyActionKind(code)
    if (kind && kind !== 'fold' && (action === 'continue' || kind === action)) weight += frequency
  }
  return Math.min(1, weight)
}

export function strategyRangeActions(grid: RangeStrategyGrid): RangeStrategyAction[] {
  return ACTIONS.filter((action) => Object.values(grid).some((cell) => actionWeight(cell, action) > 0))
}

export function strategyRangeText(grid: RangeStrategyGrid, action: RangeStrategyAction): string {
  const tokens: string[] = []
  for (const hand of holdemGrid) {
    const weight = actionWeight(grid[hand], action)
    if (weight > 0) tokens.push(`${hand}:${Number(weight.toPrecision(15))}`)
  }
  return tokens.join(',')
}
