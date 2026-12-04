// Bundles src/ into public/ (static files Vercel serves as-is — no build step needed on Vercel).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'public');
const assets = join(out, 'assets');
mkdirSync(assets, { recursive: true });

// clean previous hashed bundles
for (const f of readdirSync(assets)) if (/^app\.[0-9a-f]{8}\.(js|css)$/.test(f)) unlinkSync(join(assets, f));

const js = await build({
  entryPoints: [join(root, 'src/js/main.js')],
  bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const css = await build({
  entryPoints: [join(root, 'src/styles.css')],
  bundle: true, minify: true, write: false, external: ['/fonts/*', '/assets/*'],
});

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 8);
const jsText = js.outputFiles[0].text;
const cssText = css.outputFiles[0].text;
const jsName = `app.${hash(jsText)}.js`;
const cssName = `app.${hash(cssText)}.css`;
writeFileSync(join(assets, jsName), jsText);
writeFileSync(join(assets, cssName), cssText);

let html = readFileSync(join(root, 'src/index.template.html'), 'utf8');
html = html.replaceAll('{{JS}}', `/assets/${jsName}`).replaceAll('{{CSS}}', `/assets/${cssName}`);
writeFileSync(join(out, 'index.html'), html);

// runtime config (the Supabase anon/publishable key is public by design)
const cfgPath = join(root, 'config.json');
if (existsSync(cfgPath)) copyFileSync(cfgPath, join(out, 'config.json'));
else writeFileSync(join(out, 'config.json'), JSON.stringify({ apiUrl: '', anonKey: '' }, null, 2));

console.log(`built  ${jsName} (${(jsText.length / 1024).toFixed(1)} kB)  ${cssName} (${(cssText.length / 1024).toFixed(1)} kB)`);
