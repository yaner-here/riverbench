import { Arena, getGtoWasmSync, readLastWasmError } from '../public/wasm-solver.ts'

const nodeKind = { terminal: 0, chance: 1, decision: 2 }

export function indexPublicTree(tree, ranges) {
  const indexes = new Map(tree.nodes.map((node, index) => [node.id, index]))
  const nodes = tree.nodes.map((node) => ({
    ...node,
    nk: node.actions.length,
    children: node.actions.map((action) => indexes.get(action.child)),
    H: node.kind === 'decision' ? ranges[node.actor].length : 0,
  }))
  return { nodes, root: indexes.get(tree.root) }
}

// The C ABI reads parent-first nodes and edge-major chance and utility tables.
// The JS adapter preserves the public node IDs and the legacy response schema.
export function solvePublicTreeWithWasm({ nodes, root, rangeSizes, na, nb, ww, iterations, qProb, terminal }) {
  const metadata = new Int32Array(nodes.length * 5)
  const children = new Int32Array(nodes.reduce((count, node) => count + node.nk, 0))
  let childOffset = 0
  let chanceEdges = 0
  let terminalCount = 0
  let cells = 0
  let hands = 0
  for (const [index, node] of nodes.entries()) {
    let auxiliary = 0
    if (node.kind === 'terminal') {
      auxiliary = terminalCount++
    } else if (node.kind === 'chance') {
      auxiliary = chanceEdges
      chanceEdges += node.nk
    } else {
      cells += node.H * node.nk
      hands += node.H
    }
    metadata.set([nodeKind[node.kind], node.actor ?? 0, childOffset, node.nk, auxiliary], index * 5)
    children.set(node.children, childOffset)
    childOffset += node.nk
  }

  const wasm = getGtoWasmSync()
  const arena = new Arena(wasm)
  const pairCount = ww.length
  try {
    const oopIds = arena.allocI32(na)
    const ipIds = arena.allocI32(nb)
    const pairWeights = arena.allocF64(ww)
    const nodesPointer = arena.allocI32(metadata)
    const childrenPointer = arena.allocI32(children)
    const chancePointer = arena.allocEmptyF64(chanceEdges * pairCount)
    const payoffPointer = arena.allocEmptyF64(terminalCount * pairCount)
    const probsPointer = arena.allocEmptyF64(cells)
    const valuesPointer = arena.allocEmptyF64(cells)
    const nodeReachPointer = arena.allocEmptyF64(nodes.length)
    const chanceReachPointer = arena.allocEmptyF64(chanceEdges)
    const handReachPointer = arena.allocEmptyF64(hands)
    const counterfactualReachPointer = arena.allocEmptyF64(hands)
    const scalarsPointer = arena.allocEmptyF64(2)

    // Create views after all allocations because growing WASM memory detaches old views.
    const chance = new Float64Array(wasm.memory.buffer, chancePointer, chanceEdges * pairCount)
    const payoff = new Float64Array(wasm.memory.buffer, payoffPointer, terminalCount * pairCount)
    for (const [index, node] of nodes.entries()) {
      const auxiliary = metadata[index * 5 + 4]
      if (node.kind === 'chance') {
        for (let edge = 0; edge < node.nk; edge++) {
          const start = (auxiliary + edge) * pairCount
          for (let pair = 0; pair < pairCount; pair++) chance[start + pair] = qProb(pair, node, edge)
        }
      } else if (node.kind === 'terminal') {
        const start = auxiliary * pairCount
        for (let pair = 0; pair < pairCount; pair++) payoff[start + pair] = terminal(node, pair)
      }
    }

    const status = wasm.gto_solve_public_tree(
      iterations, rangeSizes[0], rangeSizes[1], oopIds, ipIds, pairWeights, pairCount,
      nodesPointer, nodes.length, root, childrenPointer, children.length, chancePointer, payoffPointer,
      probsPointer, valuesPointer, nodeReachPointer, chanceReachPointer, handReachPointer,
      counterfactualReachPointer, scalarsPointer,
    )
    if (status !== 0) throw Error(readLastWasmError(wasm))

    const probs = arena.readF64(probsPointer, cells)
    const values = arena.readF64(valuesPointer, cells)
    const nodeReach = arena.readF64(nodeReachPointer, nodes.length)
    const chanceReach = arena.readF64(chanceReachPointer, chanceEdges)
    const handReach = arena.readF64(handReachPointer, hands)
    const counterfactualReach = arena.readF64(counterfactualReachPointer, hands)
    let cellOffset = 0
    let handOffset = 0
    for (const [index, node] of nodes.entries()) {
      node.reach = nodeReach[index]
      if (node.kind === 'chance') {
        const start = metadata[index * 5 + 4]
        node.actionReach = chanceReach.subarray(start, start + node.nk)
      } else if (node.kind === 'decision') {
        const nextCell = cellOffset + node.H * node.nk
        const nextHand = handOffset + node.H
        node.p = probs.subarray(cellOffset, nextCell)
        node.ev = values.subarray(cellOffset, nextCell)
        node.actualReach = handReach.subarray(handOffset, nextHand)
        node.cfReach = counterfactualReach.subarray(handOffset, nextHand)
        cellOffset = nextCell
        handOffset = nextHand
      }
    }
    const [oopValue, nashConv] = arena.readF64(scalarsPointer, 2)
    return { oopValue, nashConv }
  } finally {
    arena.freeAll()
  }
}
