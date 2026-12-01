import { on, type Handle } from 'remix/component'
import { cards, parseRange } from '../../../data/public/poker.js'
import { strategyRangeActions, strategyRangeText, type RangeStrategyAction, type RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { listRangeStrategies } from '../../../ui/public/range-strategies-api.ts'
import { routes } from '../../../routes.ts'
import { normalizeStudyCustomBoard } from './study-url.ts'

type RangeSide = 'OOP' | 'IP'
type ImportStatus = 'board' | 'blocked' | 'imported'

const actionLabels: Record<RangeStrategyAction, readonly [string, string]> = {
  continue: ['非弃牌范围', 'Non-fold range'],
  raise: ['下注 / 加注范围', 'Bet / raise range'],
  call: ['跟注范围', 'Call range'],
  check: ['过牌范围', 'Check range'],
}

const selectClass = 'h-8 w-full min-w-0 rounded-sm border border-white/10 bg-paper-elevation4 px-2 text-text-primary'

export function StudySavedRangeImport(handle: Handle<{
  board: string
  disabled: boolean
  onImport: (side: RangeSide, range: string) => void
}>) {
  let strategies: RangeStrategyRecord[] = []
  let loadState: 'idle' | 'loading' | 'ready' | 'error' = 'idle'
  let selectedId = ''
  let selectedAction: RangeStrategyAction = 'continue'
  let side: RangeSide = 'OOP'
  let status: ImportStatus | undefined

  const loadStrategies = async () => {
    if (loadState === 'loading') return
    loadState = 'loading'
    void handle.update()
    try {
      const { results } = await listRangeStrategies(handle.signal)
      if (handle.signal.aborted) return
      strategies = results
      const selected = results.find(({ id }) => id === selectedId)
      if (!selected) selectedId = ''
      if (!selected || !strategyRangeActions(selected.grid).includes(selectedAction)) selectedAction = 'continue'
      loadState = 'ready'
    } catch {
      if (handle.signal.aborted) return
      loadState = 'error'
    }
    void handle.update()
  }

  const applyStrategy = (strategy: RangeStrategyRecord) => {
    const range = strategyRangeText(strategy.grid, selectedAction)
    const board = normalizeStudyCustomBoard(handle.props.board)
    if (!board) {
      status = 'board'
    } else {
      try {
        if (!range || !parseRange(range, cards(board)).length) status = 'blocked'
        else {
          status = 'imported'
          handle.props.onImport(side, range)
        }
      } catch {
        status = 'board'
      }
    }
    void handle.update()
  }

  return () => {
    const zh = getUiLocale(handle) === 'zh'
    const text = (cn: string, en: string) => zh ? cn : en
    const selected = strategies.find(({ id }) => id === selectedId)
    const actions = selected ? strategyRangeActions(selected.grid) : []
    const busy = loadState === 'loading' || handle.props.disabled
    const statusText = {
      board: text('请先输入有效的公共牌。', 'Enter a valid board first.'),
      blocked: text('当前行动没有未被公共牌阻断的组合。', 'No combos for this action remain on the current board.'),
      imported: text(`已导入 ${side} 范围。`, `Imported the ${side} range.`),
    }

    return (
      <details
        class="min-w-0 rounded-md border border-white/10 bg-paper-elevation2"
        data-tst="study-saved-range-import"
        mix={on('toggle', ({ currentTarget }) => {
          if (currentTarget.open) void loadStrategies()
        })}
      >
        <summary class="cursor-pointer p-2 text-text-primary">
          {text('导入我的策略', 'Import a saved strategy')}
        </summary>
        <div class="grid min-w-0 gap-2 px-2 pb-2">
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
          ) : (
            <>
              <label class="flex min-w-0 flex-col gap-1">
                <span class="text-text-secondary">{text('策略', 'Strategy')}</span>
                <select
                  class={selectClass}
                  data-tst="study-range-strategy"
                  value={selectedId}
                  disabled={busy}
                  mix={on('change', ({ currentTarget }) => {
                    selectedId = currentTarget.value
                    selectedAction = 'continue'
                    status = undefined
                    void handle.update()
                  })}
                >
                  <option value="">{text('请选择策略', 'Choose a strategy')}</option>
                  {strategies.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label class="flex min-w-0 flex-col gap-1">
                <span class="text-text-secondary">{text('按行动频率加权', 'Weight by action frequency')}</span>
                <select
                  class={selectClass}
                  data-tst="study-range-action"
                  value={actions.length ? selectedAction : ''}
                  disabled={busy || !actions.length}
                  mix={on('change', ({ currentTarget }) => {
                    const picked = actions.find((action) => action === currentTarget.value)
                    if (!picked) return
                    selectedAction = picked
                    status = undefined
                    void handle.update()
                  })}
                >
                  {actions.length ? actions.map((action) =>
                    <option key={action} value={action}>{text(...actionLabels[action])}</option>
                  ) : <option value="">{selected ? text('策略没有可导入的行动', 'No importable actions') : '—'}</option>}
                </select>
              </label>
              <label class="flex min-w-0 flex-col gap-1">
                <span class="text-text-secondary">{text('应用到', 'Apply to')}</span>
                <select
                  class={selectClass}
                  data-tst="study-range-side"
                  value={side}
                  disabled={busy}
                  mix={on('change', ({ currentTarget }) => {
                    side = currentTarget.value === 'IP' ? 'IP' : 'OOP'
                    status = undefined
                    void handle.update()
                  })}
                >
                  <option value="OOP">OOP</option>
                  <option value="IP">IP</option>
                </select>
              </label>
              <button
                type="button"
                class="rw-btn rw-btn-sm rw-btn-outline justify-self-start"
                data-tst="study-range-apply"
                disabled={busy || !selected || !actions.includes(selectedAction)}
                mix={on('click', () => {
                  if (selected) applyStrategy(selected)
                })}
              >
                {text('应用范围', 'Apply range')}
              </button>
            </>
          )}
          {status ? (
            <span role="status" data-tst="study-range-import-status" class={status === 'imported' ? 'text-primary-main' : 'text-error-light'}>
              {statusText[status]}
            </span>
          ) : null}
        </div>
      </details>
    )
  }
}
