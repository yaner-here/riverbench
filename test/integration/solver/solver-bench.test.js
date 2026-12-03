import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectRoot } from '../../support/project-root.ts'

const run = (args, env = process.env) => Bun.spawnSync([
  process.execPath, 'run', 'solver:bench', ...args,
], { cwd: projectRoot, env, stdout: 'pipe', stderr: 'pipe' });

test('benchmark CLI runs selected synthetic case repeatedly and never touches configured DB', () => {
  const dir = mkdtempSync(join(tmpdir(), 'river-bench-'));
  try {
    const db = join(dir, 'application.sqlite');
    const data = 'not a valid database; benchmark must not open it';
    writeFileSync(db, data);
    const env = { ...process.env, GTO_DB: db };
    const a = run(['river', '2'], env);
    const b = run(['river'], env);
    expect(a.exitCode).toBe(0);
    expect(b.exitCode).toBe(0);
    const x = JSON.parse(a.stdout.toString());
    const y = JSON.parse(b.stdout.toString());
    expect(x).toMatchObject({
      fixture: 'river', repeats: 2, nodes: 33, matchups: 4, iterations: 350, work: 44800,
      nashConvBB: y.nashConvBB, oopEVBB: y.oopEVBB,
    });
    expect(x.samplesMs).toHaveLength(2);
    expect(x.samplesMs.every(v => Number.isFinite(v) && v >= 0)).toBe(true);
    expect(x.medianMs).toBeCloseTo((x.samplesMs[0] + x.samplesMs[1]) / 2, 2);
    expect(x.processPeakRssKiB).toBeGreaterThan(0);
    expect(readFileSync(db, 'utf8')).toBe(data);
    expect(readdirSync(dir)).toEqual(['application.sqlite']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('benchmark CLI rejects arbitrary fixtures, excessive repeats and raw solver flags', () => {
  for (const args of [['constructor'], ['river', '6'], ['river', '01'], ['river', '1', '--expanded']]) {
    const out = run(args);
    expect(out.exitCode).toBe(1);
    expect(out.stdout.toString()).toBe('');
    expect(out.stderr.toString()).toContain('Usage: bun run solver:bench');
  }
});
