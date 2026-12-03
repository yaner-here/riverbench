import { clientEntry, type Handle, type Dispatched } from 'remix/component'
import { AuthModeTabs, AuthForm } from './auth-form.tsx'
import { routes } from '../../../routes.ts'
import { isImeComposing } from '../../../ui/public/dialog-utils.ts'
import { type LocaleCode, t, type TranslationKey } from '../../../ui/public/i18n/i18n.ts'
import { watchLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { RiverWordmarkSvg } from '../../../ui/public/icons.tsx'
import { applyAppearancePrefs, loadAppearancePrefs } from '../../../ui/public/preferences/appearance-engine.ts'

export interface LoginGateProps {
  mode?: 'login' | 'register'
  redirectTo?: string
  initialError?: string
  initialLocale?: LocaleCode
}

export const LoginGateClient = clientEntry(
  import.meta.url,
  function LoginGateClient(handle: Handle<LoginGateProps>) {
    const locale = watchLocale(handle, handle.props.initialLocale)
    let activeTab: 'login' | 'register' = handle.props.mode === 'register' ? 'register' : 'login'
    let email = ''
    let displayName = ''
    let password = ''
    let showPassword = false
    let busy = false
    let errorMsg = handle.props.initialError ?? ''
    let statusMsg = ''
    let loginTabEl: HTMLButtonElement | undefined
    let registerTabEl: HTMLButtonElement | undefined

    function switchAuthTab(next: 'login' | 'register', focusTab = false) {
      if (activeTab !== next) {
        activeTab = next
        errorMsg = ''
        showPassword = false
        void handle.update().then(() => {
          if (focusTab) (next === 'login' ? loginTabEl : registerTabEl)?.focus()
        })
      } else if (focusTab) {
        ;(next === 'login' ? loginTabEl : registerTabEl)?.focus()
      }
    }

    function onAuthTabKeyDown(event: KeyboardEvent) {
      if (isImeComposing(event)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      let next: 'login' | 'register' | null = null
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        next = activeTab === 'login' ? 'register' : 'login'
      } else if (event.key === 'Home') {
        next = 'login'
      } else if (event.key === 'End') {
        next = 'register'
      }
      if (!next) return
      event.preventDefault()
      switchAuthTab(next, true)
    }

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      applyAppearancePrefs(loadAppearancePrefs(), { persistRemote: false })
      const params = new URLSearchParams(window.location.search)
      const qMode = params.get('mode')
      const qErr = params.get('error')
      if (qMode === 'register') activeTab = 'register'
      if (qErr === 'invalid_credentials') errorMsg = t('auth.invalidCredentials', locale())
      void handle.update()
    })

    async function performAuth(
      endpoint: string,
      payload: { email: string; password: string; displayName?: string },
      redirectTo: string,
    ) {
      busy = true
      errorMsg = ''
      statusMsg = t(activeTab === 'register' ? 'auth.creatingAccount' : 'auth.verifying', locale())
      void handle.update()
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = (await res.json()) as { error?: string; user?: { email: string } }
        if (!res.ok) {
          throw new Error(res.status === 401 ? t('auth.invalidCredentials', locale())
            : t(activeTab === 'register' ? 'auth.registerFailed' : 'auth.loginFailed', locale()))
        }
        statusMsg = t('auth.welcomeBack', locale()).replace('{email}', data.user?.email ?? payload.email)
        void handle.update()
        window.location.assign(redirectTo || '/')
      } catch (err) {
        errorMsg = err instanceof Error && !(err instanceof TypeError) ? err.message : t('auth.requestFailed', locale())
        statusMsg = ''
      } finally {
        busy = false
        void handle.update()
      }
    }

    return () => {
      const { redirectTo = '/' } = handle.props
      const tr = (key: TranslationKey) => t(key, locale())
      const isRegister = activeTab === 'register'
      const actionUrl = isRegister ? routes.workbenchApi.authRegister.href() : routes.workbenchApi.authLogin.href()

      const onDisplayNameInput = (e: Dispatched<Event, HTMLInputElement>) => {
        displayName = e.currentTarget.value
        void handle.update()
      }
      const onEmailInput = (e: Dispatched<Event, HTMLInputElement>) => {
        email = e.currentTarget.value
        void handle.update()
      }
      const onPasswordInput = (e: Dispatched<Event, HTMLInputElement>) => {
        password = e.currentTarget.value
        void handle.update()
      }
      const onShowPasswordClick = () => {
        showPassword = !showPassword
        void handle.update()
      }

      return (
        <section
          id="login"
          class="relative mx-auto flex min-h-[calc(100vh-80px)] w-full max-w-[460px] flex-col justify-center px-4 py-10"
          data-tst="auth-login-page"
          data-redirect-to={redirectTo}
        >
          <div class="mb-7 flex flex-col items-center gap-3.5 text-center">
            <a href="/" aria-label="RiverBench" class="inline-flex items-center justify-center">
              <RiverWordmarkSvg class="h-11 w-auto shrink-0" />
            </a>
            <span class="rounded-full border border-primary-main/30 bg-primary-main/10 px-4 py-1 text-[14px] font-semibold text-primary-main">
              {tr('auth.subtitle')}
            </span>
          </div>

          <div class="rounded-lg border border-white/10 bg-paper-elevation1 p-6 shadow-elevation-9">
            {/* Segmented Mode Switcher */}
            <AuthModeTabs
              tr={tr}
              onAuthTabKeyDown={onAuthTabKeyDown}
              isRegister={isRegister}
              switchAuthTab={switchAuthTab}
              setLoginTabElRef={(el) => {
                loginTabEl = el
              }}
              setRegisterTabElRef={(el) => {
                registerTabEl = el
              }}
            />

            <div class="mb-4 flex flex-col gap-1 text-center">
              <h1 class="font-heading text-[22px] font-semibold text-text-primary">
                {tr(isRegister ? 'auth.registerTitle' : 'auth.loginTitle')}
              </h1>
              <p class="text-[12px] text-text-secondary">
                {tr(isRegister ? 'auth.registerDescription' : 'auth.loginDescription')}
              </p>
            </div>

            <AuthForm
              tr={tr}
              isRegister={isRegister}
              actionUrl={actionUrl}
              email={email}
              password={password}
              displayName={displayName}
              performAuth={performAuth}
              redirectTo={redirectTo}
              showPassword={showPassword}
              errorMsg={errorMsg}
              statusMsg={statusMsg}
              busy={busy}
              onDisplayNameInput={onDisplayNameInput}
              onEmailInput={onEmailInput}
              onPasswordInput={onPasswordInput}
              onShowPasswordClick={onShowPasswordClick}
            />
          </div>
        </section>
      )
    }
  },
)
