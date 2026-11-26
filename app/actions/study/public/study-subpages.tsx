import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { CardMini } from '../../../ui/public/icons.tsx'
import { PLO_BUCKETS } from './study-gmf.ts'
import { buildPracticeTrainerHref } from './study-types.ts'

export function PloStudyView(
  handle: Handle<{
    ploMode: 'plo4' | 'plo5'
    onSwitchMode: (mode: 'plo4' | 'plo5') => void
  }>,
) {
  return () => {
    const { ploMode, onSwitchMode } = handle.props
    const rows = PLO_BUCKETS[ploMode]
    const activePloModeId = ploMode === 'plo5' ? 'PLO5Cash6m500zSimpleAI' : 'PLO4Cash6m500zSimpleAI'
    return (
      <section id="study" data-view="study" class="rw-study-shell" aria-label="PLO 解算浏览器">
        <div class="rw-spot-bar">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="rw-toggle-group">
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={ploMode === 'plo4'}
                mix={on('click', () => onSwitchMode('plo4'))}
              >
                PLO4 · 4张底牌
              </button>
              <button
                type="button"
                class="rw-toggle-btn"
                aria-pressed={ploMode === 'plo5'}
                mix={on('click', () => onSwitchMode('plo5'))}
              >
                PLO5 · 5张底牌 <span class="rw-badge-new">新的</span>
              </button>
            </div>
            <div class="rw-surface-2 px-2.5 py-1 flex items-center gap-2 text-[12px]">
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">PLO Cash</span>
              <strong>6Max · 100bb · 500z SimpleAI ({activePloModeId})</strong>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <a href={routes.solutions.index.href()} class="rw-btn rw-btn-sm rw-btn-outline">
              切回 NL Hold'em
            </a>
            <a
              href={buildPracticeTrainerHref({
                gametype: activePloModeId,
                depth: '100',
                board: 'AsKd7c',
                preflopActions: 'F-F-F-R2.5-F-C',
                historySpot: 1,
                actorPos: 'BTN',
                villainPos: 'BB',
              })}
              data-tst="shrtbtn_practice_spot"
              class="rw-btn rw-btn-md rw-btn-primary"
            >
              练习这个场景
            </a>
          </div>
        </div>

        <div class="rw-study-workspace">
          <div class="rw-surface p-4 flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 class="font-heading text-[18px] font-bold text-text-primary">
                  {ploMode.toUpperCase()} 手牌类别矩阵 · Postflop &amp; Preflop Buckets
                </h1>
                <p class="text-[12px] text-text-secondary">
                  覆盖 270,725 组 PLO4 / 2,598,960 组 PLO5 起手组合的分桶 equilibrium 频率与 EV
                </p>
              </div>
              <span class="rw-badge-new border-[var(--clr-plo4)] text-[var(--clr-plo4)]">SimpleAI · 100bb</span>
            </div>

            <div class="rw-data-table-wrap">
              <table class="rw-data-table">
                <thead>
                  <tr>
                    <th>手牌结构桶 (Bucket)</th>
                    <th>分类</th>
                    <th>组合数</th>
                    <th>频率分布</th>
                    <th>过牌/弃牌</th>
                    <th>跟注/Bet 33%</th>
                    <th>加注/Bet 75%</th>
                    <th>EQ</th>
                    <th>EV (bb)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.bucket}>
                      <td class="font-semibold text-text-primary">{r.bucket}</td>
                      <td class="text-text-secondary">{r.category}</td>
                      <td>{r.combos}</td>
                      <td class="min-w-[140px]">
                        <div class="flex h-2.5 w-full overflow-hidden rounded-sm">
                          <span style={{ width: `${r.raiseOrBet75}%`, background: 'var(--clr-R1)' }} />
                          <span style={{ width: `${r.callOrBet33}%`, background: 'var(--clr-X)' }} />
                          <span style={{ width: `${r.checkOrFold}%`, background: 'var(--clr-F)' }} />
                        </div>
                      </td>
                      <td class="text-[var(--clr-F)]">{r.checkOrFold}%</td>
                      <td class="text-[var(--clr-X)]">{r.callOrBet33}%</td>
                      <td class="text-[var(--clr-R1)]">{r.raiseOrBet75}%</td>
                      <td>{r.eq}</td>
                      <td class="text-primary-main font-semibold">{r.ev}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <aside class="flex flex-col gap-3">
            <div class="rw-surface p-4 flex flex-col gap-2.5">
              <h2 class="text-[15px] font-semibold text-text-primary">PLO 公共牌面板预览</h2>
              <div class="rw-felt-box">
                <div class="rw-felt-ring">
                  <div class="text-[11px] text-text-secondary">POT 6.5 BB · {ploMode.toUpperCase()}</div>
                  <div class="flex gap-1">
                    <CardMini rank="A" suit="s" />
                    <CardMini rank="K" suit="d" />
                    <CardMini rank="7" suit="c" />
                  </div>
                </div>
                <div class="rw-felt-seat bottom-2 left-1/2 -translate-x-1/2" data-hero="true">
                  BTN (Hero) · 97bb
                </div>
                <div class="rw-felt-seat top-2 left-1/2 -translate-x-1/2">BB (Villain) · 97bb</div>
              </div>
            </div>
            <div class="rw-surface p-4 flex flex-col gap-2 text-[12px] text-text-secondary">
              <strong class="text-[14px] text-text-primary">PLO 关键策略提示</strong>
              <p>• 双同花（Double Suited）结构相比无同花杂牌具备显著翻后权益实现优势（EQR +14%）。</p>
              <p>• 在底池限注（Pot-Limit）下，坚果顺听牌（Wrap）与同花听牌可高频执行 75%-100% 底池持续下注。</p>
            </div>
          </aside>
        </div>
      </section>
    )
  }
}
