export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'zh', name: 'Chinese', native: '简体中文' },
] as const

export type LanguageOption = (typeof SUPPORTED_LANGUAGES)[number]
export type LocaleCode = LanguageOption['code']

export const DEFAULT_LOCALE: LocaleCode = 'zh'
export const LOCALE_COOKIE_NAME = 'rw_locale'

export function isSupportedLocale(code: unknown): code is LocaleCode {
  return SUPPORTED_LANGUAGES.some((language) => language.code === code)
}

export function localeFromCookie(cookie: string | null): LocaleCode | undefined {
  const prefix = LOCALE_COOKIE_NAME + '='
  for (const part of cookie?.split(';') ?? []) {
    const entry = part.trim()
    if (entry.startsWith(prefix)) {
      const value = entry.slice(prefix.length)
      if (isSupportedLocale(value)) return value
    }
  }
}
