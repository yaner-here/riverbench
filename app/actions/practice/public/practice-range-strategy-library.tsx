import { on, ref, type Handle } from 'remix/component'
import { grid as handClasses } from '../../../data/public/poker.js'
import { RANGE_STRATEGY_PRESETS } from '../../../data/public/range-strategy-presets.ts'
import type { RangeStrategyGrid, RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { APPEARANCE_CHANGE_EVENT } from '../../../ui/public/appearance-engine.ts'
import { practiceCopy } from './practice-copy.ts'
import { rangeCellBoundaries, rangeCellColorTokens } from './range-builder-engine.ts'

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

const THUMBNAIL_COLUMNS = 13
// Four backing pixels per CSS pixel keep the 52 px drawing area crisp on high-DPI screens.
const THUMBNAIL_SIZE = 208
const THUMBNAIL_GAP = 4
const THUMBNAIL_CELL_SIZE = (THUMBNAIL_SIZE - (THUMBNAIL_COLUMNS - 1) * THUMBNAIL_GAP) / THUMBNAIL_COLUMNS
const THUMBNAIL_CELL_STEP = THUMBNAIL_CELL_SIZE + THUMBNAIL_GAP

type RangeThumbnail = {
  cells: ReturnType<typeof rangeCellBoundaries>[]
  markedCount: number
}

const thumbnails = new WeakMap<RangeStrategyGrid, RangeThumbnail>()

function rangeThumbnail(grid: RangeStrategyGrid): RangeThumbnail {
  const cached = thumbnails.get(grid)
  if (cached) return cached
  // Saved strategies and presets are snapshots. Painting changes a separate draft grid.
  const cells = handClasses.map((hand) => rangeCellBoundaries(grid[hand]))
  const thumbnail = { cells, markedCount: cells.filter((cell) => cell[2] > 0).length }
  thumbnails.set(grid, thumbnail)
  return thumbnail
}

function drawRangeThumbnail(canvas: HTMLCanvasElement, thumbnail: RangeThumbnail, palette: readonly string[]) {
  const context = canvas.getContext('2d')
  if (!context) return

  context.clearRect(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE)
  for (const [index, boundaries] of thumbnail.cells.entries()) {
    const left = (index % THUMBNAIL_COLUMNS) * THUMBNAIL_CELL_STEP
    const top = Math.floor(index / THUMBNAIL_COLUMNS) * THUMBNAIL_CELL_STEP
    const x = Math.round(left)
    const y = Math.round(top)
    const width = Math.round(left + THUMBNAIL_CELL_SIZE) - x
    const height = Math.round(top + THUMBNAIL_CELL_SIZE) - y
    let start = 0
    for (const [colorIndex, color] of palette.entries()) {
      const end = Math.round((boundaries[colorIndex] ?? 1) * width)
      if (end <= start) continue
      context.fillStyle = color
      context.fillRect(x + start, y, end - start, height)
      start = end
    }
  }
}

function RangeStrategyCard(handle: Handle<{
  name: string
  depth: string
  grid: RangeStrategyGrid
  palette?: readonly string[]
  disabled: boolean
  testId: string
  strategyId?: string
  selected?: boolean
  onLoad: () => void
}>) {
  let canvas: HTMLCanvasElement | undefined
  let painted: { thumbnail: RangeThumbnail; palette: readonly string[] } | undefined

  const paint = (signal: AbortSignal) => {
    const { grid, palette } = handle.props
    if (!canvas || !palette || signal.aborted) return
    const thumbnail = rangeThumbnail(grid)
    if (painted?.thumbnail === thumbnail && painted.palette === palette) return
    drawRangeThumbnail(canvas, thumbnail, palette)
    painted = { thumbnail, palette }
  }

  const canvasRef = ref<HTMLCanvasElement>((node, signal) => {
    canvas = node
    painted = undefined
    paint(signal)
  })
  const load = on<HTMLButtonElement>('click', () => handle.props.onLoad())

  return () => {
    const { text } = practiceCopy(handle)
    const { name, depth, grid, palette, disabled, testId, strategyId, selected } = handle.props
    const thumbnail = rangeThumbnail(grid)
    const { markedCount: count } = thumbnail
    if (palette && (painted?.thumbnail !== thumbnail || painted.palette !== palette)) {
      handle.queueTask(paint)
    }
    return (
      <button
        type="button"
        class="rw-range-library-card"
        title={name}
        data-tst={testId}
        data-strategy-id={strategyId}
        aria-pressed={selected}
        disabled={disabled}
        mix={load}
      >
        <canvas
          class="rw-range-library-thumbnail"
          aria-hidden="true"
          data-tst="range-strategy-thumbnail"
          width={THUMBNAIL_SIZE}
          height={THUMBNAIL_SIZE}
          mix={canvasRef}
        />
        <span class="min-w-0">
          <strong class="rw-range-library-name">{name}</strong>
          <span class="block text-[11px] text-text-secondary">
            {depth} BB · {text(`${count} 类牌`, count === 1 ? '1 class' : `${count} classes`)}
          </span>
        </span>
      </button>
    )
  }
}

export function RangeStrategyLibrary(handle: Handle<RangeStrategyLibraryProps>) {
  let palette: readonly string[] | undefined
  const readPalette = () => {
    const styles = getComputedStyle(document.documentElement)
    const next = rangeCellColorTokens.map((token) => styles.getPropertyValue(token).trim())
    if (palette?.every((color, index) => color === next[index])) return
    palette = next
    void handle.update()
  }
  handle.queueTask((signal) => {
    if (signal.aborted) return
    window.addEventListener(APPEARANCE_CHANGE_EVENT, readPalette, { signal: handle.signal })
    readPalette()
  })

  return () => {
    const { text } = practiceCopy(handle)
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
            <h3 id="range-strategy-templates" class="text-[12px] font-medium text-text-secondary">
              {text('参考模板（载入为副本）', 'Reference templates (load a copy)')}
            </h3>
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
