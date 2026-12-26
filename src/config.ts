/** Shared constants and the numbers that balance the game: health, speeds, waves, drops and
 *  difficulty. The bosses' attack patterns are in bosses.ts, rampart.ts and leviathan.ts, and
 *  how likely each pick-up is in pickups.ts. */

export type RGB = readonly [number, number, number];

// --- Window ----------------------------------------------------------------
export const WIDTH = 450;
export const HEIGHT = 700;
export const MAX_DT = 1 / 30;         // cap a frame's time step so a hitch can't teleport sprites
export const TITLE = 'Plane War';
export const CLICK_GUARD_MS = 300;    // ignore clicks this long after a screen changes

// --- Colours -----------------------------------------------------------------
export const WHITE: RGB = [255, 255, 255];
export const BLACK: RGB = [0, 0, 0];
export const GREY: RGB = [190, 190, 200];
export const DARK_GREY: RGB = [110, 110, 125];
export const HIGHLIGHT: RGB = [255, 220, 60];     // selected menu item
export const RED: RGB = [235, 60, 60];
export const GREEN: RGB = [90, 220, 110];
export const BLUE: RGB = [60, 120, 255];
export const CYAN: RGB = [80, 220, 240];
export const ORANGE: RGB = [255, 150, 40];
export const PURPLE: RGB = [175, 90, 230];
export const MAGENTA: RGB = [255, 70, 140];       // reserved for enemy orbs
export const PANEL: RGB = [10, 14, 30];

// --- Text sizes (the game font only looks right at these sizes) ----------------
export const TEXT_TINY = 10;
export const TEXT_SMALL = 16;
export const TEXT_MEDIUM = 20;
export const TEXT_LARGE = 30;
export const TEXT_TITLE = 40;

// --- Player --------------------------------------------------------------------
export const PLAYER_WIDTH = 50;
export const PLAYER_SPEED = 400;      // px/s
export const BOOST_MULT = 1.5;        // Shift speed multiplier (600 px/s)
export const ENERGY_MAX = 100;
export const ENERGY_DRAIN = 30;       // per second while boosting
export const ENERGY_REGEN = 10;       // per second while Shift is released (Easy only)
export const LOW_ENERGY = 30;         // the energy label flashes red below this
export const PLAYER_HEALTH = 100;
export const CONTACT_DAMAGE = 20;     // flying into an enemy
export const CORE_HITBOX = 0.6;       // enemy shots only hit the middle 60% of the plane
export const MAX_BOMBS = 3;

// --- Shot speeds (px/s) --------------------------------------------------------------
// Yours are all clearly faster than the boosted plane (600), or it would overtake its own
// fire, and the heavier the shot the slower it is.
// The enemy's come in bands you can learn: slow fireballs that hang in the air, patterns to
// fly through (170-210), aimed orbs, and rockets the fastest. The difficulty and the later
// loops multiply these. A Hard rocket on the second loop still needs 0.9 s from the top
// quarter of the screen to where the plane usually is: don't go above 345.
export const SHOT_SPEEDS = {
  lance: 1000, bolt: 800, wave: 740, burst: 700, missile: 670,
  fireball: 70,
  spiral: 175, ring: 185,
  blade: 175, ember: 175, shard: 205,         // embers and shards change pace, see PatternShot
  orb: 230,
  rocket: 345,
};
// A flying enemy's shot is at least this much faster than the enemy itself, in the
// direction it is fired. Without this a fast plane would fly along with its own fire.
// (On Easy the planes, their shots and this are all slowed down together.)
export const SHOT_LEAD = 90;

// --- Player weapons ---------------------------------------------------------------
export const FIRE_INTERVAL = 0.1;     // 10 volleys per second
export const RAPID_FIRE_MULT = 0.67;  // interval multiplier while RAPID is active (x1.5 fire rate)
export const BULLET_DAMAGE = 1;
// [x offset from the nose, angle in degrees] for each stream. Every level fires
// everything the level before it did, so damage never goes down when you level up.
export const WEAPON_PATTERNS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-8, 0], [8, 0]],
  3: [[-8, 0], [8, 0], [-16, -6], [16, 6]],
  4: [[-5, 0], [5, 0], [-15, 0], [15, 0], [-20, -7], [20, 7]],
  5: [[-5, 0], [5, 0], [-15, 0], [15, 0], [-20, -7], [20, 7], [0, 0]],
};
export const MAX_WEAPON_LEVEL = 5;
export type Ammo = 'bolt' | 'lance' | 'wave' | 'burst';      // which stream fires what: see firePlayer in game.ts
export const MISSILE_INTERVAL = 0.55; // seconds between homing-missile pairs
export const MISSILE_TURN = 6.4;      // radians per second
export const MISSILE_DAMAGE = 3;

// --- Bombs -------------------------------------------------------------------------
export const BOMB_DAMAGE = 30;        // to every enemy on screen the shockwave reaches
export const BOMB_BOSS_SHARE = 0.04;  // a flying boss loses at least this much of its full health to one
export const BOMB_INVULN = 1.5;
export const BOMB_LOCKOUT = 1.0;      // seconds before another bomb can be dropped
export const SHOCKWAVE_TIME = 0.45;   // seconds for the shockwave to reach full size
export const SHOCKWAVE_RADIUS = 520;

// --- Power-ups (seconds) -------------------------------------------------------
export const RAPID_TIME = 8, RAPID_CAP = 16;       // each pick-up adds time, up to the cap
export const MISSILE_TIME = 12, MISSILE_CAP = 24;
export const SHIELD_TIME = 8;                      // a pick-up resets the timer
export const HEAL_AMOUNT = 30;
export const MAX_POWER_BONUS = 2000;               // POWER at max level
export const FULL_HEALTH_BONUS = 500;              // REPAIR at full health
export const FULL_BOMBS_BONUS = 1000;              // BOMB with 3 bombs held
export const POWERUP_SPEED = 70;      // falling speed
export const POWERUP_MAGNET = 90;     // pulled toward the player within this distance
export const PITY_TIME = 40;          // if nothing has dropped for this long, the next kill drops
export const TUTORIAL_KILL = 10;      // this kill of the run always drops POWER
// Weapon level a player "should" have on each wave. POWER drops often when behind it and
// hardly ever otherwise, so the gun grows with the stages instead of all in the first one.
// From wave 14 (3-4) the full level 5 is expected. Starting on a later stage gives the
// level for its first wave: 3 on stage 2, 4 on stage 3 and 5 from stage 4 on.
const EXPECTED_LEVEL: Record<number, number> = {
  1: 1, 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 4, 10: 4, 11: 4, 12: 4, 13: 4,
};
// How likely a random power-up is to be POWER, against the weights of the others (pickups.ts).
export const POWER_WEIGHT = { behind: 60, level: 4, ahead: 0, max: 3 };
export const expectedLevel = (wave: number): number => EXPECTED_LEVEL[wave] ?? MAX_WEAPON_LEVEL;

// --- Score rings ----------------------------------------------------------------------
export const COINS_PER_BONUS = 50;
export const RING_POINTS = 10;        // per ring (triple for coins), times the multiplier
export const RING_MULT_STEP = 0.06;   // multiplier gained per ring
export const RING_ENERGY = 3;         // boost energy per ring or coin (the only refill besides ENERGY pick-ups, except on Easy)
export const MAX_MULTIPLIER = 5.0;
export const MULT_HOLD = 3.0;         // seconds without a ring before the multiplier starts to fall
export const MULT_DECAY = 0.25;       // per second, down to x1.0
export const RING_MAGNET = 90;        // px; doubled while boosting
export const MAX_RINGS = 24;          // beyond this, rings pay out instantly

// --- Enemies ---------------------------------------------------------------------
// hp, speed (px/s), score, rings dropped, power-up drop chance
export const FIGHTER = { hp: 8, speed: [170, 230] as const, score: 100, rings: 2, drop: 0.03, width: 56 };
export const LOBS = 0.4;              // chance that the one shot of a Fighter or Dart is a slow fireball
export const ACE = { hp: 14, score: 500, rings: 3, width: 56, cross_time: 4.5, fire_every: 1.4 };
// Fighters also come in formation, flying straight. A vee is a leader who shoots and two
// wingmen; a wall is a row right across the screen with a gap to slip through.
// `clear`: a vee is faster than a wall, so none starts from this long (s) before one to this
// long after it: they would fly through each other.
export const VEE = { speed: 205, side: 58, back: 34, clear: [0.4, 1.8] as const };     // side, back: px from the leader to each wingman
export const WALL = { speed: 150, columns: 7, gap: 2, first_x: 33, step: 64 };
export const DART_BURST = { count: 3, every: 0.28 };              // `darts` in a wave: Darts in quick succession
export const DRONE = { hp: 3, speed: 160, score: 60, rings: 1, drop: 0.03, width: 32, sway: 60, sway_speed: 2.6 };
export const GUNSHIP = {
  hp: 60, speed: 90, score: 1500, rings: 6, drop: 0.45, width: 58, hover_y: 130,
  hover_time: 10.4,                   // it leaves just after a rocket, with its hatch shut again
  rocket_every: 2.2, spread_every: 2.6, fireball_every: 3.5,
  hatch_open: 0.15, hatch_shut: 0.1,  // seconds per picture of the hatch, before and after a rocket
};
// Shared by every boss: where it stops after flying in, the invulnerable pause
// between phases, and the rings it drops. The six flying ones start phase 2 and phase 3
// with this much health left, and swing from side to side faster in each (radians/s).
export const BOSS = {
  y: 150, break_time: 1.5, phase_rings: 8, death_rings: 20, score: 20000,
  low_health: 70,                     // its phase 3 drops REPAIR to a plane with less than this
  phases: [0.6, 0.3] as const, sweep: [0.6, 0.85, 1.15] as const,
};
// Every boss also breathes waves of slow, spinning fireballs from both wings (Gunships,
// Carriers, Kites and the Ace fire smaller ones). They fan out downward and hang in the air, so the
// longer the fight, the less room you have. count and every are per phase (1, 2, 3);
// count is per wing.
export const BOSS_FIREBALLS = {
  fan: [15, 75] as const, count: [3, 4, 5] as const, every: [3.0, 2.6, 2.2] as const, first: 2.5,
};
// The fireballs seem to roll: one turn for every `roll` px they fly, so the faster ones of Hard
// and the later loops spin faster too. Each differs by up to `vary`. A turn is four pictures: at
// the upper limit (turns/s) each still shows for four frames of a 60 Hz screen, so the swirl
// never flickers or seems to run backwards; below the lower one it would look frozen.
// `core`: px across the round middle that hurts, of the 16 you see. The loose sparks don't.
export const FIREBALL = { roll: 36, vary: 0.12, turns: [1.2, 3.75] as const, core: 12 };

// --- Leviathan ----------------------------------------------------------------------
// The stage 7 boss: a warship wider than the screen that scrolls down under the plane and
// stops at five sections. Positions are measured on the hull picture (490 x 2600): x from
// its centre line, y up from the tip of the bow, so they must match the mounts painted there.
export type GunKind = 'turret' | 'dome' | 'silo' | 'hangar' | 'beam';
export const LEVIATHAN = {
  hull_w: 490, hull_h: 2600,
  core_y: 2340,                       // where the reactor core sits
  core_hp: 2100,
  stop_y: 230,                        // screen height a section's middle stops at
  speed: 170, creep: 45,              // travel between sections (px/s), and the slow start and stop of it
  bob: 10,                            // px it rocks up and down while it holds a section
  haste: 0.45,                        // the last guns of a section fire up to this much faster
  loot_every: 150,                    // a ring or coin for this much damage
  score: 60000,
  hold_fire: 80,                      // guns don't fire at a plane this close: there would be no time to dodge
  // hit points, score, seconds between attacks
  guns: {
    turret: { hp: 225, score: 800, every: 3.0 },
    dome: { hp: 270, score: 1000, every: 2.6 },
    silo: { hp: 250, score: 1000, every: 5.2 },
    hangar: { hp: 290, score: 1200, every: 3.3 },
    beam: { hp: 310, score: 1500, every: 2.7 },      // (the projectors take turns, see leviathan.ts)
  } satisfies Record<GunKind, { hp: number; score: number; every: number }>,
  gun_drop: 0.22,                     // power-up chance per gun, besides one for every cleared section
  repair_after: [2, 4],               // clearing these sections also drops a REPAIR
  door_warn: 0.6, door_hold: 0.5,     // silos and hangars open, wait, launch, and shut again
  lift_time: 0.4,                     // drones ride up out of the open hangar for this long
  silo_homing: 0.9,                   // seconds a silo's rocket steers for
  beam_last: 3.4,                     // seconds between beams with one projector left: time to shoot back at it
  beam_warn: 1.0, beam_fire: 1.0, beam_width: 34, beam_damage: 20,
  shutters_open: 7, shutters_shut: 1.8, shutter_time: 0.5,      // the core hides now and then
  vent_warn: 0.9, vent_range: 105, vent_damage: 20,    // it burns off a plane that hugs it, after a warning
  sink_time: 6.0,                     // the wreck falls away; also the break before the next stage
  sections: [
    { name: 'BOW GUNS', stop: 300, guns: [['turret', -95, 270], ['turret', 95, 270], ['dome', 0, 390]] },
    { name: 'BROADSIDE', stop: 820, guns: [['turret', -160, 750], ['turret', 160, 750],
      ['silo', -70, 860], ['silo', 70, 860], ['turret', 0, 930]] },
    { name: 'FLIGHT DECK', stop: 1340, guns: [['hangar', -115, 1350], ['hangar', 115, 1350], ['dome', 0, 1270], ['turret', 0, 1420]] },
    { name: 'BEAM BATTERY', stop: 1860, guns: [['beam', -140, 1870], ['beam', 140, 1870], ['beam', 0, 1930],
      ['turret', -70, 1800], ['turret', 70, 1800]] },
    { name: 'REACTOR', stop: 2330, guns: [] },
  ] as { name: string; stop: number; guns: [GunKind, number, number][] }[],
};
/** Every gun and the core: the whole fight on one health bar. `k` is the difficulty's multiplier. */
export const leviathanHp = (k = 1): number => LEVIATHAN.sections.flatMap((s) => s.guns)
  .reduce((sum, [kind]) => sum + Math.round(LEVIATHAN.guns[kind].hp * k), Math.round(LEVIATHAN.core_hp * k));

// --- Rampart --------------------------------------------------------------------------
// The mid-boss of stage 4: a flying fortress that fills the width of the screen and holds at
// the top of it. Positions are px from the middle of the hull picture (490 x 170), so they
// must match the mounts and the row of ports painted there.
export type FortGunKind = 'turret' | 'launcher';
export const RAMPART = {
  hull_w: 490, hull_h: 170,
  y: 120, speed: 92, sway: 8,         // where it stops, how fast it flies in, px it moves up and down there
  front: 86,                          // just below its lower edge: no plane gets past this
  mounts: [['turret', -165], ['launcher', -85], ['launcher', 85], ['turret', 165]] as [FortGunKind, number][],
  mount_y: 20, core_y: 10,
  core_hp: 760,
  // hit points, score, seconds between attacks
  guns: {
    turret: { hp: 235, score: 800, every: 4.9 },
    launcher: { hp: 265, score: 1000, every: 4.4 },
  } satisfies Record<FortGunKind, { hp: number; score: number; every: number }>,
  haste: 0.35,                        // the last guns fire up to this much faster
  gun_drop: 0.15,
  swing: 60,                          // degrees a turret can turn from straight down
  hold_fire: 130,                     // a turret doesn't fire at a plane this close
  door_warn: 0.25, door_hold: 0.35,   // a launcher opens, waits, throws its fireballs, and shuts again
  fan: [4, 26] as const,              // fireballs in one wave, degrees between them (every other wave has one less)
  // The wall of shards: the ports light up where a shard is about to fall, and the `gap` dark ones
  // mark the way through, which moves by `gap_move` lanes each time. `wall_every` counts only the
  // seconds of normal fire in between: with the warning and the rest after it a wall comes about
  // every 15 s, or 20 s on Easy. The first warning is longer, to teach the rule. On Easy they all are.
  wall_every: 13, wall_first: 4.5, first_warn: 1.7, wall_warn: 1.0, gap: 3, gap_move: [2, 5] as const,
  port_y: 69,
  rest: 1.2,                          // nothing else fires for this long after a wall or when a gun is lost
  shutter_time: 0.5, shut: 2.6,       // the core hides this long, twice
  parting: [9, 14] as const,          // the first time a wall drops meanwhile, the second time it leaves this fan of fireballs
  core_phases: [0.66, 0.33] as const,
  // Two arms of fireballs that sweep across each other, from `reach` degrees on one side to the
  // other, `lean` degrees off straight. every: seconds between their steps, per phase.
  swirl: { steps: 8, reach: 58, lean: 8, every: [0.58, 0.52, 0.46] as const },
  score: 12000,
  fall_time: 3.6,                     // blasts run in from both ends, it breaks in two and falls: the break before the next wave
  break_at: 1.5, tooth: 6,
};
/** Its guns and its core: the whole fight on one health bar. `k` is the difficulty's multiplier. */
export const rampartHp = (k = 1): number => RAMPART.mounts
  .reduce((sum, [kind]) => sum + Math.round(RAMPART.guns[kind].hp * k), Math.round(RAMPART.core_hp * k));

export const BOSSES = {
  rotor:    { name: 'ROTOR', hp: 480, about: 'TWIN FANS AND ROCKET PAIRS' },
  manta:    { name: 'MANTA', hp: 1050, about: 'CROSSING SHOTS FROM BOTH WINGS' },
  eclipse:  { name: 'ECLIPSE', hp: 1400, about: 'REVERSING SPIRAL BURSTS' },
  blizzard: { name: 'BLIZZARD', hp: 1450, about: 'FIND THE GAP IN THE ICE WALL' },
  furnace:  { name: 'FURNACE', hp: 2200, about: 'RING BURSTS AND DRONE ESCORTS' },
  phoenix:  { name: 'PHOENIX', hp: 2100, about: 'WING SWEEPS AND A BEAM' },
  leviathan: { name: 'LEVIATHAN', hp: leviathanHp(), about: 'FOUR GUN DECKS AND A REACTOR' },
  rampart:  { name: 'RAMPART', hp: rampartHp(), about: 'DARK PORTS SHOW THE WAY THROUGH' },
};
export type BossKey = keyof typeof BOSSES;
export type FlyerKey = Exclude<BossKey, 'leviathan' | 'rampart'>;       // the six ordinary bosses

/** The two bays in each flying boss's wings. x (to both sides) and y are measured from the
 *  middle of its picture, and the doors are cut out of that picture, so keep them on flat
 *  plating. `every`: seconds between launches. `darts`: Darts come out instead of drones. */
export interface Bay { x: number; y: number; w: number; h: number; every: number; darts?: boolean; }
export const BAYS: Record<FlyerKey, Bay> = {
  rotor: { x: 58, y: 14, w: 38, h: 48, every: 7 },
  manta: { x: 71, y: -11, w: 48, h: 42, every: 7, darts: true },
  eclipse: { x: 95, y: -33, w: 38, h: 50, every: 7 },
  blizzard: { x: 85, y: -11, w: 38, h: 50, every: 7 },
  furnace: { x: 80, y: -42, w: 38, h: 50, every: 5.8 },
  phoenix: { x: 107, y: -43, w: 48, h: 42, every: 7, darts: true },
};
// The doors start to open 1 s before a launch, are open after 0.6 s and shut again as fast,
// 0.2 s after it. The drone or Dart slides out of the open bay in the last 0.3 s.
export const BAY_DOORS = { warn: 1.0, move: 0.6, hold: 0.2, slide: 0.3, slide_px: 10 };

// `small` ones die when they ram the plane, drop less and burst rather than blow up.
// `first`: seconds from entering the screen to the first shot.
export const PATROLS = {
  dreadnought: { small: false, hp: 38, score: 900, speed: 86, first: 1.4 },
  carrier: { small: false, hp: 32, score: 850, speed: 92, first: 0.7 },
  warlord: { small: false, hp: 36, score: 900, speed: 98, first: 0.7 },
  dart: { small: true, hp: 7, score: 160, speed: 240, first: 0.35, cross: 3.1 },    // seconds from one side to the other
  kite: { small: true, hp: 16, score: 280, speed: 145, first: 0.5 },
  swift: { small: true, hp: 8, score: 200, speed: 210, first: 0.45 },
};
export type PatrolKey = keyof typeof PATROLS;
export const PATROL_DROP = { small: 0.04, big: 0.2 };
export const GLOW = { small: 0.2, big: 0.3 };     // a patrol glows where it is about to fire from for this long
export const CARRIER_BAY = { small: 24, big: 34 };     // px from a Carrier's middle to where its drones come out from under it
export const POD_OFFSET = 44;         // px from the Dreadnought's middle to each propeller pod, which fires its rockets

export type MusicTrack = 'game' | 'menu' | 'stage2' | 'stage3' | 'boss';
// `tiles`: the map's top and bottom join, so it simply repeats. The others are followed by
// their own mirror image, or the seam would show.
// `midboss`: another boss that comes earlier, in the wave of WAVES that has a `midboss` in it.
// The stage goes on after it: only `boss` ends the stage and unlocks the next one.
export const STAGES: { name: string; background: string; tiles?: boolean; music: MusicTrack; boss: BossKey; midboss?: BossKey }[] = [
  { name: 'DESERT CANYON', background: 'background.jpg', tiles: true, music: 'game', boss: 'rotor' },
  { name: 'COASTLINE', background: 'backgrounds/reef.webp', tiles: true, music: 'stage2', boss: 'manta' },
  { name: 'NIGHT FRONT', background: 'backgrounds/harbor.webp', music: 'stage3', boss: 'eclipse' },
  { name: 'FROST PASS', background: 'backgrounds/ice.webp', music: 'stage2', boss: 'blizzard', midboss: 'rampart' },
  { name: 'ASH RIDGE', background: 'backgrounds/lava.webp', music: 'stage3', boss: 'furnace' },
  { name: 'LOST VALLEY', background: 'backgrounds/jungle.webp', music: 'game', boss: 'phoenix' },
  { name: 'STRATOSPHERE', background: 'backgrounds/sky.webp', music: 'stage3', boss: 'leviathan' },
];
export const LOOP_HP = 0.25;          // each loop through all stages adds 25% enemy hp...
export const LOOP_SHOT_SPEED = 0.1;   // ...10% enemy shot speed...
export const LOOP_CROWD = 2.3;        // ...and fills the thin waves up to this many units a second: the first
                                      // stages were made for a weak gun
// A wall of shards falls in lanes this wide right across the screen (BLIZZARD and RAMPART).
export const LANES = { count: 11, first_x: 25, step: 40 };
export type Hazard = 'shard' | 'blade' | 'ember';     // the shots that change pace or curve, see PatternShot
export const ORB_DAMAGE = 10;
export const ROCKET_DAMAGE = 15;

// A Carrier or Warlord at full size ends some stages' last wave: it flies in, stops to
// fight and leaves if you let it. `growth`: extra hp for each stage after the second.
export const FLAGSHIP = {
  hp: 300, growth: 0.12, score: 3000, rings: 8, width: 130,
  speed: 90, hover_y: 140, swing: 150, hover_time: 14.0, leave_speed: 120,
  arrive: [0.45, 0.9] as const,       // how far into its wave the first and the second one come
  carrier_every: 3.2, warlord_every: 1.1,
};
export type FlagshipKey = 'carrier' | 'warlord';

// --- Waves & difficulty -------------------------------------------------------------
/** What a wave can be made of: patrols, squads of drones, bursts of Darts and so on. */
export type WaveUnit = PatrolKey | 'fighter' | 'vee' | 'wall' | 'drones' | 'darts' | 'gunship' | 'ace' | 'flagCarrier' | 'flagWarlord' | 'midboss';
/** The waves of each stage before its boss: `len` seconds for the units to arrive in, and
 *  how many of each. A stage shows a patrol only where it stands out from the map: no
 *  Dart over the desert, Swift over ice, Kite over jungle or Carrier over lava. */
export const WAVES: { len: number; units: Partial<Record<WaveUnit, number>> }[][] = [
  [ // Desert Canyon: move and shoot, then the first Gunship
    { len: 9, units: { fighter: 10 } },
    { len: 11, units: { fighter: 12 } },
    { len: 13, units: { fighter: 10, drones: 2, ace: 1 } },
    { len: 14, units: { fighter: 8, vee: 1, swift: 2, dreadnought: 1, gunship: 1, ace: 1 } },
  ],
  [ // Coastline: clear the swarms
    { len: 13, units: { fighter: 12, dart: 5, drones: 4 } },
    { len: 14, units: { fighter: 12, dart: 6, drones: 6, carrier: 1, ace: 1 } },
    { len: 15, units: { fighter: 10, vee: 1, dart: 8, drones: 6, carrier: 2, gunship: 1 } },
    { len: 16, units: { fighter: 8, dart: 8, drones: 5, gunship: 1, ace: 1, flagCarrier: 1 } },
  ],
  [ // Night Front: slow shots, and more to choose from than you can shoot
    { len: 14, units: { fighter: 18, vee: 1, kite: 6, warlord: 2, drones: 3 } },
    { len: 15, units: { fighter: 14, vee: 2, kite: 8, warlord: 3, gunship: 2, ace: 1 } },
    { len: 16, units: { fighter: 16, vee: 2, kite: 9, warlord: 4, gunship: 3, drones: 3 } },
    { len: 17, units: { fighter: 12, vee: 3, kite: 10, gunship: 3, ace: 1, flagWarlord: 1 } },
  ],
  [ // Frost Pass: find the gap in the wall, first in Rampart's
    { len: 14, units: { wall: 4, dart: 6, fighter: 8, kite: 4, dreadnought: 2, gunship: 1 } },
    { len: 15, units: { wall: 5, vee: 3, dart: 6, kite: 5, carrier: 1, dreadnought: 1, gunship: 1, ace: 1 } },
    { len: 2.5, units: { midboss: 1 } },
    { len: 15, units: { wall: 5, vee: 3, kite: 5, gunship: 1, dreadnought: 1, ace: 1, flagCarrier: 1 } },
  ],
  [ // Ash Ridge: bursts of Darts, so react fast
    { len: 15, units: { darts: 9, fighter: 16, vee: 2, dreadnought: 3, warlord: 2, gunship: 1 } },
    { len: 16, units: { wall: 2, darts: 9, vee: 5, swift: 5, warlord: 4, gunship: 2, ace: 1 } },
    { len: 17, units: { darts: 9, fighter: 14, swift: 7, dreadnought: 3, gunship: 3, drones: 3 } },
    { len: 18, units: { wall: 2, darts: 10, vee: 5, swift: 5, dreadnought: 2, gunship: 3, ace: 1, flagWarlord: 1 } },
  ],
  [ // Lost Valley: everything together
    { len: 16, units: { wall: 4, darts: 5, fighter: 10, swift: 8, warlord: 2, carrier: 2 } },
    { len: 17, units: { vee: 7, swift: 9, dreadnought: 3, drones: 6, gunship: 3, ace: 1 } },
    { len: 18, units: { darts: 8, wall: 5, swift: 8, warlord: 3, carrier: 3, gunship: 2 } },
    { len: 19, units: { wall: 4, darts: 6, vee: 5, swift: 6, dreadnought: 2, gunship: 2, ace: 2, flagCarrier: 1, flagWarlord: 1 } },
  ],
  [ // Stratosphere: short waves, a breather before Leviathan
    { len: 12, units: { fighter: 10, vee: 3, kite: 5, drones: 3 } },
    { len: 13, units: { wall: 4, darts: 5, carrier: 2, gunship: 1, ace: 1 } },
    { len: 14, units: { kite: 6, swift: 5, vee: 4, dreadnought: 2, warlord: 2, gunship: 2 } },
    { len: 13, units: { wall: 3, darts: 4, vee: 3, ace: 2, flagCarrier: 1 } },
  ],
];
/** Chance that a lone Fighter shoots, before the difficulty's `shooters`. The first two waves never do. */
export const fighterShoots = (wave: number): number => (wave < 3 ? 0 : Math.min(0.75, 0.08 * (wave - 1)));
export const BOSS_EVERY = 5;          // a boss arrives on waves 5, 10, 15... (so a stage is 5 waves)
export const BOSS_ENTRY = 2.5;        // seconds of WARNING before any boss flies in
export const WAVE_BREAK = 2.5;        // seconds of calm (with the WAVE banner) between waves
export type Difficulty = 'easy' | 'normal' | 'hard';
export interface Mods {
  hp: number; shot_speed: number; damage: number; drops: number; score: number;
  bombs: number; invuln: number; harsh: boolean; shooters: number;
  regen: boolean;     // boost energy refills by itself while Shift is up
}
export const DIFFICULTIES: Record<Difficulty, Mods> = {
  // enemy hp, enemy shot speed, damage taken, drop chance, score multiplier,
  // starting bombs, invulnerability after a hit (s), multiplier reset (not halved) when hit,
  // Fighters that shoot, energy refilling by itself
  easy: { hp: 0.75, shot_speed: 0.8, damage: 0.6, drops: 1.33, score: 0.75, bombs: 3, invuln: 1.5, harsh: false, shooters: 0.6, regen: true },
  normal: { hp: 1.0, shot_speed: 1.0, damage: 1.0, drops: 1.0, score: 1.0, bombs: 2, invuln: 1.0, harsh: false, shooters: 1, regen: false },
  hard: { hp: 1.2, shot_speed: 1.2, damage: 1.35, drops: 0.67, score: 1.5, bombs: 1, invuln: 0.8, harsh: true, shooters: 1.4, regen: false },
};
export const DIFFICULTY_NAMES = Object.keys(DIFFICULTIES) as Difficulty[];

// --- Feedback ---------------------------------------------------------------------
export const HITSTOP = { hurt: 0.05, gunship: 0.06, phase: 0.08, dead: 0.12, boss: 0.15 };   // freeze-frame lengths

// --- World & HUD -------------------------------------------------------------------
export const SCROLL_SPEED = 100;      // background scroll, px/s
export const HUD_FADE_SPEED = 1000;   // alpha per second when the plane flies over the HUD
