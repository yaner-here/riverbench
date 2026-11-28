import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { type AppearancePrefs, type TextShadowStyle } from '../../../ui/public/appearance-engine.ts'

type AppearanceTableThemeProps = {
  appearance: AppearancePrefs
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
}

export function AppearanceTableTheme(handle: Handle<AppearanceTableThemeProps>) {
  return () => {
    const { appearance, updateAppearance } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5">
        <h2 class="text-[15px] font-semibold text-text-primary">文字与背景 · Text & Backgrounds</h2>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong class="text-[13px] text-text-primary">矩阵文字阴影 (Text Shadows)</strong>
            <p class="text-[11px] text-text-secondary">调整 169 格矩阵与标签文字的抗锯齿阴影效果。</p>
          </div>
          <div class="rw-toggle-group">
            {(
              [
                ['none', 'None'],
                ['drop', 'Drop'],
                ['raised', 'Raised'],
                ['outlined', 'Outlined'],
              ] as Array<[TextShadowStyle, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                class="rw-toggle-btn"
                data-tst={`text-shadow-${id}`}
                aria-pressed={appearance.textShadow === id}
                mix={on('click', () => updateAppearance({ textShadow: id }, `已设置文字阴影为 ${label}。`))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label class="flex cursor-pointer items-center justify-between border-t border-white/[0.06] pt-3" for="appearance-show-matrix-numbers">
          <div>
            <strong class="text-[13px] text-text-primary">在矩阵格子内显示数字 (Show Matrix Numbers)</strong>
            <div class="text-[11px] text-text-secondary">切换是否在 13×13 矩阵单元格右下角显示频率/EV 数值</div>
          </div>
          <input
            id="appearance-show-matrix-numbers"
            name="showMatrixNumbers"
            type="checkbox"
            checked={appearance.showMatrixNumbers}
            data-tst="toggle-show-numbers"
            mix={on('change', (e) =>
              updateAppearance({ showMatrixNumbers: e.currentTarget.checked }, '已更新矩阵数值显示。'),
            )}
          />
        </label>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <div>
            <strong class="text-[13px] text-text-primary">界面明暗主题 (Surface Theme)</strong>
            <div class="text-[11px] text-text-secondary">切换深色暗黑或亮色对比背景</div>
          </div>
          <div class="rw-toggle-group">
            {(['dark', 'light'] as const).map((th) => (
              <button
                key={th}
                type="button"
                class="rw-toggle-btn"
                aria-pressed={appearance.theme === th}
                mix={on('click', () => updateAppearance({ theme: th }, `已切换为 ${th} 表面主题。`))}
              >
                {th === 'dark' ? 'Dark (深色)' : 'Light (浅色)'}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
}

type AppearancePreferredSeatProps = {
  updateAppearance: (patch: Partial<AppearancePrefs>, message?: string) => void
  activeTableSize: number
  seatCount: number
  chosenSeat: number
  appearance: AppearancePrefs
  onActiveTableSizeClick: (size: number) => void
}

export function AppearancePreferredSeat(handle: Handle<AppearancePreferredSeatProps>) {
  return () => {
    const {
      updateAppearance,
      activeTableSize,
      seatCount,
      chosenSeat,
      appearance,
      onActiveTableSizeClick,
    } = handle.props

    return (
      <div class="rw-surface flex flex-col gap-4 p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-[15px] font-semibold text-text-primary">偏好座位 · Preferred Seat (2–10 Max)</h2>
            <p class="text-[12px] text-text-secondary">
              为不同人数牌桌设置 Hero 固定视角位置，训练器与牌谱回放会自动旋转牌桌。
            </p>
          </div>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            data-tst="appearance-hero-seats-reset"
            mix={on('click', () =>
              updateAppearance(
                { preferredSeat: { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0 } },
                '已重置所有人数牌桌的默认座位。',
              ),
            )}
          >
            重置所有座位
          </button>
        </div>

        {/* Table Size Pills 2..10 */}
        <div class="flex flex-wrap gap-1.5">
          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((size) => (
            <button
              key={size}
              type="button"
              data-tst={`appearance-seat-table-${size}`}
              class={
                'h-8 rounded-sm border px-3 text-[12px] font-semibold transition ' +
                (activeTableSize === size
                  ? 'border-primary-main bg-primary-main/15 text-primary-main'
                  : 'border-white/10 bg-paper-elevation3 text-text-secondary hover:text-text-primary')
              }
              mix={on('click', () => onActiveTableSizeClick(size))}
            >
              {size}-Max
            </button>
          ))}
        </div>

        {/* Interactive Table Seat Ring */}
        <div class="rw-surface-2 flex flex-col items-center gap-4 p-5">
          <div class="flex h-36 w-full max-w-md flex-col items-center justify-center rounded-full border-4 border-paper-elevation6 bg-[#132520] shadow-inner">
            <span class="text-[12px] font-semibold text-primary-main">{seatCount}-Max 牌桌</span>
            <span class="text-[11px] text-text-secondary">当前 Hero 偏好座位：Seat {chosenSeat + 1}</span>
          </div>
          <div class="flex flex-wrap justify-center gap-2">
            {Array.from({ length: seatCount }, (_, idx) => (
              <button
                key={idx}
                type="button"
                aria-pressed={chosenSeat === idx}
                class={
                  'rounded-sm border px-3 py-1.5 text-[12px] font-semibold transition ' +
                  (chosenSeat === idx
                    ? 'border-primary-main bg-primary-main text-button-primary-contrastText'
                    : 'border-white/15 bg-paper-elevation4 text-text-primary hover:border-primary-main/50')
                }
                mix={on('click', () => {
                  const nextSeats = { ...appearance.preferredSeat, [seatCount]: idx }
                  updateAppearance({ preferredSeat: nextSeats }, `已设置 ${seatCount}-Max 偏好座位为 Seat ${idx + 1}。`)
                })}
              >
                Seat {idx + 1} {chosenSeat === idx ? '(Hero)' : ''}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
}
