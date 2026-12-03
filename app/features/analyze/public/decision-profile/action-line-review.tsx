import { on, type Handle } from 'remix/component'

import {
  PROFILE_ACTIONS, PROFILE_STREETS, REVIEW_STRENGTHS,
  type ProfileAction, type ProfileReview, type ReviewDecision, type ReviewHand, type ReviewMove, type ReviewNode, type ReviewStreet,
} from '../../../../data/public/decision-profile-types.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { actionLineReviewCopy } from './action-line-review-copy.ts'
import { decisionProfileLabels, reviewValueLabel } from './labels.ts'

const NO_CALL = '无需跟注'
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const percent = (value: number) => `${(value * 100).toFixed(1)}%`
const frequency = (hits: number, total: number) => total ? `${hits}/${total} · ${percent(hits / total)}` : '—'
const cards = (values: string[]) => values.map((card) => card.replace('T', '10').replace(/[shdc]$/, (suit) => ({ s: '♠', h: '♥', d: '♦', c: '♣' })[suit]!)).join(' ')
const opportunities = (node: ReviewNode) => sum(node.branches.map(({ byStrength }) => sum(byStrength)))
const evidenceGap = (node: ReviewNode) => node.focus ? node.focus.interval[0] - node.focus.otherInterval[1] : 0

function reviewPresentation(locale: LocaleCode) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const labels = decisionProfileLabels(locale)
  const bb = (value: number) => number.format(value) + ' BB'
  return {
    copy: actionLineReviewCopy(locale), labels, bb,
    signed: (value: number) => (value > 0 ? '+' : '') + bb(value),
    handCount: (count: number) => labels.hands(number.format(count)),
  }
}

type ReviewPresentation = ReturnType<typeof reviewPresentation>

function nodeTitle(node: ReviewNode, { copy, labels }: ReviewPresentation) {
  if (node.pattern === 'ip-river-after-check-back') {
    return copy.riverPattern(copy.patterns[node.pattern], node.pressure === NO_CALL)
  }
  if (node.pattern) return copy.patterns[node.pattern]
  const moves = node.prefix.find(({ street }) => street === node.street)?.moves ?? []
  if (!moves.length) return copy.heroFirst
  const priorActions = moves.map(({ actor, action }) => {
    const player = actor === 0 ? 'Hero' : copy.opponent(node.opponents === 1 ? undefined : actor)
    return copy.actionBy(player, labels.actions[action])
  })
  return [...priorActions, copy.heroDecision].join(' → ')
}

function moveText(move: ReviewMove, { copy, labels, bb }: ReviewPresentation) {
  const { action, paidBb, raiseToBb } = move
  const ratio = paidBb !== null && move.potBb > 0 ? ' · ' + copy.inPot(percent(paidBb / move.potBb)) : ''
  const amount = paidBb === null ? '' : action === 'raise'
    ? copy.raisedTo(raiseToBb === null ? copy.unknown : bb(raiseToBb), bb(paidBb))
    : ` ${bb(paidBb)}`
  return `${move.player} ${labels.actions[action]}${amount}${move.allIn ? ' · ' + copy.allIn : ''}${action === 'raise' || action === 'bet' ? ratio : ''}`
}

function renderTimeline(hand: ReviewHand, limit: number, street: ReviewStreet, revealed: boolean, presentation: ReviewPresentation) {
  const { copy, labels, bb } = presentation
  return (
    <ol class="profile-review-timeline" aria-label={revealed ? copy.timeline : copy.knownActions}>
      {PROFILE_STREETS.map((key, index) => {
        const moves = hand.moves.slice(0, limit).filter((move) => move.street === key)
        const boardCount = index === 0 ? 0 : index + 2
        const dealt = boardCount > 0 && hand.board.length >= boardCount
        if (!moves.length && key !== street && !(revealed && dealt)) return null
        return (
          <li key={key}>
            <strong>{labels.streets[key]} {dealt ? cards(hand.board.slice(0, boardCount)) : ''}{moves.length ? ' · ' + copy.openingPot(bb(moves[0].potBb)) : ''}</strong>
            <span>{moves.length ? moves.map((move) => moveText(move, presentation)).join(' → ') : revealed ? copy.noVerifiedAction : copy.waiting}</span>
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
    const locale = getUiLocale(handle)
    const presentation = reviewPresentation(locale)
    const { copy, labels, bb, signed } = presentation
    const move = hand.moves[decision.moveIndex]
    const shown = hand.shown.map(({ player, cards: hole }) => `${player} ${cards(hole)}`).join(' · ')
    const stacks = decision.remainingStacks.map(({ player, bb: stack }) => `${player} ${bb(stack)}`).join(' · ')
    const draws = decision.draws.map((draw) => reviewValueLabel(locale, 'draw', draw)).join(copy.drawSeparator)
    const previous = decision.previousMade && decision.previousStrength
      ? copy.previousStreet(reviewValueLabel(locale, 'made', decision.previousMade), copy.strengths[decision.previousStrength])
      : ''
    return (
      <article class="decision-profile-card profile-review-example">
        <h4>{label} · #{hand.label}</h4>
        {hand.tournamentId ? <p>{copy.tournament(hand.tournamentId)}</p> : null}
        <p>{copy.holding(hand.hero, cards(hand.hole))} · {node.position} {node.relativePosition} · {copy.pot(bb(move.potBb))} · {decision.callBb ? copy.toCall(bb(decision.callBb)) : copy.noCall}</p>
        <p>{copy.stacks(stacks || copy.unknown)}{decision.effectiveBb !== null ? ' · ' + copy.effective(bb(decision.effectiveBb)) : ''}</p>
        {renderTimeline(hand, decision.moveIndex, node.street, false, presentation)}
        <details class="decision-profile-samples">
          <summary>{copy.compareActions}</summary>
          <ul class="profile-review-options">
            {node.branches.map(({ action }) => <li key={action}><strong>{labels.actions[action]}</strong> {copy.candidates[action]}</li>)}
          </ul>
        </details>
        <details class="decision-profile-samples">
          <summary>{copy.reveal}</summary>
          <div class="profile-review-reveal">
            <p><strong>{moveText(move, presentation)}</strong></p>
            <p>{[copy.strengths[decision.strength], reviewValueLabel(locale, 'made', decision.made), draws, previous].filter(Boolean).join(' · ')}</p>
            {renderTimeline(hand, hand.verifiedMoves, node.street, true, presentation)}
            {hand.verifiedMoves < hand.moves.length ? <p>{copy.missingActions}</p> : null}
            <p>{copy.revealedResults(shown || copy.unknown, hand.finalPotBb === null ? copy.unknown : bb(hand.finalPotBb), hand.netBb === null ? copy.unknown : signed(hand.netBb))}</p>
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => onReplay(decision.handId))}>{copy.fullReplay}</button>
          </div>
        </details>
      </article>
    )
  }
}

function decodeRange(node: ReviewNode, direction: 'from-strength' | 'from-action', { copy, labels, handCount }: ReviewPresentation) {
  const fromStrength = direction === 'from-strength'
  const strengthTotals = node.drawCounts.map(sum)
  return (
    <div class="decision-profile-table" tabIndex={0} role="region" aria-label={copy.strengthTable}>
      <table>
        <thead><tr><th scope="col">{copy.action}</th>{REVIEW_STRENGTHS.map((key, index) => <th scope="col" key={key}>{copy.strengths[key]} · {handCount(strengthTotals[index])}</th>)}</tr></thead>
        <tbody>
          {node.branches.map(({ action, byStrength }) => (
            <tr key={action}>
              <th scope="row">{labels.actions[action]}</th>
              {byStrength.map((count, index) => <td key={REVIEW_STRENGTHS[index]}>{frequency(count, fromStrength ? strengthTotals[index] : sum(byStrength))}</td>)}
            </tr>
          ))}
          {node.street !== 'river' ? <tr><th scope="row">{copy.withDraw}</th>{node.drawCounts.map(([draw], index) => <td key={REVIEW_STRENGTHS[index]}>{frequency(draw, strengthTotals[index])}</td>)}</tr> : null}
        </tbody>
      </table>
    </div>
  )
}

function renderContinuation(continuation: NonNullable<ReviewNode['continuation']>, { copy, labels }: ReviewPresentation) {
  if (!continuation.total) return null
  return (
    <div class="profile-review-block">
      <h4>{copy.riverContinuation(continuation.total)}</h4>
      {(['bet', 'check'] as const).map((action) => {
        const before = continuation[action]
        const { counts, allowed } = continuation.responses[action]
        const observed = sum(counts)
        const responses = PROFILE_ACTIONS.flatMap((move, index) =>
          allowed[index] ? [`${labels.actions[move]} ${frequency(counts[index], allowed[index])}`] : [],
        )
        return (
          <div key={action}>
            <strong>{copy.opponentFirst(labels.actions[action])} · {frequency(before, continuation.total)}</strong>
            {observed ? <p>{copy.nextHero(responses.join(' · '))}</p> : null}
            {before > observed ? <p>{copy.heroUnknown(before - observed)}</p> : null}
          </div>
        )
      })}
      <p>{copy.unknownRiverAction} · {frequency(continuation.unknown, continuation.total)}</p>
      <p>{copy.continuationDenominator}</p>
    </div>
  )
}

function adjustments(node: ReviewNode, copy: ReviewPresentation['copy']) {
  if (node.branches.some(({ action }) => action === 'bet')) {
    return node.relativePosition === 'IP' ? copy.adjustments.inPosition : copy.adjustments.outOfPosition
  }
  if (node.branches.some(({ action }) => action === 'raise')) {
    return copy.adjustments.raise
  }
  return copy.adjustments.call
}

function nodeContextLabels(node: ReviewNode, locale: LocaleCode, copy: ReviewPresentation['copy']) {
  const { format, potType, depth, pressure, texture } = node
  return {
    format: reviewValueLabel(locale, 'format', format),
    pot: reviewValueLabel(locale, 'pot', potType) + (node.straddled ? ' / ' + copy.straddle : ''),
    depth: reviewValueLabel(locale, 'depth', depth),
    pressure: reviewValueLabel(locale, 'pressure', pressure),
    texture: texture ? reviewValueLabel(locale, 'texture', texture) : '',
  }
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
    const locale = getUiLocale(handle)
    const presentation = reviewPresentation(locale)
    const { copy, labels, signed, handCount } = presentation
    const node = review.nodes[selected]
    if (!node) return (
      <section class="decision-profile-section" aria-label={copy.title}>
        <h3>{copy.title}</h3>
        <p class="decision-profile-message">{copy.empty}</p>
      </section>
    )
    const total = opportunities(node)
    const focus = node.focus
    const common = node.branches.toSorted((a, b) => sum(b.byStrength) - sum(a.byStrength))[0]
    const examples = exampleBranch === null ? node.comparison.map(({ role, decision }) => ({
      label: role === 'representative' ? copy.representative : copy.alternate, decision,
    })) : (node.branches.find(({ action }) => action === exampleBranch)?.examples ?? []).map((decision) => ({ label: copy.branchExample, decision }))
    const { results } = node
    const matchup = node.matchups.find(({ player }) => player === opponent)
    const draw = node.branches.some(({ action }) => action === 'bet' || action === 'raise')
    const context = nodeContextLabels(node, locale, copy)
    const nodeDetails = [
      context.format,
      copy.tableSize(node.tableSize),
      [node.position, node.relativePosition].filter(Boolean).join(' '),
      copy.opponents(node.opponents),
      context.pot,
      node.depth.endsWith('BB') ? copy.startingDepth(context.depth) : context.depth,
      node.pressure === NO_CALL ? context.pressure : copy.toCall(context.pressure),
      context.texture,
    ].filter(Boolean).join(' · ')
    return (
      <section class="decision-profile-section" aria-label={copy.title} data-tst="action-line-review">
        <header>
          <h3>{copy.title}</h3>
          <p>{copy.description}</p>
        </header>
        <div class="decision-profile-controls profile-review-controls">
          <label>{copy.street}<select value={street} mix={on('change', (event) => {
            street = event.currentTarget.value as ReviewStreet
            selected = review.nodes.findIndex((item) => item.street === street)
            exampleBranch = null
            opponent = ''
            void handle.update()
          })}>
            {(['flop', 'turn', 'river'] as const).filter((key) => review.nodes.some((item) => item.street === key)).map((key) => <option key={key} value={key}>{labels.streets[key]}</option>)}
          </select></label>
          <label>{copy.decisionNode}<select value={String(selected)} mix={on('change', (event) => {
            selected = Number(event.currentTarget.value)
            exampleBranch = null
            opponent = ''
            void handle.update()
          })}>
            {([true, false] as const).map((pattern) => {
              const options = review.nodes.flatMap((item, index) => {
                if (item.street !== street || Boolean(item.pattern) !== pattern) return []
                const itemContext = nodeContextLabels(item, locale, copy)
                const previous = item.prefix.filter(({ street: key }) => key !== street).map(({ street: key, moves }) => {
                  const actions = moves.map(({ actor, action }) =>
                    copy.actionBy(actor ? copy.shortOpponent(actor) : 'H', labels.actions[action]),
                  )
                  return labels.streets[key] + ' ' + actions.join(copy.drawSeparator)
                }).join(' · ')
                const option = [
                  nodeTitle(item, presentation), itemContext.format, itemContext.pot, item.position,
                  itemContext.depth, itemContext.pressure, handCount(opportunities(item)), itemContext.texture, previous,
                ].filter(Boolean).join(' · ')
                return [<option key={index} value={String(index)}>{option}</option>]
              })
              return options.length ? <optgroup key={String(pattern)} label={pattern ? copy.commonLines : copy.matchingActions}>{options}</optgroup> : null
            })}
          </select></label>
        </div>
        <article class="decision-profile-card profile-review-node" key={selected}>
          <header>
            <h4>{nodeTitle(node, presentation)}</h4>
            <p>{nodeDetails}</p>
          </header>
          {node.prefix.length ? (
            <ol class="decision-profile-line" aria-label={copy.priorActions}>
              {node.prefix.map(({ street: key, moves }) => <li key={key}><span>{labels.streets[key]}</span><strong>{moves.map(({ actor, action }) => copy.actionBy(actor === 0 ? 'Hero' : copy.opponent(actor), labels.actions[action])).join(' → ')}</strong></li>)}
            </ol>
          ) : <p>{copy.groupedBoards}</p>}
          {focus ? (
            <div class="decision-profile-message profile-review-finding" aria-live="polite">
              <strong>{copy.finding(copy.strengths[focus.strength], labels.actions[focus.action], frequency(focus.hits, focus.total), frequency(focus.otherHits, focus.otherTotal))}</strong>
              <p>{copy.wilson(focus.interval.map(percent).join('–'), focus.otherInterval.map(percent).join('–'))}</p>
            </div>
          ) : <p aria-live="polite"><strong>{copy.mostCommon(total, labels.actions[common.action], frequency(sum(common.byStrength), total))}</strong> {copy.noFinding}</p>}

          <div class="profile-review-block">
            <h4>{copy.afterNode}</h4>
            <div class="decision-profile-table" tabIndex={0} role="region" aria-label={copy.branchesTable}>
              <table>
                <thead><tr><th scope="col">{copy.branch}</th><th scope="col">{copy.counts}</th>{draw ? <th scope="col">{copy.observedSize}</th> : null}{node.street !== 'flop' ? <th scope="col">{copy.improvedStrength}</th> : null}</tr></thead>
                <tbody>
                  {node.branches.map(({ action, byStrength, sizes, improved }) => (
                    <tr key={action}>
                      <th scope="row">{labels.actions[action]}</th><td>{frequency(sum(byStrength), total)}</td>
                      {draw ? <td>{sizes.flatMap((count, index) => count ? [`${labels.sizes[index]} ${handCount(count)}`] : []).join(' · ') || '—'}</td> : null}
                      {node.street !== 'flop' ? <td>{frequency(improved, sum(byStrength))}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {draw ? <p>{copy.sizingDescription}</p> : null}
          </div>
          {node.continuation ? renderContinuation(node.continuation, presentation) : null}
          <div class="profile-review-block">
            <label class="profile-review-direction">{copy.strengthAndAction}<select value={direction} mix={on('change', (event) => {
              direction = event.currentTarget.value as typeof direction
              void handle.update()
            })}>
              <option value="from-strength">{copy.fromStrength}</option>
              <option value="from-action">{copy.fromAction}</option>
            </select></label>
            {decodeRange(node, direction, presentation)}
            <p>{copy.strengthDescription}</p>
          </div>
          <details class="decision-profile-samples">
            <summary>{copy.handsAndResults}</summary>
            <div class="profile-review-block">
              <p>{copy.results(results)}{results.minBb !== null && results.maxBb !== null ? ' · ' + copy.knownResult(signed(results.netBb), signed(results.minBb), signed(results.maxBb)) : ''}</p>
              {node.matchups.length ? (
                <label class="profile-review-direction">{copy.compareOpponent}<select value={opponent} mix={on('change', (event) => {
                  opponent = event.currentTarget.value
                  void handle.update()
                })}>
                  <option value="">{copy.chooseOpponent}</option>
                  {node.matchups.map(({ player, hands }) => <option key={player} value={player}>{player} · {handCount(hands)}</option>)}
                </select></label>
              ) : null}
              {matchup ? (
                <div>
                  <p>{node.branches.map(({ action }) => `${labels.actions[action]} ${frequency(matchup.counts[PROFILE_ACTIONS.indexOf(action)], matchup.hands)}`).join(' · ')}</p>
                  <p>{matchup.netBb !== null ? copy.settledHands(handCount(matchup.settled), signed(matchup.netBb)) : copy.unknownResult}</p>
                </div>
              ) : null}
              {node.opponentCount > node.matchups.length ? <p>{copy.opponentList(node.opponentCount, node.matchups.length)}</p> : null}
              <p>{copy.resultsDescription}</p>
            </div>
          </details>
          <div class="profile-review-block">
            <label class="profile-review-direction">{copy.evidenceReplay}<select value={exampleBranch ?? ''} mix={on('change', (event) => {
              exampleBranch = event.currentTarget.value as ProfileAction || null
              void handle.update()
            })}>
              <option value="">{copy.comparisons}</option>
              {node.branches.filter(({ examples }) => examples.length).map(({ action }) => <option key={action} value={action}>{copy.seeBranch(labels.actions[action])}</option>)}
            </select></label>
            {exampleBranch === null && node.comparison.length < 2 ? <p>{copy.noAlternate}</p> : null}
            <div class="decision-profile-evidence-grid">
              {examples.map(({ label, decision }) => <ReviewExample key={`${exampleBranch ?? 'comparison'}-${decision.handId}`} decision={decision} hand={review.hands[decision.handId]} label={label} node={node} onReplay={onReplay} />)}
            </div>
          </div>
          <div class="profile-review-notes">
            <div><h4>{copy.opponentAdjustments}</h4><p>{adjustments(node, copy)}</p></div>
            <div><h4>{copy.challengeHeading}</h4><p>{focus ? copy.challengeFocus(copy.strengths[focus.strength]) : copy.challengeNoFocus}{' '}{copy.challengeDescription}</p></div>
          </div>
        </article>
        <p>{copy.screening}{review.omittedNodes ? ' ' + copy.omittedNodes(review.omittedNodes) : ''}{review.handsWithoutVerifiedNodes ? ' ' + copy.unverifiedHands(review.handsWithoutVerifiedNodes) : ''}</p>
      </section>
    )
  }
}
