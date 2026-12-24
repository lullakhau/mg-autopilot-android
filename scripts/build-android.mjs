// Bundles server/*.js (via esbuild + Node shims) and copies web/* into Android assets.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsWww = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'www');
const shims = path.join(root, 'android-engine', 'shims');

const ALIAS_MAP = {
  'node:crypto': path.join(shims, 'crypto.js'),
  'node:events': path.join(shims, 'events.js'),
  'node:path': path.join(shims, 'path.js'),
  'node:url': path.join(shims, 'url.js'),
  'node:fs': path.join(shims, 'fs.js'),
  'node:fs/promises': path.join(shims, 'fs-promises.js'),
  'node:http': path.join(shims, 'http.js'),
  ws: path.join(shims, 'ws.js'),
};

const nodeShimPlugin = {
  name: 'mg-android-shims',
  setup(build) {
    build.onResolve({ filter: /^(node:(crypto|events|path|url|fs|fs\/promises|http)|ws)$/ }, (args) => {
      const target = ALIAS_MAP[args.path];
      if (!target) return null;
      return { path: target };
    });
  },
};

await fs.mkdir(assetsWww, { recursive: true });

// 1. Bundle autopilot engine into single self-contained JS file
await esbuild.build({
  entryPoints: [path.join(root, 'android-engine', 'engine-entry.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome108'],
  outfile: path.join(assetsWww, 'engine.js'),
  plugins: [nodeShimPlugin],
  minify: false,
  sourcemap: false,
});

// 2. Write minimal headless HTML shell for AutopilotService WebView
await fs.writeFile(
  path.join(assetsWww, 'engine.html'),
  `<!doctype html><html><head><meta charset="utf-8"><title>MG Engine</title></head><body><script src="/www/engine.js"></script></body></html>\n`,
);

// 3. Copy web UI assets and inject bridge.js before app.js (leaving desktop web/ untouched!)
await fs.copyFile(path.join(root, 'web', 'app.js'), path.join(assetsWww, 'app.js'));
await fs.copyFile(path.join(root, 'web', 'style.css'), path.join(assetsWww, 'style.css'));
await fs.copyFile(path.join(root, 'android-engine', 'bridge.js'), path.join(assetsWww, 'bridge.js'));

let html = await fs.readFile(path.join(root, 'web', 'index.html'), 'utf8');
html = html
  .replace('href="/style.css"', 'href="/www/style.css"')
  .replace('<script type="module" src="/app.js"></script>', '<script src="/www/bridge.js"></script>\n  <script type="module" src="/www/app.js"></script>');
await fs.writeFile(path.join(assetsWww, 'index.html'), html);

console.log('Android assets built cleanly at:', assetsWww);
