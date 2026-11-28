import {
  PROFILE_ACTIONS, PROFILE_LINE_FILTERS, PROFILE_STREETS,
  type ProfileLineAction, type ProfileLineFilter, type ProfileActionLineGroup, type ProfileStreet,
} from './public/decision-profile-types.ts'
import type { DecisionSample } from './decision-profile-samples.ts'

type LineDecision = Pick<DecisionSample, 'handId' | 'street' | 'action'> & Partial<Pick<DecisionSample, 'lineActions'>>
type Example = { id: string; order: number }

interface LineGroup {
  hands: number
  endedExamples: Example[]
  branches: Map<string, LineBranch>
}

interface LineBranch extends LineGroup {
  street: ProfileStreet
  actions: ProfileLineAction[]
  examples: Example[]
}

const VISIBLE_BRANCHES = 6
const EXAMPLE_LIMIT = 3

function rememberExample(examples: Example[], example: Example) {
  examples.unshift(example)
  if (examples.length > EXAMPLE_LIMIT) examples.pop()
}

function summarize(group: LineGroup): ProfileActionLineGroup {
  const ranked = [...group.branches.values()].sort((a, b) => b.hands - a.hands)
  const continued = ranked.reduce((sum, branch) => sum + branch.hands, 0)
  const visible = ranked.slice(0, VISIBLE_BRANCHES)
  const hidden = ranked.slice(VISIBLE_BRANCHES)
  return {
    hands: group.hands,
    ended: group.hands - continued,
    otherHands: hidden.reduce((sum, branch) => sum + branch.hands, 0),
    endedExampleIds: group.endedExamples.map(({ id }) => id),
    otherExampleIds: hidden.flatMap((branch) => branch.examples)
      .sort((a, b) => b.order - a.order).slice(0, EXAMPLE_LIMIT).map(({ id }) => id),
    branches: visible.map((branch) => ({
      street: branch.street,
      actions: branch.actions,
      hands: branch.hands,
      exampleIds: branch.examples.map(({ id }) => id),
      next: summarize(branch),
    })),
  }
}

// The caller passes chronologically ordered hands so each branch can link to recent examples.
export function buildActionLines(hands: ReadonlyArray<readonly LineDecision[]>): ProfileActionLineGroup {
  const root: LineGroup = { hands: 0, endedExamples: [], branches: new Map() }
  for (const [order, decisions] of hands.entries()) {
    const id = decisions[0]?.handId
    if (!id) continue
    const example = { id, order }
    const byStreet = Object.groupBy(decisions, (decision) => decision.street)
    let group = root
    group.hands++

    for (const street of PROFILE_STREETS) {
      const streetDecisions = byStreet[street]
      if (!streetDecisions) continue
      const actions = streetDecisions.flatMap(({ action, lineActions }) => lineActions ?? [PROFILE_ACTIONS[action]])
      const key = street + ':' + actions.join(',')
      let branch = group.branches.get(key)
      if (!branch) {
        branch = { street, actions, hands: 0, examples: [], endedExamples: [], branches: new Map() }
        group.branches.set(key, branch)
      }
      branch.hands++
      rememberExample(branch.examples, example)
      group = branch
    }

    rememberExample(group.endedExamples, example)
  }
  return summarize(root)
}

function matchesLineFilter(action: ProfileLineAction, filter: ProfileLineFilter): boolean {
  if (filter === 'bluff') return action.endsWith(':bluff')
  const move = action.replace(/:bluff$/, '')
  if (filter === '3-bet') return move === '3-bet' || move === 'squeeze'
  if (filter === '4-bet-plus') return move === '4-bet' || move === '5-bet-plus'
  if (filter === 'limp') return move === 'limp' || move === 'overlimp'
  if (filter === 'straddle') return move === 'straddle' || move === 'straddled-pot'
  return move === filter
}

export function buildActionLineFilters(hands: ReadonlyArray<readonly LineDecision[]>): Partial<Record<ProfileLineFilter, ProfileActionLineGroup>> {
  const result: Partial<Record<ProfileLineFilter, ProfileActionLineGroup>> = {}
  for (const filter of PROFILE_LINE_FILTERS) {
    const matching = hands.filter((hand) => hand.some((decision) =>
      decision.lineActions?.some((action) => matchesLineFilter(action, filter)),
    ))
    if (matching.length) result[filter] = buildActionLines(matching)
  }
  return result
}
