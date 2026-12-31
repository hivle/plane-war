/** Tells the page around the game (the site's game player), if any, what happens:
 *  for its commentary. Played in a tab of its own, this does nothing. */
import * as C from './config';
import type { GameScreen } from './game';

const GAME_ID = 'plane-war';
const QUIET_S = 1.0;            // small moments (a hit, a score milestone): only if nothing was said for a second
export const MILESTONE = 10000; // tell the site every time the score passes another this many
let lastTold = -Infinity;

type Detail = Record<string, unknown> & { text: string };

function tellSite(event: 'start' | 'progress' | 'over', detail: Detail): void {
  if (window.parent === window) return;            // (played in a tab of its own: no one to tell)
  try { window.parent.postMessage({ type: 'game-event', game: GAME_ID, event: event, detail: detail || {} }, location.origin); } catch (e) {}
}

/** The run in one line, for advice: score, health, gun, bombs, where you are. */
function state(g: GameScreen): string {
  const p = g.player;
  const boss = g.boss && g.boss.alive ? `, fighting ${g.boss.name} (${Math.max(0, Math.round(100 * g.boss.hp / g.boss.maxHp))}% hp left)` : '';
  return `${g.difficulty} difficulty, ${g.stageLabel} ${C.STAGES[g.stage].name}${g.loop ? ` (loop ${g.loop + 1})` : ''}, `
    + `score ${g.score}, health ${p.health}/${C.PLAYER_HEALTH}, power ${p.weapon}/${C.MAX_WEAPON_LEVEL}, bombs ${p.bombs}${boss}${g.autoplay ? ', on autoplay (the computer is flying)' : ''}`;
}

function facts(g: GameScreen): Record<string, unknown> {
  return { score: g.score, stage: g.stage + 1, wave: g.wave, health: g.player.health, state: state(g) };
}

export function start(g: GameScreen): void {
  lastTold = -Infinity;
  const where = g.startStage ? ` from stage ${g.startStage + 1}` : '';
  tellSite('start', { difficulty: g.difficulty, startStage: g.startStage + 1, ...facts(g),
    text: `Started a new run on ${g.difficulty}${where}${g.autoplay ? ', on autoplay' : ''}` });
}

/** A notable moment. `small` ones (hits, milestones) are dropped if anything was told less than a second ago. */
export function progress(g: GameScreen, text: string, small = false): void {
  if (small && g.timeAlive - lastTold < QUIET_S) return;
  lastTold = g.timeAlive;
  tellSite('progress', { ...facts(g), text });
}

export function over(g: GameScreen, quit = false): void {
  const { best } = g;
  const how = quit ? 'Abandoned the run' : 'Shot down';
  tellSite('over', { result: 'lose', best, kills: g.kills, accuracy: g.accuracy, ...facts(g),
    text: `${how} on ${g.stageLabel} with ${g.score} points (best ${best})${g.autoplayed ? ', autoplay was used so the score is not saved' : ''}` });
}
