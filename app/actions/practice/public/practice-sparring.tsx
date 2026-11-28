import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { routes } from '../../../routes.ts'
import { CardMini, parseCardCode } from '../../../ui/public/icons.tsx'
import { PokerTable } from '../../../ui/public/poker-table.tsx'
import {
  BIG_BLIND, SPARRING_SEAT_COUNTS, dealSparringHand, playSparringAction, sparringOptions, sparringPot,
  type SparringAction, type SparringEvent, type SparringHand, type SparringStreet,
} from './sparring-hand.ts'
import { OPPONENT_STYLES, chooseSparringAction, type OpponentStyle } from './sparring-opponent.ts'

const STREETS: Record<SparringStreet, string> = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' }
const ACTIONS: Record<SparringEvent['kind'], string> = {
  smallBlind: '下小盲', bigBlind: '下大盲', fold: '弃牌', check: '过牌', call: '跟注', bet: '下注至', raise: '加注至',
}
const SIX_SEAT_COORDS = [{ x: 50, y: 85 }, { x: 17, y: 72 }, { x: 17, y: 26 },
  { x: 50, y: 15 }, { x: 83, y: 26 }, { x: 83, y: 72 }]
const MIXED_STACKS_BB = [100, 18, 40, 60, 25, 100]
const TRAINER_HREF = routes.practice.section.href({ section: 'trainer' })

function bb(chips: number): number {
  return chips / BIG_BLIND
}

function net(chips: number): string {
  return `${chips > 0 ? '+' : ''}${bb(chips)} BB`
}

function eventLabel(event: SparringEvent): string {
  const amount = event.amount ? ` ${bb(event.amount)} BB` : ''
  return `${ACTIONS[event.kind]}${amount}${event.allIn ? '（全下）' : ''}`
}

export function PracticeSparringView(handle: Handle<{ onBack: () => void }>) {
  let ready = false
  let hand: SparringHand | null = null
  let button = 0
  let style: OpponentStyle = 'balanced'
  let handsPlayed = 0
  let sessionProfit = 0
  let botTimer: ReturnType<typeof setTimeout> | undefined
  let turnHeading: HTMLElement | undefined
  let decisionId = 0

  handle.queueTask(() => {
    ready = true
    void handle.update()
  })
  handle.signal.addEventListener('abort', () => clearTimeout(botTimer), { once: true })

  function refresh(afterUserAction = false): void {
    if (hand?.result) {
      handsPlayed++
      sessionProfit += hand.seats[0].stack - hand.seats[0].start
    }
    const rendered = handle.update()
    if (afterUserAction) void rendered.then((signal) => {
      if (!signal.aborted && !handle.signal.aborted) turnHeading?.focus({ preventScroll: true })
    })
    if (!hand || hand.actor === null || hand.actor === 0) return
    const current = hand
    botTimer = setTimeout(() => {
      const actor = current.actor
      if (handle.signal.aborted || hand !== current || actor === null || actor === 0) return
      const action = chooseSparringAction(current, style)
      if (action && playSparringAction(current, actor, action)) {
        decisionId++
        refresh()
      }
    }, 300)
  }

  function start(data: FormData): void {
    if (!ready || (hand && !hand.result)) return
    const count = SPARRING_SEAT_COUNTS.find((n) => n === Number(data.get('seats')))
    const depth = data.get('depth')
    const profile = data.get('style')
    if (!count || (depth !== '40' && depth !== '100' && depth !== 'mixed') ||
        typeof profile !== 'string' || !Object.hasOwn(OPPONENT_STYLES, profile)) return
    style = profile as OpponentStyle
    button = hand ? (button + 1) % count : 0
    const stacks = Array.from({ length: count }, (_, index) => BIG_BLIND * (depth === 'mixed' ? MIXED_STACKS_BB[index] : Number(depth)))
    hand = dealSparringHand(stacks, button)
    decisionId++
    refresh(true)
  }

  function act(action: SparringAction, expectedDecision: number): void {
    if (hand && decisionId === expectedDecision && playSparringAction(hand, 0, action)) {
      decisionId++
      refresh(true)
    }
  }

  return () => {
    const current = hand
    const decision = decisionId
    const result = current?.result
    const live = Boolean(current && !result)
    const actor = current?.actor ?? null
    const options = current && actor === 0 ? sparringOptions(current) : null
    const wager = options?.wager
    const wagerLabel = wager?.kind === 'bet' ? '下注' : '加注'
    const profit = current ? current.seats[0].stack - current.seats[0].start : 0
    const conclusion = result ? `${result.showdown ? '摊牌结束' : '弃牌结束'} · 你本手 ${net(profit)}` : ''
    const status = result ? conclusion : options ? '轮到你行动' : current ? '对手行动中' : ''

    return (
      <section aria-labelledby="sparring-title" data-tst="trainer-sparring" class="rw-sparring">
        <header class="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 id="sparring-title" class="text-xl font-bold">实战对练</h1>
            <p class="text-sm text-text-secondary">无限注德州 · 模拟对手 · 本页统计筹码输赢</p>
          </div>
          <a
            href={TRAINER_HREF}
            class="rw-btn rw-btn-md rw-btn-outline"
            data-tst="sparring-back"
            mix={on('click', (event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              handle.props.onBack()
            })}
          >
            返回 GTO 训练
          </a>
        </header>

        <form class="rw-sparring-settings" aria-label="对练设置" mix={on('submit', (event) => {
          event.preventDefault()
          start(new FormData(event.currentTarget))
        })}>
          <div>
            <label for="sparring-seats">每桌人数</label>
            <select id="sparring-seats" name="seats" defaultValue="3" disabled={live}>
              {SPARRING_SEAT_COUNTS.map((n) => <option key={n} value={n}>{n} 人</option>)}
            </select>
          </div>
          <div>
            <label for="sparring-depth">起始筹码</label>
            <select id="sparring-depth" name="depth" defaultValue="100" disabled={live}>
              <option value="40">40 BB</option>
              <option value="100">100 BB</option>
              <option value="mixed">混合（你 100 BB）</option>
            </select>
          </div>
          <div>
            <label for="sparring-style">对手风格</label>
            <select id="sparring-style" name="style" defaultValue="balanced" disabled={live}>
              {Object.entries(OPPONENT_STYLES).map(([key, profile]) => <option key={key} value={key}>{profile.label}</option>)}
            </select>
          </div>
          <button type="submit" data-tst="sparring-deal" class="rw-btn rw-btn-md rw-btn-primary" disabled={!ready || live}>
            {current ? '下一手' : '开始对练'}
          </button>
        </form>
        <noscript><p>启用 JavaScript 后即可开始浏览器内对练。</p></noscript>

        {current ? (
          <div class="rw-sparring-grid">
            <div class="flex flex-col gap-3 min-w-0">
              <div class="flex items-center justify-between gap-2 flex-wrap text-sm">
                <strong>{STREETS[current.street]} · {current.seats.length} 人桌</strong>
                <span class="text-text-secondary" data-tst="sparring-totals">完成 {handsPlayed} 手 · 净收益 {net(sessionProfit)}</span>
              </div>
              <PokerTable
                testId="sparring-poker-table"
                potBb={bb(result ? result.pots.reduce((sum, pot) => sum + pot.amount, 0) : sparringPot(current))}
                boardCards={current.board.map((code) => ({ code, ...parseCardCode(code) }))}
                activeSeatPos={actor === null ? undefined : current.seats[actor].pos}
                seats={current.seats.map((seat, index) => {
                  const showHole = index === 0 || (result?.showdown && !seat.folded)
                  return {
                    pos: seat.pos,
                    remainingBb: bb(seat.stack),
                    committedBb: result ? 0 : bb(seat.streetChips),
                    isDealer: current.button === index,
                    isHero: index === 0,
                    isFolded: seat.folded,
                    coords: current.seats.length === 6 ? SIX_SEAT_COORDS[index] : undefined,
                    details: showHole ? (
                      <div class="flex gap-1" data-tst={index === 0 ? 'sparring-hero-cards' : 'sparring-revealed-cards'}>
                        {seat.hole.map((code) => <CardMini key={code} {...parseCardCode(code)} />)}
                      </div>
                    ) : live && !seat.folded ? (
                      <span class="text-text-secondary">{seat.stack ? '底牌隐藏' : '全下'}</span>
                    ) : null,
                  }
                })}
              />
              <div class="rw-sparring-actions">
                <h2 tabIndex={-1} mix={ref((el) => { turnHeading = el })}>
                  <span role="status" data-tst="sparring-status">{status}</span>
                  {actor !== null && actor !== 0 ? <span class="text-text-secondary"> · {current.seats[actor].pos}</span> : null}
                </h2>
                {options ? (
                  <div class="flex gap-2 flex-wrap">
                    {options.call ? (
                      <>
                        <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="sparring-fold" mix={on('click', () => act({ kind: 'fold' }, decision))}>弃牌</button>
                        <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="sparring-call" mix={on('click', () => act({ kind: 'call' }, decision))}>
                          {options.call === current.seats[0].stack ? '全下跟注' : '跟注'} {bb(options.call)} BB
                        </button>
                      </>
                    ) : (
                      <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="sparring-check" mix={on('click', () => act({ kind: 'check' }, decision))}>过牌</button>
                    )}
                    {wager ? (
                      <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="sparring-all-in" mix={on('click', () => act({ kind: 'wager', to: wager.max }, decision))}>
                        全下至 {bb(wager.max)} BB
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {wager && wager.min < wager.max ? (
                  <form key={decision} class="rw-sparring-wager" aria-label={`${wagerLabel}金额`} mix={on('submit', (event) => {
                    event.preventDefault()
                    if (event.currentTarget.reportValidity()) {
                      const value = new FormData(event.currentTarget).get('amount')
                      act({ kind: 'wager', to: Math.round(Number(value) * BIG_BLIND) }, decision)
                    }
                  })}>
                    <div>
                      <label for="sparring-wager">{wagerLabel}到（BB）</label>
                      <input id="sparring-wager" name="amount" type="number" required min={bb(wager.min)} max={bb(wager.max)} step="0.01" defaultValue={bb(wager.min)} />
                    </div>
                    <button type="submit" data-tst="sparring-wager-submit" class="rw-btn rw-btn-md rw-btn-primary">{wagerLabel}</button>
                  </form>
                ) : null}
                {result ? (
                  <ul class="flex flex-col gap-1 text-sm text-text-secondary" data-tst="sparring-result">
                    {result.pots.map((pot, index) => (
                      <li key={index}>{index ? `边池 ${index}` : '主池'} {bb(pot.amount)} BB · {pot.winners.map((seat) => seat === 0 ? '你' : current.seats[seat].pos).join('、')}{pot.winners.length > 1 ? ' 分池' : ' 获得'}</li>
                    ))}
                    {result.refunds.map((amount, index) => amount > 0 ? (
                      <li key={`refund-${index}`}>{index === 0 ? '你' : current.seats[index].pos} 收回未跟注筹码 {bb(amount)} BB</li>
                    ) : null)}
                  </ul>
                ) : null}
              </div>
            </div>
            <aside class="rw-sparring-history" aria-labelledby="sparring-history-title">
              <h2 id="sparring-history-title" class="font-bold">行动记录</h2>
              <ol class="flex flex-col gap-1 text-sm" data-tst="sparring-history" reversed>
                {current.history.map((event, index) => (
                  <li key={index} data-action={event.kind} data-seat={event.seat} data-street={event.street}>
                    <span class="text-text-secondary">{STREETS[event.street]}</span>
                    <strong>{event.seat === 0 ? '你' : current.seats[event.seat].pos}</strong>
                    <span>{eventLabel(event)}</span>
                  </li>
                )).reverse()}
              </ol>
            </aside>
          </div>
        ) : null}
      </section>
    )
  }
}
