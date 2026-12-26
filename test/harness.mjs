/** Runs the game's own code in Node, without a browser: Vite loads the TypeScript, the
 *  canvas does nothing, every picture is a solid box and the dice are seeded, so a run
 *  always plays out the same way. Used by game.test.mjs and replay.mjs. */
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// ------------------------------------------------- what a browser would have ---

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};
globalThis.window = globalThis;
globalThis.location = { pathname: '/', origin: 'http://test' };

const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) });     // all solid white
const context = new Proxy({ createImageData: pixels, getImageData: (_x, _y, w, h) => pixels(w, h) }, {
  get: (known, name) => known[name] ?? (() => {}),
  set: () => true,
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };

/** What the game told the page around it, and the sounds it played, are passed to this. */
let listen = () => {};
export const listenTo = (heard) => { listen = heard; };
globalThis.parent = { postMessage: (message) => listen(message) };

// ------------------------------------------------------------- the game's code ---

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  logLevel: 'error',
  define: { __BUILD__: '"test"' },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
export const load = (file) => vite.ssrLoadModule(`/src/${file}.ts`);
export const close = () => vite.close();

/** Make Math.random repeatable. Returns a function that tells how far it has got. */
export function seed(n) {
  let a = n >>> 0;
  Math.random = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => a;
}

// ------------------------------------------------------------------- pictures ---

const { IMG, POWER_KINDS, initSounds } = await load('assets');
const C = await load('config');
const { Rect, blank, tex } = await load('gfx');

const box = (w, h) => tex(blank(w, h).canvas);
const boxes = (count, w, h) => Array.from({ length: count }, () => box(w, h));
const each = (keys, make) => Object.fromEntries(keys.map((key) => [key, make(key)]));
const { hull_w, hull_h } = C.LEVIATHAN;

// About as big as the real ones.
Object.assign(IMG, {
  backgrounds: C.STAGES.map(() => box(C.WIDTH, 1400)),
  player: box(50, 46),
  flight: [50, 52, 54, 56, 64].map((w) => ({ level: box(w, 56), left: boxes(4, w, 56), right: boxes(4, w, 56) })),
  fighter: box(56, 48),
  ace: box(56, 48),
  drone: boxes(2, 32, 49),
  drone_lit: boxes(2, 34, 51),
  drone_rise: [15, 20, 25, 30].map((w) => box(w, w * 1.5)),
  gunship: boxes(4, 58, 118),
  patrol: each(Object.keys(C.PATROLS), (key) => boxes(2, C.PATROLS[key].small ? 60 : 88, 100)),
  flagship: { carrier: box(130, 68), warlord: box(130, 62) },
  boss: each(Object.keys(C.BOSSES), (key) => ({ leviathan: boxes(4, 96, 96), rampart: boxes(4, 64, 64) }[key] ?? boxes(8, 410, 230))),
  bays: each(Object.keys(C.BAYS), () => [0, 1].map(() => ({ loaded: boxes(13, 40, 50), empty: boxes(13, 40, 50) }))),
  leviathan: {
    hull: box(hull_w, hull_h),
    gun: each(['turret', 'dome', 'silo', 'silo_open', 'hangar', 'hangar_open', 'beam', 'beam_hot', 'wreck'], () => box(64, 64)),
    ruin: box(112, 112),
    icon: box(40, 50),
  },
  rampart: {
    hull: box(C.RAMPART.hull_w, C.RAMPART.hull_h),
    port: box(24, 18),
    gun: each(['turret', 'launcher', 'launcher_open', 'wreck'], () => box(64, 64)),
    halves: boxes(2, 245, 170),
    icon: box(410, 170),
  },
  shot: box(8, 32),
  rounds: each(['lance', 'wave', 'burst', 'shard', 'blade', 'ember'], () => box(14, 20)),
  orb: box(20, 20),
  fireball: { right: boxes(4, 16, 16), left: boxes(4, 16, 16) },
  bullet_hit: boxes(3, 30, 25),
  rocket: box(27, 12),
  missile: box(27, 12),
  explosion: boxes(16, 112, 112),
  blast_s: boxes(13, 40, 40),
  blast_l: boxes(13, 110, 110),
  blast_xl: boxes(13, 220, 220),
  shield: box(72, 64),
  ring: boxes(6, 20, 32),
  coin: boxes(8, 20, 32),
  powerup: each(POWER_KINDS, () => box(28, 28)),
  powerup_small: each(POWER_KINDS, () => box(18, 18)),
  bomb_empty: box(18, 18),
});
initSounds({ sound: { locked: false, play: (name) => listen(name) }, cache: { audio: null } }, 0.5);

// ----------------------------------------------------------- playing the game ---

/** Just enough of App for a GameScreen. */
export const fakeApp = () => ({
  screens: [],
  keys: new Set(),
  now: 0,
  scores: [],
  settings: { screen_shake: true, unlocked_stage: 1 },
  playMusic: (track) => listen(`music ${track}`),
  save() {},
  push(screen) { this.screens.push(screen); },
  reset(screen) { this.screens = [screen]; },
  get top() { return this.screens.at(-1); },
});

/** A Painter that passes on what it is told to draw instead of drawing it. */
export function fakePainter(drawn) {
  const names = new Map();        // pictures are numbered in the order they first appear
  const plain = (value) => {
    if (!value?.canvas) return value;
    if (!names.has(value)) names.set(value, `picture ${names.size}`);
    return names.get(value);
  };
  return new Proxy({ alpha: 1 }, {
    get: (painter, name) => (name === 'alpha' ? painter.alpha : (...args) => {
      drawn([name, painter.alpha, ...args.map(plain)]);
      if (name === 'text') return new Rect(args[3], args[4], args[0].length * args[1], args[1]);
    }),
  });
}

/** Clear the screen and jump to `wave`. */
export function jumpTo(game, wave) {
  Object.assign(game, { wave: wave - 1, plan: [], enemies: [], shots: [], boss: null, breakTimer: 0.01 });
}

/** One frame of a simple pilot: it flies under the lowest enemy, boosts now and then and
 *  bombs every ten seconds. `immortal`: its health is topped up. */
export function fly(game, frame, immortal = true) {
  const { keys } = game.app;
  const targets = game.enemies.filter((e) => e.alive && !e.invulnerable && e.pos.y > 0);
  const target = targets.reduce((low, e) => (!low || e.pos.y > low.pos.y ? e : low), null);
  const offset = (target?.pos.x ?? C.WIDTH / 2) - game.player.pos.x;
  keys.clear();
  if (Math.abs(offset) > 8) keys.add(offset < 0 ? 'KeyA' : 'KeyD');
  if (frame % 240 < 30) keys.add(frame % 480 < 240 ? 'KeyW' : 'KeyS');
  if (frame % 400 < 60) keys.add('ShiftLeft');
  if (immortal) game.player.health = C.PLAYER_HEALTH;
  if (frame % 600 === 599) game.handleEvent({ type: 'key', code: 'KeyX', char: 'x' });
  game.app.now += 1000 / 60;
  game.update(1 / 60);
}
