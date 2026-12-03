import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { BoardCardPicker } from '../../../../../ui/public/poker/board-card-picker.tsx'
import type { TrainerSettings } from './model.ts'
import {
  BOARD_CONN_OPTIONS,
  BOARD_PAIR_OPTIONS,
  BOARD_RANK_OPTIONS,
  BOARD_SUBSET_OPTIONS,
  BOARD_SUIT_OPTIONS,
} from './options.ts'
import { practiceCopy } from '../../copy.ts'

type TrainerBoardSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
  activeBoardSlot: number | null
  onClearBoard: () => void
  onSelectCardSlot: (idx: number) => void
  onClearCardSlot: () => void
  onPickCard: (code: string) => void
}

export function TrainerBoardSettings(handle: Handle<TrainerBoardSettingsProps>) {
  return () => {
    const copy = practiceCopy(handle)
    const { text } = copy
    const {
      settings,
      onUpdate,
      activeBoardSlot,
      onClearBoard,
      onSelectCardSlot,
      onClearCardSlot,
      onPickCard,
    } = handle.props

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">{text('街道', 'Street')}</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['flop', copy.street('flop')],
                ['turn', copy.street('turn')],
                ['river', copy.street('river')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={settings.street === val}
                mix={on('click', () => onUpdate({ street: val }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Specific 5 board card slots + Clear */}
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <span class="text-[12px] text-text-secondary font-medium">{text('特定牌面（点击槽位选牌，最多 5 张）', 'Fixed board (select up to five cards)')}</span>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', onClearBoard)}
            >
              {text('清空', 'Clear')}
            </button>
          </div>
          <BoardCardPicker
            cards={settings.specificBoard}
            activeSlot={activeBoardSlot}
            layout="compact"
            testIdPrefix="trainer-board-picker"
            onSelectSlot={onSelectCardSlot}
            onPickCard={onPickCard}
            deckHeader={activeBoardSlot === null ? undefined : (
              <div class="flex items-center justify-between text-[11px] text-text-secondary">
                <span>{text(`选择第 ${activeBoardSlot + 1} 张牌`, `Choose card ${activeBoardSlot + 1}`)}</span>
                <button
                  type="button"
                  class="text-error-main hover:underline"
                  mix={on('click', onClearCardSlot)}
                >
                  {text('清除此槽位', 'Clear this slot')}
                </button>
              </div>
            )}
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('花色', 'Suits')}</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_SUIT_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.suitClass === o.value}
                  mix={on('click', () => onUpdate({ suitClass: o.value }))}
                >
                  {text(o.label, o.labelEn)}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('成对', 'Pairing')}</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_PAIR_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.pairClass === o.value}
                  mix={on('click', () => onUpdate({ pairClass: o.value }))}
                >
                  {text(o.label, o.labelEn)}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">{text('连接性', 'Connectivity')}</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_CONN_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.connClass === o.value}
                  mix={on('click', () => onUpdate({ connClass: o.value }))}
                >
                  {text(o.label, o.labelEn)}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[12px] text-text-secondary font-medium">{text('子集', 'Subset')}</span>
              <a
                href="/study/reports"
                class="text-[11px] text-primary-main hover:underline"
              >
                {text('查看聚合报告子集 →', 'Explore board subsets →')}
              </a>
            </div>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_SUBSET_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.subset === o.value}
                  mix={on('click', () => onUpdate({ subset: o.value }))}
                >
                  {text(o.label, o.labelEn)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-3">
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">{text('最高张', 'High card')}</span>
            <select
              aria-label={text('最高张', 'High card')}
              value={settings.highCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ highCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? text('随机', 'Random') : r}</option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">{text('中间张', 'Middle card')}</span>
            <select
              aria-label={text('中间张', 'Middle card')}
              value={settings.midCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ midCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? text('随机', 'Random') : r}</option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">{text('最低张', 'Low card')}</span>
            <select
              aria-label={text('最低张', 'Low card')}
              value={settings.lowCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ lowCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? text('随机', 'Random') : r}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    )
  }
}
