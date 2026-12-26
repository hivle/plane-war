/** Quick checks of the numbers in config.ts, the waves, the saves and every fight. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { after, beforeEach } from 'node:test';
import { close, fakeApp, fly, jumpTo, load, seed } from './harness.mjs';

const C = await load('config');
const { IMG, MUSIC_FILES, POWER_KINDS } = await load('assets');
const live = await load('live');
const save = await load('save');
const { GameScreen } = await load('game');
const { Beam } = await load('leviathan');
const { Vec } = await load('gfx');
const { Bullet, EnemyShot, Missile, PatternShot, Rocket } = await load('shots');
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

/** Save the run, load it in another tab, save it there: nothing may have changed. */
function checkCarriesOver(game) {
  const before = snapshot(game.app);
  localStorage.setItem('resume:/', String(Date.now()));
  const tab = fakeApp();
  assert.ok(live.resume(tab), 'the run did not load');
  assert.deepEqual(snapshot(tab), before);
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
    checkCarriesOver(game);
    assert.ok(play(game, 3, () => {
      if (beam()) assert.equal(beam().pos.x - game.boss.pos.x, offset);
      return !beam();
    }));
  }
  assert.deepEqual(sides, [-1, 1, -1]);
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

// ------------------------------------------------------------------- fights ---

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
    const game = newGame(i);
    for (let second = 0; second < 60; second++) {
      play(game, 1);
      checkNumbers(game);
    }
    assert.ok(game.kills > 0);
    jumpTo(game, (i + 1) * C.BOSS_EVERY);
    let met = false;
    for (let second = 0; second < 60; second++) {
      play(game, 1);
      checkNumbers(game);
      met ||= game.boss?.key === boss;
    }
    assert.ok(met, `${boss} never came`);
  });
}
