/** The How to Play screen. */
import type { App } from './app';
import * as assets from './assets';
import { IMG, POWER_KINDS } from './assets';
import * as C from './config';
import { Rect, type Tex, fitBox } from './gfx';
import { MenuScreen } from './menuScreen';
import type { Painter } from './painter';
import { POWERUPS } from './pickups';
import { type GameEvent, NAV_LEFT, NAV_RIGHT } from './ui';

const CX = C.WIDTH / 2;

const PAGES = ['CONTROLS', 'POWER-UPS', 'ENEMIES', 'PATROLS', 'BOSSES'];

const helpIcons = new Map<string, Tex>();     // scaled enemy and boss pictures, made once

/** Pages: controls, power-ups, enemies, patrols and bosses. Left/Right turns pages. */
export class HowToPlay extends MenuScreen {
  private page = 0;

  constructor(app: App, overlay = false) {
    super(app, overlay);
    this.backButton(C.HEIGHT - 70);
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
      ['X OR B', 'DROP A BOMB'], ['P OR ESC', 'PAUSE'], ['Q', 'AUTOPLAY - MOVE TO TAKE OVER'],
      ['FIRE', 'AUTOMATIC'], ['ENERGY', 'RINGS AND ENERGY PICK-UPS'], ['RINGS', 'RAISE THE MULTIPLIER'],
      ['COINS', 'SCORE AND BONUS PICKUPS'], ['BOSS', 'EVERY 5TH WAVE'],
    ];
    let y = box.top + 30;
    for (const [key, what] of rows) {
      p.text(key, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 18, y, 'midleft');
      p.text(what, C.TEXT_TINY, C.WHITE, box.right - 18, y, 'midright');
      y += 35;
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
    this.planes(p, box, 92, [
      [IMG.fighter, 'FIGHTER', 'DIVES AT YOU - LATER WAVES SHOOT'],
      [IMG.ace, 'ACE', 'FAST SPREAD SHOTS - DROPS A PICK-UP'],
      [IMG.drone[0], 'DRONE', 'WEAVES IN FORMATIONS'],
      [IMG.gunship[3], 'GUNSHIP', 'FIRES ROCKETS - ESCAPES IF IGNORED'],
    ]);
  }

  private patrols(p: Painter, box: Rect): void {
    const { dart, swift, kite, dreadnought, carrier, warlord } = IMG.patrol;
    this.planes(p, box, 64, [
      [dart[0], 'DART', 'DIVES DIAGONALLY AND FIRES ONCE'],
      [swift[0], 'SWIFT', 'WEAVES AND FIRES A THREE WAY FAN'],
      [kite[0], 'KITE', 'LEAVES SPINNING FIREBALLS'],
      [dreadnought[0], 'DREADNOUGHT', 'TWIN PODS FIRE IN TURNS'],
      [carrier[0], 'CARRIER', 'LAUNCHES A PAIR OF DRONES'],
      [warlord[0], 'WARLORD', 'FIRES ROTATING BURSTS'],
    ]);
    p.text('FULL SIZE CARRIERS AND WARLORDS STOP TO FIGHT', C.TEXT_TINY, C.ORANGE, CX, box.bottom - 38);
  }

  /** Rows of a picture, a name and what it does, `step` px apart. */
  private planes(p: Painter, box: Rect, step: number, rows: [Tex, string, string][]): void {
    rows.forEach(([image, name, about], i) => {
      const y = box.top + 10 + Math.round(step * (i + 0.5));
      p.imageCentered(this.icon(name, image, 54, Math.min(66, step - 8)), box.left + 40, y);
      p.text(name, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 80, y - 10, 'midleft');
      p.text(about, C.TEXT_TINY, C.WHITE, box.left + 80, y + 12, 'midleft');
    });
  }

  private bosses(p: Painter, box: Rect): void {
    const rows = C.STAGES.flatMap(({ name, boss, midboss }, i) => {
      const last = { key: boss, where: `STAGE ${i + 1} - ${name}` };
      return midboss ? [{ key: midboss, where: `STAGE ${i + 1} HALFWAY - ${name}` }, last] : [last];
    });
    let y = box.top + 32;
    for (const { key, where } of rows) {
      const boss = C.BOSSES[key];
      const picture = key === 'leviathan' || key === 'rampart' ? IMG[key].icon : IMG.boss[key][0];
      p.imageCentered(this.icon(boss.name, picture, 65, 46), box.left + 46, y);
      p.text(boss.name, C.TEXT_SMALL, C.HIGHLIGHT, box.left + 92, y - 16, 'midleft');
      p.text(where, C.TEXT_TINY, C.GREY, box.left + 92, y + 1, 'midleft');
      p.text(boss.about, C.TEXT_TINY, C.WHITE, box.left + 92, y + 15, 'midleft');
      y += 50;
    }
  }

  /** Scaled picture for a help page, made once. */
  private icon(name: string, image: Tex, w: number, h: number): Tex {
    let icon = helpIcons.get(name);
    if (!icon) helpIcons.set(name, icon = fitBox(image, w, h));
    return icon;
  }
}
