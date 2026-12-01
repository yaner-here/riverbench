import type { Handle } from 'remix/component'

import { LoginGateClient } from '../ui/public/navigation.tsx'
import type { LocaleCode } from '../ui/public/i18n.ts'

export interface LoginPageProps {
  mode?: 'login' | 'register'
  redirectTo?: string
  initialError?: string
  initialLocale?: LocaleCode
}

export function LoginPage(handle: Handle<LoginPageProps>) {
  return () => {
    const { mode = 'login', redirectTo = '/', initialError, initialLocale } = handle.props
    return <LoginGateClient mode={mode} redirectTo={redirectTo} initialError={initialError} initialLocale={initialLocale} />
  }
}
