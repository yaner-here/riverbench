import { and, asc, desc, eq, sql } from 'drizzle-orm'

import type {
  GtoBoardUsageItem,
  GtoFlopReportQuery,
  GtoFlopReportRow,
  GtoGameMode,
  GtoGameModeFilter,
  GtoSpotPayload,
  GtoSpotQuery,
} from '../../public/gto-library-types.ts'
import type { IGtoLibraryRepository } from '../interfaces.ts'
import type { GtoDb } from './connection.ts'
import { gtoFlopReports, gtoGameModes, gtoModelSolutions, gtoNodes } from './schema.ts'

const decoder = new TextDecoder('utf-8', { fatal: true })

export class DrizzleGtoLibraryRepository implements IGtoLibraryRepository {
  constructor(private readonly db: GtoDb) {}

  listGameModes(filter?: GtoGameModeFilter): GtoGameMode[] {
    const conds = []
    if (filter?.variant) conds.push(eq(gtoGameModes.variant, filter.variant))
    if (filter?.format) conds.push(eq(gtoGameModes.format, filter.format))
    if (filter?.gameType) conds.push(eq(gtoGameModes.gameType, filter.gameType))
    if (filter?.players) conds.push(eq(gtoGameModes.players, filter.players))
    if (filter?.stackBb) conds.push(eq(gtoGameModes.stackBb, filter.stackBb))
    if (filter?.treeStyle) conds.push(eq(gtoGameModes.treeStyle, filter.treeStyle))

    const rows = conds.length
      ? this.db.select().from(gtoGameModes).where(and(...conds)).all()
      : this.db.select().from(gtoGameModes).all()

    const depthsByMode = new Map<string, number[]>()
    const rootDepths = this.db.selectDistinct({ gametype: gtoNodes.gametype, depth: gtoNodes.depth })
      .from(gtoNodes)
      .where(and(eq(gtoNodes.street, 'preflop'), eq(gtoNodes.preflopActions, ''), eq(gtoNodes.historySpot, 0)))
      .all()
    for (const { gametype, depth } of rootDepths) {
      const available = depthsByMode.get(gametype) ?? []
      available.push(Number(depth))
      depthsByMode.set(gametype, available)
    }

    return rows.map((r) => ({
      id: r.modeKey,
      variant: r.variant as GtoGameMode['variant'],
      format: r.format as GtoGameMode['format'],
      gameType: r.gameType,
      players: r.players,
      stackBb: r.stackBb,
      treeStyle: r.treeStyle as GtoGameMode['treeStyle'],
      stakes: r.stakes,
      openSize: r.openSize,
      cashDrop: r.cashDrop,
      name: r.name,
      isDefault: r.isDefault === 1,
      nodeCount: r.nodeCount,
      spotCount: r.spotCount,
      preflopDepths: (depthsByMode.get(r.modeKey) ?? []).sort((a, b) => a - b),
    }))
  }

  getSpotSolution(query: GtoSpotQuery): GtoSpotPayload | null {
    const flopActions = query.flopActions ?? ''
    const turnActions = query.turnActions ?? ''
    const riverActions = query.riverActions ?? ''
    const board = query.board ?? ''
    const historySpot = query.historySpot ?? 0

    if (query.modelId) {
      const row = this.db.select().from(gtoModelSolutions).where(eq(gtoModelSolutions.modelId, query.modelId)).get()
      if (row) {
        const spot: GtoSpotPayload = JSON.parse(decoder.decode(Bun.zstdDecompressSync(new Uint8Array(row.payloadZstd))))
        if (spot.modelId === query.modelId && spot.gametype === query.gametype && spot.depth === query.depth &&
          spot.board === board && spot.preflopActions === query.preflopActions && spot.flopActions === flopActions &&
          spot.turnActions === turnActions && spot.riverActions === riverActions && spot.historySpot === historySpot) return spot
      }
    }
    const findAtHistorySpot = (index: number) => this.db
      .select()
      .from(gtoNodes)
      .where(
        and(
          eq(gtoNodes.gametype, query.gametype),
          eq(gtoNodes.depth, query.depth),
          eq(gtoNodes.preflopActions, query.preflopActions),
          eq(gtoNodes.flopActions, flopActions),
          eq(gtoNodes.turnActions, turnActions),
          eq(gtoNodes.riverActions, riverActions),
          eq(gtoNodes.board, board),
          eq(gtoNodes.historySpot, index),
        ),
      )
      .get()

    let row = findAtHistorySpot(historySpot)
    // Older flop rows can store the branch under index 0.
    if (!row && historySpot !== 0 && board && turnActions === '' && riverActions === '') {
      row = findAtHistorySpot(0)
    }

    if (!row) return null
    const rawJson = decoder.decode(Bun.zstdDecompressSync(new Uint8Array(row.payloadZstd)))
    return JSON.parse(rawJson) as GtoSpotPayload
  }

  listBoardUsage(gametype: string, depth: string, preflopActions?: string): GtoBoardUsageItem[] {
    const conds = [eq(gtoFlopReports.gametype, gametype), eq(gtoFlopReports.depth, depth)]
    if (preflopActions) conds.push(eq(gtoFlopReports.preflopActions, preflopActions))
    const rows = this.db
      .select()
      .from(gtoFlopReports)
      .where(and(...conds))
      .limit(200)
      .all()

    return rows.map((r) => {
      const freqs = JSON.parse(r.actionFreqsJson) as Record<string, number>
      const checkFreq = freqs.X ?? freqs.check ?? 0
      const cbetFreq = Math.max(0, 1 - checkFreq)
      return {
        flop: r.flop,
        suitClass: r.suitClass,
        spotCount: 1,
        cbetFreq,
        checkFreq,
      }
    })
  }

  listAggregatedReports(query: GtoFlopReportQuery): { rows: GtoFlopReportRow[]; total: number } {
    const conds = [eq(gtoFlopReports.gametype, query.gametype), eq(gtoFlopReports.depth, query.depth)]
    if (query.preflopActions) conds.push(eq(gtoFlopReports.preflopActions, query.preflopActions))
    if (query.suitClass && query.suitClass !== 'all') conds.push(eq(gtoFlopReports.suitClass, query.suitClass))
    if (query.pairClass && query.pairClass !== 'all') conds.push(eq(gtoFlopReports.pairClass, query.pairClass))
    if (query.connClass && query.connClass !== 'all') conds.push(eq(gtoFlopReports.connClass, query.connClass))
    if (query.highCard && query.highCard !== 'all') conds.push(eq(gtoFlopReports.highCard, query.highCard))
    if (query.subset === '25') conds.push(eq(gtoFlopReports.subset25, 1))
    else if (query.subset === '49') conds.push(eq(gtoFlopReports.subset49, 1))
    else if (query.subset === '85') conds.push(eq(gtoFlopReports.subset85, 1))

    const sortDir = query.sortDir === 'asc' ? asc : desc
    const orderCol =
      query.sortBy === 'oopEq'
        ? gtoFlopReports.oopEq
        : query.sortBy === 'ipEq'
          ? gtoFlopReports.ipEq
          : query.sortBy === 'oopEv'
            ? gtoFlopReports.oopEv
            : query.sortBy === 'ipEv'
              ? gtoFlopReports.ipEv
              : gtoFlopReports.flop

    const allRows = this.db
      .select()
      .from(gtoFlopReports)
      .where(and(...conds))
      .orderBy(sortDir(orderCol))
      .all()

    let mapped: GtoFlopReportRow[] = allRows.map((r) => ({
      id: r.id,
      gametype: r.gametype,
      depth: r.depth,
      preflopActions: r.preflopActions,
      flop: r.flop,
      suitClass: r.suitClass as GtoFlopReportRow['suitClass'],
      pairClass: r.pairClass as GtoFlopReportRow['pairClass'],
      connClass: r.connClass as GtoFlopReportRow['connClass'],
      highCard: r.highCard,
      midCard: r.midCard,
      lowCard: r.lowCard,
      subset25: r.subset25 === 1,
      subset49: r.subset49 === 1,
      subset85: r.subset85 === 1,
      oopEq: r.oopEq,
      ipEq: r.ipEq,
      oopEv: r.oopEv,
      ipEv: r.ipEv,
      potBb: r.potBb,
      actionFreqs: JSON.parse(r.actionFreqsJson) as Record<string, number>,
    }))

    if (query.sortBy === 'betFreq' || query.sortBy === 'checkFreq') {
      const dir = query.sortDir === 'asc' ? 1 : -1
      mapped.sort((a, b) => {
        const aCheck = a.actionFreqs.X ?? a.actionFreqs.check ?? 0
        const bCheck = b.actionFreqs.X ?? b.actionFreqs.check ?? 0
        const av = query.sortBy === 'checkFreq' ? aCheck : 1 - aCheck
        const bv = query.sortBy === 'checkFreq' ? bCheck : 1 - bCheck
        return (av - bv) * dir
      })
    }

    const total = mapped.length
    const offset = query.offset ?? 0
    const limit = query.limit ?? 100
    mapped = mapped.slice(offset, offset + limit)
    return { rows: mapped, total }
  }

  hasData(): boolean {
    const countRow = this.db
      .select({ count: sql<number>`count(*)` })
      .from(gtoGameModes)
      .get()
    return (countRow?.count ?? 0) > 0
  }

}
