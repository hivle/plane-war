/** Drawing: each screen describes its picture from scratch every frame ("put this
 *  image here, this text there"), and the Painter turns that into Phaser objects,
 *  reusing them from frame to frame. Things drawn later appear on top. */
import Phaser from 'phaser';
import { PANEL, WHITE, WIDTH, HEIGHT, type RGB } from './config';
import { Rect, css, hex, textureKey, type Tex } from './gfx';

export type Anchor = 'center' | 'midleft' | 'midright' | 'topleft' | 'topright' | 'midbottom';

const ORIGIN: Record<Anchor, [number, number]> = {
  center: [0.5, 0.5], midleft: [0, 0.5], midright: [1, 0.5], topleft: [0, 0], topright: [1, 0], midbottom: [0.5, 1],
};

interface TextPool { items: Phaser.GameObjects.Text[]; used: number; }

export class Painter {
  /** Opacity (0-1) of everything drawn until it is changed back. */
  alpha = 1;
  private depth = 0;
  private images: Phaser.GameObjects.Image[] = [];
  private imagesUsed = 0;
  private layers: Phaser.GameObjects.Graphics[] = [];
  private layersUsed = 0;
  private layer: Phaser.GameObjects.Graphics | null = null;    // the open shape layer, if shapes were drawn last
  private texts = new Map<string, TextPool>();

  constructor(private scene: Phaser.Scene) {}

  /** Start a new frame. */
  begin(): void {
    this.depth = 0;
    this.alpha = 1;
    this.imagesUsed = 0;
    this.layersUsed = 0;
    this.layer = null;
    for (const g of this.layers) g.clear();
    for (const pool of this.texts.values()) pool.used = 0;
  }

  /** Finish the frame: hide whatever wasn't drawn this time. */
  end(): void {
    for (let i = this.imagesUsed; i < this.images.length; i++) this.images[i].setVisible(false);
    for (let i = this.layersUsed; i < this.layers.length; i++) this.layers[i].setVisible(false);
    for (const pool of this.texts.values()) {
      for (let i = pool.used; i < pool.items.length; i++) pool.items[i].setVisible(false);
    }
  }

  // ---------------------------------------------------------------- images ---

  /** Draw a picture with its top-left corner at (x, y). `shade` below 1 darkens it. */
  image(t: Tex, x: number, y: number, shade = 1): void {
    let img = this.images[this.imagesUsed];
    if (!img) {
      img = this.scene.add.image(0, 0, textureKey(t)).setOrigin(0, 0);
      this.images.push(img);
    } else if (img.texture.key !== t.key) {
      img.setTexture(textureKey(t));
    }
    this.imagesUsed++;
    const v = Math.round(255 * shade);
    img.setTint(hex([v, v, v]));
    this.layer = null;
    img.setPosition(Math.round(x), Math.round(y)).setAlpha(this.alpha).setDepth(this.depth++).setVisible(true);
  }

  /** Draw a picture centred on (cx, cy). */
  imageCentered(t: Tex, cx: number, cy: number, shade = 1): void {
    this.image(t, Math.round(cx) - Math.floor(t.w / 2), Math.round(cy) - Math.floor(t.h / 2), shade);
  }

  // ------------------------------------------------------------------ text ---

  /** Draw text with a drop shadow. Returns the rectangle it covers. */
  text(text: string, size: number, color: RGB, x: number, y: number, anchor: Anchor = 'center'): Rect {
    const key = `${size}|${hex(color)}`;
    let pool = this.texts.get(key);
    if (!pool) this.texts.set(key, pool = { items: [], used: 0 });
    let obj = pool.items[pool.used];
    const off = size < 20 ? 1 : 2;
    if (!obj) {
      obj = this.scene.add.text(0, 0, '', {
        fontFamily: 'ka1, "Arial Black", Arial, sans-serif',
        fontSize: `${size}px`,
        color: css(color),
        padding: { right: off, bottom: off },
      });
      obj.setShadow(off, off, '#000000', 0, false, true);
      pool.items.push(obj);
    }
    pool.used++;
    this.layer = null;
    // The font's space is only a quarter of a letter wide, so spaces are doubled.
    obj.setText(text.replace(/ /g, '  '));
    const [ox, oy] = ORIGIN[anchor];
    const w = obj.width, h = obj.height;
    const left = Math.round(x - w * ox), top = Math.round(y - h * oy);
    obj.setPosition(left, top).setAlpha(this.alpha).setDepth(this.depth++).setVisible(true);
    return new Rect(left, top, w, h);
  }

  // ---------------------------------------------------------------- shapes ---

  private shapes(): Phaser.GameObjects.Graphics {
    if (this.layer) return this.layer;
    let g = this.layers[this.layersUsed];
    if (!g) {
      g = this.scene.add.graphics();
      this.layers.push(g);
    }
    this.layersUsed++;
    g.setDepth(this.depth++).setVisible(true);
    return (this.layer = g);
  }

  fillRect(color: RGB, x: number, y: number, w: number, h: number, alpha = 1): void {
    if (w <= 0 || h <= 0) return;
    this.shapes().fillStyle(hex(color), alpha * this.alpha).fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  /** A rectangle's outline, drawn inside its edges. */
  strokeRect(color: RGB, r: Rect, width = 1, alpha = 1): void {
    this.fillRect(color, r.x, r.y, r.w, width, alpha);
    this.fillRect(color, r.x, r.bottom - width, r.w, width, alpha);
    this.fillRect(color, r.x, r.y + width, width, r.h - 2 * width, alpha);
    this.fillRect(color, r.right - width, r.y + width, width, r.h - 2 * width, alpha);
  }

  fillCircle(color: RGB, x: number, y: number, radius: number, alpha = 1): void {
    this.shapes().fillStyle(hex(color), alpha * this.alpha).fillCircle(Math.round(x), Math.round(y), radius);
  }

  /** A circle's outline, `width` thick, drawn inside the radius. */
  ring(color: RGB, x: number, y: number, radius: number, width: number): void {
    if (radius <= width / 2) return;
    this.shapes().lineStyle(width, hex(color), this.alpha).strokeCircle(Math.round(x), Math.round(y), radius - width / 2);
  }

  /** Solid triangle pointing left (-1), right (1), up (-2) or down (2). */
  arrow(color: RGB, x: number, y: number, direction: -2 | -1 | 1 | 2, size = 6): void {
    const g = this.shapes().fillStyle(hex(color), this.alpha);
    if (direction === -1 || direction === 1) {
      g.fillTriangle(x + direction * size, y, x - direction * size, y - size, x - direction * size, y + size);
    } else {
      const d = direction > 0 ? 1 : -1;
      g.fillTriangle(x, y + d * size, x - size, y - d * size, x + size, y - d * size);
    }
  }

  /** Translucent dark box with an optional border. */
  panel(r: Rect, alpha = 175, border: RGB | null = WHITE): void {
    this.fillRect(PANEL, r.x, r.y, r.w, r.h, alpha / 255);
    if (border) this.strokeRect(border, r, 2);
  }

  /** Darken the whole screen (used behind overlays). */
  dim(alpha: number): void {
    this.fillRect(PANEL, 0, 0, WIDTH, HEIGHT, alpha / 255);
  }

  /** Horizontal meter: frac 0..1 of the rectangle filled with a colour. */
  bar(r: Rect, frac: number, color: RGB): void {
    this.fillRect([40, 40, 55], r.x, r.y, r.w, r.h);
    if (frac > 0) this.fillRect(color, r.x, r.y, Math.round(r.w * Math.min(1, frac)), r.h);
    this.strokeRect(WHITE, r, 1);
  }
}
