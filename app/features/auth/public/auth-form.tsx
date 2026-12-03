import { attrs, on, ref } from 'remix/component'
import type { Handle, Dispatched } from 'remix/component'
import { routes } from '../../../routes.ts'
import type { TranslationKey } from '../../../ui/public/i18n/i18n.ts'

type AuthModeTabsProps = {
  tr: (key: TranslationKey) => string
  onAuthTabKeyDown: (event: KeyboardEvent) => void
  isRegister: boolean
  switchAuthTab: (next: 'login' | 'register', focusTab?: boolean) => void
  setLoginTabElRef: (el: HTMLButtonElement) => void
  setRegisterTabElRef: (el: HTMLButtonElement) => void
}

export function AuthModeTabs(handle: Handle<AuthModeTabsProps>) {
  return () => {
    const { tr, onAuthTabKeyDown, isRegister, switchAuthTab, setLoginTabElRef, setRegisterTabElRef } = handle.props

    return (
      <div
        class="mb-5 grid grid-cols-2 gap-1 rounded-md bg-white/[0.06] p-1"
        role="tablist"
        aria-label={tr('auth.mode')}
        mix={on('keydown', (e) => onAuthTabKeyDown(e))}
      >
        <button
          id="auth-tab-login"
          type="button"
          role="tab"
          tabIndex={!isRegister ? 0 : -1}
          aria-selected={!isRegister}
          data-tst="auth-tab-login"
          class={
            'h-8 rounded-sm text-[13px] font-semibold transition ' +
            (!isRegister ? 'bg-white/15 text-text-primary' : 'text-text-secondary hover:text-text-primary')
          }
          mix={[
            ref(setLoginTabElRef),
            on('click', () => switchAuthTab('login')),
          ]}
        >
          {tr('page.login')}
        </button>
        <button
          id="auth-tab-register"
          type="button"
          role="tab"
          tabIndex={isRegister ? 0 : -1}
          aria-selected={isRegister}
          data-tst="auth-tab-register"
          class={
            'h-8 rounded-sm text-[13px] font-semibold transition ' +
            (isRegister ? 'bg-white/15 text-text-primary' : 'text-text-secondary hover:text-text-primary')
          }
          mix={[
            ref(setRegisterTabElRef),
            on('click', () => switchAuthTab('register')),
          ]}
        >
          {tr('page.register')}
        </button>
      </div>
    )
  }
}

type AuthFormProps = {
  tr: (key: TranslationKey) => string
  isRegister: boolean
  actionUrl: string
  email: string
  password: string
  displayName: string
  performAuth: (endpoint: string, payload: { email: string; password: string; displayName?: string; }, redirectTo: string) => Promise<void>
  redirectTo: string
  showPassword: boolean
  errorMsg: string
  statusMsg: string
  busy: boolean
  onDisplayNameInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onEmailInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onPasswordInput: (e: Dispatched<Event, HTMLInputElement>) => void
  onShowPasswordClick: () => void
}

export function AuthForm(handle: Handle<AuthFormProps>) {
  return () => {
    const {
      tr,
      isRegister,
      actionUrl,
      email,
      password,
      displayName,
      performAuth,
      redirectTo,
      showPassword,
      errorMsg,
      statusMsg,
      busy,
      onDisplayNameInput,
      onEmailInput,
      onPasswordInput,
      onShowPasswordClick,
    } = handle.props

    return (
      <div
        id="rw-auth-root"
        role="tabpanel"
        aria-labelledby={isRegister ? 'auth-tab-register' : 'auth-tab-login'}
        class="flex flex-col gap-4"
      >
        <form
          action={actionUrl}
          method="post"
          class="flex flex-col gap-3"
          data-tst={isRegister ? 'register-form' : 'login-form'}
          mix={on('submit', (e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            const formEmail = String(fd.get('email') ?? email).trim()
            const formPassword = String(fd.get('password') ?? password)
            const formDisplay = String(fd.get('displayName') ?? displayName).trim()
            void performAuth(
              actionUrl,
              isRegister
                ? { email: formEmail, password: formPassword, displayName: formDisplay || undefined }
                : { email: formEmail, password: formPassword },
              redirectTo,
            )
          })}
        >
          {isRegister ? (
            <label class="flex flex-col gap-1 text-[12px] text-text-secondary" for="auth-display-name">
              <span>{tr('auth.displayName')}</span>
              <input
                id="auth-display-name"
                type="text"
                name="displayName"
                autocomplete="nickname"
                value={displayName}
                placeholder="SharkPlayer"
                class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={[
                  attrs({ enterkeyhint: 'next' } as Record<string, string>),
                  on('input', onDisplayNameInput),
                ]}
              />
            </label>
          ) : null}

          <label class="flex flex-col gap-1 text-[12px] text-text-secondary" for="auth-email">
            <span>{tr('auth.email')}</span>
            <input
              id="auth-email"
              type="email"
              name="email"
              autocomplete={isRegister ? 'email' : 'username'}
              required
              value={email}
              placeholder="player@example.com"
              class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
              mix={[
                attrs({ spellcheck: 'false', enterkeyhint: 'next' } as Record<string, string>),
                on('input', onEmailInput),
              ]}
            />
          </label>

          <div class="flex flex-col gap-1 text-[12px] text-text-secondary">
            <label for="auth-password">{tr('auth.password')}</label>
            <div class="relative flex items-center">
              <input
                id="auth-password"
                name="password"
                autocomplete={isRegister ? 'new-password' : 'current-password'}
                required
                minLength={isRegister ? 6 : undefined}
                value={password}
                placeholder={isRegister ? tr('auth.minimumPasswordLength') : '••••••'}
                class="h-9 w-full rounded-sm border border-white/15 bg-paper-elevation3 pr-14 pl-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main focus:border-primary-main"
                mix={[
                  attrs({ type: showPassword ? 'text' : 'password', enterkeyhint: 'done' } as Record<string, string>),
                  on('input', onPasswordInput),
                ]}
              />
              <button
                type="button"
                data-tst="btn-toggle-password"
                aria-pressed={showPassword}
                aria-label={tr(showPassword ? 'auth.hidePassword' : 'auth.showPassword')}
                class="absolute right-1.5 rounded-xs px-2 py-1 text-[11px] font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary-main"
                mix={on('click', onShowPasswordClick)}
              >
                {tr(showPassword ? 'auth.hide' : 'auth.show')}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <p role="alert" class="rounded-sm border border-error-main/40 bg-error-main/10 px-3 py-2 text-[12px] text-error-light">
              {errorMsg}
            </p>
          ) : null}
          {statusMsg ? (
            <p role="status" class="rounded-sm border border-primary-main/30 bg-primary-main/10 px-3 py-2 text-[12px] text-primary-main">
              {statusMsg}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            class="mt-1 rw-btn rw-btn-md rw-btn-primary"
            data-tst="btn-login-submit"
          >
            {tr(busy ? 'auth.processing' : isRegister ? 'auth.registerSubmit' : 'auth.loginSubmit')}
          </button>
        </form>

        {/* 1-Click Seeded Demo Account */}
        <div class="border-t border-white/10 pt-4">
          <div class="mb-2.5 flex items-center justify-between text-[11px] text-text-secondary">
            <span>{tr('auth.demo')}</span>
            <span class="text-primary-main">{tr('auth.eliteUnlocked')}</span>
          </div>
          <div class="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy}
              data-tst="btn-demo-login"
              class="flex w-full items-center justify-between gap-2 rounded-sm border border-white/10 bg-paper-elevation2 px-3.5 py-2.5 text-left transition hover:border-primary-main/50 hover:bg-paper-elevation3"
              mix={on('click', () => {
                void performAuth(
                  routes.workbenchApi.authLogin.href(),
                  { email: 'player@example.com', password: 'player123' },
                  redirectTo,
                )
              })}
            >
              <span class="text-[13px] font-semibold text-text-primary">{tr('auth.demoLogin')}</span>
              <span class="text-[12px] text-text-secondary">player@example.com</span>
            </button>
          </div>
        </div>
      </div>
    )
  }
}
