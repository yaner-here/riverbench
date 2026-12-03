import { on, type Handle } from 'remix/component'
import { cards, parseRange } from '../../../data/public/poker.js'
import { RANGE_STRATEGY_PRESETS, RANGE_STRATEGY_PRESET_SOURCES } from '../../../data/public/range-strategy-presets.ts'
import { strategyRangeActions, strategyRangeText, type RangeStrategyAction, type RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { routes } from '../../../routes.ts'
import { getUiLocale } from '../i18n/locale-scope.tsx'
import { listRangeStrategies } from './range-strategies-api.ts'
import { RangeStrategyCard, watchRangeStrategyPalette } from './range-strategy-card.tsx'

type ImportStatus = 'board' | 'blocked' | 'empty' | 'imported'
type ImportStrategy = Pick<RangeStrategyRecord, 'id' | 'name' | 'depth' | 'grid'> & {
  preset?: boolean
  defaultImportAction?: RangeStrategyAction
  raiseAction?: '3-bet' | '4-bet'
}
export type RangeStrategySelection = { id: string; action: RangeStrategyAction; label: string; range: string }

const actionLabels: Record<RangeStrategyAction, readonly [string, string]> = {
  continue: ['非弃牌范围', 'Non-fold range'],
  raise: ['下注 / 加注范围', 'Bet / raise range'],
  call: ['跟注范围', 'Call range'],
  check: ['过牌范围', 'Check range'],
}

const selectClass = 'h-8 w-full min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary'

type RangeStrategyImportProps = {
  testIdPrefix: 'study'
  selection?: RangeStrategySelection
  preferredAction?: { presetId: string; action: RangeStrategyAction }
  onSelect: (selection: RangeStrategySelection) => void
} | {
  testIdPrefix: 'trainer'
  board: string
  targets: readonly string[]
  targetLabel?: (target: string) => string
  onImport: (target: string, range: string) => void
}

export function RangeStrategyImport(handle: Handle<RangeStrategyImportProps>) {
  let strategies: RangeStrategyRecord[] = []
  let loadState: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  let selectedId = ''
  let selectedAction: RangeStrategyAction = 'continue'
  let target = ''
  let status: ImportStatus | undefined
  let importedTarget = ''
  let expanded = false
  const readPalette = watchRangeStrategyPalette(handle)
  const presets = (): ImportStrategy[] => RANGE_STRATEGY_PRESETS.map(({ id, name, depth, grid, defaultImportAction, raiseAction }) => ({
    id: `preset:${id}`, name: name[getUiLocale(handle)], depth, grid, preset: true, defaultImportAction, raiseAction,
  }))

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
    } catch {
      if (handle.signal.aborted) return
      loadState = 'error'
    }
    void handle.update()
  }

  handle.queueTask((signal) => {
    if (!signal.aborted && handle.props.testIdPrefix === 'study') void loadStrategies()
  })

  const applyStrategy = (strategy: ImportStrategy, selectedTarget: string) => {
    const props = handle.props
    if (props.testIdPrefix !== 'trainer') return
    const range = strategyRangeText(strategy.grid, selectedAction)
    try {
      if (!range || !parseRange(range, cards(props.board)).length) status = 'blocked'
      else {
        status = 'imported'
        importedTarget = selectedTarget
        props.onImport(selectedTarget, range)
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
    const props = handle.props
    const study = props.testIdPrefix === 'study'
    const activeId = study ? props.selection?.id : selectedId
    const activeAction = study ? props.selection?.action : selectedAction
    const preferredAction = study ? props.preferredAction : undefined
    const selected = [...systemPresets, ...strategies].find(({ id }) => id === activeId)
    const actions = selected ? strategyRangeActions(selected.grid) : []
    const { testIdPrefix } = props
    const targets = study ? [] : props.targets
    const targetLabel = (!study && props.targetLabel) || ((seat: string) => seat)
    const actionLabel = (strategy: ImportStrategy, action: RangeStrategyAction) =>
      action === 'raise' && strategy.raiseAction
        ? text(`${strategy.raiseAction} 范围`, `${strategy.raiseAction} range`)
        : text(...actionLabels[action])
    const choose = (strategy: ImportStrategy, action: RangeStrategyAction) => {
      status = undefined
      if (study) {
        const range = strategyRangeText(strategy.grid, action)
        if (range) props.onSelect({ id: strategy.id, action, label: `${strategy.name} · ${actionLabel(strategy, action)}`, range })
        else status = 'empty'
      } else {
        selectedId = strategy.id
        selectedAction = action
      }
      void handle.update()
    }
    const loadStrategy = (strategy: ImportStrategy) => {
      const previousAction = activeId === strategy.id ? activeAction : undefined
      const suggestedAction = preferredAction && strategy.id === `preset:${preferredAction.presetId}` ? preferredAction.action : undefined
      choose(strategy, previousAction ?? suggestedAction ?? strategy.defaultImportAction ?? 'continue')
    }
    const selectedTarget = targets.includes(target) ? target : targets[0]
    const statusText = {
      board: text('请先输入有效的公共牌。', 'Enter a valid board first.'),
      blocked: text('当前行动没有未被公共牌阻断的组合。', 'No combos for this action remain on the current board.'),
      empty: text('此策略没有可导入的组合。', 'This strategy has no combos to import.'),
      imported: text(`已应用至${targetLabel(importedTarget)}。`, `Applied to ${targetLabel(importedTarget)}.`),
    }
    const renderCards = (items: readonly ImportStrategy[], label: string, sources: typeof RANGE_STRATEGY_PRESET_SOURCES = []) => (
      <div class="min-w-0">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2">
          <span class="text-text-secondary">{label}</span>
          {sources.map(({ name, url }) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" class="text-[11px] text-text-secondary underline">{name}</a>
          ))}
        </div>
        <div class="rw-range-library-cards rw-range-import-cards" role="group" aria-label={label}>
          {items.map((strategy) => (
            <RangeStrategyCard key={strategy.id} name={strategy.name} depth={strategy.depth} grid={strategy.grid} palette={palette}
              testId={`${testIdPrefix}-range-${strategy.preset ? 'preset' : 'strategy'}`} strategyId={strategy.id} selected={activeId === strategy.id}
              onLoad={() => loadStrategy(strategy)}
            />
          ))}
        </div>
      </div>
    )

    const content = () => (
        <div class={study ? 'grid min-w-0 gap-2' : 'grid min-w-0 gap-2 px-2 pb-2'}>
          {renderCards(systemPresets, text('系统预设 · 六人桌 100BB 现金局', 'System presets · 6-max 100 BB cash'), RANGE_STRATEGY_PRESET_SOURCES)}
          {loadState === 'error' ? (
            <div class="grid gap-2" role="status">
              <span>{text('未能加载策略库。', 'Could not load saved strategies.')}</span>
              <button type="button" class="rw-btn rw-btn-sm rw-btn-outline justify-self-start" mix={on('click', loadStrategies)}>
                {text('重试', 'Retry')}
              </button>
            </div>
          ) : loadState === 'idle' ? null : loadState === 'loading' ? (
            <span role="status" class="text-text-secondary">{text('正在加载…', 'Loading…')}</span>
          ) : !strategies.length ? study ? (
            <p class="text-text-secondary">{text('我的策略为空', 'No saved strategies')}</p>
          ) : (
            <a class="text-primary-main underline" href={routes.practice.section.href({ section: 'range' })}>
              {text('到范围构建器保存策略', 'Save a strategy in the Range Builder')}
            </a>
          ) : renderCards(strategies, text('我的策略', 'My strategies'))}
          {selected && study ? (
            <div class="flex flex-wrap gap-1" role="group" aria-label={text('按行动频率加权', 'Weight by action frequency')}>
              {actions.map((action) => (
                <button key={action} type="button" class="rw-toggle-btn" aria-pressed={activeAction === action}
                  data-tst={`study-range-action-${action}`} mix={on('click', () => choose(selected, action))}>
                  {actionLabel(selected, action)}
                </button>
              ))}
            </div>
          ) : selected ? (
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
                    choose(selected, picked)
                  })}
                >
                  {actions.length ? actions.map((action) =>
                    <option key={action} value={action}>{actionLabel(selected, action)}</option>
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
        </div>
    )

    if (study) return <section class="rw-study-range-library" data-tst="study-saved-range-import">{content()}</section>

    return (
      <details class="min-w-0 rounded-md border border-white/10 bg-paper-elevation2" data-tst="trainer-saved-range-import"
        mix={on('toggle', ({ currentTarget }) => {
          expanded = currentTarget.open
          if (expanded) void loadStrategies()
          void handle.update()
        })}>
        <summary class="cursor-pointer p-2 text-text-primary">{text('从范围库导入', 'Import from range library')}</summary>
        {expanded && content()}
      </details>
    )
  }
}
