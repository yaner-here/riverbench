/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test'
import { renderToString } from 'remix/component/server'

import { StudyHandInspector } from '../../../app/features/study/public/strategy/inspector-panels.tsx'
import { normalizeBrowserSolve } from '../../../app/features/study/public/spot/solution-model.ts'
import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import type { SpotSolutionModel } from '../../../app/data/public/spot-solution.ts'

test('Study inspector distinguishes missing live combo details, filtered rows, and a blocked hand', async () => {
  const result = solveCustomSpotInBrowser({
    board: 'AsAhAd', pot: 5.5, stack: 97.5, actor: 'OOP',
    oopRange: 'AKo,KQs', ipRange: 'QQ,77,JJ', iterations: 8, betSizes: [33],
  })
  const spot = normalizeBrowserSolve(result, {
    gametype: 'Cash6mGeneral_6mNL100R100', depth: '100', preflopActions: 'F-F-F-R2.5-F-C',
    flopActions: '', turnActions: '', riverActions: '', historySpot: 0,
  })
  const selected = (node: SpotSolutionModel, hand: string) => renderToString(
    <StudyHandInspector
      spot={node}
      selectedHand={hand}
      showExactCombos={true}
      chosenCell={node.matrix[hand]}
      handInRange={(node.matrix[hand]?.combos ?? 0) > 0}
      filteredCombos={[]}
      onShowOnlyChosenCombosClick={() => {}}
    />,
  )

  expect(spot.combos.filter(({ hand }) => hand === 'AKo')).toHaveLength(3)
  const filtered = await selected(spot, 'AKo')
  expect(filtered).toContain('AKo · 已列出 3 个组合')
  expect(filtered).toContain('没有符合筛选条件的组合')

  const classOnly = await selected({ ...spot, combos: spot.combos.filter(({ hand }) => hand !== 'AKo') }, 'AKo')
  expect(classOnly).toContain('AKo · 已列出 0 / 3 个组合')
  expect(classOnly).toContain('此节点未提供具体组合明细。可在矩阵查看手牌类别策略。')

  const blocked = await selected(spot, 'AA')
  expect(blocked).toContain('公共牌阻断全部组合')
  expect(blocked).not.toContain('没有符合筛选条件的组合')
})
