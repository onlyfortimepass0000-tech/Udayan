// Front desk: confirm who is physically in class. Separate PIN from the owner; shows each student's phone self-mark next to their name.
import { rpc, admin } from './api.js';
import { h, mount, icon, toast, haptic, fmtTime, fmtRange, initials } from './ui.js';

const A = { data: null, sel: null, view: 'due', busy: new Set() };
// classes show up on the desk this long before they start, and stay a while after they end
export const LEAD_MIN = 180, TAIL_MIN = 60;
const toMin = (t) => { const [a, b] = String(t).split(':'); return (+a) * 60 + (+b); };
export const dueClasses = (d) => { const n = toMin(d.now); return d.classes.filter((c) => (n >= toMin(c.starts) - LEAD_MIN && n <= toMin(c.ends) + TAIL_MIN) || c.students.some((x) => x.state === 'pending')); };
let root, alive = true, timer;
const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

export async function renderAdmin(el) {
  root = el; alive = true; A.data = null; A.sel = null; A.view = 'due';
  const onUnauth = () => { admin.clear(); if (alive) loginView(); };
  window.addEventListener('ud:unauthorized', onUnauth);
  if (!admin.token) loginView(); else { draw(); load(); }
  timer = setInterval(() => { if (!document.hidden && admin.token && alive && !A.busy.size) load(true); }, 15000);
  return () => { alive = false; clearInterval(timer); window.removeEventListener('ud:unauthorized', onUnauth); };
}

async function load(quiet = false) {
  try { A.data = await rpc('udayan_a_attendance', { p_token: admin.token }); } catch (e) { if (!quiet) toast(e.message, 'warn'); return; }
  const cl = A.data.classes;
  if (!cl.some((c) => c.id === A.sel)) { A.sel = (cl.find((c) => c.status.state === 'live') || cl.find((c) => c.status.state === 'upcoming') || cl[0])?.id ?? null; }
  if (alive) draw(quiet);
}

function loginView() {
  let pin = '';
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const msg = h('p', { class: 'form-err center', role: 'alert' });
  const paint = () => dots.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
  const submit = async () => {
    if (pin.length < 4) return;
    msg.textContent = '';
    try {
      const r = await rpc('udayan_admin_login', { p_pin: pin });
      if (!r.ok) { msg.textContent = r.message + (r.left != null ? ` (${r.left} tries left)` : ''); pin = ''; paint(); dots.classList.add('shake'); setTimeout(() => dots.classList.remove('shake'), 450); return; }
      stop(); admin.set(r.token); draw(); load();
    } catch (e) { msg.textContent = e.message; }
  };
  const key = (d) => { if (pin.length < 8) { pin += d; paint(); haptic(6); } };
  const pad = h('div', { class: 'keypad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'go'].map((k) =>
    k === 'del' ? h('button', { 'aria-label': 'Delete', onClick: () => { pin = pin.slice(0, -1); paint(); } }, icon('back', 22))
      : k === 'go' ? h('button', { class: 'go', 'aria-label': 'Unlock', onClick: submit }, icon('check', 24))
        : h('button', { onClick: () => key(k) }, k)));
  const onKey = (e) => { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') { pin = pin.slice(0, -1); paint(); } else if (e.key === 'Enter') submit(); };
  document.addEventListener('keydown', onKey);
  function stop() { document.removeEventListener('keydown', onKey); }
  window.addEventListener('hashchange', stop, { once: true });
  paint();
  mount(root, h('div', { class: 'owner-login' }, h('div', { class: 'aurora dim' }),
    h('img', { class: 'ol-logo', src: '/assets/logo-light.png', alt: 'Udayan' }),
    h('p', { class: 'eyebrow light' }, 'Front desk'), h('h1', { class: 'display sm' }, 'Enter the ', h('em', {}, 'desk PIN')), dots, msg, pad));
}

async function mark(c, s, present, btn) {
  const k = `${c.id}:${s.id}`; if (A.busy.has(k)) return;
  A.busy.add(k); btn.disabled = true;
  try {
    const r = await rpc('udayan_a_mark', { p_token: admin.token, p_class_id: c.id, p_student_id: s.id, p_present: present });
    if (!r.ok) toast(r.message, 'warn'); else { haptic(present ? 14 : 8); toast(present ? `${s.name} · present` : `${s.name} · absent`, present ? 'win' : ''); }
  } catch (e) { toast(e.message, 'warn'); }
  A.busy.delete(k); await load(true);
}

const STATE = { present: ['done', 'Present'], pending: ['wait', 'Waiting'], absent: ['ended', 'Absent'] };

function row(c, s) {
  const st = s.state ? STATE[s.state] : null;
  return h('div', { class: 'srow adm-row' }, h('i', { class: 'av', style: { '--h': hue(s.name) } }, initials(s.name)),
    h('div', { class: 'grow' }, h('b', {}, s.name),
      h('small', { class: 'muted' }, s.self ? `Marked on phone · ${fmtTime(s.self)}` : 'Not marked on phone')),
    st ? h('span', { class: `status ${st[0]}` }, st[1]) : h('span', { class: 'status' }, '—'),
    h('div', { class: 'adm-btns' },
      h('button', { class: `adm-b yes ${s.state === 'present' ? 'on' : ''}`, 'aria-label': `${s.name} present`, 'aria-pressed': s.state === 'present', onClick: (e) => mark(c, s, true, e.currentTarget) }, icon('check', 20)),
      h('button', { class: `adm-b no ${s.state === 'absent' ? 'on' : ''}`, 'aria-label': `${s.name} not present`, 'aria-pressed': s.state === 'absent', disabled: s.state === 'present', onClick: (e) => mark(c, s, false, e.currentTarget) }, icon('x', 20))));
}

function draw(quiet = false) {
  if (!alive || !admin.token) return;
  const d = A.data;
  const top = h('header', { class: 'adm-top' }, h('img', { class: 'o-logo-m', src: '/assets/wordmark.png', alt: 'Udayan' }),
    h('div', { class: 'grow' }, h('h1', { class: 'display sm' }, 'Front desk'), h('small', { class: 'muted' }, d ? new Date(d.day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }) : '')),
    h('button', { class: 'icon-btn', 'aria-label': 'Lock', onClick: () => { admin.clear(); loginView(); } }, icon('logout', 20)));
  let body;
  if (!d) body = h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel tall' })));
  else if (!d.classes.length) body = h('div', { class: 'card pad center' }, h('p', { class: 'muted' }, 'No classes scheduled today.'));
  else {
    const due = dueClasses(d);
    const tabs = h('div', { class: 'chips adm-modes' },
      h('button', { class: `chip btn-chip ${A.view === 'due' ? 'on' : ''}`, id: 'adm-due', onClick: () => { A.view = 'due'; draw(); } }, 'Due now', h('b', {}, String(due.length))),
      h('button', { class: `chip btn-chip ${A.view === 'all' ? 'on' : ''}`, id: 'adm-all', onClick: () => { A.view = 'all'; draw(); } }, 'All today', h('b', {}, String(d.classes.length))));
    const counts = (list) => { const k = (st) => list.filter((s) => s.state === st).length; return h('div', { class: 'adm-counts' }, h('span', { class: 'ok' }, h('b', {}, k('present')), ' present'), h('span', { class: 'wt' }, h('b', {}, k('pending')), ' waiting'), h('span', { class: 'no' }, h('b', {}, k('absent')), ' absent'), h('span', {}, h('b', {}, list.length - k('present') - k('pending') - k('absent')), ' not marked')); };
    const stat = (c) => c.status.state === 'live' ? 'Live now' : c.status.state === 'upcoming' ? 'Starts soon' : 'Ended';
    const roster = (c) => c.students.length ? h('div', { class: 'card list' }, [...c.students].sort((a, b) => (a.state === 'pending' ? 0 : 1) - (b.state === 'pending' ? 0 : 1) || a.name.localeCompare(b.name)).map((s) => row(c, s))) : h('p', { class: 'muted pad' }, 'No students in this class yet.');
    const fine = h('p', { class: 'fine center' }, 'Tick ✓ for students who are really here. Coins are added to their wallet when you confirm. This list refreshes by itself.');
    if (A.view === 'due') {
      const next = d.classes.find((c) => toMin(c.starts) > toMin(d.now));
      body = h('div', { class: 'stack' }, tabs,
        due.length ? h('div', { class: 'card pad adm-sum' }, h('div', {}, h('b', {}, `${due.length} class${due.length > 1 ? 'es' : ''} · ${due.reduce((a, c) => a + c.students.length, 0)} students`), h('small', { class: 'muted' }, ` appear ${LEAD_MIN / 60} hours before start`)), counts(due.flatMap((c) => c.students)))
          : h('div', { class: 'card pad center' }, h('p', { class: 'muted' }, next ? `Nothing in the next ${LEAD_MIN / 60} hours. Next: ${next.name} at ${fmtTime(next.starts)}.` : 'No more classes due today.'), h('button', { class: 'linkbtn', onClick: () => { A.view = 'all'; draw(); } }, 'See all of today')),
        due.map((c) => h('section', { class: 'adm-class', 'data-class': c.name }, h('div', { class: 'adm-class-h' }, h('span', { class: `dot k-${c.kind}` }), h('b', {}, c.name), h('small', { class: 'muted' }, ` ${fmtRange(c.starts, c.ends)} · ${stat(c)}`)), roster(c))), due.length ? fine : null);
    } else {
      const c = d.classes.find((x) => x.id === A.sel) || d.classes[0];
      body = h('div', { class: 'stack' }, tabs,
        h('div', { class: 'chips adm-tabs' }, d.classes.map((x) => h('button', { class: `chip btn-chip k-${x.kind} ${x.id === c.id ? 'on' : ''}`, onClick: () => { A.sel = x.id; draw(); } }, x.name, h('b', {}, fmtTime(x.starts))))),
        h('div', { class: 'card pad adm-sum' }, h('div', {}, h('b', {}, c.name), h('small', { class: 'muted' }, ` ${fmtRange(c.starts, c.ends)} · ${stat(c)}`)), counts(c.students)),
        roster(c), fine);
    }
  }
  const sc = quiet ? window.scrollY : 0;
  mount(root, h('div', { class: 'adm' }, top, body));
  if (quiet) window.scrollTo(0, sc);
}
