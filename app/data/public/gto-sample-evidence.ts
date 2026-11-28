import type { GtoSampleEvidence } from '../storage/interfaces.ts'

export function normalizeSampleEvidence(raw: GtoSampleEvidence | undefined): GtoSampleEvidence | undefined {
  if (!raw || typeof raw.modelSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(raw.modelSha256)) return
  if (typeof raw.continuation !== 'string' || !raw.continuation.trim()) return
  if (typeof raw.rangeSource !== 'string' || !raw.rangeSource.trim()) return
  if (!Array.isArray(raw.livePositions) || raw.livePositions.length < 2) return
  if (!raw.livePositions.every((position) => typeof position === 'string' && position.length > 0)) return
  if (new Set(raw.livePositions).size !== raw.livePositions.length) return
  if (!Array.isArray(raw.seeds) || !raw.seeds.length || !raw.seeds.every(Number.isSafeInteger)) return
  if (!Number.isSafeInteger(raw.trainingIterations) || raw.trainingIterations <= 0) return
  if (!Number.isSafeInteger(raw.evaluationIterations) || raw.evaluationIterations <= 0) return
  const finiteNonnegative = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
  if (raw.sampledNashConv !== undefined || raw.utilityUnits !== undefined) {
    if (!finiteNonnegative(raw.sampledNashConv) ||
        (raw.utilityUnits !== 'chips' && raw.utilityUnits !== 'prize_units')) return
  } else if (!finiteNonnegative(raw.sampledNashConvBb100)) return
  return raw
}
