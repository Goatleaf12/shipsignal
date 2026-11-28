/**
 * Minimal Custom UI build: bundle each frontend entry (vanilla JS +
 * @forge/bridge) into a single self-contained script and copy its HTML shell
 * next to it. Output goes to static/<name>/build/, which is what the
 * manifest resources point at. No framework, no CDN — the built files work
 * offline inside the Forge iframe.
 */

import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const targets = [
  { entry: 'static/gadget/gadget.js', out: 'static/gadget/build/gadget.js', html: 'static/gadget/index.html', htmlOut: 'static/gadget/build/index.html' },
  { entry: 'static/panel/panel.js', out: 'static/panel/build/panel.js', html: 'static/panel/index.html', htmlOut: 'static/panel/build/index.html' },
];

for (const t of targets) {
  mkdirSync(t.out.split('/').slice(0, -1).join('/'), { recursive: true });
  await build({
    entryPoints: [t.entry],
    outfile: t.out,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: false,
    sourcemap: false,
    logLevel: 'info',
  });
  copyFileSync(t.html, t.htmlOut);
}

console.log('Custom UI build complete: static/gadget/build, static/panel/build');
