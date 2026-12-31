/** What is drawn over the game: score, multiplier, stage, the boss's health bar, and the
 *  console in the bottom-left corner. */
import { IMG, type PowerKind } from './assets';
import * as C from './config';
import type { GameScreen } from './game';
import { Rect, clamp } from './gfx';
import type { Painter } from './painter';
import { POWERUPS } from './pickups';
import type { Player } from './player';
import { Warship } from './warship';

const CX = C.WIDTH / 2;
// One box for the whole console (HP, energy, power and bombs), so it fades as a single
// piece whenever the plane flies over any part of it.
const CONSOLE = new Rect(8, C.HEIGHT - 104, 170, 98);

// The line that says the autopilot is flying, in the other corner.
const NOTE = new Rect(C.WIDTH - 240, C.HEIGHT - 36, 234, 18);

/** Fades the console, and the line about the autopilot, out while the plane flies over it. */
export class HudFade {
  alpha = 255;
  note = 255;

  update(dt: number, playerRect: Rect): void {
    const step = C.HUD_FADE_SPEED * dt;
    const fade = (now: number, box: Rect): number => clamp(now + (box.overlaps(playerRect) ? -step : step), 0, 255);
    this.alpha = fade(this.alpha, CONSOLE);
    this.note = fade(this.note, NOTE);
  }
}

/** The score, multiplier, stage, boss bar and console, on top of the game. */
export function drawHud(g: Painter, game: GameScreen): void {
  const now = game.app.now;
  g.text(`SCORE ${game.score}`, C.TEXT_SMALL, C.WHITE, 10, 10, 'topleft');
  const m = game.multiplier;
  let color: C.RGB, label: string;
  if (m >= C.MAX_MULTIPLIER) {
    color = Math.floor(now / 150) % 2 ? C.HIGHLIGHT : C.ORANGE;
    label = 'X5.0 MAX';
  } else {
    color = m < 2 ? C.WHITE : m < 3.5 ? C.HIGHLIGHT : C.ORANGE;
    label = `X${m.toFixed(1)}`;
  }
  const rect = g.text(label, C.TEXT_SMALL, color, 10, 32, 'topleft');
  if (m > 1) g.bar(new Rect(rect.right + 8, 38, 40, 5), game.multHold / C.MULT_HOLD, C.GREEN);
  g.text(game.stageLabel, C.TEXT_SMALL, C.WHITE, C.WIDTH - 10, 10, 'topright');
  g.text(game.autoplayed ? 'SCORE NOT SAVED' : `HI ${game.best}`, C.TEXT_TINY, C.GREY, C.WIDTH - 10, 32, 'topright');

  const boss = game.boss;
  if (boss && boss.alive) {
    const armoured = boss.shielded;
    const bar = new Rect(75, 68, 300, 8);
    g.fillRect(C.PANEL, bar.x - 5, 49, bar.w + 10, 32, 0.6);       // the name would be lost against the hull
    g.text(boss.name, C.TEXT_TINY, armoured ? C.GREY : C.WHITE, CX, 58);
    g.fillRect([40, 40, 55], bar.x, bar.y, bar.w, bar.h);
    g.fillRect(C.WHITE, bar.x, bar.y, Math.round(bar.w * game.bossGhost / boss.maxHp), bar.h);
    g.fillRect(armoured ? C.DARK_GREY : C.RED, bar.x, bar.y, Math.round(bar.w * Math.max(0, boss.hp) / boss.maxHp), bar.h);
    if (boss instanceof Warship) for (const at of boss.marks) g.fillRect(C.BLACK, bar.x + bar.w * at - 1, bar.y, 2, bar.h);
    g.strokeRect(C.WHITE, bar, 1);
  }

  drawConsole(g, game);
  if (game.autoFlying) {
    g.alpha = game.hudFade.note / 255;
    g.fillRect(C.PANEL, NOTE.x, NOTE.y, NOTE.w, NOTE.h, 0.6);
    g.text('AUTOPLAY - MOVE TO TAKE OVER', C.TEXT_TINY, C.CYAN, NOTE.right - 6, NOTE.y + NOTE.h / 2, 'midright');
  }
  g.alpha = 1;
}

/** Bottom-left console: HP and energy meters, then weapon level, bombs and timers. */
function drawConsole(g: Painter, game: GameScreen): void {
  if (game.hudFade.alpha < 1) return;
  g.alpha = game.hudFade.alpha / 255;
  const p = game.player;
  const top = CONSOLE.y;
  const lowEnergy = p.energy < C.LOW_ENERGY && Math.floor(game.app.now / 300) % 2 === 0;
  drawMeter(g, 'HP', top + 5, p.health / C.PLAYER_HEALTH, C.RED, [255, 157, 136], [156, 38, 53],
    p.health <= C.PLAYER_HEALTH / 4 ? C.RED : C.GREY);
  // Energy drains smoothly, so its meter is one unbroken bar.
  drawMeter(g, 'EN', top + 21, p.energy / C.ENERGY_MAX, C.BLUE, [150, 190, 255], [30, 60, 160],
    lowEnergy ? C.RED : C.GREY, 1);
  drawStatus(g, p, top + 32);
}

/** A meter (HP, energy, power) split into slots with 4px gaps; each slot fills and
 *  empties gradually. With one slot it is a single unbroken bar. */
function drawMeter(g: Painter, label: string, y: number, frac: number, fill: C.RGB, light: C.RGB, dark: C.RGB,
  ink: C.RGB, slots = 5): void {
  const x = CONSOLE.x + 40;
  const level = clamp(frac, 0, 1);
  const slotW = (76 - 4 * (slots - 1)) / slots;      // 12 px for five slots, 76 px for one
  g.text(label, C.TEXT_TINY, ink, CONSOLE.x + 2, y + 3, 'midleft');
  g.fillRect([18, 18, 30], x - 1, y - 1, 78, 8);
  for (let i = 0; i < slots; i++) {
    const left = x + i * (slotW + 4);
    g.fillRect([60, 60, 75], left, y, slotW, 6);
    const width = Math.ceil(clamp(level * slots - i, 0, 1) * slotW);
    if (!width) continue;
    g.fillRect(fill, left, y, width, 6);
    g.fillRect(light, left, y, width, 1);
    g.fillRect(dark, left, y + 5, width, 1);
  }
}

/** Weapon level, bombs and running power-up timers, below the meters. */
function drawStatus(g: Painter, p: Player, by: number): void {
  const bx = CONSOLE.x;
  // Same five-slot meter as HP, one slot per weapon level.
  drawMeter(g, 'PWR', by + 5, p.weapon / C.MAX_WEAPON_LEVEL, C.ORANGE, [255, 214, 140], [170, 85, 20],
    p.weapon >= C.MAX_WEAPON_LEVEL ? C.HIGHLIGHT : C.GREY);
  g.text('BMB', C.TEXT_TINY, C.GREY, bx + 2, by + 30, 'midleft');
  for (let i = 0; i < C.MAX_BOMBS; i++) {
    g.image(i < p.bombs ? IMG.powerup_small.bomb : IMG.bomb_empty, bx + 40 + i * 20, by + 22);
  }
  let x = bx + 2;
  const timers: [PowerKind, number, number][] = [
    ['rapid', p.rapid, C.RAPID_CAP], ['shield', p.shield, C.SHIELD_TIME],
    ['missile', p.missiles, C.MISSILE_CAP],
  ];
  for (const [kind, left, total] of timers) {
    if (left <= 0) continue;
    g.image(IMG.powerup_small[kind], x, by + 44);
    g.bar(new Rect(x + 19, by + 52, 18, 4), left / total, POWERUPS[kind].color);
    x += 42;
  }
}
