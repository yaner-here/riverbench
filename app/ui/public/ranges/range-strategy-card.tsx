import { on, ref, type Handle } from 'remix/component'
import { grid as handClasses } from '../../../data/public/poker.js'
import { rangeCellBoundaries, type RangeStrategyGrid } from '../../../data/public/range-strategies.ts'
import { APPEARANCE_CHANGE_EVENT } from '../preferences/appearance-engine.ts'
import { getUiLocale } from '../i18n/locale-scope.tsx'

export const rangeCellColorTokens = ['--clr-R1', '--clr-C', '--clr-blue', '--palette-paper-elevation4'] as const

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

export function RangeStrategyCard(handle: Handle<{
  name: string
  depth: string
  grid: RangeStrategyGrid
  palette?: readonly string[]
  disabled?: boolean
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
    const zh = getUiLocale(handle) === 'zh'
    const { name, depth, grid, palette, disabled, testId, strategyId, selected } = handle.props
    const thumbnail = rangeThumbnail(grid)
    const { markedCount: count } = thumbnail
    const countLabel = zh ? `${count} 类牌` : count === 1 ? '1 class' : `${count} classes`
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
            {depth} BB · {countLabel}
          </span>
        </span>
      </button>
    )
  }
}

export function watchRangeStrategyPalette(handle: Pick<Handle, 'queueTask' | 'signal' | 'update'>) {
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
  return () => palette
}
