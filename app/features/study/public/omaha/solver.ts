import type { StudySeatRanges } from '../../../../data/public/full-tree.ts'
import type { SpotSolutionModel } from '../../../../data/public/spot-solution.ts'
import { gtoSolver, GtoCacheMiss, prepareTableSolve } from '../../../../data/public/gto-solver.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { studyCopy, studySampledProgressLabel } from '../copy.ts'
import { studyPloCopy } from './copy.ts'
import { PLO_SOLVED_SPOT_PRESETS, type PloSolvedSpotPreset } from '../game-modes/catalog.ts'
import { STUDY_PRIMARY_ALGORITHMS, studyLiveMethod, type StudySolverSettings } from '../solver/settings.ts'
import type { NodelockEntry } from '../solver/nodelock.ts'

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
  const { solveStatus } = studyCopy(locale)
  const method = studyLiveMethod(settings, { canSample: true, canSolveHeadsUp: false })
  const algorithm = 'algorithm' in method ? method.algorithm : 'vanilla'
  if (locks?.length && (!previousSpot || Object.entries(meta).some(([key, value]) => key in previousSpot && previousSpot[key as keyof typeof previousSpot] !== value))) {
    throw new Error(studyPloCopy(locale).changedNode)
  }
  const request = prepareTableSolve(meta, { policy: 'algorithm' in method ? cachePolicy : 'only',
    algorithm, sampling: method.kind !== 'full', budget: wasmBudget, seatRanges, locks, lockSource: locks?.length ? previousSpot : undefined })
  if (!('algorithm' in method) && cachePolicy === 'bypass') return { status: solveStatus.headsUpSolverOnly }
  try {
    const result = await gtoSolver.solve(request, { signal, onProgress: () =>
      onProgress(`${solveStatus.running} · ${method.kind === 'full' ? STUDY_PRIMARY_ALGORITHMS[algorithm] : studySampledProgressLabel(algorithm, locale)}`, 'solving') })
    if (!signal.aborted) return { spot: result, status: '', locks: locks ?? [] }
  } catch (error) {
    if (!(error instanceof GtoCacheMiss)) throw error
    return { status: method.kind === 'unavailable' && cachePolicy !== 'only' ? solveStatus[method.reason] :
      edited ? solveStatus.offlineOnly : solveStatus.cacheMiss }
  }
}
