# Plane War

A vertical-scrolling arcade shooter that runs in the browser. It started as a
Grade 10 CS project in Python and has grown into a full arcade game: six
stages, waves of enemies, three-phase bosses, power-ups, score combos, high
scores and a complete menu system.

**Play it: https://hivle.github.io/plane-war/** (no download, nothing to install)

It is written in TypeScript, using [Phaser](https://phaser.io/) for drawing,
sound and input and [Vite](https://vite.dev/) to build.

## Run it on your own computer

You need [Node.js](https://nodejs.org/) 20 or newer.

```
npm install        # once
npm run dev        # play it at the address it prints; reloads as you edit
npm run build      # make the website in dist/
npm run offline    # the same game as one file, dist-offline/PlaneWar.html, that plays without internet
npm run check      # check the code for type errors
```

The website is rebuilt and published automatically on every update to `main`
(see `.github/workflows/web.yml`). `dist/` is a complete static site: it needs
no server beyond something that hosts files.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrow keys | Fly |
| `Shift` | Boost while moving (uses energy) |
| `X` or `B` | Drop a bomb: a shockwave that erases enemy shots and hits every enemy on screen |
| `P` or `Esc` | Pause |
| Menus | Arrow keys or `W`/`S` to move, `Enter`/`Space` to choose, `Left`/`Right` to change a setting, `Esc` to go back. The mouse works too (hover and left-click; scroll over a slider). |

Firing is automatic. The game pauses by itself if the tab or window loses
focus. There are no touch controls yet, so it needs a keyboard to fly.

## How the game plays

The browser campaign has four waves and a boss per stage. Beat Phoenix to
loop back to the desert at higher difficulty. Settings, high scores and stage
unlocks stay in the browser. Runs in progress from the former three-stage
version cannot transfer into this version.

| Stage | Boss | Pattern |
| --- | --- | --- |
| Desert Canyon | Rotor | Alternating fans and rocket pairs |
| Coastline | Manta | Crossing streams from the wings |
| Night Front | Eclipse | Reversing spirals |
| Frost Pass | Blizzard | Shifting gaps in a wall of shots |
| Ash Ridge | Furnace | Ring bursts and drone escorts |
| Lost Valley | Phoenix | Wing sweeps and homing rockets |

Dreadnought, Carrier and Warlord fly regular patrols alongside Dart, Kite and
Swift. POWER changes the plane's appearance and firing pattern. Enemy shots only
hit the middle of the plane, which is the same size at every power level; the
body that touches enemies and collects pick-ups matches the airframe you see,
and turning never changes it. Boosting drains the energy meter in
the bottom-left console. Every ring or coin tops it up a little and an ENERGY
pick-up fills it; on Easy it also refills by itself while Shift is up. Green rings add 0.1 to the multiplier. Every third pickup is a gold coin
worth triple the base points. Every 50 coins grant Repair at 70 health or
less, or Rapid otherwise. Boss bays release drones or darts. Pulse clears
shots and drops up to four pickups. Bank adds half a multiplier level and
collects all rings and coins, and Salvo launches
six missiles. See How to Play for the full roster.

The original blue plane banks up to 4.5 degrees and levels out at either edge.
Level one fires classic orange bolts. Level two mixes in fast cyan lances
every third volley. Level three adds violet waves on the wings. Level four
adds gold bursts that damage nearby enemies on impact.
Level five evolves the white fighter with forward winglets, split wings,
twin blue engines and a center lance on every volley.
Watch for red shards that accelerate, curved crescents, and
embers that stall briefly before surging forward.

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

See [credits](resources/CREDITS.md) for the original assets. Guile Stage from Street Fighter (`resources/sound/stage1.ogg`, with an `.mp3` copy for browsers that can't play `.ogg`) plays from the title screen straight into Desert Canyon.

## Project layout

```
index.html        # The web page the game runs in
src/
  main.ts         # Entry point: starts Phaser, loading bar, input, the game loop
  config.ts       # Every tuning number (speeds, hp, timers, difficulty) in one place
  app.ts          # The stack of screens; only the top one gets input and updates
  game.ts         # The game screen: waves, collisions, scoring, HUD
  entities.ts     # Player, shots, enemies, bosses, rings, power-ups, explosions
  screens.ts      # Menus: main menu, difficulty, stage select, settings, high scores,
                  # how to play, credits, pause, game over
  ui.ts           # The keyboard/mouse menu and its items
  painter.ts      # Drawing: images, text and shapes, redrawn every frame
  gfx.ts          # Preparing pictures (cut, scale, turn, tint) and pixel-perfect hit masks
  assets.ts       # The list of art and sound files, sound effects and music
  save.ts         # Settings and high scores (browser storage)
  live.ts         # Carries a run over when the games site opens it in a new tab
resources/        # Images, font, music and sound effects (see resources/ASSETS.md)
```

To rebalance the game, `src/config.ts` is the only file you need.

## History

The original Python version is preserved in Git history.
