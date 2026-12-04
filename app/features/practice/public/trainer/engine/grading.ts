import { isCompleteFrequencyMix } from '../../../../../data/public/practice-records.ts'
import { parseOmahaStudyRange } from '../../../../../data/public/omaha-range.ts'
import { classifyOmahaBucket } from '../../../../../data/public/browser-cfr/ranges.ts'
import type { GtoSpotAction } from '../../../../../data/public/gto-library-types.ts'
import { GRADE_META } from '../../hands/grades.ts'
import type { TrainerSettings } from '../settings/model.ts'
import type { TrainerDecisionResult } from '../table-state.ts'
import type { SpotSolutionPayload } from '../../types.ts'
import { cards, handClass, cardText, parseRange } from '../../../../../data/public/poker.js'
import type { GradeKind } from '../../../../../ui/public/icons.tsx'

export function getTrainerActionMix(
  actions: readonly GtoSpotAction[], probs: Record<string, number> | undefined,
): number[] | undefined {
  if (!probs) return
  const weights = actions.map(({ code }) => {
    const weight = Number(probs[code] ?? 0)
    return Number.isFinite(weight) ? Math.max(0, weight) : 0
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return total > 0 ? weights.map((weight) => weight / total) : undefined
}

export interface TrainerHandStrategy {
  handCls: string
  source: 'combo' | 'hand-class' | 'unavailable'
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export function lookupHandStrategy(spot: SpotSolutionPayload, heroHole: readonly string[]): TrainerHandStrategy {
  const unavailable: TrainerHandStrategy = { handCls: '—', source: 'unavailable', probs: {}, actionEvs: {} }
  let hole: ReturnType<typeof cards>
  try {
    hole = cards(heroHole.join(' '))
  } catch {
    return unavailable
  }
  const [first, second] = hole
  if (first == null || second == null) return unavailable
  const omaha = /^PLO[45]/i.test(spot.gametype)
  const size = omaha ? Number(spot.gametype[3]) : 2
  if (hole.length !== size || new Set(hole).size !== size || hole.some(c => c === undefined)) return unavailable
  const ids = hole as number[]
  const handCls = omaha ? classifyOmahaBucket(ids) : handClass(first, second)
  unavailable.handCls = handCls
  const boardCards = cards(spot.board)
  if (ids.some(card => boardCards.includes(card))) return unavailable
  const key = [...heroHole].sort().join('')
  if (omaha && spot.heroInputRange && spot.heroInputRange !== '*') {
    const exact = parseOmahaStudyRange(spot.heroInputRange.trim().split(/[\s,;]+/), size, boardCards as number[])
    const sorted = [...ids].sort((a, b) => a - b)
    if (!exact.some(h => h.cards.every((card, i) => card === sorted[i]))) return unavailable
  }
  const direct = spot.combos.find(({ combo }) => combo.match(/../g)?.sort().join('') === key)
  const exactMix = getTrainerActionMix(spot.actions, direct?.probs)
  if (exactMix && direct) {
    return { handCls, source: spot.fullTreeEvidence?.sampledStudy || spot.fullTreeEvidence?.sampledPreflop ? 'hand-class' : 'combo', probs: Object.fromEntries(spot.actions.map(({ code }, i) => [code, exactMix[i]!])), actionEvs: direct.actionEvs }
  }
  const cell = (omaha ? spot.ploBuckets : spot.matrix)?.[handCls]
  const classMix = getTrainerActionMix(spot.actions, cell?.probs)
  if (!classMix || !cell) return unavailable
  if (!omaha && spot.heroInputRange && !parseRange(spot.heroInputRange, boardCards).some(({ a, b }) =>
    a === Math.min(first, second) && b === Math.max(first, second))) {
    return unavailable
  }
  return { handCls, source: 'hand-class', probs: Object.fromEntries(spot.actions.map(({ code }, i) => [code, classMix[i]!])), actionEvs: cell.actionEvs }
}

/**
 * Resolve which action corresponds to an RNG dice roll [0..100]
 * by matching the dice against cumulative GTO action frequencies.
 */
export function resolveRngTargetAction(
  actions: GtoSpotAction[],
  probs: Record<string, number>,
  rngRoll: number,
  rngMode: TrainerSettings['rngMode'],
): GtoSpotAction | null {
  if (rngMode === 'off' || actions.length === 0) return null

  // In 'low' RNG mode, minor mix frequencies (<15%) are simplified into the dominant bucket
  const weights = actions.map((a) => {
    const p = probs[a.code] ?? 0
    if (rngMode === 'low' && p < 0.15) return 0
    return p
  })
  const wSum = weights.reduce((s, w) => s + w, 0)
  const norm = wSum > 0 ? weights.map((w) => w / wSum) : actions.map((a) => probs[a.code] ?? 0)

  const clamped = Math.min(99.999, Math.max(0, rngRoll))
  let cum = 0
  let lastPositive: GtoSpotAction = actions[0]
  for (let i = 0; i < actions.length; i++) {
    const w = norm[i] ?? 0
    if (w > 0) lastPositive = actions[i]
    cum += w * 100
    if (clamped < cum) return actions[i]
  }
  return lastPositive
}

export function gradeTrainerDecision(params: {
  spot: SpotSolutionPayload
  heroHole: readonly string[]
  chosenCode: string
  rngMode: TrainerSettings['rngMode']
  rngRoll: number
}): TrainerDecisionResult {
  const { spot, heroHole, chosenCode, rngMode, rngRoll } = params
  const { handCls, source, probs, actionEvs } = lookupHandStrategy(spot, heroHole)
  if (source === 'unavailable') throw new Error('当前底牌缺少策略数据，无法评分。')
  if (spot.actions.some(a => !Number.isFinite(actionEvs[a.code]))) throw new Error('当前底牌缺少逐行动 EV，无法评分。')
  const actions = spot.actions
  const chosenAct = actions.find((a) => a.code === chosenCode) ?? actions[0]

  // Determine highest-EV / highest-freq pure GTO action
  let bestAct = actions[0]
  let maxEv = -Infinity
  let maxFreq = -1
  for (const a of actions) {
    const ev = Number(actionEvs[a.code] ?? 0)
    const p = Number(probs[a.code] ?? 0)
    if (ev > maxEv + 0.005 || (Math.abs(ev - maxEv) <= 0.005 && p > maxFreq)) {
      maxEv = ev
      maxFreq = p
      bestAct = a
    }
  }

  const rngTarget = resolveRngTargetAction(actions, probs, rngRoll, rngMode)

  const chosenEv = Number(actionEvs[chosenAct.code] ?? 0)
  const chosenFreq = Number(probs[chosenAct.code] ?? 0)
  const evLossBb = Math.max(0, Number((maxEv - chosenEv).toFixed(2)))
  const evLossPotPct = spot.potBb > 0 ? Number(((evLossBb / spot.potBb) * 100).toFixed(2)) : 0

  let grade: GradeKind
  let gtoScore: number
  let freqDiffPct: number

  if (rngMode !== 'off' && rngTarget) {
    // With RNG active, matching the dice bucket is the mandated best move
    if (chosenAct.code === rngTarget.code) {
      grade = 'best'
      gtoScore = 100
      freqDiffPct = 0
    } else {
      freqDiffPct = Number(((1 - chosenFreq) * 100).toFixed(1))
      if (chosenFreq >= 0.2 && evLossPotPct <= 2) {
        grade = 'inaccuracy'
        gtoScore = Math.max(60, Math.round(78 - evLossPotPct * 3))
      } else if (chosenFreq >= 0.05 && evLossPotPct <= 8) {
        grade = 'mistake'
        gtoScore = Math.max(30, Math.round(58 - evLossPotPct * 2.5))
      } else {
        grade = 'blunder'
        gtoScore = Math.max(0, Math.round(28 - evLossPotPct * 1.5))
      }
    }
  } else {
    freqDiffPct = Number((Math.max(0, maxFreq - chosenFreq) * 100).toFixed(1))
    if (chosenAct.code === bestAct.code || (evLossBb <= 0.02 && chosenFreq >= 0.35)) {
      grade = 'best'
      gtoScore = 100
    } else if (evLossBb <= 0.08 || (chosenFreq >= 0.15 && evLossPotPct <= 2.5)) {
      grade = 'correct'
      gtoScore = Math.max(78, Math.round(95 - evLossPotPct * 3))
    } else if (evLossPotPct <= 6 || chosenFreq >= 0.05) {
      grade = 'inaccuracy'
      gtoScore = Math.max(55, Math.round(75 - evLossPotPct * 2.5))
    } else if (evLossPotPct <= 14) {
      grade = 'mistake'
      gtoScore = Math.max(25, Math.round(50 - evLossPotPct * 1.5))
    } else {
      grade = 'blunder'
      gtoScore = Math.max(0, Math.round(22 - evLossPotPct * 0.6))
    }
  }

  return {
    chosenCode: chosenAct.code,
    chosenLabel: chosenAct.label,
    bestCode: bestAct.code,
    bestLabel: bestAct.label,
    rngTargetCode: rngTarget?.code ?? null,
    rngTargetLabel: rngTarget?.label ?? null,
    rngRoll: rngMode !== 'off' ? rngRoll : null,
    grade,
    gradeLabel: GRADE_META[grade].label,
    gtoScore,
    evLossBb,
    evLossPotPct,
    freqDiffPct,
    chosenFreqPct: Number((chosenFreq * 100).toFixed(1)),
    bestFreqPct: Number((maxFreq * 100).toFixed(1)),
    handClass: handCls,
    actionBreakdown: actions.map((a) => ({
      code: a.code,
      label: a.label,
      kind: a.kind,
      freq: Number(((probs[a.code] ?? 0) * 100).toFixed(1)),
      ev: Number((actionEvs[a.code] ?? 0).toFixed(2)),
      isChosen: a.code === chosenAct.code,
      isBest: a.code === bestAct.code,
      isRngTarget: rngTarget ? a.code === rngTarget.code : false,
    })),
  }
}

export function gradeFrequencyInput(params: {
  spot: SpotSolutionPayload
  heroHole: readonly string[]
  userFreqs: Record<string, number> // 0..100 percentages
}): TrainerDecisionResult {
  const { spot, heroHole, userFreqs } = params
  if (!isCompleteFrequencyMix(userFreqs, spot.actions.map(a => a.code))) {
    throw new Error('各合法动作的频率之和必须为 100%。')
  }
  const { handCls, source, probs, actionEvs } = lookupHandStrategy(spot, heroHole)
  if (source === 'unavailable') throw new Error('当前底牌缺少策略数据，无法评分。')
  if (spot.actions.some(a => !Number.isFinite(actionEvs[a.code]))) throw new Error('当前底牌缺少逐行动 EV，无法评分。')

  let diffSum = 0
  let bestAct = spot.actions[0]
  let maxFreq = -1
  let userTopAct = spot.actions[0]
  let userTopVal = -1

  for (const a of spot.actions) {
    const gtoPct = (probs[a.code] ?? 0) * 100
    const usrPct = Number(userFreqs[a.code] ?? 0)
    diffSum += Math.abs(gtoPct - usrPct)
    if (gtoPct > maxFreq) {
      maxFreq = gtoPct
      bestAct = a
    }
    if (usrPct > userTopVal) {
      userTopVal = usrPct
      userTopAct = a
    }
  }

  const freqDiffPct = Number((diffSum * 0.5).toFixed(1))
  const gtoScore = Math.max(0, Math.round(100 - freqDiffPct))
  const grade: GradeKind =
    freqDiffPct <= 8 ? 'best' : freqDiffPct <= 18 ? 'correct' : freqDiffPct <= 32 ? 'inaccuracy' : freqDiffPct <= 55 ? 'mistake' : 'blunder'

  // Compute exact expected EV loss of user's mixed strategy relative to optimal GTO EV (zero magic constants)
  let maxEv = -Infinity
  let usrWeightSum = 0
  let usrWeightedEv = 0
  for (const a of spot.actions) {
    const ev = Number(actionEvs[a.code] ?? 0)
    const pGto = Number(probs[a.code] ?? 0)
    if (pGto > 0.01 && ev > maxEv) maxEv = ev
    const uWeight = Math.max(0, Number(userFreqs[a.code] ?? 0))
    usrWeightSum += uWeight
    usrWeightedEv += uWeight * ev
  }
  if (!Number.isFinite(maxEv)) {
    maxEv = spot.actions.reduce((mx, a) => Math.max(mx, Number(actionEvs[a.code] ?? 0)), 0)
  }
  const userMixEv =
    usrWeightSum > 0
      ? usrWeightedEv / usrWeightSum
      : Number(actionEvs[spot.actions[0]?.code ?? ''] ?? maxEv)
  const evLossBb = Math.max(0, Number((maxEv - userMixEv).toFixed(2)))
  const evLossPotPct = spot.potBb > 0 ? Number(((evLossBb / spot.potBb) * 100).toFixed(2)) : 0

  return {
    chosenCode: userTopAct.code,
    chosenLabel: `频率输入 (${userTopAct.label} ${Math.round(userTopVal)}%)`,
    bestCode: bestAct.code,
    bestLabel: bestAct.label,
    rngTargetCode: null,
    rngTargetLabel: null,
    rngRoll: null,
    grade,
    gradeLabel: GRADE_META[grade].label,
    gtoScore,
    evLossBb,
    evLossPotPct,
    freqDiffPct,
    chosenFreqPct: Number(((probs[userTopAct.code] ?? 0) * 100).toFixed(1)),
    bestFreqPct: Number(maxFreq.toFixed(1)),
    handClass: handCls,
    actionBreakdown: spot.actions.map((a) => ({
      code: a.code,
      label: a.label,
      kind: a.kind,
      freq: Number(((probs[a.code] ?? 0) * 100).toFixed(1)),
      ev: Number((actionEvs[a.code] ?? 0).toFixed(2)),
      isChosen: a.code === userTopAct.code,
      isBest: a.code === bestAct.code,
      isRngTarget: false,
    })),
  }
}
