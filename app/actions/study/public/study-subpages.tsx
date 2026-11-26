import { on } from 'remix/component'
import type { Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { CardMini, WipOverlay } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import {
  COACHING_SESSIONS,
  PLO_BUCKETS,
  WEEKLY_PRACTICE_ARCHIVE,
  STUDY_PLANS,
  UPCOMING_COACHINGS,
  getStudyPlanBySlug,
} from './study-gmf.ts'
import { buildPracticeTrainerHref } from './study-types.ts'

export function StudyPlanDetailView(handle: Handle<{ slug: string }>) {
  let completedStepsByPlan: Record<string, number[]> = {}

  return () => {
    const plan = getStudyPlanBySlug(handle.props.slug)
    const doneList = completedStepsByPlan[plan.slug] ?? []
    return (
      <section id="study" data-view="study" class="rw-study-container" aria-label={plan.title}>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <a
            href={routes.studyPlans.dashboard.href()}
            class="rw-btn rw-btn-md rw-btn-outline inline-flex items-center gap-1.5"
          >
            <span>← 返回学习计划总览</span>
          </a>
          <div class="flex items-center gap-2">
            <span class="rw-badge-new">{plan.format}</span>
            <span class="rounded-full border border-white/10 bg-paper-elevation3 px-2.5 py-0.5 text-[11px] font-semibold text-text-secondary">
              {plan.tier} · {doneList.length} / {plan.steps} 已完成
            </span>
          </div>
        </div>

        <div class="rw-plan-card bg-paper-elevation1 border border-white/10 rounded-xl p-6">
          <div class="flex flex-col gap-3">
            <span class="text-[12px] font-semibold text-primary-main">{plan.audience}</span>
            <h1 class="font-heading text-[24px] font-bold text-text-primary">{plan.title}</h1>
            <p class="text-[13px] text-text-secondary leading-relaxed">{plan.sub}</p>
            <div class="h-2 w-full overflow-hidden rounded-full bg-paper-elevation4">
              <div
                class="h-full bg-button-primary-main transition-all"
                style={{ width: `${Math.round((doneList.length / plan.steps) * 100)}%` }}
              />
            </div>
            <div class="flex flex-wrap gap-2.5 pt-1">
              <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-md rw-btn-primary">
                开始第一步训练
              </a>
              <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
                打开解算浏览器
              </a>
            </div>
          </div>
          <img src={plan.img} alt={plan.title} class="w-full max-h-[160px] object-contain" />
        </div>

        <div class="flex flex-col gap-2.5">
          <h2 class="font-heading text-[16px] font-semibold text-text-primary">
            课程大纲 · Curriculum ({plan.lessons.length} 节精选核心课 / 共 {plan.steps} 步)
          </h2>
          {plan.lessons.map((lesson) => {
            const done = doneList.includes(lesson.step)
            return (
              <div
                key={lesson.step}
                class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-paper-elevation2 p-4"
              >
                <div class="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-pressed={done}
                    aria-label={`标记第 ${lesson.step} 课完成`}
                    class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-paper-elevation4 text-[11px] font-bold"
                    style={{
                      borderColor: done ? 'var(--palette-primary-main)' : undefined,
                      color: done ? 'var(--palette-primary-main)' : undefined,
                    }}
                    mix={on('click', () => {
                      const cur = new Set(completedStepsByPlan[plan.slug] ?? [])
                      if (cur.has(lesson.step)) cur.delete(lesson.step)
                      else cur.add(lesson.step)
                      completedStepsByPlan = { ...completedStepsByPlan, [plan.slug]: [...cur] }
                      void handle.update()
                    })}
                  >
                    {done ? '✓' : lesson.step}
                  </button>
                  <div class="flex flex-col gap-1 min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-[11px] font-semibold text-primary-main">{lesson.module}</span>
                      <span class="rounded bg-paper-elevation4 px-1.5 py-0.5 text-[10px] text-text-secondary">
                        {lesson.kind} · {lesson.duration}
                      </span>
                    </div>
                    <strong class="text-[14px] font-semibold text-text-primary">{lesson.title}</strong>
                    <p class="text-[12px] text-text-secondary">{lesson.summary}</p>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  {lesson.studyQuery ? (
                    <a href={`/solutions?${lesson.studyQuery}`} class="rw-btn rw-btn-sm rw-btn-outline">
                      在 Study 中查看
                    </a>
                  ) : null}
                  <a href={routeHref('practice', 'trainer')} class="rw-btn rw-btn-sm rw-btn-primary">
                    去训练
                  </a>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    )
  }
}

export function StudyPlansDashboardView(handle: Handle) {
  let expandedPlanSlug = ''

  return () => (
    <section id="study" data-view="study" class="rw-study-container" aria-label="学习计划">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div class="flex items-center gap-2 mb-1">
            <span class="rw-badge-new">STRUCTURED PATHS</span>
          </div>
          <h1 class="font-heading text-[24px] font-bold text-text-primary">学习计划 · Study Plans</h1>
          <p class="mt-1 text-[13px] text-text-secondary">
            学习计划提供了一套结构化的课程、精选内容和训练练习，帮助你构建完整的 GTO 决策体系！
          </p>
        </div>
        <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
          返回策略浏览器
        </a>
      </div>

      {STUDY_PLANS.map((plan) => {
        const isExpanded = expandedPlanSlug === plan.slug
        return (
          <article
            key={plan.slug}
            data-tst={`study-plan-card-${plan.slug}`}
            class="rw-plan-card rounded-xl border border-white/10 bg-paper-elevation1 p-6"
          >
            <div class="flex flex-col gap-2.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rw-badge-new">{plan.format}</span>
                <span class="rounded-full border border-white/10 bg-paper-elevation3 px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
                  {plan.tier}
                </span>
                <span class="text-[12px] text-text-secondary tabular-nums">Steps completed 0 / {plan.steps}</span>
              </div>
              <h2 class="font-heading text-[20px] font-bold text-text-primary">{plan.title}</h2>
              <p class="text-[13px] leading-relaxed text-text-secondary">{plan.sub}</p>

              {isExpanded ? (
                <div class="mt-2 flex flex-col gap-2 rounded-lg border border-white/10 bg-paper-elevation2 p-3">
                  <div class="text-[11px] font-semibold text-primary-main">课程路线预览 · {plan.audience}</div>
                  {plan.lessons.map((l) => (
                    <div key={l.step} class="flex items-center justify-between gap-2 text-[12px]">
                      <span class="text-text-primary">
                        <strong class="text-primary-main mr-1.5">{l.step}.</strong>
                        {l.title}
                      </span>
                      <span class="text-text-secondary shrink-0">
                        {l.kind} · {l.duration}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              <div class="flex flex-wrap gap-2.5 pt-1.5">
                <a href={routes.studyPlans.plan.href({ slug: plan.slug })} class="rw-btn rw-btn-md rw-btn-primary">
                  开始计划
                </a>
                <button
                  type="button"
                  class="rw-btn rw-btn-md rw-btn-outline"
                  aria-expanded={isExpanded}
                  mix={on('click', () => {
                    expandedPlanSlug = isExpanded ? '' : plan.slug
                    void handle.update()
                  })}
                >
                  {isExpanded ? '收起大纲' : `See ${plan.steps} steps`}
                </button>
              </div>
            </div>
            <img src={plan.img} alt={plan.title} class="w-full max-h-[155px] object-contain" />
          </article>
        )
      })}

      <div class="rw-surface p-5 text-center rounded-xl border border-white/10 bg-paper-elevation1">
        <strong class="text-[15px] text-text-primary">即将上线 · Coming Soon</strong>
        <p class="mt-1 text-[12px] text-text-secondary">
          更多专项学习计划（PLO4/PLO5 进阶、Straddle+Ante 高额桌策略）正在筹备中。敬请期待！
        </p>
      </div>
    </section>
  )
}

export function CoachingView(handle: Handle) {
  let coachingTab: 'previous' | 'upcoming' = 'previous'
  let coachingFormat: '全部' | 'Cash' | 'MTT' | 'Spin & Go' | '理论' = '全部'
  let coachingCoach = '全部'
  let coachingSearch = ''
  let coachingOnlyFav = false
  let coachingOnlyUnwatched = false
  let coachingSort: 'newest' | 'oldest' = 'newest'
  let coachingFavorites = new Set<string>(['0552ee89-90cf-4c40-b3ec-cfdf8f748b40'])
  let coachingWatched = new Set<string>()
  let activeCoachingId = COACHING_SESSIONS[0]!.id

  return () => {
    const coaches = ['全部', ...Array.from(new Set(COACHING_SESSIONS.map((s) => s.coach)))]
    const filteredSessions = COACHING_SESSIONS.filter((s) => {
      if (coachingFormat !== '全部' && s.format !== coachingFormat) return false
      if (coachingCoach !== '全部' && s.coach !== coachingCoach) return false
      if (coachingOnlyFav && !coachingFavorites.has(s.id)) return false
      if (coachingOnlyUnwatched && coachingWatched.has(s.id)) return false
      if (coachingSearch.trim()) {
        const q = coachingSearch.trim().toLowerCase()
        if (!s.title.toLowerCase().includes(q) && !s.coach.toLowerCase().includes(q)) return false
      }
      return true
    }).sort((a, b) => (coachingSort === 'newest' ? b.num - a.num : a.num - b.num))

    const featured = COACHING_SESSIONS.find((s) => s.id === activeCoachingId) ?? filteredSessions[0] ?? COACHING_SESSIONS[0]!

    return (
      <section id="study" data-view="study" class="rw-study-container rw-wip-host" aria-label="教练课">
        <WipOverlay />
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-heading text-[24px] font-bold text-text-primary">教练课 · Coaching</h1>
            <p class="text-[13px] text-text-secondary">
              每周由顶级职业牌手带领拆解 GTO 实战与高额桌牌谱 · Archive &amp; Schedule
            </p>
          </div>
          <div class="rw-toggle-group" role="tablist" aria-label="教练课视图">
            <button
              type="button"
              role="tab"
              data-tst="tab_previous_coachings"
              class="rw-toggle-btn"
              aria-selected={coachingTab === 'previous'}
              aria-pressed={coachingTab === 'previous'}
              mix={on('click', () => {
                coachingTab = 'previous'
                void handle.update()
              })}
            >
              上一个 (往期录像)
            </button>
            <button
              type="button"
              role="tab"
              data-tst="tab_upcoming_coachings"
              class="rw-toggle-btn"
              aria-selected={coachingTab === 'upcoming'}
              aria-pressed={coachingTab === 'upcoming'}
              mix={on('click', () => {
                coachingTab = 'upcoming'
                void handle.update()
              })}
            >
              即将到来 (日程)
            </button>
          </div>
        </div>

        {coachingTab === 'upcoming' ? (
          <div class="flex flex-col gap-3" data-tst="coaching-sessions-view-upcoming">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-paper-elevation1 p-4">
              <div>
                <strong class="text-[15px] text-text-primary">即将开始的教练直播排期</strong>
                <p class="text-[12px] text-text-secondary mt-0.5">静态本地排期预览（未连接第三方日历或直播流）</p>
              </div>
              <div class="flex gap-2">
                <span class="rw-filter-pill">Google Calendar</span>
                <span class="rw-filter-pill">Apple Calendar</span>
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              {UPCOMING_COACHINGS.map((u) => (
                <div key={u.title} class="rounded-xl border border-white/10 bg-paper-elevation2 p-4 flex flex-col gap-2">
                  <div class="flex items-center justify-between">
                    <span class="rw-badge-new">{u.format}</span>
                    <span class="text-[11px] text-primary-main tabular-nums">{u.date}</span>
                  </div>
                  <h2 class="text-[15px] font-semibold text-text-primary">{u.title}</h2>
                  <p class="text-[12px] text-text-secondary leading-relaxed">{u.desc}</p>
                  <div class="mt-auto pt-2 text-[12px] text-text-secondary">
                    主讲教练：<strong class="text-text-primary">{u.coach}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div class="flex flex-col gap-4" data-tst="coaching-sessions-view-previous">
            <div
              data-tst="coaching-featured-player"
              class="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] gap-4 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
            >
              <div class="relative overflow-hidden rounded-lg border border-white/10 bg-paper-elevation0">
                <img src={featured.img} alt={featured.title} class="w-full aspect-video object-cover" />
                <div
                  class="absolute inset-0 flex flex-col justify-end p-4"
                  style={{ background: 'linear-gradient(180deg, transparent 35%, rgba(9,9,12,0.92) 100%)' }}
                >
                  <div class="flex items-center gap-2 mb-1">
                    <span class="rw-badge-new">#{featured.num}</span>
                    <span class="rounded bg-paper-elevation4 px-2 py-0.5 text-[11px] font-semibold text-text-primary">
                      {featured.format}
                    </span>
                    <span class="text-[11px] text-text-secondary tabular-nums">{featured.duration}</span>
                  </div>
                  <h2 class="font-heading text-[18px] font-bold text-text-primary">{featured.title}</h2>
                </div>
              </div>
              <div class="flex flex-col justify-between gap-3">
                <div class="flex flex-col gap-2">
                  <div class="flex items-center justify-between text-[12px] text-text-secondary">
                    <span>
                      教练：<strong class="text-primary-main">{featured.coach}</strong>
                    </span>
                    <span class="tabular-nums">{featured.date}</span>
                  </div>
                  <p class="text-[13px] text-text-secondary leading-relaxed">{featured.summary}</p>
                  <div class="rounded-lg border border-white/10 bg-paper-elevation2 p-3 flex flex-col gap-1.5">
                    <div class="text-[11px] font-semibold text-primary-main">本节核心要点</div>
                    {featured.keyTakeaways.map((pt, i) => (
                      <div key={i} class="text-[12px] text-text-secondary leading-snug">
                        • {pt}
                      </div>
                    ))}
                  </div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="rw-btn rw-btn-md rw-btn-primary"
                    mix={on('click', () => {
                      const next = new Set(coachingWatched)
                      if (next.has(featured.id)) next.delete(featured.id)
                      else next.add(featured.id)
                      coachingWatched = next
                      void handle.update()
                    })}
                  >
                    {coachingWatched.has(featured.id) ? '✓ 已标记观看' : '标记为已观看'}
                  </button>
                  <a href={routes.solutions.index.href()} class="rw-btn rw-btn-md rw-btn-outline">
                    在 Study 中对照演练
                  </a>
                </div>
              </div>
            </div>

            <div data-tst="coaching-coaches-marquee" class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] font-semibold text-text-secondary mr-1">按教练筛选</span>
              {coaches.map((coach) => (
                <button
                  key={coach}
                  type="button"
                  class="rw-filter-pill"
                  style={
                    coachingCoach === coach
                      ? 'border-color: var(--palette-primary-main); color: var(--palette-primary-main); background: var(--palette-action-selected)'
                      : undefined
                  }
                  mix={on('click', () => {
                    coachingCoach = coach
                    void handle.update()
                  })}
                >
                  {coach}
                </button>
              ))}
            </div>

            <div
              data-tst="coaching-filter-bar"
              class="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/10 bg-paper-elevation1 p-3"
            >
              <div class="flex flex-wrap items-center gap-2">
                <div class="rw-toggle-group">
                  {(['全部', 'Cash', 'MTT', 'Spin & Go', '理论'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      class="rw-toggle-btn"
                      aria-pressed={coachingFormat === fmt}
                      mix={on('click', () => {
                        coachingFormat = fmt
                        void handle.update()
                      })}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-tst="coaching-filter-chip-favorites"
                  class="rw-filter-pill"
                  aria-pressed={coachingOnlyFav}
                  style={coachingOnlyFav ? 'border-color:var(--clr-yellow);color:var(--clr-yellow)' : undefined}
                  mix={on('click', () => {
                    coachingOnlyFav = !coachingOnlyFav
                    void handle.update()
                  })}
                >
                  ★ 仅收藏
                </button>
                <button
                  type="button"
                  data-tst="coaching-filter-chip-not_watched"
                  class="rw-filter-pill"
                  aria-pressed={coachingOnlyUnwatched}
                  style={coachingOnlyUnwatched ? 'border-color:var(--palette-primary-main);color:var(--palette-primary-main)' : undefined}
                  mix={on('click', () => {
                    coachingOnlyUnwatched = !coachingOnlyUnwatched
                    void handle.update()
                  })}
                >
                  未观看
                </button>
              </div>
              <div class="flex items-center gap-2">
                <input
                  type="search"
                  data-tst="coaching-playlist-search-input"
                  value={coachingSearch}
                  placeholder="搜索教练或课程标题…"
                  aria-label="搜索教练课程"
                  class="h-8 min-w-[220px] rounded-sm border border-white/10 bg-paper-elevation4 px-3 text-[12px] text-text-primary outline-none focus:border-primary-main"
                  mix={on('input', (e) => {
                    coachingSearch = e.currentTarget.value
                    void handle.update()
                  })}
                />
                <button
                  type="button"
                  class="rw-filter-pill"
                  mix={on('click', () => {
                    coachingSort = coachingSort === 'newest' ? 'oldest' : 'newest'
                    void handle.update()
                  })}
                >
                  {coachingSort === 'newest' ? '最新优先 ↓' : '最旧优先 ↑'}
                </button>
              </div>
            </div>

            <div class="rw-coaching-grid">
              {filteredSessions.map((c) => {
                const isFav = coachingFavorites.has(c.id)
                const isWatched = coachingWatched.has(c.id)
                const isSelected = c.id === featured.id
                return (
                  <article
                    key={c.id}
                    data-tst={`coaching-session-row-${c.id}`}
                    class="rw-coach-card"
                    style={isSelected ? 'border-color: var(--palette-primary-main)' : undefined}
                  >
                    <div class="relative">
                      <img src={c.img} alt={c.title} />
                      <span class="absolute top-2 left-2 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-text-primary tabular-nums">
                        #{c.num}
                      </span>
                      <span class="rw-badge-new absolute top-2 right-2 bg-black/85">{c.format}</span>
                      <span class="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-text-secondary tabular-nums">
                        {c.duration}
                      </span>
                    </div>
                    <div class="flex flex-1 flex-col justify-between gap-2 p-3">
                      <button
                        type="button"
                        class="text-left"
                        mix={on('click', () => {
                          activeCoachingId = c.id
                          void handle.update()
                        })}
                      >
                        <h2 class="text-[13px] font-semibold leading-snug text-text-primary hover:text-primary-main">
                          {c.title}
                        </h2>
                      </button>
                      <div class="flex items-center justify-between text-[11px] text-text-secondary">
                        <span>
                          {c.date} · {c.coach}
                        </span>
                        <div class="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`收藏 ${c.title}`}
                            aria-pressed={isFav}
                            style={{ color: isFav ? 'var(--clr-yellow)' : undefined }}
                            mix={on('click', () => {
                              const next = new Set(coachingFavorites)
                              if (next.has(c.id)) next.delete(c.id)
                              else next.add(c.id)
                              coachingFavorites = next
                              void handle.update()
                            })}
                          >
                            {isFav ? '★' : '☆'}
                          </button>
                          <button
                            type="button"
                            aria-label={`已看 ${c.title}`}
                            aria-pressed={isWatched}
                            style={{ color: isWatched ? 'var(--palette-primary-main)' : undefined }}
                            mix={on('click', () => {
                              const next = new Set(coachingWatched)
                              if (next.has(c.id)) next.delete(c.id)
                              else next.add(c.id)
                              coachingWatched = next
                              void handle.update()
                            })}
                          >
                            {isWatched ? '✓' : '○'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        )}
      </section>
    )
  }
}

export function SpotOfTheWeekView(handle: Handle) {
  let weeklyPracticeTab: 'current' | 'archive' = 'current'
  let weeklyPracticeExpanded = false
  let weeklyPracticeChecklist = new Set<string>()

  return () => {
    const currentSpotWeek = WEEKLY_PRACTICE_ARCHIVE[0]!
    return (
      <section id="study" data-view="study" class="rw-study-container rw-wip-host" aria-label="Weekly Practice">
        <WipOverlay />
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="rw-badge-new">SEASON 14</span>
            <h1 class="font-heading text-[20px] font-bold text-text-primary">Weekly Practice</h1>
          </div>
          <div class="rw-toggle-group">
            <button
              type="button"
              data-tst="weekly-practice-v3-current-week"
              class="rw-toggle-btn"
              aria-pressed={weeklyPracticeTab === 'current'}
              mix={on('click', () => {
                weeklyPracticeTab = 'current'
                void handle.update()
              })}
            >
              Current Week
            </button>
            <button
              type="button"
              class="rw-toggle-btn"
              aria-pressed={weeklyPracticeTab === 'archive'}
              mix={on('click', () => {
                weeklyPracticeTab = 'archive'
                void handle.update()
              })}
            >
              All Weeks ({WEEKLY_PRACTICE_ARCHIVE.length})
            </button>
          </div>
        </div>

        {weeklyPracticeTab === 'archive' ? (
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            {WEEKLY_PRACTICE_ARCHIVE.map((wk) => (
              <article key={wk.week} class="rounded-xl border border-white/10 bg-paper-elevation1 overflow-hidden flex flex-col">
                <img src={wk.img} alt={wk.title} class="w-full h-40 object-cover" />
                <div class="p-4 flex flex-col gap-2 flex-1 justify-between">
                  <div>
                    <div class="flex items-center justify-between text-[11px] mb-1">
                      <span class="font-semibold text-primary-main">{wk.week}</span>
                      <span class="text-text-secondary">{wk.timeLeft}</span>
                    </div>
                    <h2 class="text-[16px] font-bold text-text-primary">{wk.title}</h2>
                    <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">{wk.context}</p>
                  </div>
                  <a href={`/solutions?${wk.studyQuery}`} class="rw-btn rw-btn-md rw-btn-primary w-full">
                    Go to Study
                  </a>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <>
            <div
              class="grid grid-cols-1 md:grid-cols-[1.25fr_1fr] gap-5 items-center rounded-xl border p-6 bg-paper-elevation1"
              style={{ borderColor: 'rgba(130,222,209,0.28)' }}
            >
              <div class="flex flex-col gap-3">
                <div class="flex items-center gap-2.5">
                  <span class="rw-badge-new">Free This Week</span>
                  <span class="text-[12px] font-semibold text-primary-main">{currentSpotWeek.timeLeft}</span>
                </div>
                <h2 data-tst="weekly-practice-hero-title" class="font-heading text-[26px] font-bold text-text-primary leading-tight">
                  Weekly Practice: {currentSpotWeek.title}
                </h2>
                <p class="text-[13px] leading-relaxed text-text-secondary">{currentSpotWeek.context}</p>
                {weeklyPracticeExpanded ? (
                  <div class="rounded-lg border border-white/10 bg-paper-elevation2 p-3 text-[12px] leading-relaxed text-text-secondary">
                    {currentSpotWeek.deepDive}
                  </div>
                ) : null}
                <div class="flex flex-wrap gap-2.5 pt-1">
                  <a
                    href={`/solutions?${currentSpotWeek.studyQuery}`}
                    data-tst="weekly-practice-task-study-link"
                    class="rw-btn rw-btn-md rw-btn-primary"
                  >
                    Go to Study
                  </a>
                  <button
                    type="button"
                    data-tst="weekly-practice-hero-story-toggle"
                    class="rw-btn rw-btn-md rw-btn-outline"
                    mix={on('click', () => {
                      weeklyPracticeExpanded = !weeklyPracticeExpanded
                      void handle.update()
                    })}
                  >
                    {weeklyPracticeExpanded ? 'Read Less' : 'Read More'}
                  </button>
                </div>
              </div>
              <img
                data-tst="weekly-practice-hero-still-preview"
                src={currentSpotWeek.img}
                alt="Weekly Practice Preview"
                class="w-full max-h-[240px] rounded-lg object-cover border border-white/10"
              />
            </div>

            <div data-tst="weekly-practice-tasks" class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {[
                {
                  id: 'coaching',
                  label: 'Coaching Clip',
                  status: 'Not Started',
                  desc: 'Compare legal betting options in the local strategy view.',
                  cta: 'Watch the Clip',
                  tst: 'weekly-practice-task-coaching-link',
                  href: routes.coaching.previous.href(),
                },
                {
                  id: 'study',
                  label: 'Solution in Study',
                  status: 'Free',
                  desc: 'Explore the full solution for this spot, free only this week.',
                  cta: 'Go to Study',
                  tst: 'weekly-practice-task-study-link',
                  href: `/solutions?${currentSpotWeek.studyQuery}`,
                },
                {
                  id: 'drill',
                  label: 'Ranked Drill',
                  status: '0 / 25 hands',
                  desc: 'Play hands from SB and BB against a limp. New hands every day.',
                  cta: 'Start the Run',
                  tst: 'weekly-practice-task-drill-link',
                  href: buildPracticeTrainerHref({
                    gametype: 'Cash6mGeneral_6mNL50R50',
                    depth: '100',
                    board: '',
                    preflopActions: 'F-F-F-F-C',
                    historySpot: 5,
                    actorPos: 'BB',
                    villainPos: 'SB',
                  }),
                },
                {
                  id: 'deep-dive',
                  label: 'Theory Content',
                  status: 'Article',
                  desc: 'Andrew Brokos digs into solver logic behind attacking limpers.',
                  cta: 'Read Article',
                  tst: 'weekly-practice-task-deep-dive-link',
                  href: routeHref('study', 'guide'),
                },
                {
                  id: 'discussion',
                  label: 'Discussion',
                  status: 'Community',
                  desc: 'Share your line and compare it with the community.',
                  cta: 'Open Discussion',
                  tst: 'weekly-practice-task-discussion-link',
                  href: routeHref('study', 'coaching'),
                },
              ].map((card) => {
                const checked = weeklyPracticeChecklist.has(card.id)
                return (
                  <div
                    key={card.id}
                    data-weekly-practice-task={card.id}
                    class="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
                  >
                    <div>
                      <div class="flex items-center justify-between text-[11px] mb-1.5">
                        <span class="font-semibold text-primary-main">{card.status}</span>
                        <button
                          type="button"
                          aria-pressed={checked}
                          class="text-[11px] text-text-secondary hover:text-primary-main"
                          mix={on('click', () => {
                            const next = new Set(weeklyPracticeChecklist)
                            if (next.has(card.id)) next.delete(card.id)
                            else next.add(card.id)
                            weeklyPracticeChecklist = next
                            void handle.update()
                          })}
                        >
                          {checked ? '✓ 已完成' : '标记完成'}
                        </button>
                      </div>
                      <h3 class="text-[16px] font-semibold text-text-primary">{card.label}</h3>
                      <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">{card.desc}</p>
                    </div>
                    <a href={card.href} data-tst={card.tst} class="rw-btn rw-btn-md rw-btn-outline w-full">
                      {card.cta}
                    </a>
                  </div>
                )
              })}

              <div
                data-tst="weekly-practice-v3-draw"
                class="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-paper-elevation1 p-4"
              >
                <div>
                  <div class="flex items-center justify-between text-[11px] mb-1.5">
                    <span class="font-semibold text-primary-main">{weeklyPracticeChecklist.size} / 5</span>
                    <span class="text-text-secondary">Weekly Draw</span>
                  </div>
                  <h3 class="text-[16px] font-semibold text-text-primary">Weekly Giveaway</h3>
                  <p class="mt-1.5 text-[12px] text-text-secondary leading-relaxed">
                    Finish all 5 activities this week to review the complete SB vs Limp solver breakdown.
                  </p>
                </div>
                <a href={routes.studyPlans.dashboard.href()} class="rw-btn rw-btn-md rw-btn-primary w-full">
                  View Study Plans
                </a>
              </div>
            </div>
          </>
        )}
      </section>
    )
  }
}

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
