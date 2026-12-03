import type { HandProgressionState } from '../../../../data/public/hand-progression.ts'
import type { LocaleCode } from '../../../../ui/public/i18n/i18n.ts'
import { studyCopy } from '../copy.ts'
import { studyLiveMethod, type StudySolverSettings, type StudyStreet } from './settings.ts'

export function boardStreet(cardCount: number): StudyStreet {
  return cardCount >= 5 ? 'river' : cardCount === 4 ? 'turn' : cardCount === 3 ? 'flop' : 'preflop'
}

export function usesSeatRanges(progression: HandProgressionState): boolean {
  return progression.street === 'preflop' || progression.currentActivePositions.length !== 2
}

export function holdemStudyMethod(
  progression: HandProgressionState,
  settings: StudySolverSettings[StudyStreet],
  street: StudyStreet,
  custom: boolean,
) {
  const replayable = progression.preflop.readyForFlop
  return studyLiveMethod(settings, {
    requiresTableUtility: /pko/i.test(progression.gametype),
    canSample: street === 'preflop' || replayable,
    canSolveHeadsUp: street !== 'preflop' && (progression.currentActivePositions.length === 2 || (!custom && !replayable)),
  })
}

export function customHoldemSolveUnavailable(
  progression: HandProgressionState,
  settings: StudySolverSettings[StudyStreet],
  street: StudyStreet,
  closed: boolean,
  locale: LocaleCode,
): string | undefined {
  const copy = studyCopy(locale).solveStatus
  const openingLimp = progression.preflop.disallowedOpeningLimp
  if (openingLimp) return copy.disallowedLimp(openingLimp)
  const invalidAction = [progression.preflop, progression.flop, progression.turn, progression.river]
    .find((round) => round.invalidAction)?.invalidAction
  if (invalidAction) return copy.invalidAction(invalidAction)
  if (closed || !progression.actorPos) return copy.noDecision
  if (settings.cache === 'only') return copy.offlineOnly
  const method = holdemStudyMethod(progression, settings, street, true)
  if (method.kind === 'unavailable') return copy[method.reason]
}
