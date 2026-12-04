// Sampled Study exports the acting seat's root policy. Each followed action
// starts a new solve with that seat's posterior in the original card suits.
import { projectObservedAction } from './action-posterior.ts'
import type { StudySeatRanges } from './full-tree.ts'
import type { HandProgressionState } from './hand-progression.ts'
import type { GtoSpotQuery } from './gto-library-types.ts'
import { cards, cardText } from './poker.js'
import type { SpotSolutionModel } from './spot-solution.ts'

export type StudyRangeInput =
  | { kind: 'independent'; ranges: StudySeatRanges }
  | { kind: 'parent-action'; ranges: StudySeatRanges; parentId: string }

const histories = ['preflopActions', 'flopActions', 'turnActions', 'riverActions'] as const

/** Only one observed action, optionally followed by dealing the next board card. */
export function sampledStudyEdge(parent: SpotSolutionModel, child: GtoSpotQuery, state: HandProgressionState) {
  if (!parent.fullTreeEvidence?.sampledStudy || !parent.solverProvenance || parent.street === 'preflop' ||
    /^PLO/i.test(parent.gametype) || parent.gametype !== child.gametype || parent.depth !== child.depth) return
  const round = state[parent.street]
  const step = round.steps.at(-1)
  if (!step || step.pos !== parent.actorPos) return
  const board = child.board ?? ''
  if (board !== parent.board && !(round.closed && board.startsWith(parent.board) && board.length === parent.board.length + 2)) return
  const changed = `${parent.street}Actions`
  if (!histories.every(key => (child[key] ?? '') === (key === changed
    ? [parent[key], step.code].filter(Boolean).join('-') : parent[key]))) return
  return parent.actions.find(action => action.code === step.code ||
    (action.kind === step.kind && action.sizeBb === step.committedAfterBb))
}

export function followSampledStudyAction(parent: SpotSolutionModel, prior: StudySeatRanges,
  action: SpotSolutionModel['actions'][number]): StudyRangeInput {
  const policy = Object.fromEntries(parent.combos.map(row => [
    cards(row.combo).filter(card => card !== undefined).sort((a, b) => a - b).map(cardText).join(''), row.probs,
  ]))
  const range = prior[parent.actorPos]
  const posterior = range && projectObservedAction(range, parent.board, action.code, policy, 'study')
  if (!posterior) throw new Error(`父节点没有观测到 ${parent.actorPos} 选择 ${action.label} 的正概率组合，无法从此行动继承范围。`)
  return { kind: 'parent-action', parentId: parent.solverProvenance!.solutionId,
    ranges: { ...prior, [parent.actorPos]: posterior } }
}

export type AppliedStudyRanges = {
  input: StudyRangeInput
  customInputs: string
  parent?: SpotSolutionModel
}

/** Follow only the current line's solved ancestors when the action rail rewinds or branches. */
export function findStudyContinuation(solved: WeakMap<SpotSolutionModel, AppliedStudyRanges>,
  previous: SpotSolutionModel, location: GtoSpotQuery, state: HandProgressionState, custom: StudySeatRanges) {
  let node: SpotSolutionModel | undefined = previous
  while (node) {
    const parent: SpotSolutionModel = node
    const applied = solved.get(parent)
    if (!applied) return
    if (parent.board === location.board && parent.gametype === location.gametype && parent.depth === location.depth &&
      histories.every(key => parent[key] === (location[key] ?? ''))) {
      if (applied.input.kind !== 'parent-action' || applied.customInputs !== JSON.stringify(custom)) return
      return { parent: applied.parent, rangeInput: () => applied.input }
    }
    const edge = sampledStudyEdge(parent, location, state)
    if (edge) {
      const rangeInput = () => {
        const input = followSampledStudyAction(parent, applied.input.ranges, edge)
        if (parent.street === state.street) return input
        // An explicit range entered for the new street takes precedence.
        const overrides = Object.entries(custom).filter(([pos, range]) => state.currentActivePositions.includes(pos) && range.trim())
        return { ...input, ranges: { ...input.ranges, ...Object.fromEntries(overrides) } }
      }
      return { parent, rangeInput }
    }
    node = applied.parent
  }
}
