/** Plays a fixed run through each stage and prints a digest (a short fingerprint) of all
 *  that happened: what was drawn, every sound, every number of every object. A change
 *  that is not meant to alter the game must leave all the digests as they were, so run
 *  this before and after it. They are never stored: any real change moves them. */
import { createHash } from 'node:crypto';
import { close, fakeApp, fakePainter, fly, jumpTo, listenTo, load, seed } from './harness.mjs';

const C = await load('config');
const { POWER_KINDS } = await load('assets');
const { GameScreen } = await load('game');
const { Vec } = await load('gfx');

const numbers = (object) => Object.keys(object).sort().flatMap((name) => {
  const value = object[name];
  return typeof value === 'number' ? [name, value] : value instanceof Vec ? [name, value.x, value.y] : [];
});

for (let stage = 0; stage < C.STAGES.length; stage++) {
  const dice = seed(100 + stage);
  const hash = createHash('sha1');
  const note = (what) => hash.update(JSON.stringify(what));
  listenTo(note);
  const app = fakeApp();
  const game = new GameScreen(app, C.DIFFICULTY_NAMES[(stage + 1) % 3], stage);
  app.reset(game);
  const painter = fakePainter(note);
  let frame = 0;

  const play = (seconds, immortal, until = () => false) => {
    for (const end = frame + seconds * 60; frame < end && !until(); frame++) {
      if (frame % 300 === 299) game.drop(POWER_KINDS[(frame - 299) / 300 % POWER_KINDS.length], game.player.pos);
      fly(game, frame, immortal);
      if (frame % 6) continue;
      game.draw(painter);
      const { enemies, bullets, missiles, shots, rings, powerups, hulks, effects, player } = game;
      for (const object of [player, ...enemies, ...bullets, ...missiles, ...shots, ...rings, ...powerups, ...hulks, ...effects]) {
        note([object.constructor.name, ...numbers(object)]);
      }
      note([dice(), ...numbers(game)]);
    }
  };

  play(60, true);
  const bossWave = (stage + 1) * C.BOSS_EVERY;
  jumpTo(game, bossWave);
  play(300, true, () => game.wave > bossWave);              // the boss, to the end
  const fought = Math.round(frame / 60 - 60);
  jumpTo(game, (stage + C.STAGES.length) * C.BOSS_EVERY + 3);     // the same stage on the second loop
  play(120, false, () => app.top !== game);                 // this time it can be shot down
  console.log(`stage ${stage + 1}  ${hash.digest('hex').slice(0, 16)}  ${game.kills} kills, score ${game.score}, `
    + `boss ${game.wave > bossWave ? 'beaten' : 'alive'} after ${fought} s, then ${app.top === game ? 'survived' : 'shot down'}`);
}
await close();
