/** Plane War - entry point. Starts Phaser, shows a loading bar while the files
 *  arrive, then runs the game loop: input, update the top screen, draw everything. */
import Phaser from 'phaser';
import { App } from './app';
import * as assets from './assets';
import { HEIGHT, MAX_DT, WIDTH } from './config';
import * as gfx from './gfx';
import * as live from './live';
import { Painter } from './painter';
import { MainMenu } from './screens';
import type { GameEvent } from './ui';

/** Loading screen: fetches every picture and sound, and the game font. */
class Loading extends Phaser.Scene {
  private font: Promise<void> = Promise.resolve();

  constructor() {
    super('loading');
  }

  preload(): void {
    const frame = this.add.graphics();
    frame.lineStyle(2, 0xffffff).strokeRect(WIDTH / 2 - 102, HEIGHT / 2 - 8, 204, 16);
    const fill = this.add.graphics();
    this.load.on('progress', (done: number) => {
      fill.clear().fillStyle(0xffdc3c).fillRect(WIDTH / 2 - 100, HEIGHT / 2 - 6, 200 * done, 12);
    });
    this.font = assets.loadFont();
    assets.queueFiles(this);
  }

  create(): void {
    this.font.then(() => this.scene.start('game'));
  }
}

// Keys the game uses: stop the browser scrolling the page or stealing them.
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace', 'Enter']);

/** The game: one Phaser scene that runs the app's stack of screens. */
class Game extends Phaser.Scene {
  private app!: App;
  private painter!: Painter;
  private events_: GameEvent[] = [];

  constructor() {
    super('game');
  }

  create(): void {
    assets.buildPictures(this);
    this.app = new App(this);
    assets.initSounds(this, this.app.settings.sfx_volume);
    assets.startMusicLoading(this);
    this.painter = new Painter(this);
    this.listen();
    if (!live.resume(this.app)) this.app.push(new MainMenu(this.app));    // carry on a run from another tab, if asked
    // Handy when testing from the browser console.
    const hooks = window as unknown as Record<string, unknown>;
    hooks.planeWar = this.app;
    if (import.meta.env.DEV) hooks.planeWarDev = { IMG: assets.IMG, gfx };
  }

  private listen(): void {
    const app = this.app;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Meta') app.keys.clear();      // macOS never reports keys released while Cmd is down
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      app.keys.add(e.code);
      if (!e.repeat) this.events_.push({ type: 'key', code: e.code, char: e.key });
    });
    window.addEventListener('keyup', (e) => app.keys.delete(e.code));
    window.addEventListener('blur', () => app.focusLost());
    window.addEventListener('focus', () => app.guardClicks());    // the click that refocuses the window isn't for us
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) app.focusLost();
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.events_.push({ type: 'move', x: p.x, y: p.y }));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.button !== 0) return;
      this.events_.push({ type: 'move', x: p.x, y: p.y });       // a tap has no hover before it
      this.events_.push({ type: 'down', x: p.x, y: p.y });
    });
    this.input.on('wheel', (p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      if (dy !== 0) this.events_.push({ type: 'wheel', dir: dy < 0 ? 1 : -1, x: p.x, y: p.y });
    });
  }

  update(time: number, delta: number): void {
    const app = this.app;
    app.now = time;
    app.fps = this.game.loop.actualFps;
    const events = this.events_;
    this.events_ = [];
    for (const ev of events) app.handle(ev);
    const dt = Math.min(delta / 1000, MAX_DT);
    app.top?.update(dt);
    live.autosave(app, dt);
    app.draw(this.painter);
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: WIDTH,
  height: HEIGHT,
  backgroundColor: '#05070f',
  pixelArt: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [Loading, Game],
});
