# Game assets

Every file the game loads is listed here. To replace one, drop in a file with
the exact same name; no code changes are needed. The list the game reads is
at the top of `src/assets.ts`.

Most images can be any size: the game scales them to the size shown. The
exceptions are below the table. Sprites should
be PNG with a transparent background, seen from above, with ships' noses
pointing **down** for enemies.

Third-party files are listed in [`CREDITS.md`](CREDITS.md), which the in-game
Credits screen reads. Some are CC0; for others the source was not recorded.

**The original assets are always kept and used:** `plane.png`, `HENRY.png`,
`enemy.png`, `explosion.png`, `sprites/bullet.png`, `background.jpg`,
`menupicture.jpg`, `Fonts/ka1.ttf` and the stage 1 theme (`sound/stage1.ogg`). New files
only add to them; none replaces an original.

## Art

| File | Size in game | Used for |
| --- | --- | --- |
| `plane.png` | 50 wide | The player's plane at POWER 1 (banking is this picture turned a little) |
| `sprites/flight.png` | 52, 54 and 56 wide | The player's plane at POWER 2, 3 and 4: one row each, flying level and turning left (mirrored for right) |
| `HENRY.png` | 56 wide | **Fighter** enemy, with a faint light rim, and the red-tinted **Ace** |
| `enemy.png` | sheet | Every part is used: propeller pod = **Drone** (2 frames) and the pods of the **Dreadnought**; armoured airship = **Gunship**, 58 wide (its 4 frames are a hatch in the nose, from open to shut, that opens for each rocket) and the Dreadnought's hull, 66 wide (hatch shut); rocket = enemy rockets and (tinted blue) your homing missiles; green ring = **score rings**; 13-frame fireball = big explosions |
| `explosion.png` | 72 | Standard explosion (4x4 frames). The fire wanders across the sheet, so each frame is moved back to the middle: `BLAST_SHIFTS` in `src/assets.ts` |
| `sprites/shot.png` | 8 x 32 | Your standard shot: a bolt pointing up (turned for angled shots) |
| `sprites/bullet.png` | sheet | Fireball sheet, 7 cells of 24 x 20: 4 spinning frames = the slow **fireballs** of every boss and many planes, drawn at exactly twice their size (a ball 16 across, of which the middle 12 hurt), clockwise from a right wing and mirrored from a left one; then 3 impact frames = where one of your shots lands, 30 x 25 |
| `sprites/enemy_bullet.png` | 20 x 20 | Enemy orb (only the bright core hurts) |
| `sprites/powerup_*.png` | 28 x 28 | The ten pick-ups: `power` (orange), `rapid` (yellow), `missile` (purple), `shield` (cyan), `heal` (red), `energy` (blue), `bomb` (white), and three round ones: `pulse` (blue), `salvo` (orange) and `bank` (gold). At 18 x 18 some are also the icons in the console |
| `sprites/shield.png` | 72 x 76 | Shield bubble around the player |
| `sprites/dart.png` | 44 x 36 | **Dart** patrol; MANTA and PHOENIX launch them, and so do the last Carrier and Leviathan |
| `sprites/swift.png` | 38 x 34 | **Swift** patrol |
| `sprites/kite.png` | 54 x 41 | **Kite** patrol |
| `sprites/boss2.png` | 86 and 130 wide | **Carrier**: the small one is a patrol, the big one a flagship that stops to fight. Both get a faint light rim |
| `sprites/boss3.png` | 90 and 130 wide | **Warlord**: the same |
| `sprites/rotor.png` | 394 x 257 | Stage 1 boss, **Rotor** |
| `sprites/manta.png` | 412 x 259 | Stage 2 boss, **Manta** |
| `sprites/eclipse.png` | 398 x 264 | Stage 3 boss, **Eclipse** |
| `sprites/blizzard.png` | 414 x 298 | Stage 4 boss, **Blizzard** |
| `sprites/furnace.png` | 418 x 272 | Stage 5 boss, **Furnace** |
| `sprites/phoenix.png` | 428 x 289 | Stage 6 boss, **Phoenix** |
| `sprites/rampart.png` | 490 x 170 | Hull of the stage 4 mid-boss, **Rampart**: a fortress as wide as the screen, with bare mounts, an empty core well and a row of 11 dark ports |
| `sprites/rampart_parts.png` | 512 x 64 | Rampart's parts, eight 64 x 64 cells in a row: turret (barrels pointing right), fireball launcher closed and open, wreck, then its core with the shutters closed, half open, open, open and brighter |
| `sprites/rampart_port.png` | 24 x 18 | A lit port, drawn over a dark one where a shard is about to drop |
| `sprites/leviathan.png` | 490 x 2600 | Hull of the stage 7 boss, **Leviathan**: bow at the bottom, engines at the top, bare mounts where the guns go |
| `sprites/leviathan_parts.png` | 576 x 64 | Leviathan's guns, nine 64 x 64 cells in a row: turret (barrel pointing right), dome, silo closed and open, hangar closed and open, beam projector idle and charging, wreck |
| `sprites/leviathan_core.png` | 384 x 96 | Leviathan's reactor core, four 96 x 96 cells: shutters closed, half open, open, open and brighter |
| `background.jpg` | 450 x 700 | Stage 1 map, Desert Canyon (repeats) |
| `backgrounds/reef.webp` | 450 x 700 | Stage 2 map, Coastline (repeats) |
| `backgrounds/harbor.webp` | 450 x 700 | Stage 3 map, Night Front |
| `backgrounds/ice.webp` | 450 x 700 | Stage 4 map, Frost Pass |
| `backgrounds/lava.webp` | 450 x 700 | Stage 5 map, Ash Ridge |
| `backgrounds/jungle.webp` | 450 x 700 | Stage 6 map, Lost Valley |
| `backgrounds/sky.webp` | 450 x 700 | Stage 7 map, Stratosphere |
| `menupicture.jpg` | 450 x 700 | Menu background |
| `Fonts/ka1.ttf` | | Pixel font (crisp at sizes 10, 16, 20, 30 and 40 only) |

These pictures are used at exactly the size of the file:

- `shot.png`, `dart.png`, `swift.png` and `kite.png`.
- The six bosses. Their moving parts are drawn on top by `src/arcadeArt.ts`, and
  the doors of the bays in their wings are cut out of the picture itself, at the
  places set in `BAYS` in `src/config.ts`. A new boss picture needs both redone.
- The three Leviathan pictures and the three Rampart ones. The guns sit on the mounts
  painted on the hull; their positions are in `LEVIATHAN` and `RAMPART` in `src/config.ts`.

`flight.png`, `enemy.png`, `explosion.png` and `bullet.png` are sheets: keep the
frames where they are.

A map is followed by its own mirror image as it scrolls, so it never shows a
seam. `background.jpg` and `reef.webp` already join top to bottom, so they just
repeat: they are marked `tiles` in `STAGES` in `src/config.ts`. Mark a new map the
same way if it loops; a taller strip gives more variety.
Ring colours: green is kept for score rings and magenta for enemy shots, so
pick-ups should avoid those colours.

## Music (`sound/`)

| File | Plays during |
| --- | --- |
| `stage1.ogg` | Stage 1 theme: the menus, Desert Canyon and Lost Valley |
| `stage2.ogg` | Stages 2 and 4 |
| `stage3.ogg` | Stages 3, 5 and 7 |
| `boss.ogg` | Boss fights |

The tracks are balanced to the same loudness by `MUSIC_GAIN` in
`src/assets.ts`. If you swap a track for a different one, change or remove its
entry there. Which track each stage plays is set by `music` in `STAGES` in
`src/config.ts`, and which file a track is by `MUSIC_FILES` in `src/assets.ts`.

## Drawn by the code

`src/arcadeArt.ts` draws what has no file: the POWER 5 plane, the gold coins, the
six bosses' moving parts and bay doors, your lances, waves and bursts, and the
enemies' shards, crescents and embers.

## Sound effects (`sound/sfx/`)

`shoot` (plays 10 times a second, keep it short and quiet), `enemy_shoot`,
`rocket`, `hit`, `explode`, `explode_big`, `hurt`, `shield_hit`, `powerup`,
`bomb`, `wave`, `boss_warning`, `game_over`, `phase`, `menu_move`,
`menu_select` and `menu_back`. The eight ring pick-up sounds (rising pitches for
quick pick-ups in a row) are made in code, in `src/assets.ts`, because they
need exact pitches.

## Two copies of every sound: `.ogg` and `.mp3`

Each sound is offered as `.ogg` and as `.mp3`, because some browsers (older
Safari) can't play `.ogg`. If you replace a sound, replace both files, e.g.
`ffmpeg -i hit.ogg -q:a 4 hit.mp3`.

## Where to find more free assets

- **Kenney** (kenney.nl): CC0 packs; seven of the pick-ups and all the sound effect files come from here.
- **OpenGameArt** (opengameart.org): the Carrier, the Warlord and all the music except the stage 1 theme come from here. Check each page's licence.
- **ChipTone** (sfbgames.itch.io/chiptone): make your own retro sound effects (CC0).
