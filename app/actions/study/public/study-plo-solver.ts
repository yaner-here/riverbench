import type { GtoSpotPayload } from '../../../data/public/gto-library-types.ts'
import type { SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import { routes, spotSolutionSearchParams } from '../../../routes.ts'
import type { LocaleCode } from '../../../ui/public/i18n.ts'
import { studyCopy, studyFullTreeLabel } from './study-copy.ts'
import { studyPloCopy } from './study-plo-copy.ts'
import { solveStudyFullTree } from './study-full-tree.ts'
import { PLO_SOLVED_SPOT_PRESETS, type PloSolvedSpotPreset } from './study-gmf.ts'
import { studyReplayAlgorithm, type StudySolverSettings } from './study-solver-settings.ts'
import { createStudySpotPreview, normalizeSpotSolution, type NodelockEntry } from './study-types.ts'

type PloSpotRequest = {
  mode: 'plo4' | 'plo5'
  presetId: string
  customBoard: string
  locks?: NodelockEntry[]
  previousSpot?: SpotSolutionModel
  readSettings: () => StudySolverSettings
  locale: LocaleCode
}

type PloSpotResult = {
  status: string
  spot?: SpotSolutionModel
  locks?: NodelockEntry[]
}

export async function solveStudyPloSpot(
  { mode, presetId, customBoard, locks, previousSpot, readSettings, locale }: PloSpotRequest,
  signal: AbortSignal,
  onProgress: (status: string, phase: 'sampling' | 'solving') => void,
): Promise<PloSpotResult | undefined> {
  const isCustom = presetId === 'custom-river'
  const preset: Omit<PloSolvedSpotPreset, 'id' | 'label'> = isCustom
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
  const meta = { ...preset, gametype, depth: '100' }
  const settings = readSettings()
  const { cache: cachePolicy, algorithm, allowAutoMccfr, wasmBudget } = settings[preset.street]
  if (!locks?.length && cachePolicy !== 'bypass') {
    const q = spotSolutionSearchParams(meta)
    q.set('cache_policy', 'only')
    const res = await fetch(`${routes.workbenchApi.spotSolution.href()}?${q}`, { signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { found: boolean; spot: GtoSpotPayload | null }
    if (signal.aborted) return
    if (data.found && data.spot && (preset.street !== 'preflop' || data.spot.solverSource === 'sampled_mccfr')) {
      return { spot: normalizeSpotSolution(data.spot), status: '' }
    }
  }
  const { solveStatus } = studyCopy(locale)
  if (cachePolicy === 'only') return { status: solveStatus.cacheMiss }
  if (algorithm === 'auto' && !allowAutoMccfr) return { status: solveStatus.autoMccfrUnavailable }
  const fullTree = studyReplayAlgorithm(algorithm)
  onProgress(`${solveStatus.running} · ${studyFullTreeLabel(fullTree, locale)}`, 'solving')
  if (locks?.length && (!previousSpot || previousSpot.board !== meta.board || previousSpot.gametype !== gametype)) {
    throw new Error(studyPloCopy(locale).changedNode)
  }
  const preview = locks?.length ? previousSpot! : createStudySpotPreview(meta)
  const result = await solveStudyFullTree(preview, fullTree, wasmBudget, signal, undefined, locks)
  if (signal.aborted) return
  return { spot: result, status: '', locks: locks ?? [] }
}
