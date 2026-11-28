import { on, type Handle } from 'remix/component'

import { WorkbenchIcon } from '../../../ui/public/icons.tsx'
import {
  type ProfileActionLine, type ProfileActionLineGroup,
} from '../../../data/public/decision-profile-types.ts'
import { PROFILE_ACTION_LABELS, PROFILE_STREET_LABELS } from './decision-profile-labels.ts'

interface Props {
  root: ProfileActionLineGroup
  onReplay: (id: string) => Promise<void>
}

interface Stage {
  key: string
  group: ProfileActionLineGroup
  selected: number
  branch: ProfileActionLine
}

const number = new Intl.NumberFormat('zh-CN')
const percent = (rate: number) => (rate * 100).toFixed(1) + '%'
const actionsLabel = (branch: ProfileActionLine) => branch.actions.map((action) => PROFILE_ACTION_LABELS[action]).join(' → ')

export function ActionLineExplorer(handle: Handle<Props>) {
  let selectedPath: number[] = []
  let inspectedDepth = 0
  let useWholeSample = false

  return () => {
    const { root, onReplay } = handle.props
    const stages: Stage[] = []
    let group = root
    let key = 'root'

    while (group.branches.length) {
      const selected = selectedPath[stages.length] ?? 0
      const branch = group.branches[selected]
      stages.push({ key, group, selected, branch })
      group = branch.next
      key += '/' + selected
    }

    const inspected = stages[Math.min(inspectedDepth, stages.length - 1)]
    if (!inspected) return null

    function pickBranch(depth: number, index: number) {
      selectedPath = [...stages.slice(0, depth).map((stage) => stage.selected), index]
      inspectedDepth = depth
      void handle.update()
    }

    return (
      <section class="decision-profile-section" aria-label="行动线路径图">
        <header class="decision-profile-between">
          <div>
            <h3>行动线路径图</h3>
            <p>点击分支查看后续行动。同一手牌在每条路径上只计一次。</p>
          </div>
          <div class="action-line-mode" role="group" aria-label="统计比例口径">
            <button type="button" aria-pressed={!useWholeSample} mix={on('click', () => {
              useWholeSample = false
              void handle.update()
            })}>占上一步</button>
            <button type="button" aria-pressed={useWholeSample} mix={on('click', () => {
              useWholeSample = true
              void handle.update()
            })}>占全部有效手牌</button>
          </div>
        </header>

        <div class="action-line-explorer">
          <ol class="action-line-stages">
            {stages.map((stage, depth) => {
              const { branches, ended, otherHands, hands } = stage.group
              const denominator = useWholeSample ? root.hands : hands
              const street = branches[0].street
              const heading = branches.every((branch) => branch.street === street) ? PROFILE_STREET_LABELS[street] : '后续行动'

              return (
                <li key={stage.key} class="action-line-stage">
                  <header class="action-line-stage-heading">
                    <strong>{heading}</strong>
                    <small>{number.format(hands)} 手</small>
                  </header>
                  <ul class="action-line-branches">
                    {branches.map((branch, index) => {
                      const rate = branch.hands / denominator
                      return (
                        <li key={branch.street + ':' + branch.actions.join(',')}>
                          <button
                            type="button"
                            class="action-line-choice"
                            aria-pressed={index === stage.selected}
                            data-inspected={depth === inspectedDepth && index === stage.selected ? 'true' : undefined}
                            mix={on('click', () => pickBranch(depth, index))}
                          >
                            <span class="action-line-choice-label">
                              {heading === '后续行动' ? PROFILE_STREET_LABELS[branch.street] + ' · ' : ''}
                              {actionsLabel(branch)}
                            </span>
                            <span class="action-line-choice-stats">
                              <span>{number.format(branch.hands)} 手</span>
                              <strong>{percent(rate)}</strong>
                            </span>
                            <span class="action-line-meter" aria-hidden="true">
                              <span style={{ transform: 'scaleX(' + rate + ')' }} />
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                  {ended > 0 ? <small class="action-line-rest">无后续有效行动 · {number.format(ended)} 手</small> : null}
                  {otherHands > 0 ? <small class="action-line-rest">其余分支 · {number.format(otherHands)} 手</small> : null}
                </li>
              )
            })}
          </ol>

          <div class="action-line-detail decision-profile-between">
            <div role="status">
              <strong>{PROFILE_STREET_LABELS[inspected.branch.street]} · {actionsLabel(inspected.branch)}</strong>
              <p>{number.format(inspected.branch.hands)} 手 · 占上一步 {percent(inspected.branch.hands / inspected.group.hands)} · 占全部有效手牌 {percent(inspected.branch.hands / root.hands)}
                {!inspected.branch.next.branches.length ? ' · 无后续有效行动' : ''}
              </p>
            </div>
            <button type="button" class="rw-btn rw-btn-md rw-btn-outline decision-profile-replay" mix={on('click', () => onReplay(inspected.branch.exampleId))}>
              <WorkbenchIcon name="play" /> 回放代表手牌
            </button>
          </div>
        </div>
      </section>
    )
  }
}
