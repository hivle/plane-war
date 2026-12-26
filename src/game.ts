/** The game itself: waves, collisions, scoring, the HUD and screen effects. */
import { type App, Screen } from './app';
import type { Ammo, Hazard } from './arcadeArt';
import * as assets from './assets';
import { IMG, POWER_KINDS, type PowerKind } from './assets';
import { type Boss, StageBoss } from './bosses';
import * as C from './config';
import { Effect, Particles } from './effects';
import { Ace, Drone, type Enemy, Fighter, Gunship, Patrol } from './enemies';
import { touching } from './entity';
import { Rect, Vec, clamp, flashOf, rand, randInt, roundHalfEven as round, shadowOf, type Tex } from './gfx';
import { Beam, Leviathan, LeviathanPart, SinkingHull, overHull } from './leviathan';
import type { Painter } from './painter';
import { POWERUPS, PowerUp, Ring } from './pickups';
import { type HitResult, Player, touchingCore } from './player';
import { GameOver, PauseMenu } from './screens';
import { Bullet, EnemyShot, Fireball, Missile, PatternShot, Rocket } from './shots';
import * as site from './site';
import type { GameEvent } from './ui';

const SCREEN = new Rect(0, 0, C.WIDTH, C.HEIGHT);
const CX = C.WIDTH / 2, CY = C.HEIGHT / 2;

/** A HUD area that fades out while the plane flies over it. */
class HudBox {
  alpha = 255;
  constructor(readonly rect: Rect) {}

  update(dt: number, playerRect: Rect): void {
    const target = this.rect.overlaps(playerRect) ? 0 : 255;
    const step = C.HUD_FADE_SPEED * dt;
    this.alpha = this.alpha < target ? Math.min(this.alpha + step, target) : Math.max(this.alpha - step, target);
  }
}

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
  private rings: Ring[] = [];
  private powerups: PowerUp[] = [];
  private hulks: SinkingHull[] = [];        // the full-screen boss going down
  private effects: Effect[] = [];
  private particles = new Particles();
  private popups: Popup[] = [];

  score = 0;
  kills = 0;
  coinsCollected = 0;
  private lootIndex = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private multiplier = 1.0;
  bestMultiplier = 1.0;
  private multHold = 0;                     // seconds before the multiplier starts to fall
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
  private plan: [number, string][] = [];    // [seconds into the wave, enemy kind]
  private waveTime = 0;
  private breakTimer = 0;
  private sinceDrop = 0;                    // for the pity timer
  private banner: Banner | null = null;
  boss: Boss | null = null;
  private bossGhost = 0;                    // boss bar's lagging "damage" segment
  private deadTimer: number | null = null;  // counts down after the player explodes
  private milestone = 0;                    // score / site.MILESTONE, last told to the site

  private console: HudBox;                  // bottom-left HP, energy, power and bombs

  constructor(app: App, difficulty: C.Difficulty, readonly startStage = 0) {
    super(app);
    this.difficulty = difficulty in C.DIFFICULTIES ? difficulty : 'normal';
    this.mods = C.DIFFICULTIES[this.difficulty];
    this.player = new Player(this.mods.bombs, this.mods.invuln, this.mods.regen);
    this.bgIndex = startStage;
    // Starting on a later stage: begin at its first wave with the gun you'd have by then.
    this.wave = startStage * C.BOSS_EVERY;
    this.player.weapon = C.EXPECTED_LEVEL[this.wave + 1] ?? C.MAX_WEAPON_LEVEL;

    // One box for the whole bottom-left console, so it fades as a single piece
    // whenever the plane flies over any part of it.
    this.console = new HudBox(new Rect(8, C.HEIGHT - 104, 170, 98));
    this.nextWave();
  }

  // ---------------------------------------------------------- screen hooks ---
  enter(): void {
    // A run carried over during the boss warning has no boss yet, only its place in the plan.
    const bossTime = this.boss || this.plan.some(([, kind]) => kind === 'boss');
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

  /** Score for something worth `base`, after the multiplier and difficulty. */
  private points(base: number): number {
    return round(base * this.multiplier * this.mods.score);
  }

  private get bossWave(): boolean {
    return this.wave % C.BOSS_EVERY === 0;
  }

  // --------------------------------------------------------------- waves ---
  private nextWave(): void {
    this.wave += 1;
    this.waveTime = 0;
    this.plan = this.buildWave(this.wave);
    const stage = C.STAGES[this.stage];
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
    } else if (this.bossWave) {
      this.banner = { title: 'WARNING', sub: C.BOSSES[stage.boss].name + ' APPROACHING', color: C.RED, left: 3.0 };
      assets.play('boss_warning');
      this.app.playMusic('boss');
      assets.preloadMusic(C.STAGES[(this.stage + 1) % C.STAGES.length].music);
      if (this.timeAlive > 0) site.progress(this, `The boss ${C.BOSSES[stage.boss].name} is coming (${C.BOSSES[stage.boss].about.toLowerCase()})`);
    } else {
      this.banner = { title: `WAVE ${this.wave}`, sub: 'GET READY', color: C.WHITE, left: 2.0 };
      assets.play('wave');
      if (this.timeAlive > 0) site.progress(this, `Wave ${this.wave} begins`);
    }
  }

  /** The enemies of wave n and when they appear. Pressure grows through numbers,
   *  formations and how many enemies shoot - small enemies never get tougher.
   *  Each stage leans on a different enemy: drones on the coast, gunships at night. */
  private buildWave(n: number): [number, string][] {
    if (n % C.BOSS_EVERY === 0) return [[2.5, 'boss']];
    const stage = Math.floor((n - 1) / C.BOSS_EVERY) % C.STAGES.length;
    const plan: [number, string][] = [];
    let t = 1.0;
    // Substitute patrols for existing slots, and cap concurrent formations on long runs.
    const pressure = Math.min(n, 14);
    const gap = Math.max(0.53, 1.15 - 0.06 * pressure);
    const roster = C.STAGES[stage].patrol;
    const wave = n % C.BOSS_EVERY;
    let index = wave - 1;
    for (let i = 0; i < Math.min(6 + 2 * pressure, 28); i++) {
      const special = i % 5 === 2 && (n > 1 || i === 2);
      plan.push([t, special ? roster[index++ % roster.length] : 'fighter']);
      t += gap * rand(0.7, 1.3);
    }
    const add = (count: number, kind: string, from: number, to: number): void => {
      for (let i = 0; i < count; i++) plan.push([rand(from, to), kind]);
    };
    if (n >= 2) add(Math.min(4, Math.floor((n + 1) / 2)) + (stage === 1 ? 1 : 0), 'drones', 2, t);
    if (n >= 3) add(Math.min(2, 1 + Math.floor((n - 3) / 4)) + (stage === 2 ? 1 : 0), 'gunship', 3, Math.max(3.5, t * 0.8));
    if (n >= 4) add(1 + Number(n >= 9 || stage === 1), 'ace', 2, Math.max(2.5, t * 0.7));
    return plan.sort((a, b) => a[0] - b[0]);
  }

  private spawn(kind: string): void {
    const hp = this.enemyHp;
    if (kind === 'fighter') {
      const shoots = this.wave >= 3 && Math.random() < Math.min(0.7, 0.15 * (this.wave - 2));
      this.enemies.push(new Fighter(rand(40, C.WIDTH - 40), round(C.FIGHTER.hp * hp), shoots));
    } else if (kind === 'ace') {
      this.enemies.push(new Ace(round(C.ACE.hp * hp), Math.random() < 0.5));
    } else if (kind === 'drones') {
      const x = rand(90, C.WIDTH - 90);
      const droneHp = Math.max(1, round(C.DRONE.hp * hp));
      const vShape = Math.random() < 0.5;
      for (let i = 0; i < 5; i++) {
        const offset = vShape ? (i - 2) * 26 : 0;
        this.enemies.push(new Drone(x + offset, -40 - (vShape ? Math.abs(i - 2) : i) * 38, droneHp, i * 0.6));
      }
    } else if (kind === 'gunship') {
      const growth = Math.min(1.5, 1 + 0.05 * (this.wave - 3));
      this.enemies.push(new Gunship(rand(80, C.WIDTH - 80), round(C.GUNSHIP.hp * hp * growth)));
    } else if (Object.prototype.hasOwnProperty.call(C.PATROLS, kind)) {
      const key = kind as C.PatrolKey;
      this.enemies.push(new Patrol(key, rand(92, C.WIDTH - 92), round(C.PATROLS[key].hp * hp)));
    } else if (kind === 'boss') {
      const key = C.STAGES[this.stage].boss;
      if (key === 'leviathan') {
        const ship = this.boss = new Leviathan(hp);
        this.enemies.push(ship, ...ship.guns());
        this.sectionBanner(ship);
      } else {
        this.boss = new StageBoss(key, round(C.BOSSES[key].hp * hp));
        this.enemies.push(this.boss);
      }
      this.bossGhost = this.boss.maxHp;
    }
  }

  /** A carrier sends out a squadron from its deck. */
  launchEscort(port: Vec, side: number, dart: boolean, lift = false): void {
    const hp = Math.max(1, round((dart ? C.PATROLS.dart.hp : C.DRONE.hp) * this.enemyHp));
    const unit = dart ? new Patrol('dart', port.x, hp)
      : new Drone(port.x, port.y, hp, side < 0 ? Math.PI : 0, lift);
    unit.pos.y = port.y;
    unit.sync();
    this.enemies.push(unit);
  }

  launchDrones(carrier: Enemy, count: number): void {
    const hp = Math.max(1, round(C.DRONE.hp * this.enemyHp));
    const deck = carrier.pos.plus(0, carrier.rect.h / 2 - 10);
    for (let i = 0; i < count; i++) {
      const x = clamp(deck.x + (i - (count - 1) / 2) * 30, 40, C.WIDTH - 40);
      this.enemies.push(new Drone(x, deck.y + i * 8, hp, i * 0.6));
    }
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
      const left = this.hulks.length ? C.LEVIATHAN.sink_time : C.WAVE_BREAK + (this.bossWave ? 1.5 : 0);
      this.banner = {
        title: this.bossWave ? 'BOSS DOWN' : 'WAVE CLEAR', sub: `BONUS ${bonus}`,
        color: this.bossWave ? C.HIGHLIGHT : C.GREEN, left,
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
        let ammo: Ammo = 'bolt';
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
  private enemySound(name: string): void {
    if (this.enemySoundTimer <= 0) {
      this.enemySoundTimer = 0.06;
      assets.play(name);
    }
  }

  /** Enemy orbs: straight down, or aimed at the player, fanned by `spread` degrees. */
  fireOrbs(pos: Vec, count = 1, spread = 0, aimed = false): void {
    if (this.deadTimer !== null) return;
    let angle = 90;                           // straight down (screen y points down)
    if (aimed) {
      const toPlayer = this.player.pos.minus(pos);
      if (toPlayer.lengthSq() > 0) angle = toPlayer.angle();
    }
    const speed = C.ENEMY_BULLET_SPEED * this.shotSpeed;
    for (let i = 0; i < count; i++) {
      this.shots.push(new EnemyShot(pos, Vec.polar(speed, angle + (i - (count - 1) / 2) * spread), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  firePattern(pos: Vec, kind: Hazard, angle: number, bend = 1): void {
    if (this.deadTimer !== null) return;
    const speed = kind === 'shard' ? 205 : 175;
    this.shots.push(new PatternShot(pos, Vec.polar(speed * this.shotSpeed, angle), kind, bend));
    this.enemySound('enemy_shoot');
  }

  fireRing(pos: Vec, count: number): void {
    if (this.deadTimer !== null) return;
    const speed = C.ENEMY_BULLET_SPEED * 0.8 * this.shotSpeed;
    const start = rand(0, 360);
    for (let i = 0; i < count; i++) {
      this.shots.push(new EnemyShot(pos, Vec.polar(speed, start + i * 360 / count), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  /** One step of a spiral: `arms` orbs evenly spaced, starting at `angle`. */
  fireSpiral(pos: Vec, angle: number, arms: number): void {
    if (this.deadTimer !== null) return;
    const speed = C.ENEMY_BULLET_SPEED * 0.75 * this.shotSpeed;
    for (let i = 0; i < arms; i++) {
      this.shots.push(new EnemyShot(pos, Vec.polar(speed, angle + i * 360 / arms), C.ORB_DAMAGE));
    }
    this.enemySound('enemy_shoot');
  }

  /** A wave of slow fireballs: `count` fanning down and outward from each wing of `unit`. */
  fireFireballs(unit: Enemy, count: number): void {
    if (this.deadTimer !== null) return;
    const f = C.BOSS_FIREBALLS;
    const speed = f.speed * this.shotSpeed;
    const [inner, outer] = f.fan;
    for (const side of [-1, 1]) {
      const wing = unit.pos.plus(side * unit.rect.w * 0.4, unit.rect.h * 0.15);
      for (let i = 0; i < count; i++) {
        const off = inner + (outer - inner) * (count > 1 ? i / (count - 1) : 0.5);
        // 90 degrees is straight down; a positive offset swings toward that wing's side
        // The new wings reach the screen edges. Sweep inward so the old
        // spinning fireballs stay in play instead of immediately disappearing.
        const angle = unit.size === 'boss' ? 90 + side * (off - 12) : 90 - side * off;
        this.shots.push(new Fireball(wing, Vec.polar(speed, angle), C.ORB_DAMAGE));
      }
    }
    this.enemySound('enemy_shoot');
  }

  fireRocket(pos: Vec, homing = 0): void {
    if (this.deadTimer !== null) return;
    let direction = this.player.pos.minus(pos);
    if (direction.lengthSq() === 0) direction = new Vec(0, 1);
    const vel = direction.unit().times(C.ROCKET_SPEED * this.shotSpeed);
    this.shots.push(new Rocket(pos, vel, C.ROCKET_DAMAGE, homing));
    this.enemySound('rocket');
  }

  /** A beam straight down from `pos`, after a second's warning. It stays fixed to the ship. */
  fireBeam(pos: Vec, bow: number): void {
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
        this.hurtEnemy(enemy, C.BOMB_DAMAGE);
      }
    }
    if (wave.radius >= C.SHOCKWAVE_RADIUS) this.shockwave = null;
  }

  // ---------------------------------------------------------- collisions ---
  private collide(): void {
    const enemies = [...this.enemies];
    for (const bullet of this.bullets) {
      if (!bullet.alive) continue;
      const hit = enemies.filter((e) => e.alive && touching(bullet, e));
      const target = hit.find((e) => e.alive);
      if (target && !bullet.exploding) {
        bullet.explode();
        this.shotsHit += 1;
        this.hurtEnemy(target, bullet.damage);
        if (bullet.ammo === 'burst') {
          this.particles.burst(bullet.pos.x, bullet.pos.y, C.HIGHLIGHT, 8, 125, 0.18);
          for (const other of enemies) {
            if (other !== target && other.alive && other.pos.distSq(bullet.pos) < 65 ** 2) {
              this.hurtEnemy(other, 2);
            }
          }
        }
      }
    }
    for (const missile of this.missiles) {
      if (!missile.alive) continue;
      const hit = enemies.filter((e) => e.alive && touching(missile, e));
      if (!hit.length) continue;
      missile.kill();
      this.effects.push(new Effect(IMG.blast_s, missile.pos.x, missile.pos.y, 0.03));
      const target = hit.find((e) => e.alive);
      if (target) this.hurtEnemy(target, missile.damage);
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
      if (!enemy.alive || enemy.ground || !touching(p, enemy)) continue;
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
    const boss = this.boss, gun = enemy instanceof LeviathanPart;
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
    if (enemy.size === 'small') {
      this.effects.push(new Effect(IMG.explosion, pos.x, pos.y, 0.035));
      this.addShake(2);
      assets.play('explode');
    } else if (enemy.size === 'large') {
      this.effects.push(new Effect(IMG.blast_l, pos.x, pos.y, 0.045));
      this.effects.push(new Effect(IMG.explosion, pos.x, pos.y + 30, 0.04, 0.15));
      this.addShake(8);
      this.hitstop = Math.max(this.hitstop, C.HITSTOP.gunship);
      if (enemy instanceof LeviathanPart) this.gunLost(enemy);
      else this.cancelShots(true);
      assets.play('explode_big');
    } else {    // the boss goes up in a chain of blasts
      for (let i = 0; i < 9; i++) {
        this.effects.push(new Effect(IMG.explosion, pos.x + rand(-50, 50), pos.y + rand(-90, 90), 0.04, i * 0.15));
      }
      this.effects.push(new Effect(IMG.blast_xl, pos.x, pos.y, 0.06, 1.3));
      this.addShake(20);
      this.flash = 0.3;
      this.hitstop = C.HITSTOP.boss;
      this.cancelShots(true);
      if (this.boss instanceof Leviathan) this.hulks.push(new SinkingHull(this.boss.bow, this.boss.wrecks));
      this.boss = null;
      assets.play('explode_big');
      this.app.playMusic(C.STAGES[this.stage].music);
      // Beating a stage's boss unlocks the next stage on the stage-select screen.
      const settings = this.app.settings;
      settings.unlocked_stage = Math.max(settings.unlocked_stage, Math.min(C.STAGES.length, this.stage + 2));
      this.app.save();
    }
    this.particles.burst(pos.x, pos.y, C.ORANGE, enemy.size === 'small' ? 16 : 40, 220, 0.5);

    const points = this.points(enemy.score);
    this.score += points;
    this.popup(String(points), this.multiplier < 2 ? C.WHITE : C.HIGHLIGHT, pos.x, pos.y);
    this.spawnRings(pos, Math.min(5, Math.ceil(enemy.rings / 2)));

    if (enemy.size === 'boss') {
      site.progress(this, `Destroyed the boss ${C.BOSSES[C.STAGES[this.stage].boss].name}`);
      this.drop('heal', pos.plus(-40, 0));
      this.drop(this.choosePowerup(), pos.plus(40, 0));
    } else if (this.kills === C.TUTORIAL_KILL) {
      this.drop('power', pos);            // the run's 10th kill always upgrades the gun
    } else if (enemy instanceof LeviathanPart && this.underpowered && this.firstGunDown()) {
      this.drop('power', pos);            // a weak gun would make the rest of the section drag
    } else if (enemy.guaranteed) {
      this.drop(enemy.guaranteed, pos);
    } else if (enemy.drop >= 1 || this.sinceDrop >= C.PITY_TIME || Math.random() < enemy.drop * this.mods.drops) {
      this.drop(this.choosePowerup(), pos);
    }
  }

  /** A gun on the full-screen boss blew up: leave a crater and cut off its beam. Other
   *  shots stay, or every gun down would empty the screen. */
  private gunLost(gun: LeviathanPart): void {
    if (this.boss instanceof Leviathan) this.boss.wrecks |= 1 << gun.index;
    if (gun.kind !== 'beam') return;
    for (const shot of this.shots) if (shot instanceof Beam && shot.pos.x === gun.pos.x) shot.kill();
  }

  /** Was the gun that just blew up the first of its section? */
  private firstGunDown(): boolean {
    const left = this.enemies.filter((e) => e.alive && e instanceof LeviathanPart).length;
    return this.boss instanceof Leviathan && left === C.LEVIATHAN.sections[this.boss.section].guns.length - 1;
  }

  /** A stage of a boss fight is over: its shots turn into rings and it drops a power-up. */
  private bossPause(x: number, y: number, dropY: number): void {
    this.cancelShots(true);
    this.spawnRings(new Vec(x, y), Math.ceil(C.BOSS.phase_rings / 2));
    for (let i = 0; i < 4; i++) {
      this.effects.push(new Effect(IMG.explosion, x + rand(-45, 45), y + rand(-80, 80), 0.04, i * 0.12));
    }
    this.hitstop = Math.max(this.hitstop, C.HITSTOP.phase);
    this.addShake(10);
    this.flash = 0.2;
    this.drop(this.underpowered ? 'power' : this.choosePowerup(), new Vec(x, dropY));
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

  /** The boss changed phase. */
  bossPhaseBreak(boss: Boss): void {
    this.bossPause(boss.pos.x, boss.pos.y, boss.pos.y + boss.rect.h / 2);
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
    return this.player.weapon < (C.EXPECTED_LEVEL[this.wave] ?? C.MAX_WEAPON_LEVEL);
  }

  /** Weighted random kind, nudged toward what the player needs right now. */
  private choosePowerup(): PowerKind {
    const p = this.player;
    const weights = POWER_KINDS.map((kind) => {
      let w = POWERUPS[kind].weight;
      if (kind === 'power') w = p.weapon >= C.MAX_WEAPON_LEVEL ? 5 : this.underpowered ? 60 : 20;
      else if (kind === 'heal') w *= p.health < 50 ? 2 : p.health >= 90 ? 0.25 : 1;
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

  private popup(text: string, color: C.RGB, x: number, y: number): void {
    this.popups.push({ text, color, x, y, left: 0.8 });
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
      p.update(dt, this.app.keys);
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
    for (const e of [...this.enemies]) e.update(dt, this);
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
    this.console.update(dt, p.rect);
    if (Math.floor(this.score / site.MILESTONE) > this.milestone && playing) {
      this.milestone = Math.floor(this.score / site.MILESTONE);
      site.progress(this, `Passed ${this.milestone * site.MILESTONE} points`, true);
    }
  }

  // ---------------------------------------------------------------- draw ---
  draw(g: Painter): void {
    // Under a menu (pause, game over) the world is frozen: no shake, flashes or banners.
    const active = this.app.top === this;
    const s = active && this.app.settings.screen_shake ? Math.round(this.shake) : 0;
    const ox = s ? randInt(-s, s) : 0, oy = s ? randInt(-s, s) : 0;

    const strip = IMG.backgrounds[this.bgIndex];
    const y = Math.round(this.bgY);
    g.image(strip, ox, y - strip.h + oy);
    g.image(strip, ox, y + oy);

    for (const h of this.hulks) h.draw(g, ox, oy);
    if (this.boss instanceof Leviathan) this.drawShipBelow(g, this.boss, ox, oy);
    for (const ring of this.rings) g.image(ring.image, ring.rect.x + ox, ring.rect.y + oy);
    for (const u of this.powerups) g.image(u.image, u.rect.x + ox, u.rect.y + oy);
    for (const e of this.enemies) {
      if (e.ground) continue;
      g.image(e.flash > 0 ? flashOf(e.image, e.size === 'boss') : e.image, e.rect.x + ox, e.rect.y + oy);
      if (e instanceof StageBoss) e.drawBays(g, ox, oy);
    }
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

    this.drawHud(g);
    if (!active) return;
    if (this.banner) {
      const b = this.banner;
      if (b.title !== 'WARNING' || Math.floor(b.left * 4) % 2 === 0) g.text(b.title, C.TEXT_LARGE, b.color, CX, CY - 60);
      g.text(b.sub, C.TEXT_TINY, C.WHITE, CX, CY - 28);
    }
    if (this.hurtFlash > 0) g.fillRect(C.RED, 0, 0, C.WIDTH, C.HEIGHT, this.hurtFlash / 0.2 * 90 / 255);
    if (this.flash > 0) g.fillRect(C.WHITE, 0, 0, C.WIDTH, C.HEIGHT, Math.min(1, this.flash * 600 / 255));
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

  private drawHud(g: Painter): void {
    const now = this.app.now;
    g.text(`SCORE ${this.score}`, C.TEXT_SMALL, C.WHITE, 10, 10, 'topleft');
    const m = this.multiplier;
    let color: C.RGB, label: string;
    if (m >= C.MAX_MULTIPLIER) {
      color = Math.floor(now / 150) % 2 ? C.HIGHLIGHT : C.ORANGE;
      label = 'X5.0 MAX';
    } else {
      color = m < 2 ? C.WHITE : m < 3.5 ? C.HIGHLIGHT : C.ORANGE;
      label = `X${m.toFixed(1)}`;
    }
    const rect = g.text(label, C.TEXT_SMALL, color, 10, 32, 'topleft');
    if (m > 1) g.bar(new Rect(rect.right + 8, 38, 40, 5), this.multHold / C.MULT_HOLD, C.GREEN);
    g.text(this.stageLabel, C.TEXT_SMALL, C.WHITE, C.WIDTH - 10, 10, 'topright');
    const best = Math.max(this.score, this.app.scores[0]?.score ?? 0);
    g.text(`HI ${best}`, C.TEXT_TINY, C.GREY, C.WIDTH - 10, 32, 'topright');

    const boss = this.boss;
    if (boss && boss.alive) {
      const armoured = boss.shielded;
      const bar = new Rect(75, 68, 300, 8);
      const onHull = boss instanceof Leviathan;       // red letters would be lost against its plating
      if (onHull) g.fillRect(C.PANEL, bar.x - 5, 49, bar.w + 10, 32, 0.6);
      g.text(boss.name, C.TEXT_TINY, armoured ? C.GREY : onHull ? C.WHITE : C.RED, CX, 58);
      g.fillRect([40, 40, 55], bar.x, bar.y, bar.w, bar.h);
      g.fillRect(C.WHITE, bar.x, bar.y, Math.round(bar.w * this.bossGhost / boss.maxHp), bar.h);
      g.fillRect(armoured ? C.DARK_GREY : C.RED, bar.x, bar.y, Math.round(bar.w * Math.max(0, boss.hp) / boss.maxHp), bar.h);
      if (boss instanceof Leviathan) for (const at of boss.marks) g.fillRect(C.BLACK, bar.x + bar.w * at - 1, bar.y, 2, bar.h);
      g.strokeRect(C.WHITE, bar, 1);
    }

    this.drawConsole(g);
    g.alpha = 1;
  }

  /** Bottom-left console: HP and energy meters, then weapon level, bombs and timers. */
  private drawConsole(g: Painter): void {
    const box = this.console;
    if (box.alpha < 1) return;
    g.alpha = box.alpha / 255;
    const p = this.player;
    const top = box.rect.y;
    const lowEnergy = p.energy < C.LOW_ENERGY && Math.floor(this.app.now / 300) % 2 === 0;
    this.drawMeter(g, 'HP', top + 5, p.health / C.PLAYER_HEALTH, C.RED, [255, 157, 136], [156, 38, 53],
      p.health <= C.PLAYER_HEALTH / 4 ? C.RED : C.GREY);
    // Energy drains smoothly, so its meter is one unbroken bar.
    this.drawMeter(g, 'EN', top + 21, p.energy / C.ENERGY_MAX, C.BLUE, [150, 190, 255], [30, 60, 160],
      lowEnergy ? C.RED : C.GREY, 1);
    this.drawStatus(g, top + 32);
  }

  /** A meter (HP, energy, power) split into slots with 4px gaps; each slot fills and
   *  empties gradually. With one slot it is a single unbroken bar. */
  private drawMeter(g: Painter, label: string, y: number, frac: number, fill: C.RGB, light: C.RGB, dark: C.RGB,
    ink: C.RGB, slots = 5): void {
    const x = this.console.rect.x + 40;
    const level = clamp(frac, 0, 1);
    const slotW = (76 - 4 * (slots - 1)) / slots;      // 12 px for five slots, 76 px for one
    g.text(label, C.TEXT_TINY, ink, this.console.rect.x + 2, y + 3, 'midleft');
    g.fillRect([18, 18, 30], x - 1, y - 1, 78, 8);
    for (let i = 0; i < slots; i++) {
      const left = x + i * (slotW + 4);
      g.fillRect([60, 60, 75], left, y, slotW, 6);
      const width = Math.ceil(clamp(level * slots - i, 0, 1) * slotW);
      if (!width) continue;
      g.fillRect(fill, left, y, width, 6);
      g.fillRect(light, left, y, width, 1);
      g.fillRect(dark, left, y + 5, width, 1);
    }
  }

  /** Weapon level, bombs and running power-up timers, below the meters. */
  private drawStatus(g: Painter, by: number): void {
    const p = this.player;
    const bx = this.console.rect.x;
    // Same five-slot meter as HP, one slot per weapon level.
    this.drawMeter(g, 'PWR', by + 5, p.weapon / C.MAX_WEAPON_LEVEL, C.ORANGE, [255, 214, 140], [170, 85, 20],
      p.weapon >= C.MAX_WEAPON_LEVEL ? C.HIGHLIGHT : C.GREY);
    g.text('BMB', C.TEXT_TINY, C.GREY, bx + 2, by + 30, 'midleft');
    for (let i = 0; i < C.MAX_BOMBS; i++) {
      g.image(i < p.bombs ? IMG.powerup_small.bomb : IMG.bomb_empty, bx + 40 + i * 20, by + 22);
    }
    let x = bx + 2;
    const timers: [PowerKind, number, number][] = [
      ['rapid', p.rapid, C.RAPID_CAP], ['shield', p.shield, C.SHIELD_TIME],
      ['missile', p.missiles, C.MISSILE_CAP],
    ];
    for (const [kind, left, total] of timers) {
      if (left <= 0) continue;
      g.image(IMG.powerup_small[kind], x, by + 44);
      g.bar(new Rect(x + 19, by + 52, 18, 4), left / total, POWERUPS[kind].color);
      x += 42;
    }
  }
}
