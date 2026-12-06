// Public feedback page opened from the WhatsApp link the studio sends event guests: stars + one comment.
import { rpc } from './api.js';
import { h, mount, icon, toast, haptic, confetti } from './ui.js';

export async function renderFeedback(root, route) {
  const code = (route.parts[1] || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const shell = (...kids) => mount(root, h('div', { class: 'show fb' }, h('div', { class: 'stage-lights', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', { class: 'grain', 'aria-hidden': 'true' }),
    h('header', { class: 'show-top' }, h('img', { src: '/assets/logo-light.png', alt: 'Udayan', height: 34, style: { height: '34px', width: 'auto' } })), h('main', { class: 'show-main' }, ...kids)));
  shell(h('p', { class: 'lede' }, 'Loading…'));
  let info = { found: false };
  try { info = await rpc('udayan_feedback_info', { p_code: code }); } catch { /* shown below */ }
  if (!info.found) return shell(h('h1', { class: 'display sm' }, 'This link has expired'), h('p', { class: 'lede' }, 'Ask the studio for a fresh feedback link.'));
  if (info.done) return shell(h('h1', { class: 'display sm' }, 'Thank you, ', h('em', {}, info.name.split(' ')[0])), h('p', { class: 'lede' }, 'We already have your feedback — it really helps.'));
  let stars = 0;
  const row = h('div', { class: 'fb-stars', role: 'radiogroup', 'aria-label': 'Rating' });
  const paint = () => row.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: n <= stars ? 'on' : '', role: 'radio', 'aria-checked': n === stars, 'aria-label': `${n} star${n > 1 ? 's' : ''}`, onClick: () => { stars = n; haptic(10); paint(); } }, icon('star', 38))));
  paint();
  const note = h('textarea', { class: 'input dark', rows: 3, maxlength: 500, placeholder: 'Anything you want to tell us? (optional)', 'aria-label': 'Comment' });
  const err = h('p', { class: 'form-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary block lg', type: 'button' }, 'Send feedback');
  btn.onclick = async () => {
    err.textContent = ''; if (!stars) { err.textContent = 'Tap a star rating first.'; return; }
    btn.disabled = true;
    try {
      const r = await rpc('udayan_feedback_public', { p_code: code, p_stars: stars, p_comment: note.value });
      if (!r.ok) { err.textContent = r.message; btn.disabled = false; return; }
      shell(h('div', { class: 'fb-done' }, icon('check', 40)), h('h1', { class: 'display sm' }, 'Thank you, ', h('em', {}, info.name.split(' ')[0]), '!'), h('p', { class: 'lede' }, 'Your feedback helps us make the next one better. See you soon at Udayan.'));
      confetti(document.querySelector('.fb-done'), 50);
    } catch (e) { err.textContent = e.message; btn.disabled = false; }
  };
  shell(h('p', { class: 'eyebrow light' }, info.show), h('h1', { class: 'display sm' }, `How was it, `, h('em', {}, info.name.split(' ')[0]), '?'),
    h('p', { class: 'lede' }, info.artist ? `You came to ${info.artist}'s show. Rate your evening — it takes 10 seconds.` : 'Rate your visit — it takes 10 seconds.'), row, note, err, btn);
  return () => {};
}
