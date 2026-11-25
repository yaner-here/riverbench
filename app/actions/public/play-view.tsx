import { clientEntry } from 'remix/component'

import { routeHref } from '../../ui/public/navigation.tsx'

export const WorkbenchPlay = clientEntry(import.meta.url, function WorkbenchPlay() {
  return () => (
    <section id="play" data-view="play" aria-labelledby="play-heading" style="max-inline-size:44rem;padding:2rem 1rem;margin-inline:auto">
      <h1 id="play-heading">本地扑克练习</h1>
      <p>从一手练习开始，或打开已导入的牌谱复盘。</p>
      <ul>
        <li><a href={routeHref('practice', 'trainer')}>进入 GTO 训练器</a></li>
        <li><a href={routeHref('analyze', 'hands')}>打开手牌复盘</a></li>
      </ul>
    </section>
  )
})
