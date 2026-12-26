# Game assets

Every file the game loads is listed here. To replace one, drop in a file with
the exact same name; no code changes are needed. The list the game reads is
at the top of `src/assets.ts`.

Images can be any size; the game scales them to the size shown. Sprites should
be PNG with a transparent background, seen from above, with ships' noses
pointing **down** for enemies.

Third-party files and their licences are listed in [`CREDITS.md`](CREDITS.md).
They are all CC0, and the in-game Credits screen reads that file.

**The original assets are always kept and used:** `plane.png`, `HENRY.png`,
`enemy.png`, `explosion.png`, `sprites/bullet.png`, `background.jpg`,
`menupicture.jpg`, `Fonts/ka1.ttf` and the stage 1 theme (`sound/stage1.ogg`). New files
only fill in things that had no art before; none of them replace an original.

## Art

| File | Size in game | Used for |
| --- | --- | --- |
| `plane.png` | 50 wide | The player's ship |
| `HENRY.png` | 56 wide | **Fighter** enemy, and the red-tinted **Ace** |
| `enemy.png` | sheet | Every part is used: propeller pod = **Drone** (2 frames), armoured airship = **Gunship** and the stage 1 boss **Dreadnought** (4 frames), rocket = enemy rockets and (tinted blue) your homing missiles, green ring = **score rings**, 13-frame fireball = big explosions |
| `explosion.png` | 72 | Standard explosion (4x4 frames) |
| `sprites/shot.png` | 8 x 32 | Your shot: a bolt pointing up (turned for angled shots) |
| `sprites/bullet.png` | 30 x 25 | Fireball sheet: 4 spinning frames = the slow fireballs that bosses, Gunships and the Ace leave drifting, then 3 impact frames = where one of your shots lands |
| `sprites/powerup_*.png` | 28 x 28 | The seven pick-ups: `power` (orange), `rapid` (yellow), `missile` (purple), `shield` (cyan), `heal` (red), `energy` (blue), `bomb` (white) |
| `sprites/enemy_bullet.png` | 20 x 20 | Enemy orb (only the bright core hurts) |
| `sprites/shield.png` | 72 x 76 | Shield bubble around the player |
| `sprites/boss2.png` | 130 wide | Stage 2 boss, **Carrier** |
| `sprites/boss3.png` | 130 wide | Stage 3 boss, **Warlord** |
| `sprites/leviathan.png` | 490 x 2600 | Hull of the stage 7 boss, **Leviathan**: bow at the bottom, engines at the top, bare mounts where the guns go |
| `sprites/leviathan_parts.png` | 576 x 64 | Leviathan's guns, nine 64 x 64 cells in a row: turret (barrel pointing right), dome, silo closed and open, hangar closed and open, beam projector idle and charging, wreck |
| `sprites/leviathan_core.png` | 384 x 96 | Leviathan's reactor core, four 96 x 96 cells: shutters closed, half open, open, open and brighter |
| `background.jpg` | 450 x 700 | Stage 1 map, Desert Canyon |
| `backgrounds/reef.webp` | 450 x 700 | Stage 2 map, Coastline |
| `backgrounds/harbor.webp` | 450 x 700 | Stage 3 map, Night Front |
| `backgrounds/ice.webp` | 450 x 700 | Stage 4 map, Frost Pass |
| `backgrounds/lava.webp` | 450 x 700 | Stage 5 map, Ash Ridge |
| `backgrounds/jungle.webp` | 450 x 700 | Stage 6 map, Lost Valley |
| `backgrounds/sky.webp` | 450 x 700 | Stage 7 map, Stratosphere |
| `menupicture.jpg` | 450 x 700 | Menu background |
| `Fonts/ka1.ttf` | | Pixel font (crisp at sizes 10, 16, 20, 30 and 40 only) |

The three Leviathan pictures are the exception to the any-size rule: they are used
at exactly these sizes, and the guns sit on the mounts painted on the hull. Their
positions are in `LEVIATHAN` in `src/config.ts`, so change both together.

Background images are mirrored top-to-bottom while scrolling, so they never
show a seam. A 450 x 1400 strip that already loops gives the most variety.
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
entry there. Which track each stage plays is set by `MUSIC_FILES` in the same
file.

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

- **Kenney** (kenney.nl): CC0 packs; most of the current pick-ups, maps and sound effects come from here.
- **OpenGameArt** (opengameart.org): the two bosses and the music come from here. Check each page's licence.
- **ChipTone** (sfbgames.itch.io/chiptone): make your own retro sound effects (CC0).
