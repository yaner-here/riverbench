import { on, type Handle } from 'remix/component'
import { cards, parseRange } from '../../data/public/poker.js'
import { RANGE_STRATEGY_PRESETS } from '../../data/public/range-strategy-presets.ts'
import { strategyRangeActions, strategyRangeText, type RangeStrategyAction, type RangeStrategyRecord } from '../../data/public/range-strategies.ts'
import { routes } from '../../routes.ts'
import { getUiLocale } from './locale-scope.tsx'
import { listRangeStrategies } from './range-strategies-api.ts'
import { RangeStrategyCard, watchRangeStrategyPalette } from './range-strategy-card.tsx'

type ImportStatus = 'board' | 'blocked' | 'imported'
type ImportStrategy = Pick<RangeStrategyRecord, 'id' | 'name' | 'depth' | 'grid'> & { preset?: boolean }

const actionLabels: Record<RangeStrategyAction, readonly [string, string]> = {
  continue: ['非弃牌范围', 'Non-fold range'],
  raise: ['下注 / 加注范围', 'Bet / raise range'],
  call: ['跟注范围', 'Call range'],
  check: ['过牌范围', 'Check range'],
}

const selectClass = 'h-8 w-full min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary'

export function RangeStrategyImport(handle: Handle<{
  testIdPrefix: 'study' | 'trainer'
  board: string
  targets: readonly string[]
  preferredTarget?: string
  targetLabel?: (target: string) => string
  onImport: (target: string, range: string) => void
  onPreview?: (selection?: { label: string; range: string }) => void
}>) {
  let strategies: RangeStrategyRecord[] = []
  let loadState: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  let selectedId = ''
  let selectedAction: RangeStrategyAction = 'continue'
  let target = ''
  let lastPreferredTarget: string | undefined
  let status: ImportStatus | undefined
  let importedTarget = ''
  let expanded = false
  const readPalette = watchRangeStrategyPalette(handle)
  const presets = (): ImportStrategy[] => RANGE_STRATEGY_PRESETS.map(({ id, name, depth, grid }) => ({
    id: `preset:${id}`, name: name[getUiLocale(handle)], depth, grid, preset: true,
  }))

  const publishPreview = () => {
    const strategy = [...presets(), ...strategies].find(({ id }) => id === selectedId)
    const range = strategy ? strategyRangeText(strategy.grid, selectedAction) : ''
    const action = actionLabels[selectedAction][getUiLocale(handle) === 'zh' ? 0 : 1]
    handle.props.onPreview?.(strategy && range ? { label: `${strategy.name} · ${action}`, range } : undefined)
  }

  const loadStrategies = async () => {
    if (loadState === 'loading') return
    loadState = 'loading'
    void handle.update()
    try {
      const { results } = await listRangeStrategies(handle.signal)
      if (handle.signal.aborted) return
      strategies = results
      const selected = [...presets(), ...results].find(({ id }) => id === selectedId)
      if (!selected) selectedId = ''
      if (!selected || !strategyRangeActions(selected.grid).includes(selectedAction)) selectedAction = 'continue'
      loadState = 'ready'
      if (expanded) publishPreview()
    } catch {
      if (handle.signal.aborted) return
      loadState = 'error'
    }
    void handle.update()
  }

  const applyStrategy = (strategy: ImportStrategy, selectedTarget: string) => {
    const range = strategyRangeText(strategy.grid, selectedAction)
    try {
      if (!range || !parseRange(range, cards(handle.props.board)).length) status = 'blocked'
      else {
        status = 'imported'
        importedTarget = selectedTarget
        handle.props.onImport(selectedTarget, range)
      }
    } catch {
      status = 'board'
    }
    void handle.update()
  }

  return () => {
    const zh = getUiLocale(handle) === 'zh'
    const text = (cn: string, en: string) => zh ? cn : en
    const palette = readPalette()
    const systemPresets = presets()
    const selected = [...systemPresets, ...strategies].find(({ id }) => id === selectedId)
    const actions = selected ? strategyRangeActions(selected.grid) : []
    const { targets, preferredTarget, testIdPrefix, targetLabel = (seat: string) => seat } = handle.props
    if (preferredTarget !== lastPreferredTarget) {
      lastPreferredTarget = preferredTarget
      if (target !== preferredTarget) status = undefined
      target = preferredTarget ?? ''
    }
    const selectedTarget = targets.includes(target) ? target : targets[0]
    const statusText = {
      board: text('请先输入有效的公共牌。', 'Enter a valid board first.'),
      blocked: text('当前行动没有未被公共牌阻断的组合。', 'No combos for this action remain on the current board.'),
      imported: text(`已应用至${targetLabel(importedTarget)}。`, `Applied to ${targetLabel(importedTarget)}.`),
    }
    const renderCards = (items: readonly ImportStrategy[], label: string) => (
      <div class="min-w-0">
        <span class="text-text-secondary">{label}</span>
        <div class="rw-range-library-cards rw-range-import-cards" role="group" aria-label={label}>
          {items.map(({ id, name, depth, grid, preset }) => (
            <RangeStrategyCard key={id} name={name} depth={depth} grid={grid} palette={palette}
              testId={`${testIdPrefix}-range-${preset ? 'preset' : 'strategy'}`} strategyId={id} selected={selectedId === id}
              onLoad={() => {
                if (selectedId === id) return
                selectedId = id
                selectedAction = 'continue'
                status = undefined
                publishPreview()
                void handle.update()
              }}
            />
          ))}
        </div>
      </div>
    )

    return (
      <details
        class="min-w-0 rounded-md border border-white/10 bg-paper-elevation2"
        data-tst={`${testIdPrefix}-saved-range-import`}
        mix={on('toggle', ({ currentTarget }) => {
          expanded = currentTarget.open
          if (expanded) {
            publishPreview()
            void loadStrategies()
          } else handle.props.onPreview?.()
          void handle.update()
        })}
      >
        <summary class="cursor-pointer p-2 text-text-primary">
          {text('从范围库导入', 'Import from range library')}
        </summary>
        {expanded && <div class="grid min-w-0 gap-2 px-2 pb-2">
          {renderCards(systemPresets, text('系统预设 · 六人桌现金局', 'System presets · 6-max cash'))}
          {loadState === 'error' ? (
            <div class="grid gap-2" role="status">
              <span>{text('未能加载策略库。', 'Could not load saved strategies.')}</span>
              <button type="button" class="rw-btn rw-btn-sm rw-btn-outline justify-self-start" mix={on('click', loadStrategies)}>
                {text('重试', 'Retry')}
              </button>
            </div>
          ) : loadState === 'idle' ? null : loadState === 'loading' ? (
            <span role="status" class="text-text-secondary">{text('正在加载…', 'Loading…')}</span>
          ) : !strategies.length ? (
            <a class="text-primary-main underline" href={routes.practice.section.href({ section: 'range' })}>
              {text('到范围构建器保存策略', 'Save a strategy in the Range Builder')}
            </a>
          ) : renderCards(strategies, text('我的策略', 'My strategies'))}
          {selected ? (
            <>
              <label class="flex min-w-0 flex-col gap-1">
                <span class="text-text-secondary">{text('按行动频率加权', 'Weight by action frequency')}</span>
                <select
                  class={selectClass}
                  data-tst={`${testIdPrefix}-range-action`}
                  value={actions.length ? selectedAction : ''}
                  disabled={!actions.length}
                  mix={on('change', ({ currentTarget }) => {
                    const picked = actions.find((action) => action === currentTarget.value)
                    if (!picked) return
                    selectedAction = picked
                    status = undefined
                    publishPreview()
                    void handle.update()
                  })}
                >
                  {actions.length ? actions.map((action) =>
                    <option key={action} value={action}>{text(...actionLabels[action])}</option>
                  ) : <option value="">{text('策略没有可导入的行动', 'No importable actions')}</option>}
                </select>
              </label>
              <label class="flex min-w-0 flex-col gap-1">
                <span class="text-text-secondary">{text('应用到', 'Apply to')}</span>
                <select
                  class={selectClass}
                  data-tst={`${testIdPrefix}-range-side`}
                  value={selectedTarget}
                  disabled={!selectedTarget}
                  mix={on('change', ({ currentTarget }) => {
                    target = currentTarget.value
                    status = undefined
                    void handle.update()
                  })}
                >
                  {targets.map((seat) => <option key={seat} value={seat}>{targetLabel(seat)}</option>)}
                </select>
              </label>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline justify-self-start"
                data-tst={`${testIdPrefix}-range-apply`}
                disabled={!selectedTarget || !actions.includes(selectedAction)}
                mix={on('click', () => {
                  if (selectedTarget) applyStrategy(selected, selectedTarget)
                })}
              >
                {text('应用范围', 'Apply range')}
              </button>
            </>
          ) : null}
          {status ? (
            <span role="status" data-tst={`${testIdPrefix}-range-import-status`} class={status === 'imported' ? 'text-primary-main' : 'text-error-light'}>
              {statusText[status]}
            </span>
          ) : null}
        </div>}
      </details>
    )
  }
}
