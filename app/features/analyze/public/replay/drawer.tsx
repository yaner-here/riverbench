import { getUiLocale } from '../../../../ui/public/i18n/locale-scope.tsx'
import { analyzeFilterCopy } from '../filters/copy.ts'
import { analyzeReplayCopy } from './copy.ts'
import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { closeTopLayerDialog, handleDialogBackdropClick, isImeComposing } from '../../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../../ui/public/icons.tsx'
import { formatHandDate } from '../hands/format.ts'
import { parseCardPairs, parseHandGrading, parseHandReplay } from './hand-replay.ts'
import { ReplayTable, ReplayControls, createReplayOddsCalculator, ReplayGrading, ReplayActionLog, ReplayNotes } from './controls.tsx'
import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

export interface HandReplayDrawerProps {
  hand: HandHistoryRecord | null
  savingNote: boolean
  solvingCfr?: boolean
  cfrProgressPct?: number
  onRunBrowserCfr?: (hand: HandHistoryRecord) => void
  onCancelBrowserCfr?: () => void
  onClose: () => void
  onSaveNoteTag: (handId: string, patch: { note?: string; tag?: string; tagColor?: string }) => Promise<boolean | void>
}

export function HandReplayDrawer(handle: Handle<HandReplayDrawerProps>) {
  let dialogEl: HTMLDialogElement | undefined
  let lastHandId: string | null = null
  let stepIndex = 0
  let noteDraft = ''
  let tagDraft = ''
  let tagColorDraft = ''
  let calculateOdds = createReplayOddsCalculator()

  handle.queueTask(() => {
    if (handle.signal.aborted) return
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (!dialogEl?.open || !handle.props.hand || isImeComposing(e)) return
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return
      }
      const parsed = parseHandReplay(handle.props.hand)
      if (!parsed.steps.length) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepIndex = Math.max(0, stepIndex - 1)
        void handle.update()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepIndex = Math.min(parsed.steps.length - 1, stepIndex + 1)
        void handle.update()
      }
    }
    document.addEventListener('keydown', onDocKeyDown, { signal: handle.signal })
  })

  return () => {
    const locale = getUiLocale(handle)
    const copy = analyzeReplayCopy(locale)
    const filters = analyzeFilterCopy(locale)
    const {
      hand,
      savingNote,
      solvingCfr = false,
      cfrProgressPct = 0,
      onRunBrowserCfr,
      onCancelBrowserCfr,
      onClose,
      onSaveNoteTag,
    } = handle.props
    if (hand && hand.id !== lastHandId) {
      lastHandId = hand.id
      stepIndex = 0
      noteDraft = hand.note
      tagDraft = hand.tag
      tagColorDraft = hand.tagColor
      calculateOdds = createReplayOddsCalculator()
    } else if (!hand && lastHandId !== null) {
      lastHandId = null
    }

    handle.queueTask(() => {
      if (handle.signal.aborted || !dialogEl) return
      if (hand && !dialogEl.open) {
        dialogEl.showModal()
      } else if (!hand && dialogEl.open) {
        closeTopLayerDialog(dialogEl)
      }
    })

    const replay = hand ? parseHandReplay(hand) : null
    const steps = replay?.steps ?? []
    const clampedStep = steps.length ? Math.max(0, Math.min(stepIndex, steps.length - 1)) : 0
    const currentStep = steps[clampedStep] ?? null
    const visibleBoardPairs = replay
      ? parseCardPairs(replay.board.slice(0, currentStep?.boardVisibleCount ?? replay.board.length).join(''))
      : []
    const heroHolePairs = hand ? parseCardPairs(hand.holeCards) : []
    const streetFirstIndex = new Map<string, number>()
    steps.forEach((s, idx) => {
      if (!streetFirstIndex.has(s.street) && ['preflop', 'flop', 'turn', 'river', 'showdown'].includes(s.street)) {
        streetFirstIndex.set(s.street, idx)
      }
    })

    const shownCards = new Map<string, Array<[string, 's' | 'h' | 'd' | 'c']>>()
    const holeCount = replay?.hole.length || 2
    for (let i = 0; i <= clampedStep && i < steps.length; i++) {
      const s = steps[i]!
      if (s.type === 'show' && s.shownCards?.length === holeCount && s.player !== hand?.heroNickname) {
        shownCards.set(s.player, parseCardPairs(s.shownCards.join('')))
      }
    }

    const onFirstStep = () => {
      stepIndex = 0
      void handle.update()
    }
    const onPreviousStep = () => {
      stepIndex = Math.max(0, clampedStep - 1)
      void handle.update()
    }
    const onNextStep = () => {
      stepIndex = Math.min(steps.length - 1, clampedStep + 1)
      void handle.update()
    }
    const onLastStep = () => {
      stepIndex = Math.max(0, steps.length - 1)
      void handle.update()
    }
    const onSelectStep = (idx: number) => {
      stepIndex = idx
      void handle.update()
    }
    const onTagColorDraftClick = (tc: { id: string; label: string; hex: string; }) => {
      tagColorDraft = tagColorDraft === tc.id ? '' : tc.id
      void handle.update()
    }
    const onTagDraftInput = (e: Dispatched<Event, HTMLInputElement>) => {
      tagDraft = e.currentTarget.value
      void handle.update()
    }
    const onNoteDraftInput = (e: Dispatched<Event, HTMLTextAreaElement>) => {
      noteDraft = e.currentTarget.value
      void handle.update()
    }

    return (
      <dialog
        class="rw-drawer"
        aria-label={copy.heading}
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref((el) => {
            dialogEl = el
          }),
          on('close', () => {
            if (handle.props.hand) handle.props.onClose()
          }),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(dialogEl))
          }),
        ]}
      >
        {hand && replay ? (
          <div class="flex h-full flex-col gap-4 overflow-y-auto p-5">
            {/* Header */}
            <div class="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <h2 class="truncate font-heading text-[16px] font-bold">{copy.heading}</h2>
                  <span class="rounded-sm bg-paper-elevation4 px-2 py-0.5 text-[11px] font-semibold text-primary-main">
                    {hand.site} · {filters.formats[hand.format] ?? hand.format}
                  </span>
                </div>
                <div class="mt-0.5 text-[11px] text-text-secondary tabular-nums">
                  {formatHandDate(hand.playedAt)} · {hand.stakes} · {hand.potType} · {copy.effectiveStack(hand.effStackBb)}
                </div>
              </div>
              <button
                type="button"
                class="rw-icon-btn"
                aria-label={copy.close}
                mix={on('click', () => {
                  if (dialogEl?.open) closeTopLayerDialog(dialogEl)
                  else onClose()
                })}
              >
                <WorkbenchIcon name="close" />
              </button>
            </div>

            {/* Felt Table Visual */}
            <ReplayTable
              currentStep={currentStep}
              replay={replay}
              visibleBoardPairs={visibleBoardPairs}
              shownCards={shownCards}
              hand={hand}
              heroHolePairs={heroHolePairs}
            />

            {/* Step Controls & Street Jumps (ArrowLeft / ArrowRight supported) */}
            <ReplayControls
              clampedStep={clampedStep}
              steps={steps}
              streetFirstIndex={streetFirstIndex}
              currentStep={currentStep}
              odds={calculateOdds(hand, replay, clampedStep)}
              onFirstStep={onFirstStep}
              onPreviousStep={onPreviousStep}
              onNextStep={onNextStep}
              onLastStep={onLastStep}
              onSelectStep={onSelectStep}
            />

            {/* EV & GTO Score Details */}
            {(() => {
              const grading = parseHandGrading(hand.replayJson)
              const canBrowserCfr = Boolean(onRunBrowserCfr && hand.board.length >= 6)
              return (
                <ReplayGrading
                  grading={grading}
                  hand={hand}
                  canBrowserCfr={canBrowserCfr}
                  solvingCfr={solvingCfr}
                  onCancelBrowserCfr={onCancelBrowserCfr}
                  cfrProgressPct={cfrProgressPct}
                  onRunBrowserCfr={onRunBrowserCfr}
                />
              )
            })()}

            {/* Full Recorded Action Timeline */}
            <ReplayActionLog steps={steps} clampedStep={clampedStep} onSelectStep={onSelectStep} />

            {/* Inline Tag Color & Note Editor (PATCH /hand-history/hands/note/) */}
            <ReplayNotes
              tagColorDraft={tagColorDraft}
              tagDraft={tagDraft}
              noteDraft={noteDraft}
              savingNote={savingNote}
              onSaveNoteTag={onSaveNoteTag}
              hand={hand}
              onTagColorDraftClick={onTagColorDraftClick}
              onTagDraftInput={onTagDraftInput}
              onNoteDraftInput={onNoteDraftInput}
            />
          </div>
        ) : null}
      </dialog>
    )
  }
}
