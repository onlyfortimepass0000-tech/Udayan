// Front desk: pick a batch from the drop-down, see everyone enrolled, mark who is physically in class (or excused).
import { rpc, admin } from './api.js';
import { h, mount, icon, toast, haptic, fmtTime, fmtRange, initials } from './ui.js';

const A = { classes: null, day: null, sel: null, roster: null, busy: new Set() };
let root, alive = true, timer;
const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function renderAdmin(el) {
  root = el; alive = true; A.classes = null; A.roster = null; A.sel = null;
  const onUnauth = () => { admin.clear(); if (alive) loginView(); };
  window.addEventListener('ud:unauthorized', onUnauth);
  if (!admin.token) loginView(); else { draw(); loadClasses(); }
  timer = setInterval(() => { if (!document.hidden && admin.token && alive && !A.busy.size) loadRoster(true); }, 15000);
  return () => { alive = false; clearInterval(timer); window.removeEventListener('ud:unauthorized', onUnauth); };
}

async function loadClasses() {
  try { const r = await rpc('udayan_a_classes', { p_token: admin.token }); A.classes = r.classes; A.day = r.day; } catch (e) { toast(e.message, 'warn'); return; }
  if (!A.classes.some((c) => c.id === A.sel)) A.sel = (A.classes.find((c) => c.live) || A.classes.find((c) => c.today) || A.classes[0])?.id ?? null;
  if (alive) draw();
  await loadRoster();
}

async function loadRoster(quiet = false) {
  if (!A.sel) return;
  const id = A.sel;
  try {
    const r = await rpc('udayan_a_roster', { p_token: admin.token, p_class_id: id });
    if (id !== A.sel) return;
    if (!r.ok) { if (!quiet) toast(r.message, 'warn'); return; }
    A.roster = r;
  } catch (e) { if (!quiet) toast(e.message, 'warn'); return; }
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
      stop(); admin.set(r.token); draw(); loadClasses();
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

async function act(key, fn, okMsg) {
  if (A.busy.has(key)) return; A.busy.add(key);
  try { const r = await fn(); if (r && r.ok === false) toast(r.message, 'warn'); else { haptic(12); if (okMsg) toast(okMsg, 'win'); } } catch (e) { toast(e.message, 'warn'); }
  A.busy.delete(key); await loadRoster(true);
}
const mark = (c, s, present) => act(`m${s.id}`, () => rpc('udayan_a_mark', { p_token: admin.token, p_class_id: c.id, p_student_id: s.id, p_present: present }), present ? `${s.name} · present` : `${s.name} · absent`);
const unmark = (c, s) => act(`m${s.id}`, () => rpc('udayan_a_unmark', { p_token: admin.token, p_class_id: c.id, p_student_id: s.id }), `${s.name} · tick removed`);
const finalize = (c, s, day) => act(`f${s.id || s.student_id}${day || ''}`, () => rpc('udayan_a_finalize', { p_token: admin.token, p_class_id: c.id, p_student_id: s.id || s.student_id, p_day: day || null }), `${s.name} · confirmed final`);
const excuse = (c, s, on) => act(`m${s.id}`, () => rpc('udayan_a_excuse', { p_token: admin.token, p_class_id: c.id, p_student_id: s.id, p_excused: on }), on ? `${s.name} · excused` : null);

const STATE = { present: ['done', 'Confirmed'], ticked: ['wait', 'Ticked'], pending: ['wait', 'Waiting'], absent: ['ended', 'Absent'], excused: ['wait', 'Excused'] };

function row(c, s) {
  const st = s.state ? STATE[s.state] : null;
  return h('div', { class: 'srow adm-row' }, h('i', { class: 'av', style: { '--h': hue(s.name) } }, initials(s.name)),
    h('div', { class: 'grow' }, h('b', {}, s.name),
      h('small', { class: 'muted' }, s.self ? `Marked on phone · ${s.self}` : 'Not marked on phone')),
    s.state === 'ticked' ? h('button', { class: 'btn ink sm adm-final', 'aria-label': `Confirm ${s.name} final`, onClick: () => finalize(c, s) }, 'Confirm final')
      : st ? h('span', { class: `status ${st[0]}` }, st[1]) : h('span', { class: 'status' }, '—'),
    h('div', { class: 'adm-btns' },
      h('button', { class: `adm-b yes ${s.state === 'present' || s.state === 'ticked' ? 'on' : ''}`, 'aria-label': s.state === 'ticked' ? `Undo ${s.name} present` : `${s.name} present`, title: s.state === 'ticked' ? 'Tap again to undo' : 'Present', 'aria-pressed': s.state === 'ticked' || s.state === 'present', disabled: s.state === 'present', onClick: () => (s.state === 'ticked' ? unmark(c, s) : mark(c, s, true)) }, icon('check', 20)),
      h('button', { class: `adm-b no ${s.state === 'absent' ? 'on' : ''}`, 'aria-label': `${s.name} not present`, 'aria-pressed': s.state === 'absent', disabled: s.state === 'present', onClick: () => mark(c, s, false) }, icon('x', 20)),
      h('button', { class: `adm-b ex ${s.state === 'excused' ? 'on' : ''}`, 'aria-label': `${s.name} excused`, title: 'Excused (does not break their streak)', disabled: s.state === 'present', onClick: () => excuse(c, s, s.state !== 'excused') }, 'Ex')));
}

function draw(quiet = false) {
  if (!alive || !admin.token) return;
  const top = h('header', { class: 'adm-top' }, h('img', { class: 'o-logo-m', src: '/assets/wordmark.png', alt: 'Udayan' }),
    h('div', { class: 'grow' }, h('h1', { class: 'display sm' }, 'Front desk'), h('small', { class: 'muted' }, A.day ? new Date(A.day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }) : '')),
    h('button', { class: 'icon-btn', 'aria-label': 'Lock', onClick: () => { admin.clear(); loginView(); } }, icon('logout', 20)));
  let body;
  if (!A.classes) body = h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel tall' })));
  else if (!A.classes.length) body = h('div', { class: 'card pad center' }, h('p', { class: 'muted' }, 'No batches set up yet.'));
  else {
    const sel = h('select', { id: 'adm-batch', class: 'adm-select', 'aria-label': 'Choose a batch', onChange: (e) => { A.sel = +e.target.value; A.roster = null; draw(); loadRoster(); } },
      A.classes.map((c) => h('option', { value: String(c.id), selected: c.id === A.sel }, `${c.name}${c.live ? '  \u25CF live' : ''}`)));
    const meta = A.classes.find((c) => c.id === A.sel);
    const r = A.roster && A.roster.class.id === A.sel ? A.roster : null;
    const list = r ? r.students : [];
    const k = (st) => list.filter((s) => s.state === st).length;
    const counts = h('div', { class: 'adm-counts' }, h('span', { class: 'ok' }, h('b', {}, k('present')), ' confirmed'), h('span', { class: 'wt' }, h('b', {}, k('ticked')), ' ticked'), h('span', { class: 'wt' }, h('b', {}, k('pending')), ' waiting'),
      h('span', { class: 'no' }, h('b', {}, k('absent')), ' absent'), h('span', {}, h('b', {}, k('excused')), ' excused'), h('span', {}, h('b', {}, list.length - k('present') - k('ticked') - k('pending') - k('absent') - k('excused')), ' not marked'));
    const sched = meta ? `${meta.days.map((d) => DAYS[d]).join(' · ')} · ${fmtRange(meta.starts, meta.ends)}` : '';
    const order = { ticked: 0, pending: 0, absent: 2, excused: 3, present: 4 };
    const nTicked = k('ticked');
    body = h('div', { class: 'stack' },
      h('label', { class: 'adm-pick' }, h('span', { class: 'eyebrow' }, 'Batch'), sel),
      h('div', { class: 'card pad adm-sum' }, h('div', {}, h('b', {}, meta ? meta.name : ''), h('small', { class: 'muted' }, ` ${sched}`),
        meta && !meta.today ? h('div', { class: 'fine' }, 'Not scheduled today \u2014 you can still mark if they came.') : null), r ? counts : null),
      !r ? h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel tall' })))
        : !list.length ? h('div', { class: 'card pad center' }, h('p', { class: 'muted' }, 'Nobody is enrolled in this batch yet.'))
          : h('div', { class: 'card list adm-list' }, [...list].sort((a, b) => (order[a.state] ?? 1) - (order[b.state] ?? 1) || a.name.localeCompare(b.name)).map((s) => row(r.class, s))),
      r && nTicked ? h('button', { class: 'btn primary block', id: 'adm-final-all', onClick: async () => { if (!confirm(`Confirm final for ${nTicked} ticked student${nTicked > 1 ? 's' : ''}? This locks their attendance and updates their streak.`)) return; await act('fin-all', () => rpc('udayan_a_finalize_all', { p_token: admin.token, p_class_id: r.class.id }), 'All confirmed final'); } }, `Confirm final for all ticked (${nTicked})`) : null,
      r && r.backlog && r.backlog.length ? h('div', { class: 'card pad stack' }, h('h4', {}, 'Earlier days, not confirmed yet'), h('p', { class: 'fine' }, 'These were ticked but never confirmed, so they have not counted yet.'),
        r.backlog.map((b) => h('div', { class: 'srow adm-row' }, h('div', { class: 'grow' }, h('b', {}, b.name), h('small', { class: 'muted' }, new Date(b.day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }))),
          h('button', { class: 'btn ink sm adm-final', onClick: () => finalize(r.class, b, b.day) }, 'Confirm final')))) : null,
      r && list.length && meta && meta.today ? h('button', { class: 'btn ghost block', id: 'adm-excuse-all', onClick: async () => { if (!confirm('Class cancelled today? Everyone not yet marked will be set to Excused.')) return; await act('all', () => rpc('udayan_a_excuse_all', { p_token: admin.token, p_class_id: r.class.id }), 'Everyone excused'); } }, 'Class cancelled today \u2014 excuse everyone') : null,
      h('p', { class: 'fine center' }, 'Tick \u2713 for students who are really here. A tick can be undone (tap it again) until you press \u201CConfirm final\u201D, which locks it and updates their streak. \u201CEx\u201D = excused (e.g. class cancelled or genuine absence) \u2014 it keeps their monthly reward streak alive. Refreshes by itself.'));
  }
  const sc = quiet ? window.scrollY : 0;
  mount(root, h('div', { class: 'adm' }, top, body));
  if (quiet) window.scrollTo(0, sc);
}
