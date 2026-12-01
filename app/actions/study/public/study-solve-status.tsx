import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { PREFLOP_ALGORITHM_LABELS } from './study-live-preflop.ts'
import { compactStudyLabel, STUDY_STREETS } from './study-solver-settings.ts'
import { studyCopy } from './study-copy.ts'

const UPDATE_RULES = { vanilla: 'Vanilla CFR', cfr_plus: 'CFR+', dcfr: 'DCFR' }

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
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const { spot } = handle.props
    const evidence = spot.fullTreeEvidence
    const sampled = evidence?.sampledPreflop ?? evidence?.sampledStudy
    const statusKind = evidence ? 'full-tree' : 'browser-solve'
    const cardId = `study-${statusKind}-details`
    const elapsedSeconds = ((spot.elapsedMs ?? 0) / 1000).toFixed(3)
    const algorithm = evidence?.algorithm === 'mccfr' ? copy.sampledMccfr
      : evidence
        ? locale === 'zh' ? `全树${UPDATE_RULES[evidence.algorithm]}` : `Full-tree ${UPDATE_RULES[evidence.algorithm]}`
        : compactStudyLabel(spot.solverBackend) ?? (spot.street === 'preflop' && locale === 'zh' ? PREFLOP_ALGORITHM_LABELS.fast : copy.streetCfr)
    const iterationBudget = evidence ? evidence.iterationBudget
      : spot.browserConvergence?.iterationBudget ?? spot.browserSolveRequest?.iterationBudget
    const stopReason = evidence ? evidence.stopReason : spot.browserConvergence?.stopReason
    const nashConvTarget = evidence ? evidence.nashConvTarget : spot.browserConvergence?.nashConvTarget
    const coverage = evidence?.actorClassCoverage
    const nashConv = evidence ? evidence.nashConv : spot.browserConvergence?.nashConvBb
    const missedTarget = nashConv != null && nashConvTarget !== undefined && nashConv > nashConvTarget
    const nashConvUnit = evidence?.evUnit === '奖金池百分点' ? copy.prizePoolPoints : 'BB'
    const formatNashConv = (value: number | null | undefined, missing: string) =>
      value == null || !Number.isFinite(value) ? missing : `${Number(value.toPrecision(4))} ${nashConvUnit}`
    const approximation = sampled
      ? copy.bettingModel(copy.streets[STUDY_STREETS[sampled.lastStrategyStreet] ?? spot.street])
      : evidence ? copy.representativeRanges
        : (spot.browserSolveRequest?.numOpponents ?? 1) > 1 ? copy.headsUpApproximation : undefined
    const checkdownRunouts = evidence?.checkdownSamples
      ? spot.street === 'river' ? copy.currentBoardRunout
        : spot.street === 'turn' ? copy.allRivers : copy.runoutSamples(evidence.checkdownSamples)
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
          aria-label={copy.solveDetails} aria-controls={cardId} aria-expanded={open}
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
          {missedTarget ? <span id={`${cardId}-target-missed`} class="block text-[10px]">{copy.missedTarget}</span> : null}
        </button>
        <div id={cardId} hidden={!open} role="tooltip" class="rw-study-solve-card"
          data-tst={`study-${statusKind}-evidence`} data-algorithm={evidence?.algorithm ?? spot.solverBackend}
          mix={ref((node) => { card = node })}>
          <dl>
            <dt>{copy.solverEngine}</dt><dd>C++17 WASM</dd>
            <dt>{copy.roundsLimit}</dt>
            <dd>{spot.iterations?.toLocaleString(locale) ?? '—'} / {iterationBudget?.toLocaleString(locale) ?? '—'} {copy.rounds}</dd>
            <dt>{copy.solveTime}</dt><dd>{elapsedSeconds} s</dd>
            {stopReason ? <>
              <dt>{copy.stopReason}</dt><dd data-tst={`study-${statusKind}-stop-reason`}>{sampled ? copy.sampleBudget : copy.stops[stopReason]}</dd>
            </> : null}
            <dt>{copy.solverAlgorithm}</dt>
            <dd>{algorithm}{sampled ? copy.updateRule(UPDATE_RULES[sampled.updateRule]) : null}</dd>
            <dt>{copy.nashConvAndLimit}</dt>
            <dd>{formatNashConv(nashConv, copy.notCalculated)} / {formatNashConv(nashConvTarget, copy.inactive)}</dd>
            {evidence ? <>
              <dt>{copy.treeNodes}</dt><dd>{evidence.nodes.toLocaleString(locale)}</dd>
              {sampled ? <>
                {evidence.sampledPreflop
                  ? <><dt>{copy.startingRanges}</dt><dd>{copy.equalDeal}</dd></>
                  : <><dt>{copy.combinationsBySeat}</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) =>
                      `${pos} ${count.toLocaleString(locale)}`).join(' · ')}</dd></>}
                {coverage ? <><dt>{copy.handCoverage}</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                {evidence.sampledPreflop ? <>
                  <dt>{copy.rake}</dt><dd>{copy.rakeSummary}</dd>
                </> : null}
              </> : <>
                {coverage ? <><dt>{copy.representativeHands}</dt><dd>{coverage.solved}/{coverage.input}</dd></> : null}
                <dt>{copy.representativeHandsBySeat}</dt><dd>{Object.entries(evidence.combinationsBySeat).map(([pos, count]) => `${pos} ${count}`).join(' · ')}</dd>
                {checkdownRunouts ? <>
                  <dt>{copy.showdown}</dt><dd>{copy.compatibleHands(evidence.jointHands.toLocaleString(locale), checkdownRunouts)}</dd>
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
    const copy = studyCopy(getUiLocale(handle))
    const { spot } = handle.props
    const { preflopRangeEvidence: prior, rangeCoverage: coverage } = spot
    const sampled = coverage && (coverage.heroSolved < coverage.heroInput || coverage.villainSolved < coverage.villainInput)
    return <>
      {prior ? <>
        <dt>{copy.matchedPreflop}</dt><dd>{prior.total ? `${prior.matched}/${prior.total} · ${copy.lowWeight}` : copy.unmatchedPreflop}</dd>
      </> : null}
      {coverage ? <>
        <dt>{copy.comboCoverage}</dt>
        <dd>{spot.actorPos} {coverage.heroSolved}/{coverage.heroInput} · {spot.villainPos} {coverage.villainSolved}/{coverage.villainInput}
          {sampled ? ` · ${copy.sampledCombos}` : null}</dd>
      </> : null}
    </>
  }
}
