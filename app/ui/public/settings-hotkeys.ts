export const replayArrowKeysKey = 'rw-v1-analyze-replay-arrow-keys'
export const replayArrowKeysChange = 'workbench:analyze-replay-arrow-keys'
export const studyActionRailKeysKey = 'rw-v1-study-action-rail-keys'
export const studyActionRailKeysChange = 'workbench:study-action-rail-keys'

function arrowKeysPreference(key: string, target: string, change: string) {
  let inPagePreference: boolean | undefined

  function load(storage: Pick<Storage, 'getItem'>): boolean {
    return storage.getItem(key) !== 'off'
  }

  function save(storage: Pick<Storage, 'setItem'>, enabled: boolean) {
    storage.setItem(key, enabled ? 'on' : 'off')
  }

  function current(): boolean {
    if (inPagePreference !== undefined) return inPagePreference
    try {
      return typeof window === 'undefined' || load(window.localStorage)
    } catch {
      return true
    }
  }

  function apply(enabled: boolean, { persist = true } = {}): boolean {
    inPagePreference = enabled
    let saved = false
    if (persist) {
      try {
        save(window.localStorage, enabled)
        saved = true
      } catch {}
    }
    if (typeof document !== 'undefined') {
      // Dispatch to mounted controls so detached surfaces need no global listener.
      for (const control of Array.from(document.querySelectorAll(target))) {
        control.dispatchEvent(new CustomEvent(change, { detail: enabled }))
      }
    }
    return saved
  }

  return { load, save, current, apply }
}

const {
  load: loadReplayArrowKeys,
  save: saveReplayArrowKeys,
  current: currentReplayArrowKeys,
  apply: applyReplayArrowKeys,
} = arrowKeysPreference(replayArrowKeysKey, '[data-analyze-replay-arrow-keys]', replayArrowKeysChange)

const {
  load: loadStudyActionRailKeys,
  save: saveStudyActionRailKeys,
  current: currentStudyActionRailKeys,
  apply: applyStudyActionRailKeys,
} = arrowKeysPreference(studyActionRailKeysKey, '#actionRail', studyActionRailKeysChange)

export {
  loadReplayArrowKeys,
  saveReplayArrowKeys,
  currentReplayArrowKeys,
  applyReplayArrowKeys,
  loadStudyActionRailKeys,
  saveStudyActionRailKeys,
  currentStudyActionRailKeys,
  applyStudyActionRailKeys,
}
