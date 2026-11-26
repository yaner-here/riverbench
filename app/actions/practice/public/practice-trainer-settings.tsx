import { attrs, on, ref } from 'remix/component'
import type { Handle } from 'remix/component'

import { grid, ranks } from '../../../data/public/poker.js'
import { handleDialogBackdropClick } from '../../../ui/public/dialog-utils.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  BOARD_CONN_OPTIONS,
  BOARD_PAIR_OPTIONS,
  BOARD_RANK_OPTIONS,
  BOARD_SUBSET_OPTIONS,
  BOARD_SUIT_OPTIONS,
  DEFAULT_TRAINER_SETTINGS,
  DISPLAY_TOGGLE_DEFS,
  PREFLOP_ACTION_OPTIONS,
  SEAT_POSITIONS,
  type GtoGameModeItem,
  type TrainerSettings,
} from './practice-types.ts'

export type TrainerSettingsTab = 'game' | 'board' | 'hands' | 'modes' | 'display'

export function TrainerSettingsModal(handle: Handle<{
  settings: TrainerSettings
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
    const { settings, gameModes, activeTab } = handle.props
    const usedCards = new Set(settings.specificBoard.filter(Boolean))

    return (
      <dialog
        class="rw-dialog"
        aria-label="训练器所有设置"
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
              <h2 class="font-heading text-[18px] font-bold">所有设置 · All Settings</h2>
              <p class="text-[11px] text-text-secondary">配置解算库、牌面纹理、手牌范围筛选、多桌 RNG 模式与界面显示</p>
            </div>
            <button type="button" class="rw-icon-btn" aria-label="关闭" mix={on('click', () => handle.props.onClose())}>
              <WorkbenchIcon name="close" />
            </button>
          </div>

          {/* Body: Left Tab Rail + Right Scrollable Content */}
          <div class="flex-1 min-h-0 flex flex-col sm:flex-row">
            <nav
              class="sm:w-[164px] shrink-0 border-b sm:border-b-0 sm:border-r border-white/10 bg-paper-elevation1 p-2 flex sm:flex-col gap-1 overflow-x-auto"
              aria-label="训练设置标签页"
            >
              {(
                [
                  ['game', '游戏', 'tab_game'],
                  ['board', '牌面', 'tab_board'],
                  ['hands', '手牌', 'tab_hands'],
                  ['modes', '模式', 'tab_modes'],
                  ['display', '显示', 'tab_display'],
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
                <div class="flex flex-col gap-4 text-[13px]">
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label class="flex flex-col gap-1.5">
                      <span class="text-[12px] text-text-secondary font-medium">解算结果 (Game Mode)</span>
                      <select
                        aria-label="解算结果预设"
                        value={settings.gametype}
                        class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                        mix={on('change', (e) => {
                          const id = e.currentTarget.value
                          const m = gameModes.find((x) => x.id === id)
                          handle.props.onUpdate({
                            gametype: id,
                            depth: m ? String(m.stackBb) : settings.depth,
                          })
                        })}
                      >
                        {(gameModes.length
                          ? gameModes
                          : [
                              { id: 'Cash6mGeneral_6mNL50R50', name: 'Cash • 6Max • NL50 • 允许冷跟 2.5x' },
                              { id: 'Cash6mGeneral_6mNL25R25', name: 'Cash • 6Max • NL25 • 允许冷跟 2.5x' },
                              { id: 'Mtt8mClassic_Ante40', name: 'MTT • 8Max Classic • 40bb' },
                              { id: 'Spins3mGeneral_NoLimp', name: 'Spin & Go • 3Max • No Limp' },
                            ]
                        ).map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    </label>

                    <label class="flex flex-col gap-1.5">
                      <span class="text-[12px] text-text-secondary font-medium">有效筹码深度 (bb)</span>
                      <select
                        aria-label="筹码深度"
                        value={settings.depth}
                        class="rounded-md border border-white/15 bg-paper-elevation3 px-3 py-2 text-[13px]"
                        mix={on('change', (e) => handle.props.onUpdate({ depth: e.currentTarget.value }))}
                      >
                        {['15', '20', '25', '30', '40', '50', '100', '200'].map((d) => (
                          <option key={d} value={d}>{d}bb</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-[12px] text-text-secondary font-medium">起始场景</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['preflop', '翻前'],
                          ['flop', '翻牌'],
                          ['custom', '自定义'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.startSpot === val}
                          mix={on('click', () => handle.props.onUpdate({ startSpot: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-[12px] text-text-secondary font-medium">翻前行动</span>
                    <div class="flex flex-wrap gap-1.5">
                      {PREFLOP_ACTION_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          class="rw-filter-pill"
                          aria-pressed={settings.preflopAction === opt.value}
                          style={settings.preflopAction === opt.value ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                          mix={on('click', () => handle.props.onUpdate({ preflopAction: opt.value }))}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-[12px] text-text-secondary font-medium">Hero 位置</span>
                    <div class="rw-toggle-group flex-wrap">
                      {(['random', ...SEAT_POSITIONS] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.heroPos === p}
                          mix={on('click', () => handle.props.onUpdate({ heroPos: p }))}
                        >
                          {p === 'random' ? '随机的' : p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-[12px] text-text-secondary font-medium">GTO-对手</span>
                    <div class="rw-toggle-group flex-wrap">
                      {(['random', ...SEAT_POSITIONS] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.villainPos === p}
                          mix={on('click', () => handle.props.onUpdate({ villainPos: p }))}
                        >
                          {p === 'random' ? '随机的' : p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[12px] text-text-secondary font-medium">相对位置</span>
                      <div class="rw-toggle-group w-fit">
                        {(
                          [
                            ['random', '随机的'],
                            ['IP', 'IP'],
                            ['OOP', 'OOP'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            class="rw-toggle-btn"
                            aria-pressed={settings.relPos === val}
                            mix={on('click', () => handle.props.onUpdate({ relPos: val }))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="flex flex-col gap-1.5">
                      <span class="text-[12px] text-text-secondary font-medium">交换位置</span>
                      <div class="rw-toggle-group w-fit">
                        <button
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={!settings.swapPositions}
                          mix={on('click', () => handle.props.onUpdate({ swapPositions: false }))}
                        >
                          Off
                        </button>
                        <button
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.swapPositions}
                          mix={on('click', () => handle.props.onUpdate({ swapPositions: true }))}
                        >
                          On
                        </button>
                      </div>
                    </div>
                  </div>

                  {settings.startSpot === 'custom' ? (
                    <div class="rounded-lg border border-primary-main/30 bg-paper-elevation3 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div class="sm:col-span-2 text-[12px] font-semibold text-primary-main">
                        自定义场景参数（由浏览器 Web Worker CFR 求解）
                      </div>
                      <label class="flex flex-col gap-1 text-[12px]">
                        <span class="text-text-secondary">底池大小 (bb)</span>
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          value={String(settings.customPotBb)}
                          class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                          mix={on('input', (e) => handle.props.onUpdate({ customPotBb: Number(e.currentTarget.value) || 14.5 }))}
                        />
                      </label>
                      <label class="flex flex-col gap-1 text-[12px]">
                        <span class="text-text-secondary">有效筹码 (bb)</span>
                        <input
                          type="number"
                          step="1"
                          min="2"
                          value={String(settings.customStackBb)}
                          class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                          mix={on('input', (e) => handle.props.onUpdate({ customStackBb: Number(e.currentTarget.value) || 85 }))}
                        />
                      </label>
                      <label class="flex flex-col gap-1 text-[12px]">
                        <span class="text-text-secondary">Hero 范围</span>
                        <input
                          type="text"
                          value={settings.customHeroRange}
                          class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                          mix={on('input', (e) => handle.props.onUpdate({ customHeroRange: e.currentTarget.value }))}
                        />
                      </label>
                      <label class="flex flex-col gap-1 text-[12px]">
                        <span class="text-text-secondary">对手范围</span>
                        <input
                          type="text"
                          value={settings.customVillainRange}
                          class="rounded border border-white/15 bg-paper-elevation1 px-2.5 py-1.5"
                          mix={on('input', (e) => handle.props.onUpdate({ customVillainRange: e.currentTarget.value }))}
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* TAB 2: 牌面 (Board) */}
              {activeTab === 'board' ? (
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
                          mix={on('click', () => handle.props.onUpdate({ street: val }))}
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
                        mix={on('click', () => {
                          activeBoardSlot = null
                          handle.props.onUpdate({ specificBoard: ['', '', '', '', ''] })
                        })}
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
                          mix={on('click', () => {
                            activeBoardSlot = activeBoardSlot === idx ? null : idx
                            void handle.update()
                          })}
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
                            mix={on('click', () => {
                              const next = [...settings.specificBoard] as [string, string, string, string, string]
                              next[activeBoardSlot!] = ''
                              activeBoardSlot = null
                              handle.props.onUpdate({ specificBoard: next })
                            })}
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
                                  mix={on('click', () => {
                                    const next = [...settings.specificBoard] as [string, string, string, string, string]
                                    next[activeBoardSlot!] = code
                                    activeBoardSlot = null
                                    handle.props.onUpdate({ specificBoard: next })
                                  })}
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
                            mix={on('click', () => handle.props.onUpdate({ suitClass: o.value }))}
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
                            mix={on('click', () => handle.props.onUpdate({ pairClass: o.value }))}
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
                            mix={on('click', () => handle.props.onUpdate({ connClass: o.value }))}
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
                            mix={on('click', () => handle.props.onUpdate({ subset: o.value }))}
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
                        mix={on('change', (e) => handle.props.onUpdate({ highCard: e.currentTarget.value }))}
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
                        mix={on('change', (e) => handle.props.onUpdate({ midCard: e.currentTarget.value }))}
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
                        mix={on('change', (e) => handle.props.onUpdate({ lowCard: e.currentTarget.value }))}
                      >
                        {BOARD_RANK_OPTIONS.map((r) => (
                          <option key={r} value={r}>{r === 'all' ? '随机的' : r}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ) : null}

              {/* TAB 3: 手牌 (Hands) */}
              {activeTab === 'hands' ? (
                <div class="flex flex-col gap-4 text-[13px]">
                  <div class="flex items-center justify-between flex-wrap gap-2">
                    <div class="rw-toggle-group">
                      {(
                        [
                          ['manual', '手动'],
                          ['hand_type', '手牌类型'],
                          ['close_decisions', '接近的决策'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.handsMode === val}
                          mix={on('click', () => handle.props.onUpdate({ handsMode: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {settings.handsMode === 'manual' ? (
                      <button
                        type="button"
                        class="rw-btn rw-btn-sm rw-btn-outline"
                        mix={on('click', () => handle.props.onUpdate({ manualHands: [] }))}
                      >
                        清除已选 ({settings.manualHands.length || '全部'})
                      </button>
                    ) : null}
                  </div>

                  {/* Frequency Range Slider */}
                  <div class="rounded-lg border border-white/10 bg-paper-elevation3 p-3 flex flex-col gap-2">
                    <div class="flex items-center justify-between text-[12px]">
                      <span class="text-text-secondary">频率范围筛选</span>
                      <strong class="text-primary-main">从 {settings.freqMin}% 到 {settings.freqMax}%</strong>
                    </div>
                    <div class="grid grid-cols-2 gap-3 text-[12px]">
                      <label class="flex flex-col gap-1">
                        <span class="text-text-secondary">最小频率 ({settings.freqMin}%)</span>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="25"
                          value={String(settings.freqMin)}
                          mix={on('input', (e) => handle.props.onUpdate({ freqMin: Number(e.currentTarget.value) as any }))}
                        />
                      </label>
                      <label class="flex flex-col gap-1">
                        <span class="text-text-secondary">最大频率 ({settings.freqMax}%)</span>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="25"
                          value={String(settings.freqMax)}
                          mix={on('input', (e) => handle.props.onUpdate({ freqMax: Number(e.currentTarget.value) as any }))}
                        />
                      </label>
                    </div>
                  </div>

                  {settings.handsMode === 'manual' ? (
                    <div class="grid grid-cols-13 gap-0.5 max-w-[520px]" role="group" aria-label="13x13 手牌过滤矩阵">
                      {grid.map((hc) => {
                        const active = settings.manualHands.includes(hc)
                        return (
                          <button
                            key={hc}
                            type="button"
                            aria-pressed={active}
                            class="h-7 rounded-[3px] text-[10px] font-semibold flex items-center justify-center border border-white/5"
                            style={{
                              background: active ? 'var(--clr-hero)' : 'var(--palette-paper-elevation4)',
                              color: active ? '#fff' : 'var(--palette-text-secondary)',
                            }}
                            mix={on('click', () => toggleManualHand(hc, settings))}
                          >
                            {hc}
                          </button>
                        )
                      })}
                    </div>
                  ) : settings.handsMode === 'hand_type' ? (
                    <div class="flex flex-wrap gap-2">
                      {(
                        [
                          ['all', '全部手牌'],
                          ['pairs', '口袋对子'],
                          ['suited_aces', '同花 Ax'],
                          ['suited_broadway', '同花大牌'],
                          ['suited_connectors', '同花连张'],
                          ['offsuit_broadway', '非同花大牌'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-filter-pill"
                          aria-pressed={settings.handType === val}
                          style={settings.handType === val ? { borderColor: 'var(--palette-primary-main)', color: 'var(--palette-primary-main)' } : undefined}
                          mix={on('click', () => handle.props.onUpdate({ handType: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div class="rounded-lg border border-primary-main/25 bg-paper-elevation3 p-4 text-[12px] text-text-secondary">
                      <strong class="text-primary-main block mb-1">接近的决策模式已启用</strong>
                      系统将优先抽取 GTO 最优与次优行动 EV 差值 ≤ 0.45 bb 的边缘手牌，集中训练高难度决策点。
                    </div>
                  )}
                </div>
              ) : null}

              {/* TAB 4: 模式 (Modes) */}
              {activeTab === 'modes' ? (
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12px]">
                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">牌桌数量</span>
                    <div class="rw-toggle-group w-fit">
                      {([1, 2, 3, 4] as const).map((n) => (
                        <button
                          key={n}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.tablesCount === n}
                          mix={on('click', () => handle.props.onUpdate({ tablesCount: n }))}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">游戏模式</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['full_hand', '整手牌'],
                          ['street', '街'],
                          ['spot', '场景'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.gameMode === val}
                          mix={on('click', () => handle.props.onUpdate({ gameMode: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">难度</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['standard', '标准'],
                          ['simple', '简单'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.difficulty === val}
                          mix={on('click', () => handle.props.onUpdate({ difficulty: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">输入模式</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['actions', '行动'],
                          ['frequency', '频率'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.inputMode === val}
                          mix={on('click', () => handle.props.onUpdate({ inputMode: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">过后显示结果</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['off', 'Off'],
                          ['mistakes', '错误'],
                          ['actions', '行动'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.showResultAfter === val}
                          mix={on('click', () => handle.props.onUpdate({ showResultAfter: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">游戏速度</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['normal', '正常'],
                          ['fast', '快速'],
                          ['instant', '极速'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.gameSpeed === val}
                          mix={on('click', () => handle.props.onUpdate({ gameSpeed: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">自动下一手牌</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['off', 'Off'],
                          ['3s', '3s'],
                          ['instant', '即时'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.autoNextHand === val}
                          mix={on('click', () => handle.props.onUpdate({ autoNextHand: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">RNG模式</span>
                    <div class="rw-toggle-group w-fit">
                      {(
                        [
                          ['off', 'Off'],
                          ['low', '低随机数'],
                          ['large', '大的随机数'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.rngMode === val}
                          mix={on('click', () => handle.props.onUpdate({ rngMode: val }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">学习模式</span>
                    <div class="rw-toggle-group w-fit">
                      <button
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={!settings.learningMode}
                        mix={on('click', () => handle.props.onUpdate({ learningMode: false }))}
                      >
                        Off
                      </button>
                      <button
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={settings.learningMode}
                        mix={on('click', () => handle.props.onUpdate({ learningMode: true }))}
                      >
                        On
                      </button>
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5">
                    <span class="text-text-secondary font-medium">时间银行</span>
                    <div class="rw-toggle-group w-fit">
                      {(['off', '7s', '15s', '25s'] as const).map((val) => (
                        <button
                          key={val}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.timeBank === val}
                          mix={on('click', () => handle.props.onUpdate({ timeBank: val }))}
                        >
                          {val === 'off' ? 'Off' : val}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="flex flex-col gap-1.5 sm:col-span-2">
                    <span class="text-text-secondary font-medium">Session 手数</span>
                    <div class="rw-toggle-group flex-wrap w-fit">
                      {([0, 20, 50, 100, 200, 420] as const).map((n) => (
                        <button
                          key={n}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={settings.sessionHandsLimit === n}
                          mix={on('click', () => handle.props.onUpdate({ sessionHandsLimit: n }))}
                        >
                          {n === 0 ? 'Off' : n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* TAB 5: 显示 (Display - 13 toggles) */}
              {activeTab === 'display' ? (
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12px]">
                  {DISPLAY_TOGGLE_DEFS.map((item) => {
                    const checked = settings[item.key]
                    return (
                      <label
                        key={item.key}
                        class="rw-surface-2 p-3 flex items-center justify-between gap-3 cursor-pointer hover:border-white/20"
                      >
                        <div>
                          <div class="font-semibold text-text-primary">{item.label}</div>
                          <div class="text-[11px] text-text-secondary mt-0.5">{item.desc}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={item.label}
                          class="w-4 h-4 accent-[#82ded1]"
                          mix={on('change', (e) => {
                            handle.props.onUpdate({ [item.key]: e.currentTarget.checked } as Partial<TrainerSettings>)
                          })}
                        />
                      </label>
                    )
                  })}
                </div>
              ) : null}
            </div>
          </div>

          {/* Modal Footer */}
          <div class="flex items-center justify-between px-5 py-3 border-t border-white/10 bg-paper-elevation1 shrink-0">
            <button
              type="button"
              class="rw-btn rw-btn-md rw-btn-outline"
              mix={on('click', () => handle.props.onReset())}
            >
              恢复默认 ({DEFAULT_TRAINER_SETTINGS.tablesCount} 桌)
            </button>
            <div class="flex items-center gap-2">
              <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => handle.props.onClose())}>
                取消
              </button>
              <button
                type="button"
                class="rw-btn rw-btn-md rw-btn-primary"
                mix={on('click', () => handle.props.onApplyAndStart())}
              >
                应用并开始训练
              </button>
            </div>
          </div>
        </div>
      </dialog>
    )
  }
}
