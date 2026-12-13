// Package the game as one self-contained HTML file that plays without internet.
// It is the same build as the website, with every file from resources/ inside.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

const dir = 'dist-offline/';
const html = readFileSync(dir + 'index.html', 'utf8');
const entry = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!entry) throw Error('Missing Vite entry point');
const code = readFileSync(dir + entry[1], 'utf8').replaceAll('</script', '<\\/script');
const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ttf': 'font/ttf', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.md': 'text/plain' };
const files = {};
for (const path of readdirSync(dir, { recursive: true })) {
  const type = types[extname(path)];
  if (type) {
    files[path.replaceAll('\\', '/')] = [type, readFileSync(dir + path, 'base64')];
  }
}
const loader = `<script>
window.planeFiles = {};
const vorbis = document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"');
for (const [name, [type, data]] of Object.entries(${JSON.stringify(files)})) {
  if (type === (vorbis ? 'audio/mpeg' : 'audio/ogg')) continue;
  const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
  const address = URL.createObjectURL(new Blob([bytes], {type}));
  window.planeFiles[name] = address;
  if (type === 'audio/mpeg') {
    window.planeFiles[name.replace('.mp3','.ogg')] = address;
  }
}
</script><script type="module">${code}</script>`;
writeFileSync(dir + 'PlaneWar.html', html.replace(entry[0], () => loader));
