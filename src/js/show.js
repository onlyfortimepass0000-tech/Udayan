// Show-night page: a playful 3-question game → gated reveal (name + phone) → result + early-access pass.
import { rpc } from './api.js';
import { h, mount, icon, toast, confetti, haptic, fromSvg, coin } from './ui.js';
import { QUIZZES, score } from './quiz.js';
import { scene } from './art.js';
import { shareAchievement } from './sharecard.js';


// Check-in must never lose a guest: retry transient failures, and if the venue wifi stays down keep the entry on the phone and send it later.
const QKEY = 'ud.capq';
const transient = (e) => e && (e.code === 'OFFLINE' || e.code === 'ERROR' || /Request failed \((5\d\d|429)\)|fetch|network/i.test(e.message || ''));
const readQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const writeQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-20))); } catch { /* private mode */ } };
export async function flushCaptureQueue() {
  const q = readQ(); if (!q.length) return;
  const left = [];
  for (const params of q) { try { const r = await rpc('udayan_capture', params); if (!r.ok && !/BAD_/.test(r.error || '')) left.push(params); } catch (e) { if (transient(e)) left.push(params); } }
  writeQ(left);
}
async function captureSafe(params) {
  let last;
  for (let i = 0; i < 3; i++) {
    try { return await rpc('udayan_capture', params); } catch (e) { last = e; if (!transient(e)) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); }
  }
  if (transient(last)) { writeQ([...readQ(), params]); return { ok: true, queued: true, already: false }; }
  throw last;
}
window.addEventListener('online', () => { flushCaptureQueue(); });

export async function renderShow(root, route) {
  const code = (route.parts[1] || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  mount(root, h('div', { class: 'show boot' }, h('div', { class: 'stage-lights' }), h('div', { class: 'boot-mark' }, h('img', { src: '/assets/logo-light.png', alt: 'Udayan', height: 46, style: { height: '46px' } }))));
  flushCaptureQueue();
  let info = { found: false, kind: 'music', instagram: '', whatsapp: '' };
  try { info = await rpc('udayan_show_info', { p_code: code }); } catch { /* still playable */ }
  const kind = info.kind === 'art' ? 'art' : 'music';
  const quiz = QUIZZES[kind];
  const store = `ud.show.${code || '-'}`;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(store) || 'null'); } catch { /* ignore */ }
  const st = { step: saved ? (saved.key ? 'result' : 'in') : 'checkin', i: 0, answers: [], picked: null, who: saved, dir: 1 };
  let alive = true;

  const draw = () => {
    if (!alive) return;
    const view = st.step === 'checkin' ? checkin() : st.step === 'in' ? checkedIn() : st.step === 'intro' ? intro() : st.step === 'q' ? question() : st.step === 'gate' ? gate() : result();
    mount(root, h('div', { class: `show step-${st.step}` }, h('div', { class: 'stage-lights', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', { class: 'grain', 'aria-hidden': 'true' }), top(), view));
    if (st.step === 'result' && st.fresh) { st.fresh = false; setTimeout(() => confetti(document.querySelector('.rc-ic'), 60), 300); haptic(25); }
  };

  const top = () => h('header', { class: 'show-top' }, h('img', { src: '/assets/logo-light.png', alt: 'Udayan Art & Music Avenue', height: 34, style: { height: '34px', width: 'auto' } }),
    info.found ? h('span', { class: 'live-pill' }, h('i'), `Live · ${info.artist}`) : h('span', { class: 'live-pill' }, h('i'), 'Live at Udayan'));

  // ── fast check-in: name + phone is the attendance for this programme; the game is optional afterwards ──
  const checkin = () => {
    const name = h('input', { class: 'input dark', name: 'name', autocomplete: 'name', placeholder: 'Your name', maxlength: 60, 'aria-label': 'Your name' });
    const phone = h('input', { class: 'input dark', name: 'tel', type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', placeholder: 'Mobile number', maxlength: 18, 'aria-label': 'Mobile number' });
    const err = h('p', { class: 'form-err', role: 'alert' });
    const btn = h('button', { class: 'btn primary block lg', type: 'submit' }, icon('check', 18), 'I’m here — check me in');
    const form = h('form', { class: 'stack', novalidate: true, onSubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      const nm = name.value.trim(); const ph = phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
      if (nm.length < 2) { err.textContent = 'Add your name.'; return name.focus(); }
      if (!/^[6-9]\d{9}$/.test(ph)) { err.textContent = 'Enter a valid 10-digit mobile number.'; return phone.focus(); }
      btn.disabled = true; btn.classList.add('busy');
      try {
        const res = await captureSafe({ p_code: code || null, p_name: nm, p_phone: ph, p_answers: null, p_result: null, p_consent: true });
        if (!res.ok) { err.textContent = res.message || 'Something is off — try again.'; btn.disabled = false; btn.classList.remove('busy'); return; }
        st.who = { name: nm, phone: ph, key: res.result || null, already: res.already };
        try { localStorage.setItem(store, JSON.stringify(st.who)); } catch { /* private mode */ }
        st.step = 'in'; st.fresh = true; haptic(25); draw();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.classList.remove('busy'); }
    } }, h('label', { class: 'field dark' }, name), h('label', { class: 'field dark' }, h('div', { class: 'phone-wrap dark' }, h('b', {}, '+91'), phone)), err, btn,
    h('p', { class: 'fine dark center' }, 'By continuing you agree that Udayan may message you on WhatsApp / SMS about shows, workshops and your feedback. Reply STOP anytime. We never share your number.'));
    return h('main', { class: 'show-main gate' },
      h('p', { class: 'eyebrow light rise' }, info.found ? `Tonight · ${info.artist}` : 'Tonight at Udayan'),
      h('h1', { class: 'display xl rise', style: { '--d': '70ms' } }, 'Welcome — ', h('em', {}, 'check in')),
      h('p', { class: 'lede rise', style: { '--d': '140ms' } }, 'Just your name and number. That marks you present — and you can play a quick game after.'),
      h('div', { class: 'rise', style: { '--d': '200ms' } }, form));
  };
  const checkedIn = () => {
    const first = st.who.name.split(' ')[0];
    return h('main', { class: 'show-main intro' },
      h('div', { class: 'fb-done rise' }, icon('check', 40)),
      h('p', { class: 'eyebrow light rise' }, st.who.already ? 'Already checked in' : 'You’re checked in'),
      h('h1', { class: 'display xl rise', style: { '--d': '80ms' } }, `Welcome, `, h('em', {}, first)),
      h('p', { class: 'lede rise', style: { '--d': '140ms' } }, `Your attendance${info.found ? ` for ${info.artist}’s show` : ''} is recorded. Enjoy the evening — we’ll WhatsApp you a quick feedback link afterwards.`),
      st.who.key
        ? h('button', { class: 'btn primary block lg rise', style: { '--d': '220ms' }, onClick: () => { st.step = 'result'; draw(); } }, 'See my result', icon('arrow', 20))
        : h('button', { class: 'btn primary block lg rise', style: { '--d': '220ms' }, onClick: () => { st.step = 'intro'; draw(); } }, 'Play the game', icon('arrow', 20)),
      st.who.key && h('p', { class: 'fine dark center rise', style: { '--d': '260ms' } }, 'The game can be played once per number — this is your saved result.'),
      info.instagram && h('a', { class: 'btn glass block rise', style: { '--d': '280ms' }, href: `https://instagram.com/${info.instagram}`, target: '_blank', rel: 'noopener noreferrer' }, icon('instagram', 18), 'Follow us'));
  };

  // ── intro ──
  const intro = () => h('main', { class: 'show-main intro' },
    h('p', { class: 'eyebrow light rise', style: { '--d': '0ms' } }, info.found ? `Tonight · ${info.artist}` : 'Tonight at Udayan'),
    h('h1', { class: 'display xl rise', style: { '--d': '80ms' } }, 'Find the ', h('em', {}, 'artist'), ' within you'),
    h('p', { class: 'lede rise', style: { '--d': '160ms' } }, `Three quick questions, twenty seconds. Discover what kind of ${quiz.noun} you are — and unlock `, h('b', {}, 'early access'), ' to our next show.'),
    h('div', { class: 'preview-orbs rise', style: { '--d': '220ms' }, 'aria-hidden': 'true' }, Object.values(quiz.results).map((r) => h('span', { style: { '--g1': r.grad[0], '--g2': r.grad[1] } }, icon(r.ic, 22)))),
    h('button', { class: 'btn primary block lg rise', style: { '--d': '280ms' }, onClick: () => { st.step = 'q'; st.i = 0; st.answers = []; st.picked = null; draw(); } }, 'Start the game', icon('arrow', 20)),
    h('ul', { class: 'perks rise', style: { '--d': '340ms' } }, [['sparkle', `Your ${quiz.noun} type`], ['ticket', 'Early access pass'], ['gift', 'Free trial class']].map(([ic, t]) => h('li', {}, icon(ic, 16), t))));

  // ── questions ──
  const question = () => {
    const q = quiz.questions[st.i];
    return h('main', { class: 'show-main q' },
      h('div', { class: 'qprog', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': quiz.questions.length, 'aria-valuenow': st.i + 1 },
        quiz.questions.map((_, i) => h('i', { class: i < st.i ? 'done' : i === st.i ? 'now' : '' }))),
      h('div', { class: 'qhead' },
        st.i > 0 ? h('button', { class: 'qback', 'aria-label': 'Previous question', onClick: () => { st.i -= 1; st.answers.pop(); st.picked = null; draw(); } }, icon('back', 18)) : h('span', { class: 'qback ghosted' }),
        h('span', { class: 'qcount' }, `Question ${st.i + 1} of ${quiz.questions.length}`)),
      h('h2', { class: 'display qprompt rise' }, q.prompt),
      h('div', { class: `opts n${q.options.length}` }, q.options.map((o, idx) => h('button', { class: `opt rise ${st.picked === o.key ? 'on' : ''}`, style: { '--d': 60 + idx * 70 + 'ms' }, 'aria-label': o.label, onClick: (e) => pick(o, e.currentTarget) },
        h('div', { class: 'opt-art' }, o.scene ? fromSvg(scene(o.scene)) : o.orb ? fromSvg(scene('orb', o.orb[0], o.orb[1])) : h('div', { class: 'opt-ic' }, icon(o.icon, 38))),
        h('span', { class: 'opt-label' }, o.label)))));
  };
  // the result is stored against this number — one play per number, ever; the server may answer with the earlier result
  const savePlay = (k, picks) => {
    captureSafe({ p_code: code || null, p_name: st.who.name, p_phone: st.who.phone, p_answers: { picks }, p_result: k, p_consent: true })
      .then((res) => { if (res && res.result && res.result !== st.who.key) { st.who.key = res.result; try { localStorage.setItem(store, JSON.stringify(st.who)); } catch { /* private mode */ } draw(); } })
      .catch(() => { /* kept for later by captureSafe */ });
  };
  const pick = (o, el) => {
    if (st.picked) return;
    st.picked = o.key; haptic(14);
    el.classList.add('on');
    document.querySelectorAll('.opt').forEach((b) => b !== el && b.classList.add('dim'));
    setTimeout(() => {
      st.answers.push(o.key); st.picked = null;
      if (st.i + 1 < quiz.questions.length) { st.i += 1; } else if (st.who) { const k = score(kind, st.answers).key; st.who.key = k; try { localStorage.setItem(store, JSON.stringify(st.who)); } catch { /* private mode */ } st.step = 'result'; st.fresh = true; savePlay(k, st.answers.slice()); } else { st.step = 'gate'; }
      draw();
    }, 420);
  };

  // ── gate (value first, then ask) ──
  const gate = () => {
    const { result: r } = score(kind, st.answers);
    const name = h('input', { class: 'input dark', name: 'name', autocomplete: 'name', placeholder: 'Your name', maxlength: 60, 'aria-label': 'Your name' });
    const phone = h('input', { class: 'input dark', name: 'tel', type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', placeholder: 'Mobile number', maxlength: 18, 'aria-label': 'Mobile number' });
    const err = h('p', { class: 'form-err', role: 'alert' });
    const btn = h('button', { class: 'btn primary block lg', type: 'submit' }, icon('lock', 18), `Reveal my ${quiz.noun} type`);
    const form = h('form', { class: 'stack', novalidate: true, onSubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      const nm = name.value.trim(); const ph = phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
      if (nm.length < 2) { err.textContent = 'Add your name so we can put it on your card.'; return name.focus(); }
      if (!/^[6-9]\d{9}$/.test(ph)) { err.textContent = 'Enter a valid 10-digit mobile number.'; return phone.focus(); }
      btn.disabled = true; btn.classList.add('busy');
      try {
        const res = await captureSafe({ p_code: code || null, p_name: nm, p_phone: ph, p_answers: { picks: st.answers }, p_result: score(kind, st.answers).key, p_consent: true });
        if (!res.ok) { err.textContent = res.message || 'Something is off — try again.'; btn.disabled = false; btn.classList.remove('busy'); return; }
        st.who = { name: nm, phone: ph, key: score(kind, st.answers).key, already: res.already };
        try { localStorage.setItem(store, JSON.stringify(st.who)); } catch { /* private mode */ }
        st.step = 'result'; st.fresh = true;
        if (res.already) toast('Welcome back — you’re already on the early-access list.');
        draw();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.classList.remove('busy'); }
    } },
    h('label', { class: 'field dark' }, name), h('label', { class: 'field dark' }, h('div', { class: 'phone-wrap dark' }, h('b', {}, '+91'), phone)), err, btn,
    h('p', { class: 'fine dark center' }, 'By continuing you agree that Udayan may message you on WhatsApp / SMS about shows, workshops and classes. Reply STOP anytime. We never share your number.'));
    return h('main', { class: 'show-main gate' },
      h('div', { class: 'locked-card rise', style: { '--g1': r.grad[0], '--g2': r.grad[1] }, 'aria-hidden': 'true' },
        h('div', { class: 'lc-shine' }), h('div', { class: 'lc-ic' }, icon('lock', 30)), h('p', { class: 'eyebrow light' }, `Your ${quiz.noun} type`), h('div', { class: 'lc-bars' }, h('i'), h('i'), h('i'))),
      h('h2', { class: 'display sm rise', style: { '--d': '90ms' } }, `Your ${quiz.noun} type is `, h('em', {}, 'ready')),
      h('p', { class: 'lede rise', style: { '--d': '140ms' } }, 'Where should we send it — and your early-access pass to the next show?'),
      h('div', { class: 'rise', style: { '--d': '200ms' } }, form),
      h('ul', { class: 'perks col rise', style: { '--d': '260ms' } }, [`Your ${quiz.noun} type, on a shareable card`, 'Early access to our next show', 'A free trial class, on us'].map((t) => h('li', {}, icon('check', 16), t))));
  };

  // ── result ──
  const result = () => {
    const who = st.who;
    const rq = QUIZZES.music.results[who.key] ? QUIZZES.music : QUIZZES.art.results[who.key] ? QUIZZES.art : quiz;
    const rkind = rq === QUIZZES.art ? 'art' : 'music';
    const r = rq.results[who.key] || Object.values(rq.results)[0];
    const first = who.name.split(' ')[0];
    const wa = info.whatsapp ? `https://wa.me/${info.whatsapp}?text=${encodeURIComponent(`Hi Udayan! I'm ${who.name}.${info.found ? ` I came to ${info.artist}'s show.` : ''} The quiz said I'm "${r.name}" — I'd love to book ${r.cta}.`)}` : null;
    const link = `${location.origin}/#/show`;
    const share = () => shareAchievement({ r, noun: rq.noun, first, link });
    return h('main', { class: 'show-main result' },
      h('article', { class: 'result-card rise', style: { '--g1': r.grad[0], '--g2': r.grad[1] } },
        h('div', { class: 'rc-top' }, h('span', {}, `Your ${rq.noun} type`), h('img', { src: '/assets/logo-light.png', alt: '', height: 22, style: { height: '22px', width: 'auto' } })),
        h('div', { class: 'rc-ic' }, icon(r.ic, 38)),
        h('h2', { class: 'display rc-name' }, r.name),
        h('p', { class: 'rc-tag' }, `“${r.tagline}”`),
        h('p', { class: 'rc-blurb' }, r.blurb),
        h('div', { class: 'rc-traits' }, r.traits.map((t) => h('span', {}, t)))),
      h('section', { class: 'pass rise', style: { '--d': '120ms' } },
        h('div', { class: 'pass-main' }, h('p', { class: 'eyebrow light' }, 'Early access pass'), h('h3', { class: 'display sm' }, `${first}, you’re on the list`),
          h('p', { class: 'muted-l' }, 'We’ll WhatsApp you the date before tickets open to everyone.')),
        h('div', { class: 'pass-stub' }, h('small', {}, 'Next show'), h('b', {}, `+91 ••••• ••${who.phone.slice(-3)}`), coin(22))),
      h('section', { class: 'match rise', style: { '--d': '200ms' } },
        h('div', { class: 'match-ic' }, icon(rkind === 'art' ? 'brush' : 'music', 22)),
        h('div', { class: 'grow' }, h('p', { class: 'eyebrow light' }, 'Your match at Udayan'), h('h4', {}, r.match), h('p', { class: 'muted-l' }, 'Try a class free — no commitment.')),
        wa && h('a', { class: 'btn primary sm', href: wa, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'Book trial')),
      h('div', { class: 'row gap rise', style: { '--d': '260ms' } },
        h('button', { class: 'btn glass grow', onClick: share }, icon('share', 18), 'Share my achievement'),
        info.instagram && h('a', { class: 'btn glass grow', href: `https://instagram.com/${info.instagram}`, target: '_blank', rel: 'noopener noreferrer' }, icon('instagram', 18), 'Follow us')),
      h('button', { class: 'linkbtn light center', onClick: () => { try { localStorage.removeItem(store); } catch { /* ignore */ } st.who = null; st.step = 'checkin'; st.answers = []; draw(); } }, 'Not you? Check in again'),
      h('p', { class: 'fine dark center' }, 'Udayan Art & Music Avenue · Solus, Hiranandani Estate, Thane West'));
  };

  draw();
  return () => { alive = false; };
}
