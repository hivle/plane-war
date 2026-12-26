/** What enemies leave behind: score rings, coins and power-ups. */
import { IMG, type PowerKind } from './assets';
import * as C from './config';
import { Anim, Entity } from './entity';
import { Vec, clamp, rand } from './gfx';
import type { Player } from './player';

// -------------------------------------------------------------- score rings ---

/** A green score ring, or every third time a gold coin: only the picture and the worth differ. */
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
// Green is kept for score rings and magenta for enemy shots. The weights say how likely each
// kind is; choosePowerup() in game.ts changes them to suit what the player needs.
export const POWERUPS: Record<PowerKind, { color: C.RGB; name: string; desc: string; weight: number }> = {
  power: { color: C.ORANGE, name: 'POWER', desc: 'WEAPON LEVEL UP', weight: C.POWER_WEIGHT.level },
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
