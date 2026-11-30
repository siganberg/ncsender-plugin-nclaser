// Calibrate: a small animated side view of what each test does (SVG + SMIL, looping).
// It plays PLAYS times, then rests on its last frame (a tap replays it). With reduced motion: the last frame, still.
const PLAYS = 3;

const BEAM = '#ff3b1f', BURN = '#3b2412', WOOD = '#c9a27a', WOOD_EDGE = '#9c7a55', CROSS = '#ff2d55', STEEL = '#9aa3ad';
const TOP = 64, BOT = 86, W = 300, H = 116, THICK = BOT - TOP;
const f2 = (v) => Math.round(v * 100) / 100;

// A timeline: the head moves through stops, the beam on or off; marks change at times (seconds).
function timeline(x0, y0) {
  const head = [{ t: 0, x: x0, y: y0, beam: 0 }], tracks = new Map();
  let t = 0, x = x0, y = y0;
  const api = {
    get t() { return t; },
    move(nx, ny = y, d = 0.25) { head.push({ t, x, y, beam: 0 }); t += d; x = nx; y = ny; head.push({ t, x, y, beam: 0 }); return api; },
    burn(nx = x, d = 0.3, ny = y) { head.push({ t, x, y, beam: 1 }); t += d; x = nx; y = ny; head.push({ t, x, y, beam: 1 }); head.push({ t, x, y, beam: 0 }); return api; },
    wait(d) { t += d; head.push({ t, x, y, beam: 0 }); return api; },
    // an attribute of the element `id`: holds its value, then goes to v1 between t0 and t1
    set(id, attr, v0, v1, t0, t1 = t0) {
      const k = id + '|' + attr;
      if (!tracks.has(k)) tracks.set(k, { id, attr, pts: [[0, v0]] });
      const tr = tracks.get(k);
      tr.pts.push([t0, tr.pts[tr.pts.length - 1][1]], [t1, v1]);
      return api;
    },
  };
  return { api, head, tracks };
}

// keyTimes 0..1 over the cycle T, never decreasing; the last value held to the end
function keyTimes(times, T) {
  let last = 0;
  return [...times, T].map((t, i, all) => {
    let k = i === 0 ? 0 : i === all.length - 1 ? 1 : Math.min(1, t / T);
    if (k < last) k = last;
    last = k;
    return Math.round(k * 10000) / 10000;
  }).join(';');
}
const smil = (tag, attr, times, values, T, mode = 'linear', type = '') =>
  `<${tag} attributeName="${attr}"${type ? ` type="${type}"` : ''} dur="${f2(T)}s" repeatCount="${PLAYS}" fill="freeze" calcMode="${mode}" keyTimes="${keyTimes(times, T)}" values="${[...values, values[values.length - 1]].join(';')}"/>`;

function finish(tl, reduced) {
  const T = tl.api.t, h = tl.head, end = h[h.length - 1];
  const marks = new Map();
  for (const tr of tl.tracks.values()) {
    const e = marks.get(tr.id) || { attrs: {}, anims: '' };
    e.attrs[tr.attr] = reduced ? tr.pts[tr.pts.length - 1][1] : tr.pts[0][1];
    if (!reduced) e.anims += smil('animate', tr.attr, tr.pts.map((p) => p[0]), tr.pts.map((p) => f2(p[1])), T);
    marks.set(tr.id, e);
  }
  const at = reduced ? `${f2(end.x)},${f2(end.y)}` : `${f2(h[0].x)},${f2(h[0].y)}`;
  const move = reduced ? '' : smil('animateTransform', 'transform', h.map((p) => p.t), h.map((p) => `${f2(p.x)},${f2(p.y)}`), T, 'linear', 'translate');
  const beam = reduced ? '' : smil('animate', 'opacity', h.map((p) => p.t), h.map((p) => p.beam), T, 'discrete');
  // a moving group (the head's frame)
  const moving = (inner) => `<g transform="translate(${at})">${move}${inner}</g>`;
  // a mark: its id, fixed attributes, and the timeline's animated ones
  const mark = (tag, id, fixed, text = '') => {
    const e = marks.get(id) || { attrs: {}, anims: '' };
    const a = Object.entries({ ...fixed, ...e.attrs }).map(([k, v]) => `${k}="${v}"`).join(' ');
    return `<${tag} ${a}>${e.anims}${text}</${tag}>`;
  };
  return { moving, beam, mark };
}

const material = () => `<rect x="8" y="${TOP}" width="${W - 16}" height="${THICK}" rx="2" fill="${WOOD}" stroke="${WOOD_EDGE}" stroke-width=".8"/>`;
const label = (x, y, t, size = 8, anchor = 'middle', fill = 'var(--color-text-secondary)', weight = 400) =>
  `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${fill}" font-weight="${weight}">${t}</text>`;
const laserBody = '<rect x="-9" y="-22" width="18" height="16" rx="2.5" fill="var(--color-text-secondary)"/><rect x="-4" y="-6" width="8" height="6" fill="var(--color-text-secondary)" opacity=".8"/>';
// the beam layer is clipped at the material's top (the clip sits in the figure's frame, not the head's)
let clipId = 'ncl-how-clip';
const CLIP = () => `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${W}" height="${TOP + 0.6}"/></clipPath></defs>`;
const beamLayer = (f, shape) => `<g clip-path="url(#${clipId})">${f.moving(`<g opacity="0">${f.beam}${shape}</g>`)}</g>`;
const thinBeam = `<rect x="-0.9" y="0" width="1.8" height="80" fill="${BEAM}"/>`;
const glow = (y) => `<circle cx="0" cy="${y}" r="2.6" fill="${BEAM}" opacity=".45"/>`;
const svgWrap = (inner) => `<svg class="ncl-how-svg" viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">${CLIP()}${inner}</svg>`;

// ---------- the grid tests: four columns, a square each (side view: its two edges) ----------
const CX = [62, 122, 182, 242], HALF = 20, NOZ = 46;

function gridFigure(op, reduced) {
  const tl = timeline(20, NOZ), a = tl.api;
  const plan = [];
  a.wait(0.3);
  let cols;
  if (op === 'engrave') {
    cols = ['20%', '40%', '60%', '80%'];
    const shade = [0.25, 0.45, 0.7, 0.92];
    CX.forEach((cx, i) => {
      a.move(cx - HALF + 2, NOZ, 0.2);
      const s0 = a.t;
      for (let k = 0; k < 4; k++) a.burn(k % 2 ? cx - HALF + 2 : cx + HALF - 2, 0.2);
      a.set(`e${i}`, 'opacity', 0, shade[i], s0, a.t);
      plan.push(['rect', `e${i}`, { x: cx - HALF, y: TOP, width: HALF * 2, height: 2.6, fill: BURN }]);
    });
  } else {
    // score: thin, shallow; cut: one pass each, deeper with power; through: one power, a pass more per column
    const through = op === 'through', score = op === 'score';
    cols = score ? ['5%', '10%', '15%', '20%'] : through ? ['1 pass', '2', '3', '4'] : ['40%', '60%', '80%', '100%'];
    const depthOf = (i, p) => score ? [0.8, 1.4, 2, 2.6][i] : through ? Math.min(THICK, (p + 1) * THICK * 0.36) : [0.45, 0.72, 1, 1][i] * THICK;
    const kerf = score ? 1.6 : 2.2;
    CX.forEach((cx, i) => {
      const passes = through ? i + 1 : 1;
      // each pass its own piece of the kerf (alternate shades, so a column's passes show)
      for (let p = 0; p < passes; p++) {
        const top = p ? depthOf(i, p - 1) : 0, d = depthOf(i, p);
        for (const [side, ex] of [['l', cx - HALF], ['r', cx + HALF]]) {
          a.move(ex, NOZ, side === 'l' ? 0.2 : 0.16);
          const s0 = a.t;
          a.burn(ex, 0.2);
          a.set(`${side}${i}_${p}`, 'height', 0, f2(d - top), s0, a.t);
          plan.push(['rect', `${side}${i}_${p}`, { x: ex - kerf / 2, y: f2(TOP + top), width: kerf, height: 0, fill: p % 2 ? '#8a5a30' : BURN }]);
        }
      }
      if (!score && depthOf(i, passes - 1) >= THICK - 0.01) {
        // both edges through: the square drops out
        const t0 = a.t;
        a.set(`h${i}`, 'opacity', 0, 1, t0).set(`p${i}`, 'opacity', 0, 1, t0).set(`p${i}`, 'y', TOP, TOP + 6, t0, t0 + 0.35).set(`ok${i}`, 'opacity', 0, 1, t0, t0 + 0.2);
        plan.push(['rect', `h${i}`, { x: cx - HALF + kerf / 2, y: TOP, width: HALF * 2 - kerf, height: THICK, fill: 'var(--color-surface-muted)' }]);
        plan.push(['rect', `p${i}`, { x: cx - HALF + kerf / 2 + 0.6, y: TOP, width: HALF * 2 - kerf - 1.2, height: THICK, fill: WOOD, stroke: WOOD_EDGE, 'stroke-width': 0.8 }]);
        plan.push(['text', `ok${i}`, { x: cx, y: BOT + 27, 'font-size': 7.5, 'text-anchor': 'middle', fill: 'var(--color-success, #2ecc71)', 'font-weight': 700 }, i === 2 ? (through ? 'first out: 3 passes' : 'first out') : 'out']);
      }
    });
  }
  a.move(20, NOZ, 0.4).wait(1.6);
  const f = finish(tl, reduced);
  const marks = plan.map(([tag, id, fixed, text]) => f.mark(tag, id, { id: `ncl-how-${id}`, opacity: tag === 'text' || id[0] === 'h' || id[0] === 'p' || id[0] === 'e' ? 0 : 1, ...fixed }, text)).join('');
  return svgWrap(`${material()}${marks}${beamLayer(f, thinBeam + glow(TOP - NOZ))}${f.moving(laserBody)}`
    + CX.map((cx, i) => label(cx, BOT + 17, cols[i])).join('') + label(8, BOT + 17, op === 'through' ? 'passes' : 'power', 7, 'start'));
}

// ---------- focus: a line per height, the head stepping up; the thinnest line is in focus ----------
function focusFigure(reduced) {
  const xs = [50, 100, 150, 200, 250], F = 26, h0 = 14, step = 6; // F: focus below the nozzle; h: nozzle above the stock
  const tl = timeline(xs[0] - 14, TOP - h0), a = tl.api, plan = [];
  a.wait(0.3);
  xs.forEach((x, i) => {
    const h = h0 + i * step, spot = Math.abs(F - h) * 0.42 + 1.3;
    a.move(x - 14, TOP - h, i ? 0.35 : 0.05);
    const s0 = a.t;
    a.burn(x + 14, 0.55);
    a.set(`f${i}`, 'opacity', 0, 1, s0).set(`f${i}`, 'width', 0, 28, s0, a.t);
    plan.push(['rect', `f${i}`, { x: x - 14, y: f2(TOP - 0.3), width: 0, height: f2(spot), rx: f2(Math.min(spot / 2, 3)), fill: BURN, opacity: 0 }]);
  });
  a.set('best', 'opacity', 0, 1, a.t, a.t + 0.2);
  a.wait(1.8);
  const f = finish(tl, reduced);
  const cone = `<polygon points="-5,0 5,0 0.6,${F} -0.6,${F} 5,${2 * F} -5,${2 * F}" fill="${BEAM}" opacity=".75"/>`;
  return svgWrap(`${material()}${plan.map(([t, id, fx]) => f.mark(t, id, { id: `ncl-how-${id}`, ...fx })).join('')}${beamLayer(f, cone)}${f.moving(laserBody)}`
    + xs.map((x, i) => label(x, BOT + 11, i ? `+${i} step` : 'Z0')).join('') + label(8, BOT + 11, 'height', 7, 'start')
    + f.mark('text', 'best', { id: 'ncl-how-best', x: 150, y: BOT + 21, 'font-size': 7.5, 'text-anchor': 'middle', fill: 'var(--color-success, #2ecc71)', 'font-weight': 700, opacity: 0 }, 'thinnest: in focus'));
}

// ---------- offset: burn a mark, crosshair onto it, then the spindle's tip onto it ----------
function offsetFigure(reduced) {
  const D = 70, mark = 120, hy = 46, gap = TOP - hy; // the head's x is the laser's; the spindle sits D to its left
  const tl = timeline(mark, hy), a = tl.api;
  a.set('s1', 'opacity', 0, 1, 0, 0.1);
  a.wait(0.5);
  const s0 = a.t;
  a.burn(mark, 0.6);
  a.set('mk', 'opacity', 0, 1, s0, a.t);
  a.wait(0.4);
  a.set('s1', 'opacity', 1, 0, a.t).set('s2', 'opacity', 0, 1, a.t);
  a.wait(0.3).move(mark - 9, hy, 0.6).wait(0.6); // the crosshair's dot (9 to the right) onto the mark
  a.set('s2', 'opacity', 1, 0, a.t).set('s3', 'opacity', 0, 1, a.t);
  a.wait(0.3).move(mark + D, hy, 1.1).wait(0.3); // the spindle's tip onto the mark
  a.set('dim', 'opacity', 0, 1, a.t, a.t + 0.3);
  a.wait(2.2);
  const f = finish(tl, reduced);
  const head = `<rect x="${-D - 8}" y="-26" width="${D + 17}" height="7" rx="2" fill="var(--color-text-secondary)" opacity=".55"/>`
    + laserBody
    + `<line x1="5" y1="-4" x2="9" y2="${gap}" stroke="${CROSS}" stroke-width=".6" stroke-dasharray="1.5 1.5"/><circle cx="9" cy="${gap}" r="1.7" fill="${CROSS}"/>`
    + `<rect x="${-D - 7}" y="-26" width="14" height="14" rx="2.5" fill="var(--color-text-secondary)"/>`
    + `<rect x="${-D - 2.5}" y="-12" width="5" height="${gap + 4}" fill="${STEEL}"/>`
    + `<polygon points="${-D - 2.5},${gap - 8} ${-D + 2.5},${gap - 8} ${-D},${gap - 0.5}" fill="${STEEL}"/>`;
  const step = (id, t) => f.mark('text', id, { id: `ncl-how-${id}`, x: 8, y: 11, 'font-size': 8.5, fill: 'var(--color-text-primary)', 'font-weight': 600, opacity: 0 }, t);
  return svgWrap(`${material()}${f.mark('rect', 'mk', { id: 'ncl-how-mk', x: mark - 4, y: TOP, width: 8, height: 2.2, fill: BURN, opacity: 0 })}`
    + `${beamLayer(f, thinBeam + glow(gap))}${f.moving(head)}`
    + step('s1', '1 · the laser burns a mark') + step('s2', '2 · the red crosshair onto the mark') + step('s3', '3 · the spindle’s tip onto the mark')
    + label(8, BOT + 11, 'spindle (left) and laser (right) on one head', 7, 'start')
    + f.mark('text', 'dim', { id: 'ncl-how-dim', x: W - 8, y: BOT + 21, 'font-size': 7.5, 'text-anchor': 'end', fill: 'var(--color-accent)', 'font-weight': 700, opacity: 0 }, 'how far the head moved = the offset'));
}

export const HOW_TEXT = {
  engrave: 'Engrave fills each square line by line, just into the surface. Power goes up across the columns, speed up the rows: keep the shade you like.',
  score: 'Score traces each square’s outline once, a thin line in the surface. Keep the lightest line you can still see well.',
  cut: 'Cut traces each square at its own power, the same passes for all: more power cuts deeper. Keep the least power (or most speed) whose square drops out.',
  through: 'Through keeps one power and adds a pass per column, each pass a little deeper. The first square that drops out says how many passes it takes.',
  focus: 'Each line burns a step higher. The beam is thinnest at its focus, so the thinnest line marks the focus height.',
  offset: 'The laser and the spindle sit apart on the head. Burn a mark, put the spindle’s tip on it: how far the head moved is the offset.',
};

export function howFigure(op, reduced = false, id = 'ncl-how-clip') {
  clipId = id;
  if (op === 'focus') return focusFigure(reduced);
  if (op === 'offset') return offsetFigure(reduced);
  return gridFigure(op, reduced);
}
