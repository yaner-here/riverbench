import { studyAlgorithmOptions, parseStudySolverSettings, type StudyStreet } from '../../../app/features/study/public/solver/settings.ts'
import { expect } from 'bun:test'
import { sleep, type CdpSession } from './chromium.ts'

export async function openStudyRangeSettings(browser: CdpSession) {
  const dialog = '[data-tst="study-range-settings-dialog"][open]'
  if (await browser.eval(`Boolean(document.querySelector('${dialog}'))`)) return
  const opener = '[data-tst="study-range-settings-open"]:enabled'
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline && !(await browser.eval(`Boolean(document.querySelector('${opener}'))`))) await sleep(50)
  await browser.clickSelector(opener)
  expect(await browser.eval(`Boolean(document.querySelector('${dialog}'))`)).toBe(true)
}

export const studyRangeTile = (street: string, seat: string) =>
  `[data-tst="study-range-tile"][data-street="${street}"][data-seat="${seat}"]`
export const studyRangeInput = '[data-tst="study-street-range-input"]'

export async function selectStudyRangeStreet(browser: CdpSession, street: string) {
  const tab = `#study-range-tab-${street}`
  if (await browser.eval(`document.querySelector('${tab}').getAttribute('aria-selected')`) !== 'true') {
    await browser.clickSelector(tab)
  }
}

export async function setStudyStreetRange(browser: CdpSession, street: string, seat: string, range: string, save = true) {
  await selectStudyRangeStreet(browser, street)
  await browser.clickSelector(studyRangeTile(street, seat))
  await browser.eval(`(() => {
    const input = document.querySelector('${studyRangeInput}');
    input.value = ${JSON.stringify(range)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  const saveButton = '[data-tst="study-range-save"]:enabled'
  if (save && await browser.eval(`Boolean(document.querySelector('${saveButton}'))`)) await browser.clickSelector(saveButton)
}

export async function selectStudyAlgorithm(browser: CdpSession, street: string, key: string) {
  const { primary, compact, sampling } = studyAlgorithmOptions(parseStudySolverSettings({ [street]: { algorithm: key } })[street as StudyStreet].algorithm)
  await browser.clickSelector(`#study-solver-tab-${street}`)
  await browser.clickSelector(`[data-tst="study-${street}-algorithm-${primary}"]`)
  for (const [mode, enabled] of [['compact', compact], ['sampling', sampling]] as const) {
    const selector = `[data-tst="study-${street}-${mode}"]`
    if (await browser.eval(`document.querySelector('${selector} input').checked`) !== enabled)
      await browser.clickSelector(selector)
  }
}

export async function configureStudySolver(browser: CdpSession, entries: Record<string, string>) {
  if (await browser.eval(`Boolean(document.querySelector('[data-tst="study-range-settings-dialog"][open]'))`)) {
    await browser.clickSelector('[data-tst="study-range-settings-close"]')
  }
  await browser.clickSelector('[data-tst="study-solver-settings-open"]')
  for (const [name, value] of Object.entries(entries)) {
    if (name.endsWith('-algorithm')) {
      await selectStudyAlgorithm(browser, name.split('-')[0]!, value)
      continue
    }
    const numeric = name.includes('-wasm-')
    const option = numeric ? `input[name="${name}"]` : `[data-tst="study-${name}-${value}"]`
    const tabId = await browser.eval<string | null>(`document.querySelector(${JSON.stringify(option)})
      ?.closest('[role="tabpanel"][hidden]')?.getAttribute('aria-labelledby') ?? null`)
    if (tabId) await browser.clickSelector(`#${tabId}`)
    if (numeric) {
      await browser.eval(`document.querySelector(${JSON.stringify(option)}).value = ${JSON.stringify(value)}`)
    } else await browser.clickSelector(option)
  }
  await browser.clickSelector('[data-tst="study-solver-settings-apply"]')
}
