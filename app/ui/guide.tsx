import type { Handle } from 'remix/component'
import { routes } from '../routes.ts'
import { guides, type Guide, type GuideGroup } from './public/guide-content.ts'
import { GradeBadgeIcon } from './public/icons.tsx'

const GUIDE_TABS: ReadonlyArray<{ id: GuideGroup; label: string; href: string }> = [
  { id: 'study', label: '研究指南', href: routes.study.section.href({ section: 'guide' }) },
  { id: 'practice', label: '训练指南', href: routes.practice.section.href({ section: 'guide' }) },
  { id: 'analyze', label: '牌谱分析指南', href: routes.analyze.section.href({ section: 'guide' }) },
]

export function WorkbenchGuide(handle: Handle<{ active: GuideGroup | null }>) {
  return () => (
    <div id="workbenchGuides" class="rw-guide-shell" hidden={!handle.props.active}>
      {(Object.keys(guides) as GuideGroup[]).map((key) => {
        const guide: Guide = guides[key]
        const titleId = 'guide-title-' + key
        return (
          <article
            key={key}
            data-guide-group={key}
            class="rw-guide"
            hidden={handle.props.active !== key}
            aria-labelledby={titleId}
          >
            {/* Top Bar: Back Link + Cross-Guide Switcher */}
            <div class="flex items-center justify-between flex-wrap gap-3">
              <a
                class="rw-guide-back inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-paper-elevation2 px-3 py-1.5 text-[12px] font-medium text-text-secondary hover:text-text-primary hover:border-white/20 transition-colors"
                data-guide-route
                href={guide.returnLink[1]}
              >
                <span aria-hidden="true">←</span>
                <span>{guide.returnLink[0]}</span>
              </a>

              <nav class="rw-toggle-group" aria-label="切换指南模块">
                {GUIDE_TABS.map((tab) => (
                  <a
                    key={tab.id}
                    href={tab.href}
                    class="rw-toggle-btn"
                    aria-current={tab.id === key ? 'page' : undefined}
                    aria-pressed={tab.id === key}
                  >
                    {tab.label}
                  </a>
                ))}
              </nav>
            </div>

            {/* Hero Banner Card */}
            <header class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-6 flex flex-col gap-4">
              <div class="flex items-center flex-wrap gap-2">
                <span class="rw-badge-new">{key.toUpperCase() + ' / GUIDE'}</span>
                <span class="text-[12px] font-medium text-primary-main">{guide.badge}</span>
              </div>
              <div class="flex flex-col gap-1.5">
                <h1 id={titleId} tabIndex={-1}>
                  {guide.title}
                </h1>
                <p class="text-[13px] md:text-[14px] text-text-secondary leading-relaxed max-w-3xl">
                  {guide.intro}
                </p>
              </div>
              <nav class="flex flex-wrap items-center gap-2 pt-1" aria-label="快速直达入口">
                {guide.quickLinks.map(([label, href], idx) => (
                  <a
                    key={href + label}
                    data-guide-route
                    href={href}
                    class={idx === 0 ? 'rw-btn rw-btn-md rw-btn-primary' : 'rw-btn rw-btn-md rw-btn-outline'}
                  >
                    {label}
                  </a>
                ))}
              </nav>
            </header>

            {/* Core Concept Strip (when provided) */}
            {guide.concepts && guide.concepts.length > 0 ? (
              <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5" data-tst="guide-concepts">
                {guide.concepts.map((c) => (
                  <div
                    key={c.title}
                    class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-4 flex flex-col gap-2"
                  >
                    <span class="rw-badge-new w-fit">{c.badge}</span>
                    <h2 class="font-heading text-[15px] font-semibold text-text-primary">{c.title}</h2>
                    <p class="text-[12px] text-text-secondary leading-relaxed">{c.desc}</p>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Step-by-Step Workflow Sections Grid */}
            <div class="rw-guide-sections">
              {guide.sections.map((section, idx) => (
                <section
                  key={section.title}
                  class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-5 flex flex-col justify-between gap-4"
                >
                  <div class="flex flex-col gap-3">
                    <div class="flex items-start gap-3">
                      <span class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary-main/30 bg-primary-main/10 font-mono text-[12px] font-bold text-primary-main">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div class="min-w-0">
                        <h2 class="font-heading text-[16px] font-bold text-text-primary leading-snug">
                          {section.title}
                        </h2>
                        {section.subtitle ? (
                          <div class="text-[11px] text-primary-main/90 font-medium mt-0.5">{section.subtitle}</div>
                        ) : null}
                      </div>
                    </div>

                    <ol class="rw-guide-step-list">
                      {section.steps.map((step) => (
                        <li key={step} class="text-[13px] text-text-secondary leading-relaxed">
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>

                  <nav
                    class="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10"
                    aria-label={section.title + '相关页面'}
                  >
                    {section.links.map(([label, href], lIdx) => (
                      <a
                        key={href + label}
                        data-guide-route
                        href={href}
                        class={lIdx === 0 ? 'rw-btn rw-btn-sm rw-btn-outline' : 'rw-btn rw-btn-sm rw-btn-secondary'}
                      >
                        {label} →
                      </a>
                    ))}
                  </nav>
                </section>
              ))}
            </div>

            {/* 5-Level Grading System Reference (when provided, e.g. Practice Guide) */}
            {guide.grades && guide.grades.length > 0 ? (
              <section
                data-tst="guide-grading-section"
                class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-5 flex flex-col gap-3.5"
              >
                <div class="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h2 class="font-heading text-[17px] font-bold text-text-primary">5 级决策评分体系说明</h2>
                    <p class="text-[12px] text-text-secondary mt-0.5">
                      训练器与统计面板统一依据 GTO 频率偏差与 EV 损失（bb / 占底池比例）对每次英雄决策评定等级
                    </p>
                  </div>
                  <a
                    data-guide-route
                    href={routes.practice.section.href({ section: 'stats' })}
                    class="rw-btn rw-btn-sm rw-btn-outline"
                  >
                    查看我的评分统计 →
                  </a>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {guide.grades.map((g) => (
                    <div
                      key={g.grade}
                      class="rw-surface-2 rounded-lg p-3 flex flex-col gap-1.5 border border-white/5"
                    >
                      <div class="flex items-center gap-1.5">
                        <GradeBadgeIcon grade={g.grade} />
                        <strong class="text-[13px] font-semibold text-text-primary">{g.label}</strong>
                      </div>
                      <span class="text-[11px] font-semibold text-primary-main tabular-nums">{g.scoreHint}</span>
                      <p class="text-[11px] text-text-secondary leading-relaxed">{g.desc}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Keyboard Shortcuts Quick Reference (when provided) */}
            {guide.hotkeys && guide.hotkeys.length > 0 ? (
              <section
                data-tst="guide-hotkeys-section"
                class="rw-surface rounded-xl border border-white/10 bg-paper-elevation1 p-5 flex flex-col gap-3.5"
              >
                <div class="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h2 class="font-heading text-[17px] font-bold text-text-primary">训练器键盘快捷键</h2>
                    <p class="text-[12px] text-text-secondary mt-0.5">
                      高频多桌刷题时推荐使用键盘快捷键操作，输入框或弹窗激活时会自动暂停快捷键响应
                    </p>
                  </div>
                  <a
                    data-guide-route
                    href={routes.user.section.href({ section: 'hotkeys' })}
                    class="rw-btn rw-btn-sm rw-btn-outline"
                  >
                    自定义快捷键 →
                  </a>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {guide.hotkeys.map((hk) => (
                    <div
                      key={hk.action}
                      class="rw-surface-2 rounded-lg p-3 flex items-start justify-between gap-3 border border-white/5"
                    >
                      <div class="min-w-0 flex flex-col gap-1">
                        <strong class="text-[13px] font-semibold text-text-primary">{hk.action}</strong>
                        <p class="text-[12px] text-text-secondary leading-relaxed">{hk.detail}</p>
                      </div>
                      <div class="flex items-center gap-1 shrink-0">
                        {hk.keys.map((k) => (
                          <kbd
                            key={k}
                            class="inline-flex min-w-[26px] items-center justify-center rounded border border-white/15 bg-paper-elevation4 px-2 py-1 font-mono text-[11px] font-semibold text-primary-main"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        )
      })}
    </div>
  )
}
