import { on, type Handle } from 'remix/component'

import {
  PROFILE_ACTIONS, PROFILE_SIZES, PROFILE_STREETS, REVIEW_STRENGTHS,
  type ProfileAction, type ProfileReview, type ReviewDecision, type ReviewHand, type ReviewMove, type ReviewNode, type ReviewPattern, type ReviewStreet,
} from '../../../data/public/decision-profile-types.ts'
import { PROFILE_ACTION_LABELS as ACTIONS, PROFILE_STREET_LABELS as STREETS } from './decision-profile-labels.ts'

const STRENGTHS = { strong: '强成牌', showdown: '中等摊牌牌力', weak: '弱牌' }
const PATTERNS: Record<ReviewPattern, string> = {
  'ip-3bet-called-check': '有位置 3-bet，被跟注后对手翻牌先过牌',
  'ip-calls-3bet-check': '有位置跟注 3-bet，翻牌对手先过牌',
  'ip-turn-bet-call-check': '有位置翻牌下注被跟注，转牌对手先过牌',
  'ip-river-after-check-back': '有位置翻牌下注被跟注，转牌对手先过、Hero 随后过牌',
}
const CANDIDATES: Record<ProfileAction, string> = {
  fold: '评估跟注成本和能赢的组合，控制继续投入。',
  check: '保留弱牌的权益，或让对手有机会主动投入。',
  call: '比较价格和权益，保留对手范围里的弱牌。',
  bet: '找会跟注的更差牌，或可能弃牌的更好牌。',
  raise: '先核对对手已投入的尺度、有效后手和能够继续的组合。',
}
const BB = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const bb = (value: number) => `${BB.format(value)} BB`
const signed = (value: number) => (value > 0 ? '+' : '') + bb(value)
const percent = (value: number) => `${(value * 100).toFixed(1)}%`
const frequency = (hits: number, total: number) => total ? `${hits}/${total} · ${percent(hits / total)}` : '—'
const cards = (values: string[]) => values.map((card) => card.replace('T', '10').replace(/[shdc]$/, (suit) => ({ s: '♠', h: '♥', d: '♦', c: '♣' })[suit]!)).join(' ')
const opportunities = (node: ReviewNode) => sum(node.branches.map(({ byStrength }) => sum(byStrength)))
const evidenceGap = (node: ReviewNode) => node.focus ? node.focus.interval[0] - node.focus.otherInterval[1] : 0

function nodeTitle(node: ReviewNode) {
  if (node.pattern === 'ip-river-after-check-back') {
    return `${PATTERNS[node.pattern]}，河牌对手${node.pressure === '无需跟注' ? '先过牌' : '先下注'}`
  }
  if (node.pattern) return PATTERNS[node.pattern]
  const moves = node.prefix.find(({ street }) => street === node.street)?.moves ?? []
  return moves.length ? moves.map(({ actor, action }) => `${actor === 0 ? 'Hero' : node.opponents === 1 ? '对手' : `对手 ${actor}`}${ACTIONS[action]}`).join(' → ') + ' → Hero 决策' : 'Hero 在当街先行动'
}

function moveText(move: ReviewMove) {
  const { action, paidBb, raiseToBb } = move
  const ratio = paidBb !== null && move.potBb > 0 ? ` · 投入 ${percent(paidBb / move.potBb)} 池` : ''
  const amount = paidBb === null ? '' : action === 'raise'
    ? `到 ${raiseToBb === null ? '未知' : bb(raiseToBb)}（本次投入 ${bb(paidBb)}）`
    : ` ${bb(paidBb)}`
  return `${move.player} ${ACTIONS[action]}${amount}${move.allIn ? ' · 全下' : ''}${action === 'raise' || action === 'bet' ? ratio : ''}`
}

function renderTimeline(hand: ReviewHand, limit: number, street: ReviewStreet, revealed: boolean) {
  return (
    <ol class="profile-review-timeline" aria-label={revealed ? '逐街实录' : '决策前已知行动'}>
      {PROFILE_STREETS.map((key, index) => {
        const moves = hand.moves.slice(0, limit).filter((move) => move.street === key)
        const boardCount = index === 0 ? 0 : index + 2
        const dealt = boardCount > 0 && hand.board.length >= boardCount
        if (!moves.length && key !== street && !(revealed && dealt)) return null
        return (
          <li key={key}>
            <strong>{STREETS[key]} {dealt ? cards(hand.board.slice(0, boardCount)) : ''}{moves.length ? ` · 首动前底池 ${bb(moves[0].potBb)}` : ''}</strong>
            <span>{moves.length ? moves.map(moveText).join(' → ') : revealed ? '无可核对行动' : '等待 Hero 行动'}</span>
          </li>
        )
      })}
    </ol>
  )
}

function ReviewExample(handle: Handle<{
  decision: ReviewDecision; hand: ReviewHand; label: string; node: ReviewNode; onReplay: (id: string) => Promise<void>
}>) {
  return () => {
    const { decision, hand, label, node, onReplay } = handle.props
    const move = hand.moves[decision.moveIndex]
    const shown = hand.shown.map(({ player, cards: hole }) => `${player} ${cards(hole)}`).join(' · ')
    return (
      <article class="decision-profile-card profile-review-example">
        <h4>{label} · #{hand.label}</h4>
        {hand.tournamentId ? <p>赛事 #{hand.tournamentId}</p> : null}
        <p>{hand.hero} 持有 {cards(hand.hole)} · {node.position} {node.relativePosition} · 底池 {bb(move.potBb)} · {decision.callBb ? `需跟 ${bb(decision.callBb)}` : '无需跟注'}</p>
        <p>决策前后手 {decision.remainingStacks.length ? decision.remainingStacks.map(({ player, bb: stack }) => `${player} ${bb(stack)}`).join(' · ') : '未知'}{decision.effectiveBb !== null ? ` · 有效后手 ${bb(decision.effectiveBb)}` : ''}</p>
        {renderTimeline(hand, decision.moveIndex, node.street, false)}
        <details class="decision-profile-samples">
          <summary>比较候选行动</summary>
          <ul class="profile-review-options">
            {node.branches.map(({ action }) => <li key={action}><strong>{ACTIONS[action]}</strong>　{CANDIDATES[action]}</li>)}
          </ul>
        </details>
        <details class="decision-profile-samples">
          <summary>揭示实战与后续公共牌</summary>
          <div class="profile-review-reveal">
            <p><strong>{moveText(move)}</strong></p>
            <p>{STRENGTHS[decision.strength]} · {decision.made}{decision.draws.length ? ` · ${decision.draws.join('、')}` : ''}{decision.previousMade ? ` · 上一街 ${decision.previousMade}（${STRENGTHS[decision.previousStrength!]}）` : ''}</p>
            {renderTimeline(hand, hand.verifiedMoves, node.street, true)}
            {hand.verifiedMoves < hand.moves.length ? <p>后续行动顺序有缺口，余下动作记为未知。</p> : null}
            <p>对手亮牌 {shown || '未知'} · 牌谱总底池 {hand.finalPotBb === null ? '未知' : bb(hand.finalPotBb)} · Hero 实际净输赢 {hand.netBb === null ? '未知' : signed(hand.netBb)}</p>
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => onReplay(decision.handId))}>打开完整回放</button>
          </div>
        </details>
      </article>
    )
  }
}

function decodeRange(node: ReviewNode, direction: 'from-strength' | 'from-action') {
  const fromStrength = direction === 'from-strength'
  const strengthTotals = node.drawCounts.map(sum)
  return (
    <div class="decision-profile-table" tabIndex={0} role="region" aria-label="行动与牌力交叉统计">
      <table>
        <thead><tr><th scope="col">行动</th>{REVIEW_STRENGTHS.map((key, index) => <th scope="col" key={key}>{STRENGTHS[key]} · {strengthTotals[index]} 手</th>)}</tr></thead>
        <tbody>
          {node.branches.map(({ action, byStrength }) => (
            <tr key={action}>
              <th scope="row">{ACTIONS[action]}</th>
              {byStrength.map((count, index) => <td key={REVIEW_STRENGTHS[index]}>{frequency(count, fromStrength ? strengthTotals[index] : sum(byStrength))}</td>)}
            </tr>
          ))}
          {node.street !== 'river' ? <tr><th scope="row">其中有听牌</th>{node.drawCounts.map(([draw], index) => <td key={REVIEW_STRENGTHS[index]}>{frequency(draw, strengthTotals[index])}</td>)}</tr> : null}
        </tbody>
      </table>
    </div>
  )
}

function renderContinuation(continuation: NonNullable<ReviewNode['continuation']>) {
  if (!continuation.total) return null
  return (
    <div class="profile-review-block">
      <h4>Hero 转牌随后过牌的 {continuation.total} 手，河牌对手先做什么？</h4>
      {(['bet', 'check'] as const).map((action) => {
        const before = continuation[action]
        const { counts, allowed } = continuation.responses[action]
        const observed = sum(counts)
        return (
          <div key={action}>
            <strong>对手先{ACTIONS[action]} · {frequency(before, continuation.total)}</strong>
            {observed ? <p>随后 Hero {PROFILE_ACTIONS.flatMap((move, index) => allowed[index] ? [`${ACTIONS[move]} ${frequency(counts[index], allowed[index])}`] : []).join(' · ')}</p> : null}
            {before > observed ? <p>Hero 行动未知 {before - observed} 手</p> : null}
          </div>
        )
      })}
      <p>河牌首个动作未知 · {frequency(continuation.unknown, continuation.total)}</p>
      <p>Hero 的各分支以相应行动合法且有实战记录的机会为分母。</p>
    </div>
  )
}

function adjustments(node: ReviewNode) {
  if (node.branches.some(({ action }) => action === 'bet')) {
    return node.relativePosition === 'IP'
      ? '用能承受下注的强牌比较领打与先过牌。先过牌可能保留会下注却不会跟注的空气；领打则可能向愿意跟注的差牌收价值。用同尺度的例牌检查各类牌实际怎样打。'
      : '比较主动下注与过牌。找会跟注的更差牌、可能弃掉的更好牌，以及留给位置方主动下注的弱牌。'
  }
  if (node.branches.some(({ action }) => action === 'raise')) {
    return '比较对手目前可以选择的尺度，并复查 Hero 跟注与加注各含哪些牌。遇到 Hero 加注后才有再加注分支，先看两人的已投入金额及后手，再用同节点的弃牌记录检验更大尺度。'
  }
  return '比较不同下注尺度下 Hero 的跟注与弃牌，检查更差牌是否会付钱、较好牌是否会弃掉，并把全下机会单独看。'
}

export function ActionLineReview(handle: Handle<{ review: ProfileReview; onReplay: (id: string) => Promise<void> }>) {
  const initial = handle.props.review.nodes.toSorted((a, b) => evidenceGap(b) - evidenceGap(a) || opportunities(b) - opportunities(a))[0]
  let street: ReviewStreet = initial?.street ?? 'flop'
  let selected = initial ? handle.props.review.nodes.indexOf(initial) : 0
  let direction: 'from-strength' | 'from-action' = 'from-strength'
  let exampleBranch: ProfileAction | null = null
  let opponent = ''

  return () => {
    const { review, onReplay } = handle.props
    const node = review.nodes[selected]
    if (!node) return (
      <section class="decision-profile-section" aria-label="行动线马脚复盘">
        <h3>行动线马脚复盘</h3>
        <p class="decision-profile-message">暂无可复核的翻后决策节点。首个行动者或前序行动缺失的牌谱按未知处理。</p>
      </section>
    )
    const total = opportunities(node)
    const focus = node.focus
    const common = node.branches.toSorted((a, b) => sum(b.byStrength) - sum(a.byStrength))[0]
    const examples = exampleBranch === null ? node.comparison.map(({ role, decision }) => ({
      label: role === 'representative' ? '代表手' : '同节点反例', decision,
    })) : (node.branches.find(({ action }) => action === exampleBranch)?.examples ?? []).map((decision) => ({ label: '分支例牌', decision }))
    const { results } = node
    const matchup = node.matchups.find(({ player }) => player === opponent)
    const draw = node.branches.some(({ action }) => action === 'bet' || action === 'raise')
    return (
      <section class="decision-profile-section" aria-label="行动线马脚复盘" data-tst="action-line-review">
        <header>
          <h3>行动线马脚复盘</h3>
          <p>同一手可进入不同节点，每个节点每手只计首次。一手走到节点才进入分母。</p>
        </header>
        <div class="decision-profile-controls profile-review-controls">
          <label>街道<select value={street} mix={on('change', (event) => {
            street = event.currentTarget.value as ReviewStreet
            selected = review.nodes.findIndex((item) => item.street === street)
            exampleBranch = null
            opponent = ''
            void handle.update()
          })}>
            {(['flop', 'turn', 'river'] as const).filter((key) => review.nodes.some((item) => item.street === key)).map((key) => <option key={key} value={key}>{STREETS[key]}</option>)}
          </select></label>
          <label>决策节点<select value={String(selected)} mix={on('change', (event) => {
            selected = Number(event.currentTarget.value)
            exampleBranch = null
            opponent = ''
            void handle.update()
          })}>
            {([true, false] as const).map((pattern) => {
              const options = review.nodes.flatMap((item, index) => {
                if (item.street !== street || Boolean(item.pattern) !== pattern) return []
                const previous = item.prefix.filter(({ street: key }) => key !== street).map(({ street: key, moves }) =>
                  `${STREETS[key]} ${moves.map(({ actor, action }) => `${actor ? `对${actor}` : 'H'}${ACTIONS[action]}`).join('、')}`).join(' · ')
                return [<option key={index} value={String(index)}>{nodeTitle(item)} · {item.format} · {item.potType}{item.straddled ? ' / Straddle' : ''} · {item.position} · {item.depth} · {item.pressure} · {opportunities(item)} 手{item.texture ? ` · ${item.texture}` : ''}{previous ? ` · ${previous}` : ''}</option>]
              })
              return options.length ? <optgroup key={String(pattern)} label={pattern ? '常见路线' : '按双方前序行动匹配'}>{options}</optgroup> : null
            })}
          </select></label>
        </div>
        <article class="decision-profile-card profile-review-node" key={selected}>
          <header>
            <h4>{nodeTitle(node)}</h4>
            <p>{node.format} · {node.tableSize} 人桌 · {node.position} {node.relativePosition} · 当前 {node.opponents} 名对手 · {node.potType}{node.straddled ? ' / Straddle' : ''} · {node.depth}{node.depth.endsWith('BB') ? ' 起始有效筹码' : ''} · {node.pressure === '无需跟注' ? node.pressure : `需跟 ${node.pressure}`} {node.texture ? `· ${node.texture}` : ''}</p>
          </header>
          {node.prefix.length ? (
            <ol class="decision-profile-line" aria-label="双方前序行动">
              {node.prefix.map(({ street: key, moves }) => <li key={key}><span>{STREETS[key]}</span><strong>{moves.map(({ actor, action }) => `${actor === 0 ? 'Hero' : `对手 ${actor}`} ${ACTIONS[action]}`).join(' → ')}</strong></li>)}
            </ol>
          ) : <p>该路线合并符合上述顺序的不同牌面，例牌保留各自的完整行动。</p>}
          {focus ? (
            <div class="decision-profile-message profile-review-finding" aria-live="polite">
              <strong>在这个节点，{STRENGTHS[focus.strength]}更常{ACTIONS[focus.action]}（{frequency(focus.hits, focus.total)}），其余牌为 {frequency(focus.otherHits, focus.otherTotal)}。</strong>
              <p>Wilson 95% 区间 {focus.interval.map(percent).join('–')} 与 {focus.otherInterval.map(percent).join('–')}。</p>
            </div>
          ) : <p aria-live="polite"><strong>观察到 {total} 次机会，最常见分支为{ACTIONS[common.action]}（{frequency(sum(common.byStrength), total)}）。</strong> 样本暂未通过分组频差筛查。</p>}

          <div class="profile-review-block">
            <h4>到达节点后的行动</h4>
            <div class="decision-profile-table" tabIndex={0} role="region" aria-label="合法分支与行动次数">
              <table>
                <thead><tr><th scope="col">分支</th><th scope="col">次数 / 机会</th>{draw ? <th scope="col">实战尺度</th> : null}{node.street !== 'flop' ? <th scope="col">较上一街牌力分组提升</th> : null}</tr></thead>
                <tbody>
                  {node.branches.map(({ action, byStrength, sizes, improved }) => (
                    <tr key={action}>
                      <th scope="row">{ACTIONS[action]}</th><td>{frequency(sum(byStrength), total)}</td>
                      {draw ? <td>{sizes.flatMap((count, index) => count ? [`${PROFILE_SIZES[index]} ${count} 手`] : []).join(' · ') || '—'}</td> : null}
                      {node.street !== 'flop' ? <td>{frequency(improved, sum(byStrength))}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {draw ? <p>尺度为实际新增投入 ÷ 行动前底池。全下单列。</p> : null}
          </div>
          {node.continuation ? renderContinuation(node.continuation) : null}
          <div class="profile-review-block">
            <label class="profile-review-direction">牌力与行动<select value={direction} mix={on('change', (event) => {
              direction = event.currentTarget.value as typeof direction
              void handle.update()
            })}>
              <option value="from-strength">拿到这类牌时，怎么打？</option>
              <option value="from-action">做出这个动作时，持有什么牌？</option>
            </select></label>
            {decodeRange(node, direction)}
            <p>强成牌为底牌形成或提升的顶对、超对及两对以上。中等摊牌牌力为其他底牌参与的成牌或 A 高（含公牌成牌时的 A 踢脚），弱牌为其余。听牌另标底牌参与的直接顺子或同花听牌。</p>
          </div>
          <details class="decision-profile-samples">
            <summary>对局与实战输赢</summary>
            <div class="profile-review-block">
              <p>Hero 赢 {results.wins} · 输 {results.losses} · 持平 {results.even} · 未知 {results.unknown}{results.minBb !== null && results.maxBb !== null ? ` · 已知净输赢 ${signed(results.netBb)} · 单手 ${signed(results.minBb)} 至 ${signed(results.maxBb)}` : ''}</p>
              {node.matchups.length ? (
                <label class="profile-review-direction">比较单挑对手<select value={opponent} mix={on('change', (event) => {
                  opponent = event.currentTarget.value
                  void handle.update()
                })}>
                  <option value="">选择对手查看分支计数</option>
                  {node.matchups.map(({ player, hands }) => <option key={player} value={player}>{player} · {hands} 手</option>)}
                </select></label>
              ) : null}
              {matchup ? <div><p>{node.branches.map(({ action }) => `${ACTIONS[action]} ${frequency(matchup.counts[PROFILE_ACTIONS.indexOf(action)], matchup.hands)}`).join(' · ')}</p><p>{matchup.netBb !== null ? `${matchup.settled} 手已知净输赢 ${signed(matchup.netBb)}` : '输赢未知'}</p></div> : null}
              {node.opponentCount > node.matchups.length ? <p>共 {node.opponentCount} 名对手，按机会数列出前 {node.matchups.length} 名。</p> : null}
              <p>净输赢可帮助挑选例牌。复查最大底池、牌面变化以及对手后来是否调整。</p>
            </div>
          </details>
          <div class="profile-review-block">
            <label class="profile-review-direction">对照回放<select value={exampleBranch ?? ''} mix={on('change', (event) => {
              exampleBranch = event.currentTarget.value as ProfileAction || null
              void handle.update()
            })}>
              <option value="">代表手与同节点反例</option>
              {node.branches.filter(({ examples }) => examples.length).map(({ action }) => <option key={action} value={action}>查看{ACTIONS[action]}分支</option>)}
            </select></label>
            {exampleBranch === null && node.comparison.length < 2 ? <p>这个节点暂未记录另一条实战分支。</p> : null}
            <div class="decision-profile-evidence-grid">
              {examples.map(({ label, decision }) => <ReviewExample key={`${exampleBranch ?? 'comparison'}-${decision.handId}`} decision={decision} hand={review.hands[decision.handId]} label={label} node={node} onReplay={onReplay} />)}
            </div>
          </div>
          <div class="profile-review-notes">
            <div><h4>对手可以怎样调整？</h4><p>{adjustments(node)}</p></div>
            <div><h4>什么证据会削弱判断？</h4><p>{focus ? `重点找持${STRENGTHS[focus.strength]}却走其他分支的手。` : '重点看同节点走另一分支的手。'}若差异只出现在某个对手、某档尺度或某类牌面，或新一批同节点牌谱的频率向其他组靠拢，应降低对原判断的信心。</p></div>
          </div>
        </article>
        <p>筛查要求每组至少 12 手、频差至少 25 个百分点、Wilson 区间不重叠。{review.omittedNodes ? ` 本页优先展示常见节点，另有 ${review.omittedNodes} 组未列出。` : ''}{review.handsWithoutVerifiedNodes ? ` ${review.handsWithoutVerifiedNodes} 手有公共牌但无可确认的 Hero 翻后节点。` : ''}</p>
      </section>
    )
  }
}
