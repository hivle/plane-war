# Plane War

A vertical-scrolling arcade shooter that runs in the browser. It started as a
Grade 10 CS project in Python and has grown into a full arcade game: seven
stages, waves of enemies, three-phase bosses, a warship longer than the
screen, power-ups, score combos, high scores and a complete menu system.

**Play it: https://henrywu.app/plane-war/** (no download, nothing to install)

It is written in TypeScript, using [Phaser](https://phaser.io/) for drawing,
sound and input and [Vite](https://vite.dev/) to build.

## Run it on your own computer

You need [Node.js](https://nodejs.org/) 20.19 or newer.

```
npm install        # once
npm run dev        # play it at the address it prints; reloads as you edit
npm run build      # make the website in dist/
npm run offline    # the same game as one file, dist-offline/PlaneWar.html, that plays without internet
npm run check      # check the code for type errors
npm test           # play every stage and boss without a browser, and check waves and saves
npm run replay     # print a fingerprint of a fixed run through each stage
```

Use `npm run replay` when tidying code: if nothing in the game was meant to
change, it prints the same lines before and after.

The website is rebuilt and published automatically on every update to `main`
(see `.github/workflows/web.yml`). `dist/` is a complete static site: it needs
no server beyond something that hosts files.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrow keys | Fly |
| `Shift` | Boost while moving (uses energy) |
| `X` or `B` | Drop a bomb: a shockwave that erases enemy shots and hits every enemy on screen |
| `Q` | Autoplay on or off: the computer flies |
| `P` or `Esc` | Pause |
| Menus | Arrow keys or `W`/`S` to move, `Enter`/`Space` to choose, `Left`/`Right` to change a setting, `Esc` to go back. The mouse works too (hover and left-click; scroll over a slider). |

Firing is automatic. The game pauses by itself if the tab or window loses
focus. There are no touch controls yet, so it needs a keyboard to fly.

### Autoplay

With autoplay on, the computer flies and you watch. Press any key that flies the
plane to take over at once; `X` or `B` still drops a bomb by hand. Turn it on with
`Q`, in the pause menu, or on the Difficulty screen to start a run with it. It
plays by your rules and only reacts to what is on the screen, but it does so well:
it gets through all seven stages on Easy, Normal and Hard. After that every loop is
harder, so one day it will go down.

A run in which it has flown can't enter the high-score table or unlock stages,
even if you fly the rest yourself; the top right corner then says "SCORE NOT
SAVED". Its first second is free, in case you hit `Q` by accident.

## How the game plays

The browser campaign has four waves and a boss per stage, and a second boss halfway
through stage 4. Beat Leviathan
to loop back to the desert at higher difficulty. Settings, high scores and stage
unlocks stay in the browser. A run in progress from an older version cannot
carry on in this one.

| Stage | Boss | Pattern |
| --- | --- | --- |
| Desert Canyon | Rotor | Alternating fans and rocket pairs |
| Coastline | Manta | Crossing streams from the wings |
| Night Front | Eclipse | Reversing spirals |
| Frost Pass, wave 3 | Rampart (mid-boss) | Walls of shards with a way through, and waves of fireballs |
| Frost Pass | Blizzard | Shifting gaps in a wall of shots |
| Ash Ridge | Furnace | Ring bursts and drone escorts |
| Lost Valley | Phoenix | Wing sweeps, homing rockets and, near the end, a beam |
| Stratosphere | Leviathan | Four gun decks, then the reactor core |

Rampart is a flying fortress as wide as the screen. It holds at the top for about a
minute, and it is the only boss that comes in the middle of a stage: beating it leads
to the next wave and unlocks nothing.

- Two turrets fire fans of orbs and two launchers throw waves of slow, spinning
  fireballs. Break all four to open the shutters over the core.
- Now and then the ports along its front edge light up, and a second later a wall of
  shards drops from every lit one. The three dark ports mark the way through. The first
  warning is longer, and on Easy they all are.
- The open core sweeps two arms of fireballs across each other. It hides twice more: the
  first time behind a wall, the second time behind a wide fan of fireballs. The ones
  already in the air drift on.
- It flies at your height and is solid: you can't fly past its front edge, and flying
  into it hurts.

It drops a power-up when its last gun is gone, with a Repair if you are hurt, and both
again at the end. The marks on its health bar show where the core opens and hides.

Leviathan is the long fight at the end: two and a half to four minutes,
against up to about half a minute for the flying ones. The ship is wider than the
screen and nearly four screens long. You fly over it, so touching the hull does
no harm. It slides down the screen and stops at five sections:

1. **Bow Guns**: two turrets and a dome that fires rings and spirals of orbs, and rings of slow fireballs.
2. **Broadside**: three turrets and two missile silos that open before they fire.
3. **Flight Deck**: two hangars that launch drones (darts once badly damaged), a dome and a turret.
4. **Beam Battery**: three beam projectors and two turrets. A thin line flickers
   for a second where a beam is about to fire. At least one lane is always free,
   and destroying a projector cuts its beam off.
5. **Reactor**: the core, with three phases. It can only be hurt while its shutters are open.
   Don't hug it: a red circle fills up around the core, then a heat burst burns anything inside.

Destroy every gun in a section and the ship moves on, which gives you a short
rest and a power-up. The second and fourth sections also drop a Repair. The
health bar shows the whole ship, with a mark where each section ends.

Every wave has its own mix of enemies, and each stage leans on something new:
swarms, slow shots to weave through, walls of Fighters with a gap in them,
bursts of Darts. Dreadnought, Carrier and Warlord fly regular patrols alongside
Dart, Kite and Swift. From stage 2 on, the last wave before each boss brings a
Carrier or a Warlord at full size that stops to fight.

POWER changes the plane's appearance and firing pattern. Enemy shots only hit the
middle of the plane, which is the same size at every power level; the body that
touches enemies and collects pick-ups matches the airframe you see, and turning
never changes it.

Boosting drains the energy meter in the bottom-left console. Every ring or coin
tops it up a little and an ENERGY pick-up fills it; on Easy it also refills by
itself while Shift is up. Green rings add 0.06 to the multiplier. Every third
pickup is a gold coin worth triple the base points. Every 50 coins grant Repair at
70 health or less, or Rapid otherwise.

The bays in a boss's wings slide open to release drones or darts. Pulse clears
shots and drops up to four pickups. Bank adds half a multiplier level and
collects all rings and coins, and Salvo launches six missiles. See How to Play
for the full roster.

The original blue plane banks up to 4.5 degrees and levels out at either edge.
Level one fires classic orange bolts. Level two mixes in fast cyan lances
every third volley. Level three adds violet waves on the wings. Level four
adds gold bursts that damage nearby enemies on impact.
Level five evolves the white fighter with forward winglets, split wings,
twin blue engines and a center lance on every volley.
Watch for red shards that accelerate, curved crescents, and
embers that stall briefly before surging forward. Small spinning fireballs turn
up on every stage, from every boss and along the whole of Leviathan: they are
slow and hang in the air, so the longer you wait, the less room is left. They
roll as they fly, so the faster ones of Hard and later loops spin faster too.

## Settings and saves

The Settings menu (main menu or pause menu) has music on/off, music and sound
effect volume, screen shake, an FPS counter, the default difficulty and a
high-score reset.

Settings, high scores and unlocked stages are kept in your browser's storage,
so they belong to that browser on that device. Clearing the site's data erases
them.

A run in progress is also saved about once a second. If the games site reopens
the game in a new tab, the run carries on there, paused.

## Art, sound and music

[ASSETS.md](resources/ASSETS.md) says what every file is for and how to replace one.
[CREDITS.md](resources/CREDITS.md) lists the free (CC0) art, music and sound, and the
AI-generated art. The stage 1 theme (`resources/sound/stage1.ogg`,
with an `.mp3` copy for browsers that can't play `.ogg`) plays from the title screen
straight into Desert Canyon.

## Project layout

```
index.html        # The web page the game runs in
src/
  main.ts         # Entry point: starts Phaser, loading bar, input, the game loop
  config.ts       # Tuning numbers (speeds, hp, waves, timers, difficulty) in one place
  app.ts          # The stack of screens; only the top one gets input and updates
  game.ts         # The game screen: spawning, collisions, scoring, drops
  waves.ts        # Which enemies each wave sends, and when
  hud.ts          # Score, health bars and the console, drawn over the game
  entity.ts       # What everything that moves is built on: position, picture, hit mask, animation
  player.ts       # The player's plane
  autopilot.ts    # Autoplay: decides which keys to hold
  shots.ts        # Everything that is fired, by the player and by enemies
  enemies.ts      # The ordinary enemies
  bosses.ts       # The six flying bosses
  warship.ts      # What the bosses built of parts share: guns, shutters, one health bar
  rampart.ts      # The mid-boss as wide as the screen: the fortress, its guns, walls and core
  leviathan.ts    # The full-screen boss: the ship, its guns, beams and core
  pickups.ts      # Score rings, coins and power-ups
  effects.ts      # Explosions, sparks and smoke
  menuScreen.ts   # What every menu screen is built on, and the moving background
  screens.ts      # Menus: main menu, difficulty, stage select, settings, high scores,
                  # credits, pause, game over
  help.ts         # The How to Play pages
  ui.ts           # The keyboard/mouse menu and its items
  painter.ts      # Drawing: images, text and shapes, redrawn every frame
  gfx.ts          # Preparing pictures (cut, scale, turn, tint) and pixel-perfect hit masks
  assets.ts       # The list of art and sound files, sound effects and music
  arcadeArt.ts    # Pictures drawn by the code: moving boss parts, bay doors, coins, shots, the POWER 5 plane
  save.ts         # Settings and high scores (browser storage)
  live.ts         # Carries a run over when the games site opens it in a new tab
test/             # npm test and npm run replay: the real game code, run without a browser
resources/        # Images, font, music and sound effects (see resources/ASSETS.md)
```

To rebalance the game, start with `src/config.ts`: it holds the health, speeds,
waves, drop chances and difficulty. The bosses' attack patterns are in
`src/bosses.ts`, `src/rampart.ts` and `src/leviathan.ts`, and how likely each pick-up is in
`src/pickups.ts`.

## History

The original Python version is preserved in Git history.
