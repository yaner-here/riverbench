import type { Handle, MixValue, RemixNode } from 'remix/component'

import { grid } from '../../../data/public/poker.js'

const layouts = {
  square: 'rw-matrix-13x13 rw-matrix-13x13--square',
  standard: 'rw-matrix-13x13',
  compact: 'grid grid-cols-13 gap-[1px]',
  spaced: 'grid grid-cols-13 gap-0.5',
}

type HandMatrixProps = {
  'aria-label': string
  layout: keyof typeof layouts
  class?: string
  mix?: MixValue<HTMLDivElement>
  renderCell: (hand: string, index: number) => RemixNode
  children?: RemixNode
}

export function HandMatrix(handle: Handle<HandMatrixProps>) {
  return () => {
    const { 'aria-label': label, layout, class: className, mix, renderCell, children } = handle.props

    return (
      <div
        class={[layouts[layout], className].filter(Boolean).join(' ')}
        role="group"
        aria-label={label}
        mix={mix}
      >
        {grid.map(renderCell)}
        {children}
      </div>
    )
  }
}
