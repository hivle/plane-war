/** Quick checks of the numbers in config.ts, the waves, the saves and every fight. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { after, beforeEach } from 'node:test';
import { close, fakeApp, fakePainter, fly, jumpTo, listenTo, load, seed } from './harness.mjs';

const C = await load('config');
const { IMG, MUSIC_FILES, POWER_KINDS } = await load('assets');
const { POWERUPS, PowerUp, Ring } = await load('pickups');
const live = await load('live');
const save = await load('save');
const { GameScreen } = await load('game');
const { MainMenu } = await load('screens');
const site = await load('site');
const { Beam } = await load('leviathan');
const { Rampart, RampartGun } = await load('rampart');
const { Mask, Rect, Vec } = await load('gfx');
const { Bullet, EnemyShot, Fireball, Missile, PatternShot, Rocket, fireballTurns } = await load('shots');
const { Enemy } = await load('enemies');
const { bossOf, buildWave } = await load('waves');

beforeEach(() => {
  seed(1);
  frame = 0;
});
after(close);

function newGame(stage = 0, difficulty = 'normal') {
  const app = fakeApp();
  const game = new GameScreen(app, difficulty, stage);
  app.reset(game);
  return game;
}

let frame = 0;

/** Fly for some seconds, or until something happens. Returns whether it did. */
function play(game, seconds, until = () => false) {
  for (const end = frame + seconds * 60; frame < end; frame++) {
    if (until()) return true;
    fly(game, frame);
  }
  return until();
}

const isSorted = (list) => list.every((value, i) => i === 0 || value >= list[i - 1]);
const resource = (path) => new URL(`../resources/${path}`, import.meta.url);

// ------------------------------------------------------------------- config ---

test('every stage has a real boss, a map and music', () => {
  for (const stage of C.STAGES) {
    assert.ok(stage.boss in C.BOSSES, stage.boss);
    assert.ok(!stage.midboss || stage.midboss in C.BOSSES, stage.midboss);
    assert.ok(existsSync(resource(stage.background)), stage.background);
    for (const type of ['ogg', 'mp3']) {
      assert.ok(existsSync(resource(`sound/${MUSIC_FILES[stage.music]}.${type}`)), `${stage.music} as .${type}`);
    }
  }
});

test('a higher weapon level keeps every shot of the level before', () => {
  for (let level = 2; level <= C.MAX_WEAPON_LEVEL; level++) {
    const before = C.WEAPON_PATTERNS[level - 1], now = C.WEAPON_PATTERNS[level];
    assert.ok(now.length > before.length);
    // Streams may move a little sideways, but there are never fewer straight or angled ones.
    const straight = (pattern) => pattern.filter(([, angle]) => angle === 0).length;
    assert.ok(straight(now) >= straight(before));
    assert.ok(now.length - straight(now) >= before.length - straight(before));
  }
});

test('the expected weapon level never falls and is always a real one', () => {
  const levels = Array.from({ length: 40 }, (_, i) => C.expectedLevel(i + 1));
  assert.ok(isSorted(levels));
  for (const level of levels) assert.ok(level in C.WEAPON_PATTERNS);
});

test('the gun is expected to grow over three stages, not in the first', () => {
  const firstWaveOf = (stage) => C.expectedLevel(stage * C.BOSS_EVERY + 1);
  assert.deepEqual(C.STAGES.map((_, i) => firstWaveOf(i)), [1, 3, 4, 5, 5, 5, 5]);
  for (let wave = 2; wave <= 40; wave++) assert.ok(C.expectedLevel(wave) - C.expectedLevel(wave - 1) <= 1, `wave ${wave}`);
});

test("Leviathan's health is the sum of its parts on every difficulty", () => {
  for (const { hp } of Object.values(C.DIFFICULTIES)) {
    const guns = C.LEVIATHAN.sections.flatMap((section) => section.guns);
    const parts = guns.map(([kind]) => Math.round(C.LEVIATHAN.guns[kind].hp * hp));
    assert.equal(C.leviathanHp(hp), parts.reduce((a, b) => a + b, Math.round(C.LEVIATHAN.core_hp * hp)));
  }
});

test("Rampart's health is the sum of its parts, and it is much weaker than Leviathan", () => {
  for (const { hp } of Object.values(C.DIFFICULTIES)) {
    const parts = C.RAMPART.mounts.map(([kind]) => Math.round(C.RAMPART.guns[kind].hp * hp));
    assert.equal(C.rampartHp(hp), parts.reduce((a, b) => a + b, Math.round(C.RAMPART.core_hp * hp)));
    assert.ok(C.rampartHp(hp) < C.leviathanHp(hp) / 2);
  }
});

test('no text on screen has a comma, which the game font leaves blank', () => {
  const texts = [
    ...C.STAGES.map(({ name }) => name), ...Object.values(C.BOSSES).flatMap(({ name, about }) => [name, about]),
    ...C.LEVIATHAN.sections.map(({ name }) => name), ...Object.values(POWERUPS).flatMap(({ name, desc }) => [name, desc]),
  ];
  assert.deepEqual(texts.filter((text) => text.includes(',')), []);
});

// -------------------------------------------------------------------- waves ---

test('waves 1 to 70 are in order, and a boss comes on every fifth only', () => {
  for (let n = 1; n <= 70; n++) {
    const plan = buildWave(n);
    assert.ok(plan.length > 0 && isSorted(plan.map(([when]) => when)), `wave ${n}`);
    assert.equal(plan.some(([, kind]) => kind === 'boss'), n % C.BOSS_EVERY === 0, `wave ${n}`);
  }
});

test('a mid-boss comes alone, in the wave the table says, on every loop', () => {
  const found = [];
  for (let n = 1; n <= 70; n++) {
    const plan = buildWave(n), stage = C.STAGES[Math.floor((n - 1) / C.BOSS_EVERY) % C.STAGES.length];
    if (n % C.BOSS_EVERY === 0) assert.equal(bossOf(n), stage.boss);
    else if (bossOf(n)) {
      assert.equal(bossOf(n), stage.midboss);
      assert.deepEqual(plan, [[C.BOSS_ENTRY, 'midboss']]);
      found.push(n);
    } else assert.ok(!plan.some(([, kind]) => kind === 'midboss'));
  }
  assert.deepEqual(found, [18, 53]);
  C.STAGES.forEach(({ name, midboss }, i) => {        // named in one table and placed in the other
    assert.equal(C.WAVES[i].filter(({ units }) => units.midboss).length, midboss ? 1 : 0, name);
  });
});

test('the wave table is complete and shows each patrol only where it can be seen', () => {
  const lost = { 'DESERT CANYON': ['dart', 'darts'], 'FROST PASS': ['swift'], 'LOST VALLEY': ['kite'], 'ASH RIDGE': ['carrier'] };
  const used = new Set();
  assert.equal(C.WAVES.length, C.STAGES.length);
  C.WAVES.forEach((waves, stage) => {
    const { name } = C.STAGES[stage];
    assert.equal(waves.length, C.BOSS_EVERY - 1, name);
    waves.forEach(({ len, units }, i) => {
      const plan = buildWave(stage * C.BOSS_EVERY + i + 1);
      for (const [unit, count] of Object.entries(units)) {
        used.add(unit);
        assert.ok(Number.isInteger(count) && count > 0, `${unit} in ${name}`);
        assert.ok(!lost[name]?.includes(unit), `${unit} is hard to see in ${name}`);
      }
      const darts = (units.dart ?? 0) + (units.darts ?? 0) * C.DART_BURST.count;
      assert.equal(plan.filter(([, kind]) => kind === 'dart').length, darts);
      // Something new keeps coming: no hole of more than four seconds, from start to end.
      const times = [0, ...plan.map(([when]) => when), len];
      times.forEach((when, k) => assert.ok(!k || when - times[k - 1] < 4, `a hole at ${when} s of ${name} ${i + 1}`));
    });
  });
  for (const patrol of Object.keys(C.PATROLS)) assert.ok(used.has(patrol), `${patrol} never comes`);
});

test('a vee never flies through a wall, and the two flagships of 6-4 come one after the other', () => {
  for (let n = 1; n <= 70; n++) {
    const plan = buildWave(n), when = (wanted) => plan.filter(([, kind]) => kind === wanted).map(([time]) => time);
    const [before, after] = C.VEE.clear;
    for (const vee of when('vee')) {
      for (const wall of when('wall')) assert.ok(vee <= wall - before || vee >= wall + after - 1e-9, `wave ${n}`);
    }
  }
  const { len } = C.WAVES[5][3], ships = buildWave(29).filter(([, kind]) => kind.startsWith('flag'));
  assert.deepEqual(ships.map(([time]) => time), C.FLAGSHIP.arrive.map((share) => share * len));
});

test('a Gunship opens its hatch for each rocket and flies off with it shut', () => {
  const game = newGame();
  Object.assign(game, { plan: [], enemies: [] });
  game.spawn('gunship');
  const [ship] = game.enemies, frame = () => IMG.gunship.indexOf(ship.image);
  ship.hp = ship.maxHp = 1e6;
  let rockets = 0;
  game.fireRocket = () => { rockets++; };
  play(game, 30, () => {
    const before = [rockets, frame()];
    game.update(1 / 60);
    if (rockets > before[0]) assert.deepEqual([before[1], frame()], [1, 0]);
    if (ship.state !== 'hover') assert.equal(frame(), 3);
    return !ship.alive;
  });
  assert.equal(rockets, 5);
});

test('the second loop fills up the thin first waves, and never sends less', () => {
  const round = C.STAGES.length * C.BOSS_EVERY;
  for (let n = 1; n < round; n++) {
    if (n % C.BOSS_EVERY === 0) continue;
    const now = buildWave(n).length, later = buildWave(n + round).length;
    assert.ok(n < C.BOSS_EVERY ? later >= now * 1.8 : later >= now, `wave ${n}: ${now}, then ${later}`);
  }
});

test('every wall has a gap the plane fits through', () => {
  const game = newGame();
  for (let n = 0; n < 30; n++) {
    game.enemies = [];
    game.spawn('wall');
    const edges = [0, ...game.enemies.flatMap(({ rect }) => [rect.left, rect.right]), C.WIDTH];
    const gaps = edges.flatMap((edge, i) => (i % 2 ? [edge - edges[i - 1]] : []));
    assert.ok(Math.max(...gaps) >= C.PLAYER_WIDTH * 2.4, `only ${Math.max(...gaps)} px`);
  }
});

test('every kind of enemy in the waves can be spawned', () => {
  const game = newGame();
  const kinds = new Map();
  for (let n = 1; n <= 70; n++) for (const [, kind] of buildWave(n)) kinds.set(kind, n);
  for (const [kind, wave] of kinds) {
    Object.assign(game, { wave, enemies: [], boss: null });
    game.spawn(kind);
    assert.ok(game.enemies.length > 0, kind);
    for (const enemy of game.enemies) assert.ok(enemy.hp > 0 && enemy.score > 0, kind);
  }
});

// ------------------------------------------------------------------ shot speeds ---

test('your shots are faster than the boosted plane, and the heavier the slower', () => {
  const { lance, bolt, wave, burst, missile } = C.SHOT_SPEEDS;
  const speeds = [missile, burst, wave, bolt, lance];
  assert.ok(isSorted(speeds) && new Set(speeds).size === speeds.length);
  assert.ok(missile >= C.PLAYER_SPEED * C.BOOST_MULT + 50);
  for (const ammo of ['lance', 'bolt', 'wave', 'burst']) assert.ok(Math.abs(new Bullet(200, 500, 0, ammo).vel.length() - C.SHOT_SPEEDS[ammo]) < 1e-6);
  // Even sideways out of its pod, a missile starts forward faster than the plane.
  assert.ok(-new Missile(200, 500, 1).vel.y > C.PLAYER_SPEED * C.BOOST_MULT);
});

test("the enemy's shots come in bands: fireballs, patterns, orbs, rockets", () => {
  const { fireball, spiral, ring, blade, ember, shard, orb, rocket } = C.SHOT_SPEEDS;
  assert.ok(fireball >= 60 && fireball <= 80);
  const patterns = [spiral, ring, blade, ember, shard];
  for (const speed of patterns) assert.ok(speed >= 170 && speed <= 210, `${speed}`);
  assert.ok(orb > Math.max(...patterns) && rocket > orb);
});

/** Spawns an enemy, lets it fly its course and notes each shot it fires: who fired it, how
 *  fast it is, and how fast the enemy itself was going that way. (Fireballs are left out:
 *  they are left hanging behind on purpose.) */
function shotsOf(game, spawn, seconds) {
  Object.assign(game, { plan: [], enemies: [], shots: [], wave: 21 });
  Object.assign(game.player.pos, { x: 60 + 330 * Math.random(), y: C.HEIGHT - 110 });
  const real = game.shotVelocity.bind(game), found = [];
  game.shotVelocity = (kind, angle) => {
    const vel = real(kind, angle), way = vel.unit(), { enemy, from, dt } = game.turn;
    const own = enemy.pos.minus(from).times(1 / dt);
    found.push({ kind, enemy, speed: vel.length(), ahead: own.x * way.x + own.y * way.y });
    return vel;
  };
  spawn(game);
  for (let n = 0; n < seconds * 60 && game.enemies.length; n++) {
    Object.assign(game, { bullets: [], fireTimer: 1, breakTimer: 1, hitstop: 0 });      // hold fire, and no next wave
    game.player.invuln = 1;
    game.update(1 / 60);
  }
  return found;
}

test('no enemy flies as fast as its own shots, on any difficulty', () => {
  const { WAVES, STAGES, DIFFICULTIES } = C;
  const kinds = new Set(WAVES.flat().flatMap(({ units }) => Object.keys(units)));
  for (const quiet of ['darts', 'drones', 'wall', 'carrier', 'flagCarrier', 'kite', 'midboss']) kinds.delete(quiet);     // no aimed fire, the same as dart, or below
  for (const difficulty of Object.keys(DIFFICULTIES)) {
    const { flightSpeed, shotSpeed } = newGame(0, difficulty);
    const check = (name, spawn, seconds = 9) => {
      const shots = shotsOf(newGame(0, difficulty), spawn, seconds);
      for (const { kind, enemy, speed, ahead } of shots) {
        const what = `${difficulty} ${name}: ${kind} at ${speed.toFixed()} from ${enemy.constructor.name} at ${ahead.toFixed()}`;
        assert.ok(speed >= ahead + C.SHOT_LEAD * flightSpeed - 1, what);
        assert.ok(speed <= C.SHOT_SPEEDS.rocket * shotSpeed + 1, what);     // rockets stay the fastest
      }
      return shots.length;
    };
    for (const kind of kinds) {
      let fired = 0;
      for (let n = 0; n < 12; n++) fired += check(kind, (game) => game.spawn(kind));
      assert.ok(fired > 0, `${kind} never fires`);
    }
    for (const boss of STAGES.flatMap(({ boss, midboss }) => (midboss ? [midboss, boss] : [boss]))) {
      for (const health of [1, 0.5, 0.2]) {
        assert.ok(check(boss, (game) => {
          game.spawnBoss(boss, 1);
          if (boss in C.BAYS) game.boss.hp *= health;
        }, 16) > 0, `${boss} never fires`);
      }
    }
  }
});

test('the fastest shot on Hard, second loop, still leaves 0.9 s to dodge', () => {
  const scale = C.DIFFICULTIES.hard.shot_speed * (1 + C.LOOP_SHOT_SPEED);
  const from = C.HEIGHT / 4, to = C.HEIGHT - 110, particles = { trail() {} };
  const { rocket, orb, shard, blade, ember } = C.SHOT_SPEEDS;
  const down = (speed) => [new Vec(200, from), new Vec(0, speed * scale)];
  const shots = {
    rocket: new Rocket(...down(rocket), 1), orb: new EnemyShot(...down(orb), 1),
    shard: new PatternShot(...down(shard), 'shard', 0), blade: new PatternShot(...down(blade), 'blade', 0), ember: new PatternShot(...down(ember), 'ember', 0),
  };
  for (const [name, shot] of Object.entries(shots)) {
    let time = 0;
    for (; shot.pos.y < to; time += 1 / 60) shot.update(1 / 60, particles, null);
    assert.ok(time >= 0.9, `${name} takes ${time.toFixed(2)} s`);
  }
});

// ------------------------------------------------------------------ fireballs ---

test('a fireball spins as fast as it flies, but never flickers or stands still', () => {
  const { roll, vary, turns: [slowest, fastest] } = C.FIREBALL;
  for (const { shot_speed } of Object.values(C.DIFFICULTIES)) {
    for (const loop of [0, 1, 2]) {
      const speed = C.SHOT_SPEEDS.fireball * shot_speed * (1 + C.LOOP_SHOT_SPEED * loop);
      assert.ok(Math.abs(speed / fireballTurns(speed) - roll) < 1e-6, `at ${speed} px/s it is held back`);
    }
  }
  // Each picture shows for at least four frames at 60 a second, and at most a quarter of a second.
  assert.ok(fastest * 4 <= 60 / 4 && slowest * 4 >= 4);
  assert.equal(fireballTurns(1e4), fastest);
  assert.equal(fireballTurns(1), slowest);

  const speed = C.SHOT_SPEEDS.fireball, particles = { trail() {} };
  const wave = Array.from({ length: 40 }, () => new Fireball(new Vec(200, 100), new Vec(0, speed), 1, 1));
  const started = new Set(wave.map((ball) => ball.image));
  assert.equal(started.size, 4);
  const changes = wave.map((ball) => {
    let count = 0;
    for (let n = 0, last = ball.image; n < 480; n++) {
      ball.update(1 / 60, particles, null);
      if (ball.image !== last) count++;
      last = ball.image;
    }
    return count;
  });
  const usual = 8 * 4 * speed / roll;               // eight seconds, four pictures a turn
  for (const count of changes) assert.ok(count >= usual * (1 - vary) - 1 && count <= usual * (1 + vary) + 1, `${count} pictures`);
  assert.ok(new Set(changes).size > 3, 'they all spin at the same pace');
});

/** Which way it turns: 1 if its pictures come in the order of the clockwise swirl. */
function turning(ball) {
  const { right, left } = IMG.fireball, was = ball.image;
  const frames = right.includes(was) ? right : left;
  while (ball.image === was) ball.update(1 / 60, { trail() {} }, null);
  assert.equal(ball.image, frames[(frames.indexOf(was) + 1) % 4]);
  return frames === right ? 1 : -1;
}

test('fireballs swirl clockwise from the right wing and the other way from the left', () => {
  const game = newGame();
  for (const [kind, count] of [['gunship', 2], ['kite', 1], ['boss', 4]]) {
    Object.assign(game, { enemies: [], shots: [] });
    if (kind === 'boss') game.spawnBoss('rotor', 1);
    else game.spawn(kind);
    const [unit] = game.enemies;
    unit.pos.set(200, 200);
    game.fireFireballs(unit, count);
    assert.equal(game.shots.length, 2 * count);
    for (const ball of game.shots) assert.equal(turning(ball), Math.sign(ball.pos.x - unit.pos.x), kind);
    const copy = checkCarriesOver(game, 0);
    assert.deepEqual(copy.shots.map(turning), game.shots.map(turning));
  }
});

test('a lobbed fireball rolls the way it flies, and a ring of them all turn the same way', () => {
  const game = newGame();
  game.player.pos.set(225, 600);
  game.lobFireballs(new Vec(225, 100), 3, 28);
  for (const ball of game.shots) if (Math.abs(ball.vel.x) > 1) assert.equal(turning(ball), Math.sign(ball.vel.x));
  for (const swirl of [1, -1]) {
    game.shots = [];
    game.fireSwirl(new Vec(225, 100), 8, swirl);
    assert.deepEqual(game.shots.map(turning), Array(8).fill(swirl));
  }
});

test('fireballs come in the waves of every stage, from every boss and all along Leviathan', () => {
  const seen = (game, seconds) => {
    game.player.invuln = 1e6;
    return play(game, seconds, () => {
      if (game.boss) game.boss.hp = game.boss.maxHp;
      return game.shots.some((shot) => shot instanceof Fireball);
    });
  };
  for (const [stage, { name, boss }] of C.STAGES.entries()) {
    const waves = stage ? [1, 2, 3, 4] : [3, 4];          // nothing shoots in the first two waves of all
    for (const wave of waves) {
      const number = stage * C.BOSS_EVERY + wave;
      const flown = [1, 2, 3, 4].filter(() => {
        const game = newGame(stage);
        jumpTo(game, number);
        return seen(game, 30) && game.wave === number;
      });
      assert.ok(flown.length >= 2, `${flown.length} of 4 times in ${name}, wave ${wave}`);
    }
    if (boss === 'leviathan') continue;
    const game = newGame(stage);
    Object.assign(game, { plan: [], enemies: [] });
    game.spawnBoss(boss, 1);
    assert.ok(seen(game, 12), `none from ${boss}`);
  }
  for (const section of C.LEVIATHAN.sections.keys()) {
    const game = atSection(section);
    for (const enemy of game.enemies) enemy.hp = enemy.maxHp = 1e6;
    assert.ok(play(game, 20, () => !game.boss.moving));
    game.shots = [];
    assert.ok(play(game, 20, () => game.shots.some((shot) => shot instanceof Fireball)), `none in section ${section}`);
  }
});

test('only the round middle of a fireball hurts, whatever way it is turned', () => {
  for (const swirl of [1, -1]) {
    const ball = new Fireball(new Vec(200, 200), new Vec(0, 70), 1, swirl);
    for (let n = 0; n < 60; n++) {
      ball.update(1 / 60, { trail() {} }, null);
      const { w, h, bits } = ball.mask;
      assert.deepEqual([w, h], [ball.rect.w, ball.rect.h]);
      const wide = Math.max(...Array.from({ length: h }, (_, y) => bits.slice(y * w, y * w + w).reduce((a, b) => a + b, 0)));
      assert.equal(wide, C.FIREBALL.core);
      assert.equal(bits[0], 0);
    }
  }
});

// ------------------------------------------------------------------ power-ups ---

/** How often a random power-up is POWER, out of a thousand, with this gun on this wave. */
function powerShare(wave, weapon) {
  const game = newGame();
  Object.assign(game, { wave });
  Object.assign(game.player, { weapon, health: 60, energy: 60 });
  const picks = Array.from({ length: 1000 }, () => game.choosePowerup());
  for (const pick of picks) assert.ok(POWER_KINDS.includes(pick));
  return picks.filter((pick) => pick === 'power').length;
}

test('POWER drops when the gun is behind, rarely when it is level and never when ahead', () => {
  assert.ok(powerShare(9, 3) > 300);
  const level = powerShare(9, 4);
  assert.ok(level > 5 && level < 80, `${level} of 1000`);
  assert.equal(powerShare(4, 4), 0);
});

test('an Ace drops POWER exactly when the gun is behind', () => {
  for (const [weapon, wanted] of [[3, true], [5, false]]) {
    let count = 0;
    for (let n = 0; n < 20; n++) {
      const game = newGame(3);
      game.player.weapon = weapon;
      game.enemies = [];
      game.spawn('ace');
      game.destroy(game.enemies[0]);
      assert.equal(game.powerups.length, 1);
      count += game.powerups[0].kind === 'power';
    }
    assert.ok(wanted ? count === 20 : count < 8, `POWER ${weapon}: ${count} of 20`);
  }
});

// -------------------------------------------------------------------- saves ---

test('damaged settings and scores fall back to sound ones', () => {
  localStorage.setItem('plane-war-save', JSON.stringify({
    settings: { music_volume: 9, unlocked_stage: 99, difficulty: 'x', show_fps: 'yes', hacked: 1 },
    high_scores: [1, null, { name: 'abcd', score: 5 }, { name: 'no score' }],
  }));
  const { settings, scores } = save.load();
  assert.deepEqual(settings, { ...save.DEFAULT_SETTINGS, music_volume: 1, unlocked_stage: C.STAGES.length });
  assert.deepEqual(scores, [{ name: 'ABC', score: 5, wave: 1, difficulty: 'normal' }]);
  for (const text of ['{broken', '[]', 'null', '7']) {
    localStorage.setItem('plane-war-save', text);
    assert.deepEqual(save.load(), { settings: save.DEFAULT_SETTINGS, scores: [] }, text);
  }
});

/** The snapshot live.ts writes for this app. */
function snapshot(app) {
  localStorage.clear();
  live.autosave(app, 5);
  const { run } = JSON.parse(localStorage.getItem('plane-war-live'));
  for (const missile of run.missiles) delete missile.target;      // chosen again after loading
  return run;
}

/** Save the run and load it in another tab. It must be the same there, and still be the same
 *  after both have flown on for `seconds`: that also finds what the snapshot itself misses.
 *  Returns the copy. */
function checkCarriesOver(game, seconds = 2) {
  const before = snapshot(game.app);
  localStorage.setItem('resume:/', String(Date.now()));
  const tab = fakeApp();
  assert.ok(live.resume(tab), 'the run did not load');
  assert.deepEqual(snapshot(tab), before);
  const copy = tab.screens[0], start = frame;
  assert.equal(copy.boss?.key, game.boss?.key);
  copy.enemies.forEach(({ image }, i) => assert.ok(image === game.enemies[i].image, `another picture of ${game.enemies[i].constructor.name}`));
  copy.shots.forEach(({ image }, i) => {
    if (game.shots[i] instanceof Fireball) assert.ok(image === game.shots[i].image, 'another picture of a fireball');
  });
  if (!seconds) return copy;
  game.hitstop = 0;                 // a freeze-frame isn't saved
  const dice = Math.floor(Math.random() * 1e6);
  const [one, two] = [game, copy].map((flown) => {
    seed(dice);
    frame = start;
    play(flown, seconds);
    return [snapshot(flown.app), Math.random()];     // the same dice were rolled too
  });
  assert.deepEqual(two, one, `not the same after ${seconds} s`);
  return copy;
}

for (const [i, { name, boss }] of C.STAGES.entries()) {
  test(`a run in ${name} carries over to a new tab`, () => {
    const game = newGame(i, 'hard');
    play(game, 20);
    checkCarriesOver(game);
    jumpTo(game, (i + 1) * C.BOSS_EVERY);
    assert.ok(play(game, 20, () => game.boss && !game.boss.entering), `${boss} did not arrive`);
    play(game, 5);
    checkCarriesOver(game);
  });
}

/** A game in Leviathan's section `index` (from 0), all the guns before it gone. */
function atSection(index) {
  const game = newGame(C.STAGES.findIndex(({ boss }) => boss === 'leviathan'));
  jumpTo(game, (game.stage + 1) * C.BOSS_EVERY);
  assert.ok(play(game, 120, () => {
    if (game.boss?.section === index) return true;
    for (const enemy of [...game.enemies]) if (enemy !== game.boss) game.hurtEnemy(enemy, 9999);
    return false;
  }), `never reached section ${index}`);
  return game;
}

/** A game with Rampart in place, on its first or a later loop. */
function atRampart(difficulty = 'normal', loop = 0) {
  const game = newGame(3, difficulty);
  jumpTo(game, 18 + loop * C.STAGES.length * C.BOSS_EVERY);
  assert.ok(play(game, 20, () => game.boss && !game.boss.entering), 'it did not arrive');
  assert.equal(game.enemies.length, 1 + C.RAMPART.mounts.length);
  return game;
}

/** Destroy all but `keep` of its guns. */
function breakGuns(game, keep = 0) {
  const guns = game.enemies.filter((enemy) => enemy instanceof RampartGun);
  for (const gun of guns.slice(keep)) game.hurtEnemy(gun, 1e6);
}

test('Rampart carries over in every state', () => {
  const states = {
    'flying in': (game) => {
      jumpTo(game, 18);
      return play(game, 20, () => game.boss?.middle > 0);
    },
    'on its way': (game) => {
      jumpTo(game, 18);
      return play(game, 1, () => game.wave === 18);
    },
    'with a launcher open': (game) => play(game, 20, () => game.enemies.some((gun) => gun.image === IMG.rampart.gun.launcher_open)),
    'with the ports lit': (game) => play(game, 20, () => game.boss.wall > 0),
    'behind a wall of shards': (game) => play(game, 20, () => game.boss.wall <= 0 && game.shots.some((shot) => shot.kind === 'shard')),
    'with one gun left': (game) => { breakGuns(game, 1); return play(game, 3) || true; },
    'as the core opens': (game) => { breakGuns(game); return play(game, 10, () => game.boss.open > 0.3); },
    'with the core open': (game) => { breakGuns(game); return play(game, 10, () => game.boss.volley > 3); },
    'as the core hides': (game) => {
      breakGuns(game);
      play(game, 4);
      game.boss.hp = Math.round(C.RAMPART.core_hp * 0.5);
      return play(game, 10, () => game.boss.wall > 0);
    },
    'falling apart': (game) => {
      breakGuns(game);
      play(game, 4);
      game.hurtEnemy(game.boss, 1e6);
      return play(game, 5, () => game.hulks[0]?.age > C.RAMPART.break_at + 0.3);
    },
  };
  for (const [state, reach] of Object.entries(states)) {
    for (const seconds of [0, 4]) {
      seed(5);
      frame = 0;
      const game = atRampart();
      assert.ok(reach(game), `never ${state}`);
      const copy = checkCarriesOver(game, seconds);
      if (!seconds) assert.equal(copy.app.top.constructor.name, 'PauseMenu', state);
    }
  }
});

test('both flagships carry over while they fight, and leave if ignored', () => {
  for (const kind of ['flagCarrier', 'flagWarlord']) {
    const game = newGame(1);
    Object.assign(game, { plan: [], enemies: [] });
    game.spawn(kind);
    const [ship] = game.enemies;
    ship.hp = ship.maxHp = 1e6;
    assert.ok(play(game, 10, () => ship.volley === 3), `${kind} does not attack`);
    checkCarriesOver(game);
    assert.ok(play(game, 20, () => !ship.alive), `${kind} stays for ever`);
    assert.ok(ship.rect.bottom < 0);
  }
});

test('a saved run with an unknown kind of enemy is refused', () => {
  const run = snapshot(newGame().app);
  run.plan = [[1, 'figther']];
  localStorage.setItem('plane-war-live', JSON.stringify({ ...JSON.parse(localStorage.getItem('plane-war-live')), run }));
  localStorage.setItem('resume:/', String(Date.now()));
  assert.equal(live.resume(fakeApp()), false);
});

test("a run carries over while a bomb's ring spreads, and while Leviathan's wreck sinks", () => {
  const game = newGame(3);
  play(game, 6);
  const { pos } = game.player;
  assert.ok(play(game, 20, () => game.enemies.some((e) => e.pos.y > 50 && e.pos.distSq(pos) < 150 ** 2)));
  game.player.bombs = 1;
  game.bombLockout = 0;
  game.bomb();
  play(game, 0.15);
  assert.ok(game.shockwave.hit.size > 0);
  checkCarriesOver(game);

  const last = atSection(4);
  assert.ok(play(last, 20, () => !last.boss.moving && !last.boss.invulnerable));
  last.hurtEnemy(last.boss, 1e6);
  assert.equal(last.boss, null);
  play(last, 1);
  assert.equal(last.hulks.length, 1);
  checkCarriesOver(last);
});

test('a Gunship carries over with its hatch open', () => {
  const game = newGame();
  Object.assign(game, { plan: [], enemies: [] });
  game.spawn('gunship');
  const [ship] = game.enemies;
  ship.hp = ship.maxHp = 1e6;
  assert.ok(play(game, 10, () => ship.image === IMG.gunship[0]));
  checkCarriesOver(game);
});

test('Leviathan carries over while it moves between sections', () => {
  const game = atSection(1);
  play(game, 1);
  assert.ok(game.boss.moving);
  checkCarriesOver(game);
});

test('Leviathan carries over in the middle of a beam', () => {
  const game = atSection(3);
  assert.ok(play(game, 30, () => game.shots.some((shot) => shot instanceof Beam && !shot.harmless)), 'no beam');
  checkCarriesOver(game);
});

/** The boss of a stage as it starts phase 3, with `health` left in the plane. */
function atPhase3(stage, health = C.PLAYER_HEALTH) {
  const game = newGame(stage);
  jumpTo(game, (stage + 1) * C.BOSS_EVERY);
  assert.ok(play(game, 20, () => game.boss && !game.boss.entering));
  game.boss.hp = Math.round(game.boss.maxHp * C.BOSS.phases[1]);
  game.powerups = [];
  game.player.health = health;
  game.boss.update(1 / 60, game);
  assert.equal(game.boss.phase, 3);
  return game;
}

test('the flying bosses drop REPAIR in phase 3 to a badly hurt plane, and fight on', () => {
  C.STAGES.slice(0, -1).forEach(({ boss }, stage) => {
    const game = atPhase3(stage, C.BOSS.low_health - 1);
    assert.deepEqual(game.powerups.map(({ kind }) => kind), ['heal'], boss);
    game.boss.maxHp = 1e6;
    game.boss.hp = 2e5;                 // it lasts through the whole test
    play(game, 20);
    checkNumbers(game);
    checkCarriesOver(game);
  });
});

test("PHOENIX's beam comes from each wing in turn, stays there and carries over", () => {
  const game = atPhase3(C.STAGES.findIndex(({ boss }) => boss === 'phoenix'));
  game.boss.maxHp = 1e6;
  game.boss.hp = 2e5;
  const beam = () => game.shots.find((shot) => shot instanceof Beam);
  const sides = [];
  for (let n = 0; n < 3; n++) {
    assert.ok(play(game, 15, () => beam() && !beam().harmless), 'no beam');
    const offset = beam().pos.x - game.boss.pos.x;
    sides.push(Math.sign(offset));
    checkCarriesOver(game, 0);
    assert.ok(play(game, 3, () => {
      if (beam()) assert.equal(beam().pos.x - game.boss.pos.x, offset);
      return !beam();
    }));
  }
  assert.deepEqual(sides, [-1, 1, -1]);
  assert.ok(play(game, 15, () => beam()));
  checkCarriesOver(game);
});

test('each boss launches what its bays hold, and a Carrier its drones, or Darts on the last stage', () => {
  const launched = (game) => {
    const crew = new Set();
    game.launchEscort = (_port, _side, dart) => crew.add(dart ? 'darts' : 'drones');
    game.player.invuln = 1e6;
    play(game, 10);
    return [...crew];
  };
  for (const [stage, { boss }] of C.STAGES.slice(0, -1).entries()) {
    const game = newGame(stage);
    Object.assign(game, { plan: [], enemies: [] });
    game.spawnBoss(boss, 100);
    assert.deepEqual(launched(game), [C.BAYS[boss].darts ? 'darts' : 'drones'], boss);
  }
  for (const [stage, crew] of [[1, 'drones'], [3, 'drones'], [6, 'darts']]) {
    const game = newGame(stage);
    Object.assign(game, { plan: [], enemies: [] });
    game.spawn('flagCarrier');
    game.enemies[0].hp = 1e6;
    assert.deepEqual(launched(game), [crew]);
  }
});

test('FURNACE fires a fan of orbs at the plane, one more in each phase', () => {
  const game = newGame(4);
  Object.assign(game, { plan: [], enemies: [] });
  game.spawnBoss('furnace', 1);
  const fans = [];
  game.fireOrbs = (_pos, count, _spread, aimed) => fans.push([count, aimed]);
  for (const share of [1, 0.5, 0.2]) {
    game.boss.hp = Math.round(game.boss.maxHp * share);
    const before = fans.length;
    assert.ok(play(game, 15, () => {
      game.boss.hp = Math.round(game.boss.maxHp * share);
      return fans.length > before;
    }), 'no fan');
  }
  assert.deepEqual(fans, [[5, true], [6, true], [7, true]]);
});

test('a missile turns toward an enemy at its side', () => {
  const game = newGame();
  Object.assign(game, { plan: [], enemies: [], fireTimer: 99 });
  game.spawn('gunship');
  const [ship] = game.enemies;
  Object.assign(ship.pos, { x: 380, y: 400 });
  ship.sync();
  const missile = new Missile(100, 500, -1);              // leaves to the left, away from it
  for (let n = 0; n < 60 && missile.alive && missile.pos.x < ship.pos.x - 30; n++) missile.update(1 / 60, game.enemies, game.particles);
  assert.ok(missile.pos.x > 300, `it went to ${missile.pos.x.toFixed()}`);
});

test('a bomb takes a real bite out of a flying boss', () => {
  for (const [stage, { boss }] of C.STAGES.slice(0, -1).entries()) {
    const game = newGame(stage);
    Object.assign(game, { plan: [], enemies: [] });
    game.spawnBoss(boss, 1);
    game.boss.entering = false;
    game.boss.pos.y = C.BOSS.y;
    game.boss.sync();
    game.bomb();
    for (let n = 0; n < 60; n++) game.updateShockwave(1 / 60);
    const lost = game.boss.maxHp - game.boss.hp;
    assert.equal(lost, Math.max(C.BOMB_DAMAGE, Math.round(game.boss.maxHp * C.BOMB_BOSS_SHARE)), boss);
  }
});

test("Rampart's walls always leave a way through that can be reached from the last one", () => {
  for (const [difficulty, loop] of [['easy', 0], ['normal', 0], ['hard', 0], ['hard', 1]]) {
    const game = atRampart(difficulty, loop), { count, first_x, step } = C.LANES;
    for (const enemy of game.enemies) enemy.hp = enemy.maxHp = 1e9;
    game.boss.hp = 1e9;
    let dropped = [];
    const real = game.firePattern.bind(game);
    game.firePattern = (pos, kind, angle) => {
      assert.deepEqual([kind, angle], ['shard', 90]);
      dropped.push((pos.x - first_x) / step);
      real(pos, kind, angle);
    };
    let last = null, warned = 0;
    for (let walls = 0; walls < 12;) {
      play(game, 1 / 60);
      if (game.boss.wall > 0) warned += 1 / 60;
      if (!dropped.length) continue;
      const free = Array.from({ length: count }, (_, lane) => lane).filter((lane) => !dropped.includes(lane));
      assert.equal(dropped.length, count - C.RAMPART.gap);
      assert.deepEqual(free, free.map((_, i) => free[0] + i));          // one way, side by side
      const middle = first_x + (free[0] + (free.length - 1) / 2) * step;
      if (last !== null) {
        assert.ok(middle !== last, 'the way through stays where it was');
        // Even without boost, and even just below the hull where the shards come at once.
        assert.ok(Math.abs(middle - last) / C.PLAYER_SPEED < warned, `${Math.abs(middle - last)} px in ${warned.toFixed(2)} s`);
      }
      last = middle;
      warned = 0;
      dropped = [];
      walls++;
    }
  }
});

/** Every picture of one kind that the game draws now, as [x, y] of its middle. */
function drawn(game, image) {
  const found = [];
  game.draw(new Proxy({ alpha: 1 }, {
    get: (_, name) => (picture, x, y) => { if (name === 'imageCentered' && picture === image) found.push([x, y]); },
    set: () => true,
  }));
  return found;
}

/** Keep every gun and the core of Rampart from breaking. */
function unbreakable(game) {
  for (const enemy of game.enemies) enemy.hp = enemy.maxHp = 1e9;
}

test("Rampart's ports light up exactly where a shard then falls, and longer the first time and on Easy", () => {
  for (const difficulty of C.DIFFICULTY_NAMES) {
    const game = atRampart(difficulty), { count, first_x, step } = C.LANES, { first_warn, wall_warn } = C.RAMPART;
    game.app.settings.screen_shake = false;
    unbreakable(game);
    for (let wall = 0; wall < 3; wall++) {
      assert.ok(play(game, 30, () => game.boss.wall > 0), 'no wall');
      assert.equal(game.banner?.title === 'FIND THE GAP', wall === 0);
      const begun = frame;
      play(game, 0.5);
      const lit = drawn(game, IMG.rampart.port).map(([x]) => x);
      assert.ok(play(game, 3, () => game.shots.some((shot) => shot.kind === 'shard')));
      const seconds = (difficulty === 'easy' || !wall ? first_warn : wall_warn) / game.flightSpeed;
      assert.ok(Math.abs((frame - begun) / 60 - seconds) < 0.2, `${difficulty}: warned for ${(frame - begun) / 60} s`);
      const fell = game.shots.filter((shot) => shot.kind === 'shard').map((shot) => shot.pos.x);
      assert.deepEqual(lit, fell);
      assert.deepEqual(fell, Array.from({ length: count }, (_, i) => first_x + i * step).filter((x) => fell.includes(x)));
      assert.equal(drawn(game, IMG.rampart.port).length, 0);
    }
  }
});

test('Rampart holds its fire from the warning of a wall to the end of the rest, and when it loses a gun', () => {
  const game = atRampart();
  unbreakable(game);
  let fired = 0, rested = 0;
  for (const name of ['fireOrbs', 'lobFireballs']) {
    const real = game[name].bind(game);
    game[name] = (...args) => { fired++; real(...args); };
  }
  const quiet = () => {
    const before = fired, start = frame;
    assert.ok(play(game, 5, () => {
      if (!game.boss.resting) return true;
      for (const enemy of game.enemies) assert.ok(!enemy.charge, 'a muzzle glows, but it can not fire');
      return false;
    }));
    assert.equal(fired, before, 'something was fired');
    return (frame - start) / 60;
  };
  play(game, 50, () => {
    if (game.boss.resting) {
      rested++;
      for (const gun of game.enemies.slice(1)) gun.cooldown = 0.1;       // they were just about to fire
      game.hitstop = 0;
      play(game, 1 / 60);
      assert.ok(quiet() >= C.RAMPART.wall_warn + C.RAMPART.rest - 0.05);
    }
    return false;
  });
  assert.ok(rested >= 3 && fired > 20, `${rested} walls, ${fired} attacks`);
  assert.ok(play(game, 20, () => !game.boss.resting && game.boss.timers.wall > 5));
  game.hurtEnemy(game.enemies.find((enemy) => enemy instanceof RampartGun), 2e9);
  game.hitstop = 0;
  play(game, 1 / 60);
  assert.ok(game.boss.resting);
  assert.ok(quiet() >= C.RAMPART.rest - 0.05);
});

test('Rampart is slower on Easy, has more health on Hard and on loop 2, and its turrets never fire sideways', () => {
  const attacks = (difficulty) => {
    const game = atRampart(difficulty);
    unbreakable(game);
    let count = 0;
    const real = game.fireOrbs.bind(game);
    game.fireOrbs = (pos, orbs, spread, aim) => {
      count++;
      assert.ok(Math.abs(aim - 90) <= C.RAMPART.swing);
      real(pos, orbs, spread, aim);
    };
    // Up in a corner beside the hull's edge, where a turret would have to turn furthest.
    for (let n = 0; n < 3600; n++) {
      Object.assign(game.player, { invuln: 1 });
      game.player.pos.set(425, 260);
      game.fireTimer = 1;
      game.update(1 / 60);
    }
    return count;
  };
  const easy = attacks('easy'), normal = attacks('normal');
  assert.ok(easy < normal * 0.9, `${easy} attacks on Easy, ${normal} on Normal`);
  for (const [difficulty, loop] of [['easy', 0], ['hard', 0], ['hard', 1]]) {
    const { boss, enemyHp } = atRampart(difficulty, loop);
    assert.equal(enemyHp, C.DIFFICULTIES[difficulty].hp * (1 + C.LOOP_HP * loop));
    assert.equal(boss.maxHp, C.rampartHp(enemyHp));
  }
});

test("damage to a gun comes off Rampart's health bar, and only once it is in place", () => {
  const game = newGame(3);
  jumpTo(game, 18);
  assert.ok(play(game, 20, () => game.boss));
  const { boss } = game, gun = game.enemies.find((enemy) => enemy instanceof RampartGun);
  game.hurtEnemy(gun, 10);
  assert.deepEqual([gun.hp, boss.hp], [gun.maxHp, boss.maxHp]);
  Object.assign(game, { bullets: [], fireTimer: 9 });
  while (boss.entering) game.update(1 / 60);
  game.hurtEnemy(gun, 10);
  assert.deepEqual([gun.hp, boss.hp], [gun.maxHp - 10, boss.maxHp - 10]);
  game.hurtEnemy(gun, 1e6);                   // no more than it had
  assert.equal(boss.hp, boss.maxHp - gun.maxHp);
  assert.equal(boss.wrecks, 1 << gun.index);
  game.hurtEnemy(boss, 100);                  // the core is still behind its shutters
  assert.equal(boss.hp, boss.maxHp - gun.maxHp);
});

test('Rampart drops a Repair as its core opens to a hurt plane only, and no wall meanwhile', () => {
  for (const health of [60, C.PLAYER_HEALTH]) {
    const game = atRampart();
    Object.assign(game, { powerups: [] });
    game.player.health = health;
    game.boss.timers.wall = 0.1;
    breakGuns(game);
    game.powerups = [];                       // what the guns themselves dropped
    for (let n = 0; n < 60 && !game.boss.bare; n++) game.update(1 / 60);
    assert.equal(game.powerups.some(({ kind }) => kind === 'heal'), health < C.PLAYER_HEALTH);
    assert.equal(game.banner.title, 'GUNS DOWN');
    assert.ok(play(game, 5, () => {
      assert.ok(game.boss.wall <= 0, 'a wall while the core opens');
      return !game.boss.invulnerable;
    }));
  }
});

test("Rampart's turrets hold their fire at a plane that is close, and its core has no quiet spot below", () => {
  const game = atRampart(), aims = [];
  unbreakable(game);
  Object.assign(game, { fireOrbs: () => aims.push(0), lobFireballs: (_pos, _count, _spread, aim) => aims.push(aim) });
  const wait = (seconds) => {
    for (let n = 0; n < seconds * 60; n++) {
      Object.assign(game.player, { invuln: 1 });
      Object.assign(game, { fireTimer: 1, shots: [] });
      game.update(1 / 60);
    }
  };
  for (const gun of game.enemies.slice(1)) if (gun.index) gun.kill();       // only the left turret
  game.player.pos.set(60, 240);
  wait(10);
  assert.deepEqual(aims, []);
  for (const gun of game.enemies.slice(1)) gun.kill();
  wait(19);
  const { steps, reach, lean } = C.RAMPART.swirl;
  const starts = aims.flatMap((aim, i) => (aim && !aims[i - 1] ? [aim] : []));      // of each sweep's left arm
  assert.ok(aims.length > 4 * steps);
  assert.deepEqual(starts.slice(0, 2), [90 - lean - reach, 90 + lean - reach]);
});

test('the plane never gets past the front edge of Rampart, whatever it tries', () => {
  for (const [name, keys, shield] of [
    ['flying', ['KeyW'], 0], ['boosting', ['KeyW', 'ShiftLeft'], 0], ['shielded', ['KeyW', 'ShiftLeft'], 99],
    ['sideways', ['KeyW', 'KeyD'], 0],
  ]) {
    const game = atRampart(), { player } = game;
    player.pos.set(100, 400);
    let hits = 0;
    for (let n = 0; n < 60 * 6; n++) {
      Object.assign(player, { energy: C.ENERGY_MAX, health: C.PLAYER_HEALTH, shield });
      Object.assign(game, { shots: [], fireTimer: 1 });
      game.app.keys = new Set(keys);
      game.update(1 / 60);
      if (player.health < C.PLAYER_HEALTH) hits++;
      assert.ok(player.rect.top >= game.boss.middle + C.RAMPART.front - 2, `${name}: ${player.rect.top}`);
    }
    if (shield) assert.equal(hits, 0);
    else assert.ok(hits >= 4 && hits <= 6, `${name}: hurt ${hits} times in 6 s`);
  }
});

test('one touch of Rampart costs health once, and it only pushes while it flies in', () => {
  const game = atRampart(), { player } = game;
  player.invuln = 0;
  player.health = C.PLAYER_HEALTH;
  player.pos.set(225, game.boss.middle + C.RAMPART.front + 40);
  for (let n = 0; n < 60 * 8; n++) {          // then stay there, while it sways up and down
    game.app.keys = new Set(player.health < C.PLAYER_HEALTH ? [] : ['KeyW']);
    Object.assign(game, { shots: [], fireTimer: 1 });
    game.update(1 / 60);
  }
  assert.equal(player.health, C.PLAYER_HEALTH - C.CONTACT_DAMAGE);

  const early = newGame(3);
  jumpTo(early, 18);
  early.player.pos.set(100, 40);
  for (let n = 0; n < 60 * 7 && !(early.boss && !early.boss.entering); n++) {
    early.app.keys = new Set(early.boss?.middle > C.RAMPART.y - 20 ? [] : ['KeyW']);     // it hurts once in place
    early.fireTimer = 1;
    early.update(1 / 60);
  }
  assert.ok(early.boss && !early.boss.entering);
  assert.equal(early.player.health, C.PLAYER_HEALTH);
});

test('Rampart hides its core twice, behind a wall and then a fan, while its fireballs drift on', () => {
  const game = atRampart();
  game.player.bombs = 0;
  breakGuns(game);
  assert.ok(play(game, 10, () => !game.boss.invulnerable));
  let walls = 0;
  const real = game.fireWall.bind(game);
  game.fireWall = (...args) => { walls++; real(...args); };
  for (const [i, share] of C.RAMPART.core_phases.entries()) {
    game.boss.hp = 1e6;                       // give it time to fire
    play(game, 4);
    game.boss.hp = Math.round(C.RAMPART.core_hp * share) - 5;
    const before = game.shots.filter((shot) => shot instanceof Fireball);
    game.hitstop = 0;
    game.update(1 / 60);
    assert.ok(game.boss.breakTimer > 0);
    assert.ok(before.length > 4 && before.filter(({ alive }) => alive).length >= before.length - 2, 'they went out');
    const fan = game.shots.filter((shot) => shot instanceof Fireball && !before.includes(shot));
    assert.equal(fan.length, i ? C.RAMPART.parting[0] : 0);
    walls = 0;
    assert.ok(play(game, 10, () => !game.boss.invulnerable), 'it stays shut');
    assert.equal(walls, i ? 0 : 1);
  }
});

test("a run carried over during Rampart's warning has the boss's music, and the site hears of a mid-boss", () => {
  const heard = [];
  const game = newGame(3);
  jumpTo(game, 18);
  assert.ok(play(game, 2, () => game.wave === 18));
  assert.ok(!game.boss && game.plan.length === 1);
  listenTo((what) => heard.push(what));
  game.enter();
  assert.deepEqual(heard, ['music boss']);
  jumpTo(game, 18);
  assert.ok(play(game, 2, () => game.wave === 18));
  assert.ok(play(game, 10, () => game.boss));
  assert.ok(sweep(game, 60, () => !game.boss));
  listenTo(() => {});
  const told = heard.filter((what) => what?.type === 'game-event').map(({ detail }) => detail.text).filter((text) => text.includes('boss'));
  assert.equal(told.length, 2, told.join('; '));
  for (const text of told) assert.match(text, /mid-boss RAMPART/);
});

test("destroying one of Leviathan's projectors cuts its beam off", () => {
  const game = atSection(3), beam = () => game.shots.find((shot) => shot instanceof Beam);
  assert.ok(play(game, 30, () => !game.boss.moving && beam()));
  const projector = game.enemies.find((enemy) => enemy.kind === 'beam' && enemy.pos.x === beam().pos.x);
  game.hurtEnemy(projector, 1e6);
  assert.ok(!beam()?.alive);
});

test("Leviathan's last beam projector leaves time to shoot back at it", () => {
  const game = atSection(3);
  assert.ok(play(game, 20, () => !game.boss.moving));
  const guns = game.enemies.filter((enemy) => enemy.kind);
  for (const gun of guns.slice(1)) gun.kill();
  assert.equal(guns[0].kind, 'beam');
  guns[0].hp = 1e6;
  play(game, 5);
  let safe = 0;
  play(game, 34, () => {
    if (!game.shots.some((shot) => shot instanceof Beam && !shot.harmless)) safe += 1;
    return false;
  });
  assert.ok(safe / (34 * 60) > 0.65, `only ${(safe / 2040).toFixed(2)} of the time`);
});

test('every number of the game screen is saved, or is only for show', () => {
  // Sound and screen effects that are over in a moment, and two that loading works out itself.
  const notSaved = ['hitstop', 'shake', 'flash', 'hurtFlash', 'muzzle', 'hitSoundTimer', 'enemySoundTimer', 'milestone', 'startStage'];
  const game = newGame();
  const saved = snapshot(game.app).game;
  const numbers = Object.keys(game).filter((name) => typeof game[name] === 'number');
  assert.deepEqual(numbers.filter((name) => !(name in saved)).sort(), notSaved.sort());
  assert.ok('deadTimer' in saved);
});

// ------------------------------------------------------------- winning and losing ---

/** Fly on, with everything that appears destroyed at once. */
function sweep(game, seconds, until) {
  return play(game, seconds, () => {
    for (const enemy of [...game.enemies]) if (enemy.alive && !enemy.invulnerable) game.hurtEnemy(enemy, 1e6);
    return until();
  });
}

test('clearing a wave pays a bonus and brings the next one', () => {
  const game = newGame();
  assert.ok(sweep(game, 30, () => game.banner?.title === 'WAVE CLEAR'), 'wave 1 never ends');
  assert.equal(game.banner.sub, 'BONUS 250');
  assert.ok(play(game, 5, () => game.wave === 2), 'wave 2 never comes');
  assert.ok(game.plan.length > 0);
});

test('beating a boss unlocks the next stage and goes there, and the last leads to loop 2', () => {
  C.STAGES.forEach((_, stage) => {
    const game = newGame(stage), wave = (stage + 1) * C.BOSS_EVERY;
    jumpTo(game, wave);
    assert.ok(play(game, 20, () => game.boss));
    assert.ok(sweep(game, 120, () => !game.boss), `the boss of stage ${stage + 1} can't be beaten`);
    assert.equal(game.app.settings.unlocked_stage, Math.min(C.STAGES.length, stage + 2));
    assert.ok(sweep(game, 15, () => game.wave === wave + 1), 'no next stage');
    assert.equal(game.bgIndex, (stage + 1) % C.STAGES.length);
    assert.equal(game.loop, stage === C.STAGES.length - 1 ? 1 : 0);
  });
});

test('Rampart is no stage boss: beating it unlocks nothing and leads to wave 19', () => {
  const heard = [];
  listenTo((what) => heard.push(what));
  const game = newGame(3);
  game.app.settings.unlocked_stage = 4;
  jumpTo(game, 17);
  assert.ok(play(game, 5, () => game.wave === 17));
  jumpTo(game, 18);
  assert.ok(play(game, 2, () => game.wave === 18));
  assert.deepEqual([game.banner.title, game.banner.sub], ['WARNING', 'RAMPART APPROACHING']);
  assert.equal(heard.filter((what) => String(what).startsWith('music')).at(-1), 'music boss');
  assert.ok(play(game, 10, () => game.boss));
  assert.ok(sweep(game, 60, () => !game.boss), "it can't be beaten");
  assert.equal(heard.filter((what) => String(what).startsWith('music')).at(-1), 'music stage2');
  assert.equal(game.app.settings.unlocked_stage, 4);
  assert.ok(play(game, 1, () => game.banner?.title === 'RAMPART DOWN'));
  assert.ok(game.breakTimer > C.RAMPART.break_at + 1, 'no time to watch it fall');
  assert.deepEqual(game.powerups.slice(-2).map(({ kind }) => kind)[0], 'heal');
  assert.ok(play(game, 10, () => {
    assert.equal(game.fade, 0);               // the map goes on: no fade to the next stage
    return game.wave === 19;
  }));
  assert.equal(game.stage, 3);
  assert.equal(bossOf(20), 'blizzard');
  assert.ok(!game.boss && game.plan.length > 1);
  listenTo(() => {});
});

test('hits cost health, more on Hard and less on Easy, and end in game over', () => {
  for (const [difficulty, lost] of [['easy', 6], ['normal', 10], ['hard', 14]]) {
    const game = newGame(0, difficulty), { player } = game;
    const hit = () => {
      player.invuln = 0;
      game.shots.push(new EnemyShot(player.pos, new Vec(0, 0), C.ORB_DAMAGE));
      fly(game, frame++, false);
    };
    hit();
    assert.equal(player.health, C.PLAYER_HEALTH - lost, difficulty);
    for (let n = 0; n < 40 && player.health > 0; n++) {
      game.hitstop = 0;
      hit();
    }
    assert.equal(player.health, 0);
    for (let n = 0; n < 300 && game.app.top === game; n++) fly(game, frame++, false);
    assert.equal(game.app.top.constructor.name, 'GameOver');
    game.app.top.draw(checkedPainter());
  }
});

test('every pick-up does what it says', () => {
  const effects = {
    power: ({ player }) => player.weapon === 2,
    rapid: ({ player }) => player.rapid === C.RAPID_TIME,
    missile: ({ player }) => player.missiles === C.MISSILE_TIME,
    shield: ({ player }) => player.shield === C.SHIELD_TIME && player.takeHit(50) === 'shield',
    heal: ({ player }) => player.health === 40 + C.HEAL_AMOUNT,
    pulse: ({ shots, rings }) => shots.length === 0 && rings.length > 1,
    salvo: ({ missiles }) => missiles.length === 6,
    bank: ({ multiplier, coinsCollected, rings }) => multiplier === 1.5 && coinsCollected === 1 && !rings[0].alive,
    energy: ({ player }) => player.energy === C.ENERGY_MAX,
    bomb: ({ player }) => player.bombs === 3,
  };
  assert.deepEqual(Object.keys(effects).sort(), [...POWER_KINDS].sort());
  for (const [kind, works] of Object.entries(effects)) {
    const game = newGame();
    Object.assign(game.player, { health: 40, energy: 10, invuln: 0 });
    game.shots.push(new EnemyShot(new Vec(200, 200), new Vec(0, 100), C.ORB_DAMAGE));
    game.rings.push(new Ring(new Vec(100, 100), false, true));
    game.collect(kind);
    assert.ok(works(game), kind);
  }
});

test('boost runs dry, and refills by itself on Easy only', () => {
  for (const difficulty of C.DIFFICULTY_NAMES) {
    const { player } = newGame(0, difficulty);
    for (let n = 0; n < 60; n++) player.update(1 / 60, new Set(['ShiftLeft', n % 40 < 20 ? 'KeyA' : 'KeyD']));
    const left = player.energy;
    assert.ok(Math.abs(left - (C.ENERGY_MAX - C.ENERGY_DRAIN)) < 1);
    for (let n = 0; n < 60; n++) player.update(1 / 60, new Set());
    assert.ok(Math.abs(player.energy - left - (difficulty === 'easy' ? C.ENERGY_REGEN : 0)) < 0.01, difficulty);
  }
});

// ----------------------------------------------------------------- autoplay ---

const press = (game, code) => game.handleEvent({ type: 'key', code, char: '' });

function autoGame(stage = 0, difficulty = 'normal') {
  const app = fakeApp();
  const game = new GameScreen(app, difficulty, stage, true);
  app.reset(game);
  return game;
}

/** Let the autopilot fly for some seconds, or until something happens. Returns whether it did. */
function watch(game, seconds, until = () => false) {
  for (let n = 0; n < seconds * 60 && game.app.top === game; n++) {
    if (until()) return true;
    game.app.now += 1000 / 60;
    game.update(1 / 60);
  }
  return until();
}

test('Q switches autoplay, and a new press of any key that flies takes over at once', () => {
  const game = newGame(), { keys } = game.app;
  assert.ok(!game.autoplay && !game.autoplayed);
  keys.add('KeyD');                                   // held all along: it must not cancel it
  press(game, 'KeyQ');
  watch(game, 2);
  assert.ok(game.autoplay && game.autoplayed);
  press(game, 'KeyQ');
  assert.ok(!game.autoplay);
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    game.autoplay = true;
    watch(game, 0.2);
    keys.clear();
    keys.add(code);
    press(game, code);
    assert.ok(!game.autoplay, code);
    Object.assign(game, { hitstop: 0, enemies: [], shots: [] });
    game.player.pos.set(200, 400);
    game.update(1 / 60);
    assert.ok(Math.abs(Math.hypot(game.player.pos.x - 200, game.player.pos.y - 400) - C.PLAYER_SPEED / 60) < 1e-6, code);
  }
  game.autoplay = true;
  for (const code of ['ShiftLeft', 'KeyX']) press(game, code);
  assert.ok(game.autoplay);
  assert.equal(game.player.bombs, 1);                 // a bomb by hand
});

test('autoplay starts off, stays with a retry only if it is still on, and the menus can switch it', () => {
  const game = newGame();
  assert.ok(!game.autoplay);
  game.pause();
  const { menu } = game.app.top;
  const item = menu.items.find(({ label }) => label === 'AUTOPLAY');
  item.activate();
  assert.ok(game.autoplay && !game.autoplayed);       // it has not flown yet
  assert.equal(item.value(), 'ON');
  assert.ok(!game.autoAgain);                         // it was not how the run began
  const started = autoGame();
  assert.ok(started.autoplay && started.autoAgain);
  press(started, 'KeyA');
  assert.ok(!started.autoAgain);                      // you took over
});

test('the DIFFICULTY screen can start a run on autoplay, by key or by click, and forgets the choice', () => {
  for (const click of [false, true]) {
    const app = Object.assign(fakeApp(), { settings: { ...save.DEFAULT_SETTINGS } });
    const settings = Object.keys(app.settings);
    const open = () => {
      app.reset(new MainMenu(app));
      app.top.menu.items[0].activate();
      return app.top;
    };
    const screen = open(), { menu } = screen, row = menu.items.findIndex(({ label }) => label === 'AUTOPLAY');
    if (click) screen.handleEvent({ type: 'down', x: menu.rows[row].centerx, y: menu.rows[row].centery });
    else {
      menu.index = row;
      screen.handleEvent({ type: 'key', code: 'Enter', char: '' });
    }
    assert.equal(menu.items[row].value(), 'ON');
    menu.items[1].activate();
    assert.ok(app.top instanceof GameScreen && app.top.autoplay);
    assert.deepEqual(Object.keys(app.settings), settings);
    assert.equal(open().menu.items[row].value(), 'OFF');
  }
});

test('a run that was on autoplay saves no score and unlocks nothing, even if you fly the rest yourself', () => {
  const game = autoGame();
  watch(game, 1);
  press(game, 'KeyA');
  jumpTo(game, 5);
  assert.ok(play(game, 20, () => game.boss));
  assert.ok(sweep(game, 60, () => !game.boss));
  assert.equal(game.app.settings.unlocked_stage, 1);
  assert.ok(game.score > 0);
  assert.equal(game.best, 0);

  game.autoplay = true;                               // and going down with it on ends in the usual screen
  Object.assign(game.player, { health: 1, invuln: 0, shield: 0 });
  game.hitPlayer(10);
  watch(game, 5);
  const over = game.app.top;
  assert.equal(over.constructor.name, 'GameOver');
  assert.ok(!over.enteringName);
  const texts = [];
  over.draw(fakePainter(([what, , text]) => { if (what === 'text') texts.push(text); }));
  assert.ok(texts.includes('AUTOPLAY RUN - SCORE NOT SAVED'));
  const told = [];
  listenTo((what) => { if (what?.detail) told.push(what.detail.text); });
  site.over(game);
  listenTo(() => {});
  assert.match(told[0], /score is not saved/);
  over.handleEvent({ type: 'key', code: 'KeyR', char: 'r' });
  assert.ok(game.app.top instanceof GameScreen && game.app.top !== game && game.app.top.autoplay);
});

test('autoplay carries over to a new tab, and older saved runs still load', () => {
  const game = autoGame(3);
  watch(game, 8);
  for (const on of [true, false]) {
    game.autoplay = on;
    snapshot(game.app);
    localStorage.setItem('resume:/', String(Date.now()));
    const tab = fakeApp();
    assert.ok(live.resume(tab));
    const [copy] = tab.screens;
    assert.deepEqual([copy.autoplay, copy.autoplayed, copy.startAuto], [on, true, true]);
    tab.screens.pop();
    if (on) watch(copy, 5);
  }
  const old = JSON.parse(localStorage.getItem('plane-war-live'));
  delete old.run.autoplay;
  localStorage.setItem('plane-war-live', JSON.stringify(old));
  localStorage.setItem('resume:/', String(Date.now()));
  const tab = fakeApp();
  assert.ok(live.resume(tab));
  assert.deepEqual([tab.screens[0].autoplay, tab.screens[0].autoplayed], [false, false]);
});

test('the site and the screen say when the computer is flying', () => {
  const heard = [];
  listenTo((what) => { if (what?.detail) heard.push(what.detail.state); });
  const game = autoGame(), texts = [];
  const draw = () => {
    texts.length = 0;
    game.draw(fakePainter(([what, , text]) => { if (what === 'text') texts.push(text); }));
    return texts.includes('AUTOPLAY - MOVE TO TAKE OVER');
  };
  site.start(game);
  assert.ok(draw());
  press(game, 'KeyA');
  site.start(game);
  assert.ok(!draw());
  assert.deepEqual(heard.map((state) => state.includes('autoplay')), [true, false]);
  listenTo(() => {});
});

test('a slip on Q costs nothing, and the screen says what autoplay costs', () => {
  const game = newGame(), texts = [];
  const shown = (text) => {
    texts.length = 0;
    game.draw(fakePainter(([what, , words]) => { if (what === 'text') texts.push(words); }));
    return texts.includes(text);
  };
  const slip = (seconds) => {
    press(game, 'KeyQ');
    assert.ok(shown('SCORE WILL NOT BE SAVED'));
    watch(game, seconds);
    press(game, 'KeyA');
    assert.ok(!shown('SCORE WILL NOT BE SAVED'));
  };
  slip(0.6);
  assert.ok(!game.autoplayed && !shown('SCORE NOT SAVED'));
  slip(0.6);                                          // but slips add up
  assert.ok(game.autoplayed && shown('SCORE NOT SAVED'));
  press(game, 'KeyQ');
  assert.ok(!shown('SCORE WILL NOT BE SAVED'));       // it knows by now
  assert.ok(shown('AUTOPLAY - MOVE TO TAKE OVER'));
  game.pause();                                       // where moving takes nothing over
  assert.ok(!shown('AUTOPLAY - MOVE TO TAKE OVER'));
  game.app.screens.pop();
  Object.assign(game.player, { health: 1, invuln: 0, shield: 0 });
  game.hitPlayer(10);
  assert.ok(!shown('AUTOPLAY - MOVE TO TAKE OVER'));
  press(game, 'KeyQ');
  assert.ok(game.autoplay);                           // too late to switch
});

test('RESTART keeps autoplay only if it was chosen for the run and is still on', () => {
  for (const [chosen, takeOver, expected] of [[true, false, true], [true, true, false], [false, false, false]]) {
    const game = chosen ? autoGame() : newGame(), { app } = game;
    app.pop = () => app.screens.pop();
    if (takeOver) press(game, 'KeyA');
    game.pause();
    const pick = (label) => app.top.menu.items.find((item) => item.label === label).activate();
    pick('RESTART');
    pick('YES');
    assert.ok(app.top instanceof GameScreen && app.top !== game);
    assert.deepEqual([app.top.autoplay, app.top.startAuto], [expected, expected]);
  }
});

test('the choice on the DIFFICULTY screen goes through the stage select', () => {
  for (const auto of [true, false]) {
    const app = Object.assign(fakeApp(), { settings: { ...save.DEFAULT_SETTINGS, unlocked_stage: 3 } });
    app.reset(new MainMenu(app));
    const pick = (label) => app.top.menu.items.find((item) => item.label === label).activate();
    app.top.menu.items[0].activate();
    if (auto) pick('AUTOPLAY');
    pick('NORMAL');
    pick('STAGE 3');
    assert.ok(app.top instanceof GameScreen);
    assert.deepEqual([app.top.startStage, app.top.autoplay], [2, auto]);
  }
});

test('switching autoplay in the pause menu is saved too', () => {
  for (const on of [true, false]) {
    const game = autoGame();
    watch(game, 2);
    game.autoplay = !on;
    live.autosave(game.app, 5);
    game.pause();
    live.autosave(game.app, 0.01);
    game.app.top.menu.items.find(({ label }) => label === 'AUTOPLAY').activate();
    live.autosave(game.app, 0.01);
    localStorage.setItem('resume:/', String(Date.now()));
    const tab = fakeApp();
    assert.ok(live.resume(tab));
    assert.equal(tab.screens[0].autoplay, on);
  }
});

/** An autopilot in an empty sky, with nothing coming. */
function quietGame() {
  const game = autoGame();
  Object.assign(game, { plan: [], enemies: [], shots: [], breakTimer: 1e6 });
  game.player.invuln = 0;
  return game;
}
const slow = (x, y, vy = 0) => new EnemyShot(new Vec(x, y), new Vec(0, vy), 10);
const still = (x, y) => new Enemy(IMG.fighter, x, y, 1e9);
const crowd = ({ pos }) => [[-70, -60], [70, -60], [0, -90], [-80, 20], [80, 20]].map(([x, y]) => slow(pos.x + x, pos.y + y));

test('the autopilot bombs when it is crowded and hurt or has bombs to spare, and only then', () => {
  const full = C.MAX_BOMBS;
  for (const [health, bombs, crowded, expected] of [[30, 2, true, 1], [100, 2, true, 0], [100, full, true, 1], [30, full, false, 0]]) {
    const game = quietGame(), { player } = game;
    Object.assign(player, { health, bombs });
    if (crowded) game.shots = crowd(player);
    for (let n = 0; n < 60; n++) {
      if (n === 45) game.hitPlayer(1);
      watch(game, 1 / 60);
    }
    assert.equal(bombs - player.bombs, expected, `${health} health, ${bombs} bombs, ${crowded ? 'crowded' : 'alone'}`);
  }
});

test('with nothing to do the autopilot wanders, and it flies to a pick-up', () => {
  const game = quietGame(), { player } = game;
  let still = 0, longest = 0;
  watch(game, 30, () => {
    still = game.pilot.keys.size ? 0 : still + 1;
    longest = Math.max(longest, still);
    return false;
  });
  assert.ok(longest < 4 * 60, `${longest / 60} s without moving`);
  for (const x of [80, 370]) {
    const taken = [], { collect } = game;
    game.collect = (kind) => taken.push(kind);
    game.powerups = [new PowerUp('shield', new Vec(x, 300))];
    assert.ok(watch(game, 4, () => taken.length), `at ${x}, the plane at ${player.pos.x}`);
    game.collect = collect;
  }
});

test('the autopilot moves about under a big target too, and never leaves it', () => {
  const game = quietGame(), { player } = game, big = still(225, 100);
  big.rect.w = 230;
  big.rect.setCenter(225, 100);
  game.enemies = [big];
  watch(game, 3);
  let left = C.WIDTH, right = 0;
  watch(game, 20, () => {
    left = Math.min(left, player.pos.x);
    right = Math.max(right, player.pos.x);
    return false;
  });
  assert.ok(right - left > 30, `it stayed between ${left} and ${right}`);
  assert.ok(left > 110 && right < 340, `it strayed to ${left} and ${right}`);
});

test('the autopilot flies to the dark ports of Rampart while the others are lit', () => {
  for (const gap of [1, 9]) {
    const game = autoGame(3);
    jumpTo(game, 18);
    assert.ok(watch(game, 20, () => game.boss && !game.boss.entering));
    const { boss, player } = game;
    Object.assign(boss, { gap, wall: 0.9 });
    const x = boss.wayThrough;
    player.pos.x = C.WIDTH - x;                       // on the wrong side
    game.shots = [];
    watch(game, 0.85, () => {
      player.health = C.PLAYER_HEALTH;
      return false;
    });
    assert.ok(Math.abs(player.pos.x - x) < 45, `${player.pos.x}, the gap at ${x}`);
  }
});

test("the autopilot sees the circle of Leviathan's heat, even in a crowd", () => {
  const game = autoGame(6), { player } = game;
  jumpTo(game, 35);
  assert.ok(watch(game, 60, () => {
    player.health = C.PLAYER_HEALTH;
    return game.boss && !game.boss.entering;
  }));
  const { pilot, boss } = game, range = C.LEVIATHAN.vent_range;
  player.pos.set(boss.pos.x, boss.pos.y + range + 20);
  game.shots = [-90, -45, 0, 45, 90, 120].map((x) => slow(player.pos.x + x, player.pos.y + 160));
  boss.vent = 0.8;
  for (let n = 0; n < 60; n++) pilot.update(1 / 60, game);
  assert.ok([...pilot.halfW].slice(0, pilot.count).includes(range));
});

test('the autopilot thinks now and then, and takes a moment to see something new', () => {
  const game = quietGame(), { pilot, player } = game, { think } = Object.getPrototypeOf(pilot);
  let thoughts = 0;
  pilot.think = (screen) => {
    thoughts++;
    return think.call(pilot, screen);
  };
  watch(game, 4);
  assert.ok(thoughts >= 34 && thoughts <= 41, `${thoughts} thoughts in 4 s`);
  game.shots = Array.from({ length: 40 }, (_, i) => slow(20 + i * 10, 450));
  watch(game, 0.14);
  assert.equal(pilot.count, 0);
  watch(game, 0.4);
  assert.equal(pilot.count, 40);

  // A plane above the screen is not to be seen yet, however long it waits there.
  const lurker = still(player.pos.x, -60);
  Object.assign(game, { shots: [], enemies: [lurker] });
  watch(game, 1);
  player.pos.y = 200;
  lurker.pos.y = 60;
  lurker.rect.setCenter(player.pos.x, 60);
  watch(game, 0.14);
  assert.equal(pilot.count, 0);
  watch(game, 0.3);
  assert.equal(pilot.count, 1);
});

test('the autopilot never lets itself be driven up among the guns', () => {
  const highest = [4, 5].map((stage) => {
    seed(7);
    const game = autoGame(stage, 'hard'), { player } = game;
    let top = C.HEIGHT;
    watch(game, 120, () => {
      player.health = C.PLAYER_HEALTH;
      top = Math.min(top, player.pos.y);
      return false;
    });
    return Math.round(top);
  });
  assert.ok(Math.min(...highest) > 285, `it got up to ${highest}`);
});

test('the autopilot spends energy to get out when flying is too slow', () => {
  for (const [half, expected] of [[130, true], [50, false]]) {              // a wide row of shots, and a narrow one
    const game = quietGame(), { player } = game, { x, y } = player.pos;
    for (let off = -half; off <= half; off += 20) game.shots.push(slow(x + off, y - 130, 330));
    assert.equal(watch(game, 0.8, () => player.boosting && game.pilot.evading), expected, `${half} px to each side`);
  }
});

test('the line about the autopilot fades while the plane is over it', () => {
  const game = quietGame(), { hudFade } = game;
  const over = (x, y) => {
    for (let n = 0; n < 120; n++) hudFade.update(1 / 60, new Rect(x - 25, y - 23, 50, 46));
    return hudFade.note;
  };
  assert.equal(over(360, 670), 0);
  assert.equal(over(225, 400), 255);
});

test('the autopilot obeys the rules of the plane and its lines are smooth', () => {
  const game = autoGame(4), { player } = game, real = player.update.bind(player);
  let turns = 0, frames = 0, last = '';
  player.update = (dt, keys) => {
    const { x, y } = player.pos, { energy } = player;
    real(dt, keys);
    const moved = Math.hypot(player.pos.x - x, player.pos.y - y);
    assert.ok(moved <= C.PLAYER_SPEED * (player.boosting ? C.BOOST_MULT : 1) * dt * 1.0001, `${moved} px in a frame`);
    if (player.boosting) assert.ok(energy > 0 && player.energy < energy);
    const held = [...keys].filter((key) => key !== 'ShiftLeft').join();
    if (held !== last) turns++;
    last = held;
    frames++;
  };
  watch(game, 90, () => {
    player.health = C.PLAYER_HEALTH;
    return false;
  });
  assert.ok(frames > 4000);
  assert.ok(turns / (frames / 60) < 4, `${(turns / (frames / 60)).toFixed(1)} changes of course a second`);
});

test('the autopilot never touches the dice of the game', () => {
  const dice = seed(3), game = autoGame(3);
  watch(game, 6);
  const before = dice();
  for (let n = 0; n < 60; n++) game.pilot.update(1 / 60, game);
  assert.equal(dice(), before);
});

/** Every picture here is a solid box, so shots hit the whole plane. Let only its middle count again. */
function trueSize(player) {
  const { w, h } = IMG.player, half = [w, h].map((size) => size * C.CORE_HITBOX / 2), cores = new Map();
  const core = (body) => new Mask(body.w, body.h, Uint8Array.from({ length: body.w * body.h }, (_, i) =>
    Number(Math.abs(i % body.w - body.w / 2) < half[0] && Math.abs(Math.floor(i / body.w) - body.h / 2) < half[1])));
  Object.defineProperty(player, 'coreMask', {
    get: () => cores.get(player.image) ?? cores.set(player.image, core(player.image)).get(player.image),
    set() {},
  });
}

for (const [difficulty, seeds] of [['hard', [1, 2, 3]], ['normal', [1]], ['easy', [1]]]) {
  test(`the autopilot beats the whole game on ${difficulty}`, () => {
    const wins = seeds.filter((n) => {
      seed(100 + n);
      const game = autoGame(0, difficulty);
      trueSize(game.player);
      return watch(game, 1800, () => game.wave > C.STAGES.length * C.BOSS_EVERY);
    });
    assert.deepEqual(wins, seeds);
  });
}

test('the autopilot can start on any stage on Hard and beat its boss', () => {
  C.STAGES.forEach((_, stage) => {
    seed(200 + stage);
    const game = autoGame(stage, 'hard');
    trueSize(game.player);
    assert.ok(watch(game, 600, () => game.wave > (stage + 1) * C.BOSS_EVERY), `stage ${stage + 1}`);
  });
});

test('the autopilot flies every stage, on every difficulty and on loop 2, without errors', () => {
  C.STAGES.forEach((_, stage) => {
    const game = autoGame(stage, C.DIFFICULTY_NAMES[stage % 3]), painter = checkedPainter();
    const alive = () => {
      game.player.health = C.PLAYER_HEALTH;
      return false;
    };
    for (const wave of [0, (stage + 1) * C.BOSS_EVERY, (stage + C.STAGES.length) * C.BOSS_EVERY + 4]) {
      if (wave) jumpTo(game, wave);
      for (let n = 0; n < 40; n++) {
        watch(game, 1, alive);
        game.draw(painter);
        checkNumbers(game);
      }
    }
    assert.equal(game.app.top, game);
  });
});

// ------------------------------------------------------------------- fights ---

/** A painter that refuses numbers that are not real ones. */
function checkedPainter() {
  return fakePainter((what) => {
    for (const value of what.flat()) assert.ok(typeof value !== 'number' || Number.isFinite(value), `drew ${what}`);
  });
}

/** Every number the game holds, at any depth, is a real one. */
function checkNumbers(game) {
  const bad = (value) => typeof value === 'number' && !Number.isFinite(value);
  const objects = [game, game.player, ...game.enemies, ...game.shots, ...game.bullets, ...game.missiles, ...game.rings, ...game.powerups];
  for (const object of objects) {
    for (const [name, value] of Object.entries(object)) {
      const broken = bad(value) || (value instanceof Vec && (bad(value.x) || bad(value.y)));
      assert.ok(!broken, `${object.constructor.name}.${name} is ${value instanceof Vec ? `${value.x}, ${value.y}` : value}`);
    }
  }
}

for (const [i, { name, boss }] of C.STAGES.entries()) {
  test(`a minute in ${name} and a minute with its boss run without errors`, () => {
    const game = newGame(i), painter = checkedPainter();
    const second = () => {
      for (let n = 0; n < 10; n++) {
        play(game, 0.1);
        game.draw(painter);
      }
      checkNumbers(game);
    };
    for (let n = 0; n < 60; n++) second();
    assert.ok(game.kills > 0);
    jumpTo(game, (i + 1) * C.BOSS_EVERY);
    let met = false;
    for (let n = 0; n < 60; n++) {
      second();
      met ||= game.boss?.key === boss;
    }
    assert.ok(met, `${boss} never came`);
  });
}

test('the whole fight with Rampart, drawn all the way, on every difficulty and on loop 2', () => {
  for (const [difficulty, loop] of [['easy', 0], ['normal', 0], ['hard', 0], ['hard', 1]]) {
    const game = atRampart(difficulty, loop), painter = checkedPainter(), wave = game.wave, start = frame;
    assert.ok(game.boss instanceof Rampart);
    const seen = new Set();
    for (let n = 0; game.wave === wave && n < 1800; n++) {
      play(game, 0.1);
      game.draw(painter);
      if (n % 10 === 0) checkNumbers(game);
      if (!game.boss) continue;
      const { marks, hp, maxHp } = game.boss;
      const guns = game.enemies.reduce((sum, enemy) => (enemy instanceof RampartGun ? sum + Math.max(0, enemy.hp) : sum), 0);
      assert.ok(hp >= guns && hp <= maxHp, 'the bar does not match the guns');
      assert.ok(marks.every((mark, i) => mark > 0 && mark < 1 && (!i || mark < marks[i - 1])));
      seen.add(game.enemies.length > 1 ? 'guns' : `core ${game.boss.phase}`);
    }
    assert.equal(game.wave, wave + 1, `${difficulty}: not beaten in three minutes`);
    assert.deepEqual([...seen], ['guns', 'core 1', 'core 2', 'core 3']);
    assert.ok((frame - start) / 60 > 25, `${difficulty}: over in ${(frame - start) / 60} s`);
  }
});
