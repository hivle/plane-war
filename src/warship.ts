/** What the two bosses that are built of parts share: LEVIATHAN and RAMPART. Each is a big
 *  hull with guns on it and a core behind shutters. The boss object itself is the core. Its
 *  hp is the whole fight: damage to a gun comes off it too (see hurtEnemy in game.ts), so
 *  what is left at the end is the core's own. Guns find their ship through game.boss,
 *  because a saved run holds only plain values. */
import { Boss } from './bosses';
import { Enemy } from './enemies';
import { Entity } from './entity';
import type { GameScreen } from './game';
import { type Tex, Vec, clamp } from './gfx';
import type { Painter } from './painter';
import { turnTo } from './shots';

export abstract class Warship extends Boss {
  wrecks = 0;                       // one bit for each destroyed gun
  tempo = 1;                        // how fast its guns work; rises as they are lost
  protected open = 0;               // the core's shutters: 0 shut, 1 open

  /** Health left (0-1) as each part of the fight ends, for the marks on the health bar. */
  abstract get marks(): number[];
  /** How many guns this part of the fight starts with. */
  abstract get battery(): number;
  /** Its guns hold their fire. */
  abstract get resting(): boolean;
  /** Where gun number `index` is now. */
  abstract mount(index: number): Vec;
  /** The guns of this part of the fight, all new. */
  abstract guns(): ShipGun[];

  /** The guns that still work. Fewer of them fire faster, up to `haste` more. */
  protected gunsLeft(game: GameScreen, haste: number): ShipGun[] {
    const guns = game.enemies.filter((e): e is ShipGun => e instanceof ShipGun && e.alive);
    if (guns.length) this.tempo = 1 + haste * (1 - guns.length / this.battery);
    return guns;
  }

  /** Slide the core's shutters open or shut and show it. */
  protected slideShutters(dt: number, wanted: boolean, seconds: number, time: number): void {
    const step = dt / seconds;
    this.open = clamp(this.open + clamp(Number(wanted) - this.open, -step, step), 0, 1);
    this.anim.index = this.open <= 0.1 ? 0 : this.open < 1 ? 1 : Math.floor(time * 5) % 2 ? 3 : 2;
    this.setImage(this.anim.frames[this.anim.index]);
  }
}

/** One gun on a hull. It rides along with the ship and has its own hit points. */
export abstract class ShipGun extends Enemy {
  protected busy = 0;               // seconds left with the doors open or the beam on
  protected loaded = false;         // the doors are open for a launch that has yet to come
  protected aim = 90;               // where a turret points, in degrees (90 = down)
  protected volley = 0;

  /** `cooldown`: seconds to its first attack. */
  constructor(readonly index: number, image: Tex, at: Vec, hp: number, score: number, protected cooldown: number) {
    super(image, at.x, at.y, hp);
    this.score = score;
    this.rings = 4;
    this.size = 'large';
  }

  /** Is it a turret, which turns toward the plane? */
  protected abstract get turns(): boolean;
  /** How far a turret can turn from straight down, in degrees. */
  protected get swing(): number {
    return Infinity;
  }

  /** Every way it can attack, once a frame while the ship lets it. */
  protected abstract act(dt: number, game: GameScreen): void;
  /** What comes out of its doors. */
  protected abstract launch(game: GameScreen): void;
  /** Show the picture for what it is doing now. */
  abstract pose(): void;

  update(dt: number, game: GameScreen): void {
    const ship = game.boss;
    if (!(ship instanceof Warship)) {
      this.kill();
      return;
    }
    this.tickFlash(dt);
    this.pos = ship.mount(this.index);
    if (this.turns) this.track(dt, game.player.pos);
    if (!this.invulnerable) this.smoulder(dt, game, 0.45);
    if (!ship.resting) {
      this.busy = Math.max(0, this.busy - dt);
      this.act(dt * ship.tempo, game);
    }
    this.pose();
  }

  private track(dt: number, plane: Vec): void {
    const want = plane.minus(this.pos).angle();
    const turn = clamp(turnTo(want, this.aim), -150 * dt, 150 * dt);
    this.aim = clamp(this.aim + turn, 90 - this.swing, 90 + this.swing);
  }

  /** Open the doors: the launch follows once they have been open for `warn` seconds. */
  protected openDoors(warn: number, hold: number): void {
    this.busy = warn + hold;
    this.loaded = true;
  }

  /** Launch if it is time, `hold` seconds before the doors shut again. */
  protected tendDoors(hold: number, game: GameScreen): void {
    if (!this.loaded || this.busy > hold) return;
    this.loaded = false;
    this.launch(game);
  }

  /** The end of a turret's barrel, `length` px from its middle. */
  protected muzzle(length: number): Vec {
    const tip = Vec.polar(length, this.aim);
    return this.pos.plus(tip.x, tip.y);
  }
}

/** What is left of a beaten warship, breaking up while it falls away. Only for show. */
export abstract class Hulk extends Entity {
  /** Seconds until it is gone: also the break before the next wave. */
  abstract get lasts(): number;
  abstract update(dt: number, game: GameScreen): void;
  abstract draw(g: Painter, ox: number, oy: number): void;
}
