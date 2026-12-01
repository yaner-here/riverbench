import type { Handle, RemixNode } from 'remix/component'
import { getLocale, LANG_CHANGE_EVENT, type LocaleCode } from './i18n.ts'

export function watchLocale(
  handle: Pick<Handle, 'queueTask' | 'signal' | 'update'>,
  initialLocale: LocaleCode = 'zh',
): () => LocaleCode {
  let locale = initialLocale

  handle.queueTask(() => {
    if (typeof window === 'undefined' || handle.signal.aborted) return
    const refresh = () => {
      const next = getLocale()
      if (next === locale) return
      locale = next
      void handle.update()
    }
    window.addEventListener(LANG_CHANGE_EVENT, refresh, { signal: handle.signal })
    refresh()
  })

  return () => locale
}

export function LocaleScope(handle: Handle<{ locale: LocaleCode; children?: RemixNode }, LocaleCode>) {
  return () => {
    handle.context.set(handle.props.locale)
    return handle.props.children
  }
}

export function getUiLocale(handle: Pick<Handle, 'context'>): LocaleCode {
  return handle.context.get(LocaleScope) ?? getLocale()
}
