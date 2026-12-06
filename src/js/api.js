// Thin client for the Supabase RPC layer (POST {apiUrl}/rpc/<function>).
let cfg = { apiUrl: '', anonKey: '' };

export async function loadConfig() {
  try { cfg = { ...cfg, ...(await (await fetch('/config.json', { cache: 'no-store' })).json()) }; } catch { /* offline */ }
  return cfg;
}
export const config = () => cfg;

export class ApiError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

export async function rpc(fn, params = {}) {
  if (!cfg.apiUrl) throw new ApiError('NO_CONFIG', 'The app is not connected to its database yet.');
  let res;
  try {
    res = await fetch(`${cfg.apiUrl}/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}` },
      body: JSON.stringify(params),
    });
  } catch {
    throw new ApiError('OFFLINE', 'No connection — check your internet and try again.');
  }
  let body = null;
  try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const msg = body?.message || `Request failed (${res.status})`;
    if (msg === 'UNAUTHORIZED') {
      window.dispatchEvent(new CustomEvent('ud:unauthorized'));
      throw new ApiError('UNAUTHORIZED', 'Your session ended. Please sign in again.');
    }
    throw new ApiError(body?.code || 'ERROR', msg);
  }
  return body;
}

// ───────── sessions ─────────
const S = 'ud.student', O = 'ud.owner', A = 'ud.admin';
export const student = {
  get token() { return localStorage.getItem(S); },
  set: (t) => localStorage.setItem(S, t),
  clear: () => localStorage.removeItem(S),
};
export const owner = {
  get token() { return localStorage.getItem(O); },
  set: (t) => localStorage.setItem(O, t),
  clear: () => localStorage.removeItem(O),
};
export const admin = {
  get token() { return sessionStorage.getItem(A); },
  set: (t) => sessionStorage.setItem(A, t),
  clear: () => sessionStorage.removeItem(A),
};
export const remember = {
  get: () => { try { return JSON.parse(localStorage.getItem('ud.last') || '{}'); } catch { return {}; } },
  set: (o) => localStorage.setItem('ud.last', JSON.stringify(o)),
};
