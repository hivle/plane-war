/** Quick checks of the numbers in config.ts, the waves, the saves and every fight. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { after, beforeEach } from 'node:test';
import { close, fakeApp, fly, jumpTo, load, seed } from './harness.mjs';

const C = await load('config');
const { MUSIC_FILES } = await load('assets');
const live = await load('live');
const save = await load('save');
const { GameScreen } = await load('game');
const { Beam } = await load('leviathan');
const { Vec } = await load('gfx');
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

test('every stage has a real boss, real patrols, a map and music', () => {
  for (const stage of C.STAGES) {
    assert.ok(stage.boss in C.BOSSES, stage.boss);
    for (const patrol of stage.patrol) assert.ok(patrol in C.PATROLS, patrol);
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
