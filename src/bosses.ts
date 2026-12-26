/** The bosses: what they all share, and the six that fly. Leviathan is in leviathan.ts. */
import { IMG } from './assets';
import * as C from './config';
import { Enemy } from './enemies';
import { Anim } from './entity';
import type { GameScreen } from './game';
import { type Tex, Vec, clamp, flashOf } from './gfx';
import type { Painter } from './painter';

/** What every boss has: a name, three phases separated by short invulnerable breaks, and a
 *  pickup for every 8% of health lost (in game.ts; Leviathan has its own lootStep). */
export abstract class Boss extends Enemy {
  name: string;
  entering = true;
  ringDamage = 0;                 // damage dealt since the last HP ring dropped
  protected timers: Record<string, number> = {};
  protected anim: Anim;
  protected breakTimer = 0;
  protected lastPhase = 1;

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
}

const JEWEL = { x: 97, y: 24 };       // PHOENIX's red wing jewels, which its beam comes from

/** The six flying bosses. They fly in (can't be hurt yet), swing from side to side, smoke
 *  when badly damaged and breathe waves of slow fireballs from both wings. Each has its
 *  own attacks. */
export class StageBoss extends Boss {
  declare readonly key: C.FlyerKey;
  private angle = 0;              // sweep position; integrated so speed changes don't jump
  private fireballTimer = C.BOSS_FIREBALLS.first;
  private volley = 0;
  private bursts = 0;             // MANTA and ECLIPSE: how many times the second attack has come
  private beams = 0;              // PHOENIX: how many times phase 3 has called for its beam or rockets
  private still = 0;              // seconds left holding still, so a beam stays on its wing

  constructor(key: C.FlyerKey, hp: number) {
    super(key, hp);
    this.timers = { main: 1.0, extra: 3.5, bay: 2.4 };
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
    this.smoulder(dt, game, 0.3);
    if (this.breakTimer > 0) {
      this.breakTimer -= dt;          // holds still and doesn't attack
      return;
    }
    this.move(dt);
    this.sync();
    for (const key of Object.keys(this.timers)) this.timers[key] -= dt;
    this.attack(game);
    // Every boss: a wave of slow fireballs from both wings, bigger and more often each phase.
    this.fireballTimer -= dt;
    if (this.fireballTimer <= 0) {
      this.fireballTimer = C.BOSS_FIREBALLS.every[this.phase - 1];
      game.fireFireballs(this, C.BOSS_FIREBALLS.count[this.phase - 1]);
    }
  }

  private port(side: number): Vec {
    const { x, y } = C.BAYS[this.key];
    return this.pos.plus(x * side, y);
  }

  drawBays(g: Painter, ox: number, oy: number): void {
    const { every, darts } = C.BAYS[this.key], d = C.BAY_DOORS;
    const left = this.timers.bay, since = every - left;
    const opening = left < d.warn;
    const open = clamp((opening ? d.warn - left : d.hold + d.move - since) / d.move, 0, 1);
    const sliding = left < d.slide;
    const lit = (picture: Tex): Tex => (this.flash > 0 ? flashOf(picture, true) : picture);     // flash with the hull
    IMG.bays[this.key].forEach((pictures, i) => {
      const { x, y } = this.port(i ? 1 : -1);
      const frames = opening && !sliding ? pictures.loaded : pictures.empty;
      g.imageCentered(lit(frames[Math.round(open * (frames.length - 1))]), x + ox, y + oy);
      if (!sliding) return;
      const out = clamp(1 - left / d.slide, 0, 1);         // comes out of the dark, ready to go
      g.imageCentered(darts ? IMG.patrol.dart[0] : IMG.drone[0], x + ox, y + oy + out * d.slide_px, 0.55 + 0.45 * out);
    });
  }

  private move(dt: number): void {
    if (this.still > 0) {
      this.still -= dt;
      return;
    }
    this.angle += C.BOSS.sweep[this.phase - 1] * dt;
    this.pos.x = C.WIDTH / 2 + this.sweep * Math.sin(this.angle);
    const dip = this.key === 'phoenix' ? 20 : this.key === 'manta' ? 24 : 12;
    this.pos.y = C.BOSS.y + dip * (1 - Math.cos(this.angle * 2));
  }

  private attack(game: GameScreen): void {
    const t = this.timers, p = this.phase;
    if (t.bay <= 0) {
      const { every, darts } = C.BAYS[this.key];
      for (const side of [-1, 1]) {
        game.launchEscort(this.port(side).plus(0, C.BAY_DOORS.slide_px), side, darts === true);
      }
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
          t.main = n % 5 === 4 ? 1.6 : 0.3;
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
          // Pairs of ember rings, one from each wing. Every other pair ends in slow fireballs.
          if (n % 4 === 3) game.fireSwirl(this.pos.plus(wing, 8), 8 + p * 2, 1);
          else for (let j = 0; j < 10 + p * 2; j++) {
            game.firePattern(this.pos.plus(n % 2 ? wing : -wing, 8), 'ember', 360 * j / (10 + p * 2) + n * 11);
          }
          t.main = n % 2 ? 2.1 : 0.48;
          break;
        case 'phoenix':
          // Eight sweeps from the wings, then four fans of shards: closer together each phase.
          if (n % 12 < 8) {
            for (const side of [-1, 1]) game.fireSpiral(this.pos.plus(side * wing, 10), 90 + side * (n % 12 * 13 - 45), 2);
          } else {
            const fan = p < 3 ? [-15, 15] : [-22, 0, 22];
            for (const offset of fan) game.firePattern(this.muzzle, 'shard', 90 + offset + (n % 12 - 9) * 8);
          }
          t.main = n % 12 === 11 ? 1.6 : [0.36, 0.31, 0.27][p - 1];
          break;
      }
    }
    if (t.extra > 0) return;
    t.extra = 5 - p * 0.6;
    switch (this.key) {
      case 'rotor':
        for (const side of [-1, 1]) {
          game.firePattern(this.pos.plus(side * 110, 48), 'shard', 90 + side * 12);
          if (p > 1) game.fireRocket(this.pos.plus(side * 36, 0));
        }
        break;
      case 'manta':
        if (this.bursts++ % 2) game.fireSwirl(this.muzzle, 6 + 2 * p, this.bursts % 4 ? 1 : -1);
        else game.fireRing(this.muzzle, 8 + 2 * p);
        break;
      case 'eclipse':
        if (this.bursts++ % 2) game.fireSwirl(this.muzzle, 6 + 2 * p, this.bursts % 4 ? 1 : -1);
        else for (const side of [-1, 1]) game.firePattern(this.muzzle, 'blade', 90 + side * 27, -side);
        break;
      case 'blizzard': if (p > 2) game.fireRocket(this.muzzle); break;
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
