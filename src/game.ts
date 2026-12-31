/** The game itself: waves, collisions, scoring and screen effects. */
import { type App, Screen } from './app';
import * as assets from './assets';
import { IMG, POWER_KINDS, type PowerKind } from './assets';
import { Autopilot } from './autopilot';
import { Boss, StageBoss } from './bosses';
import * as C from './config';
import { Effect, Particles } from './effects';
import { Ace, Drone, type Enemy, Fighter, Flagship, Gunship, Patrol } from './enemies';
import { touching } from './entity';
import { Rect, Vec, clamp, flashOf, rand, randInt, roundHalfEven as round, shadowOf, type Tex } from './gfx';
import { HudFade, drawHud } from './hud';
import { Beam, Leviathan, SinkingHull, overHull } from './leviathan';
import type { Painter } from './painter';
import { POWERUPS, PowerUp, Ring } from './pickups';
import { type HitResult, Player, touchingCore } from './player';
import { Rampart, RampartWreck } from './rampart';
import { GameOver, PauseMenu } from './screens';
import { Bullet, EnemyShot, Fireball, Missile, PatternShot, Rocket, type Swirl } from './shots';
import * as site from './site';
import { type GameEvent, NAV_DOWN, NAV_LEFT, NAV_RIGHT, NAV_UP } from './ui';
import { type Hulk, ShipGun, Warship } from './warship';
import { type Plan, type SpawnKind, bossOf, buildWave } from './waves';

const SCREEN = new Rect(0, 0, C.WIDTH, C.HEIGHT);
const CX = C.WIDTH / 2, CY = C.HEIGHT / 2;
// Seconds of autoplay a run may have before it stops counting: Q is easy to hit by accident.
const AUTO_GRACE = 1.0;
const AUTO_COST = 'SCORE WILL NOT BE SAVED';
const FLY_KEYS = [...NAV_UP, ...NAV_DOWN, ...NAV_LEFT, ...NAV_RIGHT];      // (the menus use the same ones)

interface Banner { title: string; sub: string; color: C.RGB; left: number; }
interface Popup { text: string; color: C.RGB; x: number; y: number; left: number; }
const alive = <T extends { alive: boolean }>(list: T[]): T[] => list.filter((item) => item.alive);

export class GameScreen extends Screen {
  readonly difficulty: C.Difficulty;
  private mods: C.Mods;
  player: Player;
  private bullets: Bullet[] = [];
  private missiles: Missile[] = [];
  enemies: Enemy[] = [];
  shots: EnemyShot[] = [];          // enemy orbs, fireballs and rockets
  private turn: { enemy: Enemy; from: Vec; dt: number } | null = null;     // who is moving and firing now, and where it was
  rings: Ring[] = [];
  powerups: PowerUp[] = [];
  private hulks: Hulk[] = [];               // a boss made of parts, going down
  private effects: Effect[] = [];
  private particles = new Particles();
  private popups: Popup[] = [];

  score = 0;
  kills = 0;
  coinsCollected = 0;
  private lootIndex = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  multiplier = 1.0;
  bestMultiplier = 1.0;
  multHold = 0;                             // seconds before the multiplier starts to fall
  private ringStep = 0;                     // pitch of the next ring sound
  private ringStepTimer = 0;
  timeAlive = 0;
  private fireTimer = 0;
  private missileTimer = 0;
  private hitSoundTimer = 0;
  private bombLockout = 0;
  private hitstop = 0;
  private shake = 0;
  private flash = 0;
  private hurtFlash = 0;
  private muzzle = 0;
  private shockwave: { centre: Vec; radius: number; hit: Set<Enemy> } | null = null;
  private bgY = 0;
  private bgIndex: number;                  // which stage's map is scrolling
  private fade = 0;                         // black overlay while changing stage (0-1)
  private enemySoundTimer = 0;
  wave: number;
  private plan: Plan = [];                  // the enemies still to come in this wave
  private waveTime = 0;
  private breakTimer = 0;
  private sinceDrop = 0;                    // for the pity timer
  private banner: Banner | null = null;
  boss: Boss | null = null;
  bossGhost = 0;                            // boss bar's lagging "damage" segment
  private deadTimer: number | null = null;  // counts down after the player explodes
  private milestone = 0;                    // score / site.MILESTONE, last told to the site

  hudFade = new HudFade();                  // the console fades while the plane is over it

  private pilot: Autopilot | null = null;   // flies the plane while autoplay is on
  /** Seconds it has flown in this run, and whether that was more than a slip: no high score, no stage unlocked. */
  readonly auto = { time: 0, used: false };

  /** `startAuto`: autoplay was chosen for this run on the difficulty screen. */
  constructor(app: App, difficulty: C.Difficulty, readonly startStage = 0, public startAuto = false) {
    super(app);
    this.difficulty = difficulty in C.DIFFICULTIES ? difficulty : 'normal';
    this.mods = C.DIFFICULTIES[this.difficulty];
    this.player = new Player(this.mods.bombs, this.mods.invuln, this.mods.regen);
    this.bgIndex = startStage;
    // Starting on a later stage: begin at its first wave with the gun you'd have by then.
    this.wave = startStage * C.BOSS_EVERY;
    this.player.weapon = C.expectedLevel(this.wave + 1);
    if (startAuto) this.pilot = new Autopilot();
    this.nextWave();
  }

  /** The computer flies the plane. The player can take over at any moment by moving. */
  get autoplay(): boolean {
    return this.pilot !== null;
  }

  set autoplay(on: boolean) {
    if (on === this.autoplay) return;
    this.pilot = on ? new Autopilot() : null;
    this.popups = this.popups.filter(({ text }) => text !== AUTO_COST);
    if (on && !this.autoplayed) this.popup(AUTO_COST, C.ORANGE, CX, CY + 40, 2);
  }

  get autoplayed(): boolean {
    return this.auto.used;
  }

  /** Should the next try start on autoplay? Only if that was the choice and it is still on. */
  get autoAgain(): boolean {
    return this.startAuto && this.autoplay;
  }

  // ---------------------------------------------------------- screen hooks ---
  enter(): void {
    // A run carried over during the boss warning has no boss yet, only its place in the plan.
    const bossTime = this.boss || this.plan.some(([, kind]) => kind === 'boss' || kind === 'midboss');
    this.app.playMusic(bossTime ? 'boss' : C.STAGES[this.stage].music);
  }

  focusLost(): void {
    this.pause();
  }

  pause(): void {
    if (this.deadTimer === null) this.app.push(new PauseMenu(this.app, this));
  }

  handleEvent(ev: GameEvent): void {
    if (ev.type !== 'key' || this.deadTimer !== null) return;
    if (ev.code === 'KeyP' || ev.code === 'Escape') this.pause();
    else if (ev.code === 'KeyX' || ev.code === 'KeyB') this.bomb();
    else if (ev.code === 'KeyQ') {
      this.autoplay = !this.autoplay;
      assets.play('menu_select');
    } else if (this.autoplay && FLY_KEYS.includes(ev.code)) this.autoplay = false;     // a key already held sends nothing new
  }

  /** Is the computer flying right now? Not while the plane goes down or a menu is open. */
  get autoFlying(): boolean {
    return this.autoplay && this.deadTimer === null && this.app.top === this;
  }

  get accuracy(): number {
    return round(100 * this.shotsHit / Math.max(1, this.shotsFired));
  }

  /** Index into C.STAGES for the current wave (stages repeat after the last one). */
  get stage(): number {
    return Math.floor((Math.max(1, this.wave) - 1) / C.BOSS_EVERY) % C.STAGES.length;
  }

  /** How many times the run has already gone through every stage. */
  get loop(): number {
    return Math.floor((Math.max(1, this.wave) - 1) / (C.BOSS_EVERY * C.STAGES.length));
  }

  get stageLabel(): string {
    return `STAGE ${this.stage + 1}-${(Math.max(1, this.wave) - 1) % C.BOSS_EVERY + 1}`;
  }

  get enemyHp(): number {
    return this.mods.hp * (1 + C.LOOP_HP * this.loop);
  }

  get shotSpeed(): number {
    return this.mods.shot_speed * (1 + C.LOOP_SHOT_SPEED * this.loop);
  }

  /** How fast Fighters and patrols fly. On Easy they are slower, just like the shots; they are never faster. */
  get flightSpeed(): number {
    return Math.min(1, this.shotSpeed);
  }

  /** Score for something worth `base`, after the multiplier and difficulty. */
  private points(base: number): number {
    return round(base * this.multiplier * this.mods.score);
  }

  /** The wave that ends the stage. (A mid-boss comes in an ordinary one.) */
  private get bossWave(): boolean {
    return this.wave % C.BOSS_EVERY === 0;
  }

  // --------------------------------------------------------------- waves ---
  private nextWave(): void {
    this.wave += 1;
    this.waveTime = 0;
    this.plan = buildWave(this.wave);
    const stage = C.STAGES[this.stage], boss = bossOf(this.wave);
    if (this.bgIndex !== this.stage) {                    // entering a new stage: its map
      this.bgIndex = this.stage;
      this.bgY %= IMG.backgrounds[this.bgIndex].h;
    }
    if ((this.wave - 1) % C.BOSS_EVERY === 0) {           // first wave of a stage
      const loop = this.loop ? ` - LOOP ${this.loop + 1}` : '';
      this.banner = { title: `STAGE ${this.stage + 1}`, sub: stage.name + loop, color: C.HIGHLIGHT, left: 3.0 };
      this.app.playMusic(stage.music);
      assets.preloadMusic('boss');
      assets.play('wave');
      if (this.timeAlive > 0) site.progress(this, `Reached stage ${this.stage + 1}, ${stage.name}${loop.toLowerCase()}`);
    } else if (boss) {
      const { name, about } = C.BOSSES[boss];
      this.banner = { title: 'WARNING', sub: `${name} APPROACHING`, color: C.RED, left: 3.0 };
      assets.play('boss_warning');
      this.app.playMusic('boss');
      if (this.bossWave) assets.preloadMusic(C.STAGES[(this.stage + 1) % C.STAGES.length].music);
      if (this.timeAlive > 0) site.progress(this, `The ${this.bossWave ? '' : 'mid-'}boss ${name} is coming (${about.toLowerCase()})`);
    } else {
      this.banner = { title: `WAVE ${this.wave}`, sub: 'GET READY', color: C.WHITE, left: 2.0 };
      assets.play('wave');
      if (this.timeAlive > 0) site.progress(this, `Wave ${this.wave} begins`);
    }
  }

  private spawn(kind: SpawnKind): void {
    const hp = this.enemyHp;
    switch (kind) {
      case 'fighter': {
        const shoots = Math.random() < this.mods.shooters * C.fighterShoots(this.wave);
        this.enemies.push(new Fighter(rand(40, C.WIDTH - 40), round(C.FIGHTER.hp * hp), shoots));
        break;
      }
      case 'vee': {
        const { speed, side, back } = C.VEE;
        const x = rand(52 + side, C.WIDTH - 52 - side);
        for (const wing of [-1, 0, 1]) {
          const fighter = new Fighter(x + wing * side, round(C.FIGHTER.hp * hp), !wing && Math.random() < this.mods.shooters, speed);
          if (wing) fighter.pos.y -= back;
          this.enemies.push(fighter);
        }
        break;
      }
      case 'wall': {
        const { speed, columns, gap, first_x, step } = C.WALL;
        const open = randInt(0, columns - gap);
        for (let i = 0; i < columns; i++) {
          if (i < open || i >= open + gap) this.enemies.push(new Fighter(first_x + i * step, round(C.FIGHTER.hp * hp), false, speed));
        }
        break;
      }
      case 'ace':
        this.enemies.push(new Ace(round(C.ACE.hp * hp), Math.random() < 0.5));
        break;
      case 'drones': {
        const x = rand(90, C.WIDTH - 90);
        const droneHp = Math.max(1, round(C.DRONE.hp * hp));
        const vShape = Math.random() < 0.5;
        for (let i = 0; i < 5; i++) {
          const offset = vShape ? (i - 2) * 26 : 0;
          this.enemies.push(new Drone(x + offset, -40 - (vShape ? Math.abs(i - 2) : i) * 38, droneHp, i * 0.6));
        }
        break;
      }
      case 'gunship': {
        const growth = Math.min(1.5, 1 + 0.05 * (this.wave - 3));
        this.enemies.push(new Gunship(rand(80, C.WIDTH - 80), round(C.GUNSHIP.hp * hp * growth)));
        break;
      }
      case 'dart': case 'kite': case 'swift': case 'dreadnought': case 'carrier': case 'warlord':
        this.enemies.push(new Patrol(kind, rand(92, C.WIDTH - 92), round(C.PATROLS[kind].hp * hp)));
        break;
      case 'flagCarrier': case 'flagWarlord': {
        const growth = 1 + C.FLAGSHIP.growth * (this.stage - 1);
        this.enemies.push(new Flagship(kind === 'flagCarrier' ? 'carrier' : 'warlord', round(C.FLAGSHIP.hp * hp * growth),
          C.STAGES[this.stage].boss === 'leviathan'));
        break;
      }
      case 'boss': case 'midboss': {
        const boss = bossOf(this.wave);
        if (boss) this.spawnBoss(boss, hp);
        break;
      }
      default:
        kind satisfies never;       // a kind without a case above doesn't compile
    }
  }

  private spawnBoss(key: C.BossKey, hp: number): void {
    if (key === 'leviathan' || key === 'rampart') {
      const ship = this.boss = key === 'rampart' ? new Rampart(hp) : new Leviathan(hp);
      this.enemies.push(ship, ...ship.guns());
      if (ship instanceof Leviathan) this.sectionBanner(ship);
    } else {
      this.boss = new StageBoss(key, round(C.BOSSES[key].hp * hp));
      this.enemies.push(this.boss);
    }
    this.bossGhost = this.boss.maxHp;
  }

  /** A drone or a Dart from a bay, a hangar or from under a Carrier. */
  launchEscort(port: Vec, side: number, dart: boolean, lift = false): void {
    const hp = Math.max(1, round((dart ? C.PATROLS.dart.hp : C.DRONE.hp) * this.enemyHp));
    const x = clamp(port.x, 40, C.WIDTH - 40);          // drones sway from side to side
    const unit = dart ? new Patrol('dart', port.x, hp)
      : new Drone(x, port.y, hp, side < 0 ? Math.PI : 0, lift);
    unit.pos.y = port.y;
    unit.sync();
    this.enemies.push(unit);
  }

  private runDirector(dt: number): void {
    if (this.deadTimer !== null) return;
    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      if (this.bossWave && this.breakTimer < 0.6) {
        this.fade = 1 - Math.max(0, this.breakTimer) / 0.6;     // fade out before the next stage
      }
      if (this.breakTimer <= 0) this.nextWave();
      return;
    }
    this.waveTime += dt;
    this.sinceDrop += dt;
    while (this.plan.length && this.plan[0][0] <= this.waveTime) this.spawn(this.plan.shift()![1]);
    if (!this.plan.length && !this.enemies.length) {
      const bonus = round(250 * this.wave * this.mods.score);
      this.score += bonus;
      const left = this.hulks.length ? this.hulks[0].lasts : C.WAVE_BREAK + (this.bossWave ? 1.5 : 0);
      const boss = bossOf(this.wave);
      this.banner = {
        title: this.bossWave ? 'BOSS DOWN' : boss ? `${C.BOSSES[boss].name} DOWN` : 'WAVE CLEAR', sub: `BONUS ${bonus}`,
        color: boss ? C.HIGHLIGHT : C.GREEN, left,
      };
      this.breakTimer = left;
    }
  }

  // -------------------------------------------------------------- firing ---
  private firePlayer(dt: number): void {
    const p = this.player;
    const interval = C.FIRE_INTERVAL * (p.rapid > 0 ? C.RAPID_FIRE_MULT : 1);
    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      this.fireTimer = Math.max(0, this.fireTimer + interval);
      const pattern = C.WEAPON_PATTERNS[p.weapon];
      const volley = Math.floor(this.shotsFired / pattern.length);
      for (const [dx, angle] of pattern) {
        // POWER adds ammo to the existing streams. The starter gun stays classic.
        let ammo: C.Ammo = 'bolt';
        if (p.weapon === 5 && dx === 0) ammo = 'lance';
        else if (p.weapon >= 3 && angle !== 0) ammo = 'wave';
        else if (p.weapon >= 4 && Math.abs(dx) === 15) ammo = 'burst';
        else if (p.weapon >= 2 && volley % 3 === 2) ammo = 'lance';
        this.bullets.push(new Bullet(p.pos.x + dx, p.rect.top + 8, angle, ammo));
        this.shotsFired += 1;
      }
      this.muzzle = 0.04;
      assets.play('shoot');
    }
    if (p.missiles > 0) {
      this.missileTimer -= dt;
      if (this.missileTimer <= 0) {
        this.missileTimer = C.MISSILE_INTERVAL;
        for (const side of [-1, 1]) this.missiles.push(new Missile(p.pos.x + side * 14, p.pos.y, side));
        assets.play('rocket');
      }
    }
  }

  /** Enemy fire sounds at most ~16 times a second, however many guns are firing. */
  private enemySound(name: assets.Sfx): void {
    if (this.enemySoundTimer <= 0) {
      this.enemySoundTimer = 0.06;
      assets.play(name);
    }
  }

  /** The velocity of an enemy shot, after the difficulty. If the enemy itself is flying that
   *  way, the shot is always SHOT_LEAD faster than it (less on Easy, where all is slower), or
   *  it would keep up with its own fire. */
  private shotVelocity(kind: keyof typeof C.SHOT_SPEEDS, angle: number): Vec {
    const way = Vec.polar(1, angle);
    let speed = C.SHOT_SPEEDS[kind] * this.shotSpeed;
    if (this.turn && this.turn.dt > 0) {
      const moved = this.turn.enemy.pos.minus(this.turn.from);
      speed = Math.max(speed, (moved.x * way.x + moved.y * way.y) / this.turn.dt + C.SHOT_LEAD * this.flightSpeed);
    }
    return way.times(speed);
  }

  /** Enemy orbs: straight down, `aimed` at the player or at an angle (degrees), fanned by `spread`. */
  fireOrbs(pos: Vec, count = 1, spread = 0, aimed: boolean | number = false): void {
    if (this.deadTimer !== null) return;
    let angle = typeof aimed === 'number' ? aimed : 90;      // 90 is straight down: screen y points down
    if (aimed === true) {
      const toPlayer = this.player.pos.minus(pos);
      if (toPlayer.lengthSq() > 0) angle = toPlayer.angle();
    }
    for (let i = 0; i < count; i++) {
      this.shots.push(new EnemyShot(pos, this.shotVelocity('orb', angle + (i - (count - 1) / 2) * spread), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  firePattern(pos: Vec, kind: C.Hazard, angle: number, bend = 1): void {
    if (this.deadTimer !== null) return;
    this.shots.push(new PatternShot(pos, this.shotVelocity(kind, angle), kind, bend));
    this.enemySound('enemy_shoot');
  }

  /** A wall of shards right across the screen, except in the lanes that are `open`. */
  fireWall(y: number, open: (lane: number) => boolean): void {
    const { count, first_x, step } = C.LANES;
    for (let lane = 0; lane < count; lane++) {
      if (!open(lane)) this.firePattern(new Vec(first_x + lane * step, y), 'shard', 90);
    }
  }

  fireRing(pos: Vec, count: number): void {
    if (this.deadTimer !== null) return;
    const start = rand(0, 360);
    for (let i = 0; i < count; i++) {
      this.shots.push(new EnemyShot(pos, this.shotVelocity('ring', start + i * 360 / count), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  /** One step of a spiral: `arms` orbs evenly spaced, starting at `angle`. */
  fireSpiral(pos: Vec, angle: number, arms: number): void {
    if (this.deadTimer !== null) return;
    for (let i = 0; i < arms; i++) {
      this.shots.push(new EnemyShot(pos, this.shotVelocity('spiral', angle + i * 360 / arms), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  private fireball(pos: Vec, angle: number, swirl: Swirl): void {
    this.shots.push(new Fireball(pos, Vec.polar(C.SHOT_SPEEDS.fireball * this.shotSpeed, angle), C.ORB_DAMAGE, swirl));
  }

  /** A wave of slow fireballs: `count` fanning down and outward from each wing of `unit`.
   *  These are left hanging in the air, so they don't have to outrun it. Each rolls off its
   *  wing: clockwise from the right one, the other way from the left. */
  fireFireballs(unit: Enemy, count: number): void {
    if (this.deadTimer !== null) return;
    const f = C.BOSS_FIREBALLS;
    const [inner, outer] = f.fan;
    for (const side of [-1, 1]) {
      const wing = unit.pos.plus(side * unit.rect.w * 0.4, unit.rect.h * 0.15);
      for (let i = 0; i < count; i++) {
        const off = inner + (outer - inner) * (count > 1 ? i / (count - 1) : 0.5);
        // 90 degrees is straight down. A boss's wings reach the edges of the screen, so its
        // fireballs fan inward: outward they would be gone at once.
        const angle = unit.size === 'boss' ? 90 + side * (off - 12) : 90 - side * off;
        this.fireball(wing, angle, side < 0 ? -1 : 1);
      }
    }
    this.enemySound('enemy_shoot');
  }

  /** Fireballs lobbed at the player or along `aim` (degrees), fanned by `spread`. Each rolls the way it flies. */
  lobFireballs(pos: Vec, count = 1, spread = 0, aim?: number): void {
    if (this.deadTimer !== null) return;
    if (aim === undefined) {
      const toPlayer = this.player.pos.minus(pos);
      aim = toPlayer.lengthSq() > 0 ? toPlayer.angle() : 90;
    }
    for (let i = 0; i < count; i++) {
      const angle = aim + (i - (count - 1) / 2) * spread;
      this.fireball(pos, angle, Math.cos(angle * Math.PI / 180) < 0 ? -1 : 1);
    }
    this.enemySound('enemy_shoot');
  }

  /** A ring of fireballs that opens slowly, all of them swirling the same way. */
  fireSwirl(pos: Vec, count: number, swirl: Swirl): void {
    if (this.deadTimer !== null) return;
    const start = rand(0, 360);
    for (let i = 0; i < count; i++) this.fireball(pos, start + i * 360 / count, swirl);
    this.enemySound('enemy_shoot');
  }

  fireRocket(pos: Vec, homing = 0): void {
    if (this.deadTimer !== null) return;
    const toPlayer = this.player.pos.minus(pos);
    const angle = toPlayer.lengthSq() > 0 ? toPlayer.angle() : 90;
    this.shots.push(new Rocket(pos, this.shotVelocity('rocket', angle), C.ROCKET_DAMAGE, homing));
    this.enemySound('rocket');
  }

  /** A beam straight down from `pos`, after a second's warning. Leviathan's follow its `bow` as it rocks. */
  fireBeam(pos: Vec, bow = pos.y): void {
    if (this.deadTimer !== null) return;
    this.shots.push(new Beam(pos, bow - pos.y));
    this.enemySound('enemy_shoot');
  }

  /** Leviathan's core blows its heat off: it burns a plane that is this close. */
  heatBurst(pos: Vec, range: number, damage: number): void {
    if (this.deadTimer !== null) return;
    this.effects.push(new Effect(IMG.blast_xl, pos.x, pos.y, 0.03));
    this.particles.burst(pos.x, pos.y, C.ORANGE, 40, 330, 0.4);
    this.addShake(6);
    this.enemySound('explode_big');
    if (this.player.pos.distSq(pos) < range ** 2) this.hitPlayer(damage);
  }

  // ---------------------------------------------------------------- bomb ---
  private bomb(): void {
    const p = this.player;
    if (this.bombLockout > 0) return;
    if (p.bombs <= 0) {
      assets.play('menu_back');
      return;
    }
    p.bombs -= 1;
    p.invuln = Math.max(p.invuln, C.BOMB_INVULN);
    this.bombLockout = C.BOMB_LOCKOUT;
    this.flash = 0.25;
    this.addShake(14);
    assets.play('bomb');
    this.shockwave = { centre: p.pos.clone(), radius: 0, hit: new Set() };
    this.effects.push(new Effect(IMG.blast_xl, p.pos.x, p.pos.y, 0.04));
  }

  /** The bomb's ring grows from the plane; shots vanish and on-screen enemies
   *  are hit (once each) the moment it reaches them. */
  private updateShockwave(dt: number): void {
    const wave = this.shockwave;
    if (!wave) return;
    wave.radius += C.SHOCKWAVE_RADIUS / C.SHOCKWAVE_TIME * dt;
    const r2 = wave.radius * wave.radius;
    const c = wave.centre;
    for (const shot of this.shots) {
      if (shot.alive && shot.pos.distSq(c) <= r2) {
        this.particles.burst(shot.pos.x, shot.pos.y, C.HIGHLIGHT, 3, 80, 0.3);
        shot.kill();
      }
    }
    for (const enemy of [...this.enemies]) {
      const r = enemy.rect;
      if (!enemy.alive || wave.hit.has(enemy) || !r.overlaps(SCREEN)) continue;
      const nx = clamp(c.x, r.left, r.right), ny = clamp(c.y, r.top, r.bottom);
      if ((nx - c.x) ** 2 + (ny - c.y) ** 2 <= r2) {
        wave.hit.add(enemy);
        this.hurtEnemy(enemy, enemy instanceof StageBoss ? Math.max(C.BOMB_DAMAGE, round(enemy.maxHp * C.BOMB_BOSS_SHARE)) : C.BOMB_DAMAGE);
      }
    }
    if (wave.radius >= C.SHOCKWAVE_RADIUS) this.shockwave = null;
  }

  // ---------------------------------------------------------- collisions ---
  private collide(): void {
    const enemies = [...this.enemies];
    for (const bullet of this.bullets) {
      if (!bullet.alive || bullet.exploding) continue;
      const target = enemies.find((e) => e.alive && touching(bullet, e));
      if (!target) continue;
      bullet.explode();
      this.shotsHit += 1;
      this.hurtEnemy(target, bullet.damage);
      if (bullet.ammo !== 'burst') continue;
      this.particles.burst(bullet.pos.x, bullet.pos.y, C.HIGHLIGHT, 8, 125, 0.18);
      for (const other of enemies) {
        if (other !== target && other.alive && other.pos.distSq(bullet.pos) < 65 ** 2) this.hurtEnemy(other, 2);
      }
    }
    for (const missile of this.missiles) {
      if (!missile.alive) continue;
      const target = enemies.find((e) => e.alive && touching(missile, e));
      if (!target) continue;
      missile.kill();
      this.effects.push(new Effect(IMG.blast_s, missile.pos.x, missile.pos.y, 0.03));
      this.hurtEnemy(target, missile.damage);
    }

    if (this.deadTimer !== null) return;
    const p = this.player;
    for (const shot of this.shots) {
      if (shot.alive && !shot.harmless && touchingCore(p, shot) && this.hitPlayer(shot.damage)) {
        const at = shot instanceof Beam ? p.pos : shot.pos;
        if (shot instanceof Beam) shot.spent = true;
        else shot.kill();
        this.effects.push(new Effect(IMG.blast_s, at.x, at.y, 0.03));
      }
    }
    for (const enemy of [...this.enemies]) {
      if (!enemy.alive || !enemy.rams(p)) continue;
      const result = this.hitPlayer(C.CONTACT_DAMAGE);
      if (result === null) continue;
      if (enemy.small) this.destroy(enemy);                 // small planes don't survive a collision
      else if (result !== 'shield') this.hurtEnemy(enemy, 10);    // shielded rams don't hurt big ships
    }
    const reach = p.rect.inflate(16, 16);         // rings are easy to grab: the plane's rectangle plus a margin
    for (const ring of this.rings) {
      if (ring.alive && reach.overlaps(ring.rect)) {
        ring.kill();
        this.collectRing(ring.coin);
      }
    }
    for (const powerup of this.powerups) {
      if (powerup.alive && touching(p, powerup)) {
        powerup.kill();
        this.collect(powerup.kind);
      }
    }
  }

  /** Damage the player unless invulnerable. Returns what happened (null = it missed). */
  private hitPlayer(amount: number): HitResult {
    const p = this.player;
    const result = p.takeHit(round(amount * this.mods.damage));
    if (result === null) return null;
    if (result === 'shield') {
      assets.play('shield_hit');
      this.particles.burst(p.pos.x, p.pos.y, C.CYAN, 10, 140, 0.3);
      return result;
    }
    assets.play('hurt');
    this.multiplier = this.mods.harsh ? 1.0 : Math.max(1.0, this.multiplier / 2);
    this.addShake(8);
    this.hurtFlash = 0.2;
    this.hitstop = Math.max(this.hitstop, C.HITSTOP.hurt);
    this.particles.burst(p.pos.x, p.pos.y, C.RED, 14, 170, 0.4);
    if (result === 'dead') {
      this.deadTimer = 2.2;
      this.hitstop = C.HITSTOP.dead;
      assets.play('explode_big');
      this.addShake(18);
      this.effects.push(new Effect(IMG.blast_l, p.pos.x, p.pos.y, 0.05));
      this.effects.push(new Effect(IMG.explosion, p.pos.x, p.pos.y, 0.04, 0.2));
    } else {
      site.progress(this, `Took a hit: health ${p.health} of ${C.PLAYER_HEALTH}`, true);
    }
    return result;
  }

  private hurtEnemy(enemy: Enemy, amount: number): void {
    if (!enemy.alive || enemy.invulnerable) return;
    const boss = this.boss, gun = enemy instanceof ShipGun;
    if (boss && (gun || enemy === boss)) {
      const dealt = Math.min(amount, enemy.hp);
      if (gun) boss.hp -= dealt;          // guns share the ship's health bar
      // The boss sheds a pickup for every so much damage.
      boss.ringDamage += dealt;
      while (boss.ringDamage >= boss.lootStep) {
        boss.ringDamage -= boss.lootStep;
        this.spawnRings(enemy.pos.plus(rand(-40, 40), enemy.rect.h / 2 - 20), 1);
      }
    }
    if (enemy.damage(amount)) {
      this.destroy(enemy);
    } else if (this.hitSoundTimer <= 0) {
      this.hitSoundTimer = 0.07;        // bullets hit 10+ times a second; don't spam the sound
      assets.play('hit');
    }
  }

  private destroy(enemy: Enemy): void {
    enemy.kill();
    this.kills += 1;
    const pos = enemy.pos.clone();
    if (enemy.size === 'boss') this.bossDown(pos);
    else this.explode(enemy, pos);
    this.particles.burst(pos.x, pos.y, C.ORANGE, enemy.size === 'small' ? 16 : 40, 220, 0.5);
    this.reward(enemy, pos);
  }

  /** An ordinary enemy, or a gun of a boss made of parts, blows up. */
  private explode(enemy: Enemy, pos: Vec): void {
    if (enemy.size === 'small') {
      this.effects.push(new Effect(IMG.explosion, pos.x, pos.y, 0.035));
      if (enemy.rect.w > 80) this.effects.push(new Effect(IMG.blast_l, pos.x, pos.y, 0.035));     // a big patrol
      this.addShake(2);
      assets.play('explode');
      return;
    }
    this.effects.push(new Effect(IMG.blast_l, pos.x, pos.y, 0.045));
    this.effects.push(new Effect(IMG.explosion, pos.x, pos.y + 30, 0.04, 0.15));
    this.addShake(8);
    this.hitstop = Math.max(this.hitstop, C.HITSTOP.gunship);
    if (enemy instanceof ShipGun) this.gunLost(enemy);
    else this.cancelShots(true);
    assets.play('explode_big');
  }

  /** The boss goes up in a chain of blasts. If it was the stage's own, the next one is
   *  unlocked, but not for the autopilot. */
  private bossDown(pos: Vec): void {
    for (let i = 0; i < 9; i++) {
      this.effects.push(new Effect(IMG.explosion, pos.x + rand(-50, 50), pos.y + rand(-90, 90), 0.04, i * 0.15));
    }
    this.effects.push(new Effect(IMG.blast_xl, pos.x, pos.y, 0.06, 1.3));
    this.addShake(20);
    this.flash = 0.3;
    this.hitstop = C.HITSTOP.boss;
    this.cancelShots(true);
    if (this.boss instanceof Leviathan) this.hulks.push(new SinkingHull(this.boss.bow, this.boss.wrecks));
    if (this.boss instanceof Rampart) this.hulks.push(new RampartWreck(this.boss.middle));
    this.boss = null;
    assets.play('explode_big');
    this.app.playMusic(C.STAGES[this.stage].music);
    if (!this.bossWave || this.autoplayed) return;
    // Beating a stage's boss yourself unlocks the next stage on the stage-select screen.
    const settings = this.app.settings;
    settings.unlocked_stage = Math.max(settings.unlocked_stage, Math.min(C.STAGES.length, this.stage + 2));
    this.app.save();
  }

  /** Score, rings and perhaps a power-up for a destroyed enemy. */
  private reward(enemy: Enemy, pos: Vec): void {
    const points = this.points(enemy.score);
    this.score += points;
    this.popup(String(points), this.multiplier < 2 ? C.WHITE : C.HIGHLIGHT, pos.x, pos.y);
    this.spawnRings(pos, Math.min(5, Math.ceil(enemy.rings / 2)));

    if (enemy instanceof Boss) {
      site.progress(this, `Destroyed the ${this.bossWave ? '' : 'mid-'}boss ${enemy.name}`);
      this.drop('heal', pos.plus(-40, 0));
      this.drop(this.choosePowerup(), pos.plus(40, 0));
    } else if (this.kills === C.TUTORIAL_KILL) {
      this.drop('power', pos);            // the run's 10th kill always upgrades the gun
    } else if (enemy instanceof ShipGun && this.underpowered && this.firstGunDown()) {
      this.drop('power', pos);            // a weak gun would make the rest of the section drag
    } else if (enemy instanceof Ace && this.underpowered) {
      this.drop('power', pos);
    } else if (enemy.drop >= 1 || this.sinceDrop >= C.PITY_TIME || Math.random() < enemy.drop * this.mods.drops) {
      this.drop(this.choosePowerup(), pos);
    }
  }

  /** A gun on a boss's hull blew up: leave a crater and cut off its beam. Other shots stay,
   *  or every gun down would empty the screen. */
  private gunLost(gun: ShipGun): void {
    if (this.boss instanceof Warship) this.boss.wrecks |= 1 << gun.index;
    for (const shot of this.shots) if (shot instanceof Beam && shot.pos.x === gun.pos.x) shot.kill();
  }

  /** Was the gun that just blew up the first of its battery? */
  private firstGunDown(): boolean {
    const left = this.enemies.filter((e) => e.alive && e instanceof ShipGun).length;
    return this.boss instanceof Warship && left === this.boss.battery - 1;
  }

  /** A stage of a boss fight is over: its shots turn into rings and it drops a power-up. */
  private bossPause(x: number, y: number, dropY: number, gift = this.underpowered ? 'power' : this.choosePowerup()): void {
    this.cancelShots(true);
    this.spawnRings(new Vec(x, y), Math.ceil(C.BOSS.phase_rings / 2));
    for (let i = 0; i < 4; i++) {
      this.effects.push(new Effect(IMG.explosion, x + rand(-45, 45), y + rand(-80, 80), 0.04, i * 0.12));
    }
    this.hitstop = Math.max(this.hitstop, C.HITSTOP.phase);
    this.addShake(10);
    this.flash = 0.2;
    this.drop(gift, new Vec(x, dropY));
    assets.play('phase');
  }

  private sectionBanner(ship: Leviathan): void {
    this.banner = { title: `SECTION ${ship.section + 1} OF ${C.LEVIATHAN.sections.length}`, sub: ship.sectionName, color: C.ORANGE, left: 2.6 };
  }

  /** Every gun of a section is down and the full-screen boss moves on. */
  sectionCleared(ship: Leviathan, cleared: number): void {
    this.bossPause(CX, C.LEVIATHAN.stop_y, C.LEVIATHAN.stop_y + 40);
    if (C.LEVIATHAN.repair_after.includes(cleared)) this.drop('heal', new Vec(CX - 60, C.LEVIATHAN.stop_y + 40));
    this.sectionBanner(ship);
    site.progress(this, `Cleared section ${cleared} of the ${ship.name}, next is ${ship.sectionName.toLowerCase()}`);
  }

  /** The last gun of the fortress is down and its core opens: the middle of the fight. */
  coreBared(ship: Rampart): void {
    const y = ship.middle + C.RAMPART.front + 50;
    this.bossPause(CX, ship.pos.y, y);
    if (this.player.health < C.PLAYER_HEALTH) this.drop('heal', new Vec(CX - 60, y));
    this.banner = { title: 'GUNS DOWN', sub: `THE CORE OF ${ship.name} IS OPENING`, color: C.ORANGE, left: 2.0 };
    site.progress(this, `Destroyed every gun of ${ship.name}, now its core is open`);
  }

  /** The fortress is about to drop its first wall of shards: say how to get through. */
  firstWall(): void {
    this.banner = { title: 'FIND THE GAP', sub: 'NO SHARDS FALL FROM THE DARK PORTS', color: C.ORANGE, left: 1.8 };
  }

  /** The fortress hides its core for a moment. Its fireballs are slow, so they drift on: they
   *  would hardly ever arrive if they went out here. */
  coreShut(): void {
    this.addShake(6);
    assets.play('phase');
  }

  /** The boss changed phase. */
  bossPhaseBreak(boss: Boss): void {
    const repair = boss instanceof StageBoss && boss.phase === 3 && this.player.health < C.BOSS.low_health;
    this.bossPause(boss.pos.x, boss.pos.y, boss.pos.y + boss.rect.h / 2, repair ? 'heal' : undefined);
    this.banner = { title: `PHASE ${boss.phase}`, sub: `THE ${boss.name} FIGHTS HARDER`, color: C.ORANGE, left: 1.6 };
    site.progress(this, `The boss ${boss.name} enters phase ${boss.phase}`);
  }

  // ------------------------------------------------------- rings & drops ---
  private spawnRings(pos: Vec, count: number, burst = true): void {
    for (let i = 0; i < count; i++) {
      const coin = ++this.lootIndex % 3 === 0;      // every third piece of loot is a coin
      if (this.rings.length < C.MAX_RINGS) {
        this.rings.push(new Ring(pos, burst, coin));
      } else {
        // Too much loot on screen: pay it out now (base points, no multiplier). A coin
        // still counts toward the coin bonus.
        this.score += round(C.RING_POINTS * (coin ? 3 : 1) * this.mods.score);
        if (coin) this.countCoin();
      }
    }
  }

  private cancelShots(intoRings: boolean): void {
    let cleared = 0;
    for (const shot of this.shots) {
      if (!shot.alive) continue;
      // A dense volley should clear the screen, not cover it in loot.
      if (intoRings && cleared < 20 && cleared % 5 === 0) this.spawnRings(shot.pos, 1, false);
      cleared++;
      this.particles.burst(shot.pos.x, shot.pos.y, C.HIGHLIGHT, 3, 80, 0.3);
      shot.kill();
    }
    this.shots = [];
  }

  /** `quiet` skips the chime, for collecting many at once (BANK). */
  private collectRing(coin: boolean, quiet = false): void {
    const p = this.player;
    this.multiplier = Math.min(C.MAX_MULTIPLIER, this.multiplier + (coin ? 0 : C.RING_MULT_STEP));
    this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
    this.multHold = C.MULT_HOLD;
    this.score += this.points(C.RING_POINTS * (coin ? 3 : 1));
    p.energy = Math.min(C.ENERGY_MAX, p.energy + C.RING_ENERGY);
    if (!quiet) {
      this.ringStep = this.ringStepTimer > 0 ? Math.min(7, this.ringStep + 1) : 0;
      this.ringStepTimer = 0.4;
      assets.play(`ring${this.ringStep}`);
    }
    if (coin) this.countCoin();
  }

  /** One more coin. Every COINS_PER_BONUS of them grant REPAIR (when hurt) or RAPID. */
  private countCoin(): void {
    this.coinsCollected += 1;
    if (this.coinsCollected % C.COINS_PER_BONUS !== 0) return;
    const p = this.player;
    // Avoid bonus effects that can generate or collect more coins recursively.
    this.collect(p.health <= C.PLAYER_HEALTH - C.HEAL_AMOUNT ? 'heal' : 'rapid');
    this.popup(`${C.COINS_PER_BONUS} COINS`, C.HIGHLIGHT, p.pos.x, p.pos.y - 60);
  }

  /** The gun is weaker than this wave is tuned for. */
  private get underpowered(): boolean {
    return this.player.weapon < C.expectedLevel(this.wave);
  }

  private get powerWeight(): number {
    const level = this.player.weapon, w = C.POWER_WEIGHT;
    if (level >= C.MAX_WEAPON_LEVEL) return w.max;
    return this.underpowered ? w.behind : level > C.expectedLevel(this.wave) ? w.ahead : w.level;
  }

  /** Weighted random kind, nudged toward what the player needs right now. */
  private choosePowerup(): PowerKind {
    const p = this.player;
    const weights = POWER_KINDS.map((kind) => {
      let w = POWERUPS[kind].weight;
      if (kind === 'power') w = this.powerWeight;
      else if (kind === 'heal') w *= p.health < 50 ? 2 : p.health < 70 ? 1 : p.health < 90 ? 0.5 : 0.25;
      else if (kind === 'energy') w *= p.energy < 40 ? 2.5 : p.energy >= 90 ? 0.2 : 1;
      else if (kind === 'shield' && p.shield > 4) w = 0;
      else if ((kind === 'rapid' && p.rapid > 0) || (kind === 'missile' && p.missiles > 0)) w *= 0.5;
      else if (kind === 'bomb' && p.bombs >= C.MAX_BOMBS) w *= 0.3;
      return w;
    });
    let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weights.length; i++) {
      pick -= weights[i];
      if (pick < 0) return POWER_KINDS[i];
    }
    return 'power';
  }

  private drop(kind: PowerKind, pos: Vec): void {
    this.powerups.push(new PowerUp(kind, pos));
    this.sinceDrop = 0;
  }

  private collect(kind: PowerKind): void {
    const p = this.player;
    const info = POWERUPS[kind];
    let text = info.name;
    if (kind === 'power') {
      if (p.weapon < C.MAX_WEAPON_LEVEL) {
        p.weapon += 1;
        text = `POWER ${p.weapon}`;
      } else {
        const bonus = this.points(C.MAX_POWER_BONUS);
        this.score += bonus;
        text = `MAX POWER ${bonus}`;
      }
    } else if (kind === 'rapid') {
      p.rapid = Math.min(C.RAPID_CAP, p.rapid + C.RAPID_TIME);
    } else if (kind === 'missile') {
      p.missiles = Math.min(C.MISSILE_CAP, p.missiles + C.MISSILE_TIME);
    } else if (kind === 'shield') {
      p.shield = C.SHIELD_TIME;
    } else if (kind === 'heal') {
      if (p.health >= C.PLAYER_HEALTH) {
        const bonus = this.points(C.FULL_HEALTH_BONUS);
        this.score += bonus;
        text = `REPAIR ${bonus}`;
      }
      p.health = Math.min(C.PLAYER_HEALTH, p.health + C.HEAL_AMOUNT);
    } else if (kind === 'energy') {
      p.energy = C.ENERGY_MAX;
    } else if (kind === 'pulse') {
      this.cancelShots(true);
      this.spawnRings(p.pos, 3);
    } else if (kind === 'salvo') {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) this.missiles.push(new Missile(p.pos.x + side * (10 + 12 * i), p.pos.y, side));
      }
      assets.play('rocket');
    } else if (kind === 'bank') {
      this.multiplier = Math.min(C.MAX_MULTIPLIER, this.multiplier + 0.5);
      this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
      this.multHold = C.MULT_HOLD;
      for (const ring of this.rings) {
        if (ring.alive) { ring.kill(); this.collectRing(ring.coin, true); }   // one pick-up sound, not one per ring
      }
    } else if (kind === 'bomb') {
      if (p.bombs < C.MAX_BOMBS) {
        p.bombs += 1;
      } else {
        const bonus = this.points(C.FULL_BOMBS_BONUS);
        this.score += bonus;
        text = `BOMB ${bonus}`;
      }
    }
    assets.play('powerup');
    this.particles.burst(p.pos.x, p.pos.y, info.color, 12, 150, 0.4);
    this.popup(text, info.color, p.pos.x, p.pos.y - 40);
  }

  // ----------------------------------------------------------- feedback ---
  private addShake(amount: number): void {
    if (this.app.settings.screen_shake) this.shake = Math.max(this.shake, amount);
  }

  /** Small blasts on a badly damaged big ship. */
  smoke(enemy: Enemy): void {
    const r = enemy.rect;
    this.effects.push(new Effect(IMG.blast_s, rand(r.left + r.w * 0.2, r.right - r.w * 0.2),
      rand(r.top + r.h * 0.2, r.bottom - r.h * 0.2), 0.04));
  }

  /** One of the explosions running along a sinking hull. */
  blast(x: number, y: number, big: boolean): void {
    this.effects.push(new Effect(big ? IMG.blast_l : IMG.explosion, x, y, 0.045));
    this.addShake(big ? 9 : 4);
    this.enemySound(big ? 'explode_big' : 'explode');
  }

  private popup(text: string, color: C.RGB, x: number, y: number, left = 0.8): void {
    this.popups.push({ text, color, x, y, left });
  }

  /** The best score there is, for the screen: this run's counts too, unless it was on autoplay. */
  get best(): number {
    return Math.max(this.autoplayed ? 0 : this.score, this.app.scores[0]?.score ?? 0);
  }

  // -------------------------------------------------------------- update ---
  update(dt: number): void {
    if (this.hitstop > 0) {                   // freeze-frame on big hits
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }
    const p = this.player;
    const playing = this.deadTimer === null;
    if (playing) {
      this.timeAlive += dt;
      p.update(dt, this.pilot ? this.steer(this.pilot, dt) : this.app.keys);
      this.firePlayer(dt);
      if (p.boosting) this.particles.burst(p.pos.x, p.pos.y + 26, C.CYAN, 1, 40, 0.25, 2);
    } else {
      this.deadTimer! -= dt;
      if (this.deadTimer! <= 0) {
        this.deadTimer = 0;
        site.over(this);
        this.app.push(new GameOver(this.app, this));
        return;
      }
    }

    this.runDirector(dt);
    const target = playing ? p : null;        // nothing is pulled toward a wreck
    for (const b of this.bullets) b.update(dt);
    for (const m of this.missiles) m.update(dt, this.enemies, this.particles);
    for (const e of [...this.enemies]) {
      this.turn = { enemy: e, from: e.pos.clone(), dt };
      e.update(dt, this);
    }
    this.turn = null;
    for (const s of [...this.shots]) s.update(dt, this.particles, target);
    for (const r of this.rings) r.update(dt, target);
    for (const u of this.powerups) u.update(dt, target);
    for (const h of this.hulks) h.update(dt, this);
    for (const e of this.effects) e.update(dt);
    this.particles.update(dt);
    this.updateShockwave(dt);
    this.collide();
    this.bullets = alive(this.bullets);
    this.missiles = alive(this.missiles);
    this.enemies = alive(this.enemies);
    this.shots = alive(this.shots);
    this.rings = alive(this.rings);
    this.powerups = alive(this.powerups);
    this.hulks = alive(this.hulks);
    this.effects = alive(this.effects);

    // The multiplier holds for a moment after each ring, then drains (not between waves).
    if (this.multHold > 0) this.multHold -= dt;
    else if (this.breakTimer <= 0 && !this.boss?.entering) {
      this.multiplier = Math.max(1.0, this.multiplier - C.MULT_DECAY * dt);
    }
    this.ringStepTimer -= dt;
    this.hitSoundTimer -= dt;
    this.enemySoundTimer -= dt;
    this.bombLockout -= dt;
    if (!(this.breakTimer > 0 && this.bossWave)) this.fade = Math.max(0, this.fade - 1.5 * dt);   // fade the new stage in
    this.shake = Math.max(0, this.shake - 40 * dt);
    this.flash = Math.max(0, this.flash - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.muzzle = Math.max(0, this.muzzle - dt);
    this.bgY = (this.bgY + C.SCROLL_SPEED * dt) % IMG.backgrounds[this.bgIndex].h;
    if (this.boss) this.bossGhost = Math.max(this.boss.hp, this.bossGhost - this.boss.maxHp * 0.35 * dt);
    if (this.banner) {
      if (this.banner.left > dt) this.banner.left -= dt;
      else this.banner = null;
    }
    for (const popup of this.popups) {
      popup.y -= 40 * dt;
      popup.left -= dt;
    }
    this.popups = this.popups.filter((pp) => pp.left > 0);
    this.hudFade.update(dt, p.rect);
    if (Math.floor(this.score / site.MILESTONE) > this.milestone && playing) {
      this.milestone = Math.floor(this.score / site.MILESTONE);
      site.progress(this, `Passed ${this.milestone * site.MILESTONE} points`, true);
    }
  }

  /** Let the autopilot fly this frame. Returns the keys it holds. */
  private steer(pilot: Autopilot, dt: number): Set<string> {
    this.auto.time += dt;
    if (this.startAuto || this.auto.time > AUTO_GRACE) this.auto.used = true;
    if (pilot.update(dt, this) && this.player.bombs > 0) this.bomb();
    return pilot.keys;
  }

  // ---------------------------------------------------------------- draw ---
  draw(g: Painter): void {
    // Under a menu (pause, game over) the world is frozen: no shake, flashes or banners.
    const active = this.app.top === this;
    const s = active && this.app.settings.screen_shake ? Math.round(this.shake) : 0;
    const ox = s ? randInt(-s, s) : 0, oy = s ? randInt(-s, s) : 0;

    const strip = IMG.backgrounds[this.bgIndex];
    const y = Math.round(this.bgY);
    // From above the screen to below it, even while it shakes: a repeating map is just one screen tall.
    let top = y + oy;
    while (top > 0) top -= strip.h;
    for (; top < C.HEIGHT; top += strip.h) g.image(strip, ox, top);

    for (const h of this.hulks) h.draw(g, ox, oy);
    if (this.boss instanceof Leviathan) this.drawShipBelow(g, this.boss, ox, oy);
    for (const ring of this.rings) g.image(ring.image, ring.rect.x + ox, ring.rect.y + oy);
    for (const u of this.powerups) g.image(u.image, u.rect.x + ox, u.rect.y + oy);
    // Carriers go on top of the rest, so what they launch comes out from under them.
    const carrier = (e: Enemy): boolean => (e instanceof Patrol || e instanceof Flagship) && e.kind === 'carrier';
    for (const e of this.enemies) if (!carrier(e)) this.drawEnemy(g, e, ox, oy);
    for (const e of this.enemies) if (carrier(e)) this.drawEnemy(g, e, ox, oy);
    for (const b of this.bullets) g.image(b.image, b.rect.x + ox, b.rect.y + oy);
    for (const m of this.missiles) g.image(m.image, m.rect.x + ox, m.rect.y + oy);
    for (const shot of this.shots) {
      if (shot instanceof Beam) shot.draw(g, ox, oy);
      else g.image(shot.image, shot.rect.x + ox, shot.rect.y + oy);
    }

    const p = this.player;
    if (this.deadTimer === null && p.visible) {
      const frame = p.flightFrame;
      const tail = p.rect.centery + oy + (p.weapon === 5 ? 25 : 23);
      const spacing = p.weapon === 5 ? 14 : p.weapon === 1 ? 0 : 7;
      for (const dx of spacing ? [-spacing, spacing] : [0]) {
        const x = p.rect.centerx + ox + dx + p.tailOffset;
        g.fillRect(p.boosting ? C.CYAN : C.ORANGE, x - 2, tail, 4, 4 + p.exhaustLength);
        g.fillRect(C.WHITE, x - 1, tail, 2, 2 + p.exhaustLength);
      }
      g.imageCentered(frame, p.rect.centerx + ox, p.rect.centery + oy);
      if (this.muzzle > 0) {
        g.fillCircle(C.HIGHLIGHT, p.rect.centerx + ox, p.rect.top + 6 + oy, 6);
        g.fillCircle(C.WHITE, p.rect.centerx + ox, p.rect.top + 6 + oy, 3);
      }
      if (p.shield > 0 && (p.shield > 2 || Math.floor(p.shield * 8) % 2 === 0)) {
        g.imageCentered(IMG.shield, p.rect.centerx + ox, p.rect.centery + oy);
      }
    }

    for (const e of this.effects) {
      if (e.delay <= 0) g.imageCentered(e.image, e.x + ox, e.y + oy);
    }
    if (this.shockwave) {
      g.ring(C.WHITE, this.shockwave.centre.x + ox, this.shockwave.centre.y + oy, Math.round(this.shockwave.radius), 6);
    }
    this.particles.draw(g, ox, oy);
    for (const pp of this.popups) g.text(pp.text, C.TEXT_TINY, pp.color, pp.x, pp.y);
    if (this.fade > 0) g.fillRect(C.BLACK, 0, 0, C.WIDTH, C.HEIGHT, Math.min(1, this.fade));     // stage change: fade through black

    drawHud(g, this);
    if (!active) return;
    if (this.banner) {
      const b = this.banner;
      if (b.title !== 'WARNING' || Math.floor(b.left * 4) % 2 === 0) g.text(b.title, C.TEXT_LARGE, b.color, CX, CY - 60);
      g.text(b.sub, C.TEXT_TINY, C.WHITE, CX, CY - 28);
    }
    if (this.hurtFlash > 0) g.fillRect(C.RED, 0, 0, C.WIDTH, C.HEIGHT, this.hurtFlash / 0.2 * 90 / 255);
    if (this.flash > 0) g.fillRect(C.WHITE, 0, 0, C.WIDTH, C.HEIGHT, Math.min(1, this.flash * 600 / 255));
  }

  private drawEnemy(g: Painter, e: Enemy, ox: number, oy: number): void {
    if (e.ground) return;
    // The big ones only brighten when hit: under steady fire they would turn into a white cut-out.
    const soft = e.size === 'boss' || e instanceof Flagship || e instanceof ShipGun;
    if (e instanceof Rampart) e.drawHull(g, ox, oy);
    g.image(e.flash > 0 ? flashOf(e.image, soft) : e.image, e.rect.x + ox, e.rect.y + oy);
    if (e instanceof StageBoss) e.drawBays(g, ox, oy);
    if (!e.charge) return;
    for (const { x, y } of e.ports) {
      g.fillCircle(C.MAGENTA, x + ox, y + oy, 3 + 5 * e.charge, 0.6);
      g.fillCircle(C.WHITE, x + ox, y + oy, 1 + 2 * e.charge);
    }
  }

  /** The full-screen boss is far below: it goes under everything, with the plane's shadow on it. */
  private drawShipBelow(g: Painter, ship: Leviathan, ox: number, oy: number): void {
    ship.drawHull(g, ox, oy);
    for (const e of this.enemies) {
      if (e.ground && e.rect.overlaps(SCREEN)) g.image(e.flash > 0 ? flashOf(e.image, true) : e.image, e.rect.x + ox, e.rect.y + oy);
    }
    ship.drawVent(g, ox, oy);
    g.alpha = 0.5;
    for (const e of this.enemies) if (!e.ground) this.shadow(g, ship, e.image, e.pos, ox, oy);
    if (this.deadTimer === null) this.shadow(g, ship, this.player.flightFrame, this.player.pos, ox, oy);
    g.alpha = 1;
  }

  private shadow(g: Painter, ship: Leviathan, image: Tex, pos: Vec, ox: number, oy: number): void {
    const x = pos.x + 24, y = pos.y + 32;
    if (overHull(ship.bow, x, y)) g.imageCentered(shadowOf(image), x + ox, y + oy);
  }
}
