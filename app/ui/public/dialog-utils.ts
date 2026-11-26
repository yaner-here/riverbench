/**
 * SSR-safe native dialog, top-layer exit animation, IME composition, and
 * assistive status announcement helpers for River Workbench.
 */

let supportsDisplayTransition: boolean | undefined

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  void getComputedStyle(probe).display
  probe.style.display = 'none'
  supportsDisplayTransition = getComputedStyle(probe).display === 'block'
  probe.remove()
  return supportsDisplayTransition
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  )
}

/**
 * Returns true when a keyboard event occurs during IME composition (e.g. CJK input).
 */
export function isImeComposing(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing || event.keyCode === 229)
}

/**
 * Light-dismiss backdrop click fallback for modal `<dialog closedby="any">` elements.
 * No-ops in browsers with native `HTMLDialogElement.prototype.closedBy` support.
 */
export function handleDialogBackdropClick(event: MouseEvent, onDismiss: () => void): void {
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
    return
  }
  if (event.target !== event.currentTarget) return
  const dialog = event.currentTarget
  if (typeof HTMLElement === 'undefined' || !(dialog instanceof HTMLElement)) return
  const rect = dialog.getBoundingClientRect()
  const isDialogContent =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width
  if (isDialogContent) return
  onDismiss()
}

/**
 * Closes a top-layer `<dialog>` with graceful exit animation fallback for browsers
 * lacking native `overlay` + discrete `display` transitions (Firefox / Safari).
 */
export function closeTopLayerDialog(dialog: HTMLDialogElement | undefined, onAfterClose?: () => void): void {
  if (!dialog) {
    onAfterClose?.()
    return
  }
  if (!dialog.open) {
    onAfterClose?.()
    return
  }
  if (supportsTopLayerExit()) {
    dialog.close()
    onAfterClose?.()
    return
  }
  if (dialog.hasAttribute('data-closing')) return
  dialog.setAttribute('data-closing', '')
  const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : []
  if (animations.length === 0) {
    dialog.removeAttribute('data-closing')
    if (dialog.open) dialog.close()
    onAfterClose?.()
    return
  }
  void Promise.race([
    Promise.allSettled(animations.map((a) => a.finished)),
    new Promise<void>((resolve) => setTimeout(resolve, 400)),
  ]).then(() => {
    if (!dialog.hasAttribute('data-closing')) return
    dialog.removeAttribute('data-closing')
    if (dialog.open) dialog.close()
    onAfterClose?.()
  })
}

/**
 * Announces transient status updates to assistive technology via `document.ariaNotify()`
 * when supported, falling back to the persistent `#rw-live-announcer` live region.
 */
export function announceStatus(message: string): void {
  if (typeof document === 'undefined' || !message) return
  const doc = document as Document & { ariaNotify?: (msg: string) => void }
  if (typeof doc.ariaNotify === 'function') {
    doc.ariaNotify(message)
    return
  }
  const liveRegion = document.getElementById('rw-live-announcer')
  if (!liveRegion) return
  liveRegion.textContent = ''
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      liveRegion.textContent = message
    })
  } else {
    liveRegion.textContent = message
  }
}
