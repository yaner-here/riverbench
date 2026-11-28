import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import type { FormatGroup } from './analyze-types.ts'
import {
  PROFILE_ACTIONS, PROFILE_SIZES, type DecisionProfile, type ProfileFrequency, type ProfileIdentity, type ProfileTell,
} from './decision-profile-types.ts'

interface Props {
  formatGroup: FormatGroup
  batchId: string
  onReplay: (id: string) => Promise<void>
}

const STREETS = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' }
const ACTION_LABELS = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' }
const ACTIONS = PROFILE_ACTIONS.map((action) => ACTION_LABELS[action])
const COLORS = ['#8992a5', '#4f91d9', '#46bdb1', '#e8aa57', '#ba81d8']
const SIZE_COLORS = ['#8b9cb5', '#6b9ad9', '#e8aa57', '#dc826c', '#ba81d8']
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
    <>
      <div class="decision-profile-bar" aria-hidden="true">
        {counts.map((count, index) => count > 0
          ? <span key={labels[index]} style={{ flexGrow: count, backgroundColor: colors[index] }} />
          : null)}
      </div>
      <ul class="decision-profile-legend">
        {counts.map((count, index) => count > 0 ? (
          <li key={labels[index]}><i style={{ backgroundColor: colors[index] }} />{labels[index]} {percent(count / total)} {showCounts ? <span>({count})</span> : null}</li>
        ) : null)}
      </ul>
    </>
  )
}

function renderEvidenceFrequency({ label, frequency, onReplay }: {
  label: string; frequency: ProfileFrequency; onReplay: Props['onReplay']
}) {
  const rate = frequency.hits / frequency.opportunities
  return (
    <div class="decision-profile-evidence">
      <div class="decision-profile-inline">
        <strong>{label}</strong>
        <span>{percent(rate)} · {frequency.hits}/{frequency.opportunities}</span>
      </div>
      <div class="decision-profile-bar" aria-hidden="true">
        <span style={{ width: percent(rate) }} />
      </div>
      <div class="decision-profile-inline">
        <small>95% 区间 {percent(frequency.interval[0])}–{percent(frequency.interval[1])}</small>
        {frequency.exampleIds.map((id, index) => (
          <button key={id} class="rw-btn rw-btn-sm rw-btn-outline" type="button" mix={on('click', () => onReplay(id))}>
            回放 {index + 1}
          </button>
        ))}
      </div>
    </div>
  )
}

function renderTellCard(tell: ProfileTell, onReplay: Props['onReplay']) {
  const gap = (tell.strong.hits / tell.strong.opportunities - tell.other.hits / tell.other.opportunities) * 100
  return (
    <article class="decision-profile-card" key={JSON.stringify(tell)}>
      <div class="decision-profile-inline">
        <h4>{STREETS[tell.street]} · {TELLS[tell.action]}</h4>
        <strong class="decision-profile-gap">{Math.abs(gap).toFixed(1)} 个百分点</strong>
      </div>
      <p>{tell.format} · {tell.tableSize} 人桌 · {tell.position} · {tell.texture} · {tell.pressure}</p>
      <p>Hero 各街前序行动 {tell.line}</p>
      {renderEvidenceFrequency({ label: '较强成牌', frequency: tell.strong, onReplay })}
      {renderEvidenceFrequency({ label: '其余牌型', frequency: tell.other, onReplay })}
    </article>
  )
}

function renderProfileReport(report: DecisionProfile, onReplay: Props['onReplay']) {
  const fit = report.fit
  return (
    <div class="decision-profile-report">
      <p>
        共 {number.format(report.matched)} 手，检查最近 {number.format(report.scanned)} 手，
        其中 {number.format(report.hands)} 手有有效决策（共 {number.format(report.decisions)} 次）。
      </p>
      <section aria-label="模型验证">
        <div class="decision-profile-inline">
          <h3>模型验证</h3>
          {fit ? <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => saveModel(fit.model))}>下载模型 JSON</button> : null}
        </div>
        {fit ? (
          <>
            <p>
              {number.format(fit.model.parameterCount)} 个参数 · {number.format(fit.trainingHands)} 手训练 ·
              最近 {number.format(fit.validationHands)} 手留出（{number.format(fit.validationDecisions)} 次决策）
            </p>
            <div class="decision-profile-table" tabIndex={0} role="region" aria-label="留出集模型比较">
              <table>
                <thead><tr><th scope="col">模型</th><th scope="col">行动命中率 ↑</th><th scope="col">对数损失 ↓</th></tr></thead>
                <tbody>
                  {([
                    ['历史频率基线', fit.baseline],
                    ['仅公开信息', fit.publicModel],
                    ['完整模型 · 含底牌', fit.fullModel],
                  ] as const).map(([label, metric]) => (
                    <tr key={label}><th scope="row">{label}</th><td>{percent(metric.accuracy)}</td><td>{metric.logLoss.toFixed(3)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details class="decision-profile-samples">
              <summary>查看留出手牌的行动预测</summary>
              <div class="decision-profile-grid">
                {fit.examples.map((item) => (
                  <article key={item.street} class="decision-profile-card">
                    <div class="decision-profile-inline">
                      <h4>{STREETS[item.street]} · 实际{ACTION_LABELS[item.action]}</h4>
                      <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => onReplay(item.handId))}>回放</button>
                    </div>
                    {renderDistributionBar({ counts: item.probabilities, labels: ACTIONS, colors: COLORS, showCounts: false })}
                  </article>
                ))}
              </div>
            </details>
          </>
        ) : <p>训练需要至少 30 手有效手牌、60 次决策，以及训练集内至少两种行动。</p>}
      </section>
      {report.distributions.length ? (
        <>
          <section aria-label="逐街行动分布">
            <h3>逐街行动分布</h3>
            <div class="decision-profile-grid">
              {report.distributions.map(({ street, facing, counts, sizes }) => (
                <article key={street + facing} class="decision-profile-card">
                  <div class="decision-profile-inline">
                    <h4>{STREETS[street]} · {facing ? '面对下注' : '无需跟注'}</h4>
                    <span>{counts.reduce((sum, count) => sum + count, 0)} 次机会</span>
                  </div>
                  {renderDistributionBar({ counts, labels: ACTIONS, colors: COLORS })}
                  {sizes.some(Boolean) ? (
                    <>
                      <p>下注及加注投入 / 行动前底池</p>
                      {renderDistributionBar({ counts: sizes, labels: PROFILE_SIZES, colors: SIZE_COLORS })}
                    </>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
          <section aria-label="可疑行动线">
            <h3>可疑行动线</h3>
            <p>同类翻后场景按成牌结构对比。“较强成牌”指底牌参与的顶对或更高牌型。区间用于筛查频率差异，实际含义以回放为准。</p>
            {report.tells.length ? (
              <>
                <p>F 弃牌 · X 过牌 · C 跟注 · B 下注 · R 加注。大尺度为投入至少 ¾ 池或全下。</p>
                <div class="decision-profile-grid">
                  {report.tells.map((tell) => renderTellCard(tell, onReplay))}
                </div>
              </>
            ) : <p>暂无通过筛查的行动线。每组至少需要 12 手，且频率差至少 25 个百分点、95% 区间不重叠。</p>}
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

  return () => (
    <details class="rw-surface decision-profile" data-tst="hand-decision-profile" mix={on('toggle', (event) => {
      if (event.currentTarget.open) void loadIdentities()
    })}>
      <summary><strong>决策画像</strong><span>训练行动模型 · 查看行动线与马脚</span></summary>
      <div class="decision-profile-body">
        <p>按导入站点和昵称生成画像，沿用当前游戏类别{handle.props.batchId ? '和上传批次' : ''}，最多检查最近 5,000 手。</p>
        {loadingIdentities ? <p role="status">正在加载导入身份…</p> : null}
        {identities?.length ? (
          <div class="decision-profile-inline">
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
            <button type="button" class="rw-btn rw-btn-primary" disabled={selected === '' || !!running} mix={on('click', train)}>生成画像</button>
            {running ? (
              <button type="button" class="rw-btn rw-btn-outline" mix={on('click', () => {
                running?.abort()
                status = '训练已取消。'
                void handle.update()
              })}>取消</button>
            ) : null}
          </div>
        ) : null}
        {identities?.length === 0 ? <p>当前范围没有可用的导入身份。请上传带有 Hero 底牌和行动记录的手牌。</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {error && !identities ? <button type="button" class="rw-btn rw-btn-outline" mix={on('click', loadIdentities)}>重新加载</button> : null}
        <div role="status">{status}</div>
        {report ? renderProfileReport(report, handle.props.onReplay) : null}
      </div>
    </details>
  )
}
