/** Everything that moves: the player, shots, enemies, rings, power-ups and effects.
 *
 *  Each object keeps a precise position (pos = its centre) and copies it into a
 *  whole-pixel rectangle every frame. Masks give pixel-perfect collisions. */
import { IMG, type PowerKind } from './assets';
import * as C from './config';
import type { GameScreen } from './game';
import { POD_OFFSET, type Ammo, type Hazard } from './arcadeArt';
import { type Mask, Rect, type Tex, Vec, blank, clamp, headingImage, maskOf, rand, rotated, tex } from './gfx';
import type { Painter } from './painter';

// ------------------------------------------------------------------ helpers ---

/** Cheap rectangle test first, then a pixel-perfect mask test. */
export function touching(a: Entity, b: Entity): boolean {
  return a.rect.overlaps(b.rect) && a.mask.overlaps(b.mask, b.rect.x - a.rect.x, b.rect.y - a.rect.y);
}

/** Enemy shots only count when they reach the middle of the plane (fairer dodging). */
export function touchingCore(player: Player, shot: Entity): boolean {
  return player.rect.overlaps(shot.rect)
    && player.coreMask.overlaps(shot.mask, shot.rect.x - player.rect.x, shot.rect.y - player.rect.y);
}

/** Steps through animation frames at a fixed rate. */
export class Anim {
  index = 0;
  timer = 0;
  done = false;
  constructor(readonly frames: Tex[], readonly frameTime: number, readonly loop = true) {}

  update(dt: number): Tex {
    this.timer += dt;
    while (this.timer >= this.frameTime && !this.done) {
      this.timer -= this.frameTime;
      this.index += 1;
      if (this.index >= this.frames.length) {
        if (this.loop) this.index = 0;
        else {
          this.index = this.frames.length - 1;
          this.done = true;
        }
      }
    }
    return this.frames[this.index];
  }
}

/** Something on screen with a precise centre position and a collision mask. */
export class Entity {
  pos: Vec;
  rect: Rect;
  mask: Mask;
  alive = true;

  constructor(public image: Tex, x: number, y: number) {
    this.pos = new Vec(x, y);
    this.rect = Rect.centered(x, y, image.w, image.h);
    this.mask = maskOf(image);
  }

  setImage(image: Tex): void {
    if (image !== this.image) {
      this.image = image;
      this.rect = new Rect(0, 0, image.w, image.h);
      this.mask = maskOf(image);
    }
    this.sync();
  }

  sync(): void {
    this.rect.setCenter(this.pos.x, this.pos.y);
  }

  offscreen(margin = 60): boolean {
    const r = this.rect;
    return r.bottom < -margin || r.top > C.HEIGHT + margin || r.right < -margin || r.left > C.WIDTH + margin;
  }

  kill(): void {
    this.alive = false;
  }
}

// ------------------------------------------------------------------- player ---

/** Enemy shots must reach the middle of the plane: the original plane shrunk to
 *  CORE_HITBOX and centred on a canvas the size of the current body, so the core is
 *  the same size and in the same place at every power level. */
const cores = new Map<Tex, Mask>();
function coreFor(body: Tex): Mask {
  let core = cores.get(body);
  if (!core) {
    const { canvas, ctx } = blank(body.w, body.h);
    const plane = IMG.player;
    const w = Math.trunc(plane.w * C.CORE_HITBOX), h = Math.trunc(plane.h * C.CORE_HITBOX);
    ctx.drawImage(plane.canvas, 0, 0, plane.w, plane.h,
      Math.floor(body.w / 2) - Math.floor(w / 2), Math.floor(body.h / 2) - Math.floor(h / 2), w, h);
    cores.set(body, core = maskOf(tex(canvas)));
  }
  return core;
}

export type HitResult = 'shield' | 'hurt' | 'dead' | null;

export class Player extends Entity {
  health = C.PLAYER_HEALTH;
  energy = C.ENERGY_MAX;
  weapon = 1;
  // Seconds left on each timed power-up.
  rapid = 0;
  shield = 0;
  missiles = 0;
  invuln = 0;
  boosting = false;
  private bank = 0;
  private engineTime = 0;

  get tailOffset(): number {
    return -Math.round(this.bank * (this.weapon === 1 || this.weapon === 5 ? 1 : 3));
  }

  get exhaustLength(): number {
    return [3, 5, 4, 6][Math.floor(this.engineTime * 16) % 4] * (this.boosting ? 2 : 1);
  }

  get flightFrame(): Tex {
    const frames = IMG.flight[this.weapon - 1];
    const index = Math.min(3, Math.ceil(Math.abs(this.bank) * 3));
    return (this.bank < 0 ? frames.left : frames.right)[index];
  }
  coreMask: Mask;

  constructor(public bombs = 2, private invulnTime = 1.0, private regen = false) {
    super(IMG.player, C.WIDTH / 2, C.HEIGHT - 110);
    this.coreMask = coreFor(IMG.player);
  }

  /** The body that touches enemies and collects pick-ups is the current power level's
   *  airframe in level flight, so it matches what is drawn; turning never changes it. */
  private fitBody(): void {
    const body = IMG.flight[this.weapon - 1].level;
    if (body === this.image) return;
    this.setImage(body);
    this.coreMask = coreFor(body);
  }

  update(dt: number, keys: Set<string>): void {
    this.fitBody();
    const held = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
    let dx = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    let dy = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
    const halfW = this.rect.w / 2, halfH = this.rect.h / 2;
    // Pushing into a screen edge isn't movement: no diagonal slowdown while
    // sliding along an edge, and no boost trail while pinned against one.
    if ((dx < 0 && this.pos.x <= halfW) || (dx > 0 && this.pos.x >= C.WIDTH - halfW)) dx = 0;
    if ((dy < 0 && this.pos.y <= halfH) || (dy > 0 && this.pos.y >= C.HEIGHT - halfH)) dy = 0;
    const shift = held('ShiftLeft', 'ShiftRight') === 1;
    this.engineTime = (this.engineTime + dt) % 1;

    this.boosting = shift && (dx !== 0 || dy !== 0) && this.energy > 0;
    let speed = C.PLAYER_SPEED * (this.boosting ? C.BOOST_MULT : 1);
    if (this.boosting) {
      this.energy = Math.max(0, this.energy - C.ENERGY_DRAIN * dt);
    } else if (!shift && this.regen) {
      // Easy only: recharge once Shift is released. Recharging while it was held let
      // an empty bar alternate boost/recharge frames for a free ~1.25x boost.
      this.energy = Math.min(C.ENERGY_MAX, this.energy + C.ENERGY_REGEN * dt);
    }
    if (dx && dy) speed *= 0.7071;    // diagonal moves aren't faster than straight ones

    // Level out on the exact frame we hit the edge, including a held key.
    this.pos.x = clamp(this.pos.x + dx * speed * dt, halfW, C.WIDTH - halfW);
    if (!dx || this.pos.x <= halfW || this.pos.x >= C.WIDTH - halfW) {
      this.bank = 0;
    } else {
      if (Math.sign(this.bank) !== dx) this.bank = 0;
      this.bank = dx * Math.min(1, Math.abs(this.bank) + dt / 0.18);
    }
    this.pos.y = clamp(this.pos.y + dy * speed * dt, halfH, C.HEIGHT - halfH);
    this.sync();

    this.rapid = Math.max(0, this.rapid - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.missiles = Math.max(0, this.missiles - dt);
    this.invuln = Math.max(0, this.invuln - dt);
  }

  /** Blink while invulnerable after a hit. */
  get visible(): boolean {
    return this.invuln <= 0 || this.shield > 0 || Math.floor(this.invuln * 12) % 2 === 0;
  }

  /** Apply damage. Returns 'shield', 'hurt', 'dead', or null if it didn't land. */
  takeHit(amount: number): HitResult {
    if (this.invuln > 0) return null;
    if (this.shield > 0) {
      this.invuln = 0.25;
      return 'shield';
    }
    this.health = Math.max(0, this.health - amount);
    this.invuln = this.invulnTime;
    return this.health <= 0 ? 'dead' : 'hurt';
  }
}

// -------------------------------------------------------------- player shots ---

/** The player's bolt: a fast streak that bursts into a small fireball where it lands. */
export class Bullet extends Entity {
  vel: Vec;
  damage = C.BULLET_DAMAGE;
  private anim: Anim | null = null;     // the impact burst, once it has hit something

  private age = 0;

  constructor(x: number, y: number, angle = 0, readonly ammo: Ammo = 'bolt') {
    super(rotated(ammo === 'bolt' ? IMG.shot : IMG.rounds[ammo], -angle, 1), x, y);
    const rad = angle * Math.PI / 180;
    const speed = { bolt: C.BULLET_SPEED, lance: 1000, wave: 640, burst: 540 }[ammo];
    this.vel = new Vec(Math.sin(rad), -Math.cos(rad)).times(speed);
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
      const swing = (t: number) => 23 * Math.sin(t * 14);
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
    const vel = new Vec(side * 0.5, -1).unit().times(C.MISSILE_SPEED);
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

  constructor(pos: Vec, vel: Vec, readonly kind: Hazard, private bend = 1) {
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

/** The slow, spinning fireball that bosses, Gunships and the Ace leave drifting. Each
 *  one starts at its own point in the swirl and spins at its own pace, so a wave of
 *  them doesn't turn in step. */
export class Fireball extends EnemyShot {
  private spin: Anim;

  constructor(pos: Vec, vel: Vec, damage: number) {
    const spin = new Anim(IMG.fireball, C.FIREBALL_SPIN_TIME * rand(0.75, 1.3));
    spin.index = Math.floor(Math.random() * spin.frames.length);
    super(pos, vel, damage, spin.frames[spin.index]);
    this.spin = spin;
  }

  update(dt: number, particles: Particles, target: Player | null): void {
    this.setImage(this.spin.update(dt));
    super.update(dt, particles, target);
  }
}

/** Enemy missile: slower and harder-hitting than an orb, leaves a smoke trail.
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

// ------------------------------------------------------------------ enemies ---

/** Base class: hit points, a white hit-flash, score, rings and drops. */
export class Enemy extends Entity {
  score = 0;
  rings = 0;
  drop = 0;                               // chance of a random power-up (1 = always)
  guaranteed: PowerKind | null = null;    // a power-up kind this enemy always drops
  size: 'small' | 'large' | 'boss' = 'small';   // explosion size when destroyed
  small = false;                          // small planes don't survive ramming the player
  hp: number;
  maxHp: number;
  flash = 0;                              // >0 while the white hit-flash shows
  private flashCooldown = 0;              // so constant fire flickers instead of staying white
  ground = false;                         // on the hull below: the plane flies over it, so they never collide
  escaped = false;                        // left the screen without being destroyed

  constructor(image: Tex, x: number, y: number, hp: number) {
    super(image, x, y);
    this.hp = this.maxHp = hp;
  }

  get invulnerable(): boolean {
    return false;
  }

  /** Returns true when this hit destroys the enemy. */
  damage(amount: number): boolean {
    if (this.invulnerable) return false;
    this.hp -= amount;
    if (this.flashCooldown <= 0) {
      this.flash = 0.05;
      this.flashCooldown = 0.14;
    }
    return this.hp <= 0;
  }

  tickFlash(dt: number): void {
    this.flash = Math.max(0, this.flash - dt);
    this.flashCooldown = Math.max(0, this.flashCooldown - dt);
  }

  /** Gone off-screen: no score, rings or drops. */
  leave(): void {
    this.escaped = true;
    this.kill();
  }

  update(_dt: number, _game: GameScreen): void {}
}

/** HENRY.png - dives straight down; later waves fire one aimed shot per pass. */
export class Fighter extends Enemy {
  private vel: Vec;
  private fireY: number | null;

  constructor(x: number, hp: number, shoots: boolean) {
    super(IMG.fighter, x, -30, hp);
    this.score = C.FIGHTER.score;
    this.rings = C.FIGHTER.rings;
    this.drop = C.FIGHTER.drop;
    this.small = true;
    this.vel = new Vec(rand(-30, 30), rand(C.FIGHTER.speed[0], C.FIGHTER.speed[1]));
    this.fireY = shoots ? rand(100, 320) : null;
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    if (!(this.pos.x > 20 && this.pos.x < C.WIDTH - 20)) {
      this.vel.x = -this.vel.x;
      this.pos.x = clamp(this.pos.x, 20, C.WIDTH - 20);
    }
    if (this.fireY !== null && this.pos.y >= this.fireY) {
      this.fireY = null;
      game.fireOrbs(this.pos.plus(0, 20), 1, 0, true);
    }
    this.sync();
    if (this.rect.top > C.HEIGHT) this.leave();
  }
}

/** A red HENRY that sweeps across the screen firing spreads. Always drops POWER. */
export class Ace extends Enemy {
  private direction: number;
  private time = 0;
  private fireTimer = 0.8;

  constructor(hp: number, fromLeft: boolean) {
    super(IMG.ace, fromLeft ? -40 : C.WIDTH + 40, 60, hp);
    this.score = C.ACE.score;
    this.rings = C.ACE.rings;
    this.guaranteed = 'power';
    this.direction = fromLeft ? 1 : -1;
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.time += dt;
    const t = Math.min(1, this.time / C.ACE.cross_time);
    const travel = (C.WIDTH + 80) * t;
    this.pos.x = this.direction > 0 ? -40 + travel : C.WIDTH + 40 - travel;
    this.pos.y = 60 + 180 * Math.sin(Math.PI * t);
    this.fireTimer -= dt;
    if (this.fireTimer <= 0 && this.pos.x > 0 && this.pos.x < C.WIDTH) {
      this.fireTimer = C.ACE.fire_every;
      game.fireOrbs(this.pos.plus(0, 22), 3, 15, true);
      game.fireFireballs(this, 1);      // and leaves a slow fireball drifting off each wing
    }
    this.sync();
    if (t >= 1) this.leave();
  }
}

/** Propeller pod from enemy.png - weaves side to side in formations. */
export class Drone extends Enemy {
  private baseX: number;
  private time = 0;
  private anim: Anim;
  private rise = 0;                       // seconds left on the hangar lift: not in the air yet

  /** `lit`: off Leviathan's deck, brighter so it stands out from the hull, and it rides the lift up first. */
  constructor(x: number, y: number, hp: number, private phase: number, readonly lit = false) {
    const frames = lit ? IMG.drone_lit : IMG.drone;
    super(frames[0], x, y, hp);
    this.anim = new Anim(frames, 0.06);
    if (lit) {
      this.rise = C.LEVIATHAN.lift_time;
      this.ground = true;
      this.setImage(IMG.drone_rise[0]);
    }
    this.score = C.DRONE.score;
    this.rings = C.DRONE.rings;
    this.drop = C.DRONE.drop;
    this.small = true;
    this.baseX = x;
  }

  update(dt: number): void {
    this.tickFlash(dt);
    if (this.rise > 0) {
      this.rise -= dt;
      this.ground = this.rise > 0;
      const sizes = IMG.drone_rise;
      this.setImage(sizes[clamp(Math.floor((1 - this.rise / C.LEVIATHAN.lift_time) * sizes.length), 0, sizes.length - 1)]);
      return;
    }
    this.time += dt;
    this.pos.y += C.DRONE.speed * dt;
    this.pos.x = this.baseX + C.DRONE.sway * Math.sin(this.time * C.DRONE.sway_speed + this.phase);
    this.setImage(this.anim.update(dt));
    if (this.rect.top > C.HEIGHT) this.leave();
  }
}

/** Armoured airship from enemy.png - hovers, fires rockets, then escapes upward
 *  if it isn't destroyed in time. Always drops a power-up. */
export class Gunship extends Enemy {
  private anim = new Anim(IMG.gunship, 0.1);
  private state: 'enter' | 'hover' | 'leave' = 'enter';
  private time = 0;
  private rocketTimer = 1.2;
  private spreadTimer = 2.0;
  private fireballTimer = 3.0;
  private smokeTimer = 0;
  private startX: number;

  constructor(x: number, hp: number) {
    super(IMG.gunship[0], x, -70, hp);
    this.score = C.GUNSHIP.score;
    this.rings = C.GUNSHIP.rings;
    this.drop = 1;
    this.size = 'large';
    this.startX = x;
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    const g = C.GUNSHIP;
    if (this.state === 'enter') {
      this.pos.y += g.speed * dt;
      if (this.pos.y >= g.hover_y) this.state = 'hover';
    } else if (this.state === 'hover') {
      this.time += dt;
      this.pos.x = clamp(this.startX + 70 * Math.sin(this.time * 0.9), 40, C.WIDTH - 40);
      this.rocketTimer -= dt;
      this.spreadTimer -= dt;
      if (this.rocketTimer <= 0) {
        this.rocketTimer = g.rocket_every;
        game.fireRocket(this.pos.plus(0, 55));
      }
      if (this.spreadTimer <= 0) {
        this.spreadTimer = g.spread_every;
        game.fireOrbs(this.pos.plus(0, 50), 3, 24);
      }
      this.fireballTimer -= dt;
      if (this.fireballTimer <= 0) {
        this.fireballTimer = g.fireball_every;
        game.fireFireballs(this, 2);
      }
      if (this.time >= g.hover_time) this.state = 'leave';
    } else {
      this.pos.y -= 120 * dt;
    }
    this.setImage(this.anim.update(dt));
    if (this.hp < this.maxHp / 2) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.4;
        game.smoke(this);
      }
    }
    if (this.state === 'leave' && this.rect.bottom < 0) this.leave();
  }
}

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
    return frac > 0.6 ? 1 : frac > 0.3 ? 2 : 3;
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
    this.angle += [0.6, 0.85, 1.15][this.phase - 1] * dt;
    this.pos.x = C.WIDTH / 2 + this.sweep * Math.sin(this.angle);
  }

  protected abstract attack(dt: number, game: GameScreen): void;
}

/** A single pass, with no entrance shield, boss bar or phase breaks. */
export class Patrol extends Enemy {
  private anim: Anim;
  private age = 0;
  private cooldown = 1.35;
  private volley = 0;

  constructor(readonly kind: C.PatrolKey, private origin: number, hp: number) {
    const frames = IMG.patrol[kind];
    super(frames[0], origin, -frames[0].h / 2, hp);
    if (kind === 'dreadnought') {
      const margin = this.rect.w / 2 + 44;
      this.origin = clamp(origin, margin, C.WIDTH - margin);
      this.pos.x = this.origin;
      this.sync();
    }
    this.anim = new Anim(frames, 0.1);
    this.small = C.PATROLS[kind].hp < 20;
    this.score = C.PATROLS[kind].score;
    this.rings = this.small ? 2 : 5;
    this.drop = this.small ? 0.06 : 0.42;
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.age += dt;
    this.setImage(this.anim.update(dt));
    this.pos.y += C.PATROLS[this.kind].speed * dt;
    if (this.kind === 'dart') {
      // Commit to one diagonal attack line.
      this.pos.x = this.origin + (C.WIDTH - 2 * this.origin) * Math.min(1, this.age / 2.3);
    } else if (this.kind === 'swift') {
      this.pos.x = this.origin + 64 * Math.sin(this.age * 4);
    } else {
      this.pos.x = this.origin + 44 * Math.sin(this.age * 1.5);
    }
    this.sync();
    if (this.rect.top > C.HEIGHT) { this.leave(); return; }
    this.cooldown -= dt;
    if (this.cooldown > 0 || this.pos.y > 410) return;
    this.cooldown = 2;
    this.volley++;
    switch (this.kind) {
      case 'dreadnought':
        game.fireRocket(this.pos.plus(this.volley % 2 ? -POD_OFFSET : POD_OFFSET, 22));
        break;
      case 'carrier': game.launchDrones(this, 2); this.cooldown = 10; break;
      case 'warlord': game.fireSpiral(this.pos, this.volley * 24, 7); break;
      case 'dart': game.fireOrbs(this.pos, 1, 0, true); break;
      case 'kite': game.fireFireballs(this, 1); break;
      case 'swift': game.fireOrbs(this.pos, 3, 18); break;
    }
  }
}

/** The six flying bosses: every one but Leviathan (leviathan.ts). */
export type FlyerKey = Exclude<C.BossKey, 'leviathan'>;

/** All six fights use the original entry, phase transitions and spinning fireballs. */
const BAY_OFFSETS: Record<FlyerKey, [number, number]> = {
  rotor: [57, 8], manta: [69, -10], eclipse: [94, -30],
  blizzard: [90, -18], furnace: [74, -40], phoenix: [90, -35],
};

export class StageBoss extends Boss {
  declare readonly key: FlyerKey;
  private get bayPeriod(): number { return this.key === 'furnace' ? 5.8 : 7; }
  private get launchesDarts(): boolean { return this.key === 'manta' || this.key === 'phoenix'; }

  private port(side: number): Vec {
    const [x, y] = BAY_OFFSETS[this.key];
    return this.pos.plus(x * side, y);
  }

  drawBays(g: Painter, ox: number, oy: number): void {
    const left = this.timers.bay ?? 2;
    const elapsed = this.bayPeriod - left;
    const opening = left < 1;
    const open = clamp((opening ? 1 - left : 0.82 - elapsed) / 0.6, 0, 1);
    const shutter = Math.round(21 * (1 - open));
    for (const side of [-1, 1]) {
      const center = this.port(side);
      const x = Math.round(center.x + ox), y = Math.round(center.y + oy);
      g.fillRect([24, 24, 34], x - 23, y - 28, 46, 56);
      g.fillRect([6, 9, 16], x - 21, y - 26, 42, 52);
      if (opening) g.imageCentered(this.launchesDarts ? IMG.patrol.dart[0] : IMG.drone[0], x, y);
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

  private volley = 0;
  constructor(key: FlyerKey, hp: number) {
    super(key, hp);
    this.timers = { main: 1.0, extra: 3.5, bay: 2.4 };
  }

  protected move(dt: number): void {
    super.move(dt);
    this.pos.y = C.BOSS.y + 12 * (1 - Math.cos(this.angle * 2));
    if (this.key === 'manta' || this.key === 'phoenix') {
      this.pos.y = C.BOSS.y + (this.key === 'phoenix' ? 32 : 24) * (1 - Math.cos(this.angle * 2));
    }
  }

  protected attack(_dt: number, game: GameScreen): void {
    const t = this.timers, p = this.phase;
    t.bay ??= 2.4;
    if (t.bay <= 0) {
      for (const side of [-1, 1]) game.launchEscort(this.port(side), side, this.launchesDarts);
      t.bay = this.bayPeriod;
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
      case 'furnace': break; // Its faster bays handle the extra attack.
      case 'phoenix':
        for (const x of [-44, 44]) game.fireRocket(this.pos.plus(x, 0), 0.45 * p);
        break;
    }
  }
}

// -------------------------------------------------------------- score rings ---

/** Shared movement, with the pickup type retained across tab transfers. */
export class Ring extends Entity {
  private anim: Anim;
  private vel: Vec;

  constructor(pos: Vec, burst = true, readonly coin = false) {
    const frames = coin ? IMG.coin : IMG.ring;
    super(frames[0], pos.x, pos.y);
    this.anim = new Anim(frames, 0.08);
    this.anim.index = Math.floor(Math.random() * frames.length);
    const angle = rand(0, Math.PI * 2);
    const speed = burst ? rand(40, 130) : rand(0, 30);
    this.vel = new Vec(Math.cos(angle) * speed, Math.sin(angle) * speed - 60);
  }

  update(dt: number, player: Player | null): void {
    let pulled = false;
    if (player) {
      const toPlayer = player.pos.minus(this.pos);
      const reach = C.RING_MAGNET * (player.boosting ? 2 : 1);
      const d2 = toPlayer.lengthSq();
      if (d2 > 1 && d2 < reach * reach) {
        this.vel = toPlayer.unit().times(520);
        pulled = true;
      }
    }
    if (!pulled) {
      this.vel.x *= Math.max(0, 1 - 2 * dt);                    // drag
      this.vel.y = Math.min(120, this.vel.y + 300 * dt);        // gravity, capped fall speed
    }
    this.pos.x = clamp(this.pos.x + this.vel.x * dt, 10, C.WIDTH - 10);
    this.pos.y += this.vel.y * dt;
    this.setImage(this.anim.update(dt));
    if (this.rect.top > C.HEIGHT) this.kill();
  }
}

// ---------------------------------------------------------------- power-ups ---
// Colour rule: a capsule is the colour of the HUD bar or timer it fills.
// Green is kept for score rings and magenta for enemy shots.
export const POWERUPS: Record<PowerKind, { color: C.RGB; name: string; desc: string; weight: number }> = {
  power: { color: C.ORANGE, name: 'POWER', desc: 'WEAPON LEVEL UP', weight: 20 },
  rapid: { color: C.HIGHLIGHT, name: 'RAPID', desc: 'FASTER FIRE FOR 8S', weight: 14 },
  missile: { color: C.PURPLE, name: 'MISSILES', desc: 'HOMING ROCKETS FOR 12S', weight: 12 },
  shield: { color: C.CYAN, name: 'SHIELD', desc: 'BLOCKS ALL DAMAGE FOR 8S', weight: 12 },
  heal: { color: C.RED, name: 'REPAIR', desc: 'RESTORES 30 HEALTH', weight: 16 },
  pulse: { color: [85, 190, 255], name: 'PULSE', desc: 'SHOTS DROP LOOT', weight: 5 },
  salvo: { color: [255, 155, 85], name: 'SALVO', desc: 'SIX HOMING MISSILES', weight: 6 },
  bank: { color: [255, 200, 90], name: 'BANK', desc: 'GRAB COINS AND RINGS', weight: 5 },
  energy: { color: C.BLUE, name: 'ENERGY', desc: 'REFILLS BOOST ENERGY', weight: 10 },
  bomb: { color: [235, 235, 245], name: 'BOMB', desc: 'X TO DETONATE', weight: 10 },
};

export class PowerUp extends Entity {
  private time = rand(0, 6);
  private baseX: number;

  constructor(readonly kind: PowerKind, pos: Vec) {
    super(IMG.powerup[kind], pos.x, pos.y);
    this.baseX = pos.x;
  }

  update(dt: number, player: Player | null): void {
    this.time += dt;
    const toPlayer = player ? player.pos.minus(this.pos) : null;
    const d2 = toPlayer ? toPlayer.lengthSq() : 0;
    if (toPlayer && d2 > 1 && d2 < C.POWERUP_MAGNET ** 2) {
      const step = toPlayer.unit().times(Math.min(320 * dt, Math.sqrt(d2)));
      this.pos.x += step.x;
      this.pos.y += step.y;
      this.baseX = this.pos.x;
    } else {
      this.pos.y += C.POWERUP_SPEED * dt;
      this.pos.x = clamp(this.baseX + 12 * Math.sin(this.time * 3), 20, C.WIDTH - 20);
    }
    this.sync();
    if (this.rect.top > C.HEIGHT) this.kill();
  }
}

// ------------------------------------------------------------------ effects ---

/** A one-shot animation (explosions). Optional delay for chained blasts. */
export class Effect {
  alive = true;
  image: Tex;
  private anim: Anim;

  constructor(frames: Tex[], readonly x: number, readonly y: number, frameTime = 0.045, public delay = 0) {
    this.anim = new Anim(frames, frameTime, false);
    this.image = frames[0];
  }

  update(dt: number): void {
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    this.image = this.anim.update(dt);
    if (this.anim.done) this.alive = false;
  }
}

interface Spark { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: C.RGB; size: number; }

/** Cheap sparks and smoke: plain records instead of full objects. */
export class Particles {
  private static readonly LIMIT = 400;
  private items: Spark[] = [];

  burst(x: number, y: number, color: C.RGB, count = 12, speed = 160, life = 0.45, size = 3): void {
    count = Math.min(count, Particles.LIMIT - this.items.length);
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const s = rand(0.3, 1.0) * speed;
      const t = rand(0.5, 1.0) * life;
      this.items.push({ x, y, vx: Math.cos(angle) * s, vy: Math.sin(angle) * s, life: t, maxLife: t, color, size });
    }
  }

  trail(x: number, y: number): void {
    if (this.items.length < Particles.LIMIT) {
      this.items.push({ x, y, vx: rand(-15, 15), vy: rand(20, 50), life: 0.35, maxLife: 0.35, color: [170, 170, 170], size: 3 });
    }
  }

  update(dt: number): void {
    for (const p of this.items) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.items = this.items.filter((p) => p.life > 0);
  }

  draw(painter: Painter, ox: number, oy: number): void {
    for (const p of this.items) {
      const s = Math.max(1, Math.round(p.size * p.life / p.maxLife));
      painter.fillRect(p.color, Math.round(p.x) + ox - Math.floor(s / 2), Math.round(p.y) + oy - Math.floor(s / 2), s, s);
    }
  }
}
