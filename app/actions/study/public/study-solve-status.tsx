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
    const elapsedSeconds = ((spot.elapsedMs ?? 0) / 1000).toFixed(3)
    const algorithm = evidence?.algorithm === 'mccfr' ? '采样 MCCFR' : evidence ? FULL_TREE_LABELS[evidence.algorithm].replace('全树 ', '全树')
      : compactStudyLabel(spot.solverBackend) ?? (spot.street === 'preflop' ? PREFLOP_ALGORITHM_LABELS.fast : '单街 CFR+')
    const iterationBudget = evidence ? evidence.iterationBudget
      : spot.browserConvergence?.iterationBudget ?? spot.browserSolveRequest?.iterationBudget
    const stopReason = evidence ? evidence.stopReason : spot.browserConvergence?.stopReason
    const nashConvTarget = evidence ? evidence.nashConvTarget : spot.browserConvergence?.nashConvTarget
    const coverage = evidence?.actorClassCoverage
    const nashConv = evidence ? evidence.nashConv : spot.browserConvergence?.nashConvBb
    const missedTarget = nashConv != null && nashConvTarget !== undefined && nashConv > nashConvTarget
    const nashConvUnit = evidence?.evUnit ?? 'BB'
    const formatNashConv = (value: number | null | undefined, missing: string) =>
      value == null || !Number.isFinite(value) ? missing : `${Number(value.toPrecision(4))} ${nashConvUnit}`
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
            RiverBench GTO (WASM) · {algorithm} · {elapsedSeconds}s
            {approximation ? ` · ${approximation}` : null}
          </span>
          {missedTarget ? <span id={`${cardId}-target-missed`} class="block text-[10px]">未达到模型 NashConv 目标</span> : null}
        </button>
        <div id={cardId} hidden={!open} role="tooltip" class="rw-study-solve-card"
          data-tst={`study-${statusKind}-evidence`} data-algorithm={evidence?.algorithm ?? spot.solverBackend}
          mix={ref((node) => { card = node })}>
          <dl>
            <dt>求解引擎</dt><dd>C++17 WASM</dd>
            <dt>训练轮数/训练轮数上限</dt>
            <dd>{spot.iterations?.toLocaleString('zh-CN') ?? '—'} / {iterationBudget?.toLocaleString('zh-CN') ?? '—'} 轮</dd>
            <dt>求解耗时</dt><dd>{elapsedSeconds} s</dd>
            {stopReason ? <>
              <dt>停止原因</dt><dd data-tst={`study-${statusKind}-stop-reason`}>{sampled ? '达到训练样本预算' : WASM_STOP_LABELS[stopReason]}</dd>
            </> : null}
            <dt>求解算法</dt>
            <dd>{algorithm}{sampled ? `（${FULL_TREE_LABELS[sampled.updateRule].replace('全树 ', '')}）` : null}</dd>
            <dt>NashConv/NashConv早停阈值</dt>
            <dd>{formatNashConv(nashConv, '未计算')} / {formatNashConv(nashConvTarget, '未启用')}</dd>
            {evidence ? <>
              <dt>模型节点</dt><dd>{evidence.nodes.toLocaleString('zh-CN')}</dd>
              {sampled ? <>
                {evidence.sampledPreflop
                  ? <><dt>各座起手范围</dt><dd>全部 1,326 种组合等权发牌 · 策略按 169 类训练</dd></>
                  : <><dt>各座输入底牌</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) =>
                      `${pos} ${count.toLocaleString('zh-CN')}`).join(' · ')}</dd></>}
                {coverage ? <><dt>手型覆盖</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                {evidence.sampledPreflop ? <>
                  <dt>抽水</dt><dd>5% · 封顶 4 BB · 无翻牌不抽水</dd>
                </> : null}
              </> : <>
                {coverage ? <><dt>代表手型</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                <dt>各座代表底牌</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) => `${pos} ${count}`).join(' · ')}</dd>
                {checkdownRunouts ? <>
                  <dt>摊牌结算</dt><dd>{evidence.jointHands.toLocaleString('zh-CN')} 组兼容底牌 · {checkdownRunouts}</dd>
                </> : null}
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
    const { preflopRangeEvidence: prior, rangeCoverage: coverage } = spot
    const sampled = coverage && (coverage.heroSolved < coverage.heroInput || coverage.villainSolved < coverage.villainInput)
    return <>
      {prior ? <>
        <dt>翻前动作匹配</dt><dd>{prior.total ? `${prior.matched}/${prior.total} · 未核实组合低权重` : '缺少完整行动，按合法组合等权估算'}</dd>
      </> : null}
      {coverage ? <>
        <dt>组合覆盖</dt>
        <dd>{spot.actorPos} {coverage.heroSolved}/{coverage.heroInput}、{spot.villainPos} {coverage.villainSolved}/{coverage.villainInput}
          {sampled ? ' · 代表组合近似' : null}</dd>
      </> : null}
    </>
  }
}
