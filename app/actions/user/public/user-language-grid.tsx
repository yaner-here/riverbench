import { on } from 'remix/component'
import type { Handle } from 'remix/component'
import { SUPPORTED_LANGUAGES, localeHtmlLang, t, type LocaleCode, type LanguageOption } from '../../../ui/public/i18n.ts'
import { getUserCopy } from './user-copy.ts'

type UserLanguageGridProps = {
  locale: LocaleCode
  onLocaleClick: (l: LanguageOption) => Promise<void>
}

export function UserLanguageGrid(handle: Handle<UserLanguageGridProps>) {
  return () => {
    const { locale, onLocaleClick } = handle.props
    const languageNames = new Intl.DisplayNames(localeHtmlLang(locale), { type: 'language' })
    const activeLabel = getUserCopy(locale).active

    return (
      <div class="rw-surface grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 md:grid-cols-3">
        {SUPPORTED_LANGUAGES.map((l) => {
          const selected = locale === l.code
          return (
            <button
              key={l.code}
              type="button"
              data-tst={`language-card-${l.code}`}
              aria-pressed={selected}
              class={
                'rw-surface-2 flex flex-col gap-1 p-3.5 text-left transition ' +
                (selected ? 'border-primary-main bg-primary-main/10' : 'hover:border-white/25')
              }
              mix={on('click', () => onLocaleClick(l))}
            >
              <div class="flex items-center justify-between gap-2">
                <strong class="text-[14px] text-text-primary">{languageNames.of(l.code) ?? l.name}</strong>
                {l.experimental ? (
                  <span class="rounded-full border border-warning-main/50 bg-warning-main/10 px-1.5 py-0.5 text-[9px] font-semibold text-warning-main uppercase">
                    {t('user.lang.experimental', locale)}
                  </span>
                ) : selected ? (
                  <span class="rw-badge-new">{activeLabel}</span>
                ) : null}
              </div>
              <div class="text-[12px] text-text-secondary" lang={localeHtmlLang(l.code)}>{l.native}</div>
            </button>
          )
        })}
      </div>
    )
  }
}
