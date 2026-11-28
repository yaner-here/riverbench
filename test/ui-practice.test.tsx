/** @jsxImportSource remix/component */
import { describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemixNode } from 'remix/component'
import { renderToStream } from 'remix/component/server'

import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'
import { runRangeBuilderGrade } from '../app/data/public/solver-client.ts'
import { openGtoLibrarySqlite } from '../app/data/storage/drizzle/connection.ts'
import { gtoFlopReports, gtoGameModes, gtoNodes } from '../app/data/storage/drizzle/gto-schema.ts'
import { createDrizzleStorageContext } from '../app/data/storage/index.ts'
import { createAppRouter } from '../app/router.ts'
import { apiListPracticeTags } from '../app/actions/practice/public/practice-api.ts'
import {
  buildSolutionsUrl,
  DEFAULT_TRAINER_SETTINGS,
  DISPLAY_TOGGLE_DEFS,
  parseTrainerUrlParams,
  type PracticeHandItem,
  type SpotSolutionPayload,
} from '../app/actions/practice/public/practice-types.ts'
import { parseCards } from '../app/ui/public/icons.tsx'
import { parseHandTurns } from '../app/actions/practice/public/practice-hand-detail.tsx'
import {
  filterSessionHands,
  matchesSessionHandSearch,
} from '../app/actions/practice/public/practice-session-detail.tsx'
import {
  extractPracticeSessionId,
  normalizePracticeSub,
  PracticePage,
} from '../app/actions/practice/public/practice-view.tsx'
import {
  createRangeHistory,
  mapUserGridToSpotActions,
  paintRangeCell,
  pushRangeSnapshot,
  redoRangeHistory,
  undoRangeHistory,
} from '../app/actions/practice/public/range-builder-engine.ts'
import {
  classifyFlopBoard,
  dealHeroHand,
  dealPracticeBoard,
  gradeFrequencyInput,
  gradeTrainerDecision,
  resolveRngTargetAction,
  resolveTrainerSpotSolution,
} from '../app/actions/practice/public/trainer-engine.ts'

const resolveClientEntry = async (_id: string, component: { name: string }) => ({
  href: '/test/practice-view.js',
  exportName: component.name,
  importMap: { imports: {} },
  preloads: [],
})

test('Practice API rejects a success response that cannot be parsed as JSON', async () => {
  const fetchMock = spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>'))
  try {
    await expect(apiListPracticeTags()).rejects.toThrow()
  } finally {
    fetchMock.mockRestore()
  }
})

async function renderHtml(node: RemixNode): Promise<string> {
  return new Response(renderToStream(node, { resolveClientEntry })).text()
}

function withPracticeTestApp(run: (app: ReturnType<typeof createAppRouter>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-practice-ui-'))
  const gtoPath = join(dir, 'gto.sqlite')
  const wbPath = join(dir, 'wb.sqlite')

  const gtoSeed = openGtoLibrarySqlite(gtoPath, { readonly: false })
  try {
    gtoSeed.db
      .insert(gtoGameModes)
      .values({
        id: 'Cash6mGeneral_6mNL50R50',
        variant: 'nlholdem',
        format: 'Cash',
        gameType: 'regular',
        players: 6,
        stackBb: 100,
        treeStyle: 'General',
        stakes: 'NL50',
        openSize: '2.5x',
        cashDrop: 'none',
        name: 'Cash • 6Max • NL50',
        isDefault: 1,
        nodeCount: 1,
        spotCount: 1,
      })
      .run()

    const solved = solveCustomSpotInBrowser({
      board: 'AsKd7c',
      pot: 5.5,
      stack: 97,
      oopRange: 'AA,KK,QQ,AKs,AQs,JTs,77',
      ipRange: 'AA,KK,QQ,JJ,AKs,AQs,AQo,KQs,T9s',
      betSizes: [33, 75],
      iterations: 80,
      actor: 'OOP',
    })

    const spotPayload: SpotSolutionPayload = {
      spotKey: 'Cash6mGeneral_6mNL50R50|100|F-F-F-R2.5-F-C|0|AsKd7c|||',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'flop',
      board: 'AsKd7c',
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      stackBb: 97,
      exactPrecomputed: true,
      actions: solved.actions,
      heroRangeCount: 120,
      villainRangeCount: 100,
      avgEv: solved.avgEv,
      avgEq: solved.avgEq,
      avgEqr: solved.avgEqr,
      matrix: solved.matrix,
      combos: solved.combos,
      breakdown: solved.breakdown,
      blockers: solved.blockers,
    }

    gtoSeed.db
      .insert(gtoNodes)
      .values({
        spotKey: spotPayload.spotKey,
        gametype: spotPayload.gametype,
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: '',
        turnActions: '',
        riverActions: '',
        board: 'AsKd7c',
        historySpot: 0,
        street: 'flop',
        actorPos: 'BB',
        villainPos: 'BTN',
        potType: 'SRP',
        potBb: 5.5,
        stackBb: 97,
        payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(spotPayload)))),
      })
      .run()

    gtoSeed.db
      .insert(gtoFlopReports)
      .values({
        gametype: 'Cash6mGeneral_6mNL50R50',
        depth: '100',
        preflopActions: 'F-F-F-R2.5-F-C',
        flop: 'AsKd7c',
        suitClass: 'rainbow',
        pairClass: 'unpaired',
        connClass: 'disconnected',
        highCard: 'A',
        midCard: 'K',
        lowCard: '7',
        subset25: 1,
        subset49: 1,
        subset85: 1,
        oopEq: 42,
        ipEq: 58,
        oopEv: 1.9,
        ipEv: 3.6,
        potBb: 5.5,
        actionFreqsJson: JSON.stringify({ X: 0.4, B33: 0.6 }),
      })
      .run()
  } finally {
    gtoSeed.sqlite.close()
  }

  const storage = createDrizzleStorageContext({
    workbenchDbPath: wbPath,
    gtoDbPath: gtoPath,
    readonlyGto: true,
    seedDefaults: true,
  })
  const app = createAppRouter({ storage })
  return run(app).finally(() => {
    storage.close()
    Bun.gc(true)
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  })
}

describe('Practice Suite UI, SSR, Engines & API Integration', () => {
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

    // 1. Practice Hub (/practice/play) — unified 4 cards (Trainer, Range Builder, 对局集·对局, Stats)
    const hubHtml = await renderHtml(<PracticePage active subpage="play" />)
    expect(hubHtml).toContain('站内练习 · Practice')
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
    expect(trainerHtml).toContain('data-tst="trainer-poker-table-0"')
    expect(trainerHtml).toContain('class="rw-felt-box rw-poker-table"')
    expect(trainerHtml).toContain('data-hero="true"')
    expect(trainerHtml).toContain('data-tst="trainer-drills-sidebar"')
    expect(trainerHtml).toContain('练习预设 · Drills')
    expect(trainerHtml).toContain('data-tst="drills_table_new_drill"')
    expect(trainerHtml).toContain('data-tst="btn_import_drills"')
    expect(trainerHtml).toContain('data-tst="btn_export_drills"')
    expect(trainerHtml).toContain('data-tst="drill_type_opener"')
    expect(trainerHtml).toContain('全部预设')
    expect(trainerHtml).toContain('我的练习预设')
    expect(trainerHtml).toContain('系统练习预设')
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
    expect(trainerHtml).toContain('data-tst="btn-study-this-spot"')
    for (const tab of ['游戏', '牌面', '手牌', '模式', '显示']) {
      expect(trainerHtml).toContain(tab)
    }
    for (const tab of ['策略', '范围', '历史', '统计']) {
      expect(trainerHtml).toContain(tab)
    }
    expect(DISPLAY_TOGGLE_DEFS).toHaveLength(13)

    // 3. Range Builder (/practice/range-builder)
    const rbHtml = await renderHtml(<PracticePage active subpage="range-builder" />)
    expect(rbHtml).toContain('范围构建 · Range Builder')
    expect(rbHtml).toContain('简易模式')
    expect(rbHtml).toContain('中级')
    expect(rbHtml).toContain('困难')
    expect(rbHtml).toContain('data-tst="range_table_cell_0_0"')
    expect(rbHtml).toContain('data-tst="range_table_cell_0_168"')
    expect(rbHtml).toContain('data-tst="gwbtn_painter"')
    expect(rbHtml).toContain('data-tst="shrtbtn_practice_spot"')
    expect(rbHtml).toContain('data-tst="btn-rb-undo"')
    expect(rbHtml).toContain('data-tst="btn-rb-redo"')

    // 4. Stats (/practice/stats) — all 6 pot-type drilldowns
    const statsHtml = await renderHtml(<PracticePage active subpage="stats" />)
    expect(statsHtml).toContain('统计数据 · Stats')
    expect(statsHtml).toContain('href="/practice/hands"')
    for (const pot of ['SRP', '3bet', '4bet', '5bet', 'iso', 'limp']) {
      expect(statsHtml).toContain(`href="/practice/hands?ffph_shortcut_type=${pot}"`)
    }

    // 5. Legacy /practice/drills route resolves directly into Trainer with Drills sidebar, plus Sessions & Hands
    const drillsHtml = await renderHtml(<PracticePage active subpage="drills" />)
    expect(drillsHtml).toContain('data-tst="trainer-drills-sidebar"')
    expect(drillsHtml).toContain('练习预设 · Drills')
    expect(drillsHtml).toContain('data-tst="drills_table_new_drill"')
    expect(drillsHtml).toContain('data-tst="btn-start-training"')

    const sessionsHtml = await renderHtml(<PracticePage active subpage="sessions" />)
    expect(sessionsHtml).toContain('对局集 · Sessions')
    expect(sessionsHtml).toContain('data-tst="practice-records-switcher"')
    expect(sessionsHtml).toContain('data-tst="switch-to-hands"')

    const sessionDetailHtml = await renderHtml(<PracticePage active subpage="sessions/sess-123" />)
    expect(sessionDetailHtml).toContain('data-tst="session-detail-view"')
    expect(sessionDetailHtml).toContain('data-session-id="sess-123"')
    expect(sessionDetailHtml).toContain('href="/practice/sessions"')
    expect(sessionDetailHtml).toContain('← 对局集')
    expect(sessionDetailHtml).toContain('href="/practice/hands?sessionId=sess-123"')
    expect(sessionDetailHtml).toContain('href="/practice/trainer"')

    const handsHtml = await renderHtml(<PracticePage active subpage="hands" />)
    expect(handsHtml).toContain('对局 · Practiced Hands')
    expect(handsHtml).toContain('data-tst="practice-records-switcher"')
    expect(handsHtml).toContain('data-tst="switch-to-sessions"')
    expect(handsHtml).toContain('所属对局集')
    expect(handsHtml).toContain('Turns')
  })

  test('Session Detail filtering & card splitting handle grade, position, starred, and rank/combo search', () => {
    const sampleHands: PracticeHandItem[] = [
      {
        id: 'h1',
        userId: 'u1',
        sessionId: 's1',
        format: 'Cash',
        potType: '3bet',
        heroPos: 'BTN',
        holeCards: 'AsKs',
        board: 'Ah7d2c',
        grade: 'best',
        gtoScore: 100,
        evLossBb: 0,
        evLossPotPct: 0,
        freqDiffPct: 0,
        actionsJson: '[]',
        spotUrl: '/solutions?strategy_view=strategy',
        starred: true,
        createdAt: 1,
      },
      {
        id: 'h2',
        userId: 'u1',
        sessionId: 's1',
        format: 'Cash',
        potType: 'SRP',
        heroPos: 'BB',
        holeCards: 'QcJd',
        board: 'Kc8h3s',
        grade: 'mistake',
        gtoScore: 55,
        evLossBb: 1.4,
        evLossPotPct: 12,
        freqDiffPct: 35,
        actionsJson: '[]',
        spotUrl: '/solutions?strategy_view=strategy',
        starred: false,
        createdAt: 2,
      },
    ]

    expect(parseCards('AsKs')).toEqual([
      { rank: 'A', suit: 's' },
      { rank: 'K', suit: 's' },
    ])
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AK')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AKs')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[0]!, 'AsKs')).toBe(true)
    expect(matchesSessionHandSearch(sampleHands[1]!, 'AK')).toBe(false)

    expect(filterSessionHands(sampleHands, { grade: 'mistake' }).map((h) => h.id)).toEqual(['h2'])
    expect(filterSessionHands(sampleHands, { heroPos: 'BTN' }).map((h) => h.id)).toEqual(['h1'])
    expect(filterSessionHands(sampleHands, { starredOnly: true }).map((h) => h.id)).toEqual(['h1'])
    expect(filterSessionHands(sampleHands, { handSearch: 'qjo' }).map((h) => h.id)).toEqual(['h2'])

    const turnsParsed = parseHandTurns({
      ...sampleHands[0]!,
      actionsJson: JSON.stringify([
        { street: 'flop', actor: 'BTN', label: 'Bet 33%', code: 'B33', potBb: 12, isHero: true, grade: 'best', evLossBb: 0 },
        { street: 'flop', actor: 'BB', label: 'Call', code: 'C', potBb: 16, isHero: false },
      ]),
    })
    expect(turnsParsed).toHaveLength(2)
    expect(turnsParsed[0]).toMatchObject({ index: 0, street: 'flop', actor: 'BTN', code: 'B33', isHero: true })
    expect(turnsParsed[1]).toMatchObject({ index: 1, street: 'flop', actor: 'BB', code: 'C', isHero: false })
  })

  test('URL deep-link parsing & Solutions link building preserve spot parameters', () => {
    const parsed = parseTrainerUrlParams(
      '?gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3s&preflop_actions=F-F-R2.5-F-F-R7-C&fh_trainer_tables=2&potType=3bet',
    )
    expect(parsed.patch.gametype).toBe('Cash6mGeneral_6mNL25R25')
    expect(parsed.patch.depth).toBe('30')
    expect(parsed.patch.tablesCount).toBe(2)
    expect(parsed.patch.preflopAction).toBe('3bet')
    expect(parsed.patch.specificBoard).toEqual(['Ts', '7h', '3s', '', ''])
    expect(parsed.autoStart).toBe(true)

    const studyUrl = buildSolutionsUrl({
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      board: 'As Kd 7c',
      preflopActions: 'F-F-F-R2.5-F-C',
      flopActions: 'X-B33',
      historySpot: 2,
    })
    expect(studyUrl).toContain('/solutions?')
    expect(studyUrl).toContain('board=AsKd7c')
    expect(studyUrl).toContain('flop_actions=X-B33')
    expect(studyUrl).toContain('strategy_view=strategy')
  })

  test('board dealing preserves sparse pins in their exact flop, turn and river slots', () => {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, street: 'river' as const }
    const board = dealPracticeBoard({ ...settings, specificBoard: ['', 'Kd', '', 'As', '7c'] }, [], () => 0.5)
    expect(board).toEqual([expect.any(String), 'Kd', expect.any(String), 'As', '7c'])
    expect(new Set(board).size).toBe(5)
    const turn = dealPracticeBoard({ ...settings, street: 'turn', specificBoard: ['', '', '', 'As', ''] }, [], () => 0.5)
    expect(turn[3]).toBe('As')
    expect(turn.slice(0, 3)).not.toContain('As')
  })

  test('Board dealing respects texture filters & hero hand dealing respects manual/frequency filters', () => {
    const monotoneSettings = {
      ...DEFAULT_TRAINER_SETTINGS,
      street: 'flop' as const,
      suitClass: 'monotone' as const,
    }
    const monoBoard = dealPracticeBoard(monotoneSettings, [])
    expect(monoBoard).toHaveLength(3)
    expect(classifyFlopBoard(monoBoard).suitClass).toBe('monotone')

    const pairedSettings = {
      ...DEFAULT_TRAINER_SETTINGS,
      street: 'turn' as const,
      pairClass: 'paired' as const,
    }
    const pairedBoard = dealPracticeBoard(pairedSettings, [])
    expect(pairedBoard).toHaveLength(4)
    expect(classifyFlopBoard(pairedBoard.slice(0, 3)).pairClass).toBe('paired')

    const solved = solveCustomSpotInBrowser({
      board: 'AsKd7c',
      pot: 5.5,
      stack: 97,
      oopRange: 'AA,KK,QQ,AKs,AQs',
      ipRange: 'AA,KK,QQ,JJ,AKs',
      betSizes: [33, 75],
      iterations: 60,
      actor: 'OOP',
    })
    const spot: SpotSolutionPayload = {
      spotKey: 'test',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'flop',
      board: 'AsKd7c',
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      stackBb: 97,
      exactPrecomputed: false,
      actions: solved.actions,
      heroRangeCount: 50,
      villainRangeCount: 50,
      avgEv: solved.avgEv,
      avgEq: solved.avgEq,
      avgEqr: solved.avgEqr,
      matrix: solved.matrix,
      combos: solved.combos,
      breakdown: solved.breakdown,
      blockers: solved.blockers,
    }

    const manualHero = dealHeroHand(
      { ...DEFAULT_TRAINER_SETTINGS, handsMode: 'manual', manualHands: ['QQ'] },
      spot,
      ['As', 'Kd', '7c'],
    )
    expect(manualHero[0][0]).toBe('Q')
    expect(manualHero[1][0]).toBe('Q')
    expect(new Set([...manualHero, 'As', 'Kd', '7c']).size).toBe(5)
  })

  test('RNG dice (0-100) maps cumulative GTO frequencies so best move depends on dice bucket', () => {
    const actions: SpotSolutionPayload['actions'] = [
      { code: 'X', label: 'Check', kind: 'check', totalFreq: 0.3, combosCount: 10 },
      { code: 'B33', label: 'Bet 1.8', sizeBb: 1.8, kind: 'bet', totalFreq: 0.5, combosCount: 20 },
      { code: 'B75', label: 'Bet 4.1', sizeBb: 4.1, kind: 'bet', totalFreq: 0.2, combosCount: 8 },
    ]
    const probs = { X: 0.3, B33: 0.5, B75: 0.2 }
    const actionEvs = { X: 2.1, B33: 2.2, B75: 2.05 }

    expect(resolveRngTargetAction(actions, probs, 10, 'large')?.code).toBe('X')
    expect(resolveRngTargetAction(actions, probs, 45, 'large')?.code).toBe('B33')
    expect(resolveRngTargetAction(actions, probs, 90, 'large')?.code).toBe('B75')

    const spot: SpotSolutionPayload = {
      spotKey: 'rng-test',
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      street: 'flop',
      board: 'Ts7h3s',
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      actorPos: 'BB',
      villainPos: 'BTN',
      potType: 'SRP',
      potBb: 5.5,
      stackBb: 97,
      exactPrecomputed: true,
      actions,
      heroRangeCount: 38,
      villainRangeCount: 38,
      avgEv: 2.1,
      avgEq: 0.52,
      avgEqr: 1.0,
      matrix: {
        AKs: { hand: 'AKs', combos: 4, reach: 1, ev: 2.2, eq: 0.56, eqr: 1.05, probs, actionEvs },
      },
      combos: [
        {
          combo: 'AsKs',
          hand: 'AKs',
          weight: 1,
          ev: 2.2,
          eq: 0.56,
          eqr: 1.05,
          probs,
          actionEvs,
          handCategory: '高牌',
          drawCategory: '同花听牌',
        },
      ],
      breakdown: [],
      blockers: [],
    }

    // With dice = 10 -> X is best; B75 is non-best
    const g1 = gradeTrainerDecision({
      spot,
      heroHole: ['As', 'Ks'],
      chosenCode: 'X',
      rngMode: 'large',
      rngRoll: 10,
    })
    expect(g1.grade).toBe('best')
    expect(g1.rngTargetCode).toBe('X')

    const g2 = gradeTrainerDecision({
      spot,
      heroHole: ['As', 'Ks'],
      chosenCode: 'B75',
      rngMode: 'large',
      rngRoll: 10,
    })
    expect(g2.grade).not.toBe('best')

    // With dice = 90 -> B75 becomes the mandated best move!
    const g3 = gradeTrainerDecision({
      spot,
      heroHole: ['As', 'Ks'],
      chosenCode: 'B75',
      rngMode: 'large',
      rngRoll: 90,
    })
    expect(g3.grade).toBe('best')
    expect(g3.rngTargetCode).toBe('B75')

    // Frequency input mode grading computes exact EV loss from actionEvs (0 EV loss when mixing equal-EV actions)
    const freqGrade = gradeFrequencyInput({
      spot,
      heroHole: ['As', 'Ks'],
      userFreqs: { X: 30, B33: 50, B75: 20 },
    })
    expect(freqGrade.grade).toBe('best')
    expect(freqGrade.gtoScore).toBe(100)

    const equalEvSpot: SpotSolutionPayload = {
      ...spot,
      matrix: {
        AKs: {
          ...spot.matrix.AKs!,
          actionEvs: { X: 2.2, B33: 2.2, B75: 2.2 },
        },
      },
      combos: [
        {
          ...spot.combos[0]!,
          actionEvs: { X: 2.2, B33: 2.2, B75: 2.2 },
        },
      ],
    }
    const equalEvFreqGrade = gradeFrequencyInput({
      spot: equalEvSpot,
      heroHole: ['As', 'Ks'],
      userFreqs: { X: 100, B33: 0, B75: 0 },
    })
    expect(equalEvFreqGrade.evLossBb).toBe(0)
  })

  test('Range Builder drag-paint undo/redo stack & GTO grading work end-to-end', async () => {
    let h = createRangeHistory({})
    const s1 = paintRangeCell(h.present, 'AA', 'R2.5', 'Raise', 100)
    h = pushRangeSnapshot(h, s1)
    const s2 = paintRangeCell(h.present, 'KK', 'R2.5', 'Raise', 50)
    h = pushRangeSnapshot(h, s2)
    expect(Object.keys(h.present)).toEqual(['AA', 'KK'])

    h = undoRangeHistory(h)
    expect(Object.keys(h.present)).toEqual(['AA'])
    h = undoRangeHistory(h)
    expect(Object.keys(h.present)).toEqual([])
    h = redoRangeHistory(h)
    expect(Object.keys(h.present)).toEqual(['AA'])

    const solved = solveCustomSpotInBrowser({
      board: '',
      pot: 1.5,
      stack: 100,
      oopRange: 'AA,KK,QQ,AKs',
      ipRange: 'AA,KK,QQ',
      iterations: 60,
      actor: 'OOP',
      facingBetBb: 1,
    })
    const mapped = mapUserGridToSpotActions({ AA: { [solved.actions[2]?.code ?? 'C']: 1 } }, solved.actions)
    const origWorker = globalThis.Worker
    ;(globalThis as any).Worker = undefined
    try {
      const grade = await runRangeBuilderGrade(mapped, solved.matrix, 'medium')
      expect(grade.gradedCells).toBe(169)
      expect(grade.accuracyPct).toBeGreaterThanOrEqual(0)
      expect(grade.accuracyPct).toBeLessThanOrEqual(100)
    } finally {
      globalThis.Worker = origWorker
    }
  })

  test('Trainer resolves precomputed spots via /solutions/spot-solution/ and falls back to Browser CFR without /api/solve*', async () => {
    await withPracticeTestApp(async (app) => {
      const requestedUrls: string[] = []
      const origFetch = globalThis.fetch
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        requestedUrls.push(u)
        const rel = u.startsWith('http') ? u : `http://127.0.0.1${u}`
        return app.fetch(new Request(rel, init))
      }) as typeof fetch

      try {
        // Precomputed spot hit
        const hit = await resolveTrainerSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          board: 'AsKd7c',
          historySpot: 0,
          potBb: 5.5,
          stackBb: 97,
          actorPos: 'BB',
          villainPos: 'BTN',
          heroRelPos: 'OOP',
          potType: 'SRP',
        })
        expect(hit.sourceMode).toBe('precomputed')
        expect(hit.spot.exactPrecomputed).toBe(true)

        // Unseen spot falls back to Browser CFR
        const miss = await resolveTrainerSpotSolution({
          gametype: 'Cash6mGeneral_6mNL50R50',
          depth: '100',
          preflopActions: 'F-F-F-R2.5-F-C',
          board: '9c8h2d',
          historySpot: 0,
          potBb: 5.5,
          stackBb: 97,
          actorPos: 'BB',
          villainPos: 'BTN',
          heroRelPos: 'OOP',
          potType: 'SRP',
        })
        expect(miss.sourceMode).toBe('browser-cfr')
        expect(miss.spot.solvedInBrowser).toBe(true)

        // Zero server-side dynamic solver cache calls!
        expect(requestedUrls.some((u) => u.includes('/api/solve'))).toBe(false)
        expect(requestedUrls.some((u) => u.includes('/solutions/spot-solution/'))).toBe(true)
      } finally {
        globalThis.fetch = origFetch
      }
    })
  })

  test('Practice API routes persist drills, hands, totals, sessions, and range-builder attempts cleanly', async () => {
    await withPracticeTestApp(async (app) => {
      // 1. Practice pages return 200 SSR HTML
      for (const p of [
        '/practice/play',
        '/practice/trainer',
        '/practice/range-builder',
        '/practice/drills',
        '/practice/sessions',
        '/practice/stats',
        '/practice/hands?ffph_shortcut_type=3bet',
      ]) {
        const res = await app.fetch(new Request('http://127.0.0.1' + p))
        expect(res.status).toBe(200)
      }

      // 2. Create Drill -> List -> Star -> Delete
      const createDrill = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/drills/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Custom BTN 3bet Drill',
            format: 'Cash',
            tags: ['3bet', 'IP'],
            starred: true,
            config: { gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', potType: '3bet' },
          }),
        }),
      )
      expect(createDrill.status).toBe(201)
      const drill = await createDrill.json()
      expect(drill.name).toBe('Custom BTN 3bet Drill')

      // 3. Create Session -> Record Practice Hand linked to Session -> Query with ffph_shortcut_type -> Check Totals
      const createSess = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/sessions/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: '3bet Session',
            format: 'Cash',
            handsCount: 0,
            movesCount: 0,
            mistakesCount: 0,
            gtoScoreAvg: 0,
            evLossTotal: 0,
            evLossAvg: 0,
            freqDiffAvg: 0,
            gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
          }),
        }),
      )
      expect(createSess.status).toBe(201)
      const sess = await createSess.json()

      const recHand = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/practice-hands/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: sess.id,
            format: 'Cash',
            potType: '3bet',
            heroPos: 'BTN',
            holeCards: 'AsKs',
            board: 'Ts7h3s',
            grade: 'best',
            gtoScore: 100,
            evLossBb: 0,
            evLossPotPct: 0,
            freqDiffPct: 0,
            actions: [{ street: 'flop', actor: 'BTN', label: 'Bet 33%', code: 'B33', potBb: 14.5, isHero: true }],
            spotUrl: '/solutions?strategy_view=strategy',
          }),
        }),
      )
      expect(recHand.status).toBe(201)

      const filteredHands = await (
        await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/?ffph_shortcut_type=3bet'))
      ).json()
      expect(filteredHands.total).toBe(1)
      expect(filteredHands.rows[0].potType).toBe('3bet')

      const totals = await (
        await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/totals/'))
      ).json()
      expect(totals.handsCount).toBe(1)
      expect(totals.byPotType).toHaveLength(6)
      expect(totals.byPotType.find((x: any) => x.potType === '3bet').handsCount).toBe(1)

      // 4. Star & Rename Session
      const patchSess = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/sessions/', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: sess.id, starred: true, name: '3bet Session Renamed' }),
        }),
      )
      expect(patchSess.status).toBe(200)
      const patchSessJson = (await patchSess.json()) as { ok: boolean; session: { name: string; starred: boolean } }
      expect(patchSessJson.session.name).toBe('3bet Session Renamed')
      expect(patchSessJson.session.starred).toBe(true)

      // 4b. Trainer flow: create linked session first -> record 2 hands with sessionId -> verify auto-synced session, drill & hands filter
      const linkedSessRes = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/sessions/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            drillId: drill.id,
            name: drill.name,
            format: 'Cash',
            handsCount: 0,
            movesCount: 0,
            mistakesCount: 0,
            gtoScoreAvg: 0,
            evLossTotal: 0,
            evLossAvg: 0,
            freqDiffAvg: 0,
            gradingCounts: { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
          }),
        }),
      )
      expect(linkedSessRes.status).toBe(201)
      const linkedSess = (await linkedSessRes.json()) as { id: string }

      for (const h of [
        { holeCards: 'AhKh', board: 'As7d2c', grade: 'best', gtoScore: 100, evLossBb: 0, evLossPotPct: 0, freqDiffPct: 0 },
        { holeCards: 'QcJc', board: 'Kc8h3s', grade: 'mistake', gtoScore: 60, evLossBb: 1.5, evLossPotPct: 12, freqDiffPct: 30 },
      ]) {
        const postHand = await app.fetch(
          new Request('http://127.0.0.1/poker/practice/practice-hands/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: linkedSess.id,
              format: 'Cash',
              potType: '3bet',
              heroPos: 'BTN',
              ...h,
              actions: [{ street: 'flop', actor: 'BTN', label: 'Bet', code: 'B33', potBb: 12, isHero: true }],
              spotUrl: '/solutions?strategy_view=strategy',
            }),
          }),
        )
        expect(postHand.status).toBe(201)
      }

      const sessionsAfter = (await (await app.fetch(new Request('http://127.0.0.1/poker/practice/sessions/'))).json()) as {
        results: Array<{
          id: string
          handsCount: number
          movesCount: number
          mistakesCount: number
          gtoScoreAvg: number
          evLossTotal: number
          gradingCounts: Record<string, number>
        }>
      }
      const synced = sessionsAfter.results.find((s) => s.id === linkedSess.id)!
      expect(synced.handsCount).toBe(2)
      expect(synced.movesCount).toBe(2)
      expect(synced.mistakesCount).toBe(1)
      expect(synced.gtoScoreAvg).toBe(80)
      expect(synced.evLossTotal).toBe(1.5)
      expect(synced.gradingCounts).toEqual({ best: 1, correct: 0, inaccuracy: 0, mistake: 1, blunder: 0 })

      const bySessionHands = (await (
        await app.fetch(new Request(`http://127.0.0.1/poker/practice/practice-hands/?sessionId=${linkedSess.id}`))
      ).json()) as { total: number; rows: Array<{ sessionId: string }> }
      expect(bySessionHands.total).toBe(2)
      expect(bySessionHands.rows.every((r) => r.sessionId === linkedSess.id)).toBe(true)

      // 4c. Session Detail SSR route (/practice/sessions/:id) returns HTTP 200 with PracticeSessionDetailView
      const sessionDetailRes = await app.fetch(new Request(`http://127.0.0.1/practice/sessions/${linkedSess.id}`))
      expect(sessionDetailRes.status).toBe(200)
      const sessionDetailHtml = await sessionDetailRes.text()
      expect(sessionDetailHtml).toContain('data-initial-page="practice"')
      expect(sessionDetailHtml).toContain(`data-initial-subpage="sessions/${linkedSess.id}"`)
      expect(sessionDetailHtml).toContain('data-tst="session-detail-view"')
      expect(sessionDetailHtml).toContain(`data-session-id="${linkedSess.id}"`)
      expect(sessionDetailHtml).toContain('← 对局集')

      const missingDetailRes = await app.fetch(new Request('http://127.0.0.1/practice/sessions/non-existent-session'))
      expect(missingDetailRes.status).toBe(200)
      expect(await missingDetailRes.text()).toContain('data-session-id="non-existent-session"')

      const detailAssetRes = await app.fetch(
        new Request('http://127.0.0.1/assets/app/actions/practice/public/practice-session-detail.tsx'),
      )
      expect(detailAssetRes.status).toBe(200)
      expect(detailAssetRes.headers.get('Content-Type')).toContain('javascript')

      const drillsAfter = (await (await app.fetch(new Request('http://127.0.0.1/poker/practice/drills/?type=my'))).json()) as {
        results: Array<{ id: string; handsPlayed: number; avgGtoScore: number }>
      }
      const syncedDrill = drillsAfter.results.find((d) => d.id === drill.id)!
      expect(syncedDrill.handsPlayed).toBe(2)
      expect(syncedDrill.avgGtoScore).toBe(80)

      const totalsAfter = (await (
        await app.fetch(new Request('http://127.0.0.1/poker/practice/practice-hands/totals/'))
      ).json()) as { handsCount: number; evLossTotal: number }
      expect(totalsAfter.handsCount).toBe(3)
      expect(totalsAfter.evLossTotal).toBe(1.5)

      // 5. Range Builder Attempt POST + GET
      const rbSave = await app.fetch(
        new Request('http://127.0.0.1/poker/practice/range-builder/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gametype: 'Cash6mGeneral_6mNL50R50',
            depth: '100',
            spotKey: 'test-spot',
            difficulty: 'easy',
            accuracyPct: 92.4,
            userGrid: { AA: { R2_5: 1 } },
          }),
        }),
      )
      expect(rbSave.status).toBe(201)

      const rbList = await (await app.fetch(new Request('http://127.0.0.1/poker/practice/range-builder/'))).json()
      expect(rbList.attempts).toHaveLength(1)
      expect(rbList.attempts[0].accuracyPct).toBeCloseTo(92.4)
    })
  })

  test('Browser boundary: all files in app/actions/practice/public import strictly from remix/*, routes.ts, or app/**/public/**', () => {
    const dir = join(import.meta.dir, '..', 'app', 'actions', 'practice', 'public')
    const files = readdirSync(dir).filter((f) => /\.(ts|tsx|js|jsx)$/.test(f))
    expect(files.length).toBeGreaterThanOrEqual(8)

    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8')
      const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!)
      for (const spec of imports) {
        const ok =
          spec.startsWith('remix/') ||
          spec === '../../../routes.ts' ||
          spec.startsWith('./') ||
          spec.includes('/public/')
        expect(ok).toBe(true)
      }
      // Ensure ZERO server-side dynamic solver calls exist in practice public UI
      expect(src).not.toContain('/api/solve')
      expect(src).not.toContain('/api/study')
    }
  })

  test('Regression fixes: practice-stats unique SVG keys, HuSng casing, paintRangeCell 3-action sum, showdown 3/4-card boards, and preflop deep links', async () => {
    // M18: unique SVG keys in practice-stats.tsx
    const statsSrc = readFileSync(
      join(import.meta.dir, '..', 'app', 'actions', 'practice', 'public', 'practice-stats.tsx'),
      'utf8',
    )
    expect(statsSrc).toContain('key={`grid-${v}`}')
    expect(statsSrc).toContain('key={`pt-${p.handIndex}`}')

    // H22: HuSng casing consistency across all Practice UI modules
    for (const f of [
      'practice-types.ts',
      'practice-sessions.tsx',
      'practice-hands-ui.tsx',
      'practice-stats.tsx',
      'practice-drill-list.tsx',
      'practice-drill-dialogs.tsx',
    ]) {
      const s = readFileSync(join(import.meta.dir, '..', 'app', 'actions', 'practice', 'public', f), 'utf8')
      expect(s).not.toContain('HuSnG')
      expect(s).toContain('HuSng')
    }

    // H26: paintRangeCell multi-action normalization preserves sum = 1 instead of double-deducting
    let cellState = paintRangeCell({}, 'AKs', 'R2.5', 'Raise', 60)
    cellState = paintRangeCell(cellState, 'AKs', 'C', 'Call', 40)
    cellState = paintRangeCell(cellState, 'AKs', 'R7.5', 'Raise', 50)
    const sum = Object.values(cellState.AKs ?? {}).reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(1, 3)

    // H23: evaluateShowdownWinner handles 3-card and 4-card boards without always returning tie
    const { evaluateShowdownWinner } = await import('../app/actions/practice/public/trainer-engine.ts')
    expect(evaluateShowdownWinner(['Ts', '7h', '3s'], ['As', 'Ad'], ['Ks', 'Kd'])).toBe('hero')
    expect(evaluateShowdownWinner(['Ts', '7h', '3s', '2c'], ['Ks', 'Kd'], ['As', 'Ad'])).toBe('villain')

    // M20: preflop deep links with hero_pos / fh_start_spot=preflop auto-start in preflop
    const pfInit = parseTrainerUrlParams('?fh_start_spot=preflop&preflop_actions=F-F&hero_pos=CO')
    expect(pfInit.patch.startSpot).toBe('preflop')
    expect(pfInit.patch.heroPos).toBe('CO')
    expect(pfInit.autoStart).toBe(true)

    // M22: dealPracticeBoard respects midCard/lowCard filters
    const pinnedBoard = dealPracticeBoard(
      { ...DEFAULT_TRAINER_SETTINGS, street: 'flop', highCard: 'A', midCard: 'T', lowCard: '4' },
      [],
    )
    expect(pinnedBoard).toHaveLength(3)
    expect(classifyFlopBoard(pinnedBoard)).toMatchObject({ highCard: 'A', midCard: 'T', lowCard: '4' })
  })
})
