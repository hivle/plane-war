import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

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

// One version of the game: every build ships everything in resources/, unchanged.
export default defineConfig({
  base: './',                   // addresses relative to index.html, so the game works in any folder
  publicDir: 'resources',       // art, sound and the font are served as they are
  define: { __BUILD__: JSON.stringify(buildId()) },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
