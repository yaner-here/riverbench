import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { CardMini } from '../../../ui/public/icons.tsx'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import type { CurrentStreetStatus, PostflopStreetSimulation, PreflopActionAnalysis } from '../../../data/public/hand-progression.ts'
import type { RailStep, RailStepOption } from './study-types.ts'

function getActionColorByKind(kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-R4)'
  return 'var(--clr-R1)'
}

type StudyActionRailProps = {
  handleRailKeydown: (e: KeyboardEvent) => void
  spot: SpotSolutionModel
  preflopSteps: RailStep[]
  colorByCode: Record<string, string>
  boardCardsList: { rank: string; suit: 's' | 'h' | 'd' | 'c'; code: string; }[]
  preflopAnalysis: PreflopActionAnalysis
  flopSteps: RailStep[]
  flopPotBb: number
  flopAnalysis: PostflopStreetSimulation
  turnSteps: RailStep[]
  turnPotBb: number
  turnAnalysis: PostflopStreetSimulation
  riverSteps: RailStep[]
  riverPotBb: number
  riverAnalysis: PostflopStreetSimulation
  currentStreetStatus: CurrentStreetStatus
  openBoardPicker: (slotOverride?: number) => void
  dealRandomFlop: (explicitFlop?: string) => void
  dealNextStreetCard: (explicitCard?: string) => void
  rewindLastStreetAction: () => void
  setRailRef: (el: HTMLDivElement) => void
  onSelectPreflopAction: (opt: RailStepOption, step: RailStep) => void
  onSelectFlopAction: (opt: RailStepOption, step: RailStep) => void
  onSelectTurnAction: (opt: RailStepOption, step: RailStep) => void
  onSelectRiverAction: (opt: RailStepOption, step: RailStep) => void
}

export function StudyActionRail(handle: Handle<StudyActionRailProps>) {
  return () => {
    const {
      handleRailKeydown,
      spot,
      preflopSteps,
      colorByCode,
      boardCardsList,
      preflopAnalysis,
      flopSteps,
      flopPotBb,
      flopAnalysis,
      turnSteps,
      turnPotBb,
      turnAnalysis,
      riverSteps,
      riverPotBb,
      riverAnalysis,
      currentStreetStatus,
      openBoardPicker,
      dealRandomFlop,
      dealNextStreetCard,
      rewindLastStreetAction,
      setRailRef,
      onSelectPreflopAction,
      onSelectFlopAction,
      onSelectTurnAction,
      onSelectRiverAction,
    } = handle.props

    return (
      <div
        class="rw-action-rail"
        role="toolbar"
        aria-label="行动线历史"
        aria-orientation="horizontal"
        mix={[
          ref(setRailRef),
          on('keydown', (e) => handleRailKeydown(e)),
        ]}
      >
        {/* Preflop Rail */}
        <div
          class="rw-rail-street"
          style={{ borderColor: spot.street === 'preflop' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
        >
          <div class="text-[11px] font-semibold text-text-secondary px-1">翻前</div>
          {preflopSteps.map((step) => (
            <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
              <div class="flex items-center justify-between gap-2 text-[11px]">
                <strong class="text-text-primary">{step.pos}</strong>
                <span class="text-text-secondary tabular-nums">{step.stackBb}</span>
              </div>
              <div class="flex flex-col gap-1">
                {step.options.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-rail-btn="true"
                    data-action-code={opt.code}
                    class="rw-rail-action-pill"
                    data-picked={opt.picked ? 'true' : 'false'}
                    style={{ background: (step.active ? colorByCode[opt.code] : undefined) ?? getActionColorByKind(opt.kind) }}
                    mix={on('click', () => onSelectPreflopAction(opt, step))}
                  >
                    <span>{opt.label}</span>
                    {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {boardCardsList.length === 0 && preflopAnalysis.closed && preflopAnalysis.closeReason === 'fold' ? (
            <span
              data-tst="preflop-closed-pill"
              class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
              style={{
                background: 'rgba(167,167,177,0.16)',
                color: 'var(--palette-text-secondary)',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
            >
              弃牌结束
            </span>
          ) : null}
        </div>

        {/* Flop Rail */}
        {flopSteps.length > 0 ? (
          <div
            class="rw-rail-street"
            style={{ borderColor: spot.street === 'flop' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
          >
            <div class="flex flex-col gap-1 pr-1">
              <span class="text-[11px] font-semibold text-primary-main">翻牌 · {flopPotBb}bb</span>
              <div class="flex gap-1">
                {boardCardsList.slice(0, 3).map((c) => (
                  <CardMini key={c.code} rank={c.rank} suit={c.suit} />
                ))}
              </div>
            </div>
            {flopSteps.map((step) => (
              <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <strong class="text-text-primary">{step.pos}</strong>
                  <span class="tabular-nums text-[var(--clr-player_oop)]">{step.stackBb}bb</span>
                </div>
                {step.options.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-rail-btn="true"
                    data-action-code={opt.code}
                    class="rw-rail-action-pill"
                    data-picked={opt.picked ? 'true' : 'false'}
                    style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                    mix={on('click', () => onSelectFlopAction(opt, step))}
                  >
                    <span>{opt.label}</span>
                    {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                  </button>
                ))}
              </div>
            ))}
            {flopAnalysis.reason === 'fold' ? (
              <span
                data-tst="flop-closed-pill"
                class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                style={{
                  background: 'rgba(167,167,177,0.16)',
                  color: 'var(--palette-text-secondary)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                弃牌结束
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Turn Rail */}
        {turnSteps.length > 0 ? (
          <div
            class="rw-rail-street"
            style={{ borderColor: spot.street === 'turn' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
          >
            <div class="flex flex-col gap-1 pr-1">
              <span class="text-[11px] font-semibold text-primary-main">转牌 · {turnPotBb}bb</span>
              {boardCardsList[3] ? <CardMini rank={boardCardsList[3].rank} suit={boardCardsList[3].suit} /> : null}
            </div>
            {turnSteps.map((step) => (
              <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <strong class="text-text-primary">{step.pos}</strong>
                  <span class="text-text-secondary tabular-nums">{step.stackBb}bb</span>
                </div>
                {step.options.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-rail-btn="true"
                    data-action-code={opt.code}
                    class="rw-rail-action-pill"
                    data-picked={opt.picked ? 'true' : 'false'}
                    style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                    mix={on('click', () => onSelectTurnAction(opt, step))}
                  >
                    <span>{opt.label}</span>
                    {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                  </button>
                ))}
              </div>
            ))}
            {turnAnalysis.reason === 'fold' ? (
              <span
                data-tst="turn-closed-pill"
                class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                style={{
                  background: 'rgba(167,167,177,0.16)',
                  color: 'var(--palette-text-secondary)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                弃牌结束
              </span>
            ) : null}
          </div>
        ) : null}

        {/* River Rail */}
        {riverSteps.length > 0 ? (
          <div
            class="rw-rail-street"
            style={{ borderColor: spot.street === 'river' ? 'rgba(130,222,209,0.58)' : 'rgba(130,222,209,0.35)' }}
          >
            <div class="flex flex-col gap-1 pr-1">
              <span class="text-[11px] font-semibold text-primary-main">河牌 · {riverPotBb}bb</span>
              {boardCardsList[4] ? <CardMini rank={boardCardsList[4].rank} suit={boardCardsList[4].suit} /> : null}
            </div>
            {riverSteps.map((step) => (
              <div key={step.id} class="rw-rail-node" data-active={step.active ? 'true' : 'false'}>
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <strong class="text-text-primary">{step.pos}</strong>
                  <span class="text-text-secondary tabular-nums">{step.stackBb}bb</span>
                </div>
                {step.options.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-rail-btn="true"
                    data-action-code={opt.code}
                    class="rw-rail-action-pill"
                    data-picked={opt.picked ? 'true' : 'false'}
                    style={{ background: colorByCode[opt.code] ?? getActionColorByKind(opt.kind) }}
                    mix={on('click', () => onSelectRiverAction(opt, step))}
                  >
                    <span>{opt.label}</span>
                    {opt.freq !== undefined ? <span>{(opt.freq * 100).toFixed(0)}%</span> : null}
                  </button>
                ))}
              </div>
            ))}
            {riverAnalysis.closed && riverAnalysis.reason === 'fold' ? (
              <span
                data-tst="river-closed-pill"
                class="rounded px-2 py-1 text-[11px] font-semibold shrink-0"
                style={{
                  background: 'rgba(167,167,177,0.16)',
                  color: 'var(--palette-text-secondary)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                弃牌结束
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Deal Next Street Card / Street Completion Runout Bar */}
        {currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'flop' ? (
          <div
            data-tst="deal-flop-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出翻牌 (Deal Flop)</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-flop-cards"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(0))}
            >
              指定翻牌…
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-flop"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealRandomFlop())}
            >
              🎲 随机发出翻牌
            </button>
          </div>
        ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'turn' ? (
          <div
            data-tst="deal-turn-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出转牌 (Deal Turn)</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-turn-card"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(3))}
            >
              指定转牌…
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-turn"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealNextStreetCard())}
            >
              🎲 随机发出转牌
            </button>
          </div>
        ) : currentStreetStatus.needsNextStreetCard && currentStreetStatus.nextStreet === 'river' ? (
          <div
            data-tst="deal-river-runout-bar"
            class="rw-rail-street rw-rail-runout shrink-0"
            style={{ borderColor: 'rgba(130,222,209,0.45)', background: 'rgba(130,222,209,0.08)' }}
          >
            <span class="text-[11px] font-bold text-primary-main whitespace-nowrap text-center">发出河牌 (Deal River)</span>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-pick-river-card"
              class="rw-btn rw-btn-sm rw-btn-primary w-full justify-center"
              mix={on('click', () => openBoardPicker(4))}
            >
              指定河牌…
            </button>
            <button
              type="button"
              data-rail-btn="true"
              data-tst="btn-deal-random-river"
              class="rw-btn rw-btn-sm rw-btn-outline w-full justify-center"
              mix={on('click', () => dealNextStreetCard())}
            >
              🎲 随机发出河牌
            </button>
          </div>
        ) : currentStreetStatus.isHandComplete ? (
          <div
            data-tst="hand-complete-rail-bar"
            class="rw-rail-street shrink-0"
            style={{ borderColor: 'rgba(255,255,255,0.16)' }}
          >
            <span class="text-[11px] font-semibold text-text-secondary whitespace-nowrap">
              {currentStreetStatus.reason === 'fold' ? '弃牌结束 · 本手完结' : '摊牌结算 · 本手完结'}
            </span>
            <button
              type="button"
              data-rail-btn="true"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', () => rewindLastStreetAction())}
            >
              ↩ 回退
            </button>
          </div>
        ) : null}
      </div>
    )
  }
}
