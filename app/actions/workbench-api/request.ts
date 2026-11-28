export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  })
}

export async function readJsonBody(request: Request): Promise<Record<string, any>> {
  const parsed = await request.json().catch(() => null)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('需要有效 JSON 对象。')
  }
  return parsed as Record<string, any>
}

export function parseClampedInt(raw: unknown, fallback: number, min: number, max?: number): number {
  if (raw === null || raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  const truncated = Math.trunc(n)
  const lo = Math.max(min, truncated)
  return max !== undefined ? Math.min(max, lo) : lo
}
