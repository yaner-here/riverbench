import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { ActionLineExplorer } from './analyze-action-line-explorer.tsx'
import type { FormatGroup } from './analyze-types.ts'
import {
  PROFILE_ACTIONS, PROFILE_SIZES, PROFILE_STREETS, type DecisionProfile, type ProfileFrequency, type ProfileIdentity, type ProfileTell,
} from '../../../data/public/decision-profile-types.ts'
import { PROFILE_ACTION_LABELS as ACTION_LABELS, PROFILE_STREET_LABELS as STREETS } from './decision-profile-labels.ts'

interface Props {
  formatGroup: FormatGroup
  batchId: string
  onReplay: (id: string) => Promise<void>
}

const ACTIONS = PROFILE_ACTIONS.map((action) => ACTION_LABELS[action])
const COLORS = ['#8992a5', '#4f91d9', '#46bdb1', '#e8aa57', '#ba81d8']
const SIZE_COLORS = ['#8b9cb5', '#6b9ad9', '#e8aa57', '#dc826c', '#ba81d8']
const LINE_ACTIONS: Record<string, string> = { F: '弃牌', X: '过牌', C: '跟注', B: '下注', R: '加注' }
const TELLS = { fold: '弃牌倾向', aggression: '下注或加注倾向', large: '大尺度倾向' }
const number = new Intl.NumberFormat('zh-CN')
const percent = (value: number) => (value * 100).toFixed(1) + '%'

async function fetchProfileJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || '请求失败，请重试。')
  return body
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

function renderDistributionBar({ counts, labels, colors, showCounts = true }: {
  counts: number[]; labels: readonly string[]; colors: string[]; showCounts?: boolean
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

function renderReplayButton(id: string, onReplay: Props['onReplay'], index?: number) {
  return (
    <button key={id} class="rw-btn rw-btn-sm rw-btn-outline decision-profile-replay" type="button" mix={on('click', () => onReplay(id))}>
      <WorkbenchIcon name="play" /> {index === undefined ? '回放' : '回放 ' + (index + 1)}
    </button>
  )
}

function renderEvidenceFrequency({ label, frequency, onReplay }: {
  label: string; frequency: ProfileFrequency; onReplay: Props['onReplay']
}) {
  const rate = frequency.hits / frequency.opportunities
  return (
    <div class="decision-profile-evidence">
      <div class="decision-profile-between">
        <strong>{label}</strong>
        <span class="decision-profile-rate">{percent(rate)}</span>
      </div>
      <div class="decision-profile-rate-track" aria-hidden="true">
        <span style={{ inlineSize: percent(rate) }} />
      </div>
      <p>{frequency.hits}/{frequency.opportunities} 手 · 95% 区间 {percent(frequency.interval[0])}–{percent(frequency.interval[1])}</p>
      <div class="decision-profile-inline">
        {frequency.exampleIds.map((id, index) => renderReplayButton(id, onReplay, index))}
      </div>
    </div>
  )
}

function renderTellCard(tell: ProfileTell, onReplay: Props['onReplay']) {
  const gap = (tell.strong.hits / tell.strong.opportunities - tell.other.hits / tell.other.opportunities) * 100
  return (
    <article class="decision-profile-card decision-profile-tell" key={JSON.stringify(tell)}>
      <header class="decision-profile-between">
        <div>
          <span class="decision-profile-street">{STREETS[tell.street]}</span>
          <h4>{TELLS[tell.action]}</h4>
        </div>
        <div class="decision-profile-gap">
          <strong>{Math.abs(gap).toFixed(1)}</strong>
          <span>百分点差</span>
        </div>
      </header>
      <p>{tell.format} · {tell.tableSize} 人桌 · {tell.position} · {tell.texture} · {tell.pressure}</p>
      <ol class="decision-profile-line" aria-label="各街前序行动">
        {tell.line.split(' / ').map((action, index) => (
          <li key={PROFILE_STREETS[index]}>
            <span>{STREETS[PROFILE_STREETS[index]]}</span>
            <strong>{LINE_ACTIONS[action] ?? action}</strong>
          </li>
        ))}
      </ol>
      <div class="decision-profile-evidence-grid">
        {renderEvidenceFrequency({ label: '较强成牌', frequency: tell.strong, onReplay })}
        {renderEvidenceFrequency({ label: '其余牌型', frequency: tell.other, onReplay })}
      </div>
    </article>
  )
}

function renderModelValidation(fit: NonNullable<DecisionProfile['fit']>, onReplay: Props['onReplay']) {
  const delta = (fit.fullModel.accuracy - fit.baseline.accuracy) * 100
  return (
    <>
      <div class="decision-profile-model">
        <div class="decision-profile-model-hero">
          <span>完整模型 · 留出命中率</span>
          <strong>{percent(fit.fullModel.accuracy)}</strong>
          <p>较历史频率基线 {delta > 0 ? '+' : ''}{delta.toFixed(1)} 个百分点</p>
        </div>
        <div class="decision-profile-table" tabIndex={0} role="region" aria-label="留出集模型比较">
          <table>
            <thead><tr><th scope="col">模型</th><th scope="col">行动命中率 ↑</th><th scope="col">对数损失 ↓</th></tr></thead>
            <tbody>
              {([
                ['完整模型 · 含底牌', fit.fullModel],
                ['仅公开信息', fit.publicModel],
                ['历史频率基线', fit.baseline],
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
          <span>查看留出手牌的行动预测</span>
          <WorkbenchIcon name="chevronDown" class="decision-profile-chevron" />
        </summary>
        <div class="decision-profile-grid">
          {fit.examples.map((item) => (
            <article key={item.street} class="decision-profile-card">
              <header class="decision-profile-between">
                <h4>{STREETS[item.street]} · 实际{ACTION_LABELS[item.action]}</h4>
                {renderReplayButton(item.handId, onReplay)}
              </header>
              {renderDistributionBar({ counts: item.probabilities, labels: ACTIONS, colors: COLORS, showCounts: false })}
            </article>
          ))}
        </div>
      </details>
    </>
  )
}

function renderProfileReport(report: DecisionProfile, onReplay: Props['onReplay']) {
  const { fit, distributions, tells } = report
  return (
    <div class="decision-profile-report">
      <dl class="decision-profile-kpis" aria-label="样本概览">
        <div>
          <dt>有效手牌</dt>
          <dd>{number.format(report.hands)} <small>/ {number.format(report.scanned)} 手已检查</small></dd>
        </div>
        <div><dt>有效决策</dt><dd>{number.format(report.decisions)} <small>次</small></dd></div>
        <div><dt>可疑行动线</dt><dd>{number.format(tells.length)} <small>条</small></dd></div>
      </dl>
      {report.matched > report.scanned ? <p class="decision-profile-note">共匹配 {number.format(report.matched)} 手，本次检查最近 {number.format(report.scanned)} 手。</p> : null}

      <section class="decision-profile-section" aria-label="模型验证">
        <header class="decision-profile-between">
          <div>
            <h3>模型验证</h3>
            {fit ? <p>{number.format(fit.model.parameterCount)} 个参数 · {number.format(fit.trainingHands)} 手训练 · 最近 {number.format(fit.validationHands)} 手留出（{number.format(fit.validationDecisions)} 次决策）</p> : null}
          </div>
          {fit ? <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => saveModel(fit.model))}>下载模型 JSON</button> : null}
        </header>
        {fit ? renderModelValidation(fit, onReplay) : (
          <p class="decision-profile-message">训练需要至少 30 手有效手牌、60 次决策，以及训练集内至少两种行动。</p>
        )}
      </section>

      {report.actionLines?.branches.length ? <ActionLineExplorer root={report.actionLines} filters={report.actionLineFilters} onReplay={onReplay} /> : null}

      {distributions.length ? (
        <>
          <section class="decision-profile-section" aria-label="可疑行动线">
            <header>
              <h3>可疑行动线</h3>
              <p>对比同类翻后场景。较强成牌指底牌参与的顶对或更高牌型，区间用于筛查频率差异。</p>
            </header>
            {tells.length ? (
              <>
                <div class="decision-profile-grid">
                  {tells.map((tell) => renderTellCard(tell, onReplay))}
                </div>
                {tells.some((tell) => tell.action === 'large') ? <p>大尺度为投入至少 ¾ 池或全下。</p> : null}
              </>
            ) : (
              <p class="decision-profile-message">暂无通过筛查的行动线。每组至少 12 手，频率差至少 25 个百分点，且 95% 区间不重叠。</p>
            )}
          </section>

          <section class="decision-profile-section" aria-label="逐街行动分布">
            <header>
              <h3>逐街行动分布</h3>
              <p>下注与加注的尺度按实际投入占行动前底池的比例计算。</p>
            </header>
            <div class="decision-profile-grid">
              {PROFILE_STREETS.map((street) => {
                const rows = distributions.filter((row) => row.street === street)
                if (!rows.length) return null
                return (
                  <article key={street} class="decision-profile-card decision-profile-chart">
                    <h4>{STREETS[street]}</h4>
                    {rows.map(({ facing, counts, sizes }) => (
                      <div key={String(facing)} class="decision-profile-chart-group">
                        <div class="decision-profile-between">
                          <strong>{facing ? '面对下注' : '无需跟注'}</strong>
                          <small>{number.format(counts.reduce((sum, count) => sum + count, 0))} 次机会</small>
                        </div>
                        {renderDistributionBar({ counts, labels: ACTIONS, colors: COLORS })}
                        {sizes.some(Boolean) ? (
                          <div class="decision-profile-sizing">
                            <p>下注及加注尺度</p>
                            {renderDistributionBar({ counts: sizes, labels: PROFILE_SIZES, colors: SIZE_COLORS })}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </article>
                )
              })}
            </div>
          </section>
        </>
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
  let error = ''
  let status = ''

  async function loadIdentities() {
    if (identities || loadingIdentities) return
    loadingIdentities = true
    error = ''
    void handle.update()
    try {
      const { formatGroup, batchId } = handle.props
      const query = new URLSearchParams({ formatGroup, batchId })
      const { identities: rows } = await fetchProfileJson<{ identities: ProfileIdentity[] }>(
        routes.decisionProfileApi.identities.href() + '?' + query, { signal: handle.signal },
      )
      identities = rows
      if (rows.length === 1) selected = '0'
    } catch {
      error = '无法加载导入身份。'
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
    error = ''
    status = '正在读取手牌并训练模型…'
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
        status = next.fit ? '训练完成。' : '行动统计已生成。'
      }
    } catch (cause) {
      if (!request.signal.aborted && !handle.signal.aborted) {
        status = ''
        error = cause instanceof Error ? cause.message : '生成画像失败，请重试。'
      }
    } finally {
      handle.signal.removeEventListener('abort', cancel)
      running = null
      if (!handle.signal.aborted) void handle.update()
    }
  }

  return () => {
    const { batchId, onReplay } = handle.props
    return (
      <details class="decision-profile" data-tst="hand-decision-profile" mix={on('toggle', (event) => {
        if (event.currentTarget.open) void loadIdentities()
      })}>
        <summary class="decision-profile-summary">
          <span class="decision-profile-emblem"><WorkbenchIcon name="stats" /></span>
          <span class="decision-profile-heading">
            <strong>决策画像</strong>
            <span>训练个人行动模型，复盘可疑行动线</span>
          </span>
          {report ? <span class="decision-profile-summary-count">{number.format(report.hands)} 手 · {number.format(report.tells.length)} 条线索</span> : null}
          <WorkbenchIcon name="chevronDown" class="decision-profile-chevron" />
        </summary>

        <div class="decision-profile-body">
          <div class="decision-profile-setup">
            {identities?.length ? (
              <div class="decision-profile-controls">
                <label>导入身份
                  <select value={selected} disabled={!!running} mix={on('change', (event) => {
                    selected = event.currentTarget.value
                    report = null
                    error = ''
                    status = ''
                    void handle.update()
                  })}>
                    <option value="">选择站点和昵称</option>
                    {identities.map((identity, index) => (
                      <option key={JSON.stringify([identity.site, identity.nickname])} value={String(index)}>
                        {identity.site} · {identity.nickname}（{number.format(identity.count)} 手）
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" class="rw-btn rw-btn-md rw-btn-primary" disabled={selected === '' || !!running} mix={on('click', train)}>
                  {running ? '生成中…' : '生成画像'}
                </button>
                {running ? (
                  <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => {
                    running?.abort()
                    status = '训练已取消。'
                    void handle.update()
                  })}>取消</button>
                ) : null}
              </div>
            ) : null}
            {identities?.length ? <p>沿用当前游戏类别{batchId ? '和上传批次' : ''} · 最多分析最近 5,000 手</p> : null}
            {identities?.length === 0 ? <p class="decision-profile-message">当前范围暂无导入身份。请上传含 Hero 底牌和行动记录的手牌。</p> : null}
            {error ? <p class="decision-profile-message" role="alert">{error}</p> : null}
            {error && !identities ? <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', loadIdentities)}>重新加载</button> : null}
            <div class={report ? 'visually-hidden' : 'decision-profile-status'} role="status">
              {loadingIdentities || running && !running.signal.aborted ? <span class="decision-profile-busy" aria-hidden="true" /> : null}
              {loadingIdentities ? '正在加载导入身份…' : status}
            </div>
          </div>
          {report ? renderProfileReport(report, onReplay) : null}
        </div>
      </details>
    )
  }
}
