/** Rampart, the mid-boss of stage 4: a flying fortress as wide as the screen that holds at the
 *  top of it. It teaches what Leviathan asks later: break the guns, then the core. Two
 *  turrets and two fireball launchers fire in turns, and now and then a wall of shards drops
 *  from the whole width with a way through. With the guns gone the shutters over the core
 *  open, and shut twice more for a breather. How such a ship is put together is in
 *  warship.ts.
 *
 *  Unlike Leviathan it flies at the plane's own height, so its hull is solid: nothing gets past
 *  its front edge, and flying into that hurts. */
import { IMG } from './assets';
import * as C from './config';
import type { GameScreen } from './game';
import { Vec, clamp, rand, rotated } from './gfx';
import type { Painter } from './painter';
import type { Player } from './player';
import { Hulk, ShipGun, Warship } from './warship';

const R = C.RAMPART;
const CX = C.WIDTH / 2;
const HULL_X = (C.WIDTH - R.hull_w) / 2;
export const RAMPART_GUNS = R.mounts.length;

const laneX = (lane: number): number => C.LANES.first_x + lane * C.LANES.step;

export class Rampart extends Warship {
  gap = 4;                          // the first lane of the way through the wall
  private warn = 0;                 // how long the ports warn of it
  private walls = 0;                // how many it has warned of
  private place = -R.hull_h / 2;    // screen y of the hull's middle, before it sways
  private time = 0;
  private wall = 0;                 // seconds until the wall drops, while the ports are lit
  private rest = 0;                 // seconds in which nothing new is fired
  private left = R.mounts.length;   // guns that still worked a moment ago
  private bare = false;             // the guns are gone: the core fights
  private volley = 0;
  private struck = false;           // the plane is flying into it right now

  constructor(private scale: number) {
    super('rampart', C.rampartHp(scale));
    this.score = R.score;
    this.timers = { main: 0, wall: R.wall_first };
    this.settle();
  }

  /** Screen y of the hull's middle. */
  get middle(): number {
    return this.pos.y - R.core_y;
  }

  get battery(): number {
    return R.mounts.length;
  }

  get resting(): boolean {
    return this.entering || this.wall > 0 || this.rest > 0;
  }

  get invulnerable(): boolean {
    return !this.bare || this.open < 1;
  }

  get shielded(): boolean {
    return this.entering || (this.bare && this.open < 1);
  }

  private get coreHp(): number {
    return Math.round(R.core_hp * this.scale);
  }

  /** The core's own three phases; the guns before it count as the first. */
  get phase(): 1 | 2 | 3 {
    const left = this.hp / this.coreHp;
    return left > R.core_phases[0] ? 1 : left > R.core_phases[1] ? 2 : 3;
  }

  get marks(): number[] {
    return [1, ...R.core_phases].map((left) => left * this.coreHp / this.maxHp);
  }

  guns(): RampartGun[] {
    return R.mounts.map((_, i) => new RampartGun(i, this.scale, this.mount(i)));
  }

  mount(index: number): Vec {
    return new Vec(CX + R.mounts[index][1], this.middle + R.mount_y);
  }

  /** The whole front edge is what you fly into, not just the core. */
  rams(): boolean {
    return this.struck;
  }

  private settle(): void {
    this.pos.set(CX, this.place + (this.entering ? 0 : R.sway * Math.sin(this.time * 0.8)) + R.core_y);
    this.sync();
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    const arriving = this.entering;
    if (arriving) {
      this.place = Math.min(R.y, this.place + R.speed * dt);
      this.entering = this.place < R.y;
    } else {
      this.time += dt;
      this.fight(dt * game.flightSpeed, game);       // on Easy it all goes slower, like the planes
    }
    this.settle();
    this.stop(game.player, arriving);
    this.slideShutters(dt, this.bare && this.breakTimer <= 0, R.shutter_time, this.time);
  }

  /** Nothing gets past it: a plane that flies into its front edge stays below it and is hurt.
   *  While it flies in it only pushes, and its slow sway doesn't hurt a plane at rest. */
  private stop(plane: Player, arriving: boolean): void {
    const deep = this.middle + R.front - (plane.pos.y - plane.rect.h / 2);
    this.struck = !arriving && deep > 1;
    if (deep <= 0) return;
    plane.pos.y += deep;
    plane.sync();
  }

  private fight(dt: number, game: GameScreen): void {
    const guns = this.gunsLeft(game, R.haste).length, t = this.timers;
    if (guns) this.tempo *= game.flightSpeed;
    this.breakTimer = Math.max(0, this.breakTimer - dt);
    if (guns < this.left) {
      this.left = guns;
      this.rest = R.rest;
    }
    if (!guns && !this.bare) {
      this.bare = true;
      this.wall = 0;
      this.breakTimer = C.BOSS.break_time;
      t.main = 0;
      t.wall = R.wall_every;              // none while the core opens
      game.coreBared(this);
    }
    if (this.bare && this.phase > this.lastPhase) {
      this.lastPhase = this.phase;
      this.breakTimer = R.shut;
      this.volley = 0;
      if (this.phase === 2) t.wall = 0.6;
      else game.lobFireballs(this.pos, ...R.parting, 90);
      game.coreShut();
    }
    if (this.wall > 0) {
      this.wall -= dt;
      if (this.wall > 0) return;
      game.fireWall(this.middle + R.port_y, (lane) => this.isOpen(lane));
      this.rest = R.rest;
    } else if (this.rest > 0) {
      this.rest -= dt;
    } else {
      // The guns drop a wall every so often; the core only while it hides the first time.
      if (!this.bare || this.breakTimer > 0) t.wall -= dt;
      if (t.wall <= 0) this.lightPorts(game);
      else if (this.bare && this.breakTimer <= 0 && this.open >= 1) this.swirl(dt, game);
    }
  }

  /** While the ports are lit: x of the middle of the dark ones, the way through. */
  get wayThrough(): number | null {
    return this.wall > 0 ? laneX(this.gap + (R.gap - 1) / 2) : null;
  }

  private isOpen(lane: number): boolean {
    return lane >= this.gap && lane < this.gap + R.gap;
  }

  /** Warn of a wall. The way through always moves, but never too far to reach in time. */
  private lightPorts(game: GameScreen): void {
    const [near, far] = R.gap_move;
    const lanes = Array.from({ length: C.LANES.count - R.gap + 1 }, (_, i) => i)
      .filter((lane) => Math.abs(lane - this.gap) >= near && Math.abs(lane - this.gap) <= far);
    this.gap = lanes[Math.floor(Math.random() * lanes.length)];
    this.wall = this.warn = this.walls && game.difficulty !== 'easy' ? R.wall_warn : R.first_warn;
    this.timers.wall = R.wall_every;
    if (!this.walls++) game.firstWall();
  }

  /** The core: two arms of fireballs that sweep across each other, then a fan of orbs. */
  private swirl(dt: number, game: GameScreen): void {
    const t = this.timers, { steps, every, reach, lean } = R.swirl;
    t.main -= dt;
    if (t.main > 0) return;
    const sweep = Math.floor(this.volley / (steps + 1)), n = this.volley++ % (steps + 1);
    if (n < steps) {
      // Every other sweep leans the other way, so there is no quiet spot right under the core.
      const middle = 90 + (sweep % 2 ? lean : -lean), angle = reach * (1 - 2 * n / (steps - 1));
      for (const side of [-1, 1]) game.lobFireballs(this.pos, 1, 0, middle + side * angle);
      t.main = every[this.phase - 1];
    } else {
      game.fireOrbs(this.pos.plus(0, 20), this.phase === 3 ? 5 : 3, 15, true);
      t.main = 1.8;
    }
  }

  /** Everything but the core and the guns that still work. */
  drawHull(g: Painter, ox: number, oy: number): void {
    const y = Math.round(this.middle);
    g.image(IMG.rampart.hull, HULL_X + ox, y - R.hull_h / 2 + oy);
    R.mounts.forEach(([, x], i) => {
      if (this.wrecks & (1 << i)) g.imageCentered(IMG.rampart.gun.wreck, CX + x + ox, y + R.mount_y + oy);
    });
    if (this.wall <= 0) return;
    // Lit: a shard is about to come out of here. They flicker as they light up.
    const lit = this.warn - this.wall;
    if (lit < 0.2 && Math.floor(lit * 20) % 2) return;
    for (let lane = 0; lane < C.LANES.count; lane++) {
      if (!this.isOpen(lane)) g.imageCentered(IMG.rampart.port, laneX(lane) + ox, y + R.port_y + oy);
    }
  }
}

/** One of its guns. */
export class RampartGun extends ShipGun {
  constructor(index: number, scale: number, at = new Vec()) {
    const [kind] = R.mounts[index], { hp, score } = R.guns[kind];
    super(index, IMG.rampart.gun[kind], at, Math.round(hp * scale), score, [0.6, 1.4, 3.2, 2.2][index]);
    this.drop = R.gun_drop;
    this.pose();
  }

  get kind(): C.FortGunKind {
    return R.mounts[this.index][0];
  }

  update(dt: number, game: GameScreen): void {
    super.update(dt, game);
    // A glow means it is about to fire, so there is none while the fortress holds its fire.
    if (game.boss instanceof Rampart && game.boss.resting) this.cooldown = Math.max(this.cooldown, C.GLOW.big);
  }

  /** Out of reach until the fortress is almost in place. */
  get invulnerable(): boolean {
    return this.pos.y < R.y;
  }

  protected get turns(): boolean {
    return this.kind === 'turret';
  }

  protected get swing(): number {
    return R.swing;
  }

  /** The whole hull collides, see Rampart. */
  rams(): boolean {
    return false;
  }

  /** A turret's muzzle glows before it fires. */
  get charge(): number {
    return this.turns ? clamp(1 - this.cooldown / C.GLOW.big, 0, 1) : 0;
  }

  get ports(): Vec[] {
    return [this.muzzle(26)];
  }

  protected act(dt: number, game: GameScreen): void {
    this.tendDoors(R.door_hold, game);
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    if (this.kind === 'turret' && game.player.pos.distSq(this.pos) < R.hold_fire ** 2) {
      this.cooldown = C.GLOW.big;
      return;
    }
    this.cooldown = R.guns[this.kind].every * rand(0.9, 1.1);
    if (this.kind === 'turret') game.fireOrbs(this.muzzle(26), 3, 15, this.aim);
    else this.openDoors(R.door_warn, R.door_hold);
  }

  /** A wave of slow fireballs that fans out below. The next one falls into the holes of the last. */
  protected launch(game: GameScreen): void {
    const [count, apart] = R.fan;
    game.lobFireballs(this.pos, count - this.volley++ % 2, apart, 90);
  }

  pose(): void {
    const art = IMG.rampart.gun;
    this.setImage(this.kind === 'turret' ? rotated(art.turret, -this.aim) : this.busy > 0 ? art.launcher_open : art.launcher);
  }
}

/** The fortress after its core blows: blasts run from both ends to the middle, then it breaks
 *  in two and falls away. */
export class RampartWreck extends Hulk {
  private age = 0;
  private blastTimer = 0;
  private blasts = 0;

  constructor(y = 0) {
    super(IMG.rampart.halves[0], CX, y);
  }

  get lasts(): number {
    return R.fall_time;
  }

  update(dt: number, game: GameScreen): void {
    this.age += dt;
    if (this.age >= R.fall_time) this.kill();
    this.blastTimer -= dt;
    if (this.blastTimer > 0 || this.age > R.break_at) return;
    const steps = 10, n = this.blasts++;
    this.blastTimer = R.break_at / steps;
    for (const side of [-1, 1]) {
      game.blast(CX + side * (C.WIDTH / 2 - 10) * (1 - n / steps), this.pos.y + rand(-35, 45), n % 3 === 0 || n >= steps - 2);
    }
  }

  draw(g: Painter, ox: number, oy: number): void {
    const t = Math.max(0, this.age - R.break_at);       // since it broke
    const y = this.pos.y + 30 * t + 130 * t * t;
    const shade = clamp(1 - this.age / 4, 0.4, 1);
    g.alpha = clamp((R.fall_time - this.age) / 0.6, 0, 1);
    for (const [i, side] of [-1, 1].entries()) {        // each half sinks at the break first
      const half = rotated(IMG.rampart.halves[i], side * 7 * t, 1);
      g.imageCentered(half, CX + side * ((R.hull_w - 2 * R.tooth) / 4 + 16 * t) + ox, y + oy, shade);
    }
    g.alpha = 1;
  }
}
