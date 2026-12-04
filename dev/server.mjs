// Local stand-in for Supabase PostgREST: serves public/ and maps POST /rest/v1/rpc/<fn> to `select public.<fn>(named args)`.
// Used for development and e2e tests — production talks to real Supabase directly.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 5173);
const DB = process.env.UDAYAN_DB || 'udayan_dev';
const pool = new pg.Pool({ database: DB, user: process.env.PGUSER || 'root', host: process.env.PGHOST || '/var/run/postgresql', max: 6 });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

const toParam = (v) => {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return '{' + v.map((x) => (x === null ? 'NULL' : `"${String(x).replace(/(["\\])/g, '\\$1')}"`)).join(',') + '}';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

async function rpc(fn, body, res) {
  if (!/^[a-z_][a-z0-9_]*$/.test(fn)) return send(res, 404, { message: 'not found' });
  const keys = Object.keys(body || {});
  if (keys.some((k) => !/^[a-z_][a-z0-9_]*$/.test(k))) return send(res, 400, { message: 'bad arg' });
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
  try {
    const { rows } = await pool.query(sql, keys.map((k) => toParam(body[k])));
    send(res, 200, rows[0].r);
  } catch (e) {
    if (e.code === '42883') return send(res, 404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
    send(res, 400, { code: e.code, message: e.message, details: null, hint: null });
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST,GET,OPTIONS' });
    return res.end();
  }
  if (url.pathname === '/config.json') return send(res, 200, { apiUrl: `http://localhost:${PORT}/rest/v1`, anonKey: 'dev-anon-key' });
  if (req.method === 'POST' && url.pathname.startsWith('/rest/v1/rpc/')) {
    let raw = '';
    for await (const c of req) raw += c;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { message: 'bad json' }); }
    return rpc(url.pathname.split('/').pop(), body, res);
  }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
}).listen(PORT, () => console.log(`Udayan dev server → http://localhost:${PORT}  (db: ${DB})`));
