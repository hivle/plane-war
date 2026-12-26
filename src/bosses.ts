/** The bosses: what they all share, and the six that fly. Leviathan is in leviathan.ts. */
import { IMG } from './assets';
import * as C from './config';
import { Enemy } from './enemies';
import { Anim } from './entity';
import type { GameScreen } from './game';
import { Vec, clamp } from './gfx';
import type { Painter } from './painter';

/** What the six flying bosses share: they fly in (can't be hurt yet), have three phases
 *  separated by short invulnerable breaks, drop a pickup for every 8% of health lost
 *  (in game.ts), smoke when badly damaged and breathe waves of slow fireballs from
 *  both wings. Subclasses add move() and attack(). Leviathan keeps the health, phases
 *  and breaks but has its own update() and lootStep. */
export abstract class Boss extends Enemy {
  name: string;
  entering = true;
  ringDamage = 0;                 // damage dealt since the last HP ring dropped
  protected angle = 0;            // sweep position; integrated so speed changes don't jump
  protected timers: Record<string, number> = {};
  protected anim: Anim;
  protected breakTimer = 0;
  protected lastPhase = 1;
  private smokeTimer = 0;
  private fireballTimer = C.BOSS_FIREBALLS.first;

  constructor(readonly key: C.BossKey, hp: number) {
    const frames = IMG.boss[key];
    super(frames[0], C.WIDTH / 2, -frames[0].h / 2 - 10, hp);
    this.score = C.BOSS.score;
    this.rings = C.BOSS.death_rings;
    this.size = 'boss';
    this.name = C.BOSSES[key].name;
    this.anim = new Anim(frames, key === 'rotor' ? 0.045 : 0.09);
  }

  get invulnerable(): boolean {
    return this.entering || this.breakTimer > 0;
  }

  /** The health bar is grey: nothing you can shoot would take any off. */
  get shielded(): boolean {
    return this.invulnerable;
  }

  /** Damage it takes to knock one ring or coin loose. */
  get lootStep(): number {
    return this.maxHp * 0.08;
  }

  get phase(): 1 | 2 | 3 {
    const frac = this.hp / this.maxHp;
    return frac > C.BOSS.phases[0] ? 1 : frac > C.BOSS.phases[1] ? 2 : 3;
  }

  get muzzle(): Vec {
    return this.pos.plus(0, this.rect.h / 2 - 10);
  }

  /** How far it can move left/right of centre without leaving the screen. */
  get sweep(): number {
    return Math.max(0, (C.WIDTH - this.rect.w) / 2 - 4);
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.setImage(this.anim.update(dt));
    if (this.entering) {
      this.pos.y += 92 * dt;
      if (this.pos.y >= C.BOSS.y) {
        this.pos.y = C.BOSS.y;
        this.entering = false;
      }
      this.sync();
      return;
    }
    if (this.phase > this.lastPhase) {
      this.lastPhase = this.phase;
      this.breakTimer = C.BOSS.break_time;
      game.bossPhaseBreak(this);
    }
    if (this.hp < this.maxHp / 2) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.3;
        game.smoke(this);
      }
    }
    if (this.breakTimer > 0) {
      this.breakTimer -= dt;          // holds still and doesn't attack
      return;
    }
    this.move(dt);
    this.sync();
    for (const key of Object.keys(this.timers)) this.timers[key] -= dt;
    this.attack(dt, game);
    // Every boss: a wave of slow fireballs from both wings, bigger and more often each phase.
    this.fireballTimer -= dt;
    if (this.fireballTimer <= 0) {
      this.fireballTimer = C.BOSS_FIREBALLS.every[this.phase - 1];
      game.fireFireballs(this, C.BOSS_FIREBALLS.count[this.phase - 1]);
    }
  }

  protected move(dt: number): void {
    this.angle += C.BOSS.sweep[this.phase - 1] * dt;
    this.pos.x = C.WIDTH / 2 + this.sweep * Math.sin(this.angle);
  }

  protected abstract attack(dt: number, game: GameScreen): void;
}

/** The two bays in each boss's wings: where they are (x to both sides), seconds between
 *  launches, and whether Darts come out instead of drones. */
const BAYS: Record<C.FlyerKey, { x: number; y: number; every: number; darts?: boolean }> = {
  rotor: { x: 57, y: 8, every: 7 },
  manta: { x: 69, y: -10, every: 7, darts: true },
  eclipse: { x: 94, y: -30, every: 7 },
  blizzard: { x: 90, y: -18, every: 7 },
  furnace: { x: 74, y: -40, every: 5.8 },
  phoenix: { x: 90, y: -35, every: 7, darts: true },
};
const JEWEL = { x: 97, y: 24 };       // PHOENIX's red wing jewels, which its beam comes from

/** The six flying bosses: the same entry, phase breaks and spinning fireballs, each with
 *  its own attacks. */
export class StageBoss extends Boss {
  declare readonly key: C.FlyerKey;
  private volley = 0;
  private beams = 0;              // PHOENIX: how many times phase 3 has called for its beam or rockets
  private still = 0;              // seconds left holding still, so a beam stays on its wing

  constructor(key: C.FlyerKey, hp: number) {
    super(key, hp);
    this.timers = { main: 1.0, extra: 3.5, bay: 2.4 };
  }

  private port(side: number): Vec {
    const { x, y } = BAYS[this.key];
    return this.pos.plus(x * side, y);
  }

  drawBays(g: Painter, ox: number, oy: number): void {
    const { every, darts } = BAYS[this.key];
    const left = this.timers.bay;
    const elapsed = every - left;
    const opening = left < 1;
    const open = clamp((opening ? 1 - left : 0.82 - elapsed) / 0.6, 0, 1);
    const shutter = Math.round(21 * (1 - open));
    for (const side of [-1, 1]) {
      const center = this.port(side);
      const x = Math.round(center.x + ox), y = Math.round(center.y + oy);
      g.fillRect([24, 24, 34], x - 23, y - 28, 46, 56);
      g.fillRect([6, 9, 16], x - 21, y - 26, 42, 52);
      if (opening) g.imageCentered(darts ? IMG.patrol.dart[0] : IMG.drone[0], x, y);
      for (const dir of [-1, 1]) {
        const edge = dir < 0 ? x - 21 : x + 21 - shutter;
        if (shutter) {
          g.fillRect([66, 72, 81], edge, y - 26, shutter, 52);
          for (let i = -24; i <= 24; i += 8) g.fillRect([40, 46, 53], edge, y + i, shutter, 2);
          g.fillRect([128, 136, 138], dir < 0 ? edge + shutter - 1 : edge, y - 25, 1, 50);
        }
        g.fillRect(open > 0 ? C.ORANGE : [130, 143, 143], x + dir * 17 - 3, y + 24, 6, 3);
      }
    }
  }

  protected move(dt: number): void {
    if (this.still > 0) {
      this.still -= dt;
      return;
    }
    super.move(dt);
    this.pos.y = C.BOSS.y + 12 * (1 - Math.cos(this.angle * 2));
    if (this.key === 'manta' || this.key === 'phoenix') {
      this.pos.y = C.BOSS.y + (this.key === 'phoenix' ? 32 : 24) * (1 - Math.cos(this.angle * 2));
    }
  }

  protected attack(_dt: number, game: GameScreen): void {
    const t = this.timers, p = this.phase;
    if (t.bay <= 0) {
      const { every, darts } = BAYS[this.key];
      for (const side of [-1, 1]) game.launchEscort(this.port(side), side, darts === true);
      t.bay = every;
    }
    if (t.main <= 0) {
      const n = this.volley++;
      const wing = this.rect.w * 0.33;
      switch (this.key) {
        case 'rotor':
          game.fireOrbs(this.pos.plus(n % 2 ? wing : -wing, 50), 3 + 2 * (p - 1), 16, true);
          t.main = 1.65 - p * 0.19;
          break;
        case 'manta':
          for (const side of [-1, 1]) {
            game.firePattern(this.pos.plus(wing * side, 10), 'blade', 90 + side * (20 + n % 5 * 9), -side);
          }
          t.main = n % 5 === 4 ? 1.5 : 0.25;
          break;
        case 'eclipse':
          game.fireSpiral(this.muzzle, 90 + (n % 9) * (n % 18 < 9 ? 18 : -18), p + 2);
          t.main = n % 9 === 8 ? 1.4 : 0.17;
          break;
        case 'blizzard': {
          // Alternate the open lane between left, centre and right.
          const gap = [2, 5, 8, 5][n % 4];
          for (let lane = 0; lane < 11; lane++) {
            if (Math.abs(lane - gap) > 1) game.firePattern(new Vec(25 + lane * 40, this.pos.y + 34), 'shard', 90);
          }
          t.main = 2.25 - p * 0.22;
          break;
        }
        case 'furnace':
          for (let j = 0; j < 10 + p * 2; j++) {
            game.firePattern(this.pos.plus(n % 2 ? wing : -wing, 8), 'ember', 360 * j / (10 + p * 2) + n * 11);
          }
          t.main = n % 2 ? 2.1 : 0.48;
          break;
        case 'phoenix':
          if (n % 12 < 8) {
            for (const side of [-1, 1]) game.fireSpiral(this.pos.plus(side * wing, 10), 90 + side * (n % 12 * 13 - 45), 2);
          } else {
            for (const offset of [-18, 0, 18]) game.firePattern(this.muzzle, 'shard', 90 + offset + (n % 12 - 9) * 8);
          }
          t.main = n % 12 === 11 ? 1.6 : 0.27;
          break;
      }
    }
    if (t.extra > 0) return;
    t.extra = 5 - p * 0.6;
    switch (this.key) {
      case 'rotor':
        for (const side of [-1,1]) {
          game.firePattern(this.pos.plus(side * 110, 48), 'shard', 90 + side * 12);
          if (p > 1) game.fireRocket(this.pos.plus(side * 36, 0));
        }
        break;
      case 'manta': game.fireRing(this.muzzle, 8 + 2 * p); break;
      case 'eclipse':
        for (const side of [-1,1]) game.firePattern(this.muzzle, 'blade', 90 + side * 27, -side);
        break;
      case 'blizzard': if (p > 1) game.fireRocket(this.muzzle); break;
      case 'furnace': game.fireOrbs(this.muzzle, 3 + p, 14, true); break;
      case 'phoenix':
        // In phase 3 every other pair of rockets is a beam instead, from each wing in turn.
        if (p === 3 && this.beams++ % 2 === 0) {
          this.still = C.LEVIATHAN.beam_warn + C.LEVIATHAN.beam_fire + 0.1;
          game.fireBeam(this.pos.plus(this.beams % 4 === 1 ? -JEWEL.x : JEWEL.x, JEWEL.y));
          break;
        }
        for (const x of [-44, 44]) game.fireRocket(this.pos.plus(x, 0), 0.45 * p);
        break;
    }
  }
}
