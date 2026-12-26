/** Pictures drawn by the code: the POWER 5 plane, coins, the moving parts of the flying
 *  bosses, and the shots. Each frame is made once, so play only swaps finished pictures. */
import { type Bay, type FlyerKey, POD_OFFSET } from './config';
import { type Tex, blank, tex } from './gfx';

const TAU = Math.PI * 2;

/** POWER 5 has its own airframe. Each row runs from the spine to the right tip. */
export function evolvedFighter(): Tex {
  const palette: Record<string, string> = {
    '#': '#10121f', n: '#17204d', b: '#2546bb', l: '#729bff',
    s: '#909ab7', w: '#f3f6ff', r: '#d62e42', g: '#ffc338',
    t: '#0291dc', c: '#6df5ff',
  };
  const rows = [
    '#',
    'g#',
    'wg#',
    'wg#........#',
    'wwg#.......g#',
    'wws#......#w#',
    '##ws#.....#r#',
    'cb#w#..#..#r#',
    'lc#wg##g#.#ws#',
    'lc#wg#ss##swg#',
    'ctb#gswwgswws#',
    'ctb#gswwwwrrs##',
    'btb#g#ggsrrwwg#',
    'bb#w#lbb#swwwsg#',
    'n#wg#lbbs#ssssg#',
    '#wwg#lbbs#nnnnn#',
    'wwsg#bnnn#..###',
    'wsgs#gggg#####',
    'wsgs#lbbb#swgs#',
    'wsgs#llbb#wwrrs#',
    'wwss#lbbn#wrrws#',
    'ws#g#bbbn#rrwws#',
    'ws#g#bbbn#wwss##',
    'ss#n#gggg#ss##',
    'gg#n#ssss###',
    '##..#nnnn#',
    '....#tctb#',
    '.....####',
  ];
  const { canvas, ctx } = blank(64, rows.length * 2);
  rows.forEach((row, y) => {
    [...row].forEach((pixel, x) => {
      if (pixel === '.') return;
      ctx.fillStyle = palette[pixel];
      ctx.fillRect(32 + x * 2, y * 2, 2, 2);
      ctx.fillRect(30 - x * 2, y * 2, 2, 2);
      if ('#ctn'.includes(pixel) || (x < 3 && y < 16)) return;
      // One-pixel highlights and shadows at panel boundaries.
      for (const left of [32 + x * 2, 30 - x * 2]) {
        if (rows[y - 1]?.[x] !== pixel) {
          ctx.fillStyle = pixel === 'b' ? '#5375eb' : pixel === 'g' ? '#fff39d' : palette[pixel];
          ctx.fillRect(left, y * 2, 2, 1);
        }
        if (rows[y + 1]?.[x] !== pixel) {
          ctx.fillStyle = pixel === 'g' ? '#b47212' : pixel === 'w' ? '#c7cfe2' :
            pixel === 'r' ? '#901332' : pixel === 's' ? '#505675' : '#1b328c';
          ctx.fillRect(left, y * 2 + 1, 2, 1);
        }
      }
    });
  });
  return tex(canvas);
}

// Keep the original pickup footprint while the coin turns edge-on.
export function coinFrames(): Tex[] {
  return [8, 7, 5, 2, 1, 3, 6, 8].map((radius, i) => {
    const { canvas, ctx } = blank(20, 32);
    const oval = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, 0, 0, TAU);
      ctx.fill();
    };
    oval(10, 16, radius + 2, 11, '#401d0c');
    oval(10, 16, radius + 1, 10, '#bb580b');
    const x = i < 4 ? 9 : 11;
    oval(x, 15, radius, 9, '#ffdf49');
    if (radius >= 5) {                // a star, while the face can be seen
      oval(x, 15, radius - 1, 7, '#ed8d12');
      ctx.fillStyle = '#fff4a8';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const angle = k * TAU / 10, r = k % 2 ? 0.38 : 0.83;
        ctx.lineTo(x + Math.sin(angle) * r * (radius - 1), 15 - Math.cos(angle) * r * 7);
      }
      ctx.fill();
    }
    ctx.fillStyle = '#fffbe2';
    ctx.fillRect(x - Math.round(radius / 2), 8, 2, 3);
    return tex(canvas);
  });
}

// The two original propeller pods are part of the hull. One texture gives
// the entire assembly a single collision mask, movement path and health pool.
export function dreadnoughtFrame(hull: Tex, pod: Tex): Tex {
  const width = 2 * POD_OFFSET + pod.w;
  const { canvas, ctx } = blank(width, hull.h);
  const cx = width / 2, cy = Math.floor(hull.h / 2);
  for (const dy of [-15, 4]) {
    ctx.fillStyle = '#14151a';
    ctx.fillRect(cx - POD_OFFSET, cy + dy, 2 * POD_OFFSET, 10);
    ctx.fillStyle = '#767277';
    ctx.fillRect(cx - POD_OFFSET, cy + dy + 2, 2 * POD_OFFSET, 5);
    ctx.fillStyle = '#b79e75';
    ctx.fillRect(cx - POD_OFFSET, cy + dy + 2, 2 * POD_OFFSET, 1);
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + side * POD_OFFSET, cy);
    ctx.scale(side, 1);
    ctx.drawImage(pod.canvas, -pod.w / 2, -Math.floor(pod.h / 2));
    ctx.restore();
  }
  ctx.drawImage(hull.canvas, cx - hull.w / 2, 0);
  return tex(canvas);
}

// ------------------------------------------------------------ flying bosses ---

const FRAMES = 8;

/** One frame of a boss's loop: where to draw, and how far round the loop it is. */
interface Frame {
  c: CanvasRenderingContext2D;
  index: number;        // 0 to 7
  phase: number;        // the same as an angle, 0 to a full turn
  pulse: number;        // swells from 0 to 1 and back
}

function rect(c: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number): void {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

function disk(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

function glow({ c, pulse }: Frame, x: number, y: number, size: number, color: string): void {
  const r = size * (0.65 + pulse * 0.45);
  const gradient = c.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, '#fffde8');
  gradient.addColorStop(0.3, color);
  gradient.addColorStop(1, color + '00');
  c.fillStyle = gradient;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

/** An engine intake, its six blades turning clockwise (1) or anticlockwise (-1). */
function turbine(frame: Frame, x: number, y: number, r: number, direction: number): void {
  const { c, phase } = frame;
  c.save();
  c.translate(x, y);
  disk(c, 0, 0, r, '#10121e');
  c.rotate(direction * phase / 6);
  for (let k = 0; k < 6; k++) {
    c.rotate(TAU / 6);
    c.fillStyle = k % 2 ? '#8292aa' : '#405575';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(r - 1, 0);
    c.lineTo(r * 0.66, r * 0.51);
    c.fill();
  }
  disk(c, 0, 0, r * 0.35, '#101622');
  glow(frame, 0, 0, r * 0.5, '#7eefff');
  c.restore();
}

/** Two great rotors, seen from the front and above. */
function rotor(frame: Frame): void {
  const { c, phase } = frame;
  for (const [x, direction] of [[85, 1], [306, -1]]) {
    c.save();
    c.translate(x, 62);
    // Bearing, shroud and separately rotating blades over the fixed supports.
    c.scale(1, 0.67);
    disk(c, 0, 0, 94, '#221919');
    disk(c, 0, 0, 91, '#b99460');
    disk(c, 0, 0, 87, '#59412b');
    disk(c, 0, 0, 83, '#13151b');
    for (let k = 0; k < 32; k++) {
      c.rotate(TAU / 32);
      rect(c, k % 2 ? '#323137' : '#4a4646', 28, -3, 53, 6);
      if (k % 2 === 0) disk(c, 89, 0, 2, '#382d26');
    }
    disk(c, 0, 0, 52, '#181820');
    disk(c, 0, 0, 48, '#3b3636');
    disk(c, 0, 0, 44, '#1c1c22');
    for (let k = 0; k < 8; k++) {
      c.rotate(TAU / 8);
      rect(c, '#92633b', 26, -4, 15, 8);
      rect(c, '#fcb454', 30, -2, 9, 4);
    }
    c.rotate(direction * phase / 4);
    for (let blade = 0; blade < 4; blade++) {
      c.rotate(Math.PI / 2);
      rect(c, '#0f1016', 8, -13, 77, 26);
      rect(c, '#5a606b', 8, -10, 75, 20);
      rect(c, '#989ba0', 10, -9, 62, 4);
      rect(c, '#33343d', 10, 4, 62, 5);
      rect(c, '#ffc458', 73, -10, 10, 20);
    }
    disk(c, 0, 0, 18, '#24222a');
    disk(c, 0, 0, 12, '#908474');
    disk(c, 0, 0, 6, '#493c30');
    c.restore();
  }
  glow(frame, 196, 139, 27, '#ff6817');
}

/** Light running out along both wings. */
function manta(frame: Frame): void {
  for (const side of [-1, 1]) {
    for (let j = 0; j < 8; j++) {
      const behind = (frame.index - j + 8) % 8;       // steps since the light passed this lamp
      glow(frame, 206 + side * (56 + j * 16), 123 - j * 6, behind === 0 ? 21 : behind === 1 ? 13 : 5, '#35fffa');
    }
    turbine(frame, 206 + side * 24, 78, 10, side);
  }
}

/** Moving shutters reveal the central eye. */
function eclipse(frame: Frame): void {
  const { c, pulse } = frame;
  c.save();
  c.translate(203, 159);
  c.scale(0.48, 1);
  disk(c, 0, 0, 37, '#f49125');
  disk(c, 0, 0, 30, '#ffec62');
  c.save();
  c.scale(0.28 + pulse * 0.32, 1);
  disk(c, 0, 0, 28, '#290d3e');
  c.restore();
  glow(frame, 0, -6, 12, '#ff71ab');
  c.restore();
  for (const side of [-1, 1]) glow(frame, 200 + side * (140 + 16 * pulse), 110 + 25 * pulse, 25, '#ff5dbb');
}

/** Four engines. */
function blizzard(frame: Frame): void {
  for (const [x, y] of [[95, 205], [150, 212], [268, 212], [320, 205]]) turbine(frame, x, y, 15, x < 207 ? 1 : -1);
}

/** Flames in both grates, and a glowing heart. */
function furnace(frame: Frame): void {
  for (const x of [125, 298]) {
    for (let k = 0; k < 4; k++) {
      const height = 5 + Math.round(10 * (1 + Math.cos(frame.phase + 1.5 * k)));
      rect(frame.c, '#ff6417', x - 13 + 7 * k, 184 - height, 5, height);
      rect(frame.c, '#fff487', x - 13 + 7 * k, 184 - height, 5, 4);
    }
  }
  glow(frame, 212, 114, 47, '#ff9e1b');
}

/** Articulated gold feathers open out in a travelling wave. */
function phoenix(frame: Frame): void {
  const { c, phase } = frame;
  for (const side of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      c.save();
      c.translate(215 + side * (89 + k * 19), 158 - k * 16);
      c.scale(side, 1);
      c.rotate(-0.42 + 0.22 * Math.sin(phase - 0.7 * k));
      c.fillStyle = '#6d3616';
      c.strokeStyle = '#2d1620';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(44, -6);
      c.lineTo(28, 7);
      c.lineTo(0, 9);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#ffc34b';
      c.beginPath();
      c.moveTo(1, 1);
      c.lineTo(41, -5);
      c.lineTo(14, 5);
      c.fill();
      c.restore();
    }
    glow(frame, 217 + side * 97, 167, 15, '#ff3224');
  }
  glow(frame, 218, 144 + 20 * Math.sin(phase), 26, '#ff2b27');
}

const MOVING_PARTS: Record<FlyerKey, (frame: Frame) => void> = { rotor, manta, eclipse, blizzard, furnace, phoenix };

/** A flying boss's loop: its still picture with the moving parts drawn on top. */
export function bossFrames(key: FlyerKey, base: Tex): Tex[] {
  return Array.from({ length: FRAMES }, (_, index) => {
    const { canvas, ctx } = blank(base.w, base.h);
    ctx.drawImage(base.canvas, 0, 0);
    const phase = TAU * index / FRAMES;
    MOVING_PARTS[key]({ c: ctx, index, phase, pulse: (1 - Math.cos(phase)) / 2 });
    return tex(canvas);
  });
}

// --------------------------------------------------------------- boss bays ---

const DOOR_STEPS = 12;

/** One of a boss's bays, from shut to wide open. The doors are the wing itself: two pieces cut
 *  out of the boss's picture that slide apart, so a shut bay is only a seam in the paint.
 *  `side`: -1 is the left wing. `cargo` waits inside in the dark. */
function bayFrames(hull: Tex, bay: Bay, side: number, cargo: Tex | null): Tex[] {
  const { w, h } = bay, half = w / 2;
  const left = Math.floor(hull.w / 2) + side * bay.x - half, top = Math.floor(hull.h / 2) + bay.y - h / 2;
  const inset = (y: number): number => Math.max(0, 5 - Math.min(y, h - 1 - y));       // the cut corners
  return Array.from({ length: DOOR_STEPS + 1 }, (_, step) => {
    const { canvas, ctx } = blank(w, h);
    const slid = Math.round(half * step / DOOR_STEPS);        // how far each door has moved
    if (slid) {
      for (let y = 0; y < h; y++) rect(ctx, y < 7 ? '#04050a' : '#10131f', inset(y), y, w - 2 * inset(y), 1);
      for (let y = 10; y < h - 4; y += 8) rect(ctx, '#1d2233', 3, y, w - 6, 1);           // ribs
      if (cargo) {
        ctx.drawImage(cargo.canvas, Math.floor((w - cargo.w) / 2), Math.floor((h - cargo.h) / 2));
        ctx.globalCompositeOperation = 'source-atop';
        rect(ctx, 'rgba(4,6,14,0.45)', 0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      for (let y = 0; y < h; y++) {                           // the doors, line by line
        const from = inset(y), wide = half - slid - from;
        if (wide <= 0) continue;
        ctx.drawImage(hull.canvas, left + from + slid, top + y, wide, 1, from, y, wide, 1);
        ctx.drawImage(hull.canvas, left + half, top + y, wide, 1, half + slid, y, wide, 1);
      }
    }
    // Dark edges where the doors meet, and the frame round the bay.
    if (slid < half) {
      rect(ctx, '#0c0e18', half - slid - 1, 1, 1, h - 2);
      rect(ctx, slid ? '#0c0e18' : 'rgba(255,255,255,0.3)', half + slid, 1, 1, h - 2);
    }
    for (let y = 0; y < h; y++) {
      const from = inset(y), wide = y === 0 || y === h - 1 ? w - 2 * from : 1;
      rect(ctx, '#0c0e18', from, y, wide, 1);
      rect(ctx, '#0c0e18', w - from - wide, y, wide, 1);
    }
    ctx.globalCompositeOperation = 'destination-in';          // nothing sticks out past the wing
    ctx.drawImage(hull.canvas, left, top, w, h, 0, 0, w, h);
    return tex(canvas);
  });
}

export interface BayPictures { loaded: Tex[]; empty: Tex[]; }

/** Both bays of a boss, left then right, with a drone or Dart inside and without. */
export function bayPictures(hull: Tex, bay: Bay, cargo: Tex): BayPictures[] {
  return [-1, 1].map((side) => ({ loaded: bayFrames(hull, bay, side, cargo), empty: bayFrames(hull, bay, side, null) }));
}

// -------------------------------------------------------------------- shots ---

/** Flat shapes laid on top of each other, each a list of x, y, x, y... The first is outlined. */
function layered(w: number, h: number, ...layers: [color: string, points: number[]][]): Tex {
  const { canvas, ctx } = blank(w, h);
  layers.forEach(([color, points], i) => {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let j = 2; j < points.length; j += 2) ctx.lineTo(points[j], points[j + 1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (i > 0) return;
    ctx.strokeStyle = '#241135';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
  return tex(canvas);
}

// Pixel art is drawn at game resolution. Friendly shots point up, hazards right.
export function projectiles() {
  return {
    lance: layered(10, 31,
      ['#18dcff', [5, 1, 9, 13, 6, 30, 4, 30, 1, 13]],
      ['#ffffff', [5, 4, 7, 13, 5, 25, 3, 13]]),
    wave: layered(14, 17,
      ['#a26cff', [7, 1, 13, 9, 10, 16, 7, 12, 4, 16, 1, 9]],
      ['#f7f2ff', [7, 4, 10, 10, 7, 8, 4, 10]]),
    burst: layered(17, 18,
      ['#ff8d19', [8, 1, 16, 8, 13, 16, 4, 16, 1, 8]],
      ['#fff685', [8, 3, 14, 9, 8, 15, 3, 9]],
      ['#ffffff', [8, 5, 11, 9, 8, 12, 6, 9]]),
    shard: layered(22, 12,
      ['#e42877', [1, 6, 10, 1, 21, 6, 10, 11]],
      ['#fff8b7', [5, 6, 10, 3, 18, 6, 10, 9]]),
    blade: layered(15, 25,
      ['#ff2666', [1, 1, 10, 5, 14, 12, 10, 20, 1, 24, 7, 12]],
      ['#fff2bf', [5, 5, 12, 12, 5, 20, 9, 12]]),
    ember: layered(18, 18,
      ['#ff3542', [1, 4, 9, 1, 17, 5, 17, 13, 9, 17, 1, 13]],
      ['#ffb13a', [3, 6, 9, 3, 15, 6, 15, 12, 9, 15, 3, 12]],
      ['#ffffff', [6, 7, 12, 7, 12, 11, 6, 11]]),
  };
}
