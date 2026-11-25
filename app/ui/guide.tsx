import type { Handle } from 'remix/component'
import { guides, type GuideGroup } from './public/guide-content.ts'

export function WorkbenchGuide(handle: Handle<{ active: GuideGroup | null }>) {
  return () => (
    <div id="workbenchGuides" hidden={!handle.props.active}>
      {(Object.keys(guides) as GuideGroup[]).map((key) => {
        const guide = guides[key]
        const titleId = 'guide-title-' + key
        return (
          <article
            key={key}
            data-guide-group={key}
            class="panel rw-guide"
            hidden={handle.props.active !== key}
            aria-labelledby={titleId}
          >
            <p class="eyebrow">{key.toUpperCase() + ' / GUIDE'}</p>
            <h1 id={titleId} tabIndex={-1}>
              {guide.title}
            </h1>
            <p>{guide.intro}</p>
            <a class="rw-guide-back" data-guide-route href={guide.returnLink[1]}>
              {guide.returnLink[0]}
            </a>
            <div class="rw-guide-sections">
              {guide.sections.map((section) => (
                <section key={section.title}>
                  <h2>{section.title}</h2>
                  <ol>
                    {section.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <nav aria-label={section.title + '相关页面'}>
                    {section.links.map(([label, href]) => (
                      <a key={href} data-guide-route href={href}>
                        {label}
                      </a>
                    ))}
                  </nav>
                </section>
              ))}
            </div>
          </article>
        )
      })}
    </div>
  )
}
