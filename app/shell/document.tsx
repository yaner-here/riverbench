import type { ScriptEntry } from 'remix/assets'
import type { Handle } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import { createDefaultAppearancePrefs, type AppearancePrefs } from '../data/public/settings-defaults.ts'
import { appearanceColorVariables } from '../ui/public/preferences/appearance-engine.ts'
import type { PublicUser } from '../data/storage/interfaces.ts'
import { WorkbenchGuide } from '../ui/guide.tsx'
import { isGuideGroup } from '../ui/public/guide/guide-content.ts'
import { localeHtmlLang, t, type LocaleCode, type TranslationKey } from '../ui/public/i18n/i18n.ts'
import { WorkbenchNavigation } from '../ui/public/navigation/navigation.tsx'
import type { WorkbenchPage } from '../ui/public/navigation/routes.ts'
import { AnalyzePage } from '../features/analyze/public/page.tsx'
import { DashboardView } from '../features/dashboard/public/page.tsx'
import { LoginGateClient } from '../features/auth/public/page.tsx'
import { WorkbenchPlay } from '../features/play/public/page.tsx'
import { PracticePage } from '../features/practice/public/page.tsx'
import { StudyPage } from '../features/study/public/page.tsx'
import type { StudyUrlParams } from '../features/study/public/url.ts'
import { UserPage } from '../features/user/public/page.tsx'

export type { WorkbenchPage }

export interface DocumentProps {
  page?: WorkbenchPage
  subpage?: string
  styles?: string
  cfrWorkerHref?: string
  gtoWasmHref?: string
  scriptEntry?: ScriptEntry
  nonce?: string
  studyLocation?: StudyUrlParams
  initialAppearance?: AppearancePrefs
  currentUser?: PublicUser | null
  locale?: LocaleCode
}

const titleKeys = {
  dashboard: 'page.dashboard',
  play: 'page.play',
  study: 'page.study',
  practice: 'page.practice',
  analyze: 'page.analyze',
  user: 'page.user',
  login: 'page.login',
} as const satisfies Record<WorkbenchPage, TranslationKey>

const guideTitleKeys = {
  study: 'help.studyGuide',
  practice: 'help.practiceGuide',
  analyze: 'help.analyzeGuide',
} as const

const SPECULATION_RULES_JSON = JSON.stringify({
  tag: 'riverbench-nav-prefetch',
  prefetch: [
    {
      where: {
        and: [
          { href_matches: '/*' },
          { not: { href_matches: '/login*' } },
          { not: { href_matches: '/api/*' } },
          { not: { href_matches: '/auth/*' } },
          { not: { href_matches: '/accounts/*' } },
          { not: { href_matches: '/hand-history/*' } },
          { not: { href_matches: '/poker/*' } },
          { not: { selector_matches: '[rel~=nofollow], .do-not-prefetch' } },
        ],
      },
      eagerness: 'moderate',
    },
  ],
})

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    const {
      page = 'dashboard',
      subpage = '',
      styles = '/assets/app/ui/public/styles/workbench.css',
      cfrWorkerHref = '/assets/app/data/public/cfr-worker.ts',
      gtoWasmHref = '/assets/app/data/public/river-gto.wasm',
      nonce,
      scriptEntry,
      currentUser = null,
      initialAppearance,
      locale = 'zh',
    } = handle.props
    const appearance = initialAppearance ?? createDefaultAppearancePrefs()
    const guide = subpage === 'guide' && isGuideGroup(page) ? page : null
    const titleKey = guide ? guideTitleKeys[guide] : page === 'login' && subpage === 'register' ? 'page.register' : titleKeys[page]

    return (
      <html
        lang={localeHtmlLang(locale)}
        data-locale={locale}
        data-title-key={titleKey}
        data-theme={appearance.theme}
        data-board-deal-motion={appearance.boardDealMotion}
        style={appearanceColorVariables(appearance)}
      >
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta name="color-scheme" content="dark light" />
          <meta name="text-scale" content="scale" />
          <meta name="description" content={t('page.description', locale)} />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <title>{t(titleKey, locale) + ' - RiverBench'}</title>
          <meta name="rw-cfr-worker" content={cfrWorkerHref} />
          <meta name="rw-gto-wasm" content={gtoWasmHref} />
          <link rel="stylesheet" href={styles} />
          <script type="speculationrules" nonce={nonce}>
            {SPECULATION_RULES_JSON}
          </script>
          {scriptEntry && (
            <>
              <ImportMap value={scriptEntry.importMap} nonce={nonce} />
              {scriptEntry.preloads.map((href) => (
                <link key={href} rel="modulepreload" href={href} nonce={nonce} />
              ))}
              <script type="module" src={scriptEntry.href} nonce={nonce}></script>
            </>
          )}
        </head>
        <body
          class="rw-app-shell min-h-screen"
          data-initial-page={page}
          data-initial-subpage={subpage}
          data-user-email={currentUser?.email ?? ''}
          data-user-tier={currentUser?.subscriptionTier ?? ''}
        >
          {page !== 'login' && <WorkbenchNavigation initialAppearance={initialAppearance} page={page} subpage={subpage} initialLocale={locale} />}
          <main class="rw-main min-w-0">
            {guide ? (
              <WorkbenchGuide active={guide} locale={locale} />
            ) : page === 'login' ? (
              <LoginGateClient mode={subpage === 'register' ? 'register' : 'login'} initialLocale={locale} />
            ) : page === 'dashboard' ? (
              <DashboardView initialLocale={locale} />
            ) : page === 'play' ? (
              <WorkbenchPlay initialLocale={locale} />
            ) : page === 'study' ? (
              <StudyPage active subpage={subpage} initialLocation={handle.props.studyLocation} initialLocale={locale} />
            ) : page === 'practice' ? (
              <PracticePage active subpage={subpage} initialLocale={locale} />
            ) : page === 'analyze' ? (
              <AnalyzePage active subpage={subpage} initialLocale={locale} />
            ) : (
              <UserPage initialAppearance={initialAppearance} section={subpage} initialLocale={locale} />
            )}
          </main>
        </body>
      </html>
    )
  }
}

export { Document as WorkbenchDocument }
