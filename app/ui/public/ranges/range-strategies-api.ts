import type { RangeStrategyInput, RangeStrategyRecord } from '../../../data/public/range-strategies.ts'
import { routes } from '../../../routes.ts'

async function request<T>(
  url: string,
  signal: AbortSignal | undefined,
  write?: { method: 'POST' | 'PATCH'; fields: Partial<RangeStrategyInput> },
): Promise<T> {
  const response = await fetch(url, {
    signal,
    credentials: 'same-origin',
    ...(write && {
      method: write.method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(write.fields),
    }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error ?? `Range strategy request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

export function listRangeStrategies(signal?: AbortSignal): Promise<{ results: RangeStrategyRecord[] }> {
  return request(routes.workbenchApi.rangeStrategiesList.href(), signal)
}

export function createRangeStrategy(input: RangeStrategyInput, signal?: AbortSignal): Promise<RangeStrategyRecord> {
  return request(routes.workbenchApi.rangeStrategiesCreate.href(), signal, { method: 'POST', fields: input })
}

export function updateRangeStrategy(
  id: string, input: Partial<RangeStrategyInput>, signal?: AbortSignal,
): Promise<RangeStrategyRecord> {
  return request(routes.workbenchApi.rangeStrategiesUpdate.href({ id }), signal, { method: 'PATCH', fields: input })
}
