import type { StudySeatRanges } from '../../../../data/public/full-tree.ts'
import type { GtoSpotPayload } from '../../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import { routes, spotSolutionSearchParams } from '../../../../routes.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { studyCopy, studySampledProgressLabel } from '../copy.ts'
import { studyPloCopy } from './copy.ts'
import { solveStudyFullTree } from '../solver/full-tree.ts'
import { PLO_SOLVED_SPOT_PRESETS, type PloSolvedSpotPreset } from '../game-modes/catalog.ts'
import { studyLiveMethod, type StudySolverSettings } from '../solver/settings.ts'
import type { NodelockEntry } from '../solver/nodelock.ts'
import { createStudySpotPreview, normalizeSpotSolution } from '../spot/solution-model.ts'

type PloSpotRequest = {
  mode: 'plo4' | 'plo5'
  presetId: string
  customBoard: string
  locks?: NodelockEntry[]
  previousSpot?: SpotSolutionModel
  seatRanges?: StudySeatRanges
  readSettings: () => StudySolverSettings
  locale: LocaleCode
}

type PloSpotResult = {
  status: string
  spot?: SpotSolutionModel
  locks?: NodelockEntry[]
}

export function studyPloNode(mode: PloSpotRequest['mode'], presetId: string, customBoard: string) {
  const preset: Omit<PloSolvedSpotPreset, 'id' | 'label'> = presetId === 'custom-river'
    ? {
        street: 'river',
        board: customBoard,
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: 'X-X',
        turnActions: 'X-X',
        riverActions: '',
        historySpot: 0,
      }
    : PLO_SOLVED_SPOT_PRESETS.find((item) => item.id === presetId) ?? PLO_SOLVED_SPOT_PRESETS[0]!
  const gametype = mode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
  return { ...preset, gametype, depth: '100' }
}

export async function solveStudyPloSpot(
  { mode, presetId, customBoard, locks, previousSpot, seatRanges, readSettings, locale }: PloSpotRequest,
  signal: AbortSignal,
  onProgress: (status: string, phase: 'sampling' | 'solving') => void,
): Promise<PloSpotResult | undefined> {
  const meta = studyPloNode(mode, presetId, customBoard)
  const settings = readSettings()[meta.street]
  const { cache: cachePolicy, wasmBudget } = settings
  const edited = seatRanges && Object.values(seatRanges).some((range) => range.trim())
  if (!edited && !locks?.length && cachePolicy !== 'bypass') {
    const q = spotSolutionSearchParams(meta)
    q.set('cache_policy', 'only')
    const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q}`, { signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { found: boolean; spot: GtoSpotPayload | null }
    if (signal.aborted) return
    if (data.found && data.spot && (meta.street !== 'preflop' || data.spot.solverSource === 'sampled_mccfr')) {
      return { spot: normalizeSpotSolution(data.spot), status: '' }
    }
  }
  const { solveStatus } = studyCopy(locale)
  if (cachePolicy === 'only') return { status: edited ? solveStatus.offlineOnly : solveStatus.cacheMiss }
  const method = studyLiveMethod(settings, { canSample: true, canSolveHeadsUp: false })
  if (method.kind === 'unavailable') return { status: solveStatus[method.reason] }
  if (method.kind === 'heads-up') return { status: solveStatus.headsUpSolverOnly }
  const fullTree = method.algorithm
  onProgress(`${solveStatus.running} · ${studySampledProgressLabel(fullTree, locale)}`, 'solving')
  if (locks?.length && (!previousSpot || previousSpot.board !== meta.board || previousSpot.gametype !== meta.gametype)) {
    throw new Error(studyPloCopy(locale).changedNode)
  }
  const preview = locks?.length ? previousSpot! : createStudySpotPreview(meta)
  const result = await solveStudyFullTree(preview, fullTree, wasmBudget, signal, undefined, locks, seatRanges)
  if (signal.aborted) return
  return { spot: result, status: '', locks: locks ?? [] }
}
