/** What everything that moves is built on.
 *
 *  Each object keeps a precise position (pos = its centre) and copies it into a
 *  whole-pixel rectangle every frame. Masks give pixel-perfect collisions. */
import * as C from './config';
import { type Mask, Rect, type Tex, Vec, maskOf } from './gfx';

/** Cheap rectangle test first, then a pixel-perfect mask test. */
export function touching(a: Entity, b: Entity): boolean {
  return a.rect.overlaps(b.rect) && a.mask.overlaps(b.mask, b.rect.x - a.rect.x, b.rect.y - a.rect.y);
}

/** Steps through animation frames at a fixed rate. */
export class Anim {
  index = 0;
  timer = 0;
  done = false;
  constructor(readonly frames: Tex[], readonly frameTime: number, readonly loop = true) {}

  get image(): Tex {
    return this.frames[this.index];
  }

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
