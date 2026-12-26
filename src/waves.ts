/** Which enemies each wave sends, and when. */
import * as C from './config';
import { rand } from './gfx';

/** What a wave can send: any patrol, or one of these. */
const OTHER_KINDS = ['fighter', 'ace', 'drones', 'gunship', 'boss'] as const;
export type SpawnKind = (typeof OTHER_KINDS)[number] | C.PatrolKey;
const SPAWN_KINDS: readonly string[] = [...OTHER_KINDS, ...Object.keys(C.PATROLS)];
export const isSpawnKind = (kind: string): kind is SpawnKind => SPAWN_KINDS.includes(kind);

/** [seconds into the wave, what to send], in order. */
export type Plan = [number, SpawnKind][];

/** The enemies of wave n and when they appear. Pressure grows through numbers,
 *  formations and how many enemies shoot - small enemies never get tougher.
 *  Each stage leans on a different enemy: drones on the coast, gunships at night. */
export function buildWave(n: number): Plan {
  if (n % C.BOSS_EVERY === 0) return [[2.5, 'boss']];
  const stage = Math.floor((n - 1) / C.BOSS_EVERY) % C.STAGES.length;
  const plan: Plan = [];
  let t = 1.0;
  // Substitute patrols for existing slots, and cap concurrent formations on long runs.
  const pressure = Math.min(n, 14);
  const gap = Math.max(0.53, 1.15 - 0.06 * pressure);
  const roster = C.STAGES[stage].patrol;
  const wave = n % C.BOSS_EVERY;
  let index = wave - 1;
  for (let i = 0; i < Math.min(6 + 2 * pressure, 28); i++) {
    const special = i % 5 === 2 && (n > 1 || i === 2);
    plan.push([t, special ? roster[index++ % roster.length] : 'fighter']);
    t += gap * rand(0.7, 1.3);
  }
  const add = (count: number, kind: SpawnKind, from: number, to: number): void => {
    for (let i = 0; i < count; i++) plan.push([rand(from, to), kind]);
  };
  if (n >= 2) add(Math.min(4, Math.floor((n + 1) / 2)) + (stage === 1 ? 1 : 0), 'drones', 2, t);
  if (n >= 3) add(Math.min(2, 1 + Math.floor((n - 3) / 4)) + (stage === 2 ? 1 : 0), 'gunship', 3, Math.max(3.5, t * 0.8));
  if (n >= 4) add(1 + Number(n >= 9 || stage === 1), 'ace', 2, Math.max(2.5, t * 0.7));
  return plan.sort((a, b) => a[0] - b[0]);
}
