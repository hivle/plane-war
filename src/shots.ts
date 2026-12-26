/** Everything that is fired: the player's bolts and missiles, and the enemies' orbs,
 *  patterns, fireballs and rockets. */
import { IMG } from './assets';
import * as C from './config';
import type { Particles } from './effects';
import type { Enemy } from './enemies';
import { Anim, Entity } from './entity';
import { Mask, type Tex, Vec, clamp, headingImage, maskOf, rand, rotated } from './gfx';
import type { Player } from './player';

// -------------------------------------------------------------- player shots ---

/** The player's bolt: a fast streak that bursts into a small fireball where it lands. */
export class Bullet extends Entity {
  vel: Vec;
  damage = C.BULLET_DAMAGE;
  private anim: Anim | null = null;     // the impact burst, once it has hit something

  private age = 0;

  constructor(x: number, y: number, angle = 0, readonly ammo: C.Ammo = 'bolt') {
    super(rotated(ammo === 'bolt' ? IMG.shot : IMG.rounds[ammo], -angle, 1), x, y);
    const rad = angle * Math.PI / 180;
    this.vel = new Vec(Math.sin(rad), -Math.cos(rad)).times(C.SHOT_SPEEDS[ammo]);
    // Spawn with the bolt's bottom at the plane's nose (pos is the centre).
    this.rect.x = Math.round(x) - Math.floor(this.rect.w / 2);
    this.rect.y = Math.round(y) - this.rect.h;
    this.pos.set(this.rect.centerx, this.rect.centery);
  }

  get exploding(): boolean {
    return this.anim !== null;
  }

  explode(): void {
    this.anim = new Anim(IMG.bullet_hit, 0.05, false);
  }

  update(dt: number): void {
    if (this.anim) {
      const image = this.anim.update(dt);
      if (this.anim.done) this.kill();
      else this.setImage(image);
      return;
    }
    if (this.ammo === 'wave') {
      const swing = (t: number) => 23 * Math.sin(t * 16);
      this.pos.x += Math.sign(this.vel.x) * (swing(this.age + dt) - swing(this.age));
      this.age += dt;
    }
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.sync();
    if (this.offscreen(10)) this.kill();
  }
}

/** Shortest turn (degrees, -180..180) from heading `have` to heading `want`. */
export const turnTo = (want: number, have: number): number => ((((want - have + 180) % 360) + 360) % 360) - 180;

/** Homing rocket fired by the MISSILE power-up (a blue-tinted copy of the enemy rocket). */
export class Missile extends Entity {
  vel: Vec;
  damage = C.MISSILE_DAMAGE;
  private life = 3.0;
  private target: Enemy | null = null;    // never one that can't be hurt right now

  constructor(x: number, y: number, side: number) {
    const vel = new Vec(side * 0.4, -1).unit().times(C.SHOT_SPEEDS.missile);
    super(headingImage(IMG.missile, vel), x, y);
    this.vel = vel;
  }

  update(dt: number, enemies: Enemy[], particles: Particles): void {
    if (!this.target || !this.target.alive || this.target.invulnerable) {
      this.target = null;
      let best = Infinity;
      for (const e of enemies) {
        if (!e.alive || e.invulnerable) continue;
        const d = this.pos.distSq(e.pos);
        if (d < best) {
          best = d;
          this.target = e;
        }
      }
    }
    if (this.target) {
      const turn = turnTo(this.target.pos.minus(this.pos).angle(), this.vel.angle());
      const limit = C.MISSILE_TURN * 180 / Math.PI * dt;
      this.vel.rotate(clamp(turn, -limit, limit));
    }
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.setImage(headingImage(IMG.missile, this.vel));
    const back = this.vel.unit();
    particles.trail(this.pos.x - back.x * 10, this.pos.y - back.y * 10);
    this.life -= dt;
    if (this.life <= 0 || this.offscreen()) this.kill();
  }
}

// --------------------------------------------------------------- enemy shots ---

/** A glowing orb fired by enemies. Only its bright core can hit you, not the glow. */
export class EnemyShot extends Entity {
  vel: Vec;

  /** Drawn but not dangerous yet (a beam's warning line). */
  get harmless(): boolean { return false; }

  constructor(pos: Vec, vel: Vec, public damage: number, image?: Tex) {
    super(image ?? IMG.orb, pos.x, pos.y);
    if (!image) this.mask = maskOf(this.image, 200);
    this.vel = vel.clone();
  }

  update(dt: number, _particles: Particles, _target: Player | null): void {
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.sync();
    if (this.offscreen(20)) this.kill();
  }
}

/** Shards accelerate, crescents curve and embers pause before rushing forward. */
export class PatternShot extends EnemyShot {
  private age = 0;

  constructor(pos: Vec, vel: Vec, readonly kind: C.Hazard, private bend = 1) {
    super(pos, vel, C.ORB_DAMAGE, headingImage(IMG.rounds[kind], vel));
  }

  update(dt: number, particles: Particles, target: Player | null): void {
    this.age += dt;
    if (this.kind === 'blade' && this.age < 1.1) {
      const speed = Math.hypot(this.vel.x, this.vel.y);
      this.vel = Vec.polar(speed, this.vel.angle() + this.bend * 32 * dt);
      this.setImage(headingImage(IMG.rounds.blade, this.vel));
    }
    const pace = this.kind === 'shard' ? Math.min(1.45, 0.5 + this.age)
      : this.kind === 'ember' ? (this.age < 0.5 ? 0.7 : this.age < 0.95 ? 0 : 1.28) : 1;
    super.update(dt * pace, particles, target);
  }
}

/** Which way a fireball swirls: 1 clockwise, -1 the other way. */
export type Swirl = 1 | -1;

/** Turns per second of a fireball that flies at `speed`, as if it rolled along. `own`: how
 *  much this one differs from the others. */
export function fireballTurns(speed: number, own = 1): number {
  const { roll, turns: [slowest, fastest] } = C.FIREBALL;
  return clamp(speed / roll * own, slowest, fastest);
}

/** The round middle of a fireball, the same through the whole swirl. */
const fireballCore = new Mask(16, 16, Uint8Array.from({ length: 256 }, (_, i) =>
  (Math.hypot(i % 16 - 7.5, Math.floor(i / 16) - 7.5) < C.FIREBALL.core / 2 ? 1 : 0)));

/** The slow, spinning fireball that is left hanging in the air. Each one starts at its own
 *  point in the swirl and spins at its own pace, so a wave of them doesn't turn in step. */
export class Fireball extends EnemyShot {
  private spin: Anim;

  constructor(pos: Vec, vel: Vec, damage: number, readonly swirl: Swirl) {
    const frames = swirl > 0 ? IMG.fireball.right : IMG.fireball.left, { vary } = C.FIREBALL;
    const turns = fireballTurns(vel.length(), rand(1 - vary, 1 + vary));
    const spin = new Anim(frames, 1 / (turns * frames.length));
    spin.index = Math.floor(Math.random() * frames.length);
    spin.timer = Math.random() * spin.frameTime;
    super(pos, vel, damage, spin.image);
    this.spin = spin;
    this.mask = fireballCore;
  }

  setImage(image: Tex): void {
    super.setImage(image);
    this.mask = fireballCore;
  }

  update(dt: number, particles: Particles, target: Player | null): void {
    this.setImage(this.spin.update(dt));
    super.update(dt, particles, target);
  }
}

/** Enemy missile: the fastest and hardest-hitting enemy shot, leaves a smoke trail.
 *  With `homing` > 0 it steers toward the player for that many seconds. */
export class Rocket extends EnemyShot {
  constructor(pos: Vec, vel: Vec, damage: number, private homing = 0) {
    super(pos, vel, damage, headingImage(IMG.rocket, vel));
  }

  update(dt: number, particles: Particles, target: Player | null): void {
    if (this.homing > 0 && target) {
      this.homing -= dt;
      const turn = turnTo(target.pos.minus(this.pos).angle(), this.vel.angle());
      const limit = 90 * dt;                              // degrees per second
      this.vel.rotate(clamp(turn, -limit, limit));
      this.setImage(headingImage(IMG.rocket, this.vel));
    }
    super.update(dt, particles, target);
    const back = this.vel.unit();
    particles.trail(this.pos.x - back.x * 12, this.pos.y - back.y * 12);
  }
}
