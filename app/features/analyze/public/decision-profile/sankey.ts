import type { ProfileActionLine, ProfileActionLineGroup } from '../../../../data/public/decision-profile-types.ts'

export interface SankeyNode {
  id: string
  kind: 'root' | 'action' | 'ended' | 'other'
  hands: number
  path: ProfileActionLine[]
  branch?: ProfileActionLine
  exampleIds: string[]
  x: number
  y: number
  thickness: number
}

export interface SankeyLink {
  source: SankeyNode
  target: SankeyNode
  band: string
  centerline: string
}

const COLUMN_STEP = 190
const MAX_ACTIONS_PER_COLUMN = 8
const TOP = 42
const INSET = 14
const NODE_WIDTH = 112
const NODE_BAR_WIDTH = 14
const NODE_BAR_OFFSET = (NODE_WIDTH - NODE_BAR_WIDTH) / 2
const LABEL_HEIGHT = 38
const ROW_GAP = 7
const MAX_FLOW_THICKNESS = 190

function drawLink(source: SankeyNode, target: SankeyNode, startY: number): SankeyLink {
  const startX = source.x + NODE_BAR_OFFSET + NODE_BAR_WIDTH
  const endX = target.x + NODE_BAR_OFFSET
  const bendX = (startX + endX) / 2
  const width = target.thickness
  const endY = target.y
  return {
    source,
    target,
    band: `M ${startX} ${startY} C ${bendX} ${startY}, ${bendX} ${endY}, ${endX} ${endY}
      L ${endX} ${endY + width} C ${bendX} ${endY + width}, ${bendX} ${startY + width}, ${startX} ${startY + width} Z`,
    centerline: `M ${startX} ${startY + width / 2}
      C ${bendX} ${startY + width / 2}, ${bendX} ${endY + width / 2}, ${endX} ${endY + width / 2}`,
  }
}

export function buildActionSankey(group: ProfileActionLineGroup) {
  const scale = MAX_FLOW_THICKNESS / Math.max(1, group.hands)
  const root: SankeyNode = {
    id: 'root', kind: 'root', hands: group.hands, path: [], exampleIds: [],
    x: INSET, y: 0, thickness: group.hands * scale,
  }
  const columns: SankeyNode[][] = [[root]]
  const incoming: Array<{ source: SankeyNode; target: SankeyNode }> = []

  while (true) {
    const depth = columns.length
    const groups = columns[depth - 1].flatMap((source) => {
      const next = source.kind === 'root' ? group : source.branch?.next
      return next && (next.branches.length || next.otherHands) ? [{ source, next }] : []
    })
    const candidates = groups.flatMap(({ next }) => next.branches)
    const visible = new Set(candidates.sort((a, b) => b.hands - a.hands).slice(0, MAX_ACTIONS_PER_COLUMN))

    const column: SankeyNode[] = []
    for (const { source, next } of groups) {
      function add(kind: SankeyNode['kind'], id: string, hands: number, exampleIds: string[], branch?: ProfileActionLine) {
        if (!hands) return
        const target: SankeyNode = {
          kind, id: source.id + '/' + id, hands, exampleIds, branch,
          path: branch ? [...source.path, branch] : source.path,
          x: INSET + depth * COLUMN_STEP, y: 0, thickness: hands * scale,
        }
        column.push(target)
        incoming.push({ source, target })
      }

      const omitted: ProfileActionLine[] = []
      for (const [index, branch] of next.branches.entries()) {
        if (visible.has(branch)) add('action', String(index), branch.hands, branch.exampleIds, branch)
        else omitted.push(branch)
      }
      add('ended', 'ended', next.ended, next.endedExampleIds)
      const otherHands = next.otherHands + omitted.reduce((sum, branch) => sum + branch.hands, 0)
      const otherExamples = [...next.otherExampleIds, ...omitted.flatMap((branch) => branch.exampleIds)].slice(0, 3)
      add('other', 'other', otherHands, otherExamples)
    }

    if (!column.length) break
    columns.push(column)
  }

  const columnHeights = columns.map((column) => column.reduce(
    (height, node) => height + Math.max(node.thickness, LABEL_HEIGHT) + ROW_GAP, -ROW_GAP,
  ))
  const chartHeight = Math.max(...columnHeights)
  for (const [index, column] of columns.entries()) {
    let rowTop = TOP + (chartHeight - columnHeights[index]) / 2
    for (const node of column) {
      const rowHeight = Math.max(node.thickness, LABEL_HEIGHT)
      node.y = rowTop + (rowHeight - node.thickness) / 2
      rowTop += rowHeight + ROW_GAP
    }
  }

  const cursor = new Map<SankeyNode, number>()
  const links = incoming.map(({ source, target }) => {
    const startY = cursor.get(source) ?? source.y
    cursor.set(source, startY + target.thickness)
    return drawLink(source, target, startY)
  })

  return {
    columns,
    links,
    nodeWidth: NODE_WIDTH,
    nodeBarWidth: NODE_BAR_WIDTH,
    width: 2 * INSET + (columns.length - 1) * COLUMN_STEP + NODE_WIDTH,
    height: TOP + chartHeight + INSET,
  }
}

export function sharesActionPath(selectedId: string, linkId: string) {
  return selectedId === linkId || selectedId.startsWith(linkId + '/') || linkId.startsWith(selectedId + '/')
}
