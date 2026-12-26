/** Menus and overlay screens. Each one is a Screen on the App's stack. */
import { type App, Screen } from './app';
import * as assets from './assets';
import { IMG, POWER_KINDS } from './assets';
import * as C from './config';
import { Anim } from './entity';
import { GameScreen } from './game';
import { Rect, fitBox, rand, randInt, type Tex } from './gfx';
import type { Painter } from './painter';
import { POWERUPS } from './pickups';
import * as save from './save';
import * as site from './site';
import { BACK, Button, CONFIRM, Choice, type GameEvent, Menu, NAV_LEFT, NAV_RIGHT, Slider, Toggle, safe } from './ui';

const CX = C.WIDTH / 2;

// ----------------------------------------------------------------- backdrop ---

/** Menu background: the title picture with enemy planes drifting past. */
class Backdrop {
  private flyers: { x: number; y: number; vx: number; vy: number; anim: Anim }[] = [];
  private timer = 0.5;

  /** What flies past: mostly small planes, now and then a big one. */
  private static kinds(): Tex[][] {
    const { fighter, ace, drone, patrol, flagship } = IMG;
    return [[fighter], [fighter], [fighter], drone, drone, drone, [ace], [ace], patrol.dart, patrol.dart,
      patrol.swift, patrol.swift, patrol.kite, patrol.kite, [flagship.carrier], [flagship.warlord]];
  }

  update(dt: number): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = rand(1.8, 3.5);
      const kinds = Backdrop.kinds();
      const anim = new Anim(kinds[randInt(0, kinds.length - 1)], 0.06);
      this.flyers.push({ x: rand(30, C.WIDTH - 30), y: -60, vx: rand(-20, 20), vy: rand(70, 120), anim });
    }
    for (const f of this.flyers) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.anim.update(dt);
    }
    this.flyers = this.flyers.filter((f) => f.y < C.HEIGHT + 60);
  }

  draw(p: Painter): void {
    p.image(IMG.menu_bg, 0, 0);
    for (const f of this.flyers) p.imageCentered(f.anim.image, f.x, f.y);
    p.dim(90);
  }
}

let sharedBackdrop: Backdrop | null = null;
const backdrop = (): Backdrop => (sharedBackdrop ??= new Backdrop());

// -------------------------------------------------------------- menu screen ---

interface MenuOptions { top?: number; spacing?: number; size?: number; width?: number; overlay?: boolean; }

/** A titled screen with a keyboard/mouse menu. Esc/Backspace goes back. */
class MenuScreen extends Screen {
  title = '';
  menu: Menu;
  time = 0;

  constructor(app: App, items: Button[], o: MenuOptions = {}) {
    super(app);
    this.overlay = o.overlay ?? false;
    this.menu = new Menu(items, o.top ?? 250, o.spacing ?? 42, o.size ?? C.TEXT_MEDIUM, o.width ?? 280);
  }

  handleEvent(ev: GameEvent): void {
    if (ev.type === 'key' && BACK.includes(ev.code)) this.back();
    else this.menu.handleEvent(ev);
  }

  back(): void {
    assets.play('menu_back');
    this.app.pop();
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.overlay) backdrop().update(dt);
  }

  drawBackground(p: Painter): void {
    if (this.overlay) p.dim(170);
    else backdrop().draw(p);
  }

  draw(p: Painter): void {
    this.drawBackground(p);
    if (this.title) p.text(this.title, C.TEXT_LARGE, C.WHITE, CX, 150);
    this.menu.draw(p, this.app.now);
    this.drawHint(p);
  }

  /** Help text for the selected item: under the menu on overlays (the game's HUD
   *  is at the bottom of the screen there), at the bottom otherwise. */
  drawHint(p: Painter): void {
    if (!this.menu.hint) return;
    const rows = this.menu.rows;
    p.text(this.menu.hint, C.TEXT_TINY, C.GREY, CX, this.overlay ? rows[rows.length - 1].bottom + 28 : C.HEIGHT - 40);
  }
}

// ---------------------------------------------------------------- main menu ---

export class MainMenu extends MenuScreen {
  constructor(app: App) {
    super(app, [
      new Button('PLAY', () => app.push(new DifficultyMenu(app)), 'START A NEW GAME'),
      new Button('HIGH SCORES', () => app.push(new HighScores(app)), 'THE TOP 10 PILOTS'),
      new Button('HOW TO PLAY', () => app.push(new HowToPlay(app)), 'CONTROLS - POWER-UPS - ENEMIES'),
      new Button('SETTINGS', () => app.push(new SettingsMenu(app)), 'SOUND - DISPLAY - DIFFICULTY'),
      new Button('CREDITS', () => app.push(new Credits(app)), 'WHO MADE WHAT'),
    ], { top: 330, spacing: 44 });
  }

  enter(): void { this.app.playMusic('menu'); }
  resume(): void { this.app.playMusic('menu'); }
  back(): void { /* Esc on the main menu does nothing */ }

  draw(p: Painter): void {
    this.drawBackground(p);
    const bob = Math.round(4 * Math.sin(this.time * 2));
    p.text('PLANE WAR', C.TEXT_TITLE, C.HIGHLIGHT, CX, 120 + bob);
    p.text('ARCADE EDITION', C.TEXT_SMALL, C.WHITE, CX, 168 + bob);
    const best = this.app.scores[0];
    if (best) p.text(`HI-SCORE ${best.score}  ${best.name}`, C.TEXT_SMALL, C.GREY, CX, 235);
    this.menu.draw(p, this.app.now);
    p.text(this.menu.hint, C.TEXT_TINY, C.GREY, CX, C.HEIGHT - 52);
    p.text('ARROWS OR MOUSE TO CHOOSE  -  ENTER TO SELECT', C.TEXT_TINY, C.DARK_GREY, CX, C.HEIGHT - 30);
  }
}

const DIFFICULTY_TEXT: Record<C.Difficulty, string> = {
  easy: 'WEAKER ENEMIES - 3 BOMBS - ENERGY REFILLS',
  normal: 'THE INTENDED CHALLENGE - 2 BOMBS',
  hard: 'TOUGHER ENEMIES - FASTER SHOTS - SCORE X1.5',
};

class DifficultyMenu extends MenuScreen {
  title = 'DIFFICULTY';

  constructor(app: App) {
    super(app, [], { top: 270 });
    const items = C.DIFFICULTY_NAMES.map((name) => new Button(name.toUpperCase(), () => this.start(name), DIFFICULTY_TEXT[name]));
    items.push(new Button('BACK', () => this.back(), 'RETURN TO THE MAIN MENU'));
    this.menu = new Menu(items, 270, 42, C.TEXT_MEDIUM, 280);
    this.menu.index = Math.max(0, C.DIFFICULTY_NAMES.indexOf(app.settings.difficulty));
  }

  start(difficulty: C.Difficulty): void {
    this.app.settings.difficulty = difficulty;
    if (this.app.settings.unlocked_stage > 1) this.app.push(new StageSelect(this.app, difficulty));
    else startGame(this.app, difficulty, 0);
  }
}

export function startGame(app: App, difficulty: C.Difficulty, stage: number): void {
  const game = new GameScreen(app, difficulty, stage);
  app.reset(game);
  site.start(game);
}

/** Pick a starting stage. Beating a stage's boss unlocks the next one. */
class StageSelect extends MenuScreen {
  title = 'SELECT STAGE';
  private unlocked: number;

  constructor(app: App, difficulty: C.Difficulty) {
    super(app, []);
    this.unlocked = app.settings.unlocked_stage;
    const items = C.STAGES.map((stage, i) => {
      if (i < this.unlocked) {
        return new Button(`STAGE ${i + 1}`, () => startGame(app, difficulty, i),
          `${stage.name} - BOSS ${C.BOSSES[stage.boss].name}`);
      }
      return new Button(`STAGE ${i + 1} LOCKED`, () => assets.play('menu_back'),
        `BEAT THE ${C.BOSSES[C.STAGES[i - 1].boss].name} TO UNLOCK`);
    });
    items.push(new Button('BACK', () => this.back(), 'CHOOSE ANOTHER DIFFICULTY'));
    this.menu = new Menu(items, 386, 33, C.TEXT_MEDIUM, 280);
  }

  draw(p: Painter): void {
    this.drawBackground(p);
    p.text(this.title, C.TEXT_LARGE, C.WHITE, CX, 90);
    const i = Math.min(this.menu.index, C.STAGES.length - 1);
    const frame = Rect.centered(CX, 220, 300, 170);
    p.image(IMG.previews[i], frame.x, frame.y);
    const stage = C.STAGES[i];
    if (i >= this.unlocked) {
      p.panel(frame, 200, null);
      p.text('LOCKED', C.TEXT_MEDIUM, C.GREY, frame.centerx, frame.centery);
    }
    p.strokeRect(C.WHITE, frame, 2);
    p.text(stage.name, C.TEXT_SMALL, C.HIGHLIGHT, CX, 327);
    p.text('BOSS ' + C.BOSSES[stage.boss].name, C.TEXT_TINY, C.GREY, CX, 350);
    this.menu.draw(p, this.app.now);
    this.drawHint(p);
  }
}

// ----------------------------------------------------------------- settings ---

export class SettingsMenu extends MenuScreen {
  title = 'SETTINGS';

  constructor(app: App, overlay = false) {
    super(app, [], { overlay });
    const s = app.settings;
    const audio = (): void => app.applyAudio();
    const sfxChanged = (): void => {
      app.applyAudio();
      assets.play('hit');       // let the player hear the new volume
    };
    this.menu = new Menu([
      new Toggle('MUSIC', () => s.music_on, (v) => { s.music_on = v; audio(); }, 'TURN THE SOUNDTRACK ON OR OFF'),
      new Slider('MUSIC VOL', () => s.music_volume, (v) => { s.music_volume = v; audio(); }, 'LEFT AND RIGHT CHANGE THE VOLUME'),
      new Slider('SOUND FX', () => s.sfx_volume, (v) => { s.sfx_volume = v; sfxChanged(); }, 'LEFT AND RIGHT CHANGE THE VOLUME'),
      new Toggle('SHAKE', () => s.screen_shake, (v) => { s.screen_shake = v; }, 'SCREEN SHAKE ON BIG EXPLOSIONS'),
      new Toggle('SHOW FPS', () => s.show_fps, (v) => { s.show_fps = v; }, 'FRAME COUNTER IN THE CORNER'),
      new Choice<C.Difficulty>('DIFFICULTY', C.DIFFICULTY_NAMES.map((n) => [n, n.toUpperCase()]), () => s.difficulty,
        (v) => { s.difficulty = v; }, 'DEFAULT CHOICE ON THE PLAY SCREEN'),
      new Button('RESET SCORES', () => this.confirmReset(), 'ERASE THE HIGH SCORE TABLE'),
      new Button('BACK', () => this.back(), 'SAVE AND RETURN'),
    ], 215, 40, C.TEXT_SMALL, 340);
    this.hidesOverlays = overlay;     // opened from pause: hide the pause menu behind it
  }

  confirmReset(): void {
    this.app.push(new Confirm(this.app, 'ERASE ALL HIGH SCORES?', () => {
      this.app.scores.length = 0;
      this.app.save();
    }));
  }

  back(): void {
    this.app.save();
    super.back();
  }
}

/** Yes/No dialog drawn over the current screen. */
class Confirm extends MenuScreen {
  constructor(app: App, private question: string, private onYes: () => void) {
    super(app, [], { overlay: true });
    this.menu = new Menu([new Button('NO', () => this.back()), new Button('YES', () => this.yes())],
      C.HEIGHT / 2 + 20, 42, C.TEXT_MEDIUM, 160);
  }

  yes(): void {
    this.app.pop();
    this.onYes();
  }

  draw(p: Painter): void {
    p.dim(140);
    const box = Rect.centered(CX, C.HEIGHT / 2, 380, 180);
    p.panel(box, 230);
    p.text(this.question, C.TEXT_SMALL, C.WHITE, CX, box.top + 35);
    this.menu.draw(p, this.app.now);
  }
}

// -------------------------------------------------------------- high scores ---

class HighScores extends MenuScreen {
  title = 'HIGH SCORES';

  constructor(app: App, private highlight = -1) {
    super(app, [], {});
    this.menu = new Menu([new Button('BACK', () => this.back())], C.HEIGHT - 90, 42, C.TEXT_MEDIUM, 280);
  }

  draw(p: Painter): void {
    this.drawBackground(p);
    p.text(this.title, C.TEXT_LARGE, C.WHITE, CX, 110);
    const box = new Rect(25, 150, C.WIDTH - 50, 420);
    p.panel(box, 190);
    const head = box.top + 22;
    p.text('RANK', C.TEXT_TINY, C.GREY, 45, head, 'midleft');
    p.text('NAME', C.TEXT_TINY, C.GREY, 125, head, 'midleft');
    p.text('SCORE', C.TEXT_TINY, C.GREY, 300, head, 'midright');
    p.text('WAVE', C.TEXT_TINY, C.GREY, 370, head, 'midright');
    p.text('MODE', C.TEXT_TINY, C.GREY, 412, head, 'midright');
    const scores = this.app.scores;
    if (!scores.length) p.text('NO SCORES YET', C.TEXT_SMALL, C.GREY, box.centerx, box.centery);
    scores.forEach((e, i) => {
      const y = box.top + 60 + i * 36;
      const color = i === this.highlight ? C.HIGHLIGHT : i ? C.WHITE : C.ORANGE;
      p.text(String(i + 1), C.TEXT_SMALL, color, 45, y, 'midleft');
      p.text(e.name, C.TEXT_SMALL, color, 125, y, 'midleft');
      p.text(String(e.score), C.TEXT_SMALL, color, 300, y, 'midright');
      p.text(String(e.wave), C.TEXT_SMALL, color, 370, y, 'midright');
      p.text(e.difficulty.slice(0, 1).toUpperCase(), C.TEXT_SMALL, color, 412, y, 'midright');
    });
    this.menu.draw(p, this.app.now);
  }
}

// -------------------------------------------------------------- how to play ---

const PAGES = ['CONTROLS', 'POWER-UPS', 'ENEMIES', 'PATROLS', 'BOSSES'];

const helpIcons = new Map<string, Tex>();     // scaled enemy and boss pictures, made once

/** Pages: controls, power-ups, enemies and bosses. Left/Right turns pages. */
export class HowToPlay extends MenuScreen {
  private page = 0;

  constructor(app: App, overlay = false) {
    super(app, [], { overlay });
    this.menu = new Menu([new Button('BACK', () => this.back())], C.HEIGHT - 70, 42, C.TEXT_MEDIUM, 280);
    this.hidesOverlays = overlay;
  }

  handleEvent(ev: GameEvent): void {
    if (ev.type === 'key' && (NAV_LEFT.includes(ev.code) || NAV_RIGHT.includes(ev.code))) {
      this.turn(NAV_LEFT.includes(ev.code) ? -1 : 1);
    } else if (ev.type === 'down' && ev.y < 160) {
      this.turn(ev.x > CX ? 1 : -1);
    } else {
      super.handleEvent(ev);
    }
  }

  private turn(step: number): void {
    this.page = (this.page + step + PAGES.length) % PAGES.length;
    assets.play('menu_move');
  }

  draw(p: Painter): void {
    this.drawBackground(p);
    p.text('HOW TO PLAY', C.TEXT_LARGE, C.WHITE, CX, 80);
    const title = p.text(PAGES[this.page], C.TEXT_MEDIUM, C.HIGHLIGHT, CX, 130);
    p.arrow(C.HIGHLIGHT, title.left - 22, 130, -1, 7);
    p.arrow(C.HIGHLIGHT, title.right + 22, 130, 1, 7);
    const box = new Rect(20, 160, C.WIDTH - 40, 440);
    p.panel(box, 190);
    [this.controls, this.powerups, this.enemies, this.patrols, this.bosses][this.page].call(this, p, box);
    p.text(`PAGE ${this.page + 1} OF ${PAGES.length} - LEFT AND RIGHT TO TURN`, C.TEXT_TINY, C.GREY, CX, box.bottom - 16);
    this.menu.draw(p, this.app.now);
  }

  private controls(p: Painter, box: Rect): void {
    const rows = [
      ['WASD', 'FLY'], ['ARROWS', 'ALSO FLY'], ['SHIFT', 'BOOST WHILE MOVING'],
      ['X OR B', 'DROP A BOMB'], ['P OR ESC', 'PAUSE'],
      ['FIRE', 'AUTOMATIC'], ['ENERGY', 'RINGS AND ENERGY PICK-UPS'], ['RINGS', 'RAISE THE MULTIPLIER'],
      ['COINS', 'SCORE AND BONUS PICKUPS'], ['BOSS', 'EVERY 5TH WAVE'],
    ];
    let y = box.top + 30;
    for (const [key, what] of rows) {
      p.text(key, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 18, y, 'midleft');
      p.text(what, C.TEXT_TINY, C.WHITE, box.right - 18, y, 'midright');
      y += 38;
    }
  }

  private powerups(p: Painter, box: Rect): void {
    let y = box.top + 30;
    for (const kind of POWER_KINDS) {
      const info = POWERUPS[kind];
      p.imageCentered(IMG.powerup[kind], box.left + 34, y);
      p.text(info.name, C.TEXT_SMALL, info.color, box.left + 62, y, 'midleft');
      p.text(info.desc, C.TEXT_TINY, C.WHITE, box.right - 16, y, 'midright');
      y += 33;
    }
    p.imageCentered(IMG.ring[0], box.left + 34, y);
    p.text('RING', C.TEXT_SMALL, C.GREEN, box.left + 62, y, 'midleft');
    p.text('RAISE THE MULTIPLIER', C.TEXT_TINY, C.WHITE, box.right - 16, y, 'midright');
    y += 33;
    p.imageCentered(IMG.coin[0], box.left + 34, y);
    p.text('COIN', C.TEXT_SMALL, C.HIGHLIGHT, box.left + 62, y, 'midleft');
    p.text(`${C.COINS_PER_BONUS} FOR RAPID OR REPAIR`, C.TEXT_TINY, C.WHITE, box.right - 16, y, 'midright');
  }

  private enemies(p: Painter, box: Rect): void {
    const rows: [Tex, string, string][] = [
      [IMG.fighter, 'FIGHTER', 'DIVES AT YOU - LATER WAVES SHOOT'],
      [IMG.ace, 'ACE', 'FAST SPREAD SHOTS - DROPS A PICK-UP'],
      [IMG.drone[0], 'DRONE', 'WEAVES IN FORMATIONS'],
      [IMG.gunship[3], 'GUNSHIP', 'FIRES ROCKETS - ESCAPES IF IGNORED'],
    ];
    let y = box.top + 56;
    for (const [image, name, desc] of rows) {
      p.imageCentered(this.icon(name, image, 50, 66), box.left + 40, y);
      p.text(name, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 80, y - 10, 'midleft');
      p.text(desc, C.TEXT_TINY, C.WHITE, box.left + 80, y + 12, 'midleft');
      y += 92;
    }
  }

  private patrols(p: Painter, box: Rect): void {
    const rows: [C.PatrolKey, string][] = [
      ['dart', 'DIVES DIAGONALLY AND FIRES ONCE'],
      ['swift', 'WEAVES AND FIRES A THREE WAY FAN'],
      ['kite', 'LEAVES SPINNING FIREBALLS'],
      ['dreadnought', 'TWIN PODS FIRE IN TURNS'],
      ['carrier', 'LAUNCHES A PAIR OF DRONES'],
      ['warlord', 'FIRES ROTATING BURSTS'],
    ];
    rows.forEach(([key, desc], i) => {
      const y = box.top + 40 + i * 66;
      p.imageCentered(this.icon(key, IMG.patrol[key][0], 54, 55), box.left + 40, y);
      p.text(key.toUpperCase(), C.TEXT_SMALL, C.HIGHLIGHT, box.left + 80, y - 10, 'midleft');
      p.text(desc, C.TEXT_TINY, C.WHITE, box.left + 80, y + 12, 'midleft');
    });
  }

  private bosses(p: Painter, box: Rect): void {
    let y = box.top + 34;
    C.STAGES.forEach((stage, i) => {
      const boss = C.BOSSES[stage.boss];
      p.imageCentered(this.icon(boss.name, stage.boss === 'leviathan' ? IMG.leviathan.icon : IMG.boss[stage.boss][0], 65, 50), box.left + 46, y);
      p.text(boss.name, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 92, y - 17, 'midleft');
      p.text(`STAGE ${i + 1} - ${stage.name}`, C.TEXT_TINY, C.GREY, box.left + 92, y + 2, 'midleft');
      p.text(boss.about, C.TEXT_TINY, C.WHITE, box.left + 92, y + 17, 'midleft');
      y += 56;
    });
  }

  /** Scaled picture for a help page, made once. */
  private icon(name: string, image: Tex, w: number, h: number): Tex {
    let icon = helpIcons.get(name);
    if (!icon) helpIcons.set(name, icon = fitBox(image, w, h));
    return icon;
  }
}

// ------------------------------------------------------------------ credits ---

const CREDIT_LINES = [
  ['ORIGINAL GAME', 'GRADE 10 CS PROJECT'],
  ['ENGINE', 'PHASER'],
  ['FONT', 'KARMATIC ARCADE'],
  ['MUSIC', 'STAGE 1 THEME'],
];

class Credits extends MenuScreen {
  title = 'CREDITS';
  private assets: string[];     // authors of the free assets, read from resources/CREDITS.md

  constructor(app: App) {
    super(app, [], {});
    this.menu = new Menu([new Button('BACK', () => this.back())], C.HEIGHT - 70, 42, C.TEXT_MEDIUM, 280);
    this.assets = assets.assetCredits(app.scene).map((entry) => safe(entry).slice(0, 44)).slice(0, 8);
  }

  draw(p: Painter): void {
    this.drawBackground(p);
    p.text(this.title, C.TEXT_LARGE, C.WHITE, CX, 90);
    let y = 150;
    for (const [heading, text] of CREDIT_LINES) {
      p.text(heading, C.TEXT_TINY, C.GREY, CX, y);
      p.text(text, C.TEXT_SMALL, C.WHITE, CX, y + 20);
      y += 52;
    }
    p.text('FREE ART SOUND AND MUSIC', C.TEXT_TINY, C.GREY, CX, y);
    y += 22;
    for (const entry of this.assets) {
      p.text(entry, C.TEXT_TINY, C.WHITE, CX, y);
      y += 18;
    }
    p.text('FULL LIST IN RESOURCES - CREDITS.MD', C.TEXT_TINY, C.DARK_GREY, CX, y + 8);
    this.menu.draw(p, this.app.now);
  }
}

// -------------------------------------------------------------------- pause ---

export class PauseMenu extends MenuScreen {
  title = 'PAUSED';

  constructor(app: App, private game: GameScreen) {
    super(app, [
      new Button('RESUME', () => this.back(), 'BACK TO THE FIGHT - P OR ESC'),
      new Button('RESTART', () => this.restart(), 'START THIS DIFFICULTY OVER'),
      new Button('SETTINGS', () => app.push(new SettingsMenu(app, true)), 'SOUND AND DISPLAY'),
      new Button('HOW TO PLAY', () => app.push(new HowToPlay(app, true)), 'CONTROLS AND POWER-UPS'),
      new Button('MAIN MENU', () => this.toMenu(), 'ABANDON THIS RUN'),
    ], { top: 250, spacing: 42, overlay: true });
  }

  handleEvent(ev: GameEvent): void {
    if (ev.type === 'key' && ev.code === 'KeyP') this.back();
    else super.handleEvent(ev);
  }

  restart(): void {
    const g = this.game;
    this.app.push(new Confirm(this.app, 'RESTART THIS RUN?', () => {
      site.over(g, true);
      startGame(this.app, g.difficulty, g.startStage);
    }));
  }

  toMenu(): void {
    this.app.push(new Confirm(this.app, 'ABANDON THIS RUN?', () => {
      site.over(this.game, true);
      this.app.reset(new MainMenu(this.app));
    }));
  }

  draw(p: Painter): void {
    super.draw(p);
    const g = this.game;
    p.text(`${g.stageLabel}  ${C.STAGES[g.stage].name}`, C.TEXT_TINY, C.GREY, CX, 185);
    p.text(`SCORE ${g.score}`, C.TEXT_SMALL, C.GREY, CX, 205);
  }
}

// ---------------------------------------------------------------- game over ---

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-';
const SLOT_X = [0, 1, 2].map((i) => CX + (i - 1) * 46);     // the three initials
const SLOT_Y = 430;
const SAVE_BUTTON = Rect.centered(CX, 512, 150, 34);

/** Final score and stats, arcade-style initials for a high score, then retry or leave.
 *
 *  Initials: type letters, or use Up/Down to change the selected letter and
 *  Left/Right to move. Backspace steps back. Enter (or the SAVE button) saves.
 *  The mouse can click a letter, its arrows, or SAVE; the wheel changes a letter. */
export class GameOver extends MenuScreen {
  private entering: boolean;
  private name = ['A', 'A', 'A'];
  private cursor = 0;           // 0-2 = a letter, 3 = the SAVE button
  private rank = -1;

  constructor(app: App, private game: GameScreen) {
    super(app, [], { overlay: true });
    this.menu = new Menu([
      new Button('RETRY', () => this.retry(), 'SAME DIFFICULTY - R ALSO WORKS'),
      new Button('HIGH SCORES', () => app.push(new HighScores(app, this.rank)), 'SEE THE TABLE'),
      new Button('MAIN MENU', () => app.reset(new MainMenu(app)), 'BACK TO THE TITLE SCREEN'),
    ], 470, 42, C.TEXT_MEDIUM, 280);
    this.entering = save.qualifies(app.scores, game.score);
    assets.play('game_over');
  }

  /** True while the player is still typing initials for a new high score. */
  get enteringName(): boolean {
    return this.entering;
  }

  retry(): void {
    startGame(this.app, this.game.difficulty, this.game.startStage);
  }

  // -- initials --
  private cycle(slot: number, step: number): void {
    const letter = LETTERS.indexOf(this.name[slot]);
    this.name[slot] = LETTERS[(letter + step + LETTERS.length) % LETTERS.length];
    this.cursor = slot;
    assets.play('menu_move');
  }

  /** [letter, up arrow, down arrow] click areas for initial i. */
  private static slotRects(i: number): [Rect, Rect, Rect] {
    const x = SLOT_X[i];
    return [new Rect(x - 20, SLOT_Y - 20, 40, 40), new Rect(x - 16, SLOT_Y - 46, 32, 24), new Rect(x - 16, SLOT_Y + 22, 32, 24)];
  }

  handleEvent(ev: GameEvent): void {
    if (!this.entering) {
      if (ev.type === 'key' && ev.code === 'KeyR') this.retry();
      else if (!(ev.type === 'key' && BACK.includes(ev.code))) this.menu.handleEvent(ev);
      return;
    }
    if (ev.type === 'key') {
      this.key(ev);
    } else if (ev.type === 'down') {
      if (SAVE_BUTTON.contains(ev.x, ev.y)) {
        this.submit();
        return;
      }
      for (let i = 0; i < 3; i++) {
        const [letter, up, down] = GameOver.slotRects(i);
        if (up.contains(ev.x, ev.y)) this.cycle(i, 1);
        else if (down.contains(ev.x, ev.y)) this.cycle(i, -1);
        else if (letter.contains(ev.x, ev.y)) this.cursor = i;
      }
    } else if (ev.type === 'wheel' && this.cursor < 3) {
      this.cycle(this.cursor, ev.dir);
    }
  }

  private key(ev: { code: string; char: string }): void {
    const char = ev.char.toUpperCase();
    if (CONFIRM.includes(ev.code)) {
      this.submit();
    } else if (ev.code === 'Backspace' || ev.code === 'ArrowLeft') {
      this.cursor = Math.max(0, this.cursor - 1);     // the next letter typed replaces this one
    } else if (ev.code === 'ArrowRight') {
      this.cursor = Math.min(3, this.cursor + 1);
    } else if (ev.code === 'ArrowUp' || ev.code === 'ArrowDown') {
      if (this.cursor < 3) this.cycle(this.cursor, ev.code === 'ArrowUp' ? 1 : -1);
    } else if (char.length === 1 && LETTERS.includes(char) && this.cursor < 3) {
      this.name[this.cursor] = char;
      this.cursor += 1;                               // after the third letter: SAVE
      assets.play('menu_move');
    }
  }

  private submit(): void {
    const g = this.game;
    this.rank = save.insert(this.app.scores, this.name.join(''), g.score, g.wave, g.difficulty);
    this.app.save();
    this.entering = false;
    assets.play('menu_select');
  }

  // -- drawing --
  draw(p: Painter): void {
    p.dim(175);
    const g = this.game;
    p.text('GAME OVER', C.TEXT_TITLE, C.RED, CX, 110);
    p.text(`SCORE ${g.score}`, C.TEXT_MEDIUM, C.WHITE, CX, 170);
    const best = this.app.scores[0]?.score ?? 0;
    p.text(`BEST ${Math.max(best, g.score)}`, C.TEXT_SMALL, C.GREY, CX, 198);
    const alive = Math.floor(g.timeAlive);
    const stats: [string, string][] = [
      ['REACHED', `${g.stageLabel} WAVE ${g.wave}`], ['KILLS', String(g.kills)], ['COINS', String(g.coinsCollected)],
      ['BEST MULTIPLIER', `X${g.bestMultiplier.toFixed(1)}`], ['ACCURACY', `${g.accuracy} PCT`],
      ['TIME', `${Math.floor(alive / 60)}M ${alive % 60}S`],
    ];
    let y = 232;
    for (const [label, value] of stats) {
      p.text(label, C.TEXT_TINY, C.GREY, 110, y, 'midleft');
      p.text(value, C.TEXT_TINY, C.WHITE, 340, y, 'midright');
      y += 19;
    }
    if (!this.entering) {
      this.menu.draw(p, this.app.now);
      this.drawHint(p);
      return;
    }
    p.text('NEW HIGH SCORE', C.TEXT_MEDIUM, C.HIGHLIGHT, CX, 365);
    const blink = Math.floor(this.time * 3) % 2 === 0;
    this.name.forEach((ch, i) => {
      const selected = i === this.cursor;
      p.text(ch, C.TEXT_LARGE, selected ? C.HIGHLIGHT : C.WHITE, SLOT_X[i], SLOT_Y);
      const arrowColor = selected && blink ? C.HIGHLIGHT : C.DARK_GREY;
      p.arrow(arrowColor, SLOT_X[i], SLOT_Y - 34, -2, 6);
      p.arrow(arrowColor, SLOT_X[i], SLOT_Y + 34, 2, 6);
    });
    const onSave = this.cursor === 3;
    p.panel(SAVE_BUTTON, 200, onSave ? C.HIGHLIGHT : C.GREY);
    p.text('SAVE', C.TEXT_SMALL, onSave ? C.HIGHLIGHT : C.WHITE, SAVE_BUTTON.centerx, SAVE_BUTTON.centery);
    p.text('TYPE YOUR INITIALS OR USE THE ARROW KEYS', C.TEXT_TINY, C.GREY, CX, 556);
    p.text('BACKSPACE FIXES A LETTER - ENTER SAVES', C.TEXT_TINY, C.GREY, CX, 574);
  }
}
