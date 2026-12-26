/** Asset loading: which files the game needs, the pictures prepared from them (cut from
 *  sheets, scaled, turned, tinted), sound effects and music.
 *
 *  Files live under resources/ and are listed in resources/ASSETS.md. */
import type Phaser from 'phaser';
import { type BayPictures, bayPictures, bossFrames, coinFrames, dreadnoughtFrame, evolvedFighter, projectiles } from './arcadeArt';
import * as C from './config';
import {
  type Tex, addColor, blank, cover, fitWidth, fromImage, mirroredStrip, outlined, pad, rimmed, rotate, scale, sub,
  tex, useTextures,
} from './gfx';

declare const __BUILD__: string;
/** Address of a file under resources/, tagged with the build so browsers fetch new versions. */
const embedded = (window as Window & { planeFiles?: Record<string, string> }).planeFiles;
const url = (path: string): string => embedded?.[path] ?? `${path}?v=${__BUILD__}`;

// ----------------------------------------------------------------- files ---

export type PowerKind = 'power' | 'rapid' | 'missile' | 'shield' | 'heal' | 'energy' | 'bomb' | 'pulse' | 'salvo' | 'bank';
export const POWER_KINDS: PowerKind[] = ['power', 'rapid', 'missile', 'shield', 'heal', 'energy', 'bomb', 'pulse', 'salvo', 'bank'];

const PICTURES: Record<string, string> = {
  plane: 'plane.png',
  flight: 'sprites/flight.png',
  henry: 'HENRY.png',
  enemy: 'enemy.png',
  explosion: 'explosion.png',
  ...Object.fromEntries(C.STAGES.map((s, i) => [`map${i}`, s.background])),
  menupicture: 'menupicture.jpg',
  shot: 'sprites/shot.png',
  bullet: 'sprites/bullet.png',
  enemy_bullet: 'sprites/enemy_bullet.png',
  shield: 'sprites/shield.png',
  boss2: 'sprites/boss2.png',
  boss3: 'sprites/boss3.png',
  ...Object.fromEntries([...Object.keys(C.BOSSES), 'dart', 'kite', 'swift'].map(k => [k, `sprites/${k}.png`])),
  leviathan_parts: 'sprites/leviathan_parts.png',
  leviathan_core: 'sprites/leviathan_core.png',
  rampart_parts: 'sprites/rampart_parts.png',
  rampart_port: 'sprites/rampart_port.png',
  ...Object.fromEntries(POWER_KINDS.map((k) => [`powerup_${k}`, `sprites/powerup_${k}.png`])),
};

/** Sound effects that come from files in resources/sound/sfx/. */
const SFX_FILES = [
  'shoot', 'enemy_shoot', 'rocket', 'hit', 'explode', 'explode_big', 'hurt', 'shield_hit', 'powerup', 'bomb',
  'wave', 'boss_warning', 'game_over', 'phase', 'menu_move', 'menu_select', 'menu_back',
] as const;
/** Every sound effect: those files, and the ring sounds made in code (see SYNTH). */
export type Sfx = (typeof SFX_FILES)[number] | `ring${number}`;

// Share one track so starting Desert Canyon keeps the menu music playing.
export const MUSIC_FILES: Record<C.MusicTrack, string> = {
  game: 'stage1',
  menu: 'stage1',
  stage2: 'stage2', stage3: 'stage3', boss: 'boss',
};
// Bring every track to about -16.7 integrated LUFS before the player's music slider.
// Full-track EBU R128 measurements include the Ogg and fallback MP3 versions.
const MUSIC_GAIN: Record<string, number> = { stage1: 0.731, stage2: 0.332, stage3: 0.325, boss: 0.546 };

/** Queue every file for loading (called from the loading screen). Each sound is offered
 *  as .ogg and .mp3; the browser takes the first kind it can play. */
export function queueFiles(scene: Phaser.Scene): void {
  for (const [key, path] of Object.entries(PICTURES)) scene.load.image(`file_${key}`, url(path));
  for (const name of SFX_FILES) {
    scene.load.audio(`sfx_${name}`, [url(`sound/sfx/${name}.ogg`), url(`sound/sfx/${name}.mp3`)]);
  }
  scene.load.text('credits', url('CREDITS.md'));
}

function queueMusic(scene: Phaser.Scene, file: string): void {
  scene.load.audio(`music_${file}`, [url(`sound/${file}.ogg`), url(`sound/${file}.mp3`)]);
}

let musicScene: Phaser.Scene | null = null;
const requested = new Set<string>();     // music files loaded or on their way

/** Music arrives in the background, so the title screen appears at once. A track is
 *  fetched when it is wanted or about to be (see preloadMusic): unpacked, each one
 *  takes 25-45 MB of memory. It starts on arrival if it should be playing. */
export function startMusicLoading(scene: Phaser.Scene): void {
  musicScene = scene;
  scene.load.on('filecomplete', (key: string) => {
    if (key === `music_${wantedFile}` && wantedFile !== currentFile) startMusic(wantedFile);
  });
  scene.load.on('loaderror', (file: { key: string }) => requested.delete(file.key.replace('music_', '')));
  fetchMusic(wantedFile);
}

function fetchMusic(file: string): void {
  if (!musicScene || !file || requested.has(file)) return;
  requested.add(file);
  queueMusic(musicScene, file);
  musicScene.load.start();
}

/** Get a track ready that will be needed soon. */
export function preloadMusic(track: C.MusicTrack): void {
  fetchMusic(MUSIC_FILES[track]);
}

/** The game font, loaded so text can use it before the first screen is drawn. */
export async function loadFont(): Promise<void> {
  try {
    const face = new FontFace('ka1', `url(${url('Fonts/ka1.ttf')})`);
    document.fonts.add(await face.load());
  } catch {
    // the font is missing: text falls back to a plain bold font
  }
}

// --------------------------------------------------------------- pictures ---
// resources/enemy.png is a sheet of several sprites. Rects are [x, y, w, h].
const POD_RECTS = [[1, 6, 37, 24], [40, 6, 37, 24]];             // propeller pod, faces right
const ROCKET_RECT = [0, 39, 18, 8];                               // missile, nose right
const AIRSHIP_RECTS = [0, 80, 160, 240].map((x) => [x, 78, 79, 39]);   // gunship, faces left
// 13-frame explosion along the bottom row (frames touch, so slice by column ranges).
const BLAST_COLUMNS = [[9, 21], [43, 63], [81, 106], [119, 149], [156, 194], [197, 233], [236, 272],
  [274, 308], [316, 348], [357, 387], [398, 426], [439, 464], [483, 503]];
const BLAST_TOP = 117, BLAST_HEIGHT = 40;

// explosion.png wanders: its 16 frames start low and end up high on the left. This moves each
// one (px right, px down, at the size shown) so a blast stays where the plane was.
const BLAST_SHIFTS = [[-1, -14], [-1, -10], [0, -9], [1, -8], [2, -6], [1, -5], [0, -3], [1, -1],
  [2, 2], [5, 5], [7, 7], [8, 8], [10, 9], [17, 12], [18, 14], [19, 14]];

// The nine 64 px cells of leviathan_parts.png, in order.
const LEVIATHAN_CELLS = ['turret', 'dome', 'silo', 'silo_open', 'hangar', 'hangar_open', 'beam', 'beam_hot', 'wreck'] as const;

// And the first four of rampart_parts.png; the other four are its core.
const RAMPART_CELLS = ['turret', 'launcher', 'launcher_open', 'wreck'] as const;

interface Pictures {
  backgrounds: Tex[];             // one tall scrolling strip per stage
  previews: Tex[];                // a landscape slice of each stage's map, for the stage-select screen
  menu_bg: Tex;
  player: Tex;
  flight: { level: Tex; left: Tex[]; right: Tex[] }[];
  fighter: Tex;
  ace: Tex;
  shot: Tex;
  rounds: ReturnType<typeof projectiles>;
  fireball: { right: Tex[]; left: Tex[] };    // the way it swirls: right = clockwise
  bullet_hit: Tex[];
  explosion: Tex[];
  drone: Tex[];
  drone_lit: Tex[];               // off Leviathan's deck: brighter, with a light rim
  drone_rise: Tex[];              // the same, coming up on the lift
  gunship: Tex[];                 // its hatch, from open to shut
  patrol: Record<C.PatrolKey, Tex[]>;
  flagship: Record<C.FlagshipKey, Tex>;
  boss: Record<C.BossKey, Tex[]>;       // (Leviathan and Rampart: the core, shutters closed to open)
  bays: Record<C.FlyerKey, BayPictures[]>;      // the left and the right one
  leviathan: { hull: Tex; gun: Record<(typeof LEVIATHAN_CELLS)[number], Tex>; ruin: Tex; icon: Tex };
  rampart: { hull: Tex; port: Tex; gun: Record<(typeof RAMPART_CELLS)[number], Tex>; halves: Tex[]; icon: Tex };
  rocket: Tex;
  missile: Tex;
  ring: Tex[];
  coin: Tex[];
  blast_s: Tex[];
  blast_l: Tex[];
  blast_xl: Tex[];
  shield: Tex;
  orb: Tex;
  powerup: Record<PowerKind, Tex>;
  powerup_small: Record<PowerKind, Tex>;
  bomb_empty: Tex;
}

/** Every prepared picture, by name. Filled by buildPictures(). */
export const IMG = {} as Pictures;

/** The mirror image, left to right. */
function flip(frame: Tex): Tex {
  const { canvas, ctx } = blank(frame.w, frame.h);
  ctx.translate(frame.w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(frame.canvas, 0, 0);
  return tex(canvas);
}

// Keep the original plane's cockpit and wing markings consistent across all poses.
function flightFrames(sheet: Tex, original: Tex): Pictures['flight'] {
  const poses = (level: Tex, bank: Tex) => {
    const left = [level, rotate(level, 2), rotate(level, 4), bank];
    return { level, left, right: [level, ...left.slice(1).map(flip)] };
  };
  const classic = (level: Tex) => {
    const turn = (side: number) => [level, ...[1.5, 3, 4.5].map(a => rotate(level, side * a))];
    return { level, left: turn(1), right: turn(-1) };
  };
  const frames = [classic(original)];
  // Each upgrade row contains level flight and a shallow left turn.
  for (const [i, y] of [0, 157, 310].entries()) {
    const width = 52 + 2 * i;
    const level = scale(sub(sheet, 0, y, 148, 128 + i * 4), width, 56);
    const bank = scale(sub(sheet, 148, y, 144, 128 + i * 4), width, 56);
    frames.push(poses(level, bank));
  }
  frames.push(classic(evolvedFighter()));
  return frames;
}

/** A tiny smooth copy of a big dark picture, brightened and outlined so it still reads. */
function shrunkIcon(src: Tex, height: number): Tex {
  const { canvas, ctx } = blank(Math.round(src.w * (height - 2) / src.h), height - 2);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src.canvas, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighter';       // added to itself: twice as bright
  ctx.drawImage(canvas, 0, 0);
  return outlined(tex(canvas), [190, 200, 220]);
}

/** The full-screen boss: its hull, guns and core are separate pictures. */
function leviathanPictures(hull: Tex, parts: Tex): Pictures['leviathan'] {
  const gun = Object.fromEntries(LEVIATHAN_CELLS.map((name, i) => [name, sub(parts, i * 64, 0, 64, 64)])) as Pictures['leviathan']['gun'];
  // Help-page icon: the bow with its guns on, since the whole ship would be a thin line.
  const { canvas, ctx } = blank(330, 420);
  const cx = canvas.width / 2, bottom = canvas.height;
  ctx.drawImage(hull.canvas, cx - hull.w / 2, bottom - hull.h);
  const down = rotate(gun.turret, -90);
  for (const [kind, x, y] of C.LEVIATHAN.sections[0].guns) {
    ctx.drawImage((kind === 'turret' ? down : gun[kind]).canvas, cx + x - 32, bottom - y - 32);
  }
  return { hull, gun, ruin: scale(gun.wreck, 112, 112), icon: shrunkIcon(tex(canvas), 50) };
}

/** The fortress. `port` is a lit one, to go over the dark ones on the hull. */
function rampartPictures(hull: Tex, parts: Tex, port: Tex, core: Tex): Pictures['rampart'] {
  const { mounts, mount_y, core_y, tooth } = C.RAMPART;
  const gun = Object.fromEntries(RAMPART_CELLS.map((name, i) => [name, sub(parts, i * 64, 0, 64, 64)])) as Pictures['rampart']['gun'];
  /** The hull with something on every mount and in the core. */
  const fitted = (on: (kind: C.FortGunKind) => Tex, middle: Tex) => {
    const { canvas, ctx } = blank(hull.w, hull.h);
    const put = (t: Tex, x: number, y: number): void => ctx.drawImage(t.canvas, hull.w / 2 + x - t.w / 2, hull.h / 2 + y - t.h / 2);
    ctx.drawImage(hull.canvas, 0, 0);
    for (const [kind, x] of mounts) put(on(kind), x, mount_y);
    put(middle, 0, core_y);
    return tex(canvas);
  };
  // The two halves of the wreck, torn along a jagged line down the middle: `tooth` px to either side of it.
  const ruin = fitted(() => gun.wreck, scale(gun.wreck, 80, 80));
  const halves = [-1, 1].map((side) => {
    const { canvas, ctx } = blank(hull.w / 2 + tooth, hull.h);
    const [tear, end] = side < 0 ? [hull.w / 2, 0] : [tooth, canvas.width];
    ctx.beginPath();
    ctx.moveTo(end, 0);
    for (let i = 0; i <= 10; i++) ctx.lineTo(tear + (i % 2 ? tooth : -tooth), i * hull.h / 10);
    ctx.lineTo(end, hull.h);
    ctx.clip();
    ctx.drawImage(ruin.canvas, tear - hull.w / 2, 0);
    return tex(canvas);
  });
  const down = rotate(gun.turret, -90);
  const whole = fitted((kind) => (kind === 'turret' ? down : gun.launcher), core);
  return { hull, port, gun, halves, icon: sub(whole, 40, 0, 410, 170) };
}

/** Prepare every picture. Call once, after the files have loaded. */
export function buildPictures(scene: Phaser.Scene): void {
  useTextures(scene.textures);
  const file = (key: string): Tex =>
    fromImage(scene.textures.get(`file_${key}`).getSourceImage() as HTMLImageElement);
  const part = (sheet: Tex, r: number[]): Tex => sub(sheet, r[0], r[1], r[2], r[3]);
  const W = C.WIDTH, H = C.HEIGHT;

  // Each stage scrolls its own map.
  const maps = C.STAGES.map((_, i) => file(`map${i}`));
  IMG.backgrounds = maps.map((m, i) => {
    const strip = cover(m, W, H);
    return C.STAGES[i].tiles ? strip : mirroredStrip(strip);
  });
  IMG.previews = IMG.backgrounds.map((strip) => scale(sub(strip, 0, 180, W, 255), 300, 170));
  IMG.menu_bg = scale(file('menupicture'), W, H);

  IMG.player = fitWidth(file('plane'), C.PLAYER_WIDTH);
  IMG.flight = flightFrames(file('flight'), IMG.player);
  const pw = IMG.player.w, ph = IMG.player.h;
  const henry = fitWidth(file('henry'), C.FIGHTER.width);
  IMG.fighter = rimmed(henry);
  IMG.ace = addColor(fitWidth(henry, C.ACE.width), [110, 0, 0]);   // the red ace

  // Player shot: a fast bolt (nose up), so it reads at speed without any animation.
  IMG.shot = file('shot');
  IMG.rounds = projectiles();
  // Fireball sheet: 7 frames in one row - 4 spinning frames (the slow fireballs, exactly
  // twice as big and without their empty border), then 3 impact frames (where one of your
  // bolts lands). The swirl turns clockwise; its mirror image turns the other way.
  const row = file('bullet');
  const fw = Math.floor(row.w / 7);
  const swirl = [0, 1, 2, 3].map((i) => scale(sub(row, i * fw + 8, 6, 8, 8), 16, 16));
  IMG.fireball = { right: swirl, left: swirl.map(flip) };
  IMG.bullet_hit = [4, 5, 6].map((i) => scale(sub(row, i * fw, 0, fw, row.h), 30, 25));

  const boom = file('explosion');
  const bw = Math.floor(boom.w / 4), bh = Math.floor(boom.h / 4);
  IMG.explosion = BLAST_SHIFTS.map(([x, y], i) => {
    const { canvas, ctx } = blank(112, 112);      // room to move a 72 px frame
    ctx.drawImage(scale(sub(boom, i % 4 * bw, Math.floor(i / 4) * bh, bw, bh), 72, 72).canvas, 20 + x, 20 + y);
    return tex(canvas);
  });

  // Everything cut from the enemy.png sheet.
  const sheet = file('enemy');
  IMG.drone = POD_RECTS.map((r) => fitWidth(rotate(part(sheet, r), -90), C.DRONE.width));
  IMG.drone_lit = IMG.drone.map((f) => outlined(addColor(f, [100, 34, 6]), [255, 196, 120]));
  IMG.drone_rise = [0.45, 0.6, 0.75, 0.9].map((k) => scale(IMG.drone_lit[0], IMG.drone_lit[0].w * k, IMG.drone_lit[0].h * k));
  const airship = AIRSHIP_RECTS.map((r) => rotate(part(sheet, r), 90));
  IMG.gunship = airship.map((f) => fitWidth(f, C.GUNSHIP.width));
  IMG.patrol = {
    dreadnought: IMG.drone.map((pod) => dreadnoughtFrame(fitWidth(airship[3], 66), pod)),      // hatch shut: its pods fire
    carrier: [rimmed(fitWidth(file('boss2'), 86))], warlord: [rimmed(fitWidth(file('boss3'), 90))],
    dart: [file('dart')], kite: [file('kite')], swift: [file('swift')],
  };
  IMG.flagship = {
    carrier: rimmed(fitWidth(file('boss2'), C.FLAGSHIP.width)),
    warlord: rimmed(fitWidth(file('boss3'), C.FLAGSHIP.width)),
  };
  IMG.boss = {} as Pictures['boss'];
  IMG.bays = {} as Pictures['bays'];
  for (const key of Object.keys(C.BOSSES) as C.BossKey[]) {
    if (key === 'leviathan' || key === 'rampart') continue;
    const hull = file(key), bay = C.BAYS[key];
    IMG.boss[key] = bossFrames(key, hull);
    IMG.bays[key] = bayPictures(hull, bay, bay.darts ? IMG.patrol.dart[0] : IMG.drone[0]);
  }
  const core = file('leviathan_core');
  IMG.boss.leviathan = [0, 1, 2, 3].map((i) => sub(core, i * 96, 0, 96, 96));
  IMG.leviathan = leviathanPictures(file('leviathan'), file('leviathan_parts'));
  const fort = file('rampart_parts');
  IMG.boss.rampart = [4, 5, 6, 7].map((i) => sub(fort, i * 64, 0, 64, 64));
  IMG.rampart = rampartPictures(file('rampart'), fort, file('rampart_port'), IMG.boss.rampart[0]);
  IMG.rocket = scale(part(sheet, ROCKET_RECT), 27, 12);         // nose points right
  IMG.missile = addColor(IMG.rocket, [0, 70, 130]);             // your homing missiles: blue
  IMG.coin = coinFrames();
  const ring = sub(sheet, 0, 50, 9, 15);
  IMG.ring = [14, 11, 7, 3, 7, 11].map(w =>
    outlined(pad(scale(ring, w, 22), 18, 30), [15, 35, 15]));
  IMG.blast_s = BLAST_COLUMNS.map(([a, b]) => pad(sub(sheet, a, BLAST_TOP, b - a + 1, BLAST_HEIGHT), 40, 40));
  IMG.blast_l = IMG.blast_s.map((f) => scale(f, 110, 110));
  IMG.blast_xl = IMG.blast_s.map((f) => scale(f, 220, 220));

  IMG.shield = scale(file('shield'), pw + 22, ph + 18);
  IMG.orb = scale(file('enemy_bullet'), 20, 20);
  IMG.powerup = {} as Record<PowerKind, Tex>;
  IMG.powerup_small = {} as Record<PowerKind, Tex>;
  for (const kind of POWER_KINDS) {
    IMG.powerup[kind] = scale(file(`powerup_${kind}`), 28, 28);
    IMG.powerup_small[kind] = scale(IMG.powerup[kind], 18, 18);
  }
  const { canvas, ctx } = blank(18, 18);      // an empty bomb slot in the HUD
  ctx.strokeStyle = 'rgb(90,90,105)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(9, 9, 7, 0, Math.PI * 2);
  ctx.stroke();
  IMG.bomb_empty = tex(canvas);
  // Everything has been copied out of the loaded files: let them go.
  for (const key of Object.keys(PICTURES)) scene.textures.remove(`file_${key}`);
}

/** Distinct "author - licence" entries from resources/CREDITS.md (the markdown table with
 *  columns: file | source | author | licence. Its other table has fewer, so it is skipped). */
export function assetCredits(scene: Phaser.Scene): string[] {
  const text: string = scene.cache.text.get('credits') || '';
  const entries: string[] = [];
  for (const line of text.split('\n')) {
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.length < 4 || !cells[0] || /^[-: ]+$/.test(cells[0]) || cells[0].toLowerCase() === 'file') continue;
    const entry = `${cells[2]} - ${cells[3]}`;
    if (!entries.includes(entry)) entries.push(entry);
  }
  return entries;
}

// ------------------------------------------------------------------ sounds ---

type Note = [wave: 'square' | 'saw' | 'tri' | 'sine' | 'noise', f0: number, f1: number, seconds: number, volume: number];

/** Samples (-1..1) for notes played one after another, each with a quick attack and a
 *  falling decay. For noise the two "frequencies" are a 0-1 brightness. */
function renderNotes(notes: Note[], rate: number): Float32Array {
  const lengths = notes.map((n) => Math.max(1, Math.floor(rate * n[3])));
  const out = new Float32Array(lengths.reduce((a, b) => a + b, 0));
  let at = 0;
  notes.forEach(([wave, f0, f1, , vol], k) => {
    const n = lengths[k];
    const attack = rate * 0.004;
    let phase = 0, low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const f = f0 + (f1 - f0) * t;
      let v: number;
      if (wave === 'noise') {
        low += f * (Math.random() * 2 - 1 - low);     // simple low-pass filter
        v = low * 1.8;
      } else {
        phase = (phase + f / rate) % 1;
        v = wave === 'square' ? (phase < 0.5 ? 1 : -1)
          : wave === 'saw' ? 2 * phase - 1
            : wave === 'tri' ? 4 * Math.abs(phase - 0.5) - 1
              : Math.sin(2 * Math.PI * phase);
      }
      out[at++] = v * Math.min(1, i / attack) * (1 - t) ** 1.5 * vol;
    }
  });
  return out;
}

// Sounds made in code. Ring pick-ups climb a scale when collected in quick
// succession: ring0 ... ring7.
const SYNTH: Record<string, Note[]> = {};
for (let step = 0; step < 8; step++) {
  const f = 1046 * 2 ** (2 * step / 12);
  SYNTH[`ring${step}`] = [['tri', f, f * 1.5, 0.06, 0.16]];
}

let sound: Phaser.Sound.BaseSoundManager | null = null;
let cache: Phaser.Cache.BaseCache | null = null;
let sfxVolume = 0.5;
let currentMusic: Phaser.Sound.BaseSound | null = null;
let currentFile = '';         // the music file that is playing
let wantedFile = '';          // the one that should be (it may still be downloading)
let musicVolume = 0.3;
let musicOn = true;

type WithVolume = Phaser.Sound.BaseSound & { setVolume(v: number): unknown };

/** Get sound ready: remember the sound system and make the coded sounds. */
export function initSounds(scene: Phaser.Scene, volume: number): void {
  sound = scene.sound;
  cache = scene.cache.audio;
  sfxVolume = volume;
  const context = (scene.sound as Phaser.Sound.WebAudioSoundManager).context;
  if (!context) return;         // no Web Audio in this browser: the coded sounds stay silent
  for (const [name, notes] of Object.entries(SYNTH)) {
    const samples = renderNotes(notes, context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    scene.cache.audio.add(`sfx_${name}`, buffer);
  }
}

export function setSfxVolume(volume: number): void {
  sfxVolume = volume;
}

export function play(name: Sfx): void {
  // While the browser still has audio locked (before the first click or key press), a
  // sound would wait and then play late, all at once with the others: skip it.
  if (!sound || sound.locked || sfxVolume <= 0) return;
  try {
    sound.play(`sfx_${name}`, { volume: sfxVolume });
  } catch {
    // a sound that failed to load must never stop the game
  }
}

/** Switch to a music track (no restart if that file is already playing). If the
 *  track is still downloading, it starts as soon as it arrives. */
export function playMusic(track: C.MusicTrack, volume: number, enabled: boolean): void {
  musicVolume = volume;
  musicOn = enabled;
  wantedFile = MUSIC_FILES[track];
  fetchMusic(wantedFile);
  if (wantedFile !== currentFile && cache?.exists(`music_${wantedFile}`)) startMusic(wantedFile);
  setMusic(volume, enabled);
}

function startMusic(file: string): void {
  if (!sound) return;
  try {
    currentMusic?.stop();
    currentMusic?.destroy();
    currentMusic = sound.add(`music_${file}`, {
      loop: true, volume: musicOn ? musicVolume * (MUSIC_GAIN[file] ?? 1) : 0,
    });
    currentMusic.play();
    currentFile = file;
  } catch {
    currentMusic = null;
    currentFile = '';
  }
  setMusic(musicVolume, musicOn);
}

export function setMusic(volume: number, enabled: boolean): void {
  musicVolume = volume;
  musicOn = enabled;
  if (!currentMusic) return;
  (currentMusic as WithVolume).setVolume(volume * (MUSIC_GAIN[currentFile] ?? 1));
  if (enabled) {
    if (currentMusic.isPaused) currentMusic.resume();
  } else if (currentMusic.isPlaying) {
    currentMusic.pause();
  }
}
