import { on, type Handle, type RemixNode } from 'remix/component'

type Choice = string | number | boolean
type LabeledChoice<T extends Choice> = readonly [T, RemixNode]

function isLabeled<T extends Choice>(entry: T | LabeledChoice<T>): entry is LabeledChoice<T> {
  return Array.isArray(entry)
}

type SegmentedControlProps<T extends Choice> = {
  options: readonly (T | LabeledChoice<T>)[]
  value: T
  onChange: (value: T) => void
  label: string
  renderLabel?: (value: T) => RemixNode
  disabled?: boolean
  class?: string
}

export function SegmentedControl<T extends Choice>(handle: Handle<SegmentedControlProps<T>>) {
  return () => {
    const { options, value, onChange, label, renderLabel, disabled, class: className } = handle.props
    return (
      <div class={['rw-toggle-group', className].filter(Boolean).join(' ')} role="group" aria-label={label}>
        {options.map((entry) => {
          const [option, content]: LabeledChoice<T> = isLabeled(entry)
            ? entry
            : [entry, renderLabel ? renderLabel(entry) : String(entry)]
          return (
            <button key={`${typeof option}:${option}`} type="button" class="rw-toggle-btn" disabled={disabled}
              aria-pressed={value === option} mix={on('click', () => onChange(option))}>
              {content}
            </button>
          )
        })}
      </div>
    )
  }
}
