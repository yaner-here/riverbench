import { expect, test } from 'bun:test'
import {
  DICTIONARIES,
  LANG_CHANGE_EVENT,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  setLocale,
  t,
} from '../../../app/ui/public/i18n/i18n.ts'
import { installDomGlobals } from '../../support/dom-globals.ts'

test('switching languages updates visible strings, local preferences and the account', async () => {
  expect(SUPPORTED_LANGUAGES.map((language) => [language.code, language.native])).toEqual([
    ['en', 'English'],
    ['zh', '简体中文'],
  ])
  expect(Object.keys(DICTIONARIES).sort()).toEqual(['en', 'zh'])
  expect(DICTIONARIES.zh['dash.practiceStats']).toBe('站内练习数据')
  expect(DICTIONARIES.en['dash.practiceStats']).toBe('Practice Stats')

  const env = installDomGlobals()
  try {
    await setLocale('en')
    expect(t('nav.play')).toBe('Play')
    expect(env.store.get(LOCALE_STORAGE_KEY)).toBe('en')
    expect(env.doc.documentElement.lang).toBe('en')
    expect(env.dispatched.some((d) => d.type === LANG_CHANGE_EVENT)).toBe(true)
    expect(env.fetchCalls.some((c) => c.url === '/accounts/settings/' && c.body.includes('"en"'))).toBe(true)

    // Restore zh for subsequent SSR checks
    await setLocale('zh', { persistRemote: false })
    expect(t('nav.play')).toBe('游戏')
  } finally {
    env.restore()
  }
})
