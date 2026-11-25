import type { Handle } from 'remix/component'

import { LoginGateClient } from '../ui/public/navigation.tsx'

export interface LoginPageProps {
  mode?: 'login' | 'register'
  redirectTo?: string
  initialError?: string
}

export function LoginPage(handle: Handle<LoginPageProps>) {
  return () => {
    const { mode = 'login', redirectTo = '/', initialError } = handle.props
    return <LoginGateClient mode={mode} redirectTo={redirectTo} initialError={initialError} />
  }
}
