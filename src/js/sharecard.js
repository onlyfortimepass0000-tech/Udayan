// "Achievement unlocked" share card: a 1080×1350 image with my result + a locked "your turn" card and a QR to reveal theirs.
import qrcode from 'qrcode-generator';
import { icon, toast } from './ui.js';

const W = 1080, H = 1350;
const img = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
const svgImg = (name, size, color = '#fff') => {
  const el = icon(name, size); el.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); el.setAttribute('stroke-width', '1.7');
  return img('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(el.outerHTML.replace(/currentColor/g, color)));
};
const rr = (x, a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
function wrap(x, text, maxW) {
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line); return lines;
}

export async function makeCard({ r, noun, first, link }) {
  try { await document.fonts.load('600 64px Fraunces'); await document.fonts.load('600 30px "DM Sans"'); } catch { /* ignore */ }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  // night backdrop + coloured glows from the result
  const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#171227'); bg.addColorStop(1, '#0B0914'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  for (const [cx, cy, c] of [[200, 250, r.grad[0]], [900, 760, r.grad[1]]]) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, 520); g.addColorStop(0, c + '66'); g.addColorStop(1, c + '00'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  const [logo, ic, lock] = await Promise.all([img('/assets/logo-light.png'), svgImg(r.ic, 150), svgImg('lock', 56)]);
  if (logo) { const w = 250, hh = (logo.height / logo.width) * w; x.drawImage(logo, 70, 62, w, hh); }
  // badge
  x.font = '700 26px "DM Sans", sans-serif'; const label = 'ACHIEVEMENT UNLOCKED'; const lw = x.measureText(label).width + 60;
  rr(x, W - 70 - lw, 70, lw, 54, 27); x.fillStyle = 'rgba(255,255,255,.1)'; x.fill(); x.strokeStyle = 'rgba(255,200,90,.7)'; x.lineWidth = 2; x.stroke();
  x.fillStyle = '#FFD98A'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, W - 70 - lw / 2, 98);

  // hero card
  const cx0 = 70, cy0 = 205, cw = W - 140, ch = 620;
  const g = x.createLinearGradient(cx0, cy0, cx0 + cw, cy0 + ch); g.addColorStop(0, r.grad[0]); g.addColorStop(1, r.grad[1]);
  x.save(); x.shadowColor = r.grad[1] + 'AA'; x.shadowBlur = 60; x.shadowOffsetY = 24; rr(x, cx0, cy0, cw, ch, 56); x.fillStyle = g; x.fill(); x.restore();
  const sh = x.createLinearGradient(cx0, cy0, cx0, cy0 + ch); sh.addColorStop(0, 'rgba(255,255,255,.28)'); sh.addColorStop(.5, 'rgba(255,255,255,0)'); rr(x, cx0, cy0, cw, ch, 56); x.fillStyle = sh; x.fill();
  rr(x, cx0 + 50, cy0 + 50, 190, 190, 56); x.fillStyle = 'rgba(255,255,255,.2)'; x.fill(); if (ic) x.drawImage(ic, cx0 + 50 + 20, cy0 + 50 + 20, 150, 150);
  x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 28px "DM Sans", sans-serif';
  x.fillText(`${first.toUpperCase()}’S ${noun.toUpperCase()} TYPE`, cx0 + 270, cy0 + 120);
  x.fillStyle = '#fff'; x.font = '600 76px Fraunces, serif';
  const nameLines = wrap(x, r.name, cw - 100); nameLines.slice(0, 2).forEach((l, i) => x.fillText(l, cx0 + 50, cy0 + 330 + i * 84));
  const ty = cy0 + 330 + (Math.min(nameLines.length, 2) - 1) * 84 + 70;
  x.font = 'italic 400 36px Fraunces, serif'; x.fillStyle = 'rgba(255,255,255,.95)'; wrap(x, `“${r.tagline}”`, cw - 100).slice(0, 2).forEach((l, i) => x.fillText(l, cx0 + 50, ty + i * 48));
  // trait chips
  x.font = '700 27px "DM Sans", sans-serif'; let px = cx0 + 50; const py = cy0 + ch - 100;
  for (const t of r.traits) { const w = x.measureText(t).width + 44; rr(x, px, py, w, 56, 28); x.fillStyle = 'rgba(15,10,25,.32)'; x.fill(); x.fillStyle = '#fff'; x.fillText(t, px + 22, py + 37); px += w + 14; }

  // locked "your turn" card + QR
  const ly = cy0 + ch + 40, lh = 330;
  rr(x, 70, ly, W - 140, lh, 48); x.fillStyle = 'rgba(255,255,255,.06)'; x.fill(); x.setLineDash([14, 12]); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 3; x.stroke(); x.setLineDash([]);
  if (lock) x.drawImage(lock, 120, ly + 52, 56, 56);
  x.fillStyle = '#FFD98A'; x.font = '700 26px "DM Sans", sans-serif'; x.fillText('NOW IT’S YOUR TURN', 196, ly + 92);
  x.fillStyle = '#fff'; x.font = '600 64px Fraunces, serif'; x.fillText('What’s yours?', 120, ly + 190);
  x.fillStyle = 'rgba(255,255,255,.75)'; x.font = '500 30px "DM Sans", sans-serif'; x.fillText(`Your ${noun} type: ???`, 120, ly + 245);
  x.fillText('Scan · 3 questions · reveal it', 120, ly + 288);
  // QR
  const q = qrcode(0, 'M'); q.addData(link); q.make(); const n = q.getModuleCount(), qs = 230, cell = Math.floor(qs / n), real = cell * n, qx = W - 70 - 40 - real - 20, qy = ly + (lh - real - 40) / 2;
  rr(x, qx - 20, qy - 20, real + 40, real + 40, 28); x.fillStyle = '#fff'; x.fill(); x.fillStyle = '#17122A';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) x.fillRect(qx + j * cell, qy + i * cell, cell, cell);

  x.textAlign = 'center'; x.fillStyle = 'rgba(255,255,255,.55)'; x.font = '500 26px "DM Sans", sans-serif';
  x.fillText('Udayan Art & Music Avenue · Solus, Hiranandani Estate, Thane West', W / 2, H - 44);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}

export async function shareAchievement({ r, noun, first, link }) {
  const text = `I unlocked “${r.name}” at Udayan 🏆 What’s your ${noun} type? Reveal yours:`;
  let blob = null;
  try { blob = await makeCard({ r, noun, first: first || 'My', link }); } catch (e) { console.error(e); }
  const file = blob ? new File([blob], 'my-udayan-card.png', { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${link}`, title: 'My Udayan achievement' }); return; }
    if (navigator.share) { await navigator.share({ title: 'My Udayan achievement', text, url: link }); }
    else throw new Error('no share');
  } catch (e) {
    if (e?.name === 'AbortError') return;
    if (blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'my-udayan-card.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Card saved — post it to your story and tag us'); }
    try { await navigator.clipboard.writeText(`${text} ${link}`); } catch { /* ignore */ }
  }
}
