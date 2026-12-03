import { expect, test } from 'bun:test'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { SegmentedControl } from '../../../app/ui/public/controls/segmented-control.tsx'
import { GradeDistributionBar } from '../../../app/ui/public/poker/grade-distribution.tsx'
import { MetricCard } from '../../../app/ui/public/display/metric-card.tsx'

async function render(node: RemixNode) {
  return new Response(renderToStream(node)).text()
}

test('segmented choices retain falsy values, rich labels, and native disabled buttons', async () => {
  const html = await render(<SegmentedControl
    label="Study mode" value={false} disabled
    options={[[false, <strong>Off</strong>], [true, 'On']]} onChange={() => {}} />)
  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
  expect(buttons).toHaveLength(2)
  expect(buttons[0]).toContain('aria-pressed="true"')
  expect(buttons[0]).toContain('<strong>Off</strong>')
  expect(buttons[1]).toContain('aria-pressed="false"')
  expect(buttons.every((button) => /\bdisabled\b/.test(button))).toBe(true)
})

test('grade bars preserve supplied percentages even when only some decisions are graded', async () => {
  const html = await render(<GradeDistributionBar label="Decision grades"
    percent={(grade) => grade === 'best' ? 25 : null} title={(grade) => grade} />)
  expect(html.match(/<span\b/g)).toHaveLength(5)
  expect(html).toMatch(/width:\s*25%/)
  expect(html).toMatch(/width:\s*0%/)
  const empty = await render(<GradeDistributionBar label="Decision grades" empty
    percent={() => { throw Error('An empty sample has no percentages') }} />)
  expect(empty.match(/<span\b/g)).toHaveLength(1)
})

test('metric cards preserve zero values, unit markup and optional descriptions', async () => {
  const html = await render(<MetricCard label="Net result" valueTestId="net-result"
    description={<small>After rake</small>}>{0} <em>bb</em></MetricCard>)
  expect(html).toContain('data-tst="net-result"')
  expect(html).toContain('0 <em>bb</em>')
  expect(html).toContain('<small>After rake</small>')
})
