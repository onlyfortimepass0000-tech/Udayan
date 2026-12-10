import { rpc, student, remember, ApiError } from './api.js';
import { playQuiz } from './game.js';
import { QUIZZES } from './quiz.js';
import { installButton, h, mount, icon, coin, brandMark, toast, sheet, confirmSheet, countUp, confetti, flyCoins, haptic, fmtTime, fmtDays, fmtRange, num, ago, prettyPhone, initials, emptyState, copyText, $ } from './ui.js';

const TABS = [
  { id: 'home', label: 'Home', ic: 'home' },
  { id: 'classes', label: 'Classes', ic: 'brush' },
  { id: 'earn', label: 'Earn', ic: 'bolt' },
  { id: 'play', label: 'Play', ic: 'game' },
  { id: 'rewards', label: 'Rewards', ic: 'gift' },
  { id: 'me', label: 'Me', ic: 'user' },
];
const KIND = { art: { label: 'Art', ic: 'brush' }, music: { label: 'Music', ic: 'music' }, dance: { label: 'Dance', ic: 'dance' } };
const LEVELS = [
  { at: 0, name: 'Spark', bonus: 0 }, { at: 5, name: 'Flow', bonus: 125 }, { at: 12, name: 'Muse', bonus: 200 },
  { at: 25, name: 'Maestro', bonus: 375 }, { at: 50, name: 'Virtuoso', bonus: 750 }, { at: 100, name: 'Legend', bonus: 1500 },
];
const COINS = { game: 25, welcome: 100 };   // 5 coins = ₹1
const rupees = (c) => '≈ ₹' + num(Math.round(c / 5));
const TASK_IC = { instagram: 'instagram', star: 'star', camera: 'camera', friends: 'friends', spark: 'sparkle' };

const S = { loyalty: null, att: { rows: [], rejected: [], excused: [] }, info: null, mine: null, me: null, tasks: null, games: null, rewards: null, history: null, shownBalance: null, sig: '' };
let root, tab = 'home', poll, alive = true;

export async function renderStudent(el, route) {
  root = el; alive = true;
  tab = TABS.some((t) => t.id === route.parts[0]) ? route.parts[0] : 'home';
  const onUnauth = () => { student.clear(); S.me = S.ref = S.tasks = null; if (alive) loginView(); };
  window.addEventListener('ud:unauthorized', onUnauth);
  if (!student.token) { const pn = pendStore.get(); if (pn) pendingView(pn); else loginView(); }
  else await boot();
  return () => { alive = false; clearInterval(poll); clearInterval(pendTimer); window.removeEventListener('ud:unauthorized', onUnauth); };
}

async function boot() {
  mount(root, h('div', { class: 'app boot' }, h('div', { class: 'boot-mark' }, brandMark(44))));
  try {
    const [me, , terms] = await Promise.all([rpc('udayan_me', { p_token: student.token }), loadAtt(), rpc('udayan_terms_status', { p_token: student.token })]);
    S.me = me; S.sig = sigOf(S.me);
    if (!terms.accepted) await termsGate(terms.text);
    draw();
    loadClasses(); loadGames(); // warm the Classes and Play tabs so they open instantly
    setTimeout(welcomeFeedback, 900);
    clearInterval(poll);
    poll = setInterval(refreshQuiet, 30000);
    setTimeout(checkFeedback, 1500);
  } catch (e) { if (e.code !== 'UNAUTHORIZED') { mount(root, h('div', { class: 'app fatal' }, h('h2', {}, 'Can’t reach Udayan'), h('p', {}, e.message), h('button', { class: 'btn primary', onClick: boot }, 'Try again'))); } }
}
const sigOf = (me) => JSON.stringify([me.balance, me.count, me.classes.map((c) => [c.id, c.status.state, c.marked]), S.att]);
async function loadAtt() { try { const a = await rpc('udayan_att_today', { p_token: student.token }); S.att = { rows: a.rows, rejected: a.rejected, excused: a.excused || [] }; } catch { /* keep last */ } }
const attOf = (id) => S.att.rows.find((r) => r.class_id === id);

// Terms: shown once, to daily students only, before anything else. No way past it except Accept.
function termsGate(text) {
  return new Promise((resolve) => {
    const box = h('input', { type: 'checkbox', id: 'terms-ok' });
    const btn = h('button', { class: 'btn primary block lg', disabled: true }, 'Accept & continue');
    box.onchange = () => { btn.disabled = !box.checked; };
    btn.onclick = async () => { btn.disabled = true; try { await rpc('udayan_accept_terms', { p_token: student.token }); resolve(); } catch (e) { toast(e.message, 'warn'); btn.disabled = false; } };
    mount(root, h('div', { class: 'app terms' }, h('div', { class: 'stack lg pad' },
      brandMark(40), h('div', {}, h('p', { class: 'eyebrow' }, 'Before you start'), h('h1', { class: 'display sm' }, 'Studio ', h('em', {}, 'terms')), h('p', { class: 'muted' }, 'Please read and accept these once. You won’t be asked again.')),
      h('div', { class: 'terms-box', tabindex: 0 }, text),
      h('label', { class: 'check-row' }, box, h('span', {}, 'I have read and agree to the terms above.')), btn)));
  });
}

// Feedback pops up 15 minutes after a class I'm in has ended
async function checkFeedback() {
  if (!alive || document.hidden || document.querySelector('.sheet-back') || !student.token) return;
  let r; try { r = await rpc('udayan_pending_feedback', { p_token: student.token }); } catch { return; }
  const key = (c) => `ud.fb.${c.class_id}.${new Date(S.me?.now || Date.now()).toISOString().slice(0, 10)}`;
  const row = r.rows.find((c) => !sessionStorage.getItem(key(c)));
  if (row) feedbackSheet(row, key(row));
}
function feedbackSheet(c, key) {
  let stars = 0;
  const row = h('div', { class: 'fb-stars', role: 'radiogroup', 'aria-label': 'Rating' });
  const paint = () => row.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: n <= stars ? 'on' : '', role: 'radio', 'aria-checked': n === stars, 'aria-label': `${n} star${n > 1 ? 's' : ''}`, onClick: () => { stars = n; haptic(10); paint(); } }, icon('star', 36))));
  paint();
  const note = h('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'One line for the studio (optional)', 'aria-label': 'Comment' });
  const err = h('p', { class: 'form-err', role: 'alert' });
  const send = h('button', { class: 'btn primary block lg' }, 'Send');
  const close = sheet({ title: `How was ${c.name}?`, sub: 'Takes 5 seconds — it helps us improve your class.', onClose: () => sessionStorage.setItem(key, '1'),
    body: h('div', { class: 'stack fbk-pop' }, row, note, err, send, h('button', { class: 'linkbtn center', onClick: () => close() }, 'Not now')) });
  send.onclick = async () => {
    err.textContent = ''; if (!stars) { err.textContent = 'Tap a star rating first.'; return; }
    send.disabled = true;
    try { const r = await rpc('udayan_feedback_submit', { p_token: student.token, p_class_id: c.class_id, p_stars: stars, p_comment: note.value }); if (!r.ok) { err.textContent = r.message; send.disabled = false; return; } sessionStorage.setItem(key, '1'); close(); toast('Thanks for the feedback!', 'win'); } catch (e) { err.textContent = e.message; send.disabled = false; }
  };
}

// A brand-new account is asked once how the app feels so far (stars + one line). Skippable; never asked again after answering or skipping.
let wfbBusy = false;
async function welcomeFeedback() {
  if (wfbBusy || !alive || !student.token || document.querySelector('.sheet-back')) return;
  wfbBusy = true;
  try {
    const st = await rpc('udayan_welcome_feedback_status', { p_token: student.token });
    if (!st.pending || document.querySelector('.sheet-back')) { wfbBusy = false; return; }
  } catch { wfbBusy = false; return; }
  let stars = 0;
  const row = h('div', { class: 'fb-stars', role: 'radiogroup', 'aria-label': 'Rating' });
  const paint = () => row.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: n <= stars ? 'on' : '', role: 'radio', 'aria-checked': n === stars, 'aria-label': `${n} star${n > 1 ? 's' : ''}`, onClick: () => { stars = n; haptic(8); paint(); } }, '★')));
  paint();
  const note = h('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'What do you think so far? (optional)', 'aria-label': 'Comment' });
  const err = h('p', { class: 'form-err', role: 'alert' });
  const send = h('button', { class: 'btn primary block lg' }, 'Send');
  let done = false;
  const close = sheet({ title: 'How does Udayan feel so far?', sub: 'You just joined — tell us what you think of the app. Takes 5 seconds.', onClose: () => { wfbBusy = false; if (!done) rpc('udayan_welcome_feedback', { p_token: student.token, p_skip: true }).catch(() => {}); },
    body: h('div', { class: 'stack fbk-pop' }, row, note, err, send, h('button', { class: 'linkbtn center', onClick: () => close() }, 'Not now')) });
  send.onclick = async () => {
    err.textContent = ''; if (!stars) { err.textContent = 'Tap a star rating first.'; return; }
    send.disabled = true;
    try { const r = await rpc('udayan_welcome_feedback', { p_token: student.token, p_stars: stars, p_comment: note.value }); if (!r.ok) { err.textContent = r.message; send.disabled = false; return; } done = true; close(); toast('Thanks for the feedback!', 'win'); } catch (e) { err.textContent = e.message; send.disabled = false; }
  };
}
async function refreshQuiet() {
  if (document.hidden || !alive || tab !== 'home' || document.querySelector('.sheet-back')) return;
  try { const me = await rpc('udayan_me', { p_token: student.token }); await loadAtt(); const s = sigOf(me); if (s !== S.sig) { S.me = me; S.sig = s; draw(); } } catch { /* ignore */ }
  checkFeedback();
}
async function reloadMe() { const [me] = await Promise.all([rpc('udayan_me', { p_token: student.token }), loadAtt()]); S.me = me; S.sig = sigOf(S.me); }

// ═════════════════════════ login ═════════════════════════
function loginView() {
  tab = 'home'; S.shownBalance = null; history.replaceState(null, '', '#/');
  const last = remember.get();
  const name = h('input', { class: 'input', id: 'f-name', name: 'name', autocomplete: 'name', placeholder: 'e.g. Aria Mehta', value: last.name || '', maxlength: 60, 'aria-label': 'Your name' });
  const phone = h('input', { class: 'input', id: 'f-phone', name: 'tel', type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', placeholder: '98XXXXXXXX', value: last.phone || '', maxlength: 18, 'aria-label': 'Mobile number' });
  const refIn = h('input', { class: 'input', id: 'f-ref', placeholder: 'Friend’s code (optional)', maxlength: 10, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Friend’s referral code' });
  const err = h('p', { class: 'form-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary block lg', type: 'submit' }, 'Continue', icon('arrow', 20));
  const form = h('form', { class: 'stack', novalidate: true, onSubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try {
      const r = await rpc('udayan_student_login', { p_phone: phone.value, p_name: null });
      if (r.ok) {
        if (r.is_new) { await enterNew(r, { name: name.value.trim() || r.name, phone: phone.value }); return; }
        student.set(r.token); remember.set({ name: name.value.trim() || r.name, phone: phone.value }); toast(`Welcome back, ${r.name.split(' ')[0]}!`); await boot(); return;
      }
      if (r.error === 'PENDING') { const pn = { name: r.name || name.value.trim(), phone: phone.value }; pendStore.set(pn); return pendingView(pn); }
      if (r.error === 'NEW_STUDENT') {
        if (name.value.trim().length < 2) { err.textContent = 'Welcome! Add your name so we know who to cheer for.'; name.focus(); name.classList.add('shake'); setTimeout(() => name.classList.remove('shake'), 500); return; }
        return classStep(name.value.trim(), phone.value, refIn.value.trim());
      }
      err.textContent = r.message;
    } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; }
  } },
  h('label', { class: 'field' }, h('span', {}, 'Your name'), name),
  h('label', { class: 'field' }, h('span', {}, 'Mobile number'), h('div', { class: 'phone-wrap' }, h('b', {}, '+91'), phone)),
  h('label', { class: 'field' }, h('span', {}, 'Invited by a friend? Enter their code'), refIn),
  err, btn,
  h('p', { class: 'fine center' }, 'No password, no OTP. Same login for kids and grown-ups.'));

  mount(root, h('div', { class: 'app login' },
    h('div', { class: 'login-hero' },
      h('div', { class: 'aurora' }),
      h('img', { class: 'login-logo', src: '/assets/logo.png', alt: 'Udayan Art Gallery · Art & Music Avenue' }),
      h('div', { class: 'hero-coins', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map((i) => h('span', { class: `hc hc${i}` }, coin(i === 2 ? 64 : 38 + (i % 2) * 10)))),
      h('h1', { class: 'display' }, 'Every class ', h('em', {}, 'counts.')),
      h('p', { class: 'lede' }, 'Show up every week, build your streak — and never miss a class for 6 months or a year to unlock big rewards.')),
    h('div', { class: 'login-card' }, h('h2', {}, 'Sign in to your wallet'), form),
    h('div', { class: 'install-wrap' }, installButton()),
    h('div', { class: 'owner-links' }, h('a', { class: 'owner-link', href: '#/owner' }, icon('lock', 14), 'Studio owner'), h('a', { class: 'owner-link', href: '#/admin' }, icon('lock', 14), 'Front desk'))));
}

// A brand-new number waits here until the studio owner approves it (one time only).
const PEND = 'ud.pending';
const pendStore = {
  get: () => { try { return JSON.parse(localStorage.getItem(PEND) || 'null'); } catch { return null; } },
  set: (v) => { try { localStorage.setItem(PEND, JSON.stringify(v)); } catch { /* private mode */ } },
  clear: () => { try { localStorage.removeItem(PEND); } catch { /* ignore */ } },
};
let pendTimer;
async function enterNew(r, p) {
  student.set(r.token); remember.set({ name: p.name || r.name, phone: p.phone }); pendStore.clear();
  const terms = await rpc('udayan_terms_status', { p_token: r.token });
  if (!terms.accepted) await termsGate(terms.text);
  await reloadMe();
  clearInterval(poll); poll = setInterval(refreshQuiet, 30000);
  welcome(r.name);
}
function pendingView(p) {
  clearInterval(pendTimer); tab = 'home';
  const first = (p.name || 'there').split(' ')[0];
  const note = h('p', { class: 'fine center', role: 'status' }, 'This page checks by itself — you can also close it and come back later.');
  let busy = false;
  const check = async (manual) => {
    if (busy || !alive) return; busy = true;
    try {
      const r = await rpc('udayan_student_login', { p_phone: p.phone, p_name: null });
      if (r.ok) { clearInterval(pendTimer); await enterNew(r, p); return; }
      if (r.error === 'BLOCKED') { clearInterval(pendTimer); pendStore.clear(); blockedView(r.message); return; }
      if (manual) note.textContent = 'Still waiting for the studio to approve — we’ll let you in the moment they do.';
    } catch { /* offline: try again soon */ } finally { busy = false; }
  };
  mount(root, h('div', { class: 'app step pending' },
    h('div', { class: 'stack lg pad center' },
      brandMark(44),
      h('div', {}, h('p', { class: 'eyebrow' }, 'Request sent'), h('h1', { class: 'display sm' }, `Hi ${first}, you’re `, h('em', {}, 'almost in')),
        h('p', { class: 'lede' }, 'The studio owner has been notified. You’ll be let in as soon as they approve — this only happens once, the first time you sign up.')),
      h('div', { class: 'card pad rest' }, h('div', { class: 'rest-ic' }, icon('clock', 22)), h('div', {}, h('h4', {}, 'Waiting for approval'), h('p', { class: 'muted' }, prettyPhone(p.phone)))),
      h('button', { class: 'btn ink block', onClick: () => check(true) }, 'Check now'), note,
      h('button', { class: 'linkbtn center', onClick: () => { clearInterval(pendTimer); pendStore.clear(); loginView(); } }, 'Use a different number'))));
  pendTimer = setInterval(() => { if (!document.hidden) check(false); }, 6000);
  check(false);
}
function blockedView(msg) {
  mount(root, h('div', { class: 'app step pending' }, h('div', { class: 'stack lg pad center' }, brandMark(44),
    h('div', {}, h('p', { class: 'eyebrow' }, 'Account paused'), h('h1', { class: 'display sm' }, 'We can’t let you in ', h('em', {}, 'right now')), h('p', { class: 'lede' }, msg)),
    h('button', { class: 'btn ink block', onClick: loginView }, 'Back'))));
}

async function classStep(nm, ph, code = '') {
  let info;
  try { info = await rpc('udayan_public_info'); } catch (e) { return toast(e.message); }
  const picker = classPicker(info.classes, []);
  const rc = h('input', { class: 'input', placeholder: 'Friend’s code (optional)', maxlength: 10, autocapitalize: 'characters', value: code, 'aria-label': 'Friend’s referral code' });
  const btn = h('button', { class: 'btn primary block lg' }, 'Send request to studio');
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const r = await rpc('udayan_student_login', { p_phone: ph, p_name: nm, p_class_ids: picker.selected(), p_kinds: picker.kinds(), p_ref_code: rc.value.trim() || null });
      if (r.error === 'PENDING') { const pn = { name: nm, phone: ph }; pendStore.set(pn); remember.set(pn); return pendingView(pn); }
      if (!r.ok) { toast(r.message); btn.disabled = false; return; }
      await enterNew(r, { name: nm, phone: ph });
    } catch (e) { toast(e.message); btn.disabled = false; }
  };
  mount(root, h('div', { class: 'app step' },
    h('button', { class: 'linkback', onClick: loginView }, icon('back', 18), 'Back'),
    h('p', { class: 'eyebrow' }, 'Step 2 of 2'),
    h('div', { class: 'card pad' }, h('b', {}, 'You’re not in yet.'), h('p', { class: 'muted' }, 'This number isn’t registered. Pick your classes and send a request. You get in once the studio approves it.')),
    h('h1', { class: 'display sm' }, `Hi ${nm.split(' ')[0]}! Which classes do you attend?`),
    h('p', { class: 'lede' }, 'We’ll show your attendance button only for these. Interested in something that isn’t scheduled yet? Tap it — we plan new classes from this.'),
    picker.el,
    h('label', { class: 'field' }, h('span', {}, 'Did a friend invite you?'), rc),
    h('div', { class: 'sticky-cta' }, btn, h('button', { class: 'linkbtn', onClick: () => { picker.clear(); btn.click(); } }, 'Skip for now'))));
}

function classPicker(classes, selected, wished = []) {
  const sel = new Set(selected), wish = new Set(wished);
  const groups = ['art', 'music', 'dance'].map((k) => ({ k, items: classes.filter((c) => c.kind === k) }));
  const el = h('div', { class: 'picker' }, groups.map((g) => h('section', {},
    h('h4', { class: 'pick-h' }, icon(KIND[g.k].ic, 16), KIND[g.k].label),
    g.items.length ? h('div', { class: 'pick-grid' }, g.items.map((c) => {
      const b = h('button', { type: 'button', class: `pick ${sel.has(c.id) ? 'on' : ''}`, 'aria-pressed': sel.has(c.id), onClick: () => { sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); b.classList.toggle('on'); b.setAttribute('aria-pressed', sel.has(c.id)); haptic(8); } },
        h('span', { class: 'pick-name' }, c.name), h('span', { class: 'pick-time' }, `${fmtDays(c.days)} · ${fmtTime(c.starts)}`), h('i', { class: 'pick-tick' }, icon('check', 14)));
      return b;
    })) : (() => {
      const b = h('button', { type: 'button', class: `pick wish ${wish.has(g.k) ? 'on' : ''}`, 'aria-pressed': wish.has(g.k), onClick: () => { wish.has(g.k) ? wish.delete(g.k) : wish.add(g.k); b.classList.toggle('on'); b.setAttribute('aria-pressed', wish.has(g.k)); haptic(8); } },
        h('span', { class: 'pick-name' }, `${KIND[g.k].label} — no class scheduled yet`), h('span', { class: 'pick-time' }, 'Tap if you’d like one. We’ll tell you when it starts.'), h('i', { class: 'pick-tick' }, icon('check', 14)));
      return b;
    })())));
  const kinds = () => [...new Set([...classes.filter((c) => sel.has(c.id)).map((c) => c.kind), ...wish])];
  return { el, selected: () => [...sel], kinds, clear: () => { sel.clear(); wish.clear(); } };
}

function welcome(name) {
  const close = sheet({ dark: true, body: h('div', { class: 'welcome center' },
    h('div', { class: 'welcome-coin' }, coin(96)),
    h('p', { class: 'eyebrow' }, 'Welcome to Udayan'),
    h('h2', { class: 'display sm' }, `${name.split(' ')[0]}, here’s ` , h('em', {}, `${COINS.welcome} coins`)),
    h('p', { class: 'lede' }, `Your first coins are on us (${rupees(COINS.welcome)}). Earn more by playing games and finishing tasks.`),
    h('button', { class: 'btn primary block lg', onClick: () => { close(); go('home'); } }, 'Open my wallet')), onClose: () => { draw(); setTimeout(welcomeFeedback, 700); } });
  setTimeout(() => confetti($('.welcome-coin'), 36), 250);
  haptic(20);
}
const go = (t) => { tab = t; history.replaceState(null, '', `#/${t === 'home' ? '' : t}`); S.shownBalance = null; draw(); window.scrollTo(0, 0); };

// ═════════════════════════ shell ═════════════════════════
function draw() {
  if (!alive || !S.me) return;
  const me = S.me;
  const pill = h('button', { class: 'coin-pill', id: 'balance-pill', 'aria-label': `${me.balance} coins`, onClick: () => go('rewards') }, coin(22), h('b', { id: 'pill-num' }, num(me.balance)));
  const body = tab === 'classes' ? classesView() : tab === 'earn' ? earnView() : tab === 'play' ? playView() : tab === 'rewards' ? rewardsView() : tab === 'me' ? meView() : homeView();
  mount(root, h('div', { class: 'app main' },
    h('header', { class: 'topbar' }, brandMark(28), h('div', { class: 'grow' }), pill),
    h('main', { class: 'view', key: tab }, body),
    h('nav', { class: 'tabbar', 'aria-label': 'Main' }, TABS.map((t) => h('button', { class: `tab ${t.id === tab ? 'on' : ''}`, 'aria-current': t.id === tab ? 'page' : null, onClick: () => go(t.id) }, icon(t.ic, 22), h('span', {}, t.label))))));
  if (tab === 'classes' && !S.info) loadClasses();
  if (tab === 'earn' && !S.tasks) loadTasks();
  if (tab === 'play' && !S.games) loadGames();
  if (tab === 'play' && !S.mine) loadClasses();
  if (tab === 'rewards' && !S.rewards) loadRewards();
  if ((tab === 'rewards' || tab === 'home') && !S.loyalty) loadLoyalty();
  if (tab === 'me' && !S.history) loadHistory();
}

// ═════════════════════════ home ═════════════════════════
function homeView() {
  const me = S.me;
  const first = me.student.name.split(' ')[0];
  const hour = new Date(me.now).getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const lv = me.level;
  const toNext = lv.next_at ? lv.next_at - me.count : 0;

  const num$ = h('span', { class: 'wallet-num' }, num(S.shownBalance ?? me.balance));
  if (S.shownBalance !== null && S.shownBalance !== me.balance) countUp(num$, me.balance, { from: S.shownBalance });
  S.shownBalance = me.balance;

  const wallet = h('section', { class: 'wallet', 'aria-label': 'Your coins' },
    h('div', { class: 'wallet-glow' }),
    h('div', { class: 'wallet-top' }, h('span', { class: 'eyebrow light' }, `${greet}, ${first}`), h('span', { class: 'lvl-chip' }, icon('sparkle', 14), lv.name)),
    h('div', { class: 'wallet-row' }, coin(54), num$),
    h('p', { class: 'wallet-sub' }, `Udayan coins · ${rupees(me.balance)}`),
    h('div', { class: 'bar light', role: 'progressbar', 'aria-valuenow': Math.round(lv.progress * 100), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Progress to next level' }, h('i', { style: { width: Math.max(4, lv.progress * 100) + '%' } })),
    h('p', { class: 'wallet-next' }, lv.next_name ? [h('b', {}, `${toNext} more ${toNext === 1 ? 'class' : 'classes'}`), ` to ${lv.next_name} · +${lv.next_bonus} coins`] : 'You’ve reached the top level. Legend.'),
    h('div', { class: 'wallet-chips' },
      h('span', { class: 'mini' }, icon('flame', 16), h('b', {}, me.streak), ' wk streak'),
      h('span', { class: 'mini' }, icon('check', 16), h('b', {}, me.count), me.count === 1 ? ' class' : ' classes'),
      h('span', { class: 'mini' }, icon('calendar', 16), h('b', {}, me.week_count), ' this wk')));

  return h('div', { class: 'stack lg' }, wallet, todayCard(), journeyCard(), earnTeaser(), recentCard());
}

function todayCard() {
  const me = S.me;
  const classes = me.classes;
  const todays = classes.filter((c) => c.status.scheduled || c.status.state === 'live' || c.marked);
  const head = h('div', { class: 'sec-head' }, h('h3', {}, 'Today'), h('span', { class: 'muted' }, new Date(me.now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })));
  if (!classes.length) {
    return h('section', {}, head, h('div', { class: 'card pad center' }, h('p', { class: 'muted' }, 'Pick your classes to see your attendance button here.'), h('button', { class: 'btn ink', onClick: pickClasses }, icon('plus', 18), 'Choose my classes')));
  }
  if (!todays.length) {
    const nx = me.next;
    return h('section', {}, head, h('div', { class: 'card pad rest' }, h('div', { class: 'rest-ic' }, icon('moon', 22)),
      h('div', {}, h('h4', {}, 'No class today'), nx ? h('p', { class: 'muted' }, `Next up: ${nx.name} · ${nx.offset === 1 ? 'Tomorrow' : new Date(nx.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}, ${fmtTime(nx.starts)}`) : h('p', { class: 'muted' }, 'Enjoy the day off — see you soon.'))));
  }
  const rank = (c) => (c.marked ? 2 : { live: 0, upcoming: 1, ended: 3, none: 3 }[c.status.state] ?? 3);
  todays.sort((a, b) => rank(a) - rank(b) || a.status.starts.localeCompare(b.status.starts));
  return h('section', {}, head, h('div', { class: 'stack' }, todays.map(ticket)));
}

function ticket(c) {
  const s = c.status;
  const a = attOf(c.id), rej = S.att.rejected.includes(c.id), exc = S.att.excused.includes(c.id), waiting = c.marked && a && a.verified !== true;
  const st = exc ? 'ended' : rej ? 'ended' : waiting ? 'wait' : c.marked ? 'done' : s.state;
  const label = exc ? 'Excused' : rej ? 'Absent' : waiting ? 'Waiting' : c.marked ? 'Confirmed' : s.state === 'live' ? 'Live now' : s.state === 'upcoming' ? 'Opens ' + fmtTime(shiftMin(s.starts, -10)) : 'Ended';
  const btn = exc ? h('div', { class: 'btn-wait' }, icon('check', 18), 'Excused by the front desk — this class will not count against you.')
    : rej ? h('div', { class: 'btn-wait' }, icon('clock', 18), 'The front desk has you down as absent today — please check with them.')
    : waiting ? h('div', { class: 'btn-wait' }, icon('clock', 18), 'Marked ✓ The front desk will confirm you, then your streak updates.')
    : c.marked
    ? h('div', { class: 'btn-done' }, icon('check', 20), 'Confirmed ✓ Your attendance is counted')
    : s.state === 'live'
      ? h('button', { class: 'btn mark block lg', onClick: (e) => markAttendance(c, e.currentTarget) }, h('span', { class: 'pulse' }), icon('check', 22), 'Mark attendance')
      : s.state === 'upcoming'
        ? h('div', { class: 'btn-wait' }, icon('clock', 18), `Button unlocks 10 min before class (${fmtTime(shiftMin(s.starts, -10))})`)
        : h('div', { class: 'btn-wait' }, icon('clock', 18), 'Class has ended for today');
  return h('article', { class: `ticket k-${c.kind} ${st}` },
    h('div', { class: 'ticket-top' }, h('div', { class: 'ticket-ic' }, icon(KIND[c.kind].ic, 22)),
      h('div', { class: 'grow' }, h('h4', {}, c.name), h('p', { class: 'muted' }, fmtRange(s.starts, s.ends))),
      h('span', { class: `status ${st}` }, label)),
    btn);
}
const shiftMin = (hhmm, d) => { const [H, M] = hhmm.split(':').map(Number); const t = H * 60 + M + d; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

async function markAttendance(c, btn) {
  btn.disabled = true; btn.classList.add('busy');
  try {
    const r = await rpc('udayan_mark_attendance', { p_token: student.token, p_class_id: c.id });
    if (!r.ok) { toast(r.message, 'warn'); await reloadMe(); draw(); return; }
    haptic([18, 40, 18]);
    if (r.pending) { toast(r.message, 'win'); await reloadMe(); draw(); return; }
    flyCoins(btn, $('#balance-pill'), 7);
    confetti(btn, 30);
    await reloadMe();
    S.rewards = null; S.history = null; S.loyalty = null;
    const prev = S.shownBalance;
    draw();
    toast(`+${r.coins} coins · ${r.class}`, 'win');
    const bonus = (r.bonuses || []);
    if (r.leveled_up) setTimeout(() => levelUp(r), 900);
    else if (bonus.length) setTimeout(() => toast(`Bonus! ${bonus.map((b) => `${b.label} +${b.coins}`).join(' · ')}`, 'win'), 1500);
    void prev;
  } catch (e) { toast(e.message, 'warn'); btn.disabled = false; btn.classList.remove('busy'); }
}

function levelUp(r) {
  const b = (r.bonuses || []).find((x) => x.kind === 'level');
  const close = sheet({ dark: true, body: h('div', { class: 'welcome center' },
    h('div', { class: 'levelup-badge' }, icon('trophy', 44)),
    h('p', { class: 'eyebrow' }, 'Level up'),
    h('h2', { class: 'display sm' }, 'You’re now ', h('em', {}, r.level.name)),
    h('p', { class: 'lede' }, b ? `+${b.coins} bonus coins just landed in your wallet.` : 'Keep that streak going.'),
    h('button', { class: 'btn primary block lg', onClick: () => close() }, 'Keep going')) });
  confetti($('.levelup-badge'), 44);
}

function journeyCard() {
  const L = S.loyalty;
  if (!L) return h('section', { class: 'card pad' }, h('div', { class: 'skel tall' }));
  if (!L.kinds.length) return h('button', { class: 'loy-teaser', onClick: () => go('rewards') },
    h('div', { class: 'loy-t-ic' }, icon('trophy', 24)),
    h('div', { class: 'grow' }, h('h4', {}, 'Loyalty rewards'), h('p', {}, 'Attend every class for 6 months or 1 year and win exclusive rewards.')), icon('chev', 18));
  return h('section', { class: 'stack sm' },
    h('div', { class: 'sec-head tight' }, h('h3', {}, 'Your loyalty rewards'), h('button', { class: 'linkbtn', onClick: () => go('rewards') }, 'See all')),
    L.kinds.map((k) => {
      const target = k.streak >= 6 ? 12 : 6, got = Math.min(k.streak, target), rwd = L.rewards.find((x) => x.kind === k.kind && x.months === target);
      const ready = k.ready.length > 0;
      return h('button', { class: `loy-mini k-${k.kind} ${ready ? 'ready' : ''}`, onClick: () => go('rewards') },
        loyRing(got / target, `${got}/${target}`),
        h('div', { class: 'grow' }, h('b', {}, ready ? 'Reward unlocked — claim it!' : `${KIND[k.kind].label} · ${target === 6 ? '6 months' : '1 year'}`), h('small', {}, rwd ? rwd.title : '')),
        icon(ready ? 'gift' : 'chev', 18));
    }));
}

function loyRing(frac, label) {
  const R = 22, C = 2 * Math.PI * R;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 56 56'); svg.setAttribute('class', 'loy-ring'); svg.setAttribute('aria-hidden', 'true');
  const mk = (cls, extra) => { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', 28); c.setAttribute('cy', 28); c.setAttribute('r', R); c.setAttribute('class', cls); Object.entries(extra || {}).forEach(([k, v]) => c.setAttribute(k, v)); return c; };
  svg.append(mk('trk'), mk('val', { 'stroke-dasharray': `${Math.max(0.001, frac) * C} ${C}`, transform: 'rotate(-90 28 28)' }));
  return h('div', { class: 'loy-ring-w' }, svg, h('b', {}, label));
}

function earnTeaser() {
  return h('button', { class: 'teaser', onClick: () => go('earn') },
    h('div', { class: 'teaser-ic' }, icon('bolt', 22)),
    h('div', { class: 'grow' }, h('h4', {}, 'More ways to earn coins'), h('p', { class: 'muted' }, 'Share a story, bring a friend, leave a review')),
    h('span', { class: 'teaser-go' }, 'Earn', icon('arrow', 16)));
}

function recentCard() {
  const rows = S.me.recent || [];
  if (!rows.length) return null;
  return h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Recent coins'), h('button', { class: 'linkbtn', onClick: () => go('me') }, 'See all')),
    h('div', { class: 'card list' }, rows.slice(0, 4).map(ledgerRow)));
}

function ledgerRow(r) {
  const ic = { welcome: 'sparkle', attendance: 'check', level: 'trophy', streak: 'flame', task: 'bolt', game: 'game', redeem: 'gift' }[r.reason] || 'sparkle';
  const title = { welcome: 'Welcome gift', attendance: r.label || 'Class attended', level: r.label || 'Level up', streak: r.label || 'Streak bonus', task: r.label || 'Task completed', game: r.label || 'Played a game', redeem: r.label || 'Reward' }[r.reason] || r.label;
  return h('div', { class: 'row-item' }, h('div', { class: `ri-ic r-${r.reason}` }, icon(ic, 18)),
    h('div', { class: 'grow' }, h('b', {}, title), h('small', { class: 'muted' }, ago(r.at))),
    h('b', { class: `delta ${r.delta < 0 ? 'neg' : 'pos'}` }, (r.delta > 0 ? '+' : '') + num(r.delta)));
}

async function pickClasses() {
  const info = await rpc('udayan_public_info');
  let mine = { kinds: [] }; try { mine = await rpc('udayan_my_interests', { p_token: student.token }); } catch { /* ignore */ }
  const activeKinds = new Set(info.classes.map((c) => c.kind));
  const picker = classPicker(info.classes, S.me.classes.map((c) => c.id), mine.kinds.filter((k) => !activeKinds.has(k)));
  const save = h('button', { class: 'btn primary block lg' }, 'Save my classes');
  const close = sheet({ title: 'My classes', sub: 'Your attendance button shows up for these. Tap anything not scheduled yet to tell us you’re interested.', body: h('div', { class: 'stack' }, picker.el, save), wide: true });
  save.onclick = async () => {
    save.disabled = true;
    try { await rpc('udayan_update_classes', { p_token: student.token, p_class_ids: picker.selected() }); await rpc('udayan_set_interests', { p_token: student.token, p_kinds: picker.kinds() }); await reloadMe(); S.info = S.mine = null; close(); draw(); toast('Classes updated'); } catch (e) { toast(e.message); save.disabled = false; }
  };
}

// ═════════════════════════ classes ═════════════════════════
async function loadClasses() {
  try { [S.info, S.mine] = await Promise.all([rpc('udayan_public_info'), rpc('udayan_my_interests', { p_token: student.token })]); if (tab === 'classes' || tab === 'play') draw(); } catch (e) { toast(e.message); }
}
function istNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(S.me?.now || Date.now())).map((x) => [x.type, x.value]));
  return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour % 24) * 60 + +p.minute };
}
const toMin = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
function classState(c) {
  const n = istNow();
  if (c.days.includes(n.day) && n.min >= toMin(c.starts) && n.min < toMin(c.ends)) return { live: true, label: 'Live now', rank: 0 };
  if (c.days.includes(n.day) && n.min < toMin(c.starts)) return { live: false, label: `Today · ${fmtTime(c.starts)}`, rank: 1 };
  return { live: false, label: fmtDays(c.days), rank: 2 };
}
async function toggleClass(c, joined, btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  // instant feedback: flip the class and its interest on screen, then confirm with the server in one call
  const before = { classes: S.me.classes, kinds: S.mine?.kinds || [] };
  const kinds = new Set(before.kinds);
  if (joined) {
    S.me.classes = S.me.classes.filter((x) => x.id !== c.id);
    if (!S.me.classes.some((x) => x.kind === c.kind)) kinds.delete(c.kind);
  } else {
    S.me.classes = [...S.me.classes, { id: c.id, name: c.name, kind: c.kind, days: c.days, status: { state: 'none', scheduled: false, starts: c.starts, ends: c.ends }, marked: false }];
    kinds.add(c.kind);
  }
  S.mine = { ...(S.mine || {}), kinds: [...kinds].sort() }; haptic(10); draw();
  try {
    const r = await rpc('udayan_set_class', { p_token: student.token, p_class_id: c.id, p_join: !joined });
    if (!r.ok) throw new Error(r.message || 'Could not update');
    S.mine = { ...S.mine, kinds: r.kinds }; toast(joined ? `Left ${c.name}` : `Joined ${c.name}`);
    S.games = null; S.sig = null; reloadMe().then(() => draw()).catch(() => {});
  } catch (e) { S.me.classes = before.classes; S.mine = { ...S.mine, kinds: before.kinds }; toast(e.message, 'warn'); draw(); }
}
let interestQ = Promise.resolve();
async function toggleInterest(k) {
  const prev = S.mine?.kinds || [];
  const cur = new Set(prev); cur.has(k) ? cur.delete(k) : cur.add(k);
  const next = [...cur].sort();
  S.mine = { ...S.mine, kinds: next }; draw(); haptic(8);
  // taps are sent one after another so a fast double-tap can't race itself
  interestQ = interestQ.then(() => rpc('udayan_set_interests', { p_token: student.token, p_kinds: next })).catch((e) => { S.mine = { ...S.mine, kinds: prev }; toast(e.message, 'warn'); draw(); });
}
function classesView() {
  if (!S.info) return h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel' })));
  const mine = new Set(S.me.classes.map((c) => c.id)), kinds = new Set(S.mine?.kinds || []);
  const all = S.info.classes.map((c) => ({ ...c, st: classState(c) })).sort((a, b) => a.st.rank - b.st.rank || a.starts.localeCompare(b.starts));
  const row = (c) => {
    const j = mine.has(c.id);
    const b = h('button', { class: `btn sm ${j ? 'ghost' : 'primary'}`, onClick: (e) => toggleClass(c, j, e.currentTarget) }, j ? 'Joined ✓' : 'Join');
    return h('article', { class: `ticket k-${c.kind} ${c.st.live ? 'live' : ''}` },
      h('div', { class: 'ticket-top' }, h('div', { class: 'ticket-ic' }, icon(KIND[c.kind].ic, 22)),
        h('div', { class: 'grow' }, h('h4', {}, c.name), h('p', { class: 'muted' }, `${fmtDays(c.days)} · ${fmtRange(c.starts, c.ends)}`)),
        h('span', { class: `status ${c.st.live ? 'live' : 'upcoming'}` }, c.st.label)), h('div', { class: 'row end' }, b));
  };
  const live = all.filter((c) => c.st.live);
  return h('div', { class: 'stack lg' },
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'My interests'), h('span', { class: 'muted' }, 'tap to change')),
      h('div', { class: 'chips' }, ['art', 'music', 'dance'].map((k) => h('button', { class: `chip btn-chip k-${k} ${kinds.has(k) ? 'on' : ''}`, 'aria-pressed': kinds.has(k), onClick: () => toggleInterest(k) }, icon(KIND[k].ic, 14), KIND[k].label))),
      h('p', { class: 'fine' }, 'We use this to plan new batches. Joining a class below also counts.')),
    live.length ? h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Live right now')), h('div', { class: 'stack' }, live.map(row))) : null,
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'All classes'), h('span', { class: 'muted' }, `${all.length} available`)),
      all.length ? h('div', { class: 'stack' }, all.filter((c) => !c.st.live).map(row)) : h('p', { class: 'muted' }, 'No classes scheduled yet — tell us your interest above.')));
}

// ═════════════════════════ earn ═════════════════════════
async function loadTasks() { try { const [tk, rf] = await Promise.all([rpc('udayan_tasks', { p_token: student.token }), rpc('udayan_my_referral', { p_token: student.token }).catch(() => null)]); S.tasks = tk; S.ref = rf; S.refFor = student.token; if (tab === 'earn') draw(); } catch (e) { toast(e.message); } }

function inviteCard() {
  const r = S.ref; if (!r || !r.code || S.refFor !== student.token) return null;
  const msg = `Join me at Udayan Art & Music Avenue! Use my code ${r.code} when you sign up: ${location.origin}`;
  const share = async () => { try { if (navigator.share) await navigator.share({ text: msg }); else copyText(msg, 'Invite copied'); } catch (_) { /* cancelled */ } };
  return h('section', { class: 'card pad share-card' }, h('h3', {}, 'Invite a friend'),
    h('p', { class: 'muted' }, `You get ${r.coins} coins when your friend’s first class is confirmed. Up to ${r.max} friends.`),
    h('div', { class: 'ref-code', onClick: () => copyText(r.code, 'Code copied') }, r.code),
    h('button', { class: 'btn primary block', onClick: share }, icon('share', 18), 'Share with a friend'),
    h('small', { class: 'muted' }, `${r.paid} of ${r.max} rewarded${r.waiting ? ` · ${r.waiting} waiting for their first class` : ''}`));
}

function earnView() {
  const t = S.tasks;
  const rules = h('section', { class: 'card rules' },
    h('h3', {}, 'How coins work'), h('p', { class: 'muted' }, '5 coins = ₹1, so every coin you earn is real value.'),
    [['check', 'Attend a class', '', 'Tap “Mark attendance” during your class. The front desk confirms it.'],
      ['flame', 'Weekly streak', '', 'Come every week to build your streak'],
      ['trophy', 'Level up', '+125 → +1500', 'Flow at 5 classes, Muse at 12, Maestro at 25 …'],
      ['game', 'Play a game', '+' + COINS.game, 'Find your artist type — each game can be played once, in the Play tab']].map(([ic, a, c, d]) =>
      h('div', { class: 'rule' }, h('div', { class: 'rule-ic' }, icon(ic, 18)), h('div', { class: 'grow' }, h('b', {}, a), h('small', { class: 'muted' }, d)), c ? h('span', { class: 'rule-c' }, c, coin(16)) : null)));
  return h('div', { class: 'stack lg' },
    h('div', { class: 'page-head' }, h('h1', { class: 'display sm' }, 'Earn ', h('em', {}, 'coins')), h('p', { class: 'muted' }, 'Little things that add up fast.')),
    inviteCard(),
    rules,
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Tasks')), !t ? h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel tall' }))) :
      t.tasks.length ? h('div', { class: 'stack' }, t.tasks.map(taskCard)) : emptyState({ ic: 'bolt', title: 'No tasks right now', text: 'Check back soon — the studio adds new ways to earn.' })));
}

function taskCard(t) {
  const state = t.status; // todo | pending | approved | rejected
  const chip = state === 'approved' ? h('span', { class: 'status done' }, icon('check', 14), 'Earned') : state === 'pending' ? h('span', { class: 'status wait' }, 'Waiting') : state === 'rejected' ? h('span', { class: 'status ended' }, 'Not approved') : h('span', { class: 'task-c' }, '+' + t.coins, coin(20));
  return h('button', { class: `task ${state}`, disabled: state !== 'todo', onClick: () => taskSheet(t) },
    h('div', { class: 'task-ic' }, icon(TASK_IC[t.icon] || 'sparkle', 22)),
    h('div', { class: 'grow' }, h('h4', {}, t.title), t.description && h('p', { class: 'muted' }, t.description)), chip);
}

function taskSheet(t) {
  let opened = !!t.opened, wait = opened ? t.wait_s : 15, tick;
  const label = t.icon === 'star' ? 'Open Google reviews' : t.icon === 'instagram' || t.icon === 'camera' ? 'Open Instagram' : 'Open the link';
  const err = h('p', { class: 'form-err', role: 'alert' });
  const inp = (ph, extra = {}) => h('input', { class: 'input', placeholder: ph, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...extra });
  const handle = t.proof === 'code' ? inp('Your Instagram username', { maxlength: 30 }) : t.proof === 'name' ? inp('Your name on the review', { maxlength: 60 }) : null;
  const code = t.proof === 'code' ? inp('Code word from our bio', { maxlength: 20, autocapitalize: 'characters' }) : null;
  const done = h('button', { class: 'btn primary block lg' });
  const paint = () => {
    done.disabled = opened && wait > 0 ? true : false;
    done.textContent = !opened && t.url ? 'Open the link first' : wait > 0 && t.url ? `Do it, then tap done · ${wait}s` : `I’ve done it · +${t.coins}`;
    if (!opened && t.url) done.disabled = true;
  };
  const start = () => { clearInterval(tick); tick = setInterval(() => { wait = Math.max(0, wait - 1); paint(); if (wait <= 0) clearInterval(tick); }, 1000); };
  const onOpen = async () => {
    if (!opened) {
      opened = true; wait = 15; paint(); start();
      try { const r = await rpc('udayan_task_open', { p_token: student.token, p_task_id: t.id }); if (r.ok) { wait = r.wait_s; paint(); } } catch { /* retried on claim */ }
    }
  };
  const how = t.proof === 'code' ? ['Follow us', `Then find the code word in our bio and type it below along with your username.`]
    : t.proof === 'name' ? ['Post your review', 'Then type the name it shows, so the studio can find it and confirm.']
    : ['Do it', t.verify === 'owner' ? 'The studio confirms it, then your coins arrive.' : 'Then tap done.'];
  const steps = [];
  if (t.url) steps.push(h('li', {}, h('span', { class: 'step-n' }, '1'), h('div', { class: 'grow' }, h('b', {}, label), h('a', { class: 'btn ink sm', href: t.url, target: '_blank', rel: 'noopener noreferrer', onClick: onOpen }, 'Open', icon('arrow', 16)))));
  steps.push(h('li', {}, h('span', { class: 'step-n' }, t.url ? '2' : '1'), h('div', { class: 'grow' }, h('b', {}, how[0]), h('small', { class: 'muted' }, how[1]))));
  if (handle) steps.push(h('li', {}, h('span', { class: 'step-n' }, t.url ? '3' : '2'), h('div', { class: 'grow fields' }, h('b', {}, t.proof === 'code' ? 'Prove it' : 'Your review'), handle, code)));
  const close = sheet({ title: t.title, sub: t.description, onClose: () => clearInterval(tick), body: h('div', { class: 'stack' }, h('ol', { class: 'steps' }, steps), err, done) });
  paint(); if (opened && wait > 0) start();
  done.onclick = async () => {
    err.textContent = ''; done.disabled = true;
    try {
      const r = await rpc('udayan_task_claim', { p_token: student.token, p_task_id: t.id, p_code: code ? code.value : null, p_handle: handle ? handle.value : null });
      if (!r.ok) { err.textContent = r.message; if (r.error === 'TOO_FAST') { wait = r.wait_s; start(); } if (r.error === 'NOT_OPENED') { opened = false; } paint(); if (r.error !== 'TOO_FAST' && r.error !== 'NOT_OPENED') done.disabled = false; return; }
      close(); haptic(20);
      if (r.status === 'approved') { toast(`+${r.coins} coins — verified!`, 'win'); confetti($('#balance-pill'), 40); } else { toast('Sent! You’ll get your coins once the studio confirms.', 'win'); }
      S.tasks = null; await reloadMe(); draw();
    } catch (e) { err.textContent = e.message; done.disabled = false; }
  };
}

// ═════════════════════════ play ═════════════════════════
async function loadGames() { try { S.games = await rpc('udayan_games', { p_token: student.token }); if (tab === 'play') draw(); } catch (e) { toast(e.message); } }

const GAMES = [
  { kind: 'music', title: 'What kind of listener are you?', sub: 'Three quick questions about how music moves you.', ic: 'music', g: ['#FFB52E', '#E5382E'] },
  { kind: 'art', title: 'What kind of creator are you?', sub: 'Pick the pictures that feel like you.', ic: 'brush', g: ['#7B5CFF', '#F7791E'] },
  { kind: 'dance', title: 'What’s your dance style?', sub: 'Three quick questions about how you move.', ic: 'dance', g: ['#1FB89A', '#F0452C'] },
];
// games for the student's own interests (joined classes + chosen interests) come first
const myKinds = () => new Set(S.mine ? S.mine.kinds : (S.me?.classes || []).map((c) => c.kind));

function playView() {
  const g = S.games;
  const q = (kind) => g?.quizzes.find((x) => x.quiz === kind);
  const reward = g?.game_coins ?? 5;
  return h('div', { class: 'stack lg' },
    h('div', { class: 'page-head' }, h('h1', { class: 'display sm' }, 'Play & ', h('em', {}, 'discover')), h('p', { class: 'muted' }, `Find the artist within you. Each game can be played once — it earns +${reward} coins and a card you can share.`)),
    h('div', { class: 'stack' }, (() => { const mk = myKinds(); const mine = GAMES.filter((x) => mk.has(x.kind)); return mine.length ? mine : GAMES; })().map((gm) => {
      const s = q(gm.kind); const res = s?.latest ? QUIZZES[gm.kind].results[s.latest] : null;
      return h('button', { class: 'game-card', style: { '--g1': gm.g[0], '--g2': gm.g[1] }, onClick: () => playQuiz(gm.kind, async (r) => { if (r?.ok) { S.games = null; S.history = null; await reloadMe(); } draw(); }, (S.me.student.name || '').split(' ')[0], s?.latest || null) },
        h('div', { class: 'game-ic' }, icon(gm.ic, 28)),
        h('div', { class: 'grow' }, h('h4', {}, gm.title), h('p', {}, res ? `You’re “${res.name}” — tap to see and share your card` : gm.sub)),
        s?.plays ? h('span', { class: 'game-go' }, 'My result') : h('span', { class: 'game-go win' }, '+' + reward, coin(16)));
    })),
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Your results')),
      !g ? h('div', { class: 'skel-wrap' }, [1, 2].map(() => h('div', { class: 'skel' }))) : g.history.length ? h('div', { class: 'card list' }, g.history.map((x) => {
        const r = QUIZZES[x.quiz].results[x.result];
        return h('div', { class: 'row-item' }, h('div', { class: 'ri-ic r-game', style: { background: `linear-gradient(135deg, ${r.grad[0]}, ${r.grad[1]})`, color: '#fff' } }, icon(r.ic, 18)),
          h('div', { class: 'grow' }, h('b', {}, r.name), h('small', { class: 'muted' }, `${x.quiz === 'music' ? 'Listener' : x.quiz === 'dance' ? 'Mover' : 'Creator'} type · ${ago(x.at)}`)),
          x.coins ? h('b', { class: 'delta pos' }, '+' + x.coins) : null);
      })) : emptyState({ ic: 'sparkle', title: 'No games played yet', text: 'Take a minute — you’ll get a shareable card and some coins.' })));
}

// ═════════════════════════ rewards ═════════════════════════
async function loadRewards() { try { S.rewards = await rpc('udayan_rewards', { p_token: student.token }); if (tab === 'rewards') draw(); } catch (e) { toast(e.message); } }

function rewardsView() {
  const r = S.rewards;
  const bal = S.me.balance;
  return h('div', { class: 'stack lg' },
    h('div', { class: 'page-head' }, h('h1', { class: 'display sm' }, 'Your ', h('em', {}, 'rewards')), h('p', { class: 'muted' }, `Never miss a class — win big at 6 months and 1 year. · ${num(bal)} coins (${rupees(bal)})`)),
    loyaltySection(),
    (r && r.vouchers.length) || (S.loyalty && S.loyalty.claims.length) ? h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'My vouchers')), h('div', { class: 'stack' }, [...(S.loyalty ? S.loyalty.claims : []), ...(r ? r.vouchers : [])].map(voucherRow))) : null,
    h('p', { class: 'fine center' }, 'Show your voucher code at the Udayan desk. Rewards are applied at the studio — nothing to pay online.'));
}

// ── 6-month & 1-year loyalty rewards: attend every class of a kind, month after month ──
async function loadLoyalty() { try { S.loyalty = await rpc('udayan_loyalty', { p_token: student.token }); if (tab === 'rewards') draw(); } catch (e) { toast(e.message); } }

function loyaltySection() {
  const L = S.loyalty;
  if (!L) return h('section', { class: 'stack' }, h('div', { class: 'skel tall' }), h('div', { class: 'skel tall' }));
  const rw = (k, m) => L.rewards.find((x) => x.kind === k && x.months === m);
  const mine = Object.fromEntries(L.kinds.map((k) => [k.kind, k]));
  const kinds = ['art', 'music', 'dance'];
  return h('section', { class: 'stack loy' },
    h('div', { class: 'loy-hero' },
      h('div', { class: 'loy-hero-ic' }, icon('trophy', 26)),
      h('div', { class: 'grow' }, h('p', { class: 'eyebrow light' }, 'Loyalty rewards'), h('h2', {}, 'Never miss a class. ', h('em', {}, 'Win big.')),
        h('p', {}, 'Attend every class of your batch each month — 6 months in a row unlocks a reward, a full year unlocks a bigger one.'))),
    h('p', { class: 'fine' }, 'A holiday or a class the studio cancels is marked “excused” by the front desk and never breaks your run. A missed class restarts the count from the next month.'),
    kinds.map((kind) => {
      const k = mine[kind], done = k ? k.streak : 0;
      const tiles = [6, 12].map((m) => {
        const rwd = rw(kind, m); const claimed = k && k.claimed.includes(m); const ready = k && k.ready.includes(m);
        const left = Math.max(0, m - done);
        return h('div', { class: `loy-tile ${claimed ? 'got' : ready ? 'ready' : ''}` },
          h('div', { class: 'loy-medal' }, icon(claimed ? 'check' : m === 12 ? 'crown' : 'gift', 22)),
          h('div', { class: 'loy-tile-t' }, h('small', {}, m === 6 ? '6 MONTHS' : '1 YEAR'), h('b', {}, rwd ? rwd.title : 'Reward')),
          ready ? h('button', { class: 'btn primary sm', onClick: () => claimLoyalty(kind, m) }, 'Claim')
            : claimed ? h('span', { class: 'loy-chip got' }, 'Claimed')
              : h('span', { class: 'loy-chip' }, icon('lock', 12), k ? `${left} to go` : 'Locked'));
      });
      return h('article', { class: `loy-card k-${kind}` },
        h('div', { class: 'loy-card-h' }, h('span', { class: 'loy-ic' }, icon(KIND[kind].ic, 18)), h('h4', {}, KIND[kind].label), k ? h('span', { class: 'loy-streak' }, h('b', {}, done), done === 1 ? ' month perfect' : ' months perfect') : h('span', { class: 'loy-streak dim' }, 'Join a class to start')),
        h('div', { class: 'loy-track', 'aria-hidden': 'true' }, Array.from({ length: 12 }, (_, i) => h('i', { class: `${i < done ? 'past' : i === done && k ? 'now' : ''} ${i === 5 || i === 11 ? 'mile' : ''}` }))),
        k && h('p', { class: `loy-now ${k.missed > 0 ? 'warn' : ''}` }, k.scheduled ? (k.missed > 0 ? `This month: ${k.missed} missed so far — your run restarts next month.` : `This month: ${k.done} of ${k.scheduled} classes done, none missed.`) : 'No classes scheduled this month yet.'),
        h('div', { class: 'loy-tiles' }, tiles));
    }));
}

async function claimLoyalty(kind, months) {
  try {
    const r = await rpc('udayan_loyalty_claim', { p_token: student.token, p_kind: kind, p_months: months });
    if (!r.ok) { toast(r.message, 'warn'); S.loyalty = null; draw(); return; }
    S.loyalty = null; draw();
    const close = sheet({ dark: true, body: h('div', { class: 'welcome center' },
      h('p', { class: 'eyebrow' }, 'Loyalty reward unlocked'), h('h2', { class: 'display sm' }, r.title),
      h('div', { class: 'voucher-code', onClick: () => copyText(r.code, 'Code copied') }, h('small', {}, 'Show this code at the desk'), h('b', {}, r.code), h('span', {}, icon('copy', 14), 'Tap to copy')),
      h('p', { class: 'lede' }, 'You earned this by never missing a class. It stays under Rewards → My vouchers.'),
      h('button', { class: 'btn primary block lg', onClick: () => close() }, 'Done')) });
    confetti($('.voucher-code'), 60); haptic(30);
  } catch (e) { toast(e.message, 'warn'); }
}

function voucherRow(v) {
  return h('div', { class: `voucher ${v.status}` }, h('div', { class: 'grow' }, h('b', {}, v.title), h('small', { class: 'muted' }, ago(v.at))),
    h('code', {}, v.code), h('span', { class: `status ${v.status === 'given' ? 'done' : 'wait'}` }, v.status === 'given' ? 'Collected' : 'Show at desk'));
}

// ═════════════════════════ me ═════════════════════════
async function loadHistory() { try { S.history = await rpc('udayan_history', { p_token: student.token }); if (tab === 'me') draw(); } catch (e) { toast(e.message); } }

function meView() {
  const me = S.me;
  const lv = me.level;
  return h('div', { class: 'stack lg' },
    h('section', { class: 'card profile' }, h('div', { class: 'avatar' }, initials(me.student.name)),
      h('div', { class: 'grow' }, h('h2', {}, me.student.name), h('p', { class: 'muted' }, prettyPhone(me.student.phone))), h('span', { class: 'lvl-chip dark' }, icon('sparkle', 14), lv.name)),
    installButton() && h('div', { class: 'install-wrap' }, installButton()),
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Levels'), h('span', { class: 'muted' }, `${me.count} classes`)),
      h('div', { class: 'card ladder' }, LEVELS.map((l, i) => h('div', { class: `rung ${me.count >= l.at ? 'got' : ''} ${i === lv.idx ? 'cur' : ''}` }, h('i', {}, me.count >= l.at ? icon('check', 14) : null), h('b', {}, l.name), h('small', { class: 'muted' }, l.at ? `${l.at} classes` : 'Start'), l.bonus ? h('span', { class: 'rung-c' }, '+' + l.bonus, coin(14)) : null)))),
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'My classes'), h('button', { class: 'linkbtn', onClick: pickClasses }, 'Edit')),
      me.classes.length ? h('div', { class: 'chips' }, me.classes.map((c) => h('span', { class: `chip k-${c.kind}` }, icon(KIND[c.kind].ic, 14), c.name))) : h('p', { class: 'muted' }, 'No classes picked yet.')),
    h('section', {}, h('div', { class: 'sec-head' }, h('h3', {}, 'Coin history')),
      !S.history ? h('div', { class: 'skel-wrap' }, [1, 2, 3].map(() => h('div', { class: 'skel' }))) : S.history.rows.length ? h('div', { class: 'card list' }, S.history.rows.map(ledgerRow)) : emptyState({ ic: 'sparkle', title: 'No coins yet', text: 'Attend a class to earn your first coins.' })),
    h('button', { class: 'btn ghost block', onClick: async () => { if (await confirmSheet({ title: 'Sign out?', sub: 'You can sign back in with your name and number.', confirm: 'Sign out' })) { student.clear(); S.me = S.tasks = S.rewards = S.history = S.info = S.mine = S.loyalty = S.ref = null; S.shownBalance = null; history.replaceState(null, '', '#/'); loginView(); } } }, icon('logout', 18), 'Sign out'),
    h('p', { class: 'fine center' }, 'Udayan Art & Music Avenue · Solus, Hiranandani Estate, Thane West'));
}

export { ApiError };
