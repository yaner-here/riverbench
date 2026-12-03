import type { Handle, RemixNode } from 'remix/component'

const styles = {
  standard: { box: 'rw-kpi-box', label: 'rw-kpi-label', value: 'rw-kpi-value' },
  inset: {
    box: 'rw-kpi-box rounded-lg bg-paper-elevation2 p-3 border border-white/5',
    label: 'rw-kpi-label text-[11px] text-text-secondary',
    value: 'rw-kpi-value text-[20px] font-semibold',
  },
  compact: {
    box: 'rw-kpi-box flex-1 min-w-[140px] rounded-lg bg-paper-elevation2 p-3 border border-white/5',
    label: 'text-[11px] text-text-secondary',
    value: 'font-heading text-[20px] font-bold mt-0.5',
  },
  prominent: {
    box: 'rw-kpi-box rounded-lg bg-paper-elevation1 border border-white/10 p-4',
    label: 'text-[11px] text-text-secondary',
    value: 'font-heading text-[24px] font-bold mt-1',
  },
  inline: { box: 'rw-kpi-box', label: 'rw-kpi-label', value: 'mt-1 text-[15px] font-semibold' },
}

type MetricCardProps = {
  label: RemixNode
  children: RemixNode
  description?: RemixNode
  variant?: keyof typeof styles
  valueClass?: string
  testId?: string
  valueTestId?: string
}

export function MetricCard(handle: Handle<MetricCardProps>) {
  return () => {
    const { label, children, description, variant = 'standard', valueClass, testId, valueTestId } = handle.props
    const style = styles[variant]
    return (
      <div class={style.box} data-tst={testId}>
        <div class={style.label}>{label}</div>
        <div class={[style.value, valueClass].filter(Boolean).join(' ')} data-tst={valueTestId}>{children}</div>
        {description}
      </div>
    )
  }
}
