/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { renderToString } from 'remix/component/server'

import { studyRangeExport } from '../../../app/features/study/public/ranges/range-export.ts'
import { StudyStrategyMatrix } from '../../../app/features/study/public/strategy/strategy-matrix.tsx'
import { normalizeBrowserSolve } from '../../../app/features/study/public/spot/solution-model.ts'
import { actionColorMap } from '../../../app/features/study/public/strategy/matrix.ts'
import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import { cardText, cards } from '../../../app/data/public/poker.js'

const request = {
  board: 'AsAhAd9c7s', pot: 5.5, stack: 97.5, actor: 'OOP' as const,
  oopRange: 'AKo,KQs:0.5', ipRange: 'QQ,77,JJ', iterations: 8, betSizes: [33],
}

function solveLiveRange() {
  return normalizeBrowserSolve(solveCustomSpotInBrowser(request), {
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-X', turnActions: 'X-X', riverActions: '', historySpot: 4,
  })
}

test('Study range matrix applies a selected action to the reach of a live hand', async () => {
  const spot = solveLiveRange()
  const hand = spot.matrix.KQs
  const action = spot.actions.find(({ code }) => code === 'B33')!
  expect(hand.reach).toBeCloseTo(0.5, 8)
  expect(hand.probs[action.code]).toBeGreaterThan(0.01)
  expect(hand.probs[action.code]).toBeLessThan(0.9)
  const render = async (highlightedAction?: typeof action) => {
    const html = await renderToString(
      <StudyStrategyMatrix
        showStrategyDetails={true}
        spot={spot}
        customDraft={{ ...request, locks: [] }}
        isRangeView={true}
        highlightedAction={highlightedAction}
        colorByCode={actionColorMap(spot.actions)}
        cachedGradients={{}}
        matrixDisplay="ranges"
        chosenHand={null}
        onMatrixClick={() => {}}
      />,
    )
    return html.match(/<button[^>]*data-hand="KQs"[^>]*>.*?<\/button>/)?.[0]
  }

  const full = hand.reach * 100
  const weighted = full * hand.probs[action.code]
  const fullCell = await render()
  const weightedCell = await render(action)
  expect(fullCell).toContain('var(--clr-range)')
  expect(weightedCell).toContain(actionColorMap(spot.actions)[action.code]!)
  const asPercent = (cell?: string) => Number(cell?.match(/ ([\d.]+)%, var\(--palette-paper-elevation4\)/)?.[1])
  expect(asPercent(fullCell)).toBeCloseTo(full, 6)
  expect(asPercent(weightedCell)).toBeCloseTo(weighted, 6)
})

test('Study exports the displayed action weight for live combos and class-only ranges', () => {
  const spot = solveLiveRange()
  const action = spot.actions.find(({ code }) => code === 'B33')!
  const combo = spot.combos.find(({ probs }) => probs[action.code] > 0 && probs[action.code] < 1)!
  const poker = {
    cards: (value: string) => cards(value).filter((card): card is number => typeof card === 'number'),
    cardText: (value: number) => String(cardText(value) ?? ''),
  }
  const weights = (text: string) => new Map(text.split(', ').map((entry) => {
    const [hand, weight] = entry.split(':')
    return [hand, Number(weight)]
  }))
  const key = poker.cards(combo.combo).toSorted((a, b) => a - b).map(poker.cardText).join('')

  const all = studyRangeExport(spot, request.board, poker)
  const chosen = studyRangeExport(spot, request.board, poker, action.code)
  expect(all.source).toBe('combos')
  expect(chosen.source).toBe('combos')
  expect(weights(all.text).get(key)).toBeCloseTo(combo.weight, 8)
  expect(weights(chosen.text).get(key)).toBeCloseTo(combo.weight * combo.probs[action.code], 8)

  const classOnly = { ...spot, combos: [] }
  const byClass = studyRangeExport(classOnly, request.board, poker, action.code)
  const cell = spot.matrix[combo.hand]
  expect(byClass.source).toBe('classes')
  expect(weights(byClass.text).get(combo.hand)).toBeCloseTo(cell.reach * cell.probs[action.code], 8)
  expect(studyRangeExport(spot, request.board, poker, 'unavailable')).toEqual({ text: '', count: 0, source: 'combos' })
})
