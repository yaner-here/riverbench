import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { closeTopLayerDialog, handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'

type TrainerStopDialogProps = {
  sessionTotal: number
  sessionAvgScore: string
  sessionEvLoss: string
  simulationProfitBb?: number
  savingSession: boolean
  saveError: string
  stopAndSaveSession: () => Promise<void>
  setStopDialogRef: (el: HTMLDialogElement) => void
}

export function TrainerStopDialog(handle: Handle<TrainerStopDialogProps>) {
  return () => {
    const {
      sessionTotal,
      sessionAvgScore,
      sessionEvLoss,
      simulationProfitBb,
      savingSession,
      saveError,
      stopAndSaveSession,
      setStopDialogRef,
    } = handle.props
    const simulated = simulationProfitBb !== undefined

    return (
      <dialog
        class="rw-dialog"
        aria-label="结束本次训练"
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref(setStopDialogRef),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => closeTopLayerDialog(e.currentTarget))
          }),
        ]}
      >
        <div class="w-[min(440px,92vw)] p-5 flex flex-col gap-4">
          <h2 class="text-[18px] font-bold">{simulated ? '结束本次训练？' : '停止 Session 并保存结果？'}</h2>
          <div class="rw-surface-2 p-3 grid grid-cols-3 gap-2 text-[12px] tabular-nums">
            <div>
              <div class="text-text-secondary text-[11px]">手牌数</div>
              <strong>{sessionTotal}</strong>
            </div>
            {simulated ? (
              <div>
                <div class="text-text-secondary text-[11px]">净收益</div>
                <strong>{simulationProfitBb > 0 ? '+' : ''}{simulationProfitBb} BB</strong>
              </div>
            ) : (
              <>
                <div>
                  <div class="text-text-secondary text-[11px]">GTO 得分</div>
                  <strong class="text-primary-main">{sessionAvgScore}%</strong>
                </div>
                <div>
                  <div class="text-text-secondary text-[11px]">EV 损失</div>
                  <strong class="text-error-main">{sessionEvLoss} bb</strong>
                </div>
              </>
            )}
          </div>
          {saveError ? <p role="alert" class="text-[12px] text-error-main">{saveError}</p> : null}
          <div class="flex justify-end gap-2">
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', (e) => closeTopLayerDialog(e.currentTarget.closest('dialog') ?? undefined))}>
              继续训练
            </button>
            <button
              type="button"
              disabled={savingSession}
              data-tst="btn-confirm-stop-session"
              class="rw-btn rw-btn-md rw-btn-primary"
              mix={on('click', () => {
                void stopAndSaveSession()
              })}
            >
              {simulated ? (savingSession ? '正在结束…' : '结束训练') : (savingSession ? '正在保存…' : '停止并保存')}
            </button>
          </div>
        </div>
      </dialog>
    )
  }
}
