import { on, type Handle, type RemixNode } from 'remix/component'
import { closeTopLayerDialog } from '../dialog-utils.ts'
import { WorkbenchIcon } from '../icons.tsx'

type DialogHeaderProps = {
  children: RemixNode
  closeLabel: string
  class: string
  iconClass?: string
  onDismiss?: () => void
}

export function DialogHeader(handle: Handle<DialogHeaderProps>) {
  return () => {
    const { children, closeLabel, class: className, iconClass, onDismiss } = handle.props
    return (
      <div class={className}>
        {children}
        <button type="button" class="rw-icon-btn" aria-label={closeLabel}
          mix={on('click', (event) => {
            if (onDismiss) onDismiss()
            else closeTopLayerDialog(event.currentTarget.closest('dialog') ?? undefined)
          })}>
          <WorkbenchIcon name="close" class={iconClass} />
        </button>
      </div>
    )
  }
}
