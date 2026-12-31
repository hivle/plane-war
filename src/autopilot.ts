/** The autopilot: it looks at the game and says which keys to hold, so it flies by exactly the
 *  player's rules. It knows only what a good player sees or has learned: where things are and
 *  how they have moved, the warnings (a beam's thin line, Rampart's dark ports, the circle
 *  around Leviathan's core) and how each kind of shot flies. What comes next it can't know.
 *
 *  Ten times a second it thinks: it notes where everything is, picks something worth flying to
 *  and checks the way there for the next second. If that way is clear it just goes. If not, it
 *  tries out a few hundred short manoeuvres (one turn, then another) and takes the safest.
 *  It is quick and never tires, and that is enough to beat the game on any difficulty. */
import type { PowerKind } from './assets';
import { Boss } from './bosses';
import * as C from './config';
import type { Enemy } from './enemies';
import type { GameScreen } from './game';
import { clamp } from './gfx';
import { Beam, Leviathan } from './leviathan';
import { PowerUp, type Ring } from './pickups';
import type { Player } from './player';
import { Rampart } from './rampart';
import { type EnemyShot, Fireball, PatternShot, Rocket } from './shots';

const THINK = 0.1;                  // seconds between thoughts
const REACT = 0.15;                 // seconds a new thing must be in view before a thought counts it: as it only
                                    // looks when it thinks, it takes 0.2 to 0.35 s to act on one, like a quick human
const STEP = 0.06, STEPS = 20;      // it looks this many steps of this many seconds ahead
const ROOM = 100;                   // threats it can keep in mind: about twice as many as ever come near
const NEAR = 230;                   // px: what doesn't come this close in that time is no threat
const AWAY = 1e5;                   // where a threat is put while it can't hurt

const TOP = 300;                    // it flies no higher: this close to a gun there is no time to dodge
const HOME_Y = 578;                 // where it likes to fly: far from the guns, with room to back off
const REST_X = 80, REST_Y = 45;     // with nothing to do it wanders up to this far from there...
const REST = 2.4;                   // ...and stays about this many seconds in each spot
const EDGE = 12;                    // px it keeps from the sides if it can
const ROAM = 0.25;                  // under a target it wanders too, but only this much of its width to the side
const ARRIVED = 2;                  // close enough: it lets go of the key
const SLACK_X = 26, SLACK_Y = 26;   // how far off it lets itself get before it moves again

const HIT = 60;                     // what flying into something costs in a plan...
const BRUSH = 5, MARGIN = 13;       // ...and passing within MARGIN px of it
const CLEAR = 1.2;                  // a way that costs no more than this is clear
const PULL = 0.03;                  // cost per px away from where it wants to be
const START = 0.4;                  // cost of setting off: small, or it would hang still while it evades...
const TURN = 1.6, REVERSE = 3.2;    // ...of changing course, and of turning right back
const BOOST = 2.5;                  // cost of spending energy
const HURRY = 120;                  // px: farther than this it boosts to a pick-up or to a gap, with energy to spare

// It drops a bomb when it is in real trouble: just hit or about to be, with this many threats this
// near (px), and with little health. If it holds as many as it can, it doesn't wait for that.
const LOW_HEALTH = 60, CROWD = 3, CLOSE = 170;

// The eight ways to fly and staying put (0), as steps on the two axes.
const WAYS: readonly (readonly [number, number])[] = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const FIRST_LEGS = [2, 4, 7];       // steps the first part of a manoeuvre lasts
const SECOND_LEG = 4;

/** What it remembers of something it has seen. */
interface Sight { since: number; x: number; y: number; vx: number; vy: number; turn: number; }

/** Seconds' worth of its speed that a shot of this kind flies in `t` seconds from `age` on. */
function flown(kind: C.Hazard, age: number, t: number): number {
  if (kind === 'blade') return t;
  const until = kind === 'shard'
    ? (a: number): number => (a < 0.95 ? 0.5 * a + a * a / 2 : 0.92625 + 1.45 * (a - 0.95))      // speeds up
    : (a: number): number => (a < 0.5 ? 0.7 * a : a < 0.95 ? 0.35 : 0.35 + 1.28 * (a - 0.95));   // hangs, then rushes
  return until(age + t) - until(age);
}

export class Autopilot {
  /** The keys it holds down. */
  readonly keys = new Set<string>();
  private clock = 0;
  private lastThought = -THINK;
  private lapse = THINK;            // seconds between the last two thoughts
  private sights = new WeakMap<object, Sight>();

  // Where it is going. `slack`: how far off to the side is still good enough.
  private target: object | null = null;
  private goalX = C.WIDTH / 2;
  private goalY = HOME_Y;
  private slack = SLACK_X;
  private hurry = false;            // it is worth some energy to be there soon
  private restX = 0;                // -1 to 1: where it is on its wander
  private restY = 0;
  private restUntil = 0;
  private gapX = 0;                 // the way through Rampart's wall, for as long as it matters
  private gapUntil = 0;

  // What it is doing: cruising to the goal, or evading: flying `way`, then `next` after so many seconds.
  private evading = false;
  private way = 0;
  private next = 0;
  private turnAfter = 0;
  private boost = false;

  // Threats: the place of each at every step ahead, half its size (with the plane's) and how bad it is.
  private count = 0;
  private atX = new Float32Array(ROOM * STEPS);
  private atY = new Float32Array(ROOM * STEPS);
  private halfW = new Float32Array(ROOM);
  private halfH = new Float32Array(ROOM);
  private harm = new Float32Array(ROOM);
  private far = new Float32Array(ROOM);
  private dice = 1;

  // The plane in a plan, and how far it may go.
  private x = 0;
  private y = 0;
  private side = 0;
  private top = 0;
  private bottom = 0;
  private lastHealth = C.PLAYER_HEALTH;
  private lastHit = -Infinity;
  private safeUntil = 0;            // steps for which it can't be hurt anyway

  /** Decide what to do in this frame. Returns true to drop a bomb. */
  update(dt: number, game: GameScreen): boolean {
    this.clock += dt;
    let bomb = false;
    if (this.clock - this.lastThought >= THINK) {
      this.lapse = this.clock - this.lastThought;
      this.lastThought = this.clock;
      bomb = this.think(game);
    } else if (this.evading) {
      const since = this.clock - this.lastThought;
      if (since >= this.turnAfter) this.way = since < this.turnAfter + SECOND_LEG * STEP ? this.next : 0;
    }
    if (!this.evading) this.way = this.course(game.player.pos.x, game.player.pos.y, this.way);
    this.hold(game.player.pos.y);
    return bomb;
  }

  /** Press the keys for where it is going. It never pushes up past the top of its room. */
  private hold(y: number): void {
    const [dx, dy] = WAYS[this.way], { keys } = this;
    keys.clear();
    if (dx) keys.add(dx < 0 ? 'KeyA' : 'KeyD');
    if (dy > 0 || (dy && y > this.top)) keys.add(dy < 0 ? 'KeyW' : 'KeyS');
    if (this.boost && this.way) keys.add('ShiftLeft');
  }

  private think(game: GameScreen): boolean {
    const p = game.player;
    this.side = p.rect.w / 2;
    this.bottom = C.HEIGHT - p.rect.h / 2 - 4;
    // Nothing gets past the front of Rampart.
    this.top = game.boss instanceof Rampart ? Math.max(TOP, game.boss.middle + C.RAMPART.front + p.rect.h / 2 + 24) : TOP;
    this.safeUntil = Math.floor(Math.max(p.invuln, p.shield) / STEP) - 1;
    this.watch(game);
    this.chooseGoal(game);
    return this.plan(p);
  }

  // ------------------------------------------------------------- looking ---

  /** Note where everything is, and work out where it will be. */
  private watch(game: GameScreen): void {
    const p = game.player;
    this.count = 0;
    const core = C.PLAYER_WIDTH * C.CORE_HITBOX / 2;
    for (const shot of game.shots) {
      const sight = this.see(shot);
      if (this.clock - sight.since < REACT) continue;
      if (shot instanceof Beam) this.addBeam(p, shot, core);
      else this.addShot(p, shot, sight, core);
    }
    for (const enemy of game.enemies) {
      if (enemy.rect.bottom < 0) {                // not on the screen yet, or gone from it
        this.sights.delete(enemy);
        continue;
      }
      const sight = this.see(enemy);
      if (this.clock - sight.since < REACT || enemy.ground || enemy.size === 'boss' && enemy instanceof Rampart) continue;
      this.add(p, (enemy.rect.w + p.rect.w) / 2 - 4, (enemy.rect.h + p.rect.h) / 2 - 4, C.CONTACT_DAMAGE / C.ORB_DAMAGE,
        (t) => enemy.pos.x + sight.vx * t, (t) => enemy.pos.y + sight.vy * t);
    }
    const { boss } = game;
    if (boss instanceof Leviathan && boss.heat > 0) {
      const range = C.LEVIATHAN.vent_range, { heat } = boss;
      this.add(p, range, range, 2, (t) => (t && (t < heat - 0.2 || t > heat + STEP) ? AWAY : boss.pos.x), () => boss.pos.y);
    }
  }

  private see(thing: Enemy | EnemyShot): Sight {
    const { x, y } = thing.pos;
    let sight = this.sights.get(thing);
    if (!sight) {
      this.sights.set(thing, sight = { since: this.clock, x, y, vx: 0, vy: 0, turn: 0 });
      return sight;
    }
    const vx = (x - sight.x) / this.lapse, vy = (y - sight.y) / this.lapse;
    const fresh = this.clock - sight.since < this.lapse * 1.5;
    if (!fresh && (vx || vy) && (sight.vx || sight.vy)) {
      const bent = Math.atan2(sight.vx * vy - sight.vy * vx, sight.vx * vx + sight.vy * vy) / this.lapse;
      sight.turn = Math.abs(bent) < 3 ? bent : 0;
    }
    const mix = fresh ? 1 : 0.6;                  // a little slow to see that something changes course
    sight.vx += (vx - sight.vx) * mix;
    sight.vy += (vy - sight.vy) * mix;
    sight.x = x;
    sight.y = y;
    return sight;
  }

  /** A number from 0 to 1. These dice are its own, so it never moves the game's. */
  private roll(): number {
    this.dice = this.dice * 16807 % 2147483647;
    return this.dice / 2147483647;
  }

  private addShot(p: Player, shot: EnemyShot, sight: Sight, core: number): void {
    const { vel, rect, pos } = shot, age = this.clock - sight.since;
    const size = shot instanceof Fireball ? C.FIREBALL.core / 2 : Math.min(rect.w, rect.h) * (shot instanceof Rocket ? 0.45 : 0.35);
    const half = core + size, harm = shot.damage / C.ORB_DAMAGE;
    if (shot instanceof PatternShot && shot.kind !== 'blade') {
      const { kind } = shot;
      this.add(p, half, half, harm, (t) => pos.x + vel.x * flown(kind, age, t), (t) => pos.y + vel.y * flown(kind, age, t));
      return;
    }
    // A crescent curves for its first second, a homing rocket for as long as it likes: follow the bend.
    const bends = Math.abs(sight.turn) < 0.1 ? 0 : shot instanceof PatternShot ? Math.max(0, 1.1 - age) : shot instanceof Rocket ? 0.3 : 0;
    const speed = vel.length(), from = Math.atan2(vel.y, vel.x), { turn } = sight;
    if (!bends) {
      this.add(p, half, half, harm, (t) => pos.x + vel.x * t, (t) => pos.y + vel.y * t);
      return;
    }
    const along = (t: number, wave: (angle: number) => number, sum: (angle: number) => number): number => {
      const bent = Math.min(t, bends), to = from + turn * bent;
      return speed * ((sum(to) - sum(from)) / turn + (t - bent) * wave(to));
    };
    this.add(p, half, half, harm, (t) => pos.x + along(t, Math.cos, Math.sin), (t) => pos.y + along(t, Math.sin, (a) => -Math.cos(a)));
  }

  private addBeam(p: Player, beam: Beam, core: number): void {
    if (beam.spent) return;
    const { fires, ends } = beam;
    this.add(p, C.LEVIATHAN.beam_width / 2 + core, C.HEIGHT, beam.damage / C.ORB_DAMAGE,
      (t) => (t && t < fires - 0.15 || t > ends ? AWAY : beam.pos.x), () => p.pos.y);
  }

  /** One more threat, unless it stays well away. */
  private add(p: Player, halfW: number, halfH: number, harm: number, x: (t: number) => number, y: (t: number) => number): void {
    const n = this.count;
    if (n === ROOM) return;
    let near = false;
    for (let k = 0; k < STEPS; k++) {
      const t = (k + 1) * STEP, ax = x(t), ay = y(t);
      this.atX[n * STEPS + k] = ax;
      this.atY[n * STEPS + k] = ay;
      near ||= Math.abs(ax - p.pos.x) < NEAR + halfW && Math.abs(ay - p.pos.y) < NEAR + halfH;
    }
    if (!near) return;
    this.halfW[n] = halfW;
    this.halfH[n] = halfH;
    this.harm[n] = harm;
    this.far[n] = Math.hypot(x(0) - p.pos.x, y(0) - p.pos.y);
    this.count++;
  }

  // ------------------------------------------------------- where to go ---

  private chooseGoal(game: GameScreen): void {
    const p = game.player, { boss } = game;
    if (boss instanceof Rampart && boss.wayThrough !== null) {
      this.gapX = boss.wayThrough;
      this.gapUntil = this.clock + 1.7;           // until the shards are past
    }
    if (this.clock < this.gapUntil) {
      this.aimFor(null, this.gapX, HOME_Y, 8);
      this.hurry = true;
      return;
    }
    let best = 0, found: object | null = null, x = 0, y = 0, slack = 0;
    const offer = (thing: object, worth: number, toX: number, toY: number, near: number): void => {
      const far = Math.max(Math.abs(toX - p.pos.x), Math.abs(toY - p.pos.y)) / C.PLAYER_SPEED;
      const score = worth / (0.45 + far) * (thing === this.target ? 1.4 : 1);       // it sees things through
      if (score > best) [best, found, x, y, slack] = [score, thing, toX, toY, near];
    };
    for (const unit of game.powerups) this.offerPowerUp(p, unit, offer);
    for (const ring of game.rings) this.offerRing(ring, offer);
    for (const enemy of game.enemies) this.offerEnemy(p, enemy, offer);
    this.wander();
    if (found) this.aimFor(found, x, y, slack);
    else this.aimFor(null, C.WIDTH / 2 + this.restX * REST_X, HOME_Y + this.restY * REST_Y, SLACK_X);
    this.hurry = (found as unknown) instanceof PowerUp;
  }

  /** Never hang still: every few seconds it picks another spot, to the other side. */
  private wander(): void {
    if (this.clock < this.restUntil) return;
    this.restX = (this.restX > 0 ? -1 : 1) * (0.5 + this.roll() / 2);
    this.restY = (this.restY > 0 ? -1 : 1) * (0.5 + this.roll() / 2);
    this.restUntil = this.clock + REST * (0.75 + this.roll() / 2);
  }

  private aimFor(target: object | null, x: number, y: number, slack: number): void {
    this.target = target;
    this.goalX = clamp(x, this.side + EDGE, C.WIDTH - this.side - EDGE);
    this.goalY = clamp(y, this.top, this.bottom);
    this.slack = slack;
  }

  private offerPowerUp(p: Player, unit: PowerUp, offer: Offer): void {
    const { kind, pos } = unit;
    if (pos.y < this.top - 130 || pos.y > C.HEIGHT) return;
    offer(unit, this.worth(p, kind), pos.x, Math.max(this.top + 40, pos.y + 20), 10);
  }

  private worth(p: Player, kind: PowerKind): number {
    switch (kind) {
      case 'power': return p.weapon < C.MAX_WEAPON_LEVEL ? 7 : 2;
      case 'heal': return 2 + (C.PLAYER_HEALTH - p.health) / 10;
      case 'shield': return 5;
      case 'bomb': return p.bombs < C.MAX_BOMBS ? 4.5 : 1.5;
      case 'rapid': case 'missile': return 4;
      case 'energy': return 1.5 + (C.ENERGY_MAX - p.energy) / 25;
      default: return 3;
    }
  }

  private offerRing(ring: Ring, offer: Offer): void {
    const { x, y } = ring.pos;
    if (y < 330) return;                          // it falls this way by itself
    offer(ring, ring.coin ? 1.1 : 0.8, x, clamp(y + 40, 430, 620), 40);       // the plane pulls it in from there
  }

  private offerEnemy(p: Player, enemy: Enemy, offer: Offer): void {
    const { pos, rect } = enemy, sight = this.sights.get(enemy);
    if (!sight || rect.bottom < 20 || pos.y > p.pos.y - 90 || enemy instanceof Boss && enemy.invulnerable) return;
    const time = (p.pos.y - pos.y) / C.SHOT_SPEEDS.bolt;                  // aim ahead of it
    const x = pos.x + sight.vx * time;
    if (x < 0 || x > C.WIDTH) return;
    let worth = enemy.size === 'large' ? 2.4 : enemy.size === 'boss' ? 2 : enemy.small ? 1.1 : 1.6;
    if (enemy.drop >= 1) worth = 3;
    if (enemy.invulnerable) worth = 0.15;
    const roam = Math.max(0, rect.w * ROAM - SLACK_X);                    // it needn't stay under the middle of a big one
    offer(enemy, worth * (0.6 + 0.6 * clamp(pos.y, 0, 400) / 400), x + this.restX * roam, HOME_Y + this.restY * REST_Y, SLACK_X);
  }

  // --------------------------------------------------------- how to get there ---

  /** The way to fly from here to the goal. It lets go once it is there, and only sets off again
   *  when the goal has got well away: that is what keeps its lines smooth. */
  private course(x: number, y: number, now: number): number {
    const dx = this.goalX - x, dy = this.goalY - y, [wasX, wasY] = WAYS[now];
    const goX = Math.abs(dx) > (Math.sign(dx) === wasX ? ARRIVED : this.slack) ? Math.sign(dx) : 0;
    const goY = Math.abs(dy) > (Math.sign(dy) === wasY ? ARRIVED : SLACK_Y) ? Math.sign(dy) : 0;
    return WAYS.findIndex(([a, b]) => a === goX && b === goY);
  }

  private plan(p: Player): boolean {
    this.start(p);
    let cost = 0;
    const now = this.way;
    for (let k = 0, way = now; k < STEPS; k++) {
      way = this.course(this.x, this.y, way);
      cost += this.fly(way, false, k, k + 1);
    }
    if (p.health < this.lastHealth) this.lastHit = this.clock;
    this.lastHealth = p.health;
    this.boost = cost <= CLEAR && this.hurry && p.energy > C.ENERGY_MAX / 2 && Math.abs(this.goalX - p.pos.x) > HURRY;
    if (cost <= CLEAR) {
      this.evading = false;
      return this.inTrouble(p, 0);
    }
    let best = this.search(p, now, false, Infinity);
    if (best > BRUSH && p.energy > 12) best = this.search(p, now, true, best);
    this.evading = true;
    return this.inTrouble(p, best);
  }

  /** Time for a bomb? `cost` is that of the best way out. */
  private inTrouble(p: Player, cost: number): boolean {
    if (p.bombs <= 0 || p.shield > 0 || (p.health > LOW_HEALTH && p.bombs < C.MAX_BOMBS)) return false;
    let near = 0;
    for (let n = 0; n < this.count; n++) if (this.far[n] < CLOSE) near++;
    return near >= CROWD && (cost > HIT / 2 || this.clock - this.lastHit < 0.5);
  }

  /** Try every manoeuvre and keep the best in `way` and `boost`. Returns its cost, or `best` if none is better. */
  private search(p: Player, now: number, boost: boolean, best: number): number {
    const [nowX, nowY] = WAYS[now];
    for (let first = 0; first < WAYS.length; first++) {
      if (boost && !first) continue;
      const [dx, dy] = WAYS[first];
      let toll = boost ? BOOST : 0;
      if (first !== now) toll += dx * nowX + dy * nowY < 0 ? REVERSE : now ? TURN : START;
      this.start(p);
      let cost = toll, flownSteps = 0;
      for (const leg of FIRST_LEGS) {
        cost += this.fly(first, boost, flownSteps, leg);
        flownSteps = leg;
        if (cost >= best) break;
        const { x, y } = this;
        for (let second = 0; second < WAYS.length; second++) {
          this.x = x;
          this.y = y;
          let total = cost + this.fly(second, boost, leg, leg + SECOND_LEG);
          if (total < best) total += this.fly(0, false, leg + SECOND_LEG, STEPS);
          total += PULL * (Math.abs(this.x - this.goalX) + 0.6 * Math.abs(this.y - this.goalY));
          total += 0.05 * Math.max(0, this.side + 40 - Math.min(this.x, C.WIDTH - this.x));       // corners are traps
          if (total >= best) continue;
          best = total;
          this.way = first;
          this.next = second;
          this.turnAfter = leg * STEP;
          this.boost = boost;
        }
        this.x = x;
        this.y = y;
      }
    }
    return best;
  }

  private start(p: Player): void {
    this.x = p.pos.x;
    this.y = p.pos.y;
  }

  /** Fly the planned plane one way, from step `from` to step `to`. Returns what it runs into. */
  private fly(way: number, boost: boolean, from: number, to: number): number {
    const [dx, dy] = WAYS[way];
    const pace = C.PLAYER_SPEED * (boost ? C.BOOST_MULT : 1) * (dx && dy ? 0.7071 : 1) * STEP;
    let cost = 0;
    for (let k = from; k < to; k++) {
      if (dx) this.x = clamp(this.x + dx * pace, this.side, C.WIDTH - this.side);
      if (dy) this.y = clamp(this.y + dy * pace, Math.min(this.top, this.y), this.bottom);
      if (k >= this.safeUntil) cost += this.danger(k);
    }
    return cost;
  }

  /** How bad it is to be at the planned place at step `k`. What comes sooner counts for more. */
  private danger(k: number): number {
    const soon = 1.35 - (k + 1) * STEP, { x, y, atX, atY, halfW, halfH, harm } = this;
    let cost = 0;
    for (let n = 0, i = k; n < this.count; n++, i += STEPS) {
      const gap = Math.max(Math.abs(atX[i] - x) - halfW[n], Math.abs(atY[i] - y) - halfH[n]);
      if (gap >= MARGIN) continue;
      cost += harm[n] * soon * (gap < 0 ? HIT : BRUSH * (1 - gap / MARGIN));
    }
    return cost;
  }
}

/** Something worth flying to: what it is, its worth, where to be for it and how near is near enough. */
type Offer = (thing: object, worth: number, x: number, y: number, near: number) => void;
