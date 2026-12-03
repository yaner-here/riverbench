import { clientEntry, type Handle } from 'remix/component'

import { routeHref } from '../../../ui/public/navigation/routes.ts'
import type { LocaleCode } from '../../../ui/public/i18n/i18n.ts'
import { watchLocale } from '../../../ui/public/i18n/locale-scope.tsx'

export const WorkbenchPlay = clientEntry(import.meta.url, function WorkbenchPlay(handle: Handle<{ initialLocale?: LocaleCode }>) {
  const locale = watchLocale(handle, handle.props.initialLocale)
  return () => {
    const chinese = locale() === 'zh'
    return (
    <section id="play" data-view="play" aria-labelledby="play-heading" style="max-inline-size:44rem;padding:2rem 1rem;margin-inline:auto">
      <h1 id="play-heading">{chinese ? '本地扑克练习' : 'Local Poker Practice'}</h1>
      <p>{chinese ? '从一手练习开始，或打开已导入的牌谱复盘。' : 'Start a practice hand or review an imported hand history.'}</p>
      <ul>
        <li><a href={routeHref('practice', 'trainer')}>{chinese ? '进入 GTO 训练器' : 'Open GTO Trainer'}</a></li>
        <li><a href={routeHref('analyze', 'hands')}>{chinese ? '打开手牌复盘' : 'Review Hands'}</a></li>
      </ul>
    </section>
    )
  }
})
