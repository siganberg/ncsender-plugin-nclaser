// A short wordless hint drawn over Calibrate's grid when it opens: a pointer
// visits a too-light cell and a too-dark one (each lights up as it hovers),
// then taps a middle one, which stays picked for a moment, and everything
// fades out, leaving the grid as it was. It never takes clicks.
//
// targets: three boxes {x, y, w, h} in the svg's units (the last is "the
// best"); view: the viewBox {x, y, w, h}; begin: when to start, in the svg's
// own timeline (a time in the past joins the hint where it would be by now).

export const HINT_SECONDS = 6;

const f2 = (v) => (Math.round(v * 100) / 100).toString();

function anim(attr, pts, begin, extra = '') {
  const T = HINT_SECONDS;
  const times = pts.map((p) => f2(Math.min(1, Math.max(0, p[0] / T)))).join(';');
  const tag = extra.includes('type=') ? 'animateTransform' : 'animate';
  return `<${tag} attributeName="${attr}" ${extra} dur="${T}s" begin="${f2(begin)}s" fill="freeze" keyTimes="${times}" values="${pts.map((p) => p[1]).join(';')}"/>`;
}

export function pickHint(targets, view, begin) {
  if (!targets || targets.length < 3) return '';
  const [a, b, c] = targets;
  const mid = (t) => [t.x + t.w / 2, t.y + t.h / 2];
  const s = Math.max(view.w, view.h) / 13; // pointer size
  const sw = Math.max(view.w, view.h) / 300;
  const start = [view.x + view.w * 0.92, view.y + view.h * 0.98];
  const [A, B, C] = [mid(a), mid(b), mid(c)];
  const P = (p) => `${f2(p[0])},${f2(p[1])}`;
  // where the pointer is: enter, A, B, C (tap), stay, leave
  const move = anim('transform', [[0, P(start)], [1.0, P(A)], [1.6, P(A)], [2.3, P(B)], [2.9, P(B)], [3.6, P(C)], [6, P(C)]], begin, 'type="translate"');
  const tap = anim('transform', [[0, '1'], [3.9, '1'], [4.05, '0.82'], [4.25, '1'], [6, '1']], begin, 'type="scale"');
  const showPointer = anim('opacity', [[0, 0], [0.3, 1], [4.9, 1], [5.6, 0], [6, 0]], begin);
  const ring = (t, on, off, strong) => `<rect x="${f2(t.x - sw * 1.5)}" y="${f2(t.y - sw * 1.5)}" width="${f2(t.w + sw * 3)}" height="${f2(t.h + sw * 3)}" rx="${f2(sw * 2)}"
      fill="var(--color-accent)" fill-opacity="${strong ? 0.18 : 0.08}" stroke="var(--color-accent)" stroke-width="${f2(sw * 2.5)}" opacity="0">${
    anim('opacity', strong ? [[0, 0], [on, 0], [on + 0.15, 0.55], [4.0, 0.55], [4.1, 1], [4.9, 1], [5.6, 0], [6, 0]] : [[0, 0], [on, 0], [on + 0.15, 0.6], [off, 0.6], [off + 0.2, 0], [6, 0]], begin)}</rect>`;
  const R = Math.max(c.w, c.h) * 0.6;
  const ripple = `<circle cx="${f2(C[0])}" cy="${f2(C[1])}" r="0" fill="none" stroke="var(--color-accent)" stroke-width="${f2(sw * 2)}" opacity="0">${
    anim('r', [[0, 0], [3.95, 0], [4.5, f2(R)], [6, f2(R)]], begin)}${anim('opacity', [[0, 0], [3.95, 0], [4.0, 0.8], [4.5, 0], [6, 0]], begin)}</circle>`;
  // a tick on the picked cell's corner: no words needed
  const k = Math.min(c.w, c.h) * 0.32, kx = c.x + c.w - k * 0.15, ky = c.y + k * 0.15;
  const tick = `<g opacity="0">${anim('opacity', [[0, 0], [4.05, 0], [4.25, 1], [4.9, 1], [5.6, 0], [6, 0]], begin)}
      <circle cx="${f2(kx)}" cy="${f2(ky)}" r="${f2(k / 2)}" fill="var(--color-accent)"/>
      <path d="M${f2(kx - k * 0.22)},${f2(ky)} l${f2(k * 0.16)},${f2(k * 0.16)} l${f2(k * 0.3)},${f2(-k * 0.3)}" fill="none" stroke="#fff" stroke-width="${f2(k * 0.11)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  // an arrow pointer, its tip at the origin: white with a dark edge, readable on any material
  const arrow = `<path d="M0,0 L0,${f2(s)} L${f2(s * 0.27)},${f2(s * 0.75)} L${f2(s * 0.44)},${f2(s * 1.1)} L${f2(s * 0.6)},${f2(s * 1.03)} L${f2(s * 0.43)},${f2(s * 0.69)} L${f2(s * 0.76)},${f2(s * 0.69)} Z"
      fill="#fff" stroke="#1d1d1f" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
  return `<g class="ncl-pickhint" pointer-events="none" aria-hidden="true">
    ${ring(a, 1.0, 1.6)}${ring(b, 2.3, 2.9)}${ring(c, 3.6, 0, true)}${ripple}${tick}
    <g opacity="0" transform="translate(${P(start)})">${move}${showPointer}<g>${tap}${arrow}</g></g>
  </g>`;
}

// Which cells the hint visits: one light, one dark, then a middle one
// (cells sorted from least to most burn).
export function hintCells(sorted) {
  const n = sorted.length;
  if (n < 3) return null;
  const at = (f) => Math.min(n - 1, Math.max(0, Math.round((n - 1) * f)));
  const ids = [at(0.12), at(0.92), at(0.55)];
  if (new Set(ids).size < 3) return [sorted[0], sorted[n - 1], sorted[Math.floor(n / 2)]];
  return ids.map((i) => sorted[i]);
}
