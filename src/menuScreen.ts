/** What every menu screen is built on: the moving background, a title and a menu. */
import { type App, Screen } from './app';
import * as assets from './assets';
import { IMG } from './assets';
import * as C from './config';
import { Anim } from './entity';
import { type Tex, rand, randInt } from './gfx';
import type { Painter } from './painter';
import { BACK, Button, type GameEvent, Menu } from './ui';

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

interface Layout { top?: number; spacing?: number; size?: number; width?: number; }

/** A titled screen with a keyboard/mouse menu. Esc/Backspace goes back. Each one calls
 *  setMenu() when it is made. */
export class MenuScreen extends Screen {
  title = '';
  menu!: Menu;
  time = 0;

  constructor(app: App, overlay = false) {
    super(app);
    this.overlay = overlay;
  }

  protected setMenu(items: Button[], { top = 250, spacing = 42, size = C.TEXT_MEDIUM, width = 280 }: Layout = {}): void {
    this.menu = new Menu(items, top, spacing, size, width);
  }

  /** For a screen with nothing to choose. */
  protected backButton(top: number): void {
    this.setMenu([new Button('BACK', () => this.back())], { top });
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
