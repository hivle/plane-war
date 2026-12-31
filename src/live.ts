/** Carrying a run over to a new browser tab.
 *
 *  The games site can open this game in a new tab. That tab loads the game from
 *  scratch, so about once a second the run in progress is written to the browser's
 *  localStorage, and a game that starts just after the site left a "resume" note
 *  picks the run up from there, paused.
 *
 *  A snapshot is plain JSON:
 *      {"v": 4, "screen": "menu" | "playing" | "paused" | "gameover",
 *       "run": {difficulty, startStage, autoplay: {on, chosen, time, used}, game: {score, wave, timers...}, plan, banner,
 *               shockwave, player: {...},
 *               enemies / bullets / missiles / shots / rings / powerups / hulks:
 *                   [{type, ...the object's own numbers}]}}
 *  "run" is only there during a run. Explosions, sparks and score pop-ups are not
 *  saved: they are over in a moment. */
import type { App } from './app';
import { IMG, POWER_KINDS, type PowerKind } from './assets';
import { Boss, StageBoss } from './bosses';
import { BAYS, type Difficulty, type FlyerKey, LEVIATHAN, PATROLS, type PatrolKey, WEAPON_PATTERNS } from './config';
import { Ace, Drone, type Enemy, Fighter, Flagship, Gunship, Patrol } from './enemies';
import { Anim, type Entity } from './entity';
import { GameScreen } from './game';
import { Vec, headingImage } from './gfx';
import { Beam, GUN_COUNT, Leviathan, LeviathanPart, SinkingHull } from './leviathan';
import { PowerUp, Ring } from './pickups';
import { RAMPART_GUNS, Rampart, RampartGun, RampartWreck } from './rampart';
import { GameOver } from './screens';
import { Bullet, EnemyShot, Fireball, Missile, PatternShot, Rocket } from './shots';
import { MILESTONE } from './site';
import { ShipGun } from './warship';
import { isSpawnKind } from './waves';

const LIVE_KEY = 'plane-war-live';
const RESUME_KEY = 'resume:';       // + the page's path; the site stores Date.now() there
const RESUME_WINDOW_MS = 60_000;    // a resume note older than this is ignored
const SAVE_EVERY = 1.0;             // seconds between snapshots
const VERSION = 4;                  // a seventh stage: old wave numbers mean other stages

type Data = Record<string, unknown>;
type Fields = Record<string, unknown>;

// The game screen's own numbers. Moving objects are saved separately, see dump().
const GAME_FIELDS = ['score', 'kills', 'coinsCollected', 'lootIndex', 'shotsFired', 'shotsHit', 'multiplier', 'bestMultiplier',
  'multHold', 'ringStep', 'ringStepTimer', 'timeAlive', 'fireTimer', 'missileTimer', 'bombLockout', 'bgY', 'bgIndex',
  'fade', 'wave', 'waveTime', 'breakTimer', 'sinceDrop', 'bossGhost', 'deadTimer'];
const GROUPS = ['enemies', 'bullets', 'missiles', 'shots', 'rings', 'powerups', 'hulks'];

const vec = (v: unknown): Vec => {
  const [x, y] = v as number[];
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('bad position');
  return new Vec(x, y);
};

const isIndex = (v: unknown, count: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < count;

// Each kind of object: its name in a snapshot, its class, and how to make a blank one
// (load() then fills in the saved values). More specific classes come first.
const KINDS: [string, abstract new (...args: never[]) => Entity, (d: Data) => Entity][] = [
  ['Fighter', Fighter, () => new Fighter(0, 1, false)],
  ['Ace', Ace, () => new Ace(1, true)],
  ['Drone', Drone, (d) => new Drone(0, 0, 1, 0, d.lit === true)],
  ['Gunship', Gunship, () => new Gunship(0, 1)],
  ['Patrol', Patrol, (d) => {
    if (!Object.prototype.hasOwnProperty.call(PATROLS, String(d.kind))) throw new Error('bad patrol');
    return new Patrol(d.kind as PatrolKey, 0, 1);
  }],
  ['Flagship', Flagship, (d) => {
    if (d.kind !== 'carrier' && d.kind !== 'warlord') throw new Error('bad flagship');
    return new Flagship(d.kind, 1, d.darts === true);
  }],
  ['StageBoss', StageBoss, (d) => {
    if (!Object.prototype.hasOwnProperty.call(BAYS, String(d.key))) throw new Error('bad boss');
    return new StageBoss(d.key as FlyerKey, 1);
  }],
  ['Leviathan', Leviathan, (d) => {
    if (!isIndex(d.section, LEVIATHAN.sections.length)) throw new Error('bad section');
    return new Leviathan(1);
  }],
  ['LeviathanPart', LeviathanPart, (d) => {
    if (!isIndex(d.index, GUN_COUNT)) throw new Error('bad gun');
    return new LeviathanPart(d.index, 1);
  }],
  ['SinkingHull', SinkingHull, () => new SinkingHull(0, 0)],
  ['Rampart', Rampart, () => new Rampart(1)],
  ['RampartGun', RampartGun, (d) => {
    if (!isIndex(d.index, RAMPART_GUNS)) throw new Error('bad gun');
    return new RampartGun(d.index, 1);
  }],
  ['RampartWreck', RampartWreck, () => new RampartWreck()],
  // a bolt's picture is turned to its flight angle (0 = straight up)
  ['Bullet', Bullet, (d) => {
    const v = vec(d.vel);
    const ammo = d.ammo ?? 'bolt';
    if (ammo !== 'bolt' && ammo !== 'lance' && ammo !== 'wave' && ammo !== 'burst') throw new Error('bad ammo');
    return new Bullet(0, 0, Math.round(Math.atan2(v.x, -v.y) * 180 / Math.PI), ammo);
  }],
  ['Missile', Missile, () => new Missile(0, 0, 1)],
  ['Fireball', Fireball, (d) => new Fireball(new Vec(), new Vec(), 0, d.swirl === -1 ? -1 : 1)],
  ['Rocket', Rocket, (d) => new Rocket(new Vec(), vec(d.vel), 0)],
  ['PatternShot', PatternShot, (d) => {
    if (d.kind !== 'blade' && d.kind !== 'shard' && d.kind !== 'ember') throw new Error('bad shot');
    return new PatternShot(new Vec(), vec(d.vel), d.kind);
  }],
  ['Beam', Beam, () => new Beam(new Vec())],
  ['EnemyShot', EnemyShot, () => new EnemyShot(new Vec(), new Vec(), 0)],
  ['Ring', Ring, (d) => new Ring(new Vec(), false, d.coin === true)],
  ['PowerUp', PowerUp, (d) => {
    if (!POWER_KINDS.includes(d.kind as PowerKind)) throw new Error('bad power-up');
    return new PowerUp(d.kind as PowerKind, new Vec());
  }],
];

const isTable = (v: unknown): v is Record<string, number> =>
  !!v && Object.getPrototypeOf(v) === Object.prototype && Object.values(v as object).every((n) => typeof n === 'number');

// ------------------------------------------------------------------ objects ---

/** An object's plain values: numbers, text, positions, animations and timer tables.
 *  Pictures, masks and links to other objects are left out and rebuilt on loading. */
function dump(obj: object, type: string): Data {
  const out: Data = { type };
  for (const [name, value] of Object.entries(obj)) {
    if (value instanceof Vec) out[name] = [value.x, value.y];
    else if (value instanceof Anim) out[name] = [value.index, value.timer, value.done, value.frameTime];
    else if (value === null || ['boolean', 'number', 'string'].includes(typeof value)) out[name] = value;
    else if (isTable(value)) out[name] = { ...value };
  }
  return out;
}

/** Put saved values back into a freshly made object and fix up its picture. */
function load<T extends Entity>(obj: T, data: Data): T {
  const fields = obj as unknown as Fields;
  for (const [name, value] of Object.entries(data)) {
    if (name === 'type' || !(name in fields)) continue;
    const old = fields[name];
    if (old instanceof Vec) {
      const v = vec(value);
      old.set(v.x, v.y);
    } else if (old instanceof Anim) {
      const [index, timer, done, frameTime] = value as [number, number, boolean, number];
      if (![index, timer, frameTime].every(Number.isFinite) || frameTime <= 0) throw new Error('bad animation');
      old.index = Math.abs(Math.trunc(index)) % old.frames.length;
      old.timer = timer;
      old.done = !!done;
      (old as { frameTime: number }).frameTime = frameTime;
    } else if (isTable(old)) {
      if (isTable(value)) Object.assign(old, value);
    } else if (value === null || old === null || typeof value === typeof old) {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('bad number');
      if (typeof value !== 'object' || value === null) fields[name] = value;
    }
  }
  const anim = (fields.anim ?? fields.spin) as Anim | null | undefined;
  if (anim instanceof Anim) obj.setImage(anim.frames[anim.index]);
  else if (obj instanceof Missile) obj.setImage(headingImage(IMG.missile, obj.vel));
  else if (obj instanceof ShipGun || obj instanceof Gunship) obj.pose();
  else obj.sync();
  return obj;
}

// ----------------------------------------------------------------- snapshot ---

/** Which screen is showing, and the game whose run should be saved with it (if any). */
function screenNow(app: App): { screen: string; game: GameScreen | null } {
  const game = app.screens.find((s): s is GameScreen => s instanceof GameScreen);
  const over = app.screens.find((s): s is GameOver => s instanceof GameOver);
  if (!game) return { screen: 'menu', game: null };
  // Game over with the score already dealt with: nothing left to carry over.
  if (over) return { screen: 'gameover', game: over.enteringName ? game : null };
  return { screen: app.top === game ? 'playing' : 'paused', game };
}

function dumpRun(game: GameScreen): Data {
  const g = game as unknown as Fields;
  const enemies = g.enemies as Enemy[];
  const run: Data = {
    difficulty: game.difficulty,
    startStage: game.startStage,
    autoplay: { on: game.autoplay, chosen: game.startAuto, ...game.auto },
    game: Object.fromEntries(GAME_FIELDS.map((name) => [name, g[name]])),
    plan: g.plan,
    banner: g.banner,
    shockwave: null,
    player: dump(game.player, 'Player'),
  };
  const wave = g.shockwave as { centre: Vec; radius: number; hit: Set<Enemy> } | null;
  if (wave) {     // a bomb's ring that is still spreading
    run.shockwave = [wave.centre.x, wave.centre.y, wave.radius, enemies.flatMap((e, i) => (wave.hit.has(e) ? [i] : []))];
  }
  for (const group of GROUPS) {
    run[group] = (g[group] as Entity[])
      // a bolt that has already hit is only an impact flash by now
      .filter((s) => s.alive && !(s instanceof Bullet && s.exploding))
      .map((s) => dump(s, KINDS.find(([, cls]) => s instanceof cls)![0]));
  }
  return run;
}

/** A new game screen that continues the saved run. Throws if the snapshot is unusable. */
function loadRun(app: App, run: Data): GameScreen {
  const game = new GameScreen(app, run.difficulty as Difficulty, Math.trunc(Number(run.startStage)) || 0);
  const g = game as unknown as Fields;
  const auto = (run.autoplay ?? {}) as Data;            // (a run saved before there was autoplay has none)
  game.startAuto = auto.chosen === true;
  game.auto.used = auto.used === true;
  game.auto.time = Number(auto.time) || 0;
  game.autoplay = auto.on === true;
  const saved = run.game as Fields;
  for (const name of GAME_FIELDS) {
    const value = saved[name];
    if (!(typeof value === 'number' && Number.isFinite(value)) && !(name === 'deadTimer' && value === null)) {
      throw new Error(`bad ${name}`);
    }
    g[name] = value;
  }
  g.milestone = Math.floor((g.score as number) / MILESTONE);     // already announced before the move
  const map = g.bgIndex as number;
  if (!Number.isInteger(map) || map < 0 || map >= IMG.backgrounds.length) throw new Error('bad map');
  // Keep the scroll position inside the map, whatever was saved.
  g.bgY = (g.bgY as number) % IMG.backgrounds[map].h;
  g.plan = (run.plan as [number, string][]).map(([when, kind]) => {
    if (!isSpawnKind(kind)) throw new Error('bad enemy kind');
    return [Number(when), kind];
  });
  const banner = run.banner as { title: string; sub: string; color: number[]; left: number } | null;
  g.banner = banner ? { title: String(banner.title), sub: String(banner.sub), color: banner.color.map(Number), left: Number(banner.left) } : null;
  load(game.player, run.player as Data);
  if (!(game.player.weapon in WEAPON_PATTERNS)) throw new Error('bad weapon level');
  for (const group of GROUPS) {
    g[group] = (run[group] as Data[]).map((data) => {
      const kind = KINDS.find(([name]) => name === data.type);
      if (!kind) throw new Error('unknown object');
      return load(kind[2](data), data);
    });
  }
  const enemies = g.enemies as Enemy[];
  game.boss = (enemies.find((e) => e instanceof Boss) as Boss | undefined) ?? null;
  if (run.shockwave) {
    const [x, y, radius, hit] = run.shockwave as [number, number, number, number[]];
    g.shockwave = { centre: vec([x, y]), radius: Number(radius), hit: new Set(hit.map((i) => enemies[i]).filter(Boolean)) };
  }
  return game;
}

// ---------------------------------------------------------- browser storage ---

let timer = 0;
let lastState = '';

/** Called every frame: writes a snapshot about once a second during play, and once when
 *  the screen changes (so a pause is saved the moment it happens) or autoplay is switched,
 *  which the pause menu can do. Nothing else changes on the other screens, and rewriting
 *  there could replace a run played in another window. */
export function autosave(app: App, dt: number): void {
  try {
    timer -= dt;
    const { screen, game } = screenNow(app);
    const state = `${screen} ${game !== null} ${game?.autoplay}`;
    if (state === lastState && (screen !== 'playing' || timer > 0)) return;
    timer = SAVE_EVERY;
    lastState = state;
    const snap: Data = { v: VERSION, screen };
    if (game) snap.run = dumpRun(game);
    localStorage.setItem(LIVE_KEY, JSON.stringify(snap));
  } catch {
    // storage blocked or full: the game still works
  }
}

/** At startup: if the site has just asked for the game to carry on in this tab,
 *  restore the saved run (paused) and return true. Otherwise, or if anything at all
 *  goes wrong, return false and the game starts as usual. */
export function resume(app: App): boolean {
  let game: GameScreen;
  let screen: unknown;
  try {
    const key = RESUME_KEY + location.pathname;
    const note = localStorage.getItem(key);
    const asked = note === null ? NaN : Number(note);
    const age = Date.now() - asked;
    if (!(age >= 0 && age < RESUME_WINDOW_MS)) return false;
    localStorage.removeItem(key);
    const snap = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null') as Data | null;
    if (!snap || snap.v !== VERSION || !snap.run) return false;
    game = loadRun(app, snap.run as Data);
    screen = snap.screen;
  } catch {
    return false;
  }
  app.reset(game);
  if (screen === 'gameover') {
    (game as unknown as Fields).deadTimer = 0;
    app.push(new GameOver(app, game));
  } else {
    game.pause();       // (a plane that is already exploding can't pause: that plays out)
  }
  return true;
}
