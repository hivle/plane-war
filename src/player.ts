/** The player's plane. */
import { IMG } from './assets';
import * as C from './config';
import { Entity } from './entity';
import { type Mask, type Tex, blank, clamp, maskOf, tex } from './gfx';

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

/** Enemy shots only count when they reach the middle of the plane (fairer dodging). */
export function touchingCore(player: Player, shot: Entity): boolean {
  return player.rect.overlaps(shot.rect)
    && player.coreMask.overlaps(shot.mask, shot.rect.x - player.rect.x, shot.rect.y - player.rect.y);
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
