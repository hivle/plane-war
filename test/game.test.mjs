/** Quick checks of the numbers in config.ts, the waves, the saves and every fight. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { after, beforeEach } from 'node:test';
import { close, fakeApp, fakePainter, fly, jumpTo, load, seed } from './harness.mjs';

const C = await load('config');
const { IMG, MUSIC_FILES, POWER_KINDS } = await load('assets');
const { POWERUPS, Ring } = await load('pickups');
const live = await load('live');
const save = await load('save');
const { GameScreen } = await load('game');
const { Beam } = await load('leviathan');
const { Vec } = await load('gfx');
const { Bullet, EnemyShot, Fireball, Missile, PatternShot, Rocket, fireballTurns } = await load('shots');
const { buildWave } = await load('waves');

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
  const kinds = new Set();
  for (let n = 1; n <= 70; n++) for (const [, kind] of buildWave(n)) kinds.add(kind);
  for (const kind of kinds) {
    game.enemies = [];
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
  for (const quiet of ['darts', 'drones', 'wall', 'carrier', 'flagCarrier', 'kite']) kinds.delete(quiet);     // no aimed fire, or the same as dart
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
    for (const { boss } of STAGES) {
      for (const health of [1, 0.5, 0.2]) {
        assert.ok(check(boss, (game) => {
          game.spawnBoss(boss, 1);
          if (boss !== 'leviathan') game.boss.hp *= health;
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
    assert.ok(play(game, 12, () => game.shots.some((shot) => shot instanceof Fireball)), `none in section ${section}`);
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
  play(game, 10);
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
  assert.deepEqual(fans, [[4, true], [5, true], [6, true]]);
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
