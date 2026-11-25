import type { Handle } from 'remix/component'

export interface LoginPageProps {
  mode?: 'login' | 'register'
  redirectTo?: string
}

export function LoginPage(handle: Handle<LoginPageProps>) {
  return () => {
    const { redirectTo = '/' } = handle.props
    return (
      <section
        class="mx-auto flex min-h-[calc(100vh-120px)] w-full max-w-[460px] flex-col justify-center px-4 py-10"
        data-tst="auth-login-page"
        data-redirect-to={redirectTo}
      >
        <div class="rounded-lg border border-white/10 bg-paper-elevation1 p-6 shadow-elevation-9">
          <div class="mb-5 flex flex-col gap-1.5 text-center">
            <h1 class="font-heading text-[24px] font-semibold text-text-primary">登录 River Workbench</h1>
            <p class="text-[13px] text-text-secondary">
              多用户隔离存储已启用 — 每位用户的手牌分析、练习进度与偏好独立保存于 SQLite。
            </p>
          </div>
          <div id="rw-auth-root" class="flex flex-col gap-4">
            <form action="/auth/login/" method="post" class="flex flex-col gap-3" data-tst="login-form">
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>邮箱</span>
                <input
                  type="email"
                  name="email"
                  required
                  placeholder="player@example.com"
                  class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <label class="flex flex-col gap-1 text-[12px] text-text-secondary">
                <span>密码</span>
                <input
                  type="password"
                  name="password"
                  required
                  placeholder="••••••"
                  class="h-9 rounded-sm border border-white/15 bg-paper-elevation3 px-3 text-[13px] text-text-primary outline-none focus:border-primary-main"
                />
              </label>
              <button
                type="submit"
                class="mt-1 inline-flex h-9 items-center justify-center rounded-sm bg-button-primary-main px-4 text-[13px] font-semibold text-button-primary-contrastText hover:shadow-glow-primary"
                data-tst="btn-login-submit"
              >
                登录
              </button>
            </form>
          </div>
        </div>
      </section>
    )
  }
}
