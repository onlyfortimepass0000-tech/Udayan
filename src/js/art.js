// Hand-built SVG scenes for the quiz answer cards. Each returns markup; `p` is a unique id prefix.
const wrap = (p, inner, defs = '') => `<svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" role="img" aria-hidden="true"><defs>${defs}</defs>${inner}</svg>`;

function rain(p) {
  const drops = Array.from({ length: 26 }, (_, i) => { const x = (i * 37) % 160, y = (i * 53) % 90, l = 8 + (i % 4) * 4; return `<line x1="${x}" y1="${y}" x2="${x - 3}" y2="${y + l}" stroke="#bcd0ff" stroke-opacity="${0.25 + (i % 3) * 0.12}" stroke-width="1" stroke-linecap="round"/>`; }).join('');
  return wrap(p, `
    <rect width="160" height="120" fill="url(#${p}a)"/>
    <circle cx="118" cy="30" r="30" fill="url(#${p}m)"/>
    <circle cx="118" cy="30" r="9" fill="#f6ecd2" opacity=".9"/>
    ${drops}
    <g stroke="#090d26" stroke-width="5" fill="none"><rect x="6" y="6" width="148" height="108" rx="3"/><line x1="80" y1="6" x2="80" y2="114"/><line x1="6" y1="60" x2="154" y2="60"/></g>
    <path d="M18 112h34v-12q0-8-8-8h-18q-8 0-8 8z" fill="#2a1a12"/>
    <rect x="14" y="88" width="42" height="6" rx="3" fill="#f3d9a4" opacity=".95"/>
    <path d="M28 82c-3-5 3-7 0-12M38 82c-3-5 3-7 0-12" stroke="#ffe7b3" stroke-opacity=".7" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <ellipse cx="34" cy="116" rx="46" ry="14" fill="url(#${p}w)"/>`,
  `<linearGradient id="${p}a" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#141c45"/><stop offset="1" stop-color="#34447f"/></linearGradient>
   <radialGradient id="${p}m"><stop stop-color="#cfe0ff" stop-opacity=".55"/><stop offset="1" stop-color="#cfe0ff" stop-opacity="0"/></radialGradient>
   <radialGradient id="${p}w"><stop stop-color="#ffb958" stop-opacity=".7"/><stop offset="1" stop-color="#ffb958" stop-opacity="0"/></radialGradient>`);
}

function rooftop(p) {
  const pt = (t) => [2 * (1 - t) * t * 80 + t * t * 160, (1 - t) * (1 - t) * 30 + 2 * (1 - t) * t * 64 + t * t * 26];
  const bulbs = [0.08, 0.2, 0.33, 0.46, 0.6, 0.73, 0.86].map((t, i) => { const [x, y] = pt(t); return `<circle cx="${x}" cy="${y + 4}" r="9" fill="url(#${p}b)" opacity=".8"/><circle cx="${x}" cy="${y + 3}" r="2.6" fill="${i % 2 ? '#ffe9a8' : '#ffc4d8'}"/>`; }).join('');
  return wrap(p, `
    <rect width="160" height="120" fill="url(#${p}s)"/>
    <circle cx="80" cy="82" r="26" fill="#ffd27a" opacity=".92"/>
    <path d="M0 96V74l8-4v-10h10v14l8-5v-9h12v18l9-3V58h9v-8h9v14l8 3V54h10v18l9-5v-9h10v16l8-4v-6h10v21z" fill="#1b0f33"/>
    <rect y="98" width="160" height="22" fill="#120a24"/>
    <path d="M0 30Q80 66 160 26" stroke="#1b0f33" stroke-width="1.4" fill="none"/>${bulbs}`,
  `<linearGradient id="${p}s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3b1d5a"/><stop offset=".55" stop-color="#d9446f"/><stop offset="1" stop-color="#ffa24a"/></linearGradient>
   <radialGradient id="${p}b"><stop stop-color="#fff2b8"/><stop offset="1" stop-color="#fff2b8" stop-opacity="0"/></radialGradient>`);
}

function mehfil(p) {
  const keys = Array.from({ length: 11 }, (_, i) => `<line x1="${56 + i * 4.6}" y1="89" x2="${56 + i * 4.6}" y2="96" stroke="#3b2210" stroke-width=".7"/>`).join('');
  const flame = (x) => `<ellipse cx="${x}" cy="62" rx="14" ry="20" fill="url(#${p}f)"/><path d="M${x} 56c3 4 4 6 0 11-4-5-3-7 0-11z" fill="#ffd66b"/><rect x="${x - 3}" y="68" width="6" height="26" rx="1.5" fill="#f2e3c4"/>`;
  return wrap(p, `
    <rect width="160" height="120" fill="url(#${p}a)"/>
    <path d="M28 120V58Q80 -8 132 58V120z" fill="#240812" stroke="#d9a441" stroke-width="2"/>
    <path d="M40 120V62Q80 8 120 62V120z" fill="none" stroke="#d9a441" stroke-opacity=".4" stroke-width="1"/>
    <rect y="98" width="160" height="22" fill="#14050b"/>
    <path d="M44 98h72l-4 8H48z" fill="#8a1f2b"/>
    <rect x="52" y="78" width="56" height="20" rx="3" fill="#8a5424"/><rect x="52" y="78" width="56" height="9" rx="3" fill="#b5772f"/>
    <rect x="55" y="88" width="50" height="9" fill="#f7ecd2"/>${keys}
    ${flame(28)}${flame(132)}`,
  `<linearGradient id="${p}a" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3a0d1a"/><stop offset="1" stop-color="#1c0710"/></linearGradient>
   <radialGradient id="${p}f"><stop stop-color="#ffbf5a" stop-opacity=".85"/><stop offset="1" stop-color="#ffbf5a" stop-opacity="0"/></radialGradient>`);
}

function gig(p) {
  const heads = Array.from({ length: 13 }, (_, i) => { const x = 6 + i * 12.5 + (i % 2) * 3, y = 100 + (i % 3) * 3; return `<circle cx="${x}" cy="${y}" r="6" fill="#05030b"/><rect x="${x - 7}" y="${y + 4}" width="14" height="14" rx="6" fill="#05030b"/>${i % 3 === 0 ? `<path d="M${x + 2} ${y - 4}l6-14" stroke="#05030b" stroke-width="3" stroke-linecap="round"/>` : ''}`; }).join('');
  return wrap(p, `
    <rect width="160" height="120" fill="#0a0716"/>
    <polygon points="30,0 8,96 70,96" fill="url(#${p}m)"/><polygon points="80,0 56,96 112,96" fill="url(#${p}c)"/><polygon points="130,0 100,96 160,96" fill="url(#${p}m)"/>
    <rect y="78" width="160" height="42" fill="#150b2a"/>
    <rect x="62" y="56" width="36" height="22" rx="3" fill="#0a0716" stroke="#ff3d9a" stroke-width="1.5"/>
    <circle cx="80" cy="67" r="6" fill="none" stroke="#35e0ff" stroke-width="1.6"/>
    ${heads}`,
  `<linearGradient id="${p}m" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff3d9a" stop-opacity=".75"/><stop offset="1" stop-color="#ff3d9a" stop-opacity="0"/></linearGradient>
   <linearGradient id="${p}c" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#35e0ff" stop-opacity=".7"/><stop offset="1" stop-color="#35e0ff" stop-opacity="0"/></linearGradient>`);
}

function mist(p) {
  return wrap(p, `
    <rect width="160" height="120" fill="url(#${p}a)"/>
    <circle cx="112" cy="40" r="17" fill="#fff4dc" opacity=".9" filter="url(#${p}b)"/>
    <g filter="url(#${p}b)"><path d="M0 70Q30 40 62 62T120 56 160 70V120H0z" fill="#8a8fe0" opacity=".55"/><path d="M0 84Q40 58 80 80T160 76V120H0z" fill="#5a63c4" opacity=".6"/><path d="M0 100Q50 80 100 98T160 92V120H0z" fill="#38429b" opacity=".75"/></g>
    <g stroke="#2a2f7a" stroke-opacity=".5" stroke-width=".8" fill="none"><path d="M20 108q6-10 4-20M30 110q4-12 2-22M120 104q5-9 3-18"/></g>`,
  `<linearGradient id="${p}a" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c9b6f2"/><stop offset=".6" stop-color="#ffd0d6"/><stop offset="1" stop-color="#ffe5c8"/></linearGradient>
   <filter id="${p}b"><feGaussianBlur stdDeviation="1.6"/></filter>`);
}

function mandala(p) {
  const petals = Array.from({ length: 12 }, (_, i) => `<ellipse cx="80" cy="30" rx="6" ry="15" transform="rotate(${i * 30} 80 60)" fill="${i % 2 ? '#c8562b' : '#1f8a78'}" fill-opacity=".9"/>`).join('');
  const dots = Array.from({ length: 24 }, (_, i) => { const a = (i * 15 * Math.PI) / 180; return `<circle cx="${80 + Math.cos(a) * 50}" cy="${60 + Math.sin(a) * 50}" r="1.8" fill="#6e2f12"/>`; }).join('');
  return wrap(p, `<rect width="160" height="120" fill="#f4e6cf"/>
    <circle cx="80" cy="60" r="54" fill="none" stroke="#c8562b" stroke-width="1" stroke-dasharray="2 3"/>${dots}${petals}
    <circle cx="80" cy="60" r="16" fill="#f4e6cf" stroke="#6e2f12" stroke-width="1.4"/><circle cx="80" cy="60" r="8" fill="#c8562b"/><circle cx="80" cy="60" r="3" fill="#f4e6cf"/>`);
}

function splash(p) {
  return wrap(p, `<rect width="160" height="120" fill="#fff6e6"/>
    <circle cx="58" cy="56" r="34" fill="#e5382e"/>
    <rect x="86" y="14" width="46" height="46" transform="rotate(14 109 37)" fill="#ffb52e"/>
    <rect x="96" y="66" width="52" height="36" rx="4" fill="#1b3f8b"/>
    <path d="M14 98C44 70 74 112 150 40" stroke="#15110e" stroke-width="7" fill="none" stroke-linecap="round"/>
    <circle cx="30" cy="22" r="5" fill="#1f8a78"/><circle cx="142" cy="108" r="4" fill="#e5382e"/><circle cx="116" cy="92" r="3" fill="#ffb52e"/>`);
}

function still(p) {
  const hatch = Array.from({ length: 9 }, (_, i) => `<line x1="${20 + i * 5}" y1="96" x2="${14 + i * 5}" y2="106" stroke="#7b6a55" stroke-opacity=".35" stroke-width=".7"/>`).join('');
  return wrap(p, `<rect width="160" height="120" fill="url(#${p}a)"/>
    <rect y="84" width="160" height="36" fill="#cdbb9f"/>
    <ellipse cx="62" cy="100" rx="30" ry="5" fill="#7b6a55" opacity=".35"/><ellipse cx="116" cy="98" rx="24" ry="4" fill="#7b6a55" opacity=".3"/>
    <path d="M52 92c-8-2-10-26-2-34l-2-12h22l-2 12c8 8 6 32-2 34z" fill="url(#${p}v)"/><path d="M56 58c-4 8-3 22 0 30" stroke="#fff" stroke-opacity=".5" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M104 62c-10 4-16 18-8 30 6 6 18 6 24 0 8-12 2-26-8-30l2-9" fill="#c8d96a" stroke="#7d8d2a" stroke-width="1"/><path d="M108 53c3-3 7-4 10-3" stroke="#6b4a2a" stroke-width="2" fill="none" stroke-linecap="round"/>
    ${hatch}`,
  `<linearGradient id="${p}a" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#efe6d6"/><stop offset="1" stop-color="#d9cbb3"/></linearGradient>
   <linearGradient id="${p}v" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#4d6a8c"/><stop offset="1" stop-color="#2b3f5c"/></linearGradient>`);
}

export function orb(c1, c2, p) {
  return wrap(p, `<circle cx="80" cy="60" r="56" fill="url(#${p}g)" opacity=".55"/><circle cx="80" cy="60" r="40" fill="url(#${p}o)"/><ellipse cx="68" cy="44" rx="14" ry="8" fill="#fff" opacity=".35" transform="rotate(-25 68 44)"/>`,
    `<radialGradient id="${p}o" cx=".35" cy=".3" r=".85"><stop stop-color="#fff" stop-opacity=".9"/><stop offset=".3" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>
     <radialGradient id="${p}g"><stop stop-color="${c1}" stop-opacity=".7"/><stop offset="1" stop-color="${c1}" stop-opacity="0"/></radialGradient>`);
}

const SCENES = { rain, rooftop, mehfil, gig, mist, mandala, splash, still };
let seq = 0;
export function scene(name, ...rest) {
  const p = `s${++seq}`;
  if (name === 'orb') return orb(rest[0], rest[1], p);
  return (SCENES[name] || mist)(p);
}
