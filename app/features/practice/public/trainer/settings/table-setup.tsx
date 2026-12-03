import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import type { TrainerTableSetup } from './model.ts'
import { SPARRING_SEAT_COUNTS } from '../sparring-hand.ts'
import { OPPONENT_STYLES, type OpponentStyle } from '../sparring-opponent.ts'
import { practiceCopy } from '../../copy.ts'

type Props = {
  id: string
  setup: TrainerTableSetup & { gametype?: string }
  onUpdate: (patch: Partial<TrainerTableSetup>) => void
}

export function TrainerTableSetupFields(handle: Handle<Props>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { id, setup, onUpdate } = handle.props
    const omaha = /^plo/i.test(setup.gametype ?? '')
    const selectClass = 'rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]'

    return (
      <fieldset class="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0" style={{ gridColumn: '1 / -1' }}>
        <legend class="font-semibold text-text-primary">{text('牌桌与对手', 'Table and opponents')}</legend>
        <fieldset class="min-w-0">
          <legend class="text-text-secondary mb-1">{text('每桌人数', 'Players per table')}</legend>
          <div class="flex gap-3 flex-wrap">
            {SPARRING_SEAT_COUNTS.map((count) => (
              <span key={count} class="inline-flex gap-1 items-center">
                <input id={`${id}-seats-${count}`} name={`${id}-seats`} type="radio" checked={setup.seatCount === count}
                  mix={on('change', () => onUpdate({
                    seatCount: count,
                  }))} />
                <label for={`${id}-seats-${count}`}>{text(`${count} 人`, String(count))}</label>
              </span>
            ))}
          </div>
        </fieldset>
        <div class="flex flex-col gap-1">
          <label for={`${id}-opponents`} class="text-text-secondary">{text('对手策略', 'Opponent strategy')}</label>
          <select id={`${id}-opponents`} class={selectClass} value={omaha ? 'gto' : setup.opponentStyle} disabled={omaha}
            mix={on('change', (event) => onUpdate({ opponentStyle: event.currentTarget.value as TrainerTableSetup['opponentStyle'] }))}>
            <option value="gto">{text('GTO 策略', 'GTO strategy')}</option>
            {(Object.keys(OPPONENT_STYLES) as OpponentStyle[]).map((key) => (
              <option key={key} value={key}>{text('模拟', 'Simulation')} · {copy.opponent(key)}</option>
            ))}
          </select>
        </div>
        {!omaha && setup.opponentStyle !== 'gto' ? (
          <div class="flex flex-col gap-1">
            <label for={`${id}-stacks`} class="text-text-secondary">{text('起始筹码分布', 'Starting stack distribution')}</label>
            <select id={`${id}-stacks`} class={selectClass} value={setup.stackDistribution}
              mix={on('change', (event) => onUpdate({ stackDistribution: event.currentTarget.value as TrainerTableSetup['stackDistribution'] }))}>
              <option value="uniform">{text('全桌同深度', 'Equal stacks')}</option>
              <option value="mixed">{text('混合深度', 'Mixed stacks')}</option>
            </select>
          </div>
        ) : null}
      </fieldset>
    )
  }
}
