import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Short id of this build (the git commit). It is added to every asset address so a
 *  browser can't keep using cached old art or sound after the site changes. */
function buildId(): string {
  const sha = process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return String(Date.now());
  }
}

/** Files in resources/ that must not be published: the Street Fighter track isn't
 *  ours to share, and ASSETS.md is a note for people editing the art. */
function leaveOut(paths: string[]): Plugin {
  return {
    name: 'leave-out',
    closeBundle() {
      for (const p of paths) rmSync(`dist/${p}`, { force: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',                   // works at henrywu.app/ and at <user>.github.io/<repo>/
  publicDir: 'resources',       // art, sound and the font are served as they are
  define: {
    __LOCAL_THEME__: (mode === 'development' || mode === 'personal') &&
      existsSync('resources/sound/stage1.ogg') && existsSync('resources/sound/Street Fighter - Guile Stage.mp3'),
    __BUILD__: JSON.stringify(buildId()),
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  plugins: mode === 'personal' ? [] : [leaveOut(['sound/Street Fighter - Guile Stage.mp3', 'sound/stage1.ogg', 'ASSETS.md'])],
}));
