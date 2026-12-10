import qrcode from 'qrcode-generator';
import { rpc, owner, config } from './api.js';
import { h, mount, icon, coin, toast, sheet, confirmSheet, confetti, haptic, fmtTime, fmtDays, fmtRange, fmtDate, num, ago, initials, prettyPhone, emptyState, copyText, DAY, $ } from './ui.js';

const TABS = [
  { id: 'today', label: 'Attendance', ic: 'calendar' },
  { id: 'tasks', label: 'Tasks', ic: 'bolt' },
  { id: 'students', label: 'Students', ic: 'users' },
  { id: 'crowd', label: 'Show nights', ic: 'mic' },
  { id: 'rewards', label: 'Vouchers', ic: 'gift' },
  { id: 'settings', label: 'Settings', ic: 'settings' },
];
const KIND = { art: 'brush', music: 'music', dance: 'dance' };

const O = { leadScope: 'event', fb: null, efb: null, efbDay: 0, admin: null, people: null, demand: null, seg: 'students', tab: 'today', day: null, att: null, tasks: null, students: null, crowd: null, leads: null, leadQ: '', leadOffset: 0, vouchers: null, settings: null, filter: 'all', q: '', defaultPin: false };
let root, alive = true, timer;

export async function renderOwner(el, route) {
  root = el; alive = true;
  const t = route.parts[1];
  O.tab = TABS.some((x) => x.id === t) ? t : 'today';
  const onUnauth = () => { owner.clear(); if (alive) loginView(); };
  window.addEventListener('ud:unauthorized', onUnauth);
  if (!owner.token) loginView(); else { draw(); load(O.tab); }
  timer = setInterval(() => { if (document.hidden || document.querySelector('.sheet-back') || document.activeElement?.tagName === 'INPUT') return; if (O.tab === 'today' && O.att && !O.day) load('today', true); else if (O.tab === 'students' && O.students) load('students', true); }, 20000);
  return () => { alive = false; clearInterval(timer); window.removeEventListener('ud:unauthorized', onUnauth); };
}

const T = () => owner.token;
const nav = (t) => { O.tab = t; history.replaceState(null, '', `#/owner/${t}`); draw(); load(t); window.scrollTo(0, 0); };

// ═════════════════════════ login ═════════════════════════
function loginView() {
  let pin = '';
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const msg = h('p', { class: 'form-err center', role: 'alert' });
  const paint = () => dots.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
  const submit = async () => {
    if (pin.length < 4) return;
    msg.textContent = '';
    try {
      const r = await rpc('udayan_owner_login', { p_pin: pin });
      if (!r.ok) { msg.textContent = r.message + (r.left != null ? ` (${r.left} tries left)` : ''); pin = ''; paint(); dots.classList.add('shake'); setTimeout(() => dots.classList.remove('shake'), 450); return; }
      stop(); owner.set(r.token); O.defaultPin = r.default_pin; Object.assign(O, { att: null, tasks: null, students: null, crowd: null, vouchers: null, settings: null });
      draw(); load(O.tab);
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
  mount(root, h('div', { class: 'owner-login' },
    h('div', { class: 'aurora dim' }),
    h('img', { class: 'ol-logo', src: '/assets/logo-light.png', alt: 'Udayan' }),
    h('p', { class: 'eyebrow light' }, 'Studio owner'), h('h1', { class: 'display sm' }, 'Enter your ', h('em', {}, 'PIN')),
    dots, msg, pad,
    h('a', { class: 'owner-link light', href: '#/' }, icon('back', 14), 'Student app')));
}

// ═════════════════════════ shell ═════════════════════════
async function load(t, quiet = false) {
  try {
    if (t === 'today') O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: O.day });
    if (t === 'tasks') { [O.tasks, O.settings] = await Promise.all([rpc('udayan_o_tasks', { p_token: T() }), O.settings || rpc('udayan_o_settings', { p_token: T() })]); }
    if (t === 'students') [O.students, O.people, O.demand, O.fb, O.appr] = await Promise.all([rpc('udayan_o_students', { p_token: T() }), rpc('udayan_o_people', { p_token: T() }), rpc('udayan_o_demand', { p_token: T() }), rpc('udayan_o_feedback', { p_token: T() }), rpc('udayan_o_approvals', { p_token: T() })]);
    if (t === 'crowd') { [O.crowd, O.leads, O.efb] = await Promise.all([rpc('udayan_o_crowd', { p_token: T() }), rpc('udayan_o_leads', { p_token: T(), p_q: O.leadQ || null, p_limit: 40, p_offset: 0, p_scope: O.leadScope }), rpc('udayan_o_event_feedback', { p_token: T(), p_days_ago: O.efbDay })]); O.leadOffset = 0; }
    if (t === 'rewards') [O.vouchers, O.loy] = await Promise.all([rpc('udayan_o_vouchers', { p_token: T() }), rpc('udayan_o_loyalty', { p_token: T() })]);
    if (t === 'settings') [O.settings, O.admin, O.ref] = await Promise.all([rpc('udayan_o_settings', { p_token: T() }), rpc('udayan_o_admin_status', { p_token: T() }), rpc('udayan_o_referral_settings', { p_token: T() })]);
    if (O.tab === t || t === 'today') { if (O.tab === t) draw(quiet); }
    if (t !== 'today' && !O.att) { O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: null }); draw(true); }
  } catch (e) { if (e.code !== 'UNAUTHORIZED') toast(e.message, 'warn'); }
}

function badge(n) { return n > 0 ? h('b', { class: 'nbadge' }, n) : null; }

function draw(quiet = false) {
  if (!alive || !owner.token) return;
  const pendingTasks = O.att?.pending_claims || 0, pendingV = O.att?.pending_vouchers || 0;
  const badges = { tasks: pendingTasks, rewards: pendingV, students: O.att?.pending_students || 0 };
  const view = { today: todayView, tasks: tasksView, students: studentsView, crowd: crowdView, rewards: vouchersView, settings: settingsView }[O.tab]();
  const scroll = quiet ? window.scrollY : 0;
  mount(root, h('div', { class: 'owner' },
    h('aside', { class: 'o-side' },
      h('img', { class: 'o-logo', src: '/assets/logo-light.png', alt: 'Udayan' }),
      h('nav', { 'aria-label': 'Owner sections' }, TABS.map((t) => h('button', { class: `o-nav ${t.id === O.tab ? 'on' : ''}`, 'aria-current': t.id === O.tab ? 'page' : null, onClick: () => nav(t.id) }, icon(t.ic, 20), h('span', {}, t.label), badge(badges[t.id])))),
      h('div', { class: 'grow' }),
      h('a', { class: 'o-nav', href: '#/' }, icon('home', 20), h('span', {}, 'Student app')),
      h('button', { class: 'o-nav', onClick: () => { owner.clear(); location.hash = '#/owner'; loginView(); } }, icon('logout', 20), h('span', {}, 'Lock'))),
    h('div', { class: 'o-main' },
      h('header', { class: 'o-top' }, h('img', { class: 'o-logo-m', src: '/assets/wordmark.png', alt: 'Udayan' }), h('h1', { class: 'display sm' }, TABS.find((t) => t.id === O.tab).label),
        h('button', { class: 'icon-btn mob-only', 'aria-label': 'Lock', onClick: () => { owner.clear(); loginView(); } }, icon('logout', 20))),
      O.defaultPin ? h('button', { class: 'banner warn', onClick: () => nav('settings') }, icon('lock', 18), h('span', {}, h('b', {}, 'You’re still on the default PIN (1234).'), ' Tap to set your own.'), icon('chev', 16)) : null,
      h('div', { class: 'o-content', key: O.tab }, view)),
    h('nav', { class: 'o-tabbar', 'aria-label': 'Owner sections' }, TABS.map((t) => h('button', { class: `ot ${t.id === O.tab ? 'on' : ''}`, onClick: () => nav(t.id) }, icon(t.ic, 21), h('span', {}, t.label.split(' ')[0]), badge(badges[t.id]))))));
  if (quiet) window.scrollTo(0, scroll);
}

const loading = () => h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel tall' })));

function csvDownload(rows, name) {
  const esc = (v) => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const blob = new Blob(['\ufeff' + rows.map((x) => x.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}
async function downloadLeads() {
  try {
    const r = await rpc('udayan_o_leads_export', { p_token: T(), p_scope: O.leadScope });
    csvDownload([['Name', 'Phone', 'Event', 'Musician', 'Game result', 'Checked in (IST)', 'Already a student'], ...r.rows.map((x) => [x.name, x.phone, x.show, x.artist, x.result, String(x.at).replace('T', ' ').slice(0, 16), x.student ? 'yes' : 'no'])],
      `udayan-${O.leadScope === 'event' ? 'event-guests' : 'contacts'}-${new Date().toISOString().slice(0, 10)}.csv`);
    toast(`${r.rows.length} rows downloaded`, 'win');
  } catch (e) { toast(e.message, 'warn'); }
}
const secHead = (title, right) => h('div', { class: 'sec-head' }, h('h3', {}, title), right);

// ═════════════════════════ attendance ═════════════════════════
function todayView() {
  const a = O.att;
  if (!a) return loading();
  const total = a.classes.reduce((s, c) => s + c.attendees.length, 0);
  const shift = (n) => { const d = new Date(a.day + 'T00:00:00'); d.setDate(d.getDate() + n); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; O.day = iso; O.att = null; draw(); load('today'); };
  const links = [];
  if (a.pending_claims) links.push(h('button', { class: 'banner', onClick: () => nav('tasks') }, icon('bolt', 18), h('span', {}, h('b', {}, `${a.pending_claims} task${a.pending_claims > 1 ? 's' : ''}`), ' waiting for your approval'), icon('chev', 16)));
  if (a.pending_vouchers) links.push(h('button', { class: 'banner', onClick: () => nav('rewards') }, icon('gift', 18), h('span', {}, h('b', {}, `${a.pending_vouchers} voucher${a.pending_vouchers > 1 ? 's' : ''}`), ' to hand over'), icon('chev', 16)));
  return h('div', { class: 'stack lg' },
    h('div', { class: 'daynav' },
      h('button', { class: 'icon-btn', 'aria-label': 'Previous day', onClick: () => shift(-1) }, icon('back', 20)),
      h('div', { class: 'daynav-t' }, h('b', {}, a.is_today ? 'Today' : fmtDate(a.day, { weekday: 'long' })), h('small', { class: 'muted' }, fmtDate(a.day, { day: 'numeric', month: 'long', year: 'numeric' }))),
      a.is_today ? h('span', { class: 'icon-btn ghosted' }) : h('button', { class: 'linkbtn', onClick: () => { O.day = null; O.att = null; draw(); load('today'); } }, 'Today'),
      h('button', { class: 'icon-btn', 'aria-label': 'Next day', onClick: () => shift(1) }, icon('chev', 20))),
    links.length ? h('div', { class: 'stack sm' }, links) : null,
    h('div', { class: 'kpis three' }, kpi('Checked in', total, 'check'), kpi('Classes', a.classes.length, 'calendar'), kpi('Live now', a.classes.filter((c) => c.status?.state === 'live').length, 'bolt')),
    a.classes.length ? h('div', { class: 'grid2' }, a.classes.map((c) => classCard(c, a))) : emptyState({ ic: 'calendar', title: 'No classes this day', text: 'Add or edit your timetable under Settings.' }));
}

function kpi(label, value, ic, sub) { return h('div', { class: 'kpi' }, h('div', { class: 'kpi-ic' }, icon(ic, 18)), h('b', {}, typeof value === 'number' ? num(value) : value), h('span', {}, label), sub && h('small', {}, sub)); }

function classCard(c, a) {
  const live = c.status?.state === 'live';
  const st = c.status?.state;
  const pct = c.enrolled ? Math.min(100, Math.round((c.attendees.length / c.enrolled) * 100)) : 0;
  const act = async (action) => { try { await rpc('udayan_o_session', { p_token: T(), p_class_id: c.id, p_action: action }); await load('today', true); toast(action === 'open' ? 'Attendance is open' : action === 'close' ? 'Attendance closed for today' : 'Back to the timetable'); } catch (e) { toast(e.message, 'warn'); } };
  return h('article', { class: `card class-card k-${c.kind}` },
    h('div', { class: 'cc-top' }, h('div', { class: 'ticket-ic' }, icon(KIND[c.kind] || 'brush', 20)), h('div', { class: 'grow' }, h('h4', {}, c.name), h('p', { class: 'muted' }, fmtRange(c.starts, c.ends))),
      a.is_today ? h('span', { class: `status ${live ? 'live' : st === 'upcoming' ? 'wait' : 'ended'}` }, live ? (c.status.override ? 'Open (manual)' : 'Live now') : st === 'upcoming' ? 'Upcoming' : st === 'none' ? 'Not scheduled' : 'Ended') : null),
    h('div', { class: 'cc-meter' }, h('div', { class: 'bar' }, h('i', { style: { width: Math.max(c.attendees.length ? 4 : 0, pct) + '%' } })), h('span', {}, h('b', {}, c.attendees.length), ` of ${c.enrolled} enrolled`)),
    c.attendees.length ? h('ul', { class: 'attendees' }, c.attendees.map((s) => h('li', {}, h('i', { class: 'av', style: { '--h': hue(s.name) } }, initials(s.name)), h('span', {}, s.name), h('small', {}, fmtTime(s.time))))) : h('p', { class: 'muted small' }, a.is_today && st === 'upcoming' ? 'Nobody yet — the button opens 10 minutes before class.' : 'No attendance marked.'),
    a.is_today && h('div', { class: 'cc-actions' }, live ? h('button', { class: 'btn ghost sm', onClick: () => act('close') }, 'Close attendance') : h('button', { class: 'btn ink sm', onClick: () => act('open') }, icon('bolt', 16), 'Open attendance now'),
      (c.status?.override || st === 'ended') && h('button', { class: 'linkbtn', onClick: () => act('auto') }, 'Back to schedule')));
}
const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

// ═════════════════════════ tasks ═════════════════════════
function tasksView() {
  const t = O.tasks;
  if (!t) return loading();
  return h('div', { class: 'stack lg' },
    h('div', { class: 'head-row' }, h('p', { class: 'muted' }, 'These are the tasks students see on their Earn tab.'), h('button', { class: 'btn primary', onClick: addTaskSheet }, icon('plus', 18), 'Add task')),
    t.claims.length ? h('section', {}, secHead('Waiting for your OK', h('span', { class: 'status wait' }, t.claims.length)),
      h('div', { class: 'stack sm' }, t.claims.map((c) => h('div', { class: 'card pad claim' }, h('i', { class: 'av', style: { '--h': hue(c.student) } }, initials(c.student)),
        h('div', { class: 'grow' }, h('b', {}, c.student), h('small', { class: 'muted' }, `${c.task}${c.handle ? ' · ' + (c.proof === 'name' ? 'review by “' + c.handle + '”' : '@' + c.handle) : ''} · ${ago(c.at)} · ${prettyPhone(c.phone)}`)),
        h('span', { class: 'task-c' }, '+' + c.coins, coin(18)),
        h('button', { class: 'icon-btn deny', 'aria-label': 'Reject', onClick: () => decide(c.id, false) }, icon('x', 18)),
        h('button', { class: 'icon-btn ok', 'aria-label': 'Approve', onClick: () => decide(c.id, true) }, icon('check', 18)))))) : null,
    h('section', {}, secHead('Live tasks', h('span', { class: 'muted' }, `${t.tasks.length} active`)),
      t.tasks.length ? h('div', { class: 'stack sm' }, t.tasks.map((k) => h('div', { class: 'card pad task-row' }, h('div', { class: 'task-ic' }, icon({ instagram: 'instagram', star: 'star', camera: 'camera', friends: 'friends' }[k.icon] || 'sparkle', 20)),
        h('div', { class: 'grow' }, h('h4', {}, k.title), h('p', { class: 'muted' }, `${k.proof === 'code' ? 'Verified by code word · instant' : k.proof === 'name' ? 'Visit checked · you confirm the review' : 'You approve'} · ${k.done} done${k.pending ? ` · ${k.pending} waiting` : ''}`)),
        h('span', { class: 'task-c' }, '+' + k.coins, coin(18)),
        h('button', { class: 'icon-btn deny', 'aria-label': `Delete ${k.title}`, onClick: () => delTask(k) }, icon('trash', 18))))) : emptyState({ ic: 'bolt', title: 'No tasks yet', text: 'Add your first one — e.g. “Bring a friend to a trial class”.' })));
}

async function decide(id, ok) {
  try { await rpc('udayan_o_claim_decide', { p_token: T(), p_claim_id: id, p_approve: ok }); haptic(10); toast(ok ? 'Approved — coins sent' : 'Rejected', ok ? 'win' : ''); O.att = null; await load('tasks'); O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: null }); draw(true); } catch (e) { toast(e.message, 'warn'); }
}
async function delTask(k) {
  if (!(await confirmSheet({ title: `Delete “${k.title}”?`, sub: 'Students will no longer see it. Coins already earned stay with them.', confirm: 'Delete task', danger: true }))) return;
  try { await rpc('udayan_o_task_delete', { p_token: T(), p_task_id: k.id }); toast('Task deleted'); await load('tasks'); } catch (e) { toast(e.message, 'warn'); }
}

function addTaskSheet() {
  const ig = O.settings?.instagram;
  const TPL = [
    { title: 'Share a class moment on your story', coins: 25, icon: 'camera', url: ig ? `https://instagram.com/${ig}` : '', description: 'Tag the studio in a story from class.' },
    { title: 'Bring a friend to a trial class', coins: 125, icon: 'friends', url: '', description: 'We confirm at the studio when your friend joins.' },
    { title: 'Come to our next show night', coins: 75, icon: 'star', url: '', description: 'Show your coin wallet at the door.' },
  ];
  const f = { title: h('input', { class: 'input', placeholder: 'e.g. Bring a friend to class', maxlength: 80 }), desc: h('input', { class: 'input', placeholder: 'One short line (optional)', maxlength: 200 }), url: h('input', { class: 'input', placeholder: 'https://… (optional link)', type: 'url' }), coins: h('input', { class: 'input', type: 'number', min: 1, max: 5000, value: 50 }) };
  let ic = 'spark';
  const icBtns = ['spark', 'instagram', 'star', 'camera', 'friends'].map((k) => h('button', { type: 'button', class: `ic-opt ${k === ic ? 'on' : ''}`, 'aria-label': k, onClick: () => { ic = k; icBtns.forEach((b) => b.classList.toggle('on', b.dataset.k === k)); }, dataset: { k } }, icon({ spark: 'sparkle' }[k] || k, 20)));
  const err = h('p', { class: 'form-err' });
  const save = h('button', { class: 'btn primary block lg' }, 'Add task');
  const fill = (t) => { f.title.value = t.title; f.coins.value = t.coins; f.desc.value = t.description; f.url.value = t.url; ic = t.icon; icBtns.forEach((b) => b.classList.toggle('on', b.dataset.k === ic)); };
  const close = sheet({ title: 'New task', sub: 'Pick a starter or write your own.', wide: true, body: h('div', { class: 'stack' },
    h('div', { class: 'chips scroll' }, TPL.map((t) => h('button', { type: 'button', class: 'chip btn-chip', onClick: () => fill(t) }, icon(t.icon, 14), t.title))),
    h('label', { class: 'field' }, h('span', {}, 'Task title'), f.title),
    h('div', { class: 'two' }, h('label', { class: 'field' }, h('span', {}, 'Coins'), f.coins), h('div', { class: 'field' }, h('span', {}, 'Coins quick-pick'), h('div', { class: 'chips' }, [25, 50, 125, 250].map((n) => h('button', { type: 'button', class: 'chip btn-chip', onClick: () => { f.coins.value = n; } }, '+' + n))))),
    h('label', { class: 'field' }, h('span', {}, 'Link students should open'), f.url),
    h('label', { class: 'field' }, h('span', {}, 'Short description'), f.desc),
    h('div', { class: 'field' }, h('span', {}, 'Icon'), h('div', { class: 'ic-row' }, icBtns)),
    h('p', { class: 'fine' }, 'You approve each one from “Waiting for your OK”, so coins only go to people who really did it.'),
    err, save) });
  save.onclick = async () => {
    err.textContent = ''; save.disabled = true;
    try {
      const r = await rpc('udayan_o_task_add', { p_token: T(), p_title: f.title.value, p_description: f.desc.value, p_coins: Number(f.coins.value), p_url: f.url.value, p_icon: ic });
      if (!r.ok) { err.textContent = r.message; save.disabled = false; return; }
      close(); toast('Task added — students can see it now', 'win'); await load('tasks');
    } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}

// ═════════════════════════ students ═════════════════════════
function studentsView() {
  const d = O.students;
  if (!d) return loading();
  const k = d.kpi;
  const list = [...d.students].sort((a, b) => new Date(b.joined) - new Date(a.joined)).filter((s) => (O.filter === 'all' ? s.acct !== 'blocked' : O.filter === 'blocked' ? s.acct === 'blocked' : s.acct !== 'blocked' && s.status === O.filter) && (!O.q || (s.name + s.phone).toLowerCase().includes(O.q.toLowerCase())));
  const filters = [['all', 'All', d.students.length], ['active', 'Active', d.students.filter((s) => s.status === 'active').length], ['slipping', 'Slipping', k.slipping], ['new', 'New', d.students.filter((s) => s.status === 'new').length], ['blocked', 'Cancelled', d.students.filter((s) => s.acct === 'blocked').length]];
  const search = h('input', { class: 'input search', type: 'search', placeholder: 'Search name or number', value: O.q, 'aria-label': 'Search students' });
  search.oninput = () => { O.q = search.value; const pos = search.selectionStart; draw(true); const s = $('.input.search'); s?.focus(); s?.setSelectionRange(pos, pos); };
  return h('div', { class: 'stack lg' },
    approvalsCard(),
    d.students.length === 0 && !(O.appr?.rows || []).length ? emptyState({ ic: 'users', title: 'No students yet', text: 'They appear here as they sign in. Want to see what a busy studio looks like? Load the sample data in Settings.', action: h('button', { class: 'btn ink', onClick: () => nav('settings') }, 'Open Settings') }) : null,
    h('div', { class: 'kpis' }, kpi('Students', k.students, 'users'), kpi('Active · 14 days', k.active, 'flame'), kpi('Slipping away', k.slipping, 'clock', 'not seen in 2+ weeks'), kpi('Classes this week', k.classes_week, 'check'), kpi('Coins in circulation', num(k.coins_issued - k.coins_redeemed), 'gift')),
    interestStrip(),
    newSignups(),
    demandView(),
    feedbackView(),
    h('section', {}, h('div', { class: 'row between' }, h('div', { class: 'seg-top' }, [['students', `Students · ${d.students.length}`], ['contacts', `Show-night contacts · ${O.people?.prospects_total ?? 0}`]].map(([id, label]) => h('button', { class: O.seg === id ? 'on' : '', onClick: () => { O.seg = id; draw(true); } }, label))),
      h('button', { class: 'btn ink sm', id: O.seg === 'contacts' ? 'add-contact' : 'add-student', onClick: () => (O.seg === 'contacts' ? contactForm(null) : studentForm(null)) }, icon('plus', 16), O.seg === 'contacts' ? 'Add contact' : 'Add student')),
      O.seg === 'contacts' ? contactsList() : [h('div', { class: 'row between' }, h('h3', {}, 'Everyone'), h('span', { class: 'muted' }, `${list.length} shown · newest first`)), search,
      h('div', { class: 'chips filterrow' }, filters.map(([id, label, n]) => h('button', { class: `chip btn-chip ${O.filter === id ? 'on' : ''}`, onClick: () => { O.filter = id; draw(true); } }, label, h('b', {}, n)))),
      list.length ? h('div', { class: 'card list' }, list.map(studentRow)) : h('p', { class: 'muted pad' }, 'No one matches.')]));
}

const KLAB = { art: 'Art', music: 'Music', dance: 'Dance' };
function newSignups() {
  const r = (O.people?.recent || []).filter((p) => !p.demo).slice(0, 6);
  if (!r.length) return null;
  return h('section', {}, secHead('New sign-ups', h('span', { class: 'muted' }, 'newest first')),
    h('div', { class: 'card list' }, r.map((p) => h('div', { class: 'srow' }, h('i', { class: 'av', style: { '--h': hue(p.name) } }, initials(p.name)),
      h('div', { class: 'grow newcard' }, h('b', {}, p.name, h('em', { class: 'demo-tag ok' }, 'new')), h('small', { class: 'muted' }, prettyPhone(p.phone)),
        h('small', { class: 'muted' }, `${p.classes || 'No class picked'}${p.wants ? ' · interested in ' + p.wants.split(', ').map((k) => KLAB[k] || k).join(', ') : ''} · ${ago(p.at)}`)),
      h('a', { class: 'icon-btn wa', href: `https://wa.me/91${p.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${p.name}` }, icon('whatsapp', 18))))));
}

function interestStrip() {
  const d = O.demand; if (!d || !d.kinds) return null;
  const tot = Math.max(1, d.students), top = Math.max(1, ...d.kinds.map((k) => k.interested));
  const enr = (kind) => d.classes.filter((c) => c.kind === kind).reduce((a, c) => a + c.enrolled, 0);
  return h('section', { class: 'card pad istrip' }, secHead('Enrolment interest', h('span', { class: 'muted' }, `${d.students} ${d.students === 1 ? 'student' : 'students'}`)),
    h('div', { class: 'hbars' }, d.kinds.map((k) => h('div', { class: 'hrow' }, h('span', {}, KLAB[k.kind]), h('div', { class: 'bar' }, h('i', { class: `k-${k.kind}`, style: { width: Math.max(k.interested ? 4 : 0, (k.interested / top) * 100) + '%' } })),
      h('b', {}, `${k.interested} · ${Math.round((k.interested / tot) * 100)}%`)))),
    h('p', { class: 'fine' }, d.kinds.map((k) => `${KLAB[k.kind]}: ${enr(k.kind)} enrolled in ${k.classes} ${k.classes === 1 ? 'class' : 'classes'}`).join('  ·  ')));
}

function stars(n) { return h('span', { class: 'stars', 'aria-label': `${n} of 5` }, '★'.repeat(Math.round(n)), h('i', {}, '★'.repeat(5 - Math.round(n)))); }
function feedbackView() {
  const f = O.fb; if (!f) return null;
  return h('section', { class: 'stack' }, secHead('Class feedback', h('span', { class: 'muted' }, f.count ? `${f.avg} ★ · ${f.count} ${f.count === 1 ? 'review' : 'reviews'}` : 'asked 15 min after each class')),
    f.count ? h('div', { class: 'stack' },
      h('div', { class: 'card pad' }, h('div', { class: 'hbars' }, f.classes.map((c) => h('div', { class: 'hrow' }, h('span', {}, c.name), h('div', { class: 'bar' }, h('i', { class: `k-${c.kind}`, style: { width: (c.avg / 5) * 100 + '%' } })), h('b', {}, `${c.avg} · ${c.n}`))))),
      h('div', { class: 'card list' }, f.students.map((s) => h('div', { class: 'srow fbrow' }, h('i', { class: 'av', style: { '--h': hue(s.name) } }, initials(s.name)),
        h('div', { class: 'grow' }, h('b', {}, s.name, ' ', stars(s.avg), h('small', { class: 'muted' }, ` ${s.avg} · ${s.n}`)),
          s.rows.map((r) => h('small', { class: 'muted fbline' }, `${r.class || 'Class'} · ${'★'.repeat(r.stars)}${r.comment ? ' · “' + r.comment + '”' : ''}`))),
        s.demo ? null : h('a', { class: 'icon-btn wa', href: `https://wa.me/91${s.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${s.name}` }, icon('whatsapp', 18))))))
      : h('div', { class: 'card pad' }, h('p', { class: 'muted' }, 'Students in a class get a 1–5 star popup 15 minutes after it ends. Their answers show up here, per student.')),
    f.welcome_count ? h('div', { class: 'stack' }, secHead('New-account feedback', h('span', { class: 'muted' }, `${f.welcome_avg} ★ · ${f.welcome_count} ${f.welcome_count === 1 ? 'reply' : 'replies'}`)),
      h('div', { class: 'card list' }, f.welcome.map((w) => h('div', { class: 'srow fbrow' }, h('i', { class: 'av', style: { '--h': hue(w.name) } }, initials(w.name)),
        h('div', { class: 'grow' }, h('b', {}, w.name, ' ', stars(w.stars)), h('small', { class: 'muted fbline' }, w.comment ? `“${w.comment}”` : 'No comment')),
        w.demo ? null : h('a', { class: 'icon-btn wa', href: `https://wa.me/91${w.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${w.name}` }, icon('whatsapp', 18)))))) : null);
}

function demandView() {
  const d = O.demand; if (!d) return null;
  return h('section', { class: 'stack' },
    secHead('What students want', h('button', { class: 'linkbtn', onClick: () => classSheet(null) }, icon('plus', 14), 'Add a class')),
    d.sample ? h('div', { class: 'banner warn' }, icon('clock', 18), h('div', { class: 'grow' }, h('b', {}, 'This timetable is a sample.'), h('small', {}, ' Edit, add or remove classes below so students see your real schedule.'))) : null,
    h('div', { class: 'demand-grid' }, d.kinds.map((k) => {
      const gap = k.interested > 0 && k.classes === 0;
      const cls = d.classes.filter((c) => c.kind === k.kind);
      return h('div', { class: `dcard ${gap ? 'gap' : ''}` },
        h('div', { class: 'dhead' }, h('div', { class: `ticket-ic k-${k.kind}` }, icon(KIND[k.kind] || 'brush', 18)), h('b', {}, KLAB[k.kind]), h('div', { class: 'grow' }), h('span', { class: 'dnum' }, k.interested)),
        h('p', { class: 'dsub' }, `${k.interested === 1 ? 'student' : 'students'} interested · ${k.classes} ${k.classes === 1 ? 'class' : 'classes'} · ${k.sessions_week} ${k.sessions_week === 1 ? 'session' : 'sessions'}/week`),
        gap ? h('span', { class: 'dtag' }, `${k.interested} want ${KLAB[k.kind]} — none scheduled`) : k.interested ? h('span', { class: 'dtag ok' }, 'Scheduled') : h('span', { class: 'dtag ok' }, 'No interest yet'),
        cls.map((c) => h('div', { class: 'dclass' }, h('div', {}, h('b', {}, c.name), h('br'), h('small', {}, `${fmtDays(c.days)} · ${fmtRange(c.starts, c.ends)} · ${c.enrolled} enrolled`)),
          h('button', { class: 'icon-btn', 'aria-label': `Edit ${c.name}`, onClick: () => classSheet(c) }, icon('edit', 16)))),
        gap ? h('button', { class: 'btn primary sm', onClick: () => classSheet({ name: '', kind: k.kind, days: [], starts: '17:00', ends: '18:00' }, true) }, icon('plus', 16), `Add a ${KLAB[k.kind]} class`) : null);
    })),
    d.undecided ? h('p', { class: 'fine' }, `${d.undecided} ${d.undecided === 1 ? 'student hasn’t' : 'students haven’t'} picked any class or interest yet.`) : null);
}

// ───────── add / edit / remove contacts by hand ─────────
async function ownerClasses() { if (!O.classList) O.classList = (await rpc('udayan_public_info')).classes; return O.classList; }
async function studentForm(s) {
  const classes = await ownerClasses();
  let picked = new Set(), kinds = new Set(), det = null;
  if (s) { try { det = await rpc('udayan_o_student_detail', { p_token: T(), p_student_id: s.id }); picked = new Set(det.class_ids); kinds = new Set(det.kinds); } catch (e) { toast(e.message, 'warn'); return; } }
  const nm = h('input', { class: 'input', value: s ? s.name : '', maxlength: 60, placeholder: 'Full name', 'aria-label': 'Name' });
  const ph = h('input', { class: 'input', value: s ? s.phone : '', inputmode: 'numeric', maxlength: 14, placeholder: '10-digit mobile number', 'aria-label': 'Mobile number' });
  const toggle = (set, id, b) => { set.has(id) ? set.delete(id) : set.add(id); b.classList.toggle('on'); b.setAttribute('aria-pressed', set.has(id)); };
  const chips = h('div', { class: 'chips' }, classes.map((c) => { const b = h('button', { type: 'button', class: `chip btn-chip ${picked.has(c.id) ? 'on' : ''}`, 'aria-pressed': picked.has(c.id), onClick: () => toggle(picked, c.id, b) }, c.name); return b; }));
  const kindChips = h('div', { class: 'chips' }, [['art', 'Art'], ['music', 'Music'], ['dance', 'Dance']].map(([k, l]) => { const b = h('button', { type: 'button', class: `chip btn-chip ${kinds.has(k) ? 'on' : ''}`, 'aria-pressed': kinds.has(k), onClick: () => toggle(kinds, k, b) }, l); return b; }));
  const rc = h('input', { class: 'input', placeholder: 'Friend’s code (optional), e.g. UDK7M2P', maxlength: 10, 'aria-label': 'Friend’s referral code' });
  const REF = { waiting: 'waiting for first class', paid: `paid ${det?.referral_coins ?? ''} coins`, over_limit: 'over the limit, not paid', removed: 'cancelled' };
  let refBox = null;
  if (det && det.referrer && det.referral_state) {
    refBox = h('div', { class: 'ref-line' }, icon('friends', 16), h('span', { class: 'grow' }, `Referred by ${det.referrer} · ${REF[det.referral_state] || ''}`),
      det.referral_state === 'paid' || det.referral_state === 'removed' ? null : h('button', { type: 'button', class: 'linkbtn', onClick: async () => { const r = await rpc('udayan_o_referral_remove', { p_token: T(), p_student_id: s.id }); if (!r.ok) { toast(r.message, 'warn'); return; } toast('Referral removed'); refBox.remove(); } }, 'Remove'));
  }
  const showCode = !det || !det.referrer || det.referral_state === 'removed';
  const err = h('p', { class: 'form-err' }); const save = h('button', { class: 'btn primary block lg' }, s ? 'Save changes' : 'Add student');
  const coinsRow = det ? h('div', { class: 'ref-line' }, icon('star', 16), h('span', { class: 'grow' }, `${det.balance} coins`), h('button', { type: 'button', class: 'btn ghost sm', onClick: () => coinsForm(s, det.balance) }, 'Give / take coins')) : null;
  const close = sheet({ title: s ? `Edit ${s.name}` : 'Add a student', sub: s ? 'Change anything: name, number, batches, interests.' : 'They are added as an approved student, ready to sign in with this number.', wide: true,
    body: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Name'), nm), h('label', { class: 'field' }, h('span', {}, 'Mobile number'), ph),
      h('div', {}, h('span', { class: 'eyebrow' }, 'Batches'), chips), h('div', {}, h('span', { class: 'eyebrow' }, 'Interests'), kindChips),
      refBox, showCode ? h('label', { class: 'field' }, h('span', {}, 'Referred by a friend?'), rc) : null, coinsRow, err, save) });
  save.onclick = async () => {
    err.textContent = ''; save.disabled = true;
    try { const r = await rpc('udayan_o_student_save', { p_token: T(), p_id: s ? s.id : null, p_name: nm.value, p_phone: ph.value, p_class_ids: [...picked], p_kinds: [...kinds], p_ref_code: rc.value || null });
      if (!r.ok) { err.textContent = r.message; save.disabled = false; return; }
      close(); toast(s ? 'Student updated' : 'Student added', 'win'); await load('students'); } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}
function coinsForm(s, balance) {
  let sign = 1;
  const amt = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: 1, placeholder: 'Coins', 'aria-label': 'Number of coins' });
  const why = h('input', { class: 'input', maxlength: 60, placeholder: 'Reason (e.g. Birthday gift, correction)', 'aria-label': 'Reason' });
  const give = h('button', { type: 'button', class: 'chip btn-chip on' }, 'Give'), take = h('button', { type: 'button', class: 'chip btn-chip' }, 'Take');
  give.onclick = () => { sign = 1; give.classList.add('on'); take.classList.remove('on'); }; take.onclick = () => { sign = -1; take.classList.add('on'); give.classList.remove('on'); };
  const err = h('p', { class: 'form-err' }); const save = h('button', { class: 'btn primary block lg' }, 'Save');
  const close = sheet({ title: `Coins · ${s.name}`, sub: `Current balance ${balance} coins. It shows in their history with your reason.`,
    body: h('div', { class: 'stack' }, h('div', { class: 'chips' }, give, take), h('label', { class: 'field' }, h('span', {}, 'Coins'), amt), h('label', { class: 'field' }, h('span', {}, 'Reason'), why), err, save) });
  save.onclick = async () => {
    err.textContent = ''; const n = Math.floor(Number(amt.value));
    if (!n || n < 1) { err.textContent = 'Enter a number of coins.'; return; }
    save.disabled = true;
    try { const r = await rpc('udayan_o_coins_adjust', { p_token: T(), p_student_id: s.id, p_amount: sign * n, p_reason: why.value });
      if (!r.ok) { err.textContent = r.message; save.disabled = false; return; }
      close(); toast(`${sign > 0 ? 'Gave' : 'Took'} ${n} coins · now ${r.balance}`, 'win'); await load('students'); } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}
async function deleteStudent(s) {
  if (!(await confirmSheet({ title: `Delete ${s.name}?`, sub: 'This removes them for good: their classes, coins and history are deleted. To keep their history, use “Cancel membership” instead.', confirm: 'Delete', danger: true }))) return;
  try { const r = await rpc('udayan_o_student_delete', { p_token: T(), p_student_id: s.id }); if (!r.ok) { toast(r.message, 'warn'); return; } toast('Student deleted'); await load('students'); } catch (e) { toast(e.message, 'warn'); }
}
function contactForm(p) {
  const nm = h('input', { class: 'input', value: p ? p.name : '', maxlength: 60, placeholder: 'Full name', 'aria-label': 'Name' });
  const ph = h('input', { class: 'input', value: p ? p.phone : '', inputmode: 'numeric', maxlength: 14, placeholder: '10-digit mobile number', 'aria-label': 'Mobile number' });
  const err = h('p', { class: 'form-err' }); const save = h('button', { class: 'btn primary block lg' }, p ? 'Save changes' : 'Add contact');
  const close = sheet({ title: p ? `Edit ${p.name}` : 'Add a contact', sub: 'Show-night contacts are people who are not students yet.',
    body: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Name'), nm), h('label', { class: 'field' }, h('span', {}, 'Mobile number'), ph), err, save) });
  save.onclick = async () => {
    err.textContent = ''; save.disabled = true;
    try { const r = await rpc('udayan_o_lead_save', { p_token: T(), p_old_phone: p ? p.phone : null, p_name: nm.value, p_phone: ph.value });
      if (!r.ok) { err.textContent = r.message; save.disabled = false; return; }
      close(); toast(p ? 'Contact updated' : 'Contact added', 'win'); await load('students'); await load('crowd'); } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}
async function deleteContact(p) {
  if (!(await confirmSheet({ title: `Remove ${p.name}?`, sub: 'They are deleted from your contacts, along with their show-night entries. This cannot be undone.', confirm: 'Remove', danger: true }))) return;
  try { const r = await rpc('udayan_o_lead_delete', { p_token: T(), p_phone: p.phone }); if (!r.ok) { toast(r.message, 'warn'); return; } toast('Contact removed'); await load('students'); await load('crowd'); } catch (e) { toast(e.message, 'warn'); }
}
const editBtns = (edit, del, label) => [
  h('button', { class: 'icon-btn', 'aria-label': `Edit ${label}`, title: 'Edit', onClick: edit }, icon('edit', 18)),
  h('button', { class: 'icon-btn deny', 'aria-label': `Delete ${label}`, title: 'Delete', onClick: del }, icon('trash', 18))];

function contactsList() {
  const rows = O.people?.prospects || [];
  return rows.length ? h('div', { class: 'card list' }, rows.map((p) => h('div', { class: 'srow' }, h('i', { class: 'av', style: { '--h': hue(p.name) } }, initials(p.name)),
    h('div', { class: 'grow' }, h('b', {}, p.name, h('em', { class: 'demo-tag' }, p.demo ? 'sample' : 'show night')), h('small', { class: 'muted' }, p.demo ? '+91 ••••• •••••' : prettyPhone(p.phone)),
      h('small', { class: 'muted' }, `${p.artist ? 'via ' + p.artist : 'walk-in link'}${p.result ? ' · ' + p.result : ''} · ${ago(p.at)}`)),
    p.demo ? null : h('div', { class: 'srow-act' }, h('a', { class: 'icon-btn wa', href: `https://wa.me/91${p.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${p.name}` }, icon('whatsapp', 18)), editBtns(() => contactForm(p), () => deleteContact(p), p.name)))))
    : h('p', { class: 'muted pad' }, 'No show-night contacts yet. People who scan a QR and leave their number appear here until they become students.');
}

function studentRow(s) {
  const last = s.last_day ? ago(s.last_day + 'T12:00:00') : 'never';
  const blocked = s.acct === 'blocked';
  return h('div', { class: `srow ${blocked ? 'is-blocked' : ''}` }, h('i', { class: 'av', style: { '--h': hue(s.name) } }, initials(s.name)),
    h('div', { class: 'grow' }, h('b', {}, s.name, s.demo ? h('em', { class: 'demo-tag' }, 'sample') : null), h('small', { class: 'muted' }, `${s.classes || 'No classes picked'}`), h('small', { class: 'muted' }, `Last class ${last} · ${s.total} total`)),
    h('div', { class: 'srow-r' }, blocked ? h('span', { class: 'status ended' }, 'cancelled') : h('span', { class: `status ${s.status === 'active' ? 'done' : s.status === 'slipping' ? 'ended' : 'wait'}` }, s.status), h('span', { class: 'cost' }, coin(14), num(s.balance))),
    h('div', { class: 'srow-act' }, s.demo ? null : h('a', { class: 'icon-btn wa', href: `https://wa.me/91${s.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${s.name}` }, icon('whatsapp', 18)),
    s.demo ? null : editBtns(() => studentForm(s), () => deleteStudent(s), s.name),
    h('button', { class: `icon-btn ${blocked ? 'ok' : 'deny'}`, 'aria-label': blocked ? `Reinstate ${s.name}` : `Cancel membership of ${s.name}`, title: blocked ? 'Reinstate membership' : 'Cancel membership', onClick: () => blockStudent(s, !blocked) }, icon(blocked ? 'check' : 'x', 18))));
}

async function blockStudent(s, block) {
  const ok = await confirmSheet(block
    ? { title: `Cancel ${s.name}’s membership?`, sub: 'Their account is blocked: they can’t sign in or earn. Nothing is deleted — their coins and history stay, and you can reinstate them any time.', confirm: 'Cancel membership', danger: true }
    : { title: `Reinstate ${s.name}?`, sub: 'They can sign in again with their number, with their coins and history as they were.', confirm: 'Reinstate' });
  if (!ok) return;
  try { const r = await rpc('udayan_o_student_block', { p_token: T(), p_student_id: s.id, p_block: block }); if (!r.ok) { toast(r.message, 'warn'); return; } toast(block ? 'Membership cancelled' : 'Reinstated', block ? '' : 'win'); await load('students'); } catch (e) { toast(e.message, 'warn'); }
}

const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'there';
function approvalsCard() {
  const rows = O.appr?.rows || [];
  if (!rows.length) return null;
  const decideNew = async (x, ok) => {
    try {
      const r = await rpc('udayan_o_student_decide', { p_token: T(), p_student_id: x.id, p_approve: ok });
      if (!r.ok) { toast(r.message, 'warn'); } else { haptic(10); toast(ok ? `${x.name} approved` : `${x.name} declined`, ok ? 'win' : ''); }
      O.att = null; await load('students'); O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: null }); draw(true);
    } catch (e) { toast(e.message, 'warn'); }
  };
  return h('section', { class: 'card pad stack appr-card', id: 'approvals' }, secHead('New people waiting for your OK', h('span', { class: 'status wait' }, rows.length)),
    h('p', { class: 'muted' }, 'First-time numbers are held until you approve — a one-time step. They see “request sent” and get in as soon as you approve.'),
    h('div', { class: 'stack sm' }, rows.map((x) => h('div', { class: `srow appr-row ${x.referrer ? 'has-ref' : ''}` }, h('i', { class: 'av', style: { '--h': hue(x.name) } }, initials(x.name)),
      h('div', { class: 'grow' }, h('b', {}, x.name, x.demo ? h('em', { class: 'demo-tag' }, 'sample') : null), x.referrer ? h('div', { class: 'ref-badge' }, icon('friends', 16), `Referred by ${x.referrer}`) : null, h('small', { class: 'muted' }, `${x.demo ? '•••••' : prettyPhone(x.phone)} · ${ago(x.at)}`), h('small', { class: 'muted' }, x.classes ? `Classes: ${x.classes}` : (x.wants ? `Interested in: ${x.wants}` : 'No class picked'))),
      h('button', { class: 'icon-btn deny', 'aria-label': `Decline ${x.name}`, onClick: () => decideNew(x, false) }, icon('x', 18)),
      h('button', { class: 'icon-btn ok', 'aria-label': `Approve ${x.name}`, onClick: () => decideNew(x, true) }, icon('check', 18))))));
}

// ═════════════════════════ crowd ═════════════════════════
function crowdView() {
  const c = O.crowd;
  if (!c) return loading();
  const t = c.totals;
  const shows = c.shows;
  return h('div', { class: 'stack lg' },
    h('div', { class: 'head-row' }, h('p', { class: 'muted' }, 'Every musician gets their own QR. Their crowd plays the game and leaves a name + number.'), h('div', { class: 'row gap' }, h('button', { class: 'btn ghost', onClick: () => qrSheet({ name: 'Udayan Art & Music Avenue', code: '' }, { title: 'The Udayan game' }) }, icon('qr', 18), 'Studio game QR'), h('button', { class: 'btn primary', onClick: newShowSheet }, icon('plus', 18), 'New show night'))),
    h('div', { class: 'kpis four' }, kpi('Contacts captured', t.contacts, 'users'), kpi('Show entries', t.entries, 'mic'), kpi('Already students', t.students_matched, 'check'), kpi('With consent', t.consented, 'lock')),
    eventFeedback(),
    h('div', { class: 'crowd-grid' },
    h('div', { class: 'stack lg' }, shows.length ? shows.map(showCard) : emptyState({ ic: 'mic', title: 'No show nights yet', text: 'Create one, add the musicians, print their QR codes — done.' })),
    h('section', { class: 'contacts-col' }, secHead(O.leadScope === 'event' ? 'Event guests' : 'All contacts', h('button', { class: 'linkbtn', onClick: downloadLeads }, icon('share', 14), ' Download CSV')),
      h('div', { class: 'chips' }, [['event', 'Event guests (not students)'], ['all', 'Everyone']].map(([k, lab]) => h('button', { class: `chip btn-chip ${O.leadScope === k ? 'on' : ''}`, onClick: async () => { O.leadScope = k; O.leads = await rpc('udayan_o_leads', { p_token: T(), p_q: O.leadQ || null, p_limit: 40, p_offset: 0, p_scope: O.leadScope }); O.leadOffset = 0; draw(true); } }, lab))),
      (() => { const q = h('input', { class: 'input search', type: 'search', placeholder: 'Search name or number', value: O.leadQ, 'aria-label': 'Search contacts' }); q.onchange = async () => { O.leadQ = q.value; O.leads = await rpc('udayan_o_leads', { p_token: T(), p_q: O.leadQ || null, p_limit: 40, p_offset: 0, p_scope: O.leadScope }); O.leadOffset = 0; draw(true); }; return q; })(),
      O.leads?.rows.length ? h('div', { class: 'card list' }, O.leads.rows.map(leadRow)) : h('p', { class: 'muted pad' }, 'No contacts yet.'),
      O.leads && O.leads.rows.length < O.leads.total ? h('button', { class: 'btn ghost block', onClick: async () => { O.leadOffset += 40; const more = await rpc('udayan_o_leads', { p_token: T(), p_q: O.leadQ || null, p_limit: 40, p_offset: O.leadOffset, p_scope: O.leadScope }); O.leads.rows.push(...more.rows); draw(true); } }, `Show more (${O.leads.total - O.leads.rows.length} left)`) : null)));
}

function eventFeedback() {
  const e = O.efb; if (!e) return null;
  const msg = (r) => `Hi ${r.name.split(' ')[0]}! Thanks for coming to ${r.show}${r.artist ? ' (' + r.artist + ')' : ''} at Udayan. Could you rate your evening? It takes 10 seconds: ${location.origin}/#/feedback/${r.code}`;
  const days = [['Today', 0], ['Yesterday', 1], ['2 days ago', 2]];
  const todo = e.rows.filter((r) => !r.done && !r.demo);
  return h('section', { class: 'card pad stack' }, secHead('Event feedback', h('span', { class: 'muted' }, 'sent on WhatsApp')),
    h('div', { class: 'chips' }, days.map(([l, n]) => h('button', { class: `chip btn-chip ${O.efbDay === n ? 'on' : ''}`, onClick: async () => { O.efbDay = n; O.efb = await rpc('udayan_o_event_feedback', { p_token: T(), p_days_ago: n }); draw(true); } }, l))),
    e.rows.length ? h('div', { class: 'list flat' }, e.rows.map((r) => h('div', { class: 'srow' }, h('i', { class: 'av', style: { '--h': hue(r.name) } }, initials(r.name)),
      h('div', { class: 'grow' }, h('b', {}, r.name, r.done ? h('em', { class: 'demo-tag ok' }, `${r.stars}★ replied`) : null), h('small', { class: 'muted' }, `${r.show}${r.artist ? ' · ' + r.artist : ''} · ${r.demo ? '+91 ••••• •••••' : prettyPhone(r.phone)}`)),
      r.demo || r.done ? null : h('a', { class: 'btn ink sm', href: `https://wa.me/91${r.phone}?text=${encodeURIComponent(msg(r))}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'Ask')))) : h('p', { class: 'muted' }, `No event check-ins ${days.find((d) => d[1] === O.efbDay)[0].toLowerCase()}.`),
    todo.length ? h('p', { class: 'fine' }, `${todo.length} waiting for a feedback message — tap Ask to open WhatsApp with the message and link ready.`) : null);
}


// pre-filled WhatsApp message: event name + the studio's Google review link
const waFeedback = (x, r) => {
  const msg = `Hi ${firstName(x.name)}! Thank you for coming to "${r.show.title}" at Udayan Art Gallery. We'd love your quick feedback — please take a minute to leave us a Google review: ${r.google_review || ''}`.trim();
  return `https://wa.me/91${x.phone}?text=${encodeURIComponent(msg)}`;
};
const istTime = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
async function showAttendance(s) {
  const body = h('div', { class: 'stack' }, h('div', { class: 'skel tall' }), h('div', { class: 'skel' }));
  sheet({ title: s.title, sub: 'Event attendance — everyone who entered their name and number', body, wide: true });
  try {
    const r = await rpc('udayan_o_show_attendance', { p_token: T(), p_show_id: s.id });
    if (!r.ok) { mount(body, h('p', { class: 'muted' }, r.message)); return; }
    const list = h('div', { class: 'card list att-list' });
    const paint = (q = '') => {
      const k = q.trim().toLowerCase();
      const rows = r.rows.map((x, i) => ({ ...x, n: i + 1 })).filter((x) => !k || x.name.toLowerCase().includes(k) || x.phone.includes(k));
      list.replaceChildren(...(rows.length ? rows.map((x) => h('div', { class: 'srow' }, h('span', { class: 'att-n' }, String(x.n)), h('i', { class: 'av', style: { '--h': hue(x.name) } }, initials(x.name)),
        h('div', { class: 'grow' }, h('b', {}, x.name, x.student ? h('em', { class: 'demo-tag ok' }, 'student') : null), h('small', { class: 'muted' }, `${x.demo ? '+91 ••••• •••••' : prettyPhone(x.phone)} · ${istTime(x.at)}${x.artist ? ' · ' + x.artist : ''}${x.result ? ' · played' : ''}`)),
        x.demo ? null : h('a', { class: 'btn wa-btn sm', href: waFeedback(x, r), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Send ${x.name} a feedback message on WhatsApp` }, icon('whatsapp', 16), 'Ask review'))) : [h('p', { class: 'muted pad' }, r.rows.length ? 'No match.' : 'Nobody has checked in for this event yet.')]));
    };
    const search = h('input', { class: 'input search', type: 'search', placeholder: 'Search name or number', 'aria-label': 'Search attendees' });
    search.oninput = () => paint(search.value);
    paint();
    mount(body, h('div', { class: 'stack' },
      h('div', { class: 'kpis four' }, kpi('Checked in', r.total, 'users'), kpi('Played the game', r.played, 'game'), kpi('Already students', r.students, 'check'), kpi('New people', r.total - r.students, 'user')),
      r.by_artist.length > 1 ? h('div', { class: 'chips' }, r.by_artist.map((a) => h('span', { class: 'chip' }, `${a.name} · ${a.count}`))) : null,
      r.google_review ? null : h('p', { class: 'fine warn' }, 'Add your Google review link in Settings so the message can include it.'),
      h('div', { class: 'row gap' }, search, h('button', { class: 'btn ghost', onClick: () => { csvDownload([['#', 'Name', 'Phone', 'Checked in (IST)', 'Musician', 'Played game', 'Already a student'], ...r.rows.map((x, i) => [i + 1, x.name, x.phone, new Date(x.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), x.artist || '', x.result ? 'yes' : 'no', x.student ? 'yes' : 'no'])], `udayan-attendance-${r.show.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`); toast(`${r.rows.length} rows downloaded`, 'win'); } }, icon('share', 16), 'CSV')),
      list));
  } catch (e) { mount(body, h('p', { class: 'muted' }, e.message)); }
}

function showCard(s) {
  const max = Math.max(1, ...s.artists.map((a) => a.count));
  return h('section', { class: 'card pad show-card' },
    h('div', { class: 'row between' }, h('div', {}, h('h3', {}, s.title, s.demo ? h('em', { class: 'demo-tag' }, 'sample') : null), h('p', { class: 'muted' }, `${s.date ? fmtDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' }) : 'No date'} · ${s.kind === 'art' ? 'Art show' : 'Music night'} · ${s.total} checked in`)),
      h('div', { class: 'row gap' }, h('button', { class: 'icon-btn', 'aria-label': 'Add musician', onClick: () => addArtistSheet(s) }, icon('plus', 18)), h('button', { class: 'icon-btn deny', 'aria-label': 'Delete show night', onClick: () => delShow(s) }, icon('trash', 18)))),
    h('button', { class: 'btn ink block att-btn', onClick: () => showAttendance(s) }, icon('users', 18), `Attendance · ${s.total} checked in`, icon('arrow', 16)),
    h('div', { class: 'leader' }, s.artists.map((a, i) => h('div', { class: `lrow ${i === 0 && a.count ? 'first' : ''}` },
      h('span', { class: 'rank' }, i === 0 && a.count ? icon('trophy', 16) : i + 1),
      h('div', { class: 'grow' }, h('div', { class: 'row between' }, h('b', {}, a.name), h('span', { class: 'lcount' }, h('b', {}, a.count), ' contacts')),
        h('div', { class: 'bar' }, h('i', { style: { width: Math.max(a.count ? 4 : 0, (a.count / max) * 100) + '%' } })),
        h('small', { class: 'muted' }, `${a.new_count} new · ${a.students} already students${a.style ? ' · ' + a.style : ''}`)),
      h('button', { class: 'icon-btn', 'aria-label': `QR code for ${a.name}`, onClick: () => qrSheet(a, s) }, icon('qr', 18))))));
}

function leadRow(l) {
  return h('div', { class: 'srow' }, h('i', { class: 'av', style: { '--h': hue(l.name) } }, initials(l.name)),
    h('div', { class: 'grow' }, h('b', {}, l.name, l.student ? h('em', { class: 'demo-tag ok' }, 'student') : null, l.demo ? h('em', { class: 'demo-tag' }, 'sample') : null), h('small', { class: 'muted' }, l.demo ? '+91 ••••• •••••' : prettyPhone(l.phone)), h('small', { class: 'muted' }, `${l.artist ? 'via ' + l.artist : 'walk-in link'}${l.result ? ' · ' + l.result : ''} · ${ago(l.at)}`)),
    l.demo ? null : h('div', { class: 'srow-act' }, h('a', { class: 'icon-btn wa', href: `https://wa.me/91${l.phone}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `WhatsApp ${l.name}` }, icon('whatsapp', 18)), editBtns(() => contactForm(l), () => deleteContact(l), l.name)));
}

const showUrl = (code) => `${location.origin}/#/show${code ? '/' + code : ''}`;

function qrSvg(url, cell = 6) { const q = qrcode(0, 'M'); q.addData(url); q.make(); return { q, svg: q.createSvgTag({ cellSize: cell, margin: 0, scalable: true }) }; }

function qrSheet(a, s) {
  const url = showUrl(a.code);
  const { svg } = qrSvg(url);
  const body = h('div', { class: 'stack center' },
    h('div', { class: 'qr-poster' }, h('img', { src: '/assets/logo.png', alt: '', class: 'qr-logo' }), h('p', { class: 'eyebrow' }, s.title), h('h4', { class: 'display sm' }, a.name), h('div', { class: 'qr', html: svg }), h('p', { class: 'qr-cta' }, 'Scan · play · ', h('em', {}, 'find the artist within you')), h('small', { class: 'muted' }, 'Early access to the next show')),
    h('code', { class: 'urlbox' }, url),
    h('div', { class: 'row gap' }, h('button', { class: 'btn ghost grow', onClick: () => copyText(url, 'Link copied') }, icon('copy', 18), 'Copy link'), h('button', { class: 'btn primary grow', onClick: () => downloadPoster(a, s, url) }, icon('download', 18), 'Save poster')),
    h('a', { class: 'btn ghost block', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Preview the page', icon('arrow', 16)));
  sheet({ title: a.code ? `${a.name}’s QR` : 'Studio game QR', sub: a.code ? 'Print it, put it on stage, or send the link to the musician.' : 'One QR for the studio wall, the desk or Instagram — anyone who scans can play.', body });
}

async function downloadPoster(a, s, url) {
  try { await document.fonts.load('600 64px Fraunces'); } catch { /* ignore */ }
  const W = 1080, H = 1440, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#FBF6EC'); g.addColorStop(1, '#F1E7D3'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const bar = x.createLinearGradient(0, 0, W, 0); bar.addColorStop(0, '#FFB52E'); bar.addColorStop(.5, '#F7791E'); bar.addColorStop(1, '#E5382E'); x.fillStyle = bar; x.fillRect(0, 0, W, 22);
  const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/assets/logo.png'; });
  if (img) { const w = 520, hh = (img.height / img.width) * w; x.drawImage(img, (W - w) / 2, 70, w, hh); }
  x.textAlign = 'center'; x.fillStyle = '#8B7E6F'; x.font = '600 34px "DM Sans", sans-serif'; x.fillText(s.title.toUpperCase(), W / 2, 290);
  x.fillStyle = '#17120E'; x.font = '600 96px Fraunces, Georgia, serif'; x.fillText(a.name, W / 2, 400, W - 120);
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), size = 640, cs = size / n, ox = (W - size) / 2, oy = 470;
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(ox - 40, oy - 40, size + 80, size + 80, 40); x.fill();
  x.fillStyle = '#17120E'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect(ox + c * cs, oy + r * cs, Math.ceil(cs), Math.ceil(cs));
  x.fillStyle = '#17120E'; x.font = '600 64px Fraunces, Georgia, serif'; x.fillText('Find the artist within you', W / 2, 1250);
  x.fillStyle = '#4B4136'; x.font = '500 38px "DM Sans", sans-serif'; x.fillText('Scan · play · unlock early access to the next show', W / 2, 1320);
  x.fillStyle = '#8B7E6F'; x.font = '500 30px "DM Sans", sans-serif'; x.fillText('Udayan Art & Music Avenue · Solus, Hiranandani Estate, Thane', W / 2, 1392);
  cv.toBlob((b) => { const a2 = document.createElement('a'); a2.href = URL.createObjectURL(b); a2.download = `udayan-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`; a2.click(); setTimeout(() => URL.revokeObjectURL(a2.href), 4000); toast('Poster downloaded'); });
}

function newShowSheet() {
  const title = h('input', { class: 'input', placeholder: 'e.g. Saturday Sunset Sessions', maxlength: 80 });
  const date = h('input', { class: 'input', type: 'date' });
  const names = [h('input', { class: 'input', placeholder: 'Musician 1', maxlength: 60 }), h('input', { class: 'input', placeholder: 'Musician 2', maxlength: 60 })];
  const list = h('div', { class: 'stack sm' }, names);
  let kind = 'music';
  const kb = ['music', 'art'].map((k) => h('button', { type: 'button', class: `seg ${k === kind ? 'on' : ''}`, onClick: () => { kind = k; kb.forEach((b, i) => b.classList.toggle('on', ['music', 'art'][i] === k)); } }, k === 'music' ? 'Music night' : 'Art show'));
  const err = h('p', { class: 'form-err' });
  const save = h('button', { class: 'btn primary block lg' }, 'Create & get QR codes');
  const close = sheet({ title: 'New show night', sub: 'Each musician or artist gets their own QR, so you can see who brought the crowd.', wide: true, body: h('div', { class: 'stack' },
    h('label', { class: 'field' }, h('span', {}, 'Name of the night'), title), h('label', { class: 'field' }, h('span', {}, 'Date'), date),
    h('div', { class: 'field' }, h('span', {}, 'Type'), h('div', { class: 'segs' }, kb)),
    h('div', { class: 'field' }, h('span', {}, 'Musicians / artists'), list, h('button', { type: 'button', class: 'linkbtn', onClick: () => { const i = h('input', { class: 'input', placeholder: `Musician ${names.length + 1}`, maxlength: 60 }); names.push(i); list.append(i); i.focus(); } }, icon('plus', 14), 'Add another')),
    err, save) });
  save.onclick = async () => {
    err.textContent = ''; save.disabled = true;
    try {
      const r = await rpc('udayan_o_show_create', { p_token: T(), p_title: title.value, p_date: date.value || null, p_kind: kind, p_artists: names.map((n) => n.value).filter((v) => v.trim()) });
      if (!r.ok) { err.textContent = r.message; save.disabled = false; return; }
      close(); toast('Show night created', 'win'); await load('crowd');
    } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}

function addArtistSheet(s) {
  const n = h('input', { class: 'input', placeholder: 'Musician name', maxlength: 60 });
  const save = h('button', { class: 'btn primary block lg' }, 'Add & get QR');
  const close = sheet({ title: 'Add a musician', sub: s.title, body: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Name'), n), save) });
  save.onclick = async () => { save.disabled = true; try { const r = await rpc('udayan_o_artist_add', { p_token: T(), p_show_id: s.id, p_name: n.value }); if (!r.ok) { toast(r.message, 'warn'); save.disabled = false; return; } close(); await load('crowd'); toast('Added'); } catch (e) { toast(e.message, 'warn'); save.disabled = false; } };
}
async function delShow(s) {
  if (!(await confirmSheet({ title: `Delete “${s.title}”?`, sub: 'The QR codes stop counting for this night. Contacts already captured are kept.', confirm: 'Delete', danger: true }))) return;
  try { await rpc('udayan_o_show_delete', { p_token: T(), p_show_id: s.id }); toast('Deleted'); await load('crowd'); } catch (e) { toast(e.message, 'warn'); }
}

// ═════════════════════════ vouchers ═════════════════════════
function vouchersView() {
  const v = O.vouchers;
  if (!v) return loading();
  const pending = v.vouchers.filter((x) => x.status === 'pending'), given = v.vouchers.filter((x) => x.status === 'given');
  const L = O.loy, lpend = (L?.claims || []).filter((x) => x.status === 'pending'), lgiven = (L?.claims || []).filter((x) => x.status === 'given');
  const KN = { art: 'Art', music: 'Music', dance: 'Dance' };
  const giveL = async (x) => { try { await rpc('udayan_o_loyalty_give', { p_token: T(), p_id: x.id }); toast('Marked as given', 'win'); O.att = null; await load('rewards'); O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: null }); draw(true); } catch (e) { toast(e.message, 'warn'); } };
  return h('div', { class: 'stack lg' },
    lpend.length ? h('section', {}, secHead('Loyalty rewards to hand over', h('span', { class: 'status wait' }, lpend.length)),
      h('div', { class: 'stack sm' }, lpend.map((x) => h('div', { class: 'card pad voucher-o' }, h('div', { class: 'vcode' }, x.code), h('div', { class: 'grow' }, h('b', {}, x.title), h('small', { class: 'muted' }, `${KN[x.kind] || x.kind} · ${x.months} months perfect attendance · ${x.student} · ${x.demo ? '•••••' : prettyPhone(x.phone)}`)),
        h('button', { class: 'btn primary sm', onClick: () => giveL(x) }, 'Mark given'))))) : null,
    h('section', {}, secHead('To hand over', h('span', { class: 'status wait' }, pending.length)),
      pending.length ? h('div', { class: 'stack sm' }, pending.map((x) => h('div', { class: 'card pad voucher-o' }, h('div', { class: 'vcode' }, x.code), h('div', { class: 'grow' }, h('b', {}, x.reward), h('small', { class: 'muted' }, `${x.student} · ${x.demo ? '•••••' : prettyPhone(x.phone)} · ${ago(x.at)}`)),
        h('button', { class: 'btn primary sm', onClick: async () => { try { await rpc('udayan_o_voucher_give', { p_token: T(), p_id: x.id }); toast('Marked as given', 'win'); O.att = null; await load('rewards'); O.att = await rpc('udayan_o_attendance', { p_token: T(), p_day: null }); draw(true); } catch (e) { toast(e.message, 'warn'); } } }, 'Mark given')))) :
        emptyState({ ic: 'gift', title: 'Nothing waiting', text: 'When a student claims a 6-month or 1-year loyalty reward, their code shows up here. Check the code, hand over the reward, tap “Mark given”.' })),
    L ? loyaltyEditor(L, KN) : null,
    lgiven.length ? h('section', {}, secHead('Loyalty rewards handed over'), h('div', { class: 'card list' }, lgiven.slice(0, 20).map((x) => h('div', { class: 'srow' }, h('div', { class: 'ri-ic r-redeem' }, icon('check', 16)), h('div', { class: 'grow' }, h('b', {}, x.title), h('small', { class: 'muted' }, `${x.student} · ${x.code}`)))))) : null,
    given.length ? h('section', {}, secHead('Handed over'), h('div', { class: 'card list' }, given.slice(0, 30).map((x) => h('div', { class: 'srow' }, h('div', { class: 'ri-ic r-redeem' }, icon('check', 16)), h('div', { class: 'grow' }, h('b', {}, x.reward), h('small', { class: 'muted' }, `${x.student} · ${x.code}`)), h('small', { class: 'muted' }, ago(x.given_at || x.at)))))) : null);
}

function loyaltyEditor(L, KN) {
  const edit = (x) => {
    const ti = h('input', { class: 'input', value: x.title, maxlength: 100, 'aria-label': 'Reward title' });
    const de = h('input', { class: 'input', value: x.description || '', maxlength: 240, placeholder: 'One short line (optional)', 'aria-label': 'Reward details' });
    const err = h('p', { class: 'form-err' }); const save = h('button', { class: 'btn primary block lg' }, 'Save reward');
    const close = sheet({ title: `${KN[x.kind]} · ${x.months === 12 ? '1 year' : '6 months'}`, sub: 'What a student gets for attending every class, month after month. You hand it over yourself.', body: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Reward'), ti), h('label', { class: 'field' }, h('span', {}, 'Details'), de), err, save) });
    save.onclick = async () => { err.textContent = ''; save.disabled = true; try { const r = await rpc('udayan_o_loyalty_reward_save', { p_token: T(), p_id: x.id, p_title: ti.value, p_description: de.value }); if (!r.ok) { err.textContent = r.message; save.disabled = false; return; } close(); toast('Reward updated', 'win'); await load('rewards'); } catch (e) { err.textContent = e.message; save.disabled = false; } };
  };
  return h('section', { class: 'card pad stack loy-edit' }, secHead('Loyalty rewards'),
    h('p', { class: 'muted' }, 'Students who attend every class of a kind for 6 or 12 months in a row (excused days don’t count against them) can claim these. Tap to change.'),
    ['art', 'music', 'dance'].map((k) => h('div', { class: 'stack sm' }, h('h4', {}, KN[k]), L.rewards.filter((x) => x.kind === k).map((x) => h('button', { class: 'srow loy-row', onClick: () => edit(x) }, h('span', { class: 'status wait' }, x.months === 12 ? '1 year' : '6 months'), h('div', { class: 'grow' }, h('b', {}, x.title), x.description ? h('small', { class: 'muted' }, x.description) : null), icon('edit', 16))))));
}

// ═════════════════════════ settings ═════════════════════════
function frontDeskCard() {
  const a = O.admin; if (!a) return null;
  const pin = h('input', { class: 'input', type: 'password', inputmode: 'numeric', placeholder: a.set ? 'New desk PIN (4–8 digits)' : 'Desk PIN (4–8 digits)', maxlength: 8, autocomplete: 'new-password' });
  const save = h('button', { class: 'btn ink' }, a.set ? 'Change desk PIN' : 'Turn on front desk');
  save.onclick = async () => { save.disabled = true; try { const r = await rpc('udayan_o_admin_pin', { p_token: T(), p_pin: pin.value }); if (!r.ok) toast(r.message, 'warn'); else { toast('Front-desk PIN saved', 'win'); O.admin = await rpc('udayan_o_admin_status', { p_token: T() }); draw(true); } } catch (e) { toast(e.message, 'warn'); } save.disabled = false; };
  const terms = h('textarea', { class: 'input', rows: 9, maxlength: 6000, 'aria-label': 'Terms text' }, a.terms);
  const saveT = h('button', { class: 'btn ghost' }, 'Save terms');
  saveT.onclick = async () => { saveT.disabled = true; try { const r = await rpc('udayan_o_terms_save', { p_token: T(), p_text: terms.value }); toast(r.ok ? 'Terms updated' : r.message, r.ok ? 'win' : 'warn'); } catch (e) { toast(e.message, 'warn'); } saveT.disabled = false; };
  const url = `${location.origin}/#/admin`;
  return h('section', { class: 'card pad stack' }, secHead('Front desk', a.set ? h('em', { class: 'demo-tag ok' }, 'on') : h('em', { class: 'demo-tag' }, 'off')),
    h('p', { class: 'muted' }, 'A separate page for your reception: it lists today’s students by name, shows who marked on their phone, and the desk ticks who is really present. Coins are paid on that tick.'),
    h('div', { class: 'row gap' }, h('input', { class: 'input', readonly: true, value: url, 'aria-label': 'Front desk link', onClick: (e) => e.target.select() }), h('button', { class: 'btn ghost', onClick: () => copyText(url, 'Link copied') }, icon('copy', 16), 'Copy')),
    h('div', { class: 'two' }, pin, save),
    a.set ? h('button', { class: 'linkbtn', onClick: async () => { if (await confirmSheet({ title: 'Turn off front desk?', sub: 'The desk PIN stops working. Students’ attendance will wait for confirmation until you turn it back on.', confirm: 'Turn off', danger: true })) { await rpc('udayan_o_admin_pin', { p_token: T(), p_pin: '' }); O.admin = await rpc('udayan_o_admin_status', { p_token: T() }); draw(true); } } }, 'Turn off front desk') : null,
    h('hr', { class: 'hair' }), h('h4', {}, 'Terms for daily students'), h('p', { class: 'muted' }, 'Shown once, on a student’s first login. Event guests never see it.'), terms, saveT);
}

function refCard() {
  const r = O.ref || { coins: 125, max: 2 };
  const coins = h('input', { class: 'input', type: 'number', inputmode: 'numeric', value: r.coins, min: 0, max: 5000, 'aria-label': 'Referral reward in coins' });
  const max = h('input', { class: 'input', type: 'number', inputmode: 'numeric', value: r.max, min: 0, max: 100, 'aria-label': 'Maximum paid referrals per student' });
  const save = h('button', { class: 'btn ink' }, 'Save referral rules');
  save.onclick = async () => { save.disabled = true; try { const x = await rpc('udayan_o_referral_settings', { p_token: T(), p_coins: Number(coins.value), p_max: Number(max.value) }); if (!x.ok) toast(x.message, 'warn'); else { O.ref = x; toast('Referral rules saved', 'win'); } } catch (e) { toast(e.message, 'warn'); } save.disabled = false; };
  return h('section', { class: 'card pad stack' }, secHead('Friend referrals'),
    h('p', { class: 'muted' }, 'A student shares their code. When the friend’s first class is confirmed final at the front desk, the student who referred them gets the reward. The friend gets the usual welcome coins.'),
    h('div', { class: 'two' }, h('label', { class: 'field' }, h('span', {}, 'Reward (coins)'), coins), h('label', { class: 'field' }, h('span', {}, 'Max paid referrals per student'), max)), save);
}

function settingsView() {
  const s = O.settings;
  if (!s) return loading();
  const ph = s.placeholders || {};
  const ig = h('input', { class: 'input', value: s.instagram, placeholder: 'udayan.art', 'aria-label': 'Instagram handle' });
  const gr = h('input', { class: 'input', value: s.google_review, placeholder: 'https://g.page/r/…/review', 'aria-label': 'Google review link' });
  const wa = h('input', { class: 'input', value: s.whatsapp, placeholder: '91XXXXXXXXXX', inputmode: 'numeric', 'aria-label': 'WhatsApp number' });
  const saveLinks = h('button', { class: 'btn ink' }, 'Save links');
  saveLinks.onclick = async () => { saveLinks.disabled = true; try { const r = await rpc('udayan_o_social_save', { p_token: T(), p_instagram: ig.value, p_google_review: gr.value, p_whatsapp: wa.value }); if (!r.ok) toast(r.message, 'warn'); else { toast('Saved', 'win'); O.settings = null; await load('settings'); } } catch (e) { toast(e.message, 'warn'); } saveLinks.disabled = false; };
  const op = h('input', { class: 'input', type: 'password', inputmode: 'numeric', placeholder: 'Current PIN', maxlength: 8, autocomplete: 'current-password' });
  const np = h('input', { class: 'input', type: 'password', inputmode: 'numeric', placeholder: 'New PIN (4–8 digits)', maxlength: 8, autocomplete: 'new-password' });
  const savePin = h('button', { class: 'btn ink' }, 'Change PIN');
  savePin.onclick = async () => { savePin.disabled = true; try { const r = await rpc('udayan_o_pin_change', { p_token: T(), p_old: op.value, p_new: np.value }); if (!r.ok) toast(r.message, 'warn'); else { toast('PIN changed', 'win'); O.defaultPin = false; op.value = np.value = ''; draw(true); } } catch (e) { toast(e.message, 'warn'); } savePin.disabled = false; };
  return h('div', { class: 'stack lg' },
    h('section', { class: 'card pad stack' }, secHead('Studio links'),
      h('p', { class: 'muted' }, 'Students’ “follow” and “review” tasks open these. Replace the placeholders with your real ones.'),
      h('label', { class: 'field' }, h('span', {}, 'Instagram handle', ph.instagram ? h('em', { class: 'demo-tag' }, 'placeholder') : null), ig),
      h('label', { class: 'field' }, h('span', {}, 'Google review link', ph.google_review ? h('em', { class: 'demo-tag' }, 'placeholder') : null), gr),
      h('label', { class: 'field' }, h('span', {}, 'WhatsApp number (with 91)'), wa), saveLinks),
    refCard(),
    h('section', { class: 'card pad stack' }, secHead('Timetable', h('button', { class: 'btn ink sm', onClick: () => classSheet() }, icon('plus', 16), 'Add class')),
      h('p', { class: 'muted' }, 'Attendance buttons only work during these hours (plus 10 minutes before). The times below are samples — set yours.'),
      h('div', { class: 'list flat' }, s.classes.map((c) => h('div', { class: 'srow' }, h('div', { class: `ticket-ic k-${c.kind}` }, icon(KIND[c.kind] || 'brush', 18)), h('div', { class: 'grow' }, h('b', {}, c.name), h('small', { class: 'muted' }, `${fmtDays(c.days)} · ${fmtRange(c.starts, c.ends)}`)), h('button', { class: 'icon-btn', 'aria-label': `Edit ${c.name}`, onClick: () => classSheet(c) }, icon('edit', 18)))))),
    frontDeskCard(),
    h('section', { class: 'card pad stack' }, secHead('Owner PIN'), h('div', { class: 'two' }, op, np), savePin),
    h('section', { class: 'card pad stack' }, secHead('Sample data'),
      h('p', { class: 'muted' }, 'Fill the panel with 30 sample students, a past show night and 75 sample contacts so you can see how it looks with a busy studio. Sample items are tagged and can be removed in one tap.'),
      h('div', { class: 'row gap' }, s.has_demo ? h('button', { class: 'btn ghost', onClick: async () => { if (await confirmSheet({ title: 'Remove all sample data?', sub: 'Your real students and contacts are not touched.', confirm: 'Remove', danger: true })) { await rpc('udayan_o_demo_clear', { p_token: T() }); toast('Sample data removed'); O.settings = null; O.students = O.crowd = O.att = null; await load('settings'); } } }, icon('trash', 16), 'Remove sample data')
        : h('button', { class: 'btn primary', onClick: async (e) => { e.currentTarget.disabled = true; try { await rpc('udayan_o_demo_load', { p_token: T() }); toast('Sample data loaded — have a look around', 'win'); O.settings = null; O.students = O.crowd = O.att = null; await load('settings'); } catch (er) { toast(er.message, 'warn'); } } }, icon('sparkle', 16), 'Load sample data'))),
    null);
}

async function afterClass() { O.settings = null; O.att = null; await load(O.tab === 'students' ? 'students' : 'settings'); }

function classSheet(c) {
  const name = h('input', { class: 'input', value: c?.name || '', placeholder: 'e.g. Watercolour for beginners', maxlength: 60 });
  let kind = c?.kind || 'art'; const days = new Set(c?.days || []);
  const st = h('input', { class: 'input', type: 'time', value: c?.starts || '16:00' }), en = h('input', { class: 'input', type: 'time', value: c?.ends || '17:00' });
  const kb = ['art', 'music', 'dance'].map((k) => h('button', { type: 'button', class: `seg ${k === kind ? 'on' : ''}`, onClick: () => { kind = k; kb.forEach((b, i) => b.classList.toggle('on', ['art', 'music', 'dance'][i] === k)); } }, k[0].toUpperCase() + k.slice(1)));
  const db = [1, 2, 3, 4, 5, 6, 0].map((d) => h('button', { type: 'button', class: `daychip ${days.has(d) ? 'on' : ''}`, 'aria-pressed': days.has(d), onClick: (e) => { days.has(d) ? days.delete(d) : days.add(d); e.currentTarget.classList.toggle('on'); } }, DAY[d]));
  const err = h('p', { class: 'form-err' });
  const save = h('button', { class: 'btn primary block lg' }, c?.id ? 'Save changes' : 'Add class');
  const body = h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Class name'), name), h('div', { class: 'field' }, h('span', {}, 'Type'), h('div', { class: 'segs' }, kb)),
    h('div', { class: 'field' }, h('span', {}, 'Days'), h('div', { class: 'chips' }, db)), h('div', { class: 'two' }, h('label', { class: 'field' }, h('span', {}, 'Starts'), st), h('label', { class: 'field' }, h('span', {}, 'Ends'), en)), err, save,
    c?.id ? h('button', { class: 'btn danger-ghost block', onClick: async () => { if (await confirmSheet({ title: `Remove “${c.name}”?`, sub: 'It disappears from students’ screens. Past attendance is kept.', confirm: 'Remove', danger: true })) { await rpc('udayan_o_class_remove', { p_token: T(), p_id: c.id }); close(); toast('Class removed'); await afterClass(); } } }, 'Remove this class') : null);
  const close = sheet({ title: c?.id ? 'Edit class' : 'Add a class', wide: true, body });
  save.onclick = async () => {
    err.textContent = ''; save.disabled = true;
    try { const r = await rpc('udayan_o_class_save', { p_token: T(), p_id: c?.id ?? null, p_name: name.value, p_kind: kind, p_days: [...days], p_start: st.value, p_end: en.value }); if (!r.ok) { err.textContent = r.message; save.disabled = false; return; } close(); toast('Saved', 'win'); await afterClass(); } catch (e) { err.textContent = e.message; save.disabled = false; }
  };
}
