/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { renderToString } from 'remix/component/server'

import { StudyStrategyMatrix } from '../app/actions/study/public/study-strategy-matrix.tsx'
import { actionColorMap, normalizeBrowserSolve } from '../app/actions/study/public/study-types.ts'
import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'

test('Study range matrix applies a selected action to the reach of a live hand', async () => {
  const request = {
    board: 'AsAhAd9c7s', pot: 5.5, stack: 97.5, actor: 'OOP' as const,
    oopRange: 'AKo,KQs', ipRange: 'QQ,77,JJ', iterations: 8, betSizes: [33],
  }
  const spot = normalizeBrowserSolve(solveCustomSpotInBrowser(request), {
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: 'X-X', turnActions: 'X-X', riverActions: '', historySpot: 4,
  })
  const hand = spot.matrix.AKo
  const action = spot.actions.find(({ code }) => hand.probs[code] > 0.01 && hand.probs[code] < 0.9)!
  expect(action).toBeDefined()
  const render = async (highlightedAction?: typeof action) => {
    const html = await renderToString(
      <StudyStrategyMatrix
        showStrategyDetails={true}
        spot={spot}
        customDraft={{ ...request, facingBetBb: 0, locks: [] }}
        isRangeView={true}
        highlightedAction={highlightedAction}
        colorByCode={actionColorMap(spot.actions)}
        cachedGradients={{}}
        matrixDisplay="ranges"
        chosenHand={null}
        compactMatrix={false}
        onMatrixClick={() => {}}
      />,
    )
    return html.match(/<button[^>]*data-hand="AKo"[^>]*>.*?<\/button>/)?.[0]
  }

  const full = hand.reach * 100
  const weighted = full * hand.probs[action.code]
  const fullCell = await render()
  const weightedCell = await render(action)
  expect(fullCell).toContain('var(--clr-hero)')
  expect(weightedCell).toContain(actionColorMap(spot.actions)[action.code]!)
  const asPercent = (cell?: string) => Number(cell?.match(/ ([\d.]+)%, var\(--palette-paper-elevation4\)/)?.[1])
  expect(asPercent(fullCell)).toBeCloseTo(full, 6)
  expect(asPercent(weightedCell)).toBeCloseTo(weighted, 6)
})
