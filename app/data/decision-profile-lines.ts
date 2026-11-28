import {
  PROFILE_ACTIONS, PROFILE_STREETS, type ProfileAction, type ProfileActionLineGroup, type ProfileStreet,
} from '../actions/analyze/public/decision-profile-types.ts'
import type { DecisionSample } from './decision-profile-samples.ts'

type LineDecision = Pick<DecisionSample, 'handId' | 'street' | 'action'>

interface LineGroup {
  hands: number
  branches: Map<string, LineBranch>
}

interface LineBranch extends LineGroup {
  street: ProfileStreet
  actions: ProfileAction[]
  exampleId: string
}

const VISIBLE_BRANCHES = 6

function summarize(group: LineGroup): ProfileActionLineGroup {
  const ranked = [...group.branches.values()].sort((a, b) => b.hands - a.hands)
  const continued = ranked.reduce((sum, branch) => sum + branch.hands, 0)
  const visible = ranked.slice(0, VISIBLE_BRANCHES)
  return {
    hands: group.hands,
    ended: group.hands - continued,
    otherHands: continued - visible.reduce((sum, branch) => sum + branch.hands, 0),
    branches: visible.map((branch) => ({
      street: branch.street,
      actions: branch.actions,
      hands: branch.hands,
      exampleId: branch.exampleId,
      next: summarize(branch),
    })),
  }
}

// The caller passes chronologically ordered hands so each branch can link to its most recent example.
export function buildActionLines(hands: ReadonlyArray<readonly LineDecision[]>): ProfileActionLineGroup {
  const root: LineGroup = { hands: 0, branches: new Map() }
  for (const decisions of hands) {
    const exampleId = decisions[0]?.handId
    if (!exampleId) continue
    const byStreet = Object.groupBy(decisions, (decision) => decision.street)
    let group = root
    group.hands++

    for (const street of PROFILE_STREETS) {
      const streetDecisions = byStreet[street]
      if (!streetDecisions) continue
      const actions = streetDecisions.map(({ action }) => PROFILE_ACTIONS[action])
      const key = street + ':' + actions.join(',')
      let branch = group.branches.get(key)
      if (!branch) {
        branch = { street, actions, exampleId, hands: 0, branches: new Map() }
        group.branches.set(key, branch)
      }
      branch.hands++
      branch.exampleId = exampleId
      group = branch
    }
  }
  return summarize(root)
}
