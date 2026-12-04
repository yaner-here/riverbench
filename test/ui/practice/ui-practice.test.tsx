/** @jsxImportSource remix/component */
import { describe, expect, test } from 'bun:test'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'
import { DISPLAY_TOGGLE_DEFS } from '../../../app/features/practice/public/trainer/settings/options.ts'
import type { PracticeHandItem } from '../../../app/features/practice/public/types.ts'
import { parseCards } from '../../../app/ui/public/icons.tsx'
import { parseHandTurns } from '../../../app/features/practice/public/hands/hand-detail.tsx'
import { filterSessionHands, matchesSessionHandSearch } from '../../../app/features/practice/public/sessions/session-detail.tsx'
import { extractPracticeSessionId, normalizePracticeSub, PracticePage } from '../../../app/features/practice/public/page.tsx'
import { practiceHandWrite } from '../../fixtures/practice-hand.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/practice-view.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

async function renderHtml(node: RemixNode): Promise<string> {
  return new Response(renderToStream(node, { resolveClientEntry })).text()
}

describe('Practice workspace rendering and session views', () => {
  test('SSR renders Practice Hub, Trainer, Range Builder, Drills, Sessions, Stats, and Hands cleanly', async () => {
    expect(normalizePracticeSub('range')).toBe('range-builder')
    expect(normalizePracticeSub('range-builder')).toBe('range-builder')
    expect(normalizePracticeSub('connected')).toBe('trainer')
    expect(normalizePracticeSub('drills')).toBe('trainer')
    expect(normalizePracticeSub('tree-history')).toBe('sessions')
    expect(normalizePracticeSub('sessions/sess-123')).toBe('session-detail')
    expect(extractPracticeSessionId('sessions/sess-123')).toBe('sess-123')
    expect(extractPracticeSessionId('/practice/sessions/sess%20456')).toBe('sess 456')
    expect(extractPracticeSessionId('sessions')).toBeNull()

    // 1. Practice Hub (/practice/play) — four entry cards.
    const hubHtml = await renderHtml(<PracticePage active subpage="play" />)
    expect(hubHtml).toContain('>站内练习</h1>')
    expect(hubHtml).toContain('整体练习表现')
    for (const target of ['trainer', 'range-builder', 'sessions', 'stats']) {
      expect(hubHtml).toContain(`href="/practice/${target}"`)
      expect(hubHtml.split(`href="/practice/${target}"`).length - 1).toBe(1)
    }
    expect(hubHtml).not.toContain('立即开始训练')
    expect(hubHtml).not.toContain('<span>练习范围构建</span>')
    expect(hubHtml).not.toContain('查看详细统计')
    expect(hubHtml).not.toContain('href="/practice/drills"')
    expect(hubHtml).not.toContain('href="/practice/hands"')

    // 2. GTO Trainer (/practice/trainer) + full Drills sidebar + 5-tab settings modal + 13 display toggles
    const trainerHtml = await renderHtml(<PracticePage active subpage="trainer" />)
    expect(trainerHtml).toContain('data-tst="trainer-table-0"')
    expect(trainerHtml).not.toContain('data-tst="trainer-poker-table-0"')
    expect(trainerHtml).not.toContain('data-hero="true"')
    expect(trainerHtml).toContain('data-tst="trainer-drills-sidebar"')
    expect(trainerHtml).toContain('>练习预设</h2>')
    expect(trainerHtml).toContain('data-tst="drills_table_new_drill"')
    expect(trainerHtml).toContain('data-tst="btn_import_drills"')
    expect(trainerHtml).toContain('data-tst="btn_export_drills"')
    expect(trainerHtml).toContain('data-tst="drill_type_opener"')
    expect(trainerHtml).toContain('全部预设')
    expect(trainerHtml).toContain('我的预设')
    expect(trainerHtml).toContain('系统预设')
    expect(trainerHtml).toContain('data-tst="l_gmf_format_opener"')
    expect(trainerHtml).toContain('data-tst="btn_filter_starred"')
    expect(trainerHtml).toContain('data-tst="tags_opener"')
    expect(trainerHtml).toContain('aria-haspopup="listbox"')
    expect(trainerHtml).toContain('标签筛选：全部')
    expect(trainerHtml).not.toContain('data-tst="tags_dropdown_panel"')
    expect(trainerHtml).toContain('aria-label="搜索练习预设"')
    expect(trainerHtml).toContain('href="/practice/guide"')
    expect(trainerHtml).not.toContain('href="/practice/drills"')
    expect(trainerHtml).toContain('data-tst="btn_trainer_settings"')
    expect(trainerHtml).toContain('data-tst="trainer-rng-dice"')
    expect(trainerHtml).toContain('data-tst="btn-start-training"')
    expect(trainerHtml).not.toContain('data-tst="btn-study-this-spot"')
    expect(trainerHtml).toContain('data-tst="btn-start-simulation"')
    for (const tab of ['游戏', '牌面', '手牌', '模式', '显示']) {
      expect(trainerHtml).toContain(tab)
    }
    for (const tab of ['策略', '范围', '历史', '统计']) {
      expect(trainerHtml).toContain(tab)
    }
    expect(DISPLAY_TOGGLE_DEFS).toHaveLength(13)

    // 3. Range Builder (/practice/range-builder)
    const rbHtml = await renderHtml(<PracticePage active subpage="range-builder" />)
    expect(rbHtml).toContain('>范围构建</h1>')
    expect(rbHtml).not.toContain('简易模式')
    expect(rbHtml).not.toContain('data-tst="hs_5_preflop_BB"')
    expect(rbHtml).not.toContain('data-tst="btn-submit-range-builder"')
    expect(rbHtml).toContain('data-tst="range_table_cell_0_0"')
    expect(rbHtml).toContain('data-tst="range_table_cell_0_168"')
    expect(rbHtml).toContain('data-tst="gwbtn_painter"')
    expect(rbHtml).toContain('data-tst="range-editor-view-diff"')
    expect(rbHtml).toContain('data-tst="range-strategy-thumbnail"')
    expect(rbHtml).not.toContain('data-tst="shrtbtn_practice_spot"')
    expect(rbHtml).toContain('data-tst="btn-rb-undo"')
    expect(rbHtml).toContain('data-tst="btn-rb-redo"')

    // 4. Stats (/practice/stats) — all 6 pot-type drilldowns
    const statsHtml = await renderHtml(<PracticePage active subpage="stats" />)
    expect(statsHtml).toContain('>练习统计</h1>')
    expect(statsHtml).toContain('href="/practice/hands"')
    for (const pot of ['SRP', '3bet', '4bet', '5bet', 'iso', 'limp']) {
      expect(statsHtml).toContain(`href="/practice/hands?ffph_shortcut_type=${pot}"`)
    }

    // 5. Legacy /practice/drills route resolves directly into Trainer with Drills sidebar, plus Sessions & Hands
    const drillsHtml = await renderHtml(<PracticePage active subpage="drills" />)
    expect(drillsHtml).toContain('data-tst="trainer-drills-sidebar"')
    expect(drillsHtml).toContain('>练习预设</h2>')
    expect(drillsHtml).toContain('data-tst="drills_table_new_drill"')
    expect(drillsHtml).toContain('data-tst="btn-start-training"')

    const sessionsHtml = await renderHtml(<PracticePage active subpage="sessions" />)
    expect(sessionsHtml).toContain('>对局集</h1>')
    expect(sessionsHtml).toContain('data-tst="practice-records-switcher"')
    expect(sessionsHtml).toContain('data-tst="switch-to-hands"')

    const sessionDetailHtml = await renderHtml(<PracticePage active subpage="sessions/sess-123" />)
    expect(sessionDetailHtml).toContain('data-tst="session-detail-view"')
    expect(sessionDetailHtml).toContain('data-session-id="sess-123"')
    expect(sessionDetailHtml).not.toContain('data-tst="session-detail-back-link"')
    expect(sessionDetailHtml).toContain('href="/practice/hands?sessionId=sess-123"')
    expect(sessionDetailHtml).toContain('href="/practice/trainer"')

    const handsHtml = await renderHtml(<PracticePage active subpage="hands" />)
    expect(handsHtml).toContain('>练习对局</h1>')
    expect(handsHtml).toContain('data-tst="practice-records-switcher"')
    expect(handsHtml).toContain('data-tst="switch-to-sessions"')
    expect(handsHtml).toContain('所属对局集')
    expect(handsHtml).toContain('<th>决策</th>')

    for (const html of [trainerHtml, rbHtml, statsHtml, drillsHtml, sessionsHtml, handsHtml]) {
      expect(html).not.toContain('← 练习中心')
    }
    expect(hubHtml).not.toContain('返回首页')
  })

  test('Practice record pages inherit the English locale during server rendering', async () => {
    for (const [subpage, heading, label] of [
      ['sessions', 'Sessions', '<th>Session name</th>'],
      ['hands', 'Practiced hands', '<th>Decisions</th>'],
      ['stats', 'Practice stats', 'Review by pot type'],
    ] as const) {
      const html = await renderHtml(<PracticePage active subpage={subpage} initialLocale="en" />)
      expect(html.match(/<h1\b[^>]*>([^<]+)<\/h1>/)?.[1]).toBe(heading)
      expect(html.includes(label)).toBe(true)
    }
  })

  test('Session Detail filtering & card splitting handle grade, position, starred, and rank/combo search', () => {
    const writes = [
      practiceHandWrite({ sessionId: 's1', potType: '3bet', holeCards: 'AsKs', board: 'Ah7d2c' }),
      practiceHandWrite({ sessionId: 's1', heroPos: 'BB', holeCards: 'QcJd', board: 'Kc8h3s',
        grade: 'mistake', gtoScore: 55, evLossBb: 1.4, evLossPotPct: 12, freqDiffPct: 35 }),
    ]
    const sampleHands: PracticeHandItem[] = writes.map(({ decision: { writeKey: _decisionKey, ...decision }, writeKey: _handKey, ...hand }, index) => ({
      ...hand,
      id: index + 1,
      userId: 'u1',
      decisions: [{ ...decision, id: index + 1 }],
      grade: decision.grade,
      gtoScore: decision.gtoScore,
      evLossBb: decision.evLossBb,
      evLossPotPct: decision.evLossPotPct,
      freqDiffPct: decision.freqDiffPct,
      spotUrl: decision.spotUrl,
      starred: index === 0,
      createdAt: index + 1,
    }))

    expect(parseCards('AsKs')).toEqual([
      { rank: 'A', suit: 's' },
      { rank: 'K', suit: 's' },
    ])
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AK')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AKs')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AsKs')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[1]!, 'AK')).toBe(false)

    expect(filterSessionHands(sampleHands, { grade: 'mistake' }).map((h) => h.id)).toEqual([2])
    expect(filterSessionHands(sampleHands, { heroPos: 'BTN' }).map((h) => h.id)).toEqual([1])
    expect(filterSessionHands(sampleHands, { starredOnly: true }).map((h) => h.id)).toEqual([1])
    expect(filterSessionHands(sampleHands, { handSearch: 'qjo' }).map((h) => h.id)).toEqual([2])

    const turnsParsed = parseHandTurns({
      ...sampleHands[0]!,
      actions: [
        { street: 'flop', actor: 'BTN', label: 'Bet 33%', code: 'B33', potBb: 12, isHero: true, addedBb: 4, potAfterBb: 16 },
        { street: 'flop', actor: 'BB', label: 'Call', code: 'C', potBb: 16, isHero: false, addedBb: 4, potAfterBb: 20 },
      ],
    })
    expect(turnsParsed).toHaveLength(2)
    expect(turnsParsed[0]).toMatchObject({ index: 0, street: 'flop', actor: 'BTN', code: 'B33', isHero: true, potAfterBb: 16 })
    expect(turnsParsed[1]).toMatchObject({ index: 1, street: 'flop', actor: 'BB', code: 'C', isHero: false, potAfterBb: 20 })
  })

})
