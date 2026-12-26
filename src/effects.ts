/** Explosions, sparks and smoke: only for show, they never touch anything. */
import type * as C from './config';
import { Anim } from './entity';
import { type Tex, rand } from './gfx';
import type { Painter } from './painter';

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
