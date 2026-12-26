/** Which enemies each wave sends, and when. */
import * as C from './config';
import { rand } from './gfx';

/** What a wave can send: any patrol, or one of these. */
const OTHER_KINDS = ['fighter', 'vee', 'wall', 'ace', 'drones', 'gunship', 'flagCarrier', 'flagWarlord', 'midboss', 'boss'] as const;
export type SpawnKind = (typeof OTHER_KINDS)[number] | C.PatrolKey;
const SPAWN_KINDS: readonly string[] = [...OTHER_KINDS, ...Object.keys(C.PATROLS)];
export const isSpawnKind = (kind: string): kind is SpawnKind => SPAWN_KINDS.includes(kind);

/** [seconds into the wave, what to send], in order. */
export type Plan = [number, SpawnKind][];

const stageOf = (n: number): number => Math.floor((n - 1) / C.BOSS_EVERY) % C.STAGES.length;

/** The boss that comes in wave n, if any: the stage's own in every fifth, or its mid-boss. */
export function bossOf(n: number): C.BossKey | undefined {
  const { boss, midboss } = C.STAGES[stageOf(n)];
  if (n % C.BOSS_EVERY === 0) return boss;
  return C.WAVES[stageOf(n)][n % C.BOSS_EVERY - 1].units.midboss ? midboss : undefined;
}

/** The enemies of wave n and when they appear, from the table in config.ts (later loops use
 *  it again, with more in the thin waves). Each kind is spread evenly over the wave, so no
 *  stretch of it is empty and the mix is the same on every run; the exact moments vary. */
export function buildWave(n: number): Plan {
  if (n % C.BOSS_EVERY === 0) return [[C.BOSS_ENTRY, 'boss']];
  const { len, units } = C.WAVES[stageOf(n)][n % C.BOSS_EVERY - 1];
  const plan: Plan = [];
  let flagships = 0;
  const list = Object.entries(units) as [C.WaveUnit, number][];
  const total = list.reduce((sum, [, count]) => sum + count, 0);
  const crowd = n > C.STAGES.length * C.BOSS_EVERY ? Math.max(1, C.LOOP_CROWD * len / total) : 1;
  for (const [unit, planned] of list) {
    if (unit === 'flagCarrier' || unit === 'flagWarlord') {
      plan.push([len * C.FLAGSHIP.arrive[flagships++], unit]);
      continue;
    }
    if (unit === 'midboss') {
      plan.push([C.BOSS_ENTRY, unit]);
      continue;
    }
    const count = Math.round(planned * crowd);
    // The big and the rare ones give the small fry a moment to arrive first.
    const late = unit === 'gunship' || unit === 'ace' || count < 4;
    const [start, span] = late ? [2.5, len - 3] : [1, len];
    for (let i = 0; i < count; i++) {
      const when = start + span * (i + rand(0.15, 0.85)) / count;
      if (unit !== 'darts') plan.push([when, unit]);
      else for (let k = 0; k < C.DART_BURST.count; k++) plan.push([when + k * C.DART_BURST.every, 'dart']);
    }
  }
  const walls = plan.filter(([, kind]) => kind === 'wall').map(([when]) => when).sort((a, b) => a - b);
  const [before, after] = C.VEE.clear;
  for (const entry of plan) {
    if (entry[1] !== 'vee') continue;
    for (const wall of walls) if (entry[0] > wall - before && entry[0] < wall + after) entry[0] = wall + after;
  }
  return plan.sort((a, b) => a[0] - b[0]);
}
