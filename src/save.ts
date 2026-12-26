/** Settings and high scores, kept as JSON in the browser's localStorage.
 *  The key and layout are the same as the original Python version's web build, so
 *  scores and unlocked stages from it carry over. */
import { DIFFICULTIES, STAGES, type Difficulty } from './config';

const STORAGE_KEY = 'plane-war-save';
const MAX_SCORES = 10;

export interface Settings {
  music_on: boolean;
  music_volume: number;
  sfx_volume: number;
  screen_shake: boolean;
  show_fps: boolean;
  difficulty: Difficulty;
  unlocked_stage: number;     // highest stage you can start from (beat a boss to unlock the next)
}

export interface ScoreEntry {
  name: string;
  score: number;
  wave: number;
  difficulty: string;
}

export const DEFAULT_SETTINGS: Settings = {
  music_on: true,
  music_volume: 0.3,
  sfx_volume: 0.5,
  screen_shake: true,
  show_fps: false,
  difficulty: 'normal',
  unlocked_stage: 1,
};

/** Keep only known keys whose values have the right type; clamp volumes. */
function cleanSettings(raw: unknown): Settings {
  const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const given = raw as Record<string, unknown>;
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
      const value = given[key];
      if (typeof value === typeof fallback && !(typeof value === 'number' && !Number.isFinite(value))) {
        settings[key] = value;
      }
    }
  }
  const s = settings as unknown as Settings;
  s.music_volume = Math.round(Math.min(1, Math.max(0, s.music_volume)) * 100) / 100;
  s.sfx_volume = Math.round(Math.min(1, Math.max(0, s.sfx_volume)) * 100) / 100;
  if (!(s.difficulty in DIFFICULTIES)) s.difficulty = 'normal';
  s.unlocked_stage = Math.min(STAGES.length, Math.max(1, Math.round(s.unlocked_stage)));
  return s;
}

function cleanScores(raw: unknown): ScoreEntry[] {
  const scores: ScoreEntry[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (typeof e.name === 'string' && typeof e.score === 'number' && Number.isInteger(e.score)) {
        scores.push({
          name: e.name.slice(0, 3).toUpperCase() || '???',
          score: Math.max(0, e.score),
          wave: typeof e.wave === 'number' && Number.isInteger(e.wave) ? e.wave : 1,
          difficulty: typeof e.difficulty === 'string' ? e.difficulty : 'normal',
        });
      }
    }
  }
  scores.sort((a, b) => b.score - a.score);
  return scores.slice(0, MAX_SCORES);
}

/** Returns the saved settings and high scores. Missing or corrupt data gives the defaults. */
export function load(): { settings: Settings; scores: ScoreEntry[] } {
  let data: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch {
    // storage blocked or the saved text is damaged: start from the defaults
  }
  return { settings: cleanSettings(data.settings), scores: cleanScores(data.high_scores) };
}

export function save(settings: Settings, scores: ScoreEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ settings, high_scores: scores }));
  } catch {
    // storage blocked or full: the game still works, it just can't remember
  }
}

/** True if this score earns a place on the high-score table. */
export function qualifies(scores: ScoreEntry[], score: number): boolean {
  return score > 0 && (scores.length < MAX_SCORES || score > scores[scores.length - 1].score);
}

/** Add an entry, keep the table sorted and trimmed; returns the entry's rank (0-based). */
export function insert(scores: ScoreEntry[], name: string, score: number, wave: number, difficulty: string): number {
  const entry: ScoreEntry = { name: name.slice(0, 3).toUpperCase() || '???', score, wave, difficulty };
  scores.push(entry);
  scores.sort((a, b) => b.score - a.score);   // stable: an equal older score stays ahead
  scores.length = Math.min(scores.length, MAX_SCORES);
  return scores.indexOf(entry);
}
