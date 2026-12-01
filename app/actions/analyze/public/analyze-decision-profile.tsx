import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import type { LocaleCode } from '../../../ui/public/i18n.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { analyzeCopy } from './analyze-copy.ts'
import { ActionLineExplorer } from './analyze-action-line-explorer.tsx'
import { ActionLineReview } from './analyze-action-line-review.tsx'
import type { FormatGroup } from './analyze-types.ts'
import {
  PROFILE_ACTIONS, PROFILE_STREETS, type DecisionProfile, type ProfileIdentity,
} from '../../../data/public/decision-profile-types.ts'
import { decisionProfileCopy } from './decision-profile-copy.ts'
import { decisionProfileLabels } from './decision-profile-labels.ts'

interface Props {
  formatGroup: FormatGroup
  batchId: string
  onReplay: (id: string) => Promise<void>
}

const COLORS = ['#8992a5', '#4f91d9', '#46bdb1', '#e8aa57', '#ba81d8']
const SIZE_COLORS = ['#8b9cb5', '#6b9ad9', '#e8aa57', '#dc826c', '#ba81d8']
const percent = (value: number) => (value * 100).toFixed(1) + '%'
type ProfileCopy = ReturnType<typeof decisionProfileCopy>['profile']

const trainingErrors: Readonly<Partial<Record<number, keyof ProfileCopy['errors']>>> = {
  400: 'invalid', 401: 'signIn', 403: 'signIn', 404: 'notFound', 429: 'busy', 504: 'deadline',
}

class ProfileRequestError extends Error {
  constructor(readonly status: number) {
    super('Decision profile request failed')
  }
}

async function fetchProfileJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new ProfileRequestError(response.status)
  return response.json()
}

function saveModel(model: NonNullable<DecisionProfile['fit']>['model']) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'riverbench-decision-model.json'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function renderDistributionBar({ counts, labels, colors, number, showCounts = true }: {
  counts: number[]; labels: readonly string[]; colors: string[]; number: Intl.NumberFormat; showCounts?: boolean
}) {
  const total = counts.reduce((sum, count) => sum + count, 0)
  return (
    <div class="decision-profile-distribution">
      <div class="decision-profile-bar" aria-hidden="true">
        {counts.map((count, index) => count > 0
          ? <span key={labels[index]} style={{ flexGrow: count, backgroundColor: colors[index] }} />
          : null)}
      </div>
      <ul class="decision-profile-legend">
        {counts.map((count, index) => count > 0 ? (
          <li key={labels[index]}>
            <i aria-hidden="true" style={{ backgroundColor: colors[index] }} />
            {labels[index]} <strong>{percent(count / total)}</strong> {showCounts ? <span>({number.format(count)})</span> : null}
          </li>
        ) : null)}
      </ul>
    </div>
  )
}

function renderModelValidation(
  fit: NonNullable<DecisionProfile['fit']>, onReplay: Props['onReplay'], locale: LocaleCode, number: Intl.NumberFormat,
) {
  const copy = decisionProfileCopy(locale).profile
  const labels = decisionProfileLabels(locale)
  const actions = PROFILE_ACTIONS.map((action) => labels.actions[action])
  const replay = analyzeCopy(locale).replay
  const delta = (fit.fullModel.accuracy - fit.baseline.accuracy) * 100
  return (
    <>
      <div class="decision-profile-model">
        <div class="decision-profile-model-hero">
          <span>{copy.holdoutAccuracy}</span>
          <strong>{percent(fit.fullModel.accuracy)}</strong>
          <p>{copy.baselineDelta((delta > 0 ? '+' : '') + delta.toFixed(1))}</p>
        </div>
        <div class="decision-profile-table" tabIndex={0} role="region" aria-label={copy.modelComparison}>
          <table>
            <thead><tr><th scope="col">{copy.model}</th><th scope="col">{copy.accuracy}</th><th scope="col">{copy.logLoss}</th></tr></thead>
            <tbody>
              {([
                [copy.fullModel, fit.fullModel],
                [copy.publicModel, fit.publicModel],
                [copy.baseline, fit.baseline],
              ] as const).map(([label, metric], index) => (
                <tr key={label} data-primary={String(index === 0)}>
                  <th scope="row">{label}</th>
                  <td>
                    <div class="decision-profile-accuracy">
                      <span class="decision-profile-rate-track" aria-hidden="true"><span style={{ inlineSize: percent(metric.accuracy) }} /></span>
                      <strong>{percent(metric.accuracy)}</strong>
                    </div>
                  </td>
                  <td>{metric.logLoss.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <details class="decision-profile-samples">
        <summary>
          <span>{copy.holdoutPredictions}</span>
          <WorkbenchIcon name="chevronDown" class="decision-profile-chevron" />
        </summary>
        <div class="decision-profile-grid">
          {fit.examples.map((item) => (
            <article key={item.street} class="decision-profile-card">
              <header class="decision-profile-between">
                <h4>{labels.streets[item.street]} · {copy.actualAction(labels.actions[item.action])}</h4>
                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline decision-profile-replay" mix={on('click', () => onReplay(item.handId))}>
                  <WorkbenchIcon name="play" /> {replay}
                </button>
              </header>
              {renderDistributionBar({ counts: item.probabilities, labels: actions, colors: COLORS, number, showCounts: false })}
            </article>
          ))}
        </div>
      </details>
    </>
  )
}

function renderProfileReport(report: DecisionProfile, onReplay: Props['onReplay'], locale: LocaleCode, number: Intl.NumberFormat) {
  const { fit, distributions, review } = report
  const copy = decisionProfileCopy(locale).profile
  const labels = decisionProfileLabels(locale)
  const actions = PROFILE_ACTIONS.map((action) => labels.actions[action])
  return (
    <div class="decision-profile-report">
      <dl class="decision-profile-kpis" aria-label={copy.overview}>
        <div>
          <dt>{copy.eligibleHands}</dt>
          <dd>{number.format(report.hands)} <small>{copy.scanned(number.format(report.scanned))}</small></dd>
        </div>
        <div><dt>{copy.decisions}</dt><dd>{number.format(report.decisions)} {copy.decisionUnit ? <small>{copy.decisionUnit}</small> : null}</dd></div>
        <div><dt>{copy.reviewNodes}</dt><dd>{number.format(review.nodes.length)} {copy.nodeUnit ? <small>{copy.nodeUnit}</small> : null}</dd></div>
      </dl>
      {report.matched > report.scanned ? <p class="decision-profile-note">{copy.limitedSample(number.format(report.matched), number.format(report.scanned))}</p> : null}

      <ActionLineReview review={review} onReplay={onReplay} />

      <section class="decision-profile-section" aria-label={copy.validation}>
        <header class="decision-profile-between">
          <div>
            <h3>{copy.validation}</h3>
            {fit ? <p>{copy.validationSample(number.format(fit.model.parameterCount), number.format(fit.trainingHands), number.format(fit.validationHands), number.format(fit.validationDecisions))}</p> : null}
          </div>
          {fit ? <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => saveModel(fit.model))}>{copy.downloadModel}</button> : null}
        </header>
        {fit ? renderModelValidation(fit, onReplay, locale, number) : (
          <p class="decision-profile-message">{copy.trainingRequirements}</p>
        )}
      </section>

      {report.actionLines?.branches.length ? <ActionLineExplorer root={report.actionLines} filters={report.actionLineFilters} onReplay={onReplay} /> : null}

      {distributions.length ? (
          <section class="decision-profile-section" aria-label={copy.distribution}>
            <header>
              <h3>{copy.distribution}</h3>
              <p>{copy.distributionDescription}</p>
            </header>
            <div class="decision-profile-grid">
              {PROFILE_STREETS.map((street) => {
                const rows = distributions.filter((row) => row.street === street)
                if (!rows.length) return null
                return (
                  <article key={street} class="decision-profile-card decision-profile-chart">
                    <h4>{labels.streets[street]}</h4>
                    {rows.map(({ facing, counts, sizes }) => (
                      <div key={String(facing)} class="decision-profile-chart-group">
                        <div class="decision-profile-between">
                          <strong>{facing ? copy.facingBet : copy.noCall}</strong>
                          <small>{copy.opportunities(number.format(counts.reduce((sum, count) => sum + count, 0)))}</small>
                        </div>
                        {renderDistributionBar({ counts, labels: actions, colors: COLORS, number })}
                        {sizes.some(Boolean) ? (
                          <div class="decision-profile-sizing">
                            <p>{copy.sizing}</p>
                            {renderDistributionBar({ counts: sizes, labels: labels.sizes, colors: SIZE_COLORS, number })}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </article>
                )
              })}
            </div>
          </section>
      ) : null}
    </div>
  )
}

export function AnalyzeDecisionProfile(handle: Handle<Props>) {
  let identities: ProfileIdentity[] | undefined
  let selected = ''
  let loadingIdentities = false
  let running: AbortController | null = null
  let report: DecisionProfile | null = null
  let error: keyof ProfileCopy['errors'] | null = null
  let status: keyof ProfileCopy['status'] | null = null

  async function loadIdentities() {
    if (identities || loadingIdentities) return
    loadingIdentities = true
    error = null
    void handle.update()
    try {
      const { formatGroup, batchId } = handle.props
      const query = new URLSearchParams({ formatGroup, batchId })
      const { identities: rows } = await fetchProfileJson<{ identities: ProfileIdentity[] }>(
        routes.decisionProfileApi.identities.href() + '?' + query, { signal: handle.signal },
      )
      identities = rows
      if (rows.length === 1) selected = '0'
    } catch (cause) {
      error = cause instanceof ProfileRequestError && (cause.status === 401 || cause.status === 403) ? 'signIn' : 'identities'
    } finally {
      loadingIdentities = false
      if (!handle.signal.aborted) void handle.update()
    }
  }

  async function train() {
    const identity = selected === '' ? undefined : identities?.[Number(selected)]
    if (running || !identity) return
    const request = new AbortController()
    const cancel = () => request.abort()
    handle.signal.addEventListener('abort', cancel, { once: true })
    running = request
    error = null
    status = 'training'
    report = null
    void handle.update()
    try {
      const { formatGroup, batchId } = handle.props
      const next = await fetchProfileJson<DecisionProfile>(routes.decisionProfileApi.train.href(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formatGroup, batchId, site: identity.site, nickname: identity.nickname }),
        signal: request.signal,
      })
      if (!request.signal.aborted && !handle.signal.aborted) {
        report = next
        status = next.fit ? 'trained' : 'statsReady'
      }
    } catch (cause) {
      if (!request.signal.aborted && !handle.signal.aborted) {
        status = null
        error = cause instanceof ProfileRequestError ? trainingErrors[cause.status] ?? 'failed' : 'failed'
      }
    } finally {
      handle.signal.removeEventListener('abort', cancel)
      running = null
      if (!handle.signal.aborted) void handle.update()
    }
  }

  return () => {
    const { batchId, onReplay } = handle.props
    const locale = getUiLocale(handle)
    const copy = decisionProfileCopy(locale).profile
    const labels = decisionProfileLabels(locale)
    const number = new Intl.NumberFormat(locale)
    return (
      <details class="decision-profile" data-tst="hand-decision-profile" mix={on('toggle', (event) => {
        if (event.currentTarget.open) void loadIdentities()
      })}>
        <summary class="decision-profile-summary">
          <span class="decision-profile-emblem"><WorkbenchIcon name="stats" /></span>
          <span class="decision-profile-heading">
            <strong>{copy.title}</strong>
            <span>{copy.description}</span>
          </span>
          {report ? <span class="decision-profile-summary-count">{copy.summary(number.format(report.hands), number.format(report.review.nodes.length))}</span> : null}
          <WorkbenchIcon name="chevronDown" class="decision-profile-chevron" />
        </summary>

        <div class="decision-profile-body">
          <div class="decision-profile-setup">
            {identities?.length ? (
              <div class="decision-profile-controls">
                <label>{copy.importedIdentity}
                  <select value={selected} disabled={!!running} mix={on('change', (event) => {
                    selected = event.currentTarget.value
                    report = null
                    error = null
                    status = null
                    void handle.update()
                  })}>
                    <option value="">{copy.chooseIdentity}</option>
                    {identities.map((identity, index) => (
                      <option key={JSON.stringify([identity.site, identity.nickname])} value={String(index)}>
                        {copy.identity(identity.site, identity.nickname, labels.hands(number.format(identity.count)))}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" disabled={selected === '' || !!running} mix={on('click', train)}>
                  {running ? copy.generating : copy.generate}
                </button>
                {running ? (
                  <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => {
                    running?.abort()
                    status = 'cancelled'
                    void handle.update()
                  })}>{analyzeCopy(locale).cancel}</button>
                ) : null}
              </div>
            ) : null}
            {identities?.length ? <p>{copy.scope(Boolean(batchId))}</p> : null}
            {identities?.length === 0 ? <p class="decision-profile-message">{copy.noIdentities}</p> : null}
            {error ? <p class="decision-profile-message" role="alert">{copy.errors[error]}</p> : null}
            {error && !identities ? <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', loadIdentities)}>{copy.reload}</button> : null}
            <div class={report ? 'visually-hidden' : 'decision-profile-status'} role="status">
              {loadingIdentities || running && !running.signal.aborted ? <span class="decision-profile-busy" aria-hidden="true" /> : null}
              {loadingIdentities ? copy.loadingIdentities : status ? copy.status[status] : null}
            </div>
          </div>
          {report ? renderProfileReport(report, onReplay, locale, number) : null}
        </div>
      </details>
    )
  }
}
