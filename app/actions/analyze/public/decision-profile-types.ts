export const PROFILE_ACTIONS = ['fold', 'check', 'call', 'bet', 'raise'] as const
export const PROFILE_STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export const PROFILE_SIZES = ['< ⅓ 池', '⅓–¾ 池', '¾ 池–1 池', '≥ 1 池', '全下'] as const

export type ProfileAction = typeof PROFILE_ACTIONS[number]
export type ProfileStreet = typeof PROFILE_STREETS[number]

export const PROFILE_ACTION_LABELS = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' } as const
export const PROFILE_STREET_LABELS = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌' } as const

export interface ProfileActionLineGroup {
  hands: number
  ended: number
  otherHands: number
  branches: ProfileActionLine[]
}

export interface ProfileActionLine {
  street: ProfileStreet
  actions: ProfileAction[]
  hands: number
  exampleId: string
  next: ProfileActionLineGroup
}

export interface ProfileIdentity {
  site: string
  nickname: string
  count: number
}

export interface ProfileMetrics {
  accuracy: number
  logLoss: number
}

export interface ProfileModel {
  version: 1
  architecture: 'dense-relu-softmax'
  features: string[]
  actions: readonly ProfileAction[]
  hiddenUnits: number
  parameterCount: number
  weights: { hiddenKernel: number[]; hiddenBias: number[]; outputKernel: number[]; outputBias: number[] }
}

export interface ProfileDistribution {
  street: ProfileStreet
  facing: boolean
  counts: number[]
  sizes: number[]
}

export interface ProfileFrequency {
  hits: number
  opportunities: number
  interval: [number, number]
  exampleIds: string[]
}

export interface ProfileTell {
  street: ProfileStreet
  format: string
  tableSize: number
  position: string
  line: string
  pressure: string
  texture: string
  action: 'fold' | 'aggression' | 'large'
  strong: ProfileFrequency
  other: ProfileFrequency
}

export interface ProfilePrediction {
  handId: string
  street: ProfileStreet
  action: ProfileAction
  probabilities: number[]
}

export interface DecisionProfile {
  scanned: number
  matched: number
  hands: number
  decisions: number
  actionLines: ProfileActionLineGroup
  distributions: ProfileDistribution[]
  tells: ProfileTell[]
  fit: {
    model: ProfileModel
    trainingHands: number
    validationHands: number
    validationDecisions: number
    baseline: ProfileMetrics
    publicModel: ProfileMetrics
    fullModel: ProfileMetrics
    examples: ProfilePrediction[]
  } | null
}
