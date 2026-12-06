import { loadConfig } from './api.js';
import { $, mount, h } from './ui.js';
import { renderStudent } from './student.js';
import { renderOwner } from './owner.js';
import { renderShow } from './show.js';
import { renderAdmin } from './admin.js';
import { renderFeedback } from './feedback.js';

let cleanup = null;
let routeKey = '';

export function parse() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { view: parts[0] || 'student', parts, q: new URLSearchParams(query) };
}
export const go = (hash, replace = false) => {
  if (replace) history.replaceState(null, '', hash); else location.hash = hash;
  if (replace) render();
};

async function render() {
  const root = $('#app');
  const r = parse();
  const kind = ['owner', 'show', 'admin', 'feedback'].includes(r.view) ? r.view : 'student';
  document.body.dataset.mode = kind;
  document.body.classList.toggle('night', kind === 'show' || kind === 'feedback');
  const key = kind + ':' + (r.parts[0] === 'owner' ? '' : '');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  routeKey = key;
  window.scrollTo(0, 0);
  const fn = { owner: renderOwner, show: renderShow, admin: renderAdmin, feedback: renderFeedback }[kind] || renderStudent;
  try { cleanup = await fn(root, r); }
  catch (e) {
    console.error(e);
    mount(root, h('div', { class: 'fatal' }, h('h2', {}, 'Something went sideways'), h('p', {}, e.message || 'Please reload.'), h('button', { class: 'btn primary', onClick: () => location.reload() }, 'Reload')));
  }
}

window.addEventListener('hashchange', render);
(async () => {
  await loadConfig();
  if (!location.hash) history.replaceState(null, '', location.pathname + '#/');
  render();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
