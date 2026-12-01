import { on, ref, type Handle } from 'remix/component'

import { PROFILE_LINE_FILTERS, type DecisionProfile, type ProfileActionLine, type ProfileActionLineGroup, type ProfileLineFilter } from '../../../data/public/decision-profile-types.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { getUiLocale } from '../../../ui/public/locale-scope.tsx'
import { decisionProfileCopy } from './decision-profile-copy.ts'
import { actionLineColor, actionLineLabel, decisionProfileLabels } from './decision-profile-labels.ts'
import { buildActionSankey, sharesActionPath, type SankeyNode } from './decision-profile-sankey.ts'

interface Props {
  root: ProfileActionLineGroup
  filters?: DecisionProfile['actionLineFilters']
  onReplay: (id: string) => Promise<void>
}

const percent = (rate: number) => rate > 0 && rate < 0.0005 ? '<0.1%' : (rate * 100).toFixed(1) + '%'

function nodeColor(node: SankeyNode) {
  const action = node.branch?.actions.at(-1)
  return action ? actionLineColor(action) : node.kind
}

export function ActionLineExplorer(handle: Handle<Props>) {
  let selectedId: string | null = null
  let scope: ProfileActionLine[] = []
  let selectedFilter: ProfileLineFilter | '' = ''
  let viewport: HTMLDivElement | undefined
  let previousGroup: ProfileActionLineGroup | undefined
  let layout: ReturnType<typeof buildActionSankey> | undefined

  function select(id: string | null) {
    selectedId = id
    void handle.update()
  }

  async function changeScope(next: ProfileActionLine[], moveFocus = true) {
    scope = next
    selectedId = null
    const signal = await handle.update()
    if (signal.aborted) return
    viewport?.scrollTo({ left: 0 })
    if (moveFocus) viewport?.focus({ preventScroll: true })
  }

  return () => {
    const { root, filters, onReplay } = handle.props
    const locale = getUiLocale(handle)
    const copy = decisionProfileCopy(locale).sankey
    const labels = decisionProfileLabels(locale)
    const number = new Intl.NumberFormat(locale)
    const handsLabel = (hands: number) => labels.hands(number.format(hands))
    const actionsLabel = (branch: ProfileActionLine) => branch.actions.map((action) => actionLineLabel(action, labels)).join(' → ')
    const branchLabel = (branch: ProfileActionLine) => labels.streets[branch.street] + ' ' + actionsLabel(branch)
    const nodeLabel = (node: SankeyNode) => node.branch ? actionsLabel(node.branch)
      : node.kind === 'ended' ? copy.ended : node.kind === 'other' ? copy.other : copy.root
    const pathLabel = (node: SankeyNode) => {
      const parts = [...scope, ...node.path].map(branchLabel)
      if (!node.branch) parts.push(nodeLabel(node))
      return parts.join(' / ')
    }

    const filteredRoot = selectedFilter ? filters?.[selectedFilter] ?? root : root
    const group = scope.at(-1)?.next ?? filteredRoot
    const availableFilters = PROFILE_LINE_FILTERS.flatMap((filter) => {
      const view = filters?.[filter]
      return view ? [{ filter, hands: view.hands }] : []
    })
    if (!layout || group !== previousGroup) {
      layout = buildActionSankey(group)
      previousGroup = group
    }
    const { columns, links, nodeWidth, nodeBarWidth, width, height } = layout
    const selected = links.find(({ target }) => target.id === selectedId)
    const share = (id: string) => !selected || sharesActionPath(selected.target.id, id)
    const xPercent = (x: number) => (x * 100 / width) + '%'
    const columnStreets = columns.map((column) => {
      const streets = new Set(column.flatMap((node) => node.branch ? [node.branch.street] : []))
      return streets.size === 1 ? streets.values().next().value : undefined
    })
    const canFocus = Boolean(selected?.target.branch?.next.branches.length)

    return (
      <section class="decision-profile-section" aria-label={copy.title}>
        <header class="decision-profile-between">
          <div>
            <h3>{copy.title}</h3>
            <p>{copy.description}</p>
          </div>
          <div class="decision-profile-inline">
            {availableFilters.length ? (
              <label class="action-sankey-filter" for="profile-action-filter">
                {copy.filter}
                <select id="profile-action-filter" value={selectedFilter} mix={on('change', (event) => {
                  const value = event.currentTarget.value
                  selectedFilter = availableFilters.find(({ filter }) => filter === value)?.filter ?? ''
                  void changeScope([], false)
                })}>
                  <option value="">{copy.allActions}</option>
                  {availableFilters.map(({ filter, hands }) => (
                    <option key={filter} value={filter}>{labels.lineFilters[filter]} · {handsLabel(hands)}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {scope.length ? <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => changeScope([]))}>{copy.resetScope}</button> : null}
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" disabled={!selected} mix={on('click', () => select(null))}>{copy.clearHighlight}</button>
          </div>
        </header>

        <div class="action-sankey-detail decision-profile-between">
          <div class="action-sankey-description" role="status">
            {selected ? (
              <>
                <strong>{pathLabel(selected.target)}</strong>
                <p>{copy.pathShares(handsLabel(selected.target.hands), percent(selected.target.hands / selected.source.hands), percent(selected.target.hands / root.hands))}</p>
              </>
            ) : (
              <p>{scope.length ? scope.map(branchLabel).join(' / ') + ' · ' : ''}{copy.browseHands(handsLabel(group.hands))}</p>
            )}
          </div>
          {selected ? (
            <div class="decision-profile-inline">
              {selected.target.exampleIds.map((id, index) => (
                <button key={id} type="button" class="rw-btn rw-btn-md rw-btn-outline decision-profile-replay" mix={on('click', () => onReplay(id))}>
                  <WorkbenchIcon name="play" /> {copy.exampleReplay(index + 1)}
                </button>
              ))}
              {canFocus ? (
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => changeScope([...scope, ...selected.target.path]))}>
                  {copy.focus}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <figure class="action-sankey">
          <div class="action-sankey-viewport" role="region" aria-label={copy.viewport} tabIndex={0} mix={ref((element) => { viewport = element })}>
            <div class="action-sankey-frame" data-highlighted={!!selected} style={{ minInlineSize: width + 'px', blockSize: height + 'px' }}>
              <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                {links.map(({ target, centerline }) => (
                  <path key={'hit/' + target.id} d={centerline} class="action-sankey-hit" stroke-width={Math.max(18, target.thickness)}
                    mix={on('click', () => select(target.id))} />
                ))}
                {links.map(({ target, band }) => (
                  <path key={'band/' + target.id} d={band} class="action-sankey-band" data-color={nodeColor(target)}
                    data-related={share(target.id)} data-selected={selected?.target.id === target.id}
                    mix={on('click', () => select(target.id))} />
                ))}
                {columns.flat().map((node) => (
                  <rect key={'node/' + node.id} x={node.x + (nodeWidth - nodeBarWidth) / 2} y={node.y} width={nodeBarWidth} height={node.thickness}
                    class="action-sankey-node-bar" data-color={nodeColor(node)}
                    data-related={node.kind === 'root' || share(node.id)} />
                ))}
              </svg>

              {columns.map((column, index) => {
                const street = columnStreets[index]
                const heading = index === 0 ? copy.sample : street ? labels.streets[street] : copy.later
                return (
                  <span key={index} class="action-sankey-column" style={{ insetInlineStart: xPercent(column[0].x), inlineSize: xPercent(nodeWidth) }}>{heading}</span>
                )
              })}

              {columns.flatMap((column, index) => column.map((node) => {
                const style = {
                  insetInlineStart: xPercent(node.x + 3),
                  insetBlockStart: node.y + node.thickness / 2 + 'px',
                  inlineSize: xPercent(nodeWidth - 6),
                }
                const label = !columnStreets[index] && node.branch ? branchLabel(node.branch) : nodeLabel(node)
                const content = <><strong>{label}</strong><small>{handsLabel(node.hands)}</small></>
                return node.kind === 'root' ? (
                  <div key={node.id} class="action-sankey-label" data-color="root" style={style}>{content}</div>
                ) : (
                  <button key={node.id} type="button" class="action-sankey-label" style={style}
                    data-color={nodeColor(node)} data-related={share(node.id)} aria-pressed={selected?.target.id === node.id}
                    aria-label={copy.nodeSummary(pathLabel(node), handsLabel(node.hands))} title={label}
                    mix={on('click', () => select(node.id))}>{content}</button>
                )
              }))}
            </div>
          </div>
          <figcaption><span class="action-sankey-scroll-note">{copy.scrollHint}</span>{copy.caption}{filters?.bluff ? ' ' + copy.bluffRule : null}</figcaption>
        </figure>
      </section>
    )
  }
}
