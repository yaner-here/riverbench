import type { Handle, RemixNode } from 'remix/component'
import { DialogHeader } from '../../../../ui/public/controls/dialog-header.tsx'

type FilterPanelProps = {
  title: string
  closeLabel: string
  onClose: () => void
  class: string
  children: RemixNode
}

export function AnalyzeFilterPanel(handle: Handle<FilterPanelProps>) {
  return () => {
    const { title, closeLabel, onClose, class: layout, children } = handle.props
    return (
      <div role="dialog" aria-label={title}
        class={`rw-surface absolute left-0 top-[calc(100%+6px)] z-40 flex flex-col rounded-lg border border-white/10 bg-paper-elevation4 p-4 shadow-elevation-9 ${layout}`}>
        <DialogHeader class="flex items-center justify-between" closeLabel={closeLabel} onDismiss={onClose}>
          <strong class="text-[14px] font-semibold">{title}</strong>
        </DialogHeader>
        {children}
      </div>
    )
  }
}
