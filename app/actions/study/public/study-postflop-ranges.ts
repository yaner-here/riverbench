import type { BrowserSolveRequest, BrowserSolveResult } from '../../../data/public/browser-cfr.ts'
import { parseBoardCards, type HandProgressionState } from '../../../data/public/hand-progression.ts'
import { cards, cardText, handClass, parseRange } from '../../../data/public/poker.js'

type Ranges = Pick<BrowserSolveRequest, 'oopRange' | 'ipRange'>

export async function projectStudyPostflopRanges(
  progression: HandProgressionState,
  request: BrowserSolveRequest,
  solve: (request: BrowserSolveRequest) => Promise<Pick<BrowserSolveResult, 'actions' | 'actionLikelihoods'>>,
  signal: AbortSignal,
) {
  const ranges: Ranges = { oopRange: request.oopRange, ipRange: request.ipRange }
  const evidence = { applied: 0, total: 0 }
  const [oop, ip] = progression.flopStartSeats
  if (!progression.preflop.readyForFlop || !oop || !ip || progression.flopStartSeats.length !== 2) return { ranges, evidence }
  const board = parseBoardCards(request.board)
  for (const [index, street] of (['flop', 'turn', 'river'] as const).entries()) {
    if (board.length < index + 3) break
    const streetBoard = board.slice(0, index + 3).map((card) => card.code).join('')
    for (const step of progression[street].steps) {
      signal.throwIfAborted()
      evidence.total++
      const actor = step.pos === oop ? 'OOP' : 'IP'
      const range = actor === 'OOP' ? 'oopRange' : 'ipRange'
      const facing = step.toCallBeforeBb
      const pot = step.potBeforeBb - facing
      const added = step.potAfterBb - step.potBeforeBb
      const aggressive = step.kind === 'bet' || step.kind === 'raise' || step.kind === 'allin'
      const target = Math.round(added * 10) / 10
      const betSizes = (request.betSizes ?? [33, 75, 125]).map((size) =>
        request.sizeUnit === 'bb' ? size : Math.round(pot * size / 10) / 10)
      const observedSizes = (sizes: number[]) => [...new Set([target, ...sizes])]
      const result = await solve({ ...ranges, board: streetBoard, actor, actorPos: step.pos,
        villainPos: actor === 'OOP' ? ip : oop,
        pot, stack: step.stackBeforeBb, facingBetBb: facing, sizeUnit: 'bb',
        betSizes: aggressive && !facing ? observedSizes(betSizes) : betSizes,
        raiseSizes: aggressive && facing ? observedSizes([(pot + 2 * facing) * .75]) : undefined,
        precisionMode: 'fast', iterations: 80, includeActionLikelihoods: true })
      signal.throwIfAborted()
      const action = result.actions.find((candidate) => aggressive
        ? candidate.sizeBb === target && ['bet', 'raise', 'allin'].includes(candidate.kind)
        : candidate.kind === step.kind)
      if (!action || !result.actionLikelihoods) continue
      const next = projectObservedAction(ranges[range], streetBoard, action.code, result.actionLikelihoods)
      if (next === undefined) continue
      ranges[range] = next
      evidence.applied++
    }
  }
  return { ranges, evidence }
}

function projectObservedAction(
  range: string,
  board: string,
  action: string,
  policies: NonNullable<BrowserSolveResult['actionLikelihoods']>,
): string | undefined {
  const combos = parseRange(range, cards(board))
  const classMass = new Map<string, { weight: number; weightedLikelihood: number }>()
  for (const { a, b, w } of combos) {
    const likelihood = policies[cardText(a) + cardText(b)]?.[action]
    if (likelihood === undefined) continue
    const hand = handClass(a, b)
    const mass = classMass.get(hand) ?? { weight: 0, weightedLikelihood: 0 }
    mass.weight += w
    mass.weightedLikelihood += w * likelihood
    classMass.set(hand, mass)
  }
  if (!classMass.size) return

  const updated = combos.map(({ a, b, w }) => {
    const combo = cardText(a) + cardText(b)
    const group = classMass.get(handClass(a, b))
    const probability = policies[combo]?.[action] ?? (group ? group.weightedLikelihood / group.weight : 1)
    return { combo, weight: w * probability, measured: Boolean(group) }
  })
  if (!updated.some(({ weight, measured }) => measured && weight > 0)) return
  const maxWeight = Math.max(...updated.map(({ weight }) => weight))
  return updated.filter(({ weight }) => weight > 0).map(({ combo, weight }) => `${combo}:${weight / maxWeight}`).join(',')
}
