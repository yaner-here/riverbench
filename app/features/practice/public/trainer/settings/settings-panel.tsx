import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'

import { handleDialogBackdropClick } from '../../../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../../../ui/public/icons.tsx'
import { DEFAULT_TRAINER_SETTINGS, type TrainerSettings } from './model.ts'
import type { GtoGameModeItem } from '../../types.ts'
import { TrainerGameSettings } from './game.tsx'
import { TrainerBoardSettings } from './board.tsx'
import { TrainerHandSettings } from './hand.tsx'
import { TrainerModeSettings, TrainerDisplaySettings } from './mode.tsx'
import { practiceCopy } from '../../copy.ts'

export type TrainerSettingsTab = 'game' | 'board' | 'hands' | 'modes' | 'display'

export function TrainerSettingsModal(handle: Handle<{
  settings: TrainerSettings
  error: string
  gameModes: GtoGameModeItem[]
  activeTab: TrainerSettingsTab
  dialogRef: (el: HTMLDialogElement) => void
  onTabChange: (tab: TrainerSettingsTab) => void
  onUpdate: (patch: Partial<TrainerSettings>) => void
  onReset: () => void
  onApplyAndStart: () => void
  onClose: () => void
}>) {
  let activeBoardSlot: number | null = null

  const toggleManualHand = (hc: string, settings: TrainerSettings) => {
    const set = new Set(settings.manualHands)
    if (set.has(hc)) set.delete(hc)
    else set.add(hc)
    handle.props.onUpdate({ manualHands: [...set] })
  }

  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const { settings, gameModes, activeTab } = handle.props

    const onGameModeChange = (e: Dispatched<Event, HTMLSelectElement>) => {
      const id = e.currentTarget.value
      const m = gameModes.find((x) => x.id === id)
      handle.props.onUpdate({
        gametype: id,
        depth: m ? String(m.stackBb) : settings.depth,
      })
    }
    const onClearBoard = () => {
      activeBoardSlot = null
      handle.props.onUpdate({ specificBoard: ['', '', '', '', ''] })
    }
    const onSelectCardSlot = (idx: number) => {
      activeBoardSlot = activeBoardSlot === idx ? null : idx
      void handle.update()
    }
    const onClearCardSlot = () => {
      const next = [...settings.specificBoard] as [string, string, string, string, string]
      next[activeBoardSlot!] = ''
      activeBoardSlot = null
      handle.props.onUpdate({ specificBoard: next })
    }
    const onPickCard = (code: string) => {
      const next = [...settings.specificBoard] as [string, string, string, string, string]
      next[activeBoardSlot!] = code
      activeBoardSlot = null
      handle.props.onUpdate({ specificBoard: next })
    }

    return (
      <dialog
        class="rw-dialog"
        aria-label={text('训练器所有设置', 'Trainer settings')}
        data-tst="trainer-settings-modal"
        mix={[
          attrs({ closedby: 'any' } as Record<string, string>),
          ref((el) => handle.props.dialogRef(el)),
          on('close', () => {
            if (activeBoardSlot !== null) {
              activeBoardSlot = null
              void handle.update()
            }
          }),
          on('click', (e) => {
            handleDialogBackdropClick(e, () => handle.props.onClose())
          }),
        ]}
      >
        <div class="w-[min(860px,95vw)] h-[min(650px,90vh)] flex flex-col bg-paper-elevation2 text-text-primary overflow-hidden rounded-xl">
          {/* Modal Header */}
          <div class="flex items-center justify-between px-5 py-3.5 border-b border-white/10 shrink-0">
            <div>
              <h2 class="font-heading text-[18px] font-bold">{text('所有设置', 'All settings')}</h2>
              <p class="text-[11px] text-text-secondary">{text('配置解算库、牌面纹理、手牌范围筛选、多桌 RNG 模式与界面显示', 'Configure solutions, boards, hand filters, multiple tables, RNG, and display.')}</p>
            </div>
            <button type="button" class="rw-icon-btn" aria-label={text('关闭', 'Close')} mix={on('click', () => handle.props.onClose())}>
              <WorkbenchIcon name="close" />
            </button>
          </div>

          {/* Body: Left Tab Rail + Right Scrollable Content */}
          <div class="flex-1 min-h-0 flex flex-col sm:flex-row">
            <nav
              class="sm:w-[164px] shrink-0 border-b sm:border-b-0 sm:border-r border-white/10 bg-paper-elevation1 p-2 flex sm:flex-col gap-1 overflow-x-auto"
              aria-label={text('训练设置标签页', 'Trainer settings tabs')}
            >
              {(
                [
                  ['game', text('游戏', 'Game'), 'tab_game'],
                  ['board', text('牌面', 'Board'), 'tab_board'],
                  ['hands', text('手牌', 'Hands'), 'tab_hands'],
                  ['modes', text('模式', 'Modes'), 'tab_modes'],
                  ['display', text('显示', 'Display'), 'tab_display'],
                ] as const
              ).map(([id, label, tst]) => (
                <button
                  key={id}
                  type="button"
                  data-tst={tst}
                  aria-pressed={activeTab === id}
                  class="px-3 py-2.5 rounded-md text-left text-[13px] font-semibold whitespace-nowrap transition-colors"
                  style={
                    activeTab === id
                      ? { background: 'rgba(130,222,209,0.12)', color: 'var(--palette-primary-main)', borderLeft: '3px solid var(--palette-primary-main)' }
                      : { color: 'var(--palette-text-secondary)' }
                  }
                  mix={on('click', () => handle.props.onTabChange(id))}
                >
                  {label}
                </button>
              ))}
            </nav>

            <div class="flex-1 min-w-0 overflow-y-auto p-5 flex flex-col gap-4">
              {/* TAB 1: 游戏 (Game) */}
              {activeTab === 'game' ? (
                <TrainerGameSettings
                  settings={settings}
                  gameModes={gameModes}
                  onUpdate={handle.props.onUpdate}
                  onGameModeChange={onGameModeChange}
                />
              ) : null}

              {/* TAB 2: 牌面 (Board) */}
              {activeTab === 'board' ? (
                <TrainerBoardSettings
                  settings={settings}
                  onUpdate={handle.props.onUpdate}
                  activeBoardSlot={activeBoardSlot}
                  onClearBoard={onClearBoard}
                  onSelectCardSlot={onSelectCardSlot}
                  onClearCardSlot={onClearCardSlot}
                  onPickCard={onPickCard}
                />
              ) : null}

              {/* TAB 3: 手牌 (Hands) */}
              {activeTab === 'hands' ? (
                <TrainerHandSettings
                  settings={settings}
                  onUpdate={handle.props.onUpdate}
                  toggleManualHand={toggleManualHand}
                />
              ) : null}

              {/* TAB 4: 模式 (Modes) */}
              {activeTab === 'modes' ? (
                <TrainerModeSettings settings={settings} onUpdate={handle.props.onUpdate} />
              ) : null}

              {/* TAB 5: 显示 (Display - 13 toggles) */}
              {activeTab === 'display' ? (
                <TrainerDisplaySettings
                  settings={settings}
                  onDisplayOptionChange={(item, e) => {
                    handle.props.onUpdate({ [item.key]: e.currentTarget.checked } as Partial<TrainerSettings>)
                  }}
                />
              ) : null}
            </div>
          </div>

          {handle.props.error && <p role="alert" class="px-5 text-[13px] text-error-main">{handle.props.error}</p>}
          {/* Modal Footer */}
          <div class="flex items-center justify-between px-5 py-3 border-t border-white/10 bg-paper-elevation1 shrink-0">
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', () => handle.props.onReset())}
            >
              {text(`恢复默认（${DEFAULT_TRAINER_SETTINGS.tablesCount} 桌）`, `Reset defaults (${DEFAULT_TRAINER_SETTINGS.tablesCount} ${DEFAULT_TRAINER_SETTINGS.tablesCount === 1 ? 'table' : 'tables'})`)}
            </button>
            <div class="flex items-center gap-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => handle.props.onClose())}>
                {text('取消', 'Cancel')}
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', () => handle.props.onApplyAndStart())}
              >
                {text('应用并开始训练', 'Apply and start')}
              </button>
            </div>
          </div>
        </div>
      </dialog>
    )
  }
}
