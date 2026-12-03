import { on, type Handle } from 'remix/component'
import { RANGE_STRATEGY_PRESETS, RANGE_STRATEGY_PRESET_SOURCES } from '../../../../data/public/range-strategy-presets.ts'
import type { RangeStrategyRecord } from '../../../../data/public/range-strategies.ts'
import { practiceCopy } from '../copy.ts'
import { RangeStrategyCard, watchRangeStrategyPalette } from '../../../../ui/public/ranges/range-strategy-card.tsx'

type RangeStrategyLibraryProps = {
  strategies: RangeStrategyRecord[]
  listState: 'loading' | 'ready' | 'error'
  selectedId: string
  editing: boolean
  name: string
  saving: boolean
  status: string
  onRetry: () => Promise<void>
  onLoad: (id: string) => void
  onNew: () => void
  onNameChange: (value: string) => void
  onPreset: (id: string) => void
  onSave: () => Promise<void>
}

const inputClass = 'h-8 w-full min-w-0 rounded-md border border-white/15 bg-paper-elevation3 px-2.5 text-[12px] text-text-primary'

export function RangeStrategyLibrary(handle: Handle<RangeStrategyLibraryProps>) {
  const readPalette = watchRangeStrategyPalette(handle)

  return () => {
    const { text } = practiceCopy(handle)
    const palette = readPalette()
    const {
      strategies, listState, selectedId, editing, name, saving, status,
      onRetry, onLoad, onNew, onNameChange, onPreset, onSave,
    } = handle.props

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
        <div class="rw-range-library-collections">
          <section class="min-w-0" aria-labelledby="range-strategy-saved">
            <h3 id="range-strategy-saved" class="text-[12px] font-medium text-text-secondary">
              {text('已保存策略', 'Saved strategies')}
            </h3>
            {strategies.length ? (
              <div class="rw-range-library-cards">
                {strategies.map((strategy) => (
                  <RangeStrategyCard
                    key={strategy.id}
                    name={strategy.name}
                    depth={strategy.depth}
                    grid={strategy.grid}
                    palette={palette}
                    disabled={saving}
                    testId="range-strategy-load"
                    strategyId={strategy.id}
                    selected={strategy.id === selectedId}
                    onLoad={() => onLoad(strategy.id)}
                  />
                ))}
              </div>
            ) : listState !== 'error' ? (
              <p class="rw-range-library-empty text-[12px] text-text-secondary">
                {listState === 'loading' ? text('正在加载…', 'Loading…') : text('暂无已保存策略', 'No saved strategies yet')}
              </p>
            ) : null}
            {listState === 'error' ? (
              <div class="flex flex-wrap items-center gap-2 text-[12px]" role="status">
                <span>{text('未能加载策略库。', 'Could not load the strategy library.')}</span>
                <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" disabled={saving} mix={on('click', onRetry)}>
                  {text('重试', 'Retry')}
                </button>
              </div>
            ) : null}
          </section>
          <section class="min-w-0" aria-labelledby="range-strategy-templates">
            <div class="flex flex-wrap items-baseline justify-between gap-x-2">
              <h3 id="range-strategy-templates" class="text-[12px] font-medium text-text-secondary">
                {text('参考模板（载入为副本）', 'Reference templates (load a copy)')}
              </h3>
              <div class="flex flex-wrap gap-x-2">
                {RANGE_STRATEGY_PRESET_SOURCES.map(({ name, url }) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" class="text-[11px] text-text-secondary underline">{name}</a>
                ))}
              </div>
            </div>
            <div class="rw-range-library-cards">
              {RANGE_STRATEGY_PRESETS.map((preset) => (
                <RangeStrategyCard
                  key={preset.id}
                  name={text(preset.name.zh, preset.name.en)}
                  depth={preset.depth}
                  grid={preset.grid}
                  palette={palette}
                  disabled={saving}
                  testId={`range-strategy-preset-${preset.id}`}
                  onLoad={() => onPreset(preset.id)}
                />
              ))}
            </div>
          </section>
        </div>
        <div class="rw-range-library-editor">
          <form class="rw-range-library-save" mix={on('submit', (event) => {
            event.preventDefault()
            void onSave()
          })}>
            <label class="flex min-w-0 flex-col gap-1 text-[12px] text-text-secondary">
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
          {status ? <div class="text-[12px] break-words" role="status" data-tst="range-strategy-status">{status}</div> : null}
        </div>
      </section>
    )
  }
}
