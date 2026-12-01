import { on, type Handle } from 'remix/component'
import { RANGE_STRATEGY_PRESETS } from '../../../data/public/range-strategy-presets.ts'
import type { RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { practiceCopy } from './practice-copy.ts'

type RangeStrategyLibraryProps = {
  strategies: RangeStrategyRecord[]
  listState: 'loading' | 'ready' | 'error'
  selectedId: string
  editing: boolean
  name: string
  saving: boolean
  status: string
  onRetry: () => Promise<void>
  onSelect: (id: string) => void
  onLoad: () => void
  onNew: () => void
  onNameChange: (value: string) => void
  onPreset: (id: string) => void
  onSave: () => Promise<void>
}

const inputClass = 'h-8 w-full min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary'

export function RangeStrategyLibrary(handle: Handle<RangeStrategyLibraryProps>) {
  return () => {
    const { text } = practiceCopy(handle)
    const {
      strategies, listState, selectedId, editing, name, saving, status,
      onRetry, onSelect, onLoad, onNew, onNameChange, onPreset, onSave,
    } = handle.props
    const placeholder = listState === 'loading' ? text('正在加载…', 'Loading…')
      : strategies.length ? text('请选择策略', 'Choose a strategy')
        : text('暂无已保存策略', 'No saved strategies yet')

    return (
      <section
        aria-labelledby="range-strategy-heading"
        data-tst="range-strategy-library"
        class="rw-surface flex min-w-0 flex-col gap-3 rounded-xl p-3.5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="range-strategy-heading" class="text-[14px] font-semibold text-text-primary">
            {text('策略库', 'Strategy library')}
          </h2>
          <button
            type="button"
            class="rw-btn rw-btn-sm rw-btn-outline"
            data-tst="range-strategy-new"
            disabled={saving}
            mix={on('click', onNew)}
          >
            {text('新建策略', 'New strategy')}
          </button>
        </div>
        <div class="grid min-w-0 gap-3 md:grid-cols-2">
          <div class="flex min-w-0 items-end gap-2">
            <label class="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-text-secondary">
              <span>{text('已保存策略', 'Saved strategies')}</span>
              <select
                data-tst="range-strategy-select"
                class={inputClass}
                value={selectedId}
                disabled={saving || !strategies.length}
                mix={on('change', ({ currentTarget }) => onSelect(currentTarget.value))}
              >
                <option value="">{placeholder}</option>
                {strategies.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <button
              type="button"
              class="rw-btn rw-btn-sm rw-btn-outline"
              data-tst="range-strategy-load"
              disabled={!selectedId || saving}
              mix={on('click', onLoad)}
            >
              {text('载入策略', 'Load strategy')}
            </button>
          </div>
          <form class="flex min-w-0 items-end gap-2" mix={on('submit', (event) => {
            event.preventDefault()
            void onSave()
          })}>
            <label class="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-text-secondary">
              <span>{text('策略名称', 'Strategy name')}</span>
              <input
                type="text"
                class={inputClass}
                value={name}
                maxLength={120}
                required
                disabled={saving}
                data-tst="range-strategy-name"
                mix={on('input', ({ currentTarget }) => onNameChange(currentTarget.value))}
              />
            </label>
            <button
              type="submit"
              class="rw-btn rw-btn-sm rw-btn-primary"
              data-tst="range-strategy-save"
              disabled={saving || listState === 'loading' || !name.trim()}
            >
              {saving ? text('正在保存…', 'Saving…')
                : editing ? text('保存修改', 'Save changes') : text('保存策略', 'Save strategy')}
            </button>
          </form>
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-2 text-[12px]">
          <span class="text-text-secondary">{text('参考模板（载入为副本）', 'Reference templates (load a copy)')}</span>
          {RANGE_STRATEGY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              class="rw-filter-pill text-[11px]"
              data-tst={`range-strategy-preset-${preset.id}`}
              disabled={saving}
              mix={on('click', () => onPreset(preset.id))}
            >
              {text(preset.name.zh, preset.name.en)}
            </button>
          ))}
        </div>
        {listState === 'error' ? (
          <div class="flex flex-wrap items-center gap-2 text-[12px]" role="status">
            <span>{text('未能加载策略库。', 'Could not load the strategy library.')}</span>
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" disabled={saving} mix={on('click', onRetry)}>
              {text('重试', 'Retry')}
            </button>
          </div>
        ) : null}
        {status ? <div class="text-[12px] break-words" role="status" data-tst="range-strategy-status">{status}</div> : null}
      </section>
    )
  }
}
