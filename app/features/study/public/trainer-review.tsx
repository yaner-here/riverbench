import type { Handle } from 'remix/component'
import { readTrainerReview } from '../../../data/public/trainer-review.ts'
import type { LocaleCode } from '../../../data/public/locale.ts'
import { CardMini, parseCardCode } from '../../../ui/public/icons.tsx'
import { formatPracticeAction } from '../../practice/public/copy.ts'
import type { StudyUrlParams } from './url.ts'

export function TrainerReview(handle: Handle<{ location: StudyUrlParams; locale: LocaleCode }>) {
  let review: ReturnType<typeof readTrainerReview>
  let workspaceHref = ''
  handle.queueTask(() => {
    const load = () => {
      review = readTrainerReview(window.location.hash)
      const url = new URL(window.location.href)
      url.searchParams.delete('trainer_review')
      workspaceHref = url.pathname + url.search
      void handle.update()
    }
    load()
    window.addEventListener('hashchange', load, { signal: handle.signal })
  })
  return () => {
    const { location, locale } = handle.props
    const text = (zh: string, en: string) => locale === 'zh' ? zh : en
    const cards = (codes: string[]) => codes.map(card => <CardMini key={card} {...parseCardCode(card)} />)
    const board = location.board.match(/../g) ?? []
    const line = [
      [text('翻前', 'Preflop'), location.preflopActions], [text('翻牌', 'Flop'), location.flopActions],
      [text('转牌', 'Turn'), location.turnActions], [text('河牌', 'River'), location.riverActions],
    ].filter(([, actions]) => actions)
    return <section id="study" class="rw-surface p-4 flex flex-col gap-3" data-tst="trainer-decision-review">
      <h1 class="text-lg font-semibold">{text('训练决策复盘', 'Training decision review')}</h1>
      {review ? <>
        <div class="flex items-center flex-wrap gap-2">
          <strong>{review.hero}</strong>{cards(review.hole)}
          <span>{text('对阵', 'vs')} {review.villain} · {review.potType}</span>
          {board.length ? cards(board) : <span>{text('翻前', 'Preflop')}</span>}
        </div>
        <div>{text('决策前底池', 'Pot before action')} {review.pot} BB · {text('待跟注', 'To call')} {review.toCall} BB
          {' · '}{review.hero} {review.heroStack} BB / {review.villain} {review.villainStack} BB</div>
        <h2 class="font-semibold">{text('本题评分策略', 'Strategy used for grading')}</h2>
        <div>{review.source === 'precomputed' ? text('预计算 GTO 库', 'Offline GTO library') : text('浏览器求解', 'Browser solve')}
          {' · '}{review.granularity === 'combo' ? text('底牌组合', 'Exact combo') : text('手型均值', 'Hand-class average')}</div>
        <table class="text-left tabular-nums"><thead><tr><th>{text('行动', 'Action')}</th><th>{text('频率', 'Frequency')}</th><th>EV (BB)</th></tr></thead>
          <tbody>{review.actions.map(a => <tr key={a.label}><td>{formatPracticeAction(a.label, locale)}</td>
            <td>{(100 * a.probability).toFixed(1)}%</td><td>{a.ev.toFixed(2)}</td></tr>)}</tbody></table>
        {line.length > 0 ? <div>{line.map(([street, actions]) => <p key={street}>{street} · {actions}</p>)}</div> : null}
        <details><summary>{text('求解模型与各座位范围', 'Solution and seat ranges')}</summary>
          {review.algorithm ? <p>{text('算法', 'Algorithm')} · {review.algorithm}</p> : null}
          <p class="break-all">{review.solutionId}</p>
          {Object.entries(review.ranges).map(([seat, range]) => <p class="break-all" key={seat}>{seat} · {range}</p>)}
        </details>
      </> : <p role="status">{workspaceHref ? text('链接缺少有效的训练决策记录。', 'The decision record in this link is missing or invalid.') : text('正在读取训练决策…', 'Loading decision…')}</p>}
      {workspaceHref ? <a class="rw-btn rw-btn-outline self-start" href={workspaceHref}>{text('在学习工作区打开行动线', 'Explore the action line in Study')}</a> : null}
    </section>
  }
}
