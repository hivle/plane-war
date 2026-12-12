/** Asset loading: which files the game needs, the pictures prepared from them (cut from
 *  sheets, scaled, turned, tinted), sound effects and music.
 *
 *  Files live under resources/ and are listed in resources/ASSETS.md. */
import type Phaser from 'phaser';
import * as C from './config';
import {
  type Tex, addColor, blank, cover, fitWidth, fromImage, mirroredStrip, outlined, pad, rotate, scale, sub, tex,
  useTextures,
} from './gfx';

declare const __BUILD__: string;
/** Address of a file under resources/, tagged with the build so browsers fetch new versions. */
const url = (path: string): string => `${path}?v=${__BUILD__}`;

// ----------------------------------------------------------------- files ---

export type PowerKind = 'power' | 'rapid' | 'missile' | 'shield' | 'heal' | 'energy' | 'bomb';
export const POWER_KINDS: PowerKind[] = ['power', 'rapid', 'missile', 'shield', 'heal', 'energy', 'bomb'];

const PICTURES: Record<string, string> = {
  plane: 'plane.png',
  henry: 'HENRY.png',
  enemy: 'enemy.png',
  explosion: 'explosion.png',
  background: 'background.jpg',
  menupicture: 'menupicture.jpg',
  shot: 'sprites/shot.png',
  bullet: 'sprites/bullet.png',
  enemy_bullet: 'sprites/enemy_bullet.png',
  shield: 'sprites/shield.png',
  boss2: 'sprites/boss2.png',
  boss3: 'sprites/boss3.png',
  stage2: 'backgrounds/stage2.png',
  stage3: 'backgrounds/stage3.png',
  ...Object.fromEntries(POWER_KINDS.map((k) => [`powerup_${k}`, `sprites/powerup_${k}.png`])),
};

/** Sound effects that come from files in resources/sound/sfx/. */
const SFX_FILES = [
  'shoot', 'enemy_shoot', 'rocket', 'hit', 'explode', 'explode_big', 'hurt', 'shield_hit', 'powerup', 'bomb',
  'wave', 'boss_warning', 'game_over', 'phase', 'menu_move', 'menu_select', 'menu_back',
];

/** Music files in resources/sound/. Stage 1 has no track of its own yet and shares
 *  stage 2's. */
const MUSIC_FILES: Record<C.MusicTrack, string> = {
  game: 'stage2', menu: 'menu', stage2: 'stage2', stage3: 'stage3', boss: 'boss',
};
// The tracks were mastered at different loudness. These gains make the volume setting
// sound the same on every track. If you swap in different music, change its entry.
const MUSIC_GAIN: Record<string, number> = { menu: 0.38, stage2: 0.34, stage3: 0.34, boss: 0.62 };

/** Queue every file for loading (called from the loading screen). Each sound is offered
 *  as .ogg and .mp3; the browser takes the first kind it can play. */
export function queueFiles(scene: Phaser.Scene): void {
  for (const [key, path] of Object.entries(PICTURES)) scene.load.image(`file_${key}`, url(path));
  for (const name of SFX_FILES) {
    scene.load.audio(`sfx_${name}`, [url(`sound/sfx/${name}.ogg`), url(`sound/sfx/${name}.mp3`)]);
  }
  queueMusic(scene, MUSIC_FILES.menu);
  scene.load.text('credits', url('CREDITS.md'));
}

function queueMusic(scene: Phaser.Scene, file: string): void {
  scene.load.audio(`music_${file}`, [url(`sound/${file}.ogg`), url(`sound/${file}.mp3`)]);
}

/** Fetch the in-game music in the background, so the title screen appears sooner. */
export function loadRestOfMusic(scene: Phaser.Scene): void {
  for (const file of new Set(Object.values(MUSIC_FILES))) {
    if (!scene.cache.audio.exists(`music_${file}`)) queueMusic(scene, file);
  }
  scene.load.on('filecomplete', (key: string) => {
    if (key === `music_${wantedFile}` && wantedFile !== currentFile) startMusic(wantedFile);
  });
  scene.load.start();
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
const RING_RECT = [0, 50, 9, 15];                                 // green ring outline
const AIRSHIP_RECTS = [0, 80, 160, 240].map((x) => [x, 78, 79, 39]);   // gunship, faces left
// 13-frame explosion along the bottom row (frames touch, so slice by column ranges).
const BLAST_COLUMNS = [[9, 21], [43, 63], [81, 106], [119, 149], [156, 194], [197, 233], [236, 272],
  [274, 308], [316, 348], [357, 387], [398, 426], [439, 464], [483, 503]];
const BLAST_TOP = 117, BLAST_HEIGHT = 40;

interface Pictures {
  backgrounds: Tex[];             // one tall scrolling strip per stage
  previews: Tex[];                // a landscape slice of each stage's map, for the stage-select screen
  menu_bg: Tex;
  player: Tex;
  player_poses: Record<string, Tex>;    // see poseKey()
  fighter: Tex;
  ace: Tex;
  shot: Tex;
  fireball: Tex[];
  bullet_hit: Tex[];
  explosion: Tex[];
  drone: Tex[];
  gunship: Tex[];
  boss: Record<C.BossKey, Tex[]>;
  rocket: Tex;
  missile: Tex;
  ring: Tex[];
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

/** The plane's pose for (moving sideways, moving up/down). */
export const poseKey = (side: boolean, vert: boolean): string => `${side ? 1 : 0}${vert ? 1 : 0}`;

/** Prepare every picture. Call once, after the files have loaded. */
export function buildPictures(scene: Phaser.Scene): void {
  useTextures(scene.textures);
  const file = (key: string): Tex =>
    fromImage(scene.textures.get(`file_${key}`).getSourceImage() as HTMLImageElement);
  const part = (sheet: Tex, r: number[]): Tex => sub(sheet, r[0], r[1], r[2], r[3]);
  const W = C.WIDTH, H = C.HEIGHT;

  // Each stage scrolls its own map.
  const maps = [file('background'), file('stage2'), file('stage3')];
  IMG.backgrounds = maps.map((m) => mirroredStrip(cover(m, W, H)));
  IMG.previews = IMG.backgrounds.map((strip) => scale(sub(strip, 0, 180, W, 255), 300, 170));
  IMG.menu_bg = scale(file('menupicture'), W, H);

  IMG.player = fitWidth(file('plane'), C.PLAYER_WIDTH);
  // The plane's poses: moving sideways squeezes it narrower and up/down shorter,
  // like the original game.
  const pw = IMG.player.w, ph = IMG.player.h;
  IMG.player_poses = {};
  for (const side of [false, true]) {
    for (const vert of [false, true]) {
      IMG.player_poses[poseKey(side, vert)] = !(side || vert) ? IMG.player
        : scale(IMG.player, pw * (side ? C.PLAYER_BANK : 1), ph * (vert ? C.PLAYER_PITCH : 1));
    }
  }
  IMG.fighter = fitWidth(file('henry'), C.FIGHTER.width);
  IMG.ace = addColor(fitWidth(IMG.fighter, C.ACE.width), [110, 0, 0]);   // the red ace

  // Player shot: a fast bolt (nose up), so it reads at speed without any animation.
  IMG.shot = file('shot');
  // Fireball sheet: 7 frames in one row - 4 spinning frames (the slow fireballs every
  // boss breathes from its wings), then 3 impact frames (where one of your bolts lands).
  const row = file('bullet');
  const fw = Math.floor(row.w / 7);
  const cells = Array.from({ length: 7 }, (_, i) => scale(sub(row, i * fw, 0, fw, row.h), 30, 25));
  IMG.fireball = cells.slice(0, 4);
  IMG.bullet_hit = cells.slice(4);

  const boom = file('explosion');
  const bw = Math.floor(boom.w / 4), bh = Math.floor(boom.h / 4);
  IMG.explosion = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) IMG.explosion.push(scale(sub(boom, c * bw, r * bh, bw, bh), 72, 72));

  // Everything cut from the enemy.png sheet.
  const sheet = file('enemy');
  IMG.drone = POD_RECTS.map((r) => fitWidth(rotate(part(sheet, r), -90), C.DRONE.width));
  const airship = AIRSHIP_RECTS.map((r) => rotate(part(sheet, r), 90));
  IMG.gunship = airship.map((f) => fitWidth(f, C.GUNSHIP.width));
  // One boss per stage: the Dreadnought is a giant airship, the others have their own art.
  IMG.boss = {} as Record<C.BossKey, Tex[]>;
  for (const key of Object.keys(C.BOSSES) as C.BossKey[]) {
    const boss = C.BOSSES[key];
    IMG.boss[key] = boss.art ? [fitWidth(file(boss.art), boss.width)] : airship.map((f) => fitWidth(f, boss.width));
  }
  IMG.rocket = scale(part(sheet, ROCKET_RECT), 27, 12);         // nose points right
  IMG.missile = addColor(IMG.rocket, [0, 70, 130]);             // your homing missiles: blue
  // Green score ring, spinning like a coin (the frames squeeze it sideways).
  const ring = scale(part(sheet, RING_RECT), 18, 30);
  IMG.ring = [18, 14, 8, 2, 8, 14].map((w) => outlined(pad(scale(ring, w, 30), 18, 30), [15, 35, 15]));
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
}

/** Distinct "author - licence" entries from resources/CREDITS.md (a markdown table with
 *  columns: file | source | author | licence). */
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

export function play(name: string): void {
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
  if (wantedFile !== currentFile && cache?.exists(`music_${wantedFile}`)) startMusic(wantedFile);
  setMusic(volume, enabled);
}

function startMusic(file: string): void {
  if (!sound) return;
  try {
    currentMusic?.stop();
    currentMusic?.destroy();
    currentMusic = sound.add(`music_${file}`, { loop: true });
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
