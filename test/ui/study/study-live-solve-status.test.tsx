/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { renderToString } from 'remix/component/server'

import { StudyNashConvStatus, StudySolveStatus } from '../../../app/features/study/public/solver/solve-status.tsx'
import { createStudySpotPreview } from '../../../app/features/study/public/spot/solution-model.ts'
import type { FullTreeEvidence } from '../../../app/data/public/full-tree.ts'

function detailsText(html: string): string {
  return html.split('<dl>')[1]!.split('</dl>')[0]!.replace(/<[^>]*>/g, '')
}

test('Study hides the NashConv badge during lookup and preserves an exact zero after solving', async () => {
  const preview = createStudySpotPreview({
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', board: 'AsAhAd9c7s',
    preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-X', turnActions: 'X-X', riverActions: '', historySpot: 4,
  })
  const render = (spot = preview, pending = false) => renderToString(<StudyNashConvStatus spot={spot} pending={pending} />)
  const measured = { ...preview, browserConvergence: {
    stopReason: 'target_reached' as const, nashConvTarget: 0.05, nashConvBb: 0, iterationBudget: 31,
  } }
  const exact = await render(measured)
  expect(exact).toContain('data-state="measured"')
  expect(exact.replace(/<[^>]*>/g, '')).toContain('NashConv 0 BB')
  const pending = await render(measured, true)
  expect(pending).not.toContain('data-tst="study-nash-conv"')
  expect(pending).not.toContain('等待结果')
  expect(await render()).toContain('data-state="uncomputed"')
  expect(await render({ ...preview, exactPrecomputed: true })).toContain('data-state="cache"')
})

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
  expect(detailsText(missed)).toContain('模型内 NashConv / 早停阈值0.2 BB / 0.05 BB')
  expect(await render({ ...evidence, nashConv: 0.05 })).not.toContain('未达到模型 NashConv 目标')
  const noTarget = await render({ ...evidence, nashConv: 0, nashConvTarget: undefined, evUnit: '奖金池百分点' })
  expect(noTarget).not.toContain('未达到模型 NashConv 目标')
  expect(detailsText(noTarget)).toContain('模型内 NashConv / 早停阈值0 奖金池百分点 / 未启用')
})

test('Study solve details show compact sampled training metadata and no unsupported convergence value', async () => {
  const preview = createStudySpotPreview({
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', board: 'JsTh4h6c',
    preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-B33-C', turnActions: '', riverActions: '', historySpot: 3,
  })
  const fullTreeEvidence: FullTreeEvidence = {
    algorithm: 'mccfr', stopReason: 'iteration_limit', iterationBudget: 48,
    nashConv: null, evUnit: 'BB', nodes: 409,
    combinationsBySeat: { BB: 1128, BTN: 1128 }, actorClassCoverage: { solved: 169, input: 169 },
    checkdownSamples: 32, jointHands: 400, conditionedActions: 6,
    sampledStudy: {
      updateRule: 'vanilla', trainingDealsPerSeed: 196608, evaluationDealsPerSeed: 98304,
      maxFrequencyDrift: 0.0062, unstableClasses: 1025, lastStrategyStreet: 3,
    },
  }
  const html = await renderToString(<StudySolveStatus spot={{
    ...preview, solvedInBrowser: true, solverEngine: 'cpp17', fullTreeEvidence, elapsedMs: 5990, iterations: 48,
  }} />)
  const status = html.split('data-tst="study-solve-status">')[1]!.split('</span>')[0]!
  expect(status.replace(/<[^>]*>/g, '').trim()).toBe('RiverBench GTO (WASM) · 采样 MCCFR · 5.990s')
  const details = detailsText(html)
  expect(details).toContain('训练轮数/训练轮数上限48 / 48 轮')
  expect(details).toContain('求解耗时5.990 s')
  expect(details).toContain('求解算法采样 MCCFR（Vanilla CFR）')
  expect(details).toContain('模型内 NashConv / 早停阈值未计算 / 未启用 · 当前节点超出验证模型的计算范围')
  expect(details).toContain('各座输入底牌')
  expect(details).toContain('手型覆盖169/169')
  expect(details).toContain('两次训练频率差至少 20 个百分点的手牌1,025')
  expect(details).toContain('后续街策略分组按起手牌类别和成牌类别共享策略。')
  expect(html).not.toContain('<dt>训练样本</dt>')
  expect(details).not.toMatch(/遗憾更新|范围更新|独立评估样本|两次整体频率差|混频差|下注模型|精度说明|\bms\b/)

  const pooled = { ...preview, fullTreeEvidence: { ...fullTreeEvidence, sampledStudy: {
    ...fullTreeEvidence.sampledStudy!, lastStrategyStreet: 2,
    continuationCoverage: { trainedAverage: 960, evaluated: 1000 },
  } } }
  const pooledDetails = detailsText(await renderToString(<StudySolveStatus spot={pooled} />))
  expect(pooledDetails).toContain('后续决策训练覆盖960 / 1,000')
  expect(pooledDetails).toContain('按估计摊牌权益共享策略')
  expect(pooledDetails).not.toContain('后续街策略分组')

  const estimated = { ...preview, solvedInBrowser: true, solverEngine: 'cpp17' as const, fullTreeEvidence: {
    ...fullTreeEvidence, evUnit: '奖金池百分点' as const, sampledStudy: {
      ...fullTreeEvidence.sampledStudy!, nashConvEstimate: { gain: -0.12, standardError: 0.03, validationDealsPerSeed: 2048 },
    },
  } }
  const badge = await renderToString(<StudyNashConvStatus spot={estimated} pending={false} />)
  expect(badge).not.toContain('data-tst="study-nash-conv"')
  const estimatedHtml = await renderToString(<StudySolveStatus spot={estimated} />)
  const estimatedDetails = detailsText(estimatedHtml)
  expect(estimatedDetails).toContain('采样应对收益-0.12 奖金池百分点')
  expect(estimatedHtml).toContain('数值可为负，不能据此判断是否收敛')
  expect(estimatedDetails).toContain('标准误 0.03 奖金池百分点')
  const zeroEstimate = { ...estimated, fullTreeEvidence: { ...estimated.fullTreeEvidence,
    sampledStudy: { ...estimated.fullTreeEvidence.sampledStudy,
      nashConvEstimate: { gain: 0, standardError: 0, validationDealsPerSeed: 2048 },
    },
  } }
  const zeroBadge = await renderToString(<StudyNashConvStatus spot={zeroEstimate} pending={false} />)
  expect(zeroBadge).not.toContain('data-tst="study-nash-conv"')

  const bounded = { ...estimated, fullTreeEvidence: { ...estimated.fullTreeEvidence, evUnit: 'BB' as const,
    sampledStudy: { ...estimated.fullTreeEvidence.sampledStudy,
      responseUpperBound: { maxGain: 0.6148, confidence: 0.95, validationDealsPerSeed: 4096 },
    },
  } }
  expect(await renderToString(<StudyNashConvStatus spot={bounded} pending={false} />)).not.toContain('data-tst="study-nash-conv"')
  expect(detailsText(await renderToString(<StudySolveStatus spot={bounded} />))).toContain('最佳应对收益上界0.615 BB')
})

test('Study compares the single-street result before rounding NashConv for display', async () => {
  const preview = createStudySpotPreview({
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', board: 'AsAhAd9c7s',
    preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-X', turnActions: 'X-X', riverActions: '', historySpot: 4,
  })
  const render = (nashConvBb: number) => renderToString(<StudySolveStatus spot={{
    ...preview, solvedInBrowser: true, solverEngine: 'cpp17', solverBackend: 'wasm_fast_cfr',
    exploitabilityBb100: 0, iterations: 20,
    browserConvergence: { stopReason: 'iteration_limit', nashConvTarget: 0.000001, nashConvBb, iterationBudget: 31 },
  }} />)
  const missed = await render(0.00001)
  expect(missed).toContain('未达到模型 NashConv 目标')
  expect(detailsText(missed)).toContain('训练轮数/训练轮数上限20 / 31 轮')
  expect(detailsText(missed)).toContain('模型内 NashConv / 早停阈值0.00001 BB / 0.000001 BB')
  expect(await render(0.0000001)).not.toContain('未达到模型 NashConv 目标')
})
