import { on, type Handle } from 'remix/component'
import { getUiLocale } from '../../../ui/public/i18n/locale-scope.tsx'
import { analyzeCopy } from './copy.ts'
import { analyzeFilterCopy } from './filters/copy.ts'
import { TAG_COLORS } from './filters/filter-state.ts'
import { analyzeReplayCopy } from './replay/copy.ts'

type TagColorPickerProps = {
  value: string
  onSelect: (color: (typeof TAG_COLORS)[number]) => void
}

export function TagColorPicker(handle: Handle<TagColorPickerProps>) {
  return () => {
    const { value, onSelect } = handle.props
    const locale = getUiLocale(handle)
    const names = analyzeFilterCopy(locale).tagColorNames
    const copy = analyzeReplayCopy(locale)
    return (
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label={analyzeCopy(locale).tagColor}>
        {TAG_COLORS.map((color) => {
          const label = names[color.id] ?? color.label
          const selected = color.id === value
          return (
            <button key={color.id} type="button" title={label} aria-label={copy.tagColor(label)}
              aria-pressed={selected}
              class={`h-5 w-5 rounded-full border-2 transition-transform ${selected ? 'scale-110 border-white' : 'border-transparent opacity-75 hover:opacity-100'}`}
              style={{ backgroundColor: color.hex }} mix={on('click', () => onSelect(color))} />
          )
        })}
      </div>
    )
  }
}
