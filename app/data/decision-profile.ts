import * as tf from '@tensorflow/tfjs'

import {
  PROFILE_ACTIONS, PROFILE_STREETS, PROFILE_SIZES, type DecisionProfile, type ProfileDistribution,
  type ProfileFrequency, type ProfileMetrics, type ProfileModel, type ProfileTell,
} from './public/decision-profile-types.ts'
import {
  extractDecisionSamples, PRIVATE_FEATURES, PUBLIC_FEATURES, type DecisionSample,
} from './decision-profile-samples.ts'
import { buildActionLineFilters, buildActionLines } from './decision-profile-lines.ts'
import type { ProfileHand } from './storage/interfaces.ts'

const HIDDEN_UNITS = 16
const BATCH_SIZE = 128
const EPOCHS = 12
const MIN_TELL_HANDS = 12
const ACTION_COUNT = PROFILE_ACTIONS.length

function actionDistribution(samples: DecisionSample[]): ProfileDistribution[] {
  return PROFILE_STREETS.flatMap((street) => [false, true].map((facing) => {
    const counts = PROFILE_ACTIONS.map(() => 0)
    const sizes = PROFILE_SIZES.map(() => 0)
    for (const sample of samples) {
      if (sample.street !== street || sample.facing !== facing) continue
      counts[sample.action]++
      if (sample.size !== null) sizes[sample.size]++
    }
    return { street, facing, counts, sizes }
  })).filter((row) => row.counts.some(Boolean))
}

function wilson(hits: number, total: number): [number, number] {
  const rate = hits / total
  const z = 1.96
  const shift = z * z / total
  const center = (rate + shift / 2) / (1 + shift)
  const radius = z * Math.sqrt((rate * (1 - rate) + shift / 4) / total) / (1 + shift)
  return [Math.max(0, center - radius), Math.min(1, center + radius)]
}

function findTells(samples: DecisionSample[]): ProfileTell[] {
  const groups = new Map<string, {
    context: Omit<ProfileTell, 'action' | 'strong' | 'other'>
    bucket: [Map<string, boolean>, Map<string, boolean>]
    action: ProfileTell['action']
  }>()
  for (const sample of samples) {
    if (sample.street === 'preflop') continue
    const { street, format, tableSize, position, line, pressure, texture, opponents, facing } = sample
    const context = { street, format, tableSize, position, line, pressure, texture: texture + ' · ' + opponents + ' 名对手' }
    const tests: Array<[ProfileTell['action'], boolean]> = []
    if (facing) tests.push(['fold', sample.action === 0])
    if (sample.allowed[3] || sample.allowed[4]) tests.push(['aggression', sample.action >= 3])
    if (sample.size !== null) tests.push(['large', sample.size >= 2])
    for (const [action, hit] of tests) {
      const key = JSON.stringify([context, action])
      let group = groups.get(key)
      if (!group) {
        group = { context, bucket: [new Map(), new Map()], action }
        groups.set(key, group)
      }
      const hands = group.bucket[Number(sample.strong)]
      if (!hands.has(sample.handId)) hands.set(sample.handId, hit)
    }
  }

  const findings: Array<{ tell: ProfileTell; gap: number }> = []
  for (const { context, bucket, action } of groups.values()) {
    const [otherHands, strongHands] = bucket
    if (otherHands.size < MIN_TELL_HANDS || strongHands.size < MIN_TELL_HANDS) continue
    const frequency = (hands: Map<string, boolean>): ProfileFrequency => {
      const hits = [...hands].filter(([, hit]) => hit)
      const examples = (hits.length >= hands.size / 2 ? hits.map(([id]) => id) : [...hands].filter(([, hit]) => !hit).map(([id]) => id))
      return {
        hits: hits.length,
        opportunities: hands.size,
        interval: wilson(hits.length, hands.size),
        exampleIds: examples.slice(-2).reverse(),
      }
    }
    const strong = frequency(strongHands)
    const other = frequency(otherHands)
    const gap = Math.abs(strong.hits / strong.opportunities - other.hits / other.opportunities)
    if (gap < 0.25 || (strong.interval[0] <= other.interval[1] && other.interval[0] <= strong.interval[1])) continue
    findings.push({ tell: { ...context, action, strong, other }, gap })
  }
  return findings.sort((a, b) => b.gap - a.gap).slice(0, 8).map(({ tell }) => tell)
}

function metric(samples: DecisionSample[], probabilities: number[][]): ProfileMetrics {
  let correct = 0
  let loss = 0
  for (const [index, sample] of samples.entries()) {
    const prediction = probabilities[index]
    if (prediction.indexOf(Math.max(...prediction)) === sample.action) correct++
    loss -= Math.log(Math.max(1e-12, prediction[sample.action]))
  }
  return { accuracy: correct / samples.length, logLoss: loss / samples.length }
}

function baseline(train: DecisionSample[], test: DecisionSample[]): ProfileMetrics {
  const groups = new Map<string, number[]>()
  const keyOf = (sample: DecisionSample) => sample.street + '/' + sample.allowed.join('')
  for (const sample of train) {
    const key = keyOf(sample)
    const counts = groups.get(key) ?? [...sample.allowed]
    counts[sample.action]++
    groups.set(key, counts)
  }
  return metric(test, test.map((sample) => {
    const counts = groups.get(keyOf(sample)) ?? sample.allowed
    const total = counts.reduce((sum, count) => sum + count, 0)
    return counts.map((count) => count / total)
  }))
}

function trainModel(train: DecisionSample[], test: DecisionSample[], usePrivate: boolean) {
  const featureNames = usePrivate ? [...PUBLIC_FEATURES, ...PRIVATE_FEATURES] : PUBLIC_FEATURES
  const featureCount = featureNames.length
  const createVariable = (values: () => tf.Tensor) => tf.tidy(() => tf.variable(values()))
  const hiddenKernel = createVariable(() => tf.randomNormal([featureCount, HIDDEN_UNITS], 0, 0.12, 'float32', 71))
  const hiddenBias = createVariable(() => tf.zeros([HIDDEN_UNITS]))
  const outputKernel = createVariable(() => tf.randomNormal([HIDDEN_UNITS, ACTION_COUNT], 0, 0.12, 'float32', 19))
  const outputBias = createVariable(() => tf.zeros([ACTION_COUNT]))
  const variables = [hiddenKernel, hiddenBias, outputKernel, outputBias]
  const optimizer = tf.train.adam(0.008)
  const features = (samples: DecisionSample[]) => tf.tensor2d(samples.map((sample) =>
    usePrivate ? [...sample.publicFeatures, ...sample.privateFeatures] : sample.publicFeatures,
  ))
  const logits = (samples: DecisionSample[]) => {
    const hidden = tf.relu(tf.add(tf.matMul(features(samples), hiddenKernel), hiddenBias))
    const mask = tf.tensor2d(samples.map((sample) => sample.allowed.map((allowed) => allowed ? 0 : -1e6)))
    return tf.add(tf.add(tf.matMul(hidden, outputKernel), outputBias), mask)
  }

  try {
    const order = [...train]
    let seed = 324771
    const epochs = Math.max(EPOCHS, Math.ceil(100 / Math.ceil(order.length / BATCH_SIZE)))
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (let index = order.length - 1; index > 0; index--) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const selected = Math.floor(seed / 2 ** 32 * (index + 1))
        const previous = order[index]
        order[index] = order[selected]
        order[selected] = previous
      }
      for (let start = 0; start < order.length; start += BATCH_SIZE) {
        const batch = order.slice(start, start + BATCH_SIZE)
        optimizer.minimize(() => {
          const labels = tf.oneHot(tf.tensor1d(batch.map(({ action }) => action), 'int32'), ACTION_COUNT)
          return tf.neg(tf.mean(tf.sum(tf.mul(labels, tf.logSoftmax(logits(batch))), 1))) as tf.Scalar
        }, false, variables)
      }
    }

    const probabilities = tf.tidy(() => tf.softmax(logits(test)).arraySync() as number[][])
    const model: ProfileModel = {
      version: 1,
      architecture: 'dense-relu-softmax',
      features: featureNames,
      actions: PROFILE_ACTIONS,
      hiddenUnits: HIDDEN_UNITS,
      parameterCount: variables.reduce((sum, variable) => sum + variable.size, 0),
      weights: {
        hiddenKernel: Array.from(hiddenKernel.dataSync()),
        hiddenBias: Array.from(hiddenBias.dataSync()),
        outputKernel: Array.from(outputKernel.dataSync()),
        outputBias: Array.from(outputBias.dataSync()),
      },
    }
    return { model, probabilities, metrics: metric(test, probabilities) }
  } finally {
    optimizer.dispose()
    variables.forEach((variable) => variable.dispose())
  }
}

export async function buildDecisionProfile(rows: ProfileHand[], matched: number): Promise<DecisionProfile> {
  const hands = rows.toSorted((a, b) => a.playedAt - b.playedAt || a.id.localeCompare(b.id))
    .map(extractDecisionSamples).filter((samples) => samples.length > 0)
  const samples = hands.flat()
  const profile: DecisionProfile = {
    scanned: rows.length, matched, hands: hands.length, decisions: samples.length,
    actionLines: buildActionLines(hands),
    actionLineFilters: buildActionLineFilters(hands),
    distributions: actionDistribution(samples), tells: findTells(samples), fit: null,
  }
  if (hands.length < 30 || samples.length < 60) return profile

  const split = Math.floor(hands.length * 0.8)
  const train = hands.slice(0, split).flat()
  const test = hands.slice(split).flat()
  if (new Set(train.map(({ action }) => action)).size < 2) return profile

  await tf.setBackend('cpu')
  const publicFit = trainModel(train, test, false)
  const fullFit = trainModel(train, test, true)
  const exampleStreets = new Set<string>()
  const examples = test.flatMap(({ handId, street, action }, index) => {
    if (exampleStreets.has(street)) return []
    exampleStreets.add(street)
    return [{ handId, street, action: PROFILE_ACTIONS[action], probabilities: fullFit.probabilities[index] }]
  })
  profile.fit = {
    model: fullFit.model,
    trainingHands: split,
    validationHands: hands.length - split,
    validationDecisions: test.length,
    baseline: baseline(train, test),
    publicModel: publicFit.metrics,
    fullModel: fullFit.metrics,
    examples,
  }
  return profile
}
