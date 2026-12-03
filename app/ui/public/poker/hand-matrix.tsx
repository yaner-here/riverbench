import type { Handle, MixValue, RemixNode } from 'remix/component'

import { grid } from '../../../data/public/poker.js'

type HandMatrixProps = {
  'aria-label': string
  layout: 'square' | 'compact'
  mix?: MixValue<HTMLDivElement>
  renderCell: (hand: string, index: number) => RemixNode
  children?: RemixNode
}

export function HandMatrix(handle: Handle<HandMatrixProps>) {
  return () => {
    const { 'aria-label': label, layout, mix, renderCell, children } = handle.props

    return (
      <div
        class={layout === 'square' ? 'rw-matrix-13x13 rw-matrix-13x13--square' : 'grid grid-cols-13 gap-[1px]'}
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
