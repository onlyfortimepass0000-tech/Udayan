// Tiny DOM helpers + shared UI pieces (icons, coin, toast, bottom sheet, motion).
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

export const frag = (...kids) => { const f = document.createDocumentFragment(); kids.flat(9).forEach((k) => k != null && k !== false && f.append(k instanceof Node ? k : document.createTextNode(String(k)))); return f; };
export const mount = (root, ...kids) => { root.replaceChildren(...kids.flat(9).filter((k) => k != null && k !== false)); };
export function fromSvg(markup) { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstChild; }

// ───────── icons (24px stroke set) ─────────
const P = {
  home: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  gift: 'M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7C10 7 7.5 6 7.5 4.5S10 2 12 7zM12 7c2 0 4.5-1 4.5-2.5S14 2 12 7z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M6 10V8a6 6 0 0 1 12 0v2M5 10h14v11H5zM12 15v2.5',
  flame: 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.2 1.4.9 2 1.7 2.4C10.3 8.5 10.6 5.5 12 3z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9 6.7 19.7l1.1-5.9L3.5 9.7l5.9-.8z',
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM17.3 6.8h.01',
  camera: 'M3 8h4l1.5-2.5h7L17 8h4v12H3zM12 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  friends: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M17 4.5a3.2 3.2 0 0 1 0 6.3M18.5 14.7c1.9.7 3 2.4 3 5.3',
  ticket: 'M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 1 0-6V6H3zM14 6v2.5M14 11v2M14 15.5V18',
  crown: 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z',
  candle: 'M12 2c1 1.5 1.8 2.3 1.8 3.4a1.8 1.8 0 0 1-3.6 0C10.2 4.3 11 3.5 12 2zM7.5 10h9V21h-9zM12 10V8',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2M14 18h2v2h4v-2M18 18v0',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  chev: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  music: 'M9 18V6l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  brush: 'M20 3c-6 3-9 6-10.5 9.5L12.5 15C16 13.5 19 10.5 20 3zM9.5 12.5C6 12 4 14 4 17c0 2-1 3-1 3s5 1.5 7.5-1.5c1.2-1.5 1.5-3 1-4',
  dance: 'M13 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 22l2-7-3-3 3-4 4 3 3-1M13 15l2 7',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  whatsapp: 'M4 20l1.3-4.2A8.5 8.5 0 1 1 8.2 18.7zM9.2 9c0 3 2.8 5.8 5.8 5.8l1.2-1.4-2-1-1 .7c-1-.4-2-1.4-2.4-2.4l.7-1-1-2z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeoff: 'M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.3 7.6C3.9 9.2 2 12 2 12s3.5 6 10 6c1.4 0 2.7-.3 3.8-.7M9.9 10a3 3 0 0 0 4.1 4.1',
  wave: 'M2 12h2l2-6 3 12 3-16 3 14 2-8 1 4h4',
  note: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  logout: 'M9 4H4v16h5M16 8l4 4-4 4M20 12H9',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1L11 21h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M17 4.5a3.2 3.2 0 0 1 0 6.3M18.5 14.7c1.9.7 3 2.4 3 5.3',
  megaphone: 'M3 10v4h3l8 4V6L6 10zM18 9a4 4 0 0 1 0 6',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4',
  palette: 'M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.4-1.2-1.6-1.2-2.8 0-1 .8-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4-4-8-9-8zM7.5 11a1 1 0 1 0 0-.01M10.5 7.5a1 1 0 1 0 0-.01M15 8a1 1 0 1 0 0-.01',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  pin: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  x: 'M6 6l12 12M18 6 6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  trophy: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M10 18h4',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  headphones: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z',
  guitar: 'M14 10l6-6M17 4l3 3M13 11a3 3 0 0 0-4 0c-1 1-1 2-2 2.5S4 14 4 16.5 6.5 21 9 21s3-1.5 3.5-3 1.5-1 2.5-2a3 3 0 0 0 0-4z',
  flag: 'M5 21V4M5 4h11l-1.5 4L16 12H5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  game: 'M7 7h10a5 5 0 0 1 5 5v1.5a3 3 0 0 1-5.3 1.9L15 13.5H9L7.3 15.4A3 3 0 0 1 2 13.5V12a5 5 0 0 1 5-5zM8 10v3M6.5 11.5h3M16 11h.01M18 12.5h.01',
};

export function icon(name, size = 22, extra = '') {
  const d = P[name] || P.sparkle;
  const filled = name === 'bolt' || name === 'flame' ? 'fill="currentColor" fill-opacity=".15"' : 'fill="none"';
  return fromSvg(`<svg class="ico ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" ${filled} stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`);
}

// ───────── brand coin ─────────
let coinSeq = 0;
export function coin(size = 24, cls = '') {
  const id = `cg${++coinSeq}`;
  return fromSvg(`<svg class="coin ${cls}" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="6" y1="4" x2="34" y2="36" gradientUnits="userSpaceOnUse"><stop stop-color="#FFE08A"/><stop offset=".45" stop-color="#FFB52E"/><stop offset="1" stop-color="#E8861A"/></linearGradient>
    <linearGradient id="${id}r" x1="34" y1="4" x2="6" y2="36" gradientUnits="userSpaceOnUse"><stop stop-color="#FFF3C4"/><stop offset="1" stop-color="#D9731B"/></linearGradient></defs>
    <circle cx="20" cy="20" r="18.5" fill="url(#${id})" stroke="url(#${id}r)" stroke-width="1.6"/>
    <circle cx="20" cy="20" r="14.2" fill="none" stroke="#9A4A0B" stroke-opacity=".38" stroke-width="1" stroke-dasharray="1.2 2.4" stroke-linecap="round"/>
    <path d="M14 11.5v10.2a6 6 0 0 0 12 0V11.5" fill="none" stroke="#6E3306" stroke-opacity=".82" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M28.2 8.8c1.8-.7 3-.2 3.4.6-1.4.4-2.7.4-3.4-.6z" fill="#6E3306" fill-opacity=".82"/>
    <path d="M9.5 15.5a11 11 0 0 1 6-8" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`);
}

export const brandMark = (h2 = 30) => h('img', { class: 'brandmark', src: '/assets/wordmark.png', alt: 'Udayan', height: h2, style: { height: h2 + 'px', width: 'auto' } });

// ───────── formatting ─────────
export const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [H, M] = hhmm.split(':').map(Number);
  const ap = H >= 12 ? 'pm' : 'am';
  const h12 = H % 12 || 12;
  return `${h12}${M ? ':' + String(M).padStart(2, '0') : ''} ${ap}`;
}
export const fmtDays = (days) => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY[d]).join(' · ');
export const fmtRange = (s, e) => `${fmtTime(s)} – ${fmtTime(e)}`;
export const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
export const num = (n) => new Intl.NumberFormat('en-IN').format(n ?? 0);
export function ago(ts) {
  const s = Math.max(1, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'yesterday' : d < 31 ? `${d} days ago` : new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
export const fmtDate = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-IN', o);
export const prettyPhone = (p) => (p && p.length === 10 ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p || '');
export const maskPhone = (p) => (p && p.length === 10 ? `${p.slice(0, 2)}••••••${p.slice(8)}` : p || '');
export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ───────── toast ─────────
let toastTimer;
export function toast(msg, kind = '') {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  t.className = `toast ${kind}`;
  t.replaceChildren(msg);
  void t.offsetWidth;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}

// ───────── bottom sheet / modal ─────────
export function sheet({ title, sub, body, dark = false, onClose, wide = false }) {
  const prevFocus = document.activeElement;
  const close = () => {
    back.classList.add('out');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => { back.remove(); document.body.classList.remove('noscroll'); prevFocus?.focus?.(); onClose?.(); }, 180);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const panel = h('div', { class: `sheet ${dark ? 'dark' : ''} ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    h('div', { class: 'sheet-grip' }),
    h('button', { class: 'sheet-x', 'aria-label': 'Close', onClick: close }, icon('x', 20)),
    title && h('h3', { class: 'sheet-title' }, title),
    sub && h('p', { class: 'sheet-sub' }, sub),
    h('div', { class: 'sheet-body' }, body));
  const back = h('div', { class: 'sheet-back', onClick: (e) => e.target === back && close() }, panel);
  document.body.append(back);
  document.body.classList.add('noscroll');
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => { back.classList.add('in'); (panel.querySelector('[autofocus],input,button.btn') || panel).focus?.({ preventScroll: true }); });
  return close;
}

export function confirmSheet({ title, sub, confirm = 'Yes', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); close(); } };
    const close = sheet({ title, sub, onClose: () => { if (!done) { done = true; resolve(false); } },
      body: h('div', { class: 'row gap' },
        h('button', { class: 'btn ghost grow', onClick: () => fin(false) }, cancel),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'} grow`, onClick: () => fin(true) }, confirm)) });
  });
}

// ───────── motion ─────────
export function countUp(el, to, { from = 0, ms = 900, fmt = num } = {}) {
  if (reduceMotion() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function confetti(originEl, n = 26) {
  if (reduceMotion()) return;
  const r = originEl ? originEl.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const colors = ['#FFB52E', '#F7791E', '#E5382E', '#1B3F8B', '#1F8A78', '#FFE08A'];
  const layer = h('div', { class: 'confetti' });
  document.body.append(layer);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = 70 + Math.random() * 150;
    const p = h('i', { style: { left: cx + 'px', top: cy + 'px', background: colors[i % colors.length], width: 6 + Math.random() * 6 + 'px', height: 8 + Math.random() * 8 + 'px', borderRadius: Math.random() > .5 ? '50%' : '2px' } });
    layer.append(p);
    p.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 40 + 160}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }],
      { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
  }
  setTimeout(() => layer.remove(), 1700);
}

// coins that fly from a source element up to the balance pill
export function flyCoins(fromEl, toEl, n = 6) {
  if (reduceMotion() || !fromEl || !toEl) return;
  const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const c = coin(22, 'fly');
    c.style.cssText = `position:fixed;left:${a.left + a.width / 2 - 11}px;top:${a.top + a.height / 2 - 11}px;z-index:90;pointer-events:none`;
    document.body.append(c);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const jx = (Math.random() - .5) * 90, jy = (Math.random() - .5) * 40;
    c.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 0 }, { transform: `translate(${jx}px, ${jy - 40}px) scale(1.1)`, opacity: 1, offset: .25 },
      { transform: `translate(${dx}px, ${dy}px) scale(.7)`, opacity: .9 }], { duration: 850 + i * 70, delay: i * 70, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).onfinish = () => c.remove();
  }
}

export const haptic = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* ignore */ } };

export function skeleton(lines = 3) { return h('div', { class: 'skel-wrap' }, Array.from({ length: lines }, (_, i) => h('div', { class: 'skel', style: { width: 100 - i * 14 + '%' } }))); }

export function emptyState({ ic = 'sparkle', title, text, action }) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, icon(ic, 26)), h('h4', {}, title), text && h('p', {}, text), action);
}

export function copyText(text, msg = 'Copied') {
  const done = () => toast(msg);
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => legacy());
  else legacy();
  function legacy() { const t = h('textarea', { style: { position: 'fixed', opacity: 0 } }); t.value = text; document.body.append(t); t.select(); try { document.execCommand('copy'); done(); } catch { toast('Copy failed'); } t.remove(); }
}

// ───────── install to home screen (works on every phone browser) ─────────
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; document.querySelectorAll('.install-btn').forEach((b) => b.classList.remove('hide')); });
window.addEventListener('appinstalled', () => { deferredInstall = null; document.querySelectorAll('.install-btn').forEach((b) => b.remove()); });
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
function installSteps() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && /CriOS|FxiOS|EdgiOS|OPiOS|GSA/.test(ua)) return ['On iPhone, apps can only be installed from Safari.', 'Open this same link in Safari.', 'Tap the Share button (square with an arrow).', 'Scroll down and tap “Add to Home Screen”, then “Add”.'];
  if (ios) return ['Tap the Share button (square with an arrow) at the bottom of Safari.', 'Scroll down and tap “Add to Home Screen”.', 'Tap “Add”. The Udayan icon now sits on your home screen.'];
  if (/Firefox/.test(ua)) return ['Tap the ⋮ menu at the top right.', 'Tap “Install” (or “Add to Home screen”).', 'Tap “Add”.'];
  if (/SamsungBrowser/.test(ua)) return ['Tap the menu (☰) at the bottom right.', 'Tap “Add page to” → “Home screen”.', 'Tap “Add”.'];
  if (/Android/.test(ua)) return ['Tap the ⋮ menu at the top right of your browser.', 'Tap “Install app” (or “Add to Home screen”).', 'Tap “Install”. The Udayan icon now sits on your home screen.'];
  return ['Click the install icon at the right of the address bar (or open the browser menu).', 'Choose “Install Udayan” / “Add to Home screen”.'];
}
export function installButton() {
  if (isStandalone()) return null;
  return h('button', { class: 'btn ghost install-btn', type: 'button', onClick: async () => {
    if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch {} deferredInstall = null; return; }
    const st = installSteps();
    sheet({ title: 'Install the Udayan app', sub: 'Open it like any other app, no browser bar.', body: h('div', { class: 'stack' }, h('ol', { class: 'install-steps' }, st.map((t) => h('li', {}, t))), h('p', { class: 'muted' }, 'Already installed? Open “Udayan” from your home screen instead of the browser.')) });
  } }, icon('download', 18), 'Install app');
}
