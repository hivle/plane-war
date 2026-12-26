/** Leviathan, the stage 7 boss: a warship wider than the screen and almost four screens
 *  long. The plane flies over it, so the hull never blocks or hurts it. The ship slides
 *  down the screen bow first and stops at five sections; with a section's guns gone it
 *  moves on to the next, and the last one is the reactor core.
 *
 *  The Boss object itself is the core. Its hp is the whole fight: damage to a gun comes
 *  off it too (see hurtEnemy in game.ts), so what is left at the end is the core's own.
 *  Guns find the ship through game.boss, because a saved run holds only plain values. */
import * as assets from './assets';
import { IMG } from './assets';
import { Boss } from './bosses';
import * as C from './config';
import type { Particles } from './effects';
import { Enemy } from './enemies';
import { Entity } from './entity';
import type { GameScreen } from './game';
import { Mask, Rect, Vec, clamp, maskOf, rand, rotated } from './gfx';
import type { Painter } from './painter';
import type { Player } from './player';
import { EnemyShot, turnTo } from './shots';

const L = C.LEVIATHAN;
const CX = C.WIDTH / 2;
const HULL_X = (C.WIDTH - L.hull_w) / 2;
const LAST = L.sections.length - 1;
const SIDE_X = 140;                 // the ports either side of the core, for beams and rockets

/** All the guns in one list. A gun's place in it is its number in saves and wreck bits. */
const GUNS = L.sections.flatMap((section, s) => section.guns.map(([kind, x, y], slot) => ({ kind, x, y, section: s, slot })));
export const GUN_COUNT = GUNS.length;

// Which projectors fire together (-1 left, 0 middle, 1 right). Never all three, so
// there is always a safe lane.
const BEAM_ORDER = [[0], [-1], [1], [-1, 1], [0], [1, 0], [-1], [-1, 0], [1], [-1, 1]];

/** Is a solid part of the hull under this point of the screen? */
export function overHull(bow: number, x: number, y: number): boolean {
  const row = Math.round(y - bow + L.hull_h), col = Math.round(x - HULL_X);
  const mask = maskOf(IMG.leviathan.hull);
  return row >= 0 && row < mask.h && col >= 0 && col < mask.w && mask.bits[row * mask.w + col] === 1;
}

/** The hull with a burnt crater wherever a gun was. */
function drawShip(g: Painter, bow: number, wrecks: number, ox: number, oy: number, shade = 1): void {
  g.image(IMG.leviathan.hull, HULL_X + ox, bow - L.hull_h + oy, shade);
  GUNS.forEach((gun, i) => {
    const y = bow - gun.y;
    if (wrecks & (1 << i) && y > -40 && y < C.HEIGHT + 40) g.image(IMG.leviathan.gun.wreck, CX + gun.x - 32 + ox, y - 32 + oy, shade);
  });
}

// ---------------------------------------------------------------------- ship ---

export class Leviathan extends Boss {
  section = 0;
  moving = true;                    // sliding to the next section: no attacks, a breather
  wrecks = 0;                       // one bit for each destroyed gun
  tempo = 1;                        // how fast this section's guns work; rises as they are lost
  private place = 0;                // screen y of the bow tip, before the bob
  private rock = 0;                 // strength of the bob, 0-1, so it starts and stops gently
  private time = 0;
  private open = 0;                 // the core's shutters: 0 shut, 1 open
  private volley = 0;
  private beat = 0;                 // place in BEAM_ORDER
  private throws = 0;               // how many times the core's second attack has come
  private vent = 0;                 // seconds until the core's heat burst, 0 = none coming

  constructor(private scale: number) {
    super('leviathan', C.leviathanHp(scale));
    this.score = L.score;
    this.ground = true;
    this.timers = { main: 0, extra: 0, beam: 0, shut: 0 };
    this.settle();
  }

  /** Screen y of the tip of the bow. */
  get bow(): number {
    return this.pos.y + L.core_y;
  }

  get sectionName(): string {
    return L.sections[this.section].name;
  }

  get invulnerable(): boolean {
    return this.section < LAST || this.moving || this.open < 1;
  }

  get shielded(): boolean {
    if (this.section === LAST) return this.invulnerable;
    return this.moving && this.bow - Math.min(...L.sections[this.section].guns.map(([, , y]) => y)) < 20;
  }

  get lootStep(): number {
    return L.loot_every * this.scale;
  }

  /** The core's own three phases; the guns before it count as the first. */
  get phase(): 1 | 2 | 3 {
    const left = this.hp / Math.round(L.core_hp * this.scale);
    return left > 0.66 ? 1 : left > 0.33 ? 2 : 3;
  }

  /** Health left (0-1) as each section ends, for the marks on the health bar. */
  get marks(): number[] {
    let left = this.maxHp;
    return L.sections.slice(0, LAST).map((section) => {
      for (const [kind] of section.guns) left -= Math.round(L.guns[kind].hp * this.scale);
      return left / this.maxHp;
    });
  }

  /** The guns of the section it is heading for. */
  guns(): LeviathanPart[] {
    return GUNS.flatMap((gun, i) => (gun.section === this.section ? [new LeviathanPart(i, this.scale, this.bow)] : []));
  }

  private settle(): void {
    this.pos.set(CX, this.place + this.rock * L.bob * Math.sin(this.time * 0.9) - L.core_y);
    this.sync();
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.time += dt;
    if (this.moving) this.travel(dt);
    else if (this.section < LAST) this.holdSection(dt, game);
    else this.fightCore(dt, game);
    this.settle();
    for (const shot of game.shots) if (shot instanceof Beam) shot.ride(this.bow);

    const wanted = this.section === LAST && !this.moving && this.breakTimer <= 0 ? 1 : 0;
    const step = dt / L.shutter_time;
    this.open = clamp(this.open + clamp(wanted - this.open, -step, step), 0, 1);
    this.anim.index = this.open <= 0.1 ? 0 : this.open < 1 ? 1 : Math.floor(this.time * 5) % 2 ? 3 : 2;
    this.setImage(this.anim.frames[this.anim.index]);
  }

  private travel(dt: number): void {
    const from = this.section ? L.stop_y + L.sections[this.section - 1].stop : 0;
    const to = L.stop_y + L.sections[this.section].stop;
    const edge = Math.max(0, Math.min(this.place - from, to - this.place));       // ease in and out
    this.place = Math.min(to, this.place + Math.min(L.speed, L.creep + edge * 3) * dt);
    this.rock = Math.max(0, this.rock - dt);
    if (this.place < to) return;
    this.moving = this.entering = false;
    this.tempo = 1;
    this.timers = { main: 1.0, extra: 2.5, beam: 0.8, shut: L.shutters_open };
  }

  private holdSection(dt: number, game: GameScreen): void {
    this.rock = Math.min(1, this.rock + dt * 0.7);
    const guns = game.enemies.filter((e): e is LeviathanPart => e instanceof LeviathanPart && e.alive);
    if (!guns.length) {
      this.section += 1;
      this.moving = this.entering = true;
      game.enemies.push(...this.guns());
      game.sectionCleared(this, this.section);
      return;
    }
    const beams = guns.filter((gun) => gun.kind === 'beam');
    // One projector alone keeps calm: the only place to shoot it from is right in its beam.
    const alone = beams.length === 1;
    this.tempo = alone && guns.length === 1 ? 1 : 1 + L.haste * (1 - guns.length / L.sections[this.section].guns.length);
    if (!beams.length) return;
    this.timers.beam -= alone ? dt : dt * this.tempo;
    if (this.timers.beam > 0) return;
    this.timers.beam = alone ? L.beam_last : L.guns.beam.every;
    for (let i = 0; i < BEAM_ORDER.length; i++) {       // skip turns whose projectors are all gone
      const turn = BEAM_ORDER[this.beat++ % BEAM_ORDER.length];
      const firing = beams.filter((gun) => turn.includes(Math.sign(gun.pos.x - CX)));
      for (const gun of firing) gun.fireBeam(game, this.bow);
      if (firing.length) break;
    }
  }

  private fightCore(dt: number, game: GameScreen): void {
    this.rock = Math.min(1, this.rock + dt * 0.7);
    if (this.phase > this.lastPhase) {
      this.lastPhase = this.phase;
      this.hide(C.BOSS.break_time + L.shutter_time);
      this.volley = 0;
      game.bossPhaseBreak(this);
    }
    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      return;
    }
    if (this.open < 1) return;
    const t = this.timers;
    for (const key of Object.keys(t)) t[key] -= dt;
    if (t.shut <= 0) {
      this.hide(L.shutters_shut);
      return;
    }
    // Too close for orbs, but no safe place either: the core vents its heat.
    const close = game.player.pos.distSq(this.pos) < L.hold_fire ** 2;
    if (this.vent > 0) {
      this.vent -= dt;
      if (this.vent <= 0) game.heatBurst(this.pos, L.vent_range, L.vent_damage);
    } else if (close) {
      this.vent = L.vent_warn;
    }
    this.volleys(game, close);
  }

  /** Shut the core away for a moment: it can't be hurt and doesn't attack. */
  private hide(seconds: number): void {
    this.breakTimer = seconds;
    this.vent = 0;
    this.timers = { main: 0.4, extra: 2.0, beam: 1.2, shut: L.shutters_open };
  }

  /** The core's patterns. With the plane `close`, only what leaves from the side ports. */
  private volleys(game: GameScreen, close: boolean): void {
    const t = this.timers, p = this.phase;
    if (t.main <= 0 && !close) {
      const n = this.volley++;
      if (p === 1) {                // a spiral that keeps changing direction
        game.fireSpiral(this.pos, 90 + (n % 12) * (n % 24 < 12 ? 13 : -13), 4);
        t.main = n % 12 === 11 ? 1.1 : 0.19;
      } else if (p === 2) {         // pairs of ember rings
        for (let i = 0; i < 14; i++) game.firePattern(this.pos, 'ember', 360 * i / 14 + n * 11);
        t.main = n % 2 ? 1.9 : 0.55;
      } else if (n % 14 < 9) {      // twisting arms, then a fan of shards
        for (const side of [-1, 1]) game.fireSpiral(this.pos.plus(side * 30, 0), 90 + side * (n % 14) * 15, 2);
        t.main = n % 14 === 8 ? 0.6 : 0.2;
      } else {
        for (let i = -2; i <= 2; i++) game.firePattern(this.pos.plus(0, 20), 'shard', 90 + i * 20 + (n % 14 - 11) * 7);
        t.main = n % 14 === 13 ? 1.3 : 0.34;
      }
    }
    if (t.extra <= 0 && (p === 1 || !close)) {
      t.extra = [3.6, 3.2, 3.8][p - 1];
      const swirls = this.throws++ % 2 === 1;                // fireballs every other time, and always at the end
      if (p === 3) game.fireFireballs(this, 3);
      else if (swirls && !close) game.fireSwirl(this.pos, 12, this.throws % 4 ? 1 : -1);
      else if (p === 1) for (const side of [-1, 1]) game.fireRocket(this.pos.plus(side * SIDE_X, 0), 0.7);
      else game.fireOrbs(this.pos.plus(0, 20), 5, 14, true);
    }
    if (p > 1 && t.beam <= 0) {
      t.beam = p === 2 ? 3.0 : 2.6;
      game.fireBeam(this.pos.plus(this.beat++ % 2 ? SIDE_X : -SIDE_X, 0), this.bow);
    }
  }

  drawHull(g: Painter, ox: number, oy: number): void {
    drawShip(g, this.bow, this.wrecks, ox, oy);
  }

  /** The warning before a heat burst: a circle that fills up over everything it will reach. */
  drawVent(g: Painter, ox: number, oy: number): void {
    if (this.vent <= 0) return;
    const near = 1 - this.vent / L.vent_warn, x = this.pos.x + ox, y = this.pos.y + oy;
    g.fillCircle(C.RED, x, y, L.vent_range * near, 0.28);
    g.ring(Math.floor(near * 10) % 2 ? C.WHITE : C.RED, x, y, L.vent_range, 3);
  }
}

// ---------------------------------------------------------------------- guns ---

/** One gun on the hull. It rides along with the ship and has its own hit points. */
export class LeviathanPart extends Enemy {
  private cooldown: number;
  private busy = 0;                 // seconds left with the doors open or the beam on
  private loaded = false;           // the open silo or hangar has yet to launch
  private aim = 90;                 // where a turret points, in degrees (90 = down)
  private volley = 0;
  private spiral = 0;               // steps left of a dome's spiral

  constructor(readonly index: number, scale: number, bow = 0) {
    const gun = GUNS[index];
    super(IMG.leviathan.gun[gun.kind], CX + gun.x, bow - gun.y, Math.round(L.guns[gun.kind].hp * scale));
    this.score = L.guns[gun.kind].score;
    this.rings = 4;
    this.drop = L.gun_drop;
    this.size = 'large';
    this.ground = true;
    this.cooldown = 0.7 + gun.slot * 0.6;      // so a section's guns never fire as one
    this.pose();
  }

  get kind(): C.GunKind {
    return GUNS[this.index].kind;
  }

  /** Out of reach until it has slid onto the screen. */
  get invulnerable(): boolean {
    return this.pos.y < 20;
  }

  update(dt: number, game: GameScreen): void {
    const ship = game.boss;
    if (!(ship instanceof Leviathan)) {
      this.kill();
      return;
    }
    this.tickFlash(dt);
    const gun = GUNS[this.index];
    this.pos.set(CX + gun.x, ship.bow - gun.y);
    if (gun.kind === 'turret') {
      const want = game.player.pos.minus(this.pos).angle();
      this.aim += clamp(turnTo(want, this.aim), -150 * dt, 150 * dt);
    }
    if (!this.invulnerable) this.smoulder(dt, game, 0.45);
    this.busy = Math.max(0, this.busy - dt);
    if (!ship.moving) this.act(dt * ship.tempo, game);
    this.pose();
  }

  private act(dt: number, game: GameScreen): void {
    const kind = this.kind;
    if (kind === 'beam') return;                    // the ship gives the order, see holdSection()
    if (this.loaded && this.busy <= L.door_hold) {
      this.loaded = false;
      this.launch(game);
    }
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    const every = L.guns[kind].every * rand(0.9, 1.1);
    if (kind === 'silo' || kind === 'hangar') {
      this.cooldown = every;
      this.busy = L.door_warn + L.door_hold;
      this.loaded = true;
    } else if (game.player.pos.distSq(this.pos) < L.hold_fire ** 2) {
      this.cooldown = 0.3;
    } else if (kind === 'turret') {
      this.cooldown = every;
      if (this.volley++ % 3 === 1) game.lobFireballs(this.pos.plus(...this.barrel()), 3, 28);
      else game.fireOrbs(this.pos.plus(...this.barrel()), 3, 15, true);
    } else if (this.spiral > 0) {
      this.spiral -= 1;
      this.cooldown = this.spiral ? 0.17 : every * 0.8;
      game.fireSpiral(this.pos, 90 + this.spiral * (this.volley % 4 < 2 ? 14 : -14), 3);
    } else if (this.volley++ % 2) {
      this.spiral = 10;
    } else {
      // Between its spirals a dome fires a ring of orbs, then a slow one of fireballs.
      this.cooldown = every;
      if (this.volley % 4 === 3) game.fireSwirl(this.pos, 10, this.volley % 8 === 3 ? 1 : -1);
      else game.fireRing(this.pos, 12);
    }
  }

  private barrel(): [number, number] {
    const tip = Vec.polar(24, this.aim);
    return [tip.x, tip.y];
  }

  private launch(game: GameScreen): void {
    if (this.kind === 'silo') {
      game.fireRocket(this.pos, L.silo_homing);
      return;
    }
    // The last hangars left alone would be easy targets, so they get deck guns.
    if (!game.enemies.some((e) => e.alive && e instanceof LeviathanPart && e.kind !== 'hangar')) game.fireOrbs(this.pos, 3, 16, true);
    // Drones in pairs; a badly damaged hangar sends darts instead.
    if (this.hp < this.maxHp / 2) game.launchEscort(this.pos, 1, true, true);
    else for (const side of [-1, 1]) game.launchEscort(this.pos, side, false, true);
  }

  fireBeam(game: GameScreen, bow: number): void {
    this.busy = L.beam_warn + L.beam_fire;
    game.fireBeam(this.pos.plus(0, 8), bow);
  }

  /** The picture for what it is doing now. */
  pose(): void {
    const { kind } = this, art = IMG.leviathan.gun;
    this.setImage(kind === 'turret' ? rotated(art.turret, -this.aim)
      : this.busy <= 0 || kind === 'dome' ? art[kind]
        : art[({ silo: 'silo_open', hangar: 'hangar_open', beam: 'beam_hot' } as const)[kind]]);
  }
}

// ---------------------------------------------------------------------- beam ---

const FADE = 0.12;                  // seconds a beam takes to die away, when it no longer hurts
const beamMask = new Mask(L.beam_width, C.HEIGHT, new Uint8Array(L.beam_width * C.HEIGHT).fill(1));

/** A thin flickering line for a second, then a beam down to the bottom of the screen.
 *  It hits the plane once at most and burns on. Leviathan's are fixed to the ship, `up` px
 *  from the bow; PHOENIX holds still under its own. */
export class Beam extends EnemyShot {
  private age = 0;
  spent = false;                    // it has hit once; it burns on but can't hit again

  constructor(pos: Vec, private up = 0) {
    super(pos, new Vec(), L.beam_damage);
    this.mask = beamMask;
    this.sync();
  }

  private get warning(): boolean {
    return this.age < L.beam_warn;
  }

  get harmless(): boolean {
    return this.warning || this.spent || this.left < FADE;
  }

  private get left(): number {
    return L.beam_warn + L.beam_fire - this.age;
  }

  /** Rock along with the ship. */
  ride(bow: number): void {
    this.pos.y = bow - this.up;
    this.sync();
  }

  sync(): void {
    this.rect = new Rect(Math.round(this.pos.x) - L.beam_width / 2, Math.round(this.pos.y), L.beam_width, C.HEIGHT);
  }

  update(dt: number, particles: Particles, _target: Player | null): void {
    const before = this.warning;
    this.age += dt;
    if (before && !this.warning) assets.play('rocket');
    if (!this.warning) {              // sparks off both edges of the beam
      const side = Math.random() < 0.5 ? -1 : 1;
      particles.burst(this.pos.x + side * L.beam_width / 2, rand(this.pos.y + 30, C.HEIGHT), [255, 170, 215], 1, 90, 0.3);
    }
    if (this.left <= 0) this.kill();
  }

  draw(g: Painter, ox: number, oy: number): void {
    const x = Math.round(this.pos.x) + ox, y = this.rect.y + oy;
    const h = C.HEIGHT - y + 20;
    if (this.warning) {
      const near = this.age / L.beam_warn;                  // brighter and quicker as it is about to fire
      const lit = Math.floor(this.age * (12 + 14 * near)) % 2 === 0;
      g.fillRect(C.MAGENTA, x - L.beam_width / 2, y, L.beam_width, h, 0.05 + 0.1 * near);
      g.fillRect(lit ? C.WHITE : C.MAGENTA, x - 1, y, 2, h, 0.45 + 0.5 * near);
      g.fillCircle(C.MAGENTA, x, y, 4 + 7 * near, 0.7);
      return;
    }
    const alpha = clamp(this.left / FADE, 0, 1);
    const wide = L.beam_width, pulse = Math.floor(this.age * 24) % 2 * 2;
    g.fillRect([150, 20, 80], x - wide / 2, y, wide, h, 0.75 * alpha);
    g.fillRect(C.MAGENTA, x - wide / 2 + 4, y, wide - 8, h, 0.9 * alpha);
    g.fillRect([255, 190, 220], x - 8 - pulse / 2, y, 16 + pulse, h, alpha);
    g.fillRect(C.WHITE, x - 4, y, 8, h, alpha);
    g.fillCircle(C.MAGENTA, x, y, 19 + pulse, 0.8 * alpha);
    g.fillCircle(C.WHITE, x, y, 11, alpha);
  }
}

// ---------------------------------------------------------------------- wreck ---

/** The ship after its core blows: explosions run along the hull while it falls away. */
export class SinkingHull extends Entity {
  private age = 0;
  private blastTimer = 0;
  private blasts = 0;

  constructor(private bow: number, private wrecks: number) {
    super(IMG.leviathan.ruin, CX, bow - L.core_y);
  }

  sync(): void {
    this.pos.y = this.bow - L.core_y;
    super.sync();
  }

  update(dt: number, game: GameScreen): void {
    this.age += dt;
    this.bow += (15 + this.age * 48) * dt;            // slow at first, then it drops away off the bottom
    this.sync();
    this.blastTimer -= dt;
    if (this.blastTimer <= 0 && this.age < L.sink_time - 0.8) this.explode(game);
    if (this.age >= L.sink_time) this.kill();
  }

  private explode(game: GameScreen): void {
    const n = this.blasts++;
    if (n < 12) {                   // the core goes first, then the blasts run down the spine to the bow
      this.blastTimer = 0.12;
      game.blast(CX + rand(-1, 1) * (n < 4 ? 70 : 30), this.pos.y + (n < 4 ? rand(-50, 50) : (n - 3) * 58), n % 3 !== 2);
      return;
    }
    this.blastTimer = 0.08;
    const burning = GUNS.filter((gun, i) => this.wrecks & (1 << i) && this.bow - gun.y > 0 && this.bow - gun.y < C.HEIGHT);
    if (n % 3 === 0 && burning.length) {              // old craters flare up again
      const gun = burning[Math.floor(Math.random() * burning.length)];
      game.blast(CX + gun.x, this.bow - gun.y, false);
      return;
    }
    const y = rand(20, C.HEIGHT - 20), x = rand(20, C.WIDTH - 20);
    if (overHull(this.bow, x, y)) game.blast(x, y, Math.random() < 0.45);
  }

  draw(g: Painter, ox: number, oy: number): void {
    const shade = clamp(1 - this.age / 3.2, 0.3, 1);
    g.alpha = clamp(L.sink_time - this.age, 0, 1);    // all but the stern is off the screen by now
    drawShip(g, this.bow, this.wrecks, ox, oy, shade);
    g.image(this.image, this.rect.x + ox, this.rect.y + oy, shade);
    g.alpha = 1;
  }
}
