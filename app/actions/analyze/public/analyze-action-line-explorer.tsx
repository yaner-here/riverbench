import { on, ref, type Handle } from 'remix/component'

import type { ProfileActionLine, ProfileActionLineGroup } from '../../../data/public/decision-profile-types.ts'
import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import { PROFILE_ACTION_LABELS, PROFILE_STREET_LABELS } from './decision-profile-labels.ts'
import { buildActionSankey, sharesActionPath, type SankeyNode } from './decision-profile-sankey.ts'

interface Props {
  root: ProfileActionLineGroup
  onReplay: (id: string) => Promise<void>
}

const number = new Intl.NumberFormat('zh-CN')
const percent = (rate: number) => rate > 0 && rate < 0.0005 ? '<0.1%' : (rate * 100).toFixed(1) + '%'
const actionsLabel = (branch: ProfileActionLine) => branch.actions.map((action) => PROFILE_ACTION_LABELS[action]).join(' → ')
const branchLabel = (branch: ProfileActionLine) => PROFILE_STREET_LABELS[branch.street] + ' ' + actionsLabel(branch)

function nodeLabel(node: SankeyNode) {
  if (node.branch) return actionsLabel(node.branch)
  if (node.kind === 'ended') return '无后续行动'
  if (node.kind === 'other') return '其余分支'
  return '有效手牌'
}

function nodeColor(node: SankeyNode) {
  return node.branch?.actions.at(-1) ?? node.kind
}

function pathLabel(prefix: ProfileActionLine[], node: SankeyNode) {
  const labels = [...prefix, ...node.path].map(branchLabel)
  if (!node.branch) labels.push(nodeLabel(node))
  return labels.join(' / ')
}

export function ActionLineExplorer(handle: Handle<Props>) {
  let selectedId: string | null = null
  let scope: ProfileActionLine[] = []
  let viewport: HTMLDivElement | undefined
  let previousGroup: ProfileActionLineGroup | undefined
  let layout: ReturnType<typeof buildActionSankey> | undefined

  function select(id: string | null) {
    selectedId = id
    void handle.update()
  }

  async function changeScope(next: ProfileActionLine[]) {
    scope = next
    selectedId = null
    const signal = await handle.update()
    if (signal.aborted) return
    viewport?.scrollTo({ left: 0 })
    viewport?.focus({ preventScroll: true })
  }

  return () => {
    const { root, onReplay } = handle.props
    const group = scope.at(-1)?.next ?? root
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
      <section class="decision-profile-section" aria-label="行动线桑基图">
        <header class="decision-profile-between">
          <div>
            <h3>行动线桑基图</h3>
            <p>连线越宽，经过的手牌越多。选一条连线或节点，高亮它的前序与后续路径。</p>
          </div>
          <div class="decision-profile-inline">
            {scope.length ? <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" mix={on('click', () => changeScope([]))}>返回全图</button> : null}
            <button type="button" class="rw-btn rw-btn-sm rw-btn-outline" disabled={!selected} mix={on('click', () => select(null))}>清除高亮</button>
          </div>
        </header>

        <div class="action-sankey-detail decision-profile-between">
          <div class="action-sankey-description" role="status">
            {selected ? (
              <>
                <strong>{pathLabel(scope, selected.target)}</strong>
                <p>{number.format(selected.target.hands)} 手 · 占起点 {percent(selected.target.hands / selected.source.hands)} · 占全部有效手牌 {percent(selected.target.hands / root.hands)}</p>
              </>
            ) : (
              <p>{scope.length ? scope.map(branchLabel).join(' / ') + ' · ' : ''}{number.format(group.hands)} 手可浏览</p>
            )}
          </div>
          {selected ? (
            <div class="decision-profile-inline">
              {selected.target.exampleIds.map((id, index) => (
                <button key={id} type="button" class="rw-btn rw-btn-md rw-btn-outline decision-profile-replay" mix={on('click', () => onReplay(id))}>
                  <WorkbenchIcon name="play" /> 回放 {index + 1}
                </button>
              ))}
              {canFocus ? (
                <button type="button" class="rw-btn rw-btn-md rw-btn-outline" mix={on('click', () => changeScope([...scope, ...selected.target.path]))}>
                  聚焦后续分支
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <figure class="action-sankey">
          <div class="action-sankey-viewport" role="region" aria-label="桑基图，可横向滚动" tabIndex={0} mix={ref((element) => { viewport = element })}>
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
                const heading = index === 0 ? '样本' : street ? PROFILE_STREET_LABELS[street] : '后续行动'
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
                const content = <><strong>{label}</strong><small>{number.format(node.hands)} 手</small></>
                return node.kind === 'root' ? (
                  <div key={node.id} class="action-sankey-label" data-color="root" style={style}>{content}</div>
                ) : (
                  <button key={node.id} type="button" class="action-sankey-label" style={style}
                    data-color={nodeColor(node)} data-related={share(node.id)} aria-pressed={selected?.target.id === node.id}
                    aria-label={pathLabel(scope, node) + '，' + number.format(node.hands) + ' 手'} title={label}
                    mix={on('click', () => select(node.id))}>{content}</button>
                )
              }))}
            </div>
          </div>
          <figcaption><span class="action-sankey-scroll-note">可横向滑动查看后续行动。 </span>选中的连线若有多个后续分支，会一起高亮。可聚焦主分支，查看总图中汇总的后续。</figcaption>
        </figure>
      </section>
    )
  }
}
