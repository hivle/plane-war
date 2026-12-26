/** Picture helpers: every image the game draws is prepared once, at the exact size it
 *  appears on screen, as a small canvas ("Tex"). Scaling is nearest-neighbour so pixel
 *  art stays crisp, and each Tex can give a pixel-perfect collision mask. */
import type Phaser from 'phaser';
import type { RGB } from './config';

// ------------------------------------------------------------------ maths ---

export class Vec {
  constructor(public x = 0, public y = 0) {}
  clone(): Vec { return new Vec(this.x, this.y); }
  set(x: number, y: number): this { this.x = x; this.y = y; return this; }
  plus(dx: number, dy: number): Vec { return new Vec(this.x + dx, this.y + dy); }
  minus(o: Vec): Vec { return new Vec(this.x - o.x, this.y - o.y); }
  times(k: number): Vec { return new Vec(this.x * k, this.y * k); }
  length(): number { return Math.hypot(this.x, this.y); }
  lengthSq(): number { return this.x * this.x + this.y * this.y; }
  distSq(o: Vec): number { const dx = this.x - o.x, dy = this.y - o.y; return dx * dx + dy * dy; }
  /** Same direction, length 1 (a zero vector stays zero). */
  unit(): Vec { const l = this.length(); return l > 0 ? new Vec(this.x / l, this.y / l) : new Vec(0, 0); }
  /** Direction in degrees: 0 = right, 90 = down (screen y points down). */
  angle(): number { return Math.atan2(this.y, this.x) * 180 / Math.PI; }
  /** Turn in place by `deg` degrees (positive = clockwise on screen). */
  rotate(deg: number): this {
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return this.set(this.x * c - this.y * s, this.x * s + this.y * c);
  }
  /** A vector of the given length pointing along `deg` degrees. */
  static polar(length: number, deg: number): Vec { return new Vec(length, 0).rotate(deg); }
}

export class Rect {
  constructor(public x = 0, public y = 0, public w = 0, public h = 0) {}
  get left(): number { return this.x; }
  get top(): number { return this.y; }
  get right(): number { return this.x + this.w; }
  get bottom(): number { return this.y + this.h; }
  get centerx(): number { return this.x + Math.floor(this.w / 2); }
  get centery(): number { return this.y + Math.floor(this.h / 2); }
  /** Move so the centre sits on (cx, cy), whole pixels. */
  setCenter(cx: number, cy: number): this {
    this.x = Math.round(cx) - Math.floor(this.w / 2);
    this.y = Math.round(cy) - Math.floor(this.h / 2);
    return this;
  }
  static centered(cx: number, cy: number, w: number, h: number): Rect { return new Rect(0, 0, w, h).setCenter(cx, cy); }
  overlaps(o: Rect): boolean {
    return this.x < o.x + o.w && o.x < this.x + this.w && this.y < o.y + o.h && o.y < this.y + this.h;
  }
  contains(px: number, py: number): boolean {
    return px >= this.x && px < this.x + this.w && py >= this.y && py < this.y + this.h;
  }
  /** A copy grown by dw, dh in total, around the same centre. */
  inflate(dw: number, dh: number): Rect { return new Rect(this.x - dw / 2, this.y - dh / 2, this.w + dw, this.h + dh); }
}

export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
export const randInt = (lo: number, hi: number): number => lo + Math.floor(Math.random() * (hi - lo + 1));
/** Round to the nearest whole number; exact halves go to the even neighbour (10.5 -> 10,
 *  11.5 -> 12), so scores and enemy health match the original game to the point. */
export function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const diff = v - f;
  if (diff < 0.5) return f;
  if (diff > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const css = (c: RGB): string => `rgb(${c[0]},${c[1]},${c[2]})`;
export const hex = (c: RGB): number => (c[0] << 16) | (c[1] << 8) | c[2];

// ------------------------------------------------------------------ masks ---

/** Which pixels of a picture are solid, for pixel-perfect collisions. */
export class Mask {
  constructor(readonly w: number, readonly h: number, readonly bits: Uint8Array) {}

  /** True if any solid pixel of `o` (its top-left at dx, dy from ours) lands on one of ours. */
  overlaps(o: Mask, dx: number, dy: number): boolean {
    const x0 = Math.max(0, dx), x1 = Math.min(this.w, dx + o.w);
    const y0 = Math.max(0, dy), y1 = Math.min(this.h, dy + o.h);
    for (let y = y0; y < y1; y++) {
      const a = y * this.w, b = (y - dy) * o.w - dx;
      for (let x = x0; x < x1; x++) {
        if (this.bits[a + x] && o.bits[b + x]) return true;
      }
    }
    return false;
  }
}

// --------------------------------------------------------------- textures ---

export interface Tex {
  key: string;                    // name of the texture inside Phaser
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
  onGpu?: boolean;                // handed to Phaser yet? (see textureKey)
  masks?: Map<number, Mask>;      // by opacity threshold
  flash?: Tex;                    // hit-flash copy, made the first time it is needed
  bossFlash?: Tex;
  shadow?: Tex;
  rotations?: Map<number, Tex>;
}

let manager: Phaser.Textures.TextureManager | null = null;
let serial = 0;

/** Give the helpers Phaser's texture store, so new pictures can be drawn by sprites. */
export function useTextures(textures: Phaser.Textures.TextureManager): void {
  manager = textures;
}

export function blank(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

/** Wrap a finished canvas as a picture. */
export function tex(canvas: HTMLCanvasElement): Tex {
  return { key: `t${serial++}`, w: canvas.width, h: canvas.height, canvas };
}

/** The picture's name inside Phaser. It is handed over the first time it is drawn, so
 *  the steps on the way to a finished picture never take up graphics memory. */
export function textureKey(t: Tex): string {
  if (!t.onGpu) {
    manager!.addCanvas(t.key, t.canvas);
    t.onGpu = true;
  }
  return t.key;
}

type Source = HTMLImageElement | HTMLCanvasElement;
const sizeOf = (s: Source): [number, number] =>
  s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height];

/** A loaded picture file, unchanged. */
export function fromImage(img: Source): Tex {
  const [w, h] = sizeOf(img);
  const { canvas, ctx } = blank(w, h);
  ctx.drawImage(img, 0, 0);
  return tex(canvas);
}

/** A rectangle cut out of a picture. */
export function sub(src: Tex, x: number, y: number, w: number, h: number): Tex {
  const { canvas, ctx } = blank(w, h);
  ctx.drawImage(src.canvas, x, y, w, h, 0, 0, w, h);
  return tex(canvas);
}

const pixels = (t: Tex): ImageData => t.canvas.getContext('2d')!.getImageData(0, 0, t.w, t.h);

/** Which source pixel each output pixel copies when a row of `s` pixels is stretched
 *  to `d` pixels. This is the stepping rule of pygame, which the original Python version
 *  was built on, so scaled sprites (and their hitboxes) are pixel-for-pixel the same as in it. */
function stretchMap(s: number, d: number): Int32Array {
  const map = new Int32Array(d);
  let src = 0, err = 2 * s - 2 * d;
  for (let i = 0; i < d; i++) {
    map[i] = Math.min(src, s - 1);
    while (err >= 0) {
      src++;
      err -= 2 * d;
    }
    err += 2 * s;
  }
  return map;
}

/** Nearest-neighbour scale: keeps pixel art crisp. Sizes are cut down to whole pixels. */
export function scale(src: Tex, w: number, h: number): Tex {
  w = Math.max(1, Math.trunc(w));
  h = Math.max(1, Math.trunc(h));
  const { canvas, ctx } = blank(w, h);
  if (w === src.w && h === src.h) {
    ctx.drawImage(src.canvas, 0, 0);
    return tex(canvas);
  }
  const from = new Uint32Array(pixels(src).data.buffer);
  const out = ctx.createImageData(w, h);
  const to = new Uint32Array(out.data.buffer);
  const xs = stretchMap(src.w, w), ys = stretchMap(src.h, h);
  for (let y = 0; y < h; y++) {
    const row = ys[y] * src.w;
    for (let x = 0; x < w; x++) to[y * w + x] = from[row + xs[x]];
  }
  ctx.putImageData(out, 0, 0);
  return tex(canvas);
}

/** Scale to a width, keeping the aspect ratio. */
export function fitWidth(src: Tex, width: number): Tex {
  return scale(src, width, Math.round(src.h * width / src.w));
}

/** Scale to fit inside a box, keeping the aspect ratio. */
export function fitBox(src: Tex, boxW: number, boxH: number): Tex {
  const k = Math.min(boxW / src.w, boxH / src.h);
  return scale(src, Math.max(1, Math.round(src.w * k)), Math.max(1, Math.round(src.h * k)));
}

/** Scale to fill an area keeping the aspect ratio; a wider picture is cropped centrally. */
export function cover(src: Tex, w: number, h: number): Tex {
  const k = Math.max(w / src.w, h / src.h);
  let out = scale(src, Math.max(w, Math.round(src.w * k)), Math.max(h, Math.round(src.h * k)));
  if (out.w > w) out = sub(out, Math.floor((out.w - w) / 2), 0, w, out.h);
  return out;
}

/** Centre a picture on a transparent canvas so every animation frame is the same size. */
export function pad(src: Tex, w: number, h: number): Tex {
  const { canvas, ctx } = blank(w, h);
  ctx.drawImage(src.canvas, Math.floor(w / 2) - Math.floor(src.w / 2), Math.floor(h / 2) - Math.floor(src.h / 2));
  return tex(canvas);
}

/** The picture stacked on an upside-down copy, so it scrolls with no visible seam. */
export function mirroredStrip(src: Tex): Tex {
  const { canvas, ctx } = blank(src.w, src.h * 2);
  ctx.drawImage(src.canvas, 0, 0);
  ctx.translate(0, src.h * 2);
  ctx.scale(1, -1);
  ctx.drawImage(src.canvas, 0, 0);
  return tex(canvas);
}

function mapPixels(src: Tex, change: (d: Uint8ClampedArray, i: number) => void): Tex {
  const { canvas, ctx } = blank(src.w, src.h);
  const data = pixels(src);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) change(d, i);
  ctx.putImageData(data, 0, 0);
  return tex(canvas);
}

/** Copy with every visible pixel recoloured (hit flashes, outlines). */
export function tint(src: Tex, color: RGB): Tex {
  return mapPixels(src, (d, i) => { d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; });
}

/** Copy with a colour added to every pixel (the red Ace, blue missiles, a boss's hit flash). */
export function addColor(src: Tex, color: RGB): Tex {
  return mapPixels(src, (d, i) => { d[i] += color[0]; d[i + 1] += color[1]; d[i + 2] += color[2]; });
}

/** Copy with a 1-pixel outline so it stays visible on any background. */
export function outlined(src: Tex, color: RGB): Tex {
  const { canvas, ctx } = blank(src.w + 2, src.h + 2);
  const edge = tint(src, color);
  for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) ctx.drawImage(edge.canvas, dx, dy);
  ctx.drawImage(src.canvas, 1, 1);
  return tex(canvas);
}

/** A dark plane with a faint light rim, so it stands out from a dark map. The rim is only
 *  for show: the hit mask is the plane without it. */
export function rimmed(src: Tex): Tex {
  const out = outlined(src, [150, 165, 185]);
  out.masks = new Map([[SOLID, maskOf(pad(src, out.w, out.h))]]);
  return out;
}

/** Turned copy: `degrees` anticlockwise, on a canvas grown to fit, no smoothing.
 *  Quarter turns are exact; other angles use pygame's fixed-point method, so turned
 *  sprites (rockets, angled shots) match the original Python version pixel for pixel. */
export function rotate(src: Tex, degrees: number): Tex {
  const a = ((degrees % 360) + 360) % 360;
  const from = new Uint32Array(pixels(src).data.buffer);
  const sw = src.w, sh = src.h;
  if (a % 90 === 0) {
    const turns = a / 90;
    const w = turns % 2 ? sh : sw, h = turns % 2 ? sw : sh;
    const { canvas, ctx } = blank(w, h);
    const out = ctx.createImageData(w, h);
    const to = new Uint32Array(out.data.buffer);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = turns === 1 ? sw - 1 - y : turns === 2 ? sw - 1 - x : turns === 3 ? y : x;
        const sy = turns === 1 ? x : turns === 2 ? sh - 1 - y : turns === 3 ? sh - 1 - x : y;
        to[y * w + x] = from[sy * sw + sx];
      }
    }
    ctx.putImageData(out, 0, 0);
    return tex(canvas);
  }
  const rad = a * 0.01745329251994329;
  const sin = Math.sin(rad), cos = Math.cos(rad);
  const cx = cos * sw, cy = cos * sh, sx = sin * sw, sy = sin * sh;
  const w = Math.trunc(Math.max(Math.abs(cx + sy), Math.abs(cx - sy), Math.abs(-cx + sy), Math.abs(-cx - sy)));
  const h = Math.trunc(Math.max(Math.abs(sx + cy), Math.abs(sx - cy), Math.abs(-sx + cy), Math.abs(-sx - cy)));
  const { canvas, ctx } = blank(w, h);
  const out = ctx.createImageData(w, h);
  const to = new Uint32Array(out.data.buffer);
  // 16.16 fixed-point walk across the output, sampling the source.
  const midY = Math.trunc(h / 2);
  const xd = (sw - w) * 32768, yd = (sh - h) * 32768;
  const isin = Math.trunc(sin * 65536), icos = Math.trunc(cos * 65536);
  const ax = w * 32768 - Math.trunc(cos * ((w - 1) * 32768));
  const ay = h * 32768 - Math.trunc(sin * ((w - 1) * 32768));
  const xmax = sw * 65536 - 1, ymax = sh * 65536 - 1;
  for (let y = 0; y < h; y++) {
    let dx = ax + isin * (midY - y) + xd;
    let dy = ay - icos * (midY - y) + yd;
    for (let x = 0; x < w; x++) {
      if (dx >= 0 && dy >= 0 && dx <= xmax && dy <= ymax) to[y * w + x] = from[(dy >> 16) * sw + (dx >> 16)];
      dx += icos;
      dy += isin;
    }
  }
  ctx.putImageData(out, 0, 0);
  return tex(canvas);
}

/** Turned copy with the angle rounded to `step` degrees; each angle is made once. */
export function rotated(src: Tex, degrees: number, step = 10): Tex {
  const angle = ((roundHalfEven(degrees / step) * step) % 360 + 360) % 360;
  if (angle === 0) return src;
  src.rotations ??= new Map();
  let out = src.rotations.get(angle);
  if (!out) {
    out = rotate(src, angle);
    src.rotations.set(angle, out);
  }
  return out;
}

/** A picture that points right, turned to point along a velocity (screen y is down). */
export function headingImage(base: Tex, vel: Vec): Tex {
  return rotated(base, -vel.angle());
}

const SOLID = 127;              // a pixel more opaque than this can be hit

/** Collision mask for a picture: the pixels more opaque than `threshold`. Made once. */
export function maskOf(t: Tex, threshold = SOLID): Mask {
  t.masks ??= new Map();
  let m = t.masks.get(threshold);
  if (!m) {
    const d = pixels(t).data;
    const bits = new Uint8Array(t.w * t.h);
    for (let i = 0; i < bits.length; i++) bits[i] = d[i * 4 + 3] > threshold ? 1 : 0;
    m = new Mask(t.w, t.h, bits);
    t.masks.set(threshold, m);
  }
  return m;
}

/** Hit flash: a white silhouette for small enemies; bosses (hit constantly) just
 *  brighten, so they stay recognisable under heavy fire. */
export function flashOf(t: Tex, soft: boolean): Tex {
  if (soft) return (t.bossFlash ??= addColor(t, [90, 90, 90]));
  return (t.flash ??= tint(t, [255, 255, 255]));
}

/** Black silhouette, drawn see-through as the plane's shadow. */
export const shadowOf = (t: Tex): Tex => (t.shadow ??= tint(t, [0, 0, 0]));
