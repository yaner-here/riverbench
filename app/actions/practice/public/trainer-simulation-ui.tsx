import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini, parseCardCode } from '../../../ui/public/icons.tsx'
import type { PokerTableSeat, PokerTableWager } from '../../../ui/public/poker-table.tsx'
import {
  BIG_BLIND, sparringOptions, type SparringAction, type SparringEvent, type SparringHand, type SparringStreet,
} from './sparring-hand.ts'

export const SIMULATION_STREETS: Record<SparringStreet, string> = {
  preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌',
}
const ACTIONS: Record<SparringEvent['kind'], string> = {
  smallBlind: '下小盲', bigBlind: '下大盲', fold: '弃牌', check: '过牌', call: '跟注', bet: '下注至', raise: '加注至',
}
const SIX_SEAT_COORDS = [
  { x: 50, y: 85 }, { x: 17, y: 72 }, { x: 17, y: 26 },
  { x: 50, y: 15 }, { x: 83, y: 26 }, { x: 83, y: 72 },
]

export function simulationSeats(hand: SparringHand): PokerTableSeat[] {
  const wagers = new Map<number, PokerTableWager>()
  for (const { seat, street, kind, amount, added, allIn } of hand.history) {
    if (added <= 0 || kind === 'fold' || kind === 'check') continue
    const aggressive = kind === 'raise' || kind === 'bet'
    const action = aggressive && allIn ? 'allin' : kind === 'smallBlind' || kind === 'bigBlind' ? 'blind' : kind
    wagers.set(seat, {
      street, kind: action, addedBb: added / BIG_BLIND,
      raiseToBb: action === 'raise' || action === 'allin' ? amount / BIG_BLIND : undefined,
    })
  }
  return hand.seats.map((seat, index) => ({
    pos: seat.pos,
    remainingBb: seat.stack / BIG_BLIND,
    committedBb: hand.result ? 0 : seat.streetChips / BIG_BLIND,
    lastWager: wagers.get(index),
    isDealer: hand.button === index,
    isHero: index === 0,
    isFolded: seat.folded,
    coords: hand.seats.length === 6 ? SIX_SEAT_COORDS[index] : undefined,
    details: index === 0 || (hand.result?.showdown && !seat.folded) ? (
      <span class="relative z-[1] inline-flex gap-1" data-tst={index === 0 ? 'simulation-hero-cards' : 'simulation-revealed-cards'}>
        {seat.hole.map((code) => <CardMini key={code} {...parseCardCode(code)} />)}
      </span>
    ) : !hand.result && !seat.folded ? (
      <span class="text-text-secondary">{seat.stack ? '底牌隐藏' : '全下'}</span>
    ) : null,
  }))
}

export function TrainerSimulationActions(handle: Handle<{
  hand: SparringHand
  tableIndex: number
  onAction: (index: number, hand: SparringHand, turn: number, action: SparringAction) => void
  onNext: (index: number) => Promise<void>
}>) {
  return () => {
    const { hand, tableIndex, onAction, onNext } = handle.props
    const turn = hand.history.length
    const result = hand.result
    const actor = hand.actor
    const options = actor === 0 ? sparringOptions(hand) : null
    const wager = options?.wager
    const wagerLabel = wager?.kind === 'bet' ? '下注' : '加注'
    const wagerId = `trainer-wager-${tableIndex}`
    const act = (action: SparringAction) => onAction(tableIndex, hand, turn, action)
    const heroProfit = (hand.seats[0].stack - hand.seats[0].start) / BIG_BLIND
    const actorLabel = (index: number) => index === 0 ? '你' : hand.seats[index].pos
    const status = result
      ? `${result.showdown ? '摊牌结束' : '弃牌结束'} · 你本手 ${heroProfit > 0 ? '+' : ''}${heroProfit} BB`
      : options ? '轮到你行动' : '对手行动中'

    return (
      <div class="flex flex-col gap-2 pt-2">
        <div class="text-center text-[12px]">
          <strong role="status" data-tst="trainer-simulation-status">{status}</strong>
          {actor !== null && actor !== 0 ? <span class="text-text-secondary"> · {actorLabel(actor)}</span> : null}
        </div>
        {options ? (
          <div class="flex flex-wrap justify-center gap-2" role="group" aria-label={`牌桌 ${tableIndex + 1} 行动按钮`}>
            {options.call ? (
              <>
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="trainer-action-F" mix={on('click', () => act({ kind: 'fold' }))}>弃牌</button>
                <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="trainer-action-C" mix={on('click', () => act({ kind: 'call' }))}>
                  {options.call === hand.seats[0].stack ? '全下跟注' : '跟注'} {options.call / BIG_BLIND} BB
                </button>
              </>
            ) : (
              <button type="button" class="rw-btn rw-btn-md rw-btn-secondary" data-tst="trainer-action-X" mix={on('click', () => act({ kind: 'check' }))}>过牌</button>
            )}
            {wager ? (
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" data-tst="trainer-action-all-in" mix={on('click', () => act({ kind: 'wager', to: wager.max }))}>
                全下至 {wager.max / BIG_BLIND} BB
              </button>
            ) : null}
          </div>
        ) : null}
        {wager && wager.min < wager.max ? (
          <form key={turn} class="flex flex-wrap justify-center items-end gap-2" aria-label={`牌桌 ${tableIndex + 1} ${wagerLabel}金额`}
            mix={on('submit', (event) => {
              event.preventDefault()
              const amount = new FormData(event.currentTarget).get('amount')
              act({ kind: 'wager', to: Math.round(Number(amount) * BIG_BLIND) })
            })}>
            <div class="flex flex-col gap-1">
              <label for={wagerId} class="text-[12px] text-text-secondary">{wagerLabel}到（BB）</label>
              <input id={wagerId} name="amount" type="number" required min={wager.min / BIG_BLIND} max={wager.max / BIG_BLIND}
                step="0.01" defaultValue={wager.min / BIG_BLIND} class="rounded border border-white/15 bg-paper-elevation3 px-2 py-1 w-28" />
            </div>
            <button type="submit" data-tst="trainer-wager-submit" class="rw-btn rw-btn-md rw-btn-primary">{wagerLabel}</button>
          </form>
        ) : null}
        {result ? (
          <>
            <ul class="text-center text-[12px] text-text-secondary" data-tst="trainer-simulation-result">
              {result.pots.map((pot, index) => (
                <li key={index}>{index ? `边池 ${index}` : '主池'} {pot.amount / BIG_BLIND} BB · {pot.winners.map(actorLabel).join('、')}{pot.winners.length > 1 ? ' 分池' : ' 获得'}</li>
              ))}
              {result.refunds.map((amount, index) => amount > 0 ? (
                <li key={`refund-${index}`}>{actorLabel(index)} 收回未跟注筹码 {amount / BIG_BLIND} BB</li>
              ) : null)}
            </ul>
            <button type="button" data-tst={`btn-next-hand-${tableIndex}`} class="rw-btn rw-btn-md rw-btn-primary self-center"
              mix={on('click', () => { void onNext(tableIndex) })}>
              下一手牌 (E)
            </button>
          </>
        ) : null}
      </div>
    )
  }
}

export function TrainerSimulationHistory(handle: Handle<{ hand?: SparringHand; completed: number; profit: number }>) {
  return () => {
    const { hand, completed, profit } = handle.props
    return (
      <aside class="rw-trainer-inspector" aria-label="行动记录">
        <strong>行动记录</strong>
        <p class="text-[12px] text-text-secondary" data-tst="trainer-simulation-totals">
          完成 {completed} 手 · 净收益 {profit > 0 ? '+' : ''}{profit / BIG_BLIND} BB
        </p>
        {hand ? (
          <ol class="flex flex-col gap-1 text-[12px] overflow-y-auto" data-tst="trainer-simulation-history" reversed>
            {hand.history.map((event, index) => (
              <li key={index} data-action={event.kind} data-seat={event.seat} data-street={event.street}
                class="rw-surface-2 px-2 py-1 flex flex-wrap gap-2">
                <span class="text-text-secondary">{SIMULATION_STREETS[event.street]}</span>
                <strong>{event.seat === 0 ? '你' : hand.seats[event.seat].pos}</strong>
                <span>{ACTIONS[event.kind]}{event.amount ? ` ${event.amount / BIG_BLIND} BB` : ''}{event.allIn ? '（全下）' : ''}</span>
              </li>
            )).reverse()}
          </ol>
        ) : null}
      </aside>
    )
  }
}
