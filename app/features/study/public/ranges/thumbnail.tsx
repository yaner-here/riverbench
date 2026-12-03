import { ref, type Handle } from 'remix/component'
import { cards, grid, handClass, parseRange } from '../../../../data/public/poker.js'

export const studyRangeBoardSizes = { preflop: 0, flop: 3, turn: 4, river: 5 }

function rangeBoardCounts(board: string) {
  const blocked = cards(board)
  const totals = new Map<string, number>()
  for (const { a, b } of parseRange('*', blocked)) {
    const hand = handClass(a, b)
    totals.set(hand, (totals.get(hand) ?? 0) + 1)
  }
  return { blocked, totals }
}

function previewHoldemRange(range: string, { blocked, totals }: ReturnType<typeof rangeBoardCounts>) {
  if (range === '*') return new Map([...totals.keys()].map((hand) => [hand, 1]))
  const weights = new Map<string, number>()
  for (const { a, b, w } of parseRange(range, blocked)) {
    const hand = handClass(a, b)
    weights.set(hand, (weights.get(hand) ?? 0) + w)
  }
  for (const [hand, weight] of weights) weights.set(hand, weight / totals.get(hand)!)
  return weights
}

export type ResolveStudyRangeWeights = (range: string, board: string) => ReadonlyMap<string, number> | undefined

export function createStudyRangeWeightResolver(): ResolveStudyRangeWeights {
  const boards = new Map<string, ReturnType<typeof rangeBoardCounts>>()
  const previews = new Map<string, ReturnType<typeof previewHoldemRange> | undefined>()

  return (range, board) => {
    const key = `${board}|${range}`
    if (!previews.has(key)) {
      if (previews.size >= 96) {
        previews.clear()
        boards.clear()
      }
      try {
        const counts = boards.get(board) ?? rangeBoardCounts(board)
        boards.set(board, counts)
        previews.set(key, previewHoldemRange(range, counts))
      } catch {
        previews.set(key, undefined)
      }
    }
    return previews.get(key)
  }
}

export function StudyRangeThumbnail(handle: Handle<{ range: string; board: string; getWeights: ResolveStudyRangeWeights }>) {
  let canvas: HTMLCanvasElement | undefined
  let painted: { range: string; board: string } | undefined
  const paint = () => {
    const { range, board, getWeights } = handle.props
    if (!canvas || (painted?.range === range && painted.board === board)) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const weights = getWeights(range, board)
    ctx.clearRect(0, 0, 52, 52)
    for (const [i, hand] of grid.entries()) {
      const weight = weights?.get(hand) ?? 0
      ctx.fillStyle = weight > 0 ? `rgba(96, 204, 189, ${0.22 + weight * 0.78})` : 'rgba(127, 127, 127, 0.18)'
      ctx.fillRect((i % 13) * 4, Math.floor(i / 13) * 4, 3, 3)
    }
    painted = { range, board }
  }
  const saveCanvas = ref<HTMLCanvasElement>((node) => {
    canvas = node
    painted = undefined
    paint()
  })
  return () => {
    if (painted?.range !== handle.props.range || painted.board !== handle.props.board) handle.queueTask(paint)
    return <canvas width={52} height={52} aria-hidden="true" mix={saveCanvas} />
  }
}
