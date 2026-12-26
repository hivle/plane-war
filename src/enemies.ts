/** The ordinary enemies, and the base class every enemy and boss shares. */
import { IMG } from './assets';
import * as C from './config';
import { Anim, Entity, touching } from './entity';
import type { GameScreen } from './game';
import { type Tex, Vec, clamp, rand } from './gfx';

/** Base class: hit points, a white hit-flash, score, rings and drops. One that flies off
 *  the screen is just gone: kill() alone gives nothing, see destroy() in game.ts. */
export class Enemy extends Entity {
  score = 0;
  rings = 0;
  drop = 0;                               // chance of a random power-up (1 = always)
  size: 'small' | 'large' | 'boss' = 'small';   // explosion size when destroyed
  small = false;                          // small planes don't survive ramming the player
  hp: number;
  maxHp: number;
  flash = 0;                              // >0 while the white hit-flash shows
  private flashCooldown = 0;              // so constant fire flickers instead of staying white
  private smokeTimer = 0;
  ground = false;                         // on the hull below: the plane flies over it, so they never collide

  constructor(image: Tex, x: number, y: number, hp: number) {
    super(image, x, y);
    this.hp = this.maxHp = hp;
  }

  get invulnerable(): boolean {
    return false;
  }

  /** Is the plane flying into it? One on the hull below never collides. */
  rams(plane: Entity): boolean {
    return !this.ground && touching(plane, this);
  }

  /** It is about to fire or launch: 0-1, how close that is. */
  get charge(): number {
    return 0;
  }

  /** Where it glows then. */
  get ports(): Vec[] {
    return [];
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

  /** Below half its health, a big enemy lets out a puff of smoke `every` so many seconds. */
  protected smoulder(dt: number, game: GameScreen, every: number): void {
    if (this.hp >= this.maxHp / 2) return;
    this.smokeTimer -= dt;
    if (this.smokeTimer > 0) return;
    this.smokeTimer = every;
    game.smoke(this);
  }

  update(_dt: number, _game: GameScreen): void {}
}

/** One shot at the player: an orb, or now and then a fireball that stays behind in the air. */
function fireOne(game: GameScreen, pos: Vec): void {
  if (Math.random() < C.LOBS) game.lobFireballs(pos);
  else game.fireOrbs(pos, 1, 0, true);
}

/** HENRY.png - dives straight down; later waves fire one aimed shot per pass. */
export class Fighter extends Enemy {
  private vel: Vec;
  private fireY: number | null;

  /** `formation`: the speed to hold, dead straight, as part of a vee or a wall. */
  constructor(x: number, hp: number, shoots: boolean, formation = 0) {
    super(IMG.fighter, x, -30, hp);
    this.score = C.FIGHTER.score;
    this.rings = C.FIGHTER.rings;
    this.drop = C.FIGHTER.drop;
    this.small = true;
    this.vel = formation ? new Vec(0, formation) : new Vec(rand(-30, 30), rand(C.FIGHTER.speed[0], C.FIGHTER.speed[1]));
    this.fireY = shoots ? rand(100, 320) : null;
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.pos.x += this.vel.x * dt * game.flightSpeed;
    this.pos.y += this.vel.y * dt * game.flightSpeed;
    if (!(this.pos.x > 20 && this.pos.x < C.WIDTH - 20)) {
      this.vel.x = -this.vel.x;
      this.pos.x = clamp(this.pos.x, 20, C.WIDTH - 20);
    }
    if (this.fireY !== null && this.pos.y >= this.fireY) {
      this.fireY = null;
      fireOne(game, this.pos.plus(0, 20));
    }
    this.sync();
    if (this.rect.top > C.HEIGHT) this.kill();
  }
}

/** A red HENRY that sweeps across the screen firing spreads. Always drops a
 *  power-up: POWER if the gun is behind (see reward() in game.ts). */
export class Ace extends Enemy {
  private direction: number;
  private time = 0;
  private fireTimer = 0.8;

  constructor(hp: number, fromLeft: boolean) {
    super(IMG.ace, fromLeft ? -40 : C.WIDTH + 40, 60, hp);
    this.score = C.ACE.score;
    this.rings = C.ACE.rings;
    this.drop = 1;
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
    if (t >= 1) this.kill();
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
    if (this.rect.top > C.HEIGHT) this.kill();
  }
}

const SHUT = 3;                          // the last picture of the Gunship's hatch, 0 is wide open

/** Armoured airship from enemy.png - hovers, opens the hatch in its nose to fire
 *  rockets, then escapes upward if it isn't destroyed in time. Often drops a power-up. */
export class Gunship extends Enemy {
  private state: 'enter' | 'hover' | 'leave' = 'enter';
  private time = 0;
  private rocketTimer = 1.2;
  private spreadTimer = 2.0;
  private fireballTimer = 3.0;
  private startX: number;

  constructor(x: number, hp: number) {
    super(IMG.gunship[SHUT], x, -70, hp);
    this.score = C.GUNSHIP.score;
    this.rings = C.GUNSHIP.rings;
    this.drop = C.GUNSHIP.drop;
    this.size = 'large';
    this.startX = x;
  }

  /** The picture for what the hatch is doing now. */
  pose(): void {
    this.setImage(IMG.gunship[this.hatch]);
  }

  /** Which picture of the hatch to show: it opens just before each rocket and shuts after it. */
  private get hatch(): number {
    const g = C.GUNSHIP, left = this.rocketTimer, since = g.rocket_every - left;
    return clamp(Math.min(Math.ceil(left / g.hatch_open), Math.floor(since / g.hatch_shut)), 0, SHUT);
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
        game.fireRocket(this.pos.plus(0, 45));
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
    this.pose();
    this.smoulder(dt, game, 0.4);
    if (this.state === 'leave' && this.rect.bottom < 0) this.kill();
  }
}

const LAST_SHOT_Y = 410;                 // a patrol lower than this holds its fire

/** A single pass, with no entrance shield, boss bar or phase breaks. */
export class Patrol extends Enemy {
  private anim: Anim;
  private age = 0;
  private cooldown: number;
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
    this.cooldown = C.PATROLS[kind].first;
    this.small = C.PATROLS[kind].small;
    this.score = C.PATROLS[kind].score;
    this.rings = this.small ? 2 : 5;
    this.drop = this.small ? C.PATROL_DROP.small : C.PATROL_DROP.big;
  }

  /** Every patrol glows before its first shot, and a Dreadnought before each rocket. */
  get charge(): number {
    if ((this.volley && this.kind !== 'dreadnought') || this.pos.y > LAST_SHOT_Y) return 0;
    return clamp(1 - this.cooldown / (this.small ? C.GLOW.small : C.GLOW.big), 0, 1);
  }

  get ports(): Vec[] {
    switch (this.kind) {
      case 'dreadnought': return [this.pos.plus(this.volley % 2 ? C.POD_OFFSET : -C.POD_OFFSET, 22)];
      case 'carrier': return [-1, 1].map((side) => this.pos.plus(side * C.CARRIER_BAY.small, 0));
      case 'warlord': return [this.pos];
      default: return [new Vec(this.pos.x, this.rect.bottom - 3)];
    }
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    this.age += dt * game.flightSpeed;
    this.setImage(this.anim.update(dt));
    this.pos.y += C.PATROLS[this.kind].speed * dt * game.flightSpeed;
    if (this.kind === 'dart') {
      // Commit to one diagonal attack line.
      this.pos.x = this.origin + (C.WIDTH - 2 * this.origin) * Math.min(1, this.age / C.PATROLS.dart.cross);
    } else if (this.kind === 'swift') {
      this.pos.x = this.origin + 64 * Math.sin(this.age * 4);
    } else {
      this.pos.x = this.origin + 44 * Math.sin(this.age * 1.5);
    }
    this.sync();
    if (this.rect.top > C.HEIGHT) { this.kill(); return; }
    this.cooldown -= dt;
    if (this.cooldown > 0 || this.pos.y > LAST_SHOT_Y) return;
    this.cooldown = 2;
    this.volley++;
    switch (this.kind) {
      case 'dreadnought':
        game.fireRocket(this.pos.plus(this.volley % 2 ? -C.POD_OFFSET : C.POD_OFFSET, 22));
        break;
      case 'carrier':
        for (const side of [-1, 1]) game.launchEscort(this.pos.plus(side * C.CARRIER_BAY.small, 0), side, false);
        this.cooldown = 10;
        break;
      case 'warlord':                  // orbs, then a slow ring of fireballs
        if (this.volley % 2) game.fireSpiral(this.pos, this.volley * 24, 7);
        else game.fireSwirl(this.pos, 7, 1);
        break;
      case 'dart': fireOne(game, this.pos); break;
      case 'kite': game.fireFireballs(this, 1); break;
      case 'swift': game.fireOrbs(this.pos, 3, 18); break;
    }
  }
}

/** A full-size Carrier or Warlord in a stage's last wave. It flies in, swings from side to
 *  side while it fights, and leaves upward if it isn't destroyed in time. */
export class Flagship extends Enemy {
  private state: 'enter' | 'hover' | 'leave' = 'enter';
  private time = 0;
  private fireTimer = 0.6;
  private volley = 0;

  /** `darts`: a Carrier that launches Darts instead of drones. */
  constructor(readonly kind: C.FlagshipKey, hp: number, private darts: boolean) {
    super(IMG.flagship[kind], C.WIDTH / 2, -70, hp);
    this.score = C.FLAGSHIP.score;
    this.rings = C.FLAGSHIP.rings;
    this.drop = 1;
    this.size = 'large';
  }

  update(dt: number, game: GameScreen): void {
    this.tickFlash(dt);
    const f = C.FLAGSHIP;
    if (this.state === 'enter') {
      this.pos.y += f.speed * dt;
      if (this.pos.y >= f.hover_y) this.state = 'hover';
    } else if (this.state === 'hover') {
      this.time += dt;
      this.pos.x = C.WIDTH / 2 + f.swing * Math.sin(this.time * 0.6);
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) this.attack(game);
      if (this.time >= f.hover_time) this.state = 'leave';
    } else {
      this.pos.y -= f.leave_speed * dt;
    }
    this.sync();
    this.smoulder(dt, game, 0.4);
    if (this.state === 'leave' && this.rect.bottom < 0) this.kill();
  }

  /** Every third attack is fireballs. */
  private get swirls(): boolean {
    return this.volley % 3 === 2;
  }

  /** Only before a launch: a Warlord fires all the time. */
  get charge(): number {
    return this.kind === 'carrier' && this.state === 'hover' && !this.swirls ? clamp(1 - this.fireTimer / C.GLOW.big, 0, 1) : 0;
  }

  get ports(): Vec[] {
    return [-1, 1].map((side) => this.pos.plus(side * C.CARRIER_BAY.big, 10));
  }

  private attack(game: GameScreen): void {
    const { swirls } = this;
    this.volley++;
    if (this.kind === 'carrier') {
      this.fireTimer = C.FLAGSHIP.carrier_every;
      if (swirls) game.fireFireballs(this, 3);
      else for (const side of [-1, 1]) game.launchEscort(this.pos.plus(side * C.CARRIER_BAY.big, 0), side, this.darts);
    } else {
      this.fireTimer = C.FLAGSHIP.warlord_every;
      if (swirls) game.fireSwirl(this.pos, 7, this.volley % 2 ? 1 : -1);
      else game.fireSpiral(this.pos, this.volley * 17, 7);
    }
  }
}
