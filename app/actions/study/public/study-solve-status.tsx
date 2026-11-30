import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { FULL_TREE_LABELS } from '../../../data/public/full-tree.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { WASM_STOP_LABELS } from '../../../data/public/wasm-solver.ts'
import { PREFLOP_ALGORITHM_LABELS } from './study-live-preflop.ts'
import { compactStudyLabel } from './study-solver-settings.ts'

export function StudySolveStatus(handle: Handle<{ spot: SpotSolutionModel }>) {
  let open = false
  let hovering = false
  let trigger: HTMLButtonElement
  let card: HTMLDivElement

  function positionCard() {
    if (!open) return
    // The card ends at the trigger edge by default. Keep it within the visible page.
    const anchor = trigger.getBoundingClientRect()
    const viewport = trigger.ownerDocument.documentElement
    const width = card.offsetWidth
    const left = Math.max(8, Math.min(anchor.right - width, viewport.clientWidth - width - 8))
    card.style.setProperty('--study-solve-card-shift', `${left - (anchor.right - width)}px`)
    card.toggleAttribute('data-above', anchor.bottom + card.offsetHeight + 8 > viewport.clientHeight && anchor.top >= card.offsetHeight + 8)
  }

  function setOpen(next: boolean) {
    if (open === next) return
    open = next
    if (open) handle.queueTask((signal) => {
      if (!signal.aborted) positionCard()
    })
    void handle.update()
  }

  return () => {
    const { spot } = handle.props
    const evidence = spot.fullTreeEvidence
    const sampled = evidence?.sampledPreflop ?? evidence?.sampledStudy
    const statusKind = evidence ? 'full-tree' : 'browser-solve'
    const cardId = `study-${statusKind}-details`
    const elapsedMs = spot.elapsedMs ?? 0
    const algorithm = evidence?.algorithm === 'mccfr' ? '采样 MCCFR' : evidence ? FULL_TREE_LABELS[evidence.algorithm].replace('全树 ', '全树')
      : compactStudyLabel(spot.solverBackend) ?? (spot.street === 'preflop' ? PREFLOP_ALGORITHM_LABELS.fast : '单街 CFR+')
    const iterationBudget = evidence?.iterationBudget ?? spot.browserSolveRequest?.iterationBudget
    const stopReason = evidence?.stopReason ?? spot.browserConvergence?.stopReason
    const nashConvTarget = evidence?.nashConvTarget ?? spot.browserConvergence?.nashConvTarget
    const coverage = evidence?.actorClassCoverage
    const nashConv = evidence?.nashConv ?? spot.browserConvergence?.nashConvBb
    const missedTarget = nashConv !== undefined && nashConvTarget !== undefined && nashConv > nashConvTarget
    const approximation = sampled ? ['翻前', '翻牌', '转牌', '河牌'][sampled.lastStrategyStreet] + '下注模型' : evidence ? '代表范围'  : (spot.browserSolveRequest?.numOpponents ?? 1) > 1 ? '双人近似' : undefined
    const checkdownRunouts = evidence?.checkdownSamples
      ? spot.street === 'river' ? '使用当前公共牌' : spot.street === 'turn' ? '枚举所有合法河牌' : `每组 ${evidence.checkdownSamples} 次采样`
      : undefined

    return (
      <div class="rw-study-solve-source" mix={[
        on('pointerenter', (event) => {
          if (event.pointerType === 'touch') return
          hovering = true
          setOpen(true)
        }),
        on('pointerleave', (event) => {
          if (event.pointerType === 'touch') return
          hovering = false
          if (!trigger.matches(':focus-visible')) setOpen(false)
        }),
        ref((node, signal) => {
          node.ownerDocument.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') setOpen(false)
          }, { signal })
          node.ownerDocument.addEventListener('pointerdown', (event) => {
            if (!node.contains(event.target as Node)) setOpen(false)
          }, { signal })
          node.ownerDocument.defaultView?.addEventListener('resize', positionCard, { signal })
        }),
      ]}>
        <button type="button" class="rw-study-solve-source-trigger" data-tst={`study-${statusKind}-source`}
          aria-label="求解详情" aria-controls={cardId} aria-expanded={open}
          aria-describedby={missedTarget ? `${cardId}-target-missed` : undefined} mix={[
            ref((node) => { trigger = node }),
            on('focus', () => setOpen(true)),
            on('blur', () => { if (!hovering) setOpen(false) }),
            on('click', () => setOpen(true)),
          ]}>
          <span role="status" data-tst="study-solve-status">
            RiverBench GTO (WASM) · {algorithm} · {(elapsedMs / 1000).toFixed(3)}s
            {approximation ? ` · ${approximation}` : null}
          </span>
          {missedTarget ? <span id={`${cardId}-target-missed`} class="block text-[10px]">未达到模型 NashConv 目标</span> : null}
        </button>
        <div id={cardId} hidden={!open} role="tooltip" class="rw-study-solve-card"
          data-tst={`study-${statusKind}-evidence`} data-algorithm={evidence?.algorithm ?? spot.solverBackend}
          mix={ref((node) => { card = node })}>
          <dl>
            <dt>求解引擎</dt><dd>C++17 WASM</dd>
            {spot.iterations !== undefined ? <><dt>{sampled ? '每次训练轮数' : '迭代次数'}</dt><dd>{spot.iterations.toLocaleString('zh-CN')} 轮</dd></> : null}
            {iterationBudget !== undefined ? <><dt>配置的迭代上限</dt><dd>{iterationBudget.toLocaleString('zh-CN')} 轮</dd></> : null}
            <dt>求解耗时</dt><dd>{elapsedMs.toLocaleString('zh-CN')} ms</dd>
            {stopReason ? <>
              <dt>停止原因</dt><dd data-tst={`study-${statusKind}-stop-reason`}>{sampled ? '达到训练样本预算' : WASM_STOP_LABELS[stopReason]}</dd>
            </> : null}
            {nashConvTarget !== undefined ? <>
              <dt>NashConv 目标</dt><dd>{nashConvTarget} {evidence?.evUnit ?? 'BB'}</dd>
            </> : null}
            {evidence ? <>
              <dt>模型节点</dt><dd>{evidence.nodes.toLocaleString('zh-CN')}</dd>
              {evidence.nashConv !== null ? <><dt>模型 NashConv</dt><dd>{evidence.nashConv.toPrecision(3)} {evidence.evUnit}</dd></> : null}
              {sampled ? <>
                <dt>遗憾更新</dt><dd>{FULL_TREE_LABELS[sampled.updateRule].replace('全树 ', '')}</dd>
                {evidence.sampledPreflop
                  ? <><dt>各座起手范围</dt><dd>全部 1,326 种组合等权发牌 · 策略按 169 类训练</dd></>
                  : <><dt>各座输入底牌</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) =>
                      `${pos} ${count.toLocaleString('zh-CN')}`).join(' · ')}</dd>
                    <dt>范围更新</dt><dd>{evidence.conditionedActions ? `按 ${evidence.conditionedActions} 次历史动作估算` : '按合法底牌等权发牌'}</dd></>}
                {coverage ? <><dt>手型覆盖</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                <dt>训练样本</dt><dd>两次独立求解 · 每次 {sampled.trainingDealsPerSeed.toLocaleString('zh-CN')} 局</dd>
                <dt>独立评估样本</dt><dd>每次 {sampled.evaluationDealsPerSeed.toLocaleString('zh-CN')} 局</dd>
                <dt>两次整体频率差</dt><dd>最大 {(sampled.maxFrequencyDrift * 100).toFixed(2)} 个百分点</dd>
                <dt>混频差 ≥ 20 个百分点</dt><dd>{sampled.unstableClasses} {evidence.sampledPreflop ? '/ 169 类' : '个策略分组'}</dd>
                {evidence.sampledPreflop ? <>
                  <dt>下注模型</dt><dd>开池到 2.5 BB · 可反加到 8 BB 或全下 · 翻后过牌至摊牌</dd>
                  <dt>抽水</dt><dd>5% · 封顶 4 BB · 无翻牌不抽水</dd>
                </> : <><dt>下注模型</dt><dd>保留至{['翻前', '翻牌', '转牌', '河牌'][sampled.lastStrategyStreet]}的有限下注分支，其后过牌至摊牌。</dd></>}
                <dt>精度说明</dt><dd>两次频率差反映结果对采样的敏感程度。</dd>
              </> : <>
                {coverage ? <><dt>代表手型</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                <dt>各座代表底牌</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) => `${pos} ${count}`).join(' · ')}</dd>
                {checkdownRunouts ? <>
                  <dt>摊牌结算</dt><dd>{evidence.jointHands.toLocaleString('zh-CN')} 组兼容底牌 · {checkdownRunouts}</dd>
                </> : null}
                <dt>下注模型</dt><dd>{spot.street === 'river' ? '当前街使用简化下注尺寸。' : '当前街使用简化下注尺寸，后续街过牌至摊牌。'}</dd>
                <dt>精度说明</dt><dd>NashConv 衡量当前代表底牌、下注树和发牌模型内的收敛程度。</dd>
              </>}
            </> : <StudyBrowserSolveEvidence spot={spot} />}
          </dl>
        </div>
      </div>
    )
  }
}

function StudyBrowserSolveEvidence(handle: Handle<{ spot: SpotSolutionModel }>) {
  return () => {
    const { spot } = handle.props
    const { preflopRangeEvidence: prior, rangeCoverage: coverage, rangeConditioning: posterior, browserSolveRequest: request } = spot
    const opponentCount = request?.numOpponents ?? 1
    const sampled = coverage && (coverage.heroSolved < coverage.heroInput || coverage.villainSolved < coverage.villainInput)
    const fastPostflop = spot.solverBackend === 'wasm_fast_cfr' && spot.street !== 'preflop'
    return <>
      {spot.exploitabilityBb100 !== undefined ? <><dt>NashConv</dt><dd>{spot.exploitabilityBb100} bb/100</dd></> : null}
      {fastPostflop ? <>
        <dt>求解模型</dt><dd>{opponentCount > 1 ? `${opponentCount + 1} 人底池的双人近似` : '单街下注 · 摊牌延续'}</dd>
      </> : null}
      {prior ? <>
        <dt>翻前动作匹配</dt><dd>{prior.total ? `${prior.matched}/${prior.total} · 未核实组合低权重` : '缺少完整行动，按合法组合等权估算'}</dd>
      </> : null}
      {coverage ? <>
        <dt>组合覆盖</dt>
        <dd>{spot.actorPos} {coverage.heroSolved}/{coverage.heroInput}、{spot.villainPos} {coverage.villainSolved}/{coverage.villainInput}
          {sampled ? ' · 代表组合近似' : null}</dd>
      </> : null}
      {posterior ? <><dt>按行动估算范围</dt><dd>{posterior.applied}/{posterior.total}</dd></> : null}
    </>
  }
}
