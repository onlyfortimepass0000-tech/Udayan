// In-app game: the same "find the artist within you" quizzes, played from a student's wallet (+coins on first play).
import { rpc, student } from './api.js';
import { h, mount, icon, toast, confetti, haptic, fromSvg, coin } from './ui.js';
import { QUIZZES, score } from './quiz.js';
import { scene } from './art.js';
import { shareAchievement } from './sharecard.js';

export function playQuiz(kind, onDone, firstName = '', savedKey = null) {
  const quiz = QUIZZES[kind];
  const back = h('div', { class: 'game-overlay' });
  document.body.appendChild(back);
  document.body.classList.add('noscroll', 'night');
  const st = savedKey && quiz.results[savedKey] ? { step: 'result', i: 0, answers: [], picked: null, res: { key: savedKey, ok: true, already: true, coins: 0 } } : { step: 'intro', i: 0, answers: [], picked: null, res: null };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    back.remove(); document.body.classList.remove('noscroll', 'night');
    onDone?.(st.res);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);

  const draw = () => {
    const view = st.step === 'intro' ? intro() : st.step === 'q' ? question() : result();
    mount(back, h('div', { class: `show step-${st.step} k-${kind}` }, h('div', { class: 'stage-lights', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', { class: 'grain', 'aria-hidden': 'true' }),
      h('header', { class: 'show-top' }, h('img', { src: '/assets/logo-light.png', alt: 'Udayan', height: 34, style: { height: '34px', width: 'auto' } }),
        h('button', { class: 'game-x', 'aria-label': 'Close game', onClick: close }, icon('x', 20))), view));
  };

  const intro = () => h('main', { class: 'show-main intro' },
    h('p', { class: 'eyebrow light rise' }, 'Udayan game'),
    h('h1', { class: 'display xl rise', style: { '--d': '80ms' } }, 'Find the ', h('em', {}, 'artist'), ' within you'),
    h('p', { class: 'lede rise', style: { '--d': '160ms' } }, `Three quick questions. Discover what kind of ${quiz.noun} you are — you can play each game once, and your first play earns coins.`),
    h('div', { class: 'preview-orbs rise', style: { '--d': '220ms' }, 'aria-hidden': 'true' }, Object.values(quiz.results).map((r) => h('span', { style: { '--g1': r.grad[0], '--g2': r.grad[1] } }, icon(r.ic, 22)))),
    h('button', { class: 'btn primary block lg rise', style: { '--d': '280ms' }, onClick: () => { st.step = 'q'; st.i = 0; st.answers = []; st.picked = null; draw(); } }, 'Start', icon('arrow', 20)));

  const question = () => {
    const q = quiz.questions[st.i];
    return h('main', { class: 'show-main q' },
      h('div', { class: 'qprog', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': quiz.questions.length, 'aria-valuenow': st.i + 1 }, quiz.questions.map((_, i) => h('i', { class: i < st.i ? 'done' : i === st.i ? 'now' : '' }))),
      h('div', { class: 'qhead' }, st.i > 0 ? h('button', { class: 'qback', 'aria-label': 'Previous question', onClick: () => { st.i -= 1; st.answers.pop(); st.picked = null; draw(); } }, icon('back', 18)) : h('span', { class: 'qback ghosted' }), h('span', { class: 'qcount' }, `Question ${st.i + 1} of ${quiz.questions.length}`)),
      h('h2', { class: 'display qprompt rise' }, q.prompt),
      h('div', { class: `opts n${q.options.length}` }, q.options.map((o, idx) => h('button', { class: `opt rise ${st.picked === o.key ? 'on' : ''}`, style: { '--d': 60 + idx * 70 + 'ms' }, 'aria-label': o.label, onClick: (e) => pick(o, e.currentTarget) },
        h('div', { class: 'opt-art' }, o.scene ? fromSvg(scene(o.scene)) : o.orb ? fromSvg(scene('orb', o.orb[0], o.orb[1])) : h('div', { class: 'opt-ic' }, icon(o.icon, 38))),
        h('span', { class: 'opt-label' }, o.label)))));
  };
  const pick = (o, el) => {
    if (st.picked) return;
    st.picked = o.key; haptic(14); el.classList.add('on');
    back.querySelectorAll('.opt').forEach((b) => b !== el && b.classList.add('dim'));
    setTimeout(async () => {
      st.answers.push(o.key); st.picked = null;
      if (st.i + 1 < quiz.questions.length) { st.i += 1; return draw(); }
      const { key } = score(kind, st.answers);
      st.res = { key, coins: 0, first: false, pending: true };
      st.step = 'result'; st.fresh = true; draw();
      try {
        const r = await rpc('udayan_game_play', { p_token: student.token, p_quiz: kind, p_result: key, p_answers: { picks: st.answers } });
        st.res = { ...r, key: r.already && r.result ? r.result : key, pending: false };
        if (r.ok && r.coins) setTimeout(() => confetti(back.querySelector('.rc-ic'), 60), 150);
      } catch (e) { st.res = { key, ok: false, pending: false, message: e.message }; toast(e.message, 'warn'); }
      draw();
    }, 420);
  };

  const result = () => {
    const r = quiz.results[st.res.key];
    const banner = st.res.pending ? h('div', { class: 'game-reward wait' }, 'Saving your result…')
      : st.res.ok && st.res.coins ? h('div', { class: 'game-reward win' }, coin(26), h('b', {}, `+${st.res.coins} coins`), h('span', {}, 'for your first play'))
      : st.res.ok ? h('div', { class: 'game-reward' }, h('span', {}, 'Each game can be played once — this is your saved result. Share it with your friends!'))
      : h('div', { class: 'game-reward wait' }, st.res.message || 'Could not save this result.');
    return h('main', { class: 'show-main result' },
      h('article', { class: 'result-card rise', style: { '--g1': r.grad[0], '--g2': r.grad[1] } },
        h('div', { class: 'rc-top' }, h('span', {}, `Your ${quiz.noun} type`), h('img', { src: '/assets/logo-light.png', alt: '', height: 22, style: { height: '22px', width: 'auto' } })),
        h('div', { class: 'rc-ic' }, icon(r.ic, 38)), h('h2', { class: 'display rc-name' }, r.name), h('p', { class: 'rc-tag' }, `“${r.tagline}”`), h('p', { class: 'rc-blurb' }, r.blurb),
        h('div', { class: 'rc-traits' }, r.traits.map((t) => h('span', {}, t)))),
      banner,
      h('div', { class: 'row gap rise', style: { '--d': '160ms' } },
        h('button', { class: 'btn glass grow', onClick: () => shareAchievement({ r, noun: quiz.noun, first: firstName || 'My', link: `${location.origin}/#/show` }) }, icon('share', 18), 'Share achievement'),
        h('button', { class: 'btn primary grow', onClick: close }, 'Done')),
      null);
  };

  draw();
  return close;
}
