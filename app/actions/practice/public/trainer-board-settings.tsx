import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { ranks } from '../../../data/public/poker.js'
import {
  BOARD_CONN_OPTIONS,
  BOARD_PAIR_OPTIONS,
  BOARD_RANK_OPTIONS,
  BOARD_SUBSET_OPTIONS,
  BOARD_SUIT_OPTIONS,
  type TrainerSettings,
} from './practice-types.ts'

type TrainerBoardSettingsProps = {
  settings: TrainerSettings
  onUpdate: (patch: Partial<TrainerSettings>) => void
  activeBoardSlot: number | null
  usedCards: Set<string>
  onClearBoard: () => void
  onSelectCardSlot: (idx: number) => void
  onClearCardSlot: () => void
  onPickCard: (code: string) => void
}

export function TrainerBoardSettings(handle: Handle<TrainerBoardSettingsProps>) {
  return () => {
    const {
      settings,
      onUpdate,
      activeBoardSlot,
      usedCards,
      onClearBoard,
      onSelectCardSlot,
      onClearCardSlot,
      onPickCard,
    } = handle.props

    return (
      <div class="flex flex-col gap-4 text-[13px]">
        <div class="flex flex-col gap-1.5">
          <span class="text-[12px] text-text-secondary font-medium">街</span>
          <div class="rw-toggle-group w-fit">
            {(
              [
                ['flop', '翻牌'],
                ['turn', '转牌'],
                ['river', '河牌'],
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
            <span class="text-[12px] text-text-secondary font-medium">特定牌面（点击槽位选牌，最多 5 张）</span>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              mix={on('click', onClearBoard)}
            >
              清空
            </button>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            {settings.specificBoard.map((cardVal, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`公共牌槽位 ${idx + 1}`}
                class="w-12 h-16 rounded-md border flex flex-col items-center justify-center font-bold text-[14px]"
                style={{
                  borderColor: activeBoardSlot === idx ? 'var(--palette-primary-main)' : 'rgba(255,255,255,0.16)',
                  background: cardVal ? 'var(--palette-paper-elevation4)' : 'var(--palette-paper-elevation3)',
                }}
                mix={on('click', () => onSelectCardSlot(idx))}
              >
                {cardVal ? (
                  <span>{cardVal}</span>
                ) : (
                  <span class="text-[11px] text-text-secondary">{idx < 3 ? `F${idx + 1}` : idx === 3 ? 'T' : 'R'}</span>
                )}
              </button>
            ))}
          </div>

          {activeBoardSlot !== null ? (
            <div class="rounded-lg border border-white/15 bg-paper-elevation3 p-2.5 flex flex-col gap-1.5">
              <div class="flex items-center justify-between text-[11px] text-text-secondary">
                <span>选择第 {activeBoardSlot + 1} 张牌</span>
                <button
                  type="button"
                  class="text-error-main hover:underline"
                  mix={on('click', onClearCardSlot)}
                >
                  清除此槽位
                </button>
              </div>
              <div class="grid grid-cols-13 gap-1">
                {['s', 'h', 'd', 'c'].map((suit) =>
                  [...ranks].map((rank) => {
                    const code = `${rank}${suit}`
                    const taken = usedCards.has(code) && settings.specificBoard[activeBoardSlot!] !== code
                    return (
                      <button
                        key={code}
                        type="button"
                        disabled={taken}
                        class="rounded px-1 py-1 text-[10px] font-bold border border-white/10 hover:border-primary-main"
                        style={{
                          background:
                            suit === 's'
                              ? '#454547'
                              : suit === 'h'
                                ? '#8c1810'
                                : suit === 'd'
                                  ? '#1e32a8'
                                  : '#0f8624',
                          opacity: taken ? 0.25 : 1,
                        }}
                        mix={on('click', () => onPickCard(code))}
                      >
                        {code}
                      </button>
                    )
                  }),
                )}
              </div>
            </div>
          ) : null}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">花色</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_SUIT_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.suitClass === o.value}
                  mix={on('click', () => onUpdate({ suitClass: o.value }))}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">成对</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_PAIR_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.pairClass === o.value}
                  mix={on('click', () => onUpdate({ pairClass: o.value }))}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] text-text-secondary font-medium">连接性</span>
            <div class="rw-toggle-group flex-wrap">
              {BOARD_CONN_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  class="rw-toggle-btn"
                  aria-pressed={settings.connClass === o.value}
                  mix={on('click', () => onUpdate({ connClass: o.value }))}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between">
              <span class="text-[12px] text-text-secondary font-medium">子集</span>
              <a
                href="/study/reports"
                class="text-[11px] text-primary-main hover:underline"
              >
                查看聚合报告子集 →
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
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-3">
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">最高张</span>
            <select
              aria-label="最高张"
              value={settings.highCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ highCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? '随机的' : r}</option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">中间张</span>
            <select
              aria-label="中间张"
              value={settings.midCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ midCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? '随机的' : r}</option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[12px]">
            <span class="text-text-secondary">最低张</span>
            <select
              aria-label="最低张"
              value={settings.lowCard}
              class="rounded border border-white/15 bg-paper-elevation3 px-2.5 py-1.5"
              mix={on('change', (e) => onUpdate({ lowCard: e.currentTarget.value }))}
            >
              {BOARD_RANK_OPTIONS.map((r) => (
                <option key={r} value={r}>{r === 'all' ? '随机的' : r}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    )
  }
}
