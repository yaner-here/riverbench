/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { renderToString } from 'remix/component/server'

import { StudySolveStatus } from '../app/actions/study/public/study-solve-status.tsx'
import { createStudySpotPreview } from '../app/actions/study/public/study-types.ts'
import type { FullTreeEvidence } from '../app/data/public/full-tree.ts'

test('Study highlights a missed live convergence target while the details are closed', async () => {
  const preview = createStudySpotPreview({
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', board: '',
    preflopActions: '', flopActions: '', turnActions: '', riverActions: '', historySpot: 0,
  })
  const evidence: FullTreeEvidence = {
    algorithm: 'cfr_plus', stopReason: 'iteration_limit', iterationBudget: 8,
    nashConvTarget: 0.05, nashConv: 0.2, evUnit: 'BB',
    nodes: 130, combinationsBySeat: { UTG: 169, BB: 2 }, checkdownSamples: 32, jointHands: 400,
  }
  const render = (fullTreeEvidence: FullTreeEvidence) => renderToString(<StudySolveStatus spot={{
    ...preview, solvedInBrowser: true, solverEngine: 'cpp17', fullTreeEvidence, elapsedMs: 120, iterations: 8,
  }} />)

  const missed = await render(evidence)
  expect(missed).toContain('aria-label="求解详情"')
  expect(missed).toContain('aria-expanded="false"')
  expect(missed).toContain('aria-describedby="study-full-tree-details-target-missed"')
  expect(missed).toContain('未达到模型 NashConv 目标')
  expect(await render({ ...evidence, nashConv: 0.05 })).not.toContain('未达到模型 NashConv 目标')
  expect(await render({ ...evidence, nashConvTarget: undefined })).not.toContain('未达到模型 NashConv 目标')
})
