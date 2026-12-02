import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { compactStudyLabel, STUDY_STREETS } from './study-solver-settings.ts'
import { STUDY_UPDATE_RULE_LABELS, studyCopy } from './study-copy.ts'

function studyNashConv(spot: SpotSolutionModel | undefined, prizePoolPoints: string) {
  const evidence = spot?.fullTreeEvidence
  return {
    nashConv: evidence ? evidence.nashConv : spot?.browserConvergence?.nashConvBb,
    nashConvTarget: evidence ? evidence.nashConvTarget : spot?.browserConvergence?.nashConvTarget,
    nashConvUnit: evidence?.evUnit === '奖金池百分点' ? prizePoolPoints : 'BB',
    estimate: evidence?.sampledPreflop?.nashConvEstimate ?? evidence?.sampledStudy?.nashConvEstimate,
    responseUpperBound: evidence?.sampledStudy?.responseUpperBound,
  }
}

function formatNashConv(value: number | null | undefined, unit: string) {
  return value == null || !Number.isFinite(value) ? undefined : `${Number(value.toPrecision(4))} ${unit}`
}

function formatResponseUpperBound(value: number, unit: string, locale: string) {
  const roundedUp = Math.ceil(value * 1_000) / 1_000
  return `${roundedUp.toLocaleString(locale, { maximumFractionDigits: 3 })} ${unit}`
}

function offlineNashConv(spot: SpotSolutionModel | undefined, { sampling }: ReturnType<typeof studyCopy>) {
  const evidence = spot?.sampleEvidence
  if (evidence?.sampledNashConv !== undefined) {
    return formatNashConv(evidence.sampledNashConv, evidence.utilityUnits === 'chips' ? sampling.chipUnits : sampling.prizeUnits)
  }
  return formatNashConv(evidence?.sampledNashConvBb100, 'bb/100')
}

export function StudyNashConvStatus(handle: Handle<{ spot?: SpotSolutionModel; pending: boolean }>) {
  return () => {
    const locale = getUiLocale(handle)
    const copy = studyCopy(locale)
    const { spot, pending } = handle.props
    const { nashConv, nashConvUnit, responseUpperBound } = studyNashConv(spot, copy.prizePoolPoints)
    const value = formatNashConv(nashConv, nashConvUnit)
    const offline = offlineNashConv(spot, copy)
    const sampled = spot?.fullTreeEvidence?.algorithm === 'mccfr' || spot?.solverBackend === 'wasm_sampled_mccfr' || spot?.livePreflopEvidence
    const cached = spot?.gtoLibrarySource || spot?.exactPrecomputed
    const state = pending ? 'pending' : value !== undefined ? 'measured'
      : responseUpperBound ? 'response-upper-bound'
      : offline !== undefined ? 'offline-estimated' : sampled ? 'sampled' : cached ? 'cache' : 'uncomputed'
    const text = {
      pending: copy.nashConvPending, measured: value, sampled: copy.sampledNashConvUnavailable,
      'offline-estimated': `${copy.nashConvOfflineEstimate} ${offline}`,
      'response-upper-bound': responseUpperBound ? formatResponseUpperBound(responseUpperBound.maxGain, nashConvUnit, locale) : undefined,
      cache: copy.nashConvCacheUnavailable, uncomputed: copy.notCalculated,
    }[state]
    return (
      <span class="rw-study-nash-conv" data-tst="study-nash-conv" data-state={state} role="status">
        <strong>{state === 'response-upper-bound' ? copy.responseUpperBound : 'NashConv'}</strong>{' '}<span>{text}</span>
      </span>
    )
  }
}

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
        ? locale === 'zh' ? `全树${STUDY_UPDATE_RULE_LABELS[evidence.algorithm]}` : `Full-tree ${STUDY_UPDATE_RULE_LABELS[evidence.algorithm]}`
        : compactStudyLabel(spot.solverBackend) ?? (spot.street === 'preflop' ? copy.preflopAlgorithms.fast : copy.streetCfr)
    const iterationBudget = evidence ? evidence.iterationBudget
      : spot.browserConvergence?.iterationBudget ?? spot.browserSolveRequest?.iterationBudget
    const stopReason = evidence ? evidence.stopReason : spot.browserConvergence?.stopReason
    const coverage = evidence?.actorClassCoverage
    const { nashConv, nashConvTarget, nashConvUnit, estimate, responseUpperBound } = studyNashConv(spot, copy.prizePoolPoints)
    const exact = formatNashConv(nashConv, nashConvUnit)
    const responseGain = formatNashConv(estimate?.gain, nashConvUnit)
    const standardError = formatNashConv(estimate?.standardError, nashConvUnit)
    const missedTarget = nashConv != null && nashConvTarget !== undefined && nashConv > nashConvTarget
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
            <dd>{algorithm}{sampled ? copy.updateRule(STUDY_UPDATE_RULE_LABELS[sampled.updateRule]) : null}</dd>
            <dt>{copy.nashConvAndLimit}</dt>
            <dd>
              {exact ?? copy.notCalculated} / {formatNashConv(nashConvTarget, nashConvUnit) ?? copy.inactive}
              {sampled ? ` · ${copy.nashConvSampledEarlyStopUnavailable}` : null}
            </dd>
            {responseUpperBound ? <>
              <dt>{copy.responseUpperBound}</dt>
              <dd data-tst="study-response-upper-bound" aria-describedby={`${cardId}-response-upper-bound-help`}>
                {formatResponseUpperBound(responseUpperBound.maxGain, nashConvUnit, locale)}
                <span class="block text-text-secondary">{copy.responseUpperBoundDetails(
                  responseUpperBound.confidence.toLocaleString(locale, { style: 'percent' }),
                  responseUpperBound.validationDealsPerSeed.toLocaleString(locale),
                )}</span>
              </dd>
            </> : null}
            {responseGain === undefined ? null : <>
              <dt>{copy.sampledResponseGain}</dt>
              <dd data-tst="study-response-gain" aria-describedby={`${cardId}-response-gain-help`}>
                {responseGain}
                {standardError === undefined ? null : <span class="block text-text-secondary">{copy.nashConvStandardError} {standardError}</span>}
              </dd>
            </>}
            {evidence?.sampledStudy && spot.street !== 'preflop' && !spot.ploBuckets ? <>
              <dt>{copy.sampledUnstableHands}</dt><dd>{evidence.sampledStudy.unstableClasses.toLocaleString(locale)}</dd>
            </> : null}
            {evidence?.sampledStudy && spot.street !== 'preflop' && spot.street !== 'river' && !spot.ploBuckets ? <>
              <dt>{copy.sampledFuturePolicy}</dt><dd>{copy.sampledFuturePolicyDetails}</dd>
            </> : null}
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
          {responseUpperBound ? <p id={`${cardId}-response-upper-bound-help`} class="mt-2 text-text-secondary">{copy.responseUpperBoundHelp}</p> : null}
          {responseGain === undefined ? null : <p id={`${cardId}-response-gain-help`} class="mt-2 text-text-secondary">{copy.sampledResponseGainHelp}</p>}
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
