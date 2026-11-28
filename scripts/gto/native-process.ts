export async function runSolver(bin: string, args: string[], label: string): Promise<{ stdout: string; elapsedMs: number }> {
  const t0 = performance.now()
  const proc = Bun.spawn([bin, ...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  const elapsedMs = Math.round(performance.now() - t0)
  if (exitCode !== 0) {
    throw new Error(`${label} failed (exit ${exitCode}): ${stderr.trim()}`)
  }
  return { stdout, elapsedMs }
}
