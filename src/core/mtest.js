// Material test: a grid of cells on scrap of the material, power across
// (lowest on the left) and speed up (slowest at the front), each cell
// engraved (filled), scored or cut (outlined) at its own setting, with the
// speeds written left of the rows and the powers above the columns in a
// single-stroke font. Like Laser Toolbox's material grid and Spoilboard
// Toolbox's laser test, built as artwork and layers so ncLaser's own plan,
// G-code, framing and checks burn it. Local mm, X0 Y0 at the test's front
// left corner (the speed labels' left edge, the first row's bottom).
import { textStrokes, textWidth } from './strokefont.js';
import { bounds } from './geom.js';

export const TEST_OPS = ['engrave', 'score', 'cut', 'through'];
// Where each test starts: power in %, speed in mm/min, and its cell look.
// The first round is coarse on purpose: wide ranges in big steps, so any
// laser finds a good cell somewhere; Refine then narrows around it.
export const TEST_DEFAULTS = {
  engrave: { pFrom: 10, pTo: 90, cols: 5, sFrom: 1000, sTo: 8000, rows: 4, passes: 1 },
  score: { pFrom: 5, pTo: 45, cols: 5, sFrom: 500, sTo: 4000, rows: 4, passes: 1 },
  cut: { pFrom: 40, pTo: 100, cols: 4, sFrom: 100, sTo: 800, rows: 4, passes: 1 },
  // cut-through: one power, passes across
  through: { power: 100, passFrom: 1, passTo: 4, sFrom: 100, sTo: 800, rows: 4 },
  // the focus ladder: from Z0 up by zStep, lines of `length`
  focus: { zFrom: 0, zStep: 0.5, lines: 9, power: 20, speed: 1500, length: 40, spacing: 3 },
};

// n values from a to b, evenly spaced, rounded to `step`
export function spread(a, b, n, step = 1) {
  n = Math.max(1, Math.floor(n));
  // rounded to the step, without float tails (0.30000000000000004)
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return Array.from({ length: n }, (_, i) => +(Math.round((n === 1 ? a : a + ((b - a) * i) / (n - 1)) / step) * step).toFixed(dec));
}

// n values from a to b in equal ratios, rounded to `step`: the burn per
// length goes with 1/speed, so speed rows in equal ratios are equal steps of
// burn, where even steps crowd the slow end
export function spreadRatio(a, b, n, step = 1) {
  n = Math.max(1, Math.floor(n));
  if (!(a > 0) || !(b > 0)) return spread(a, b, n, step);
  return Array.from({ length: n }, (_, i) => Math.round((n === 1 ? a : a * (b / a) ** (i / (n - 1))) / step) * step);
}

// The next round of a grid test, around the picked cell: power one column
// step either side, speed one row ratio either side (passes one either side
// for a cut-through test), with as many rows and columns as before, so each
// round is about (columns - 1) / 2 times finer. o: the test's settings;
// grid: { powers, speeds, passesList } as burned; cell: { power, speed,
// passes }; maxFeed: the machine's top speed or null. Returns the new
// settings (o is not changed).
export function refineGrid(op, o, grid, cell, maxFeed = null) {
  const n = { ...o };
  const sp = [...grid.speeds].sort((x, y) => x - y);
  const ratio = sp.length > 1 ? Math.max(1.1, (sp[sp.length - 1] / sp[0]) ** (1 / (sp.length - 1))) : 1.5;
  let lo = cell.speed / ratio, hi = cell.speed * ratio;
  if (maxFeed > 0 && hi > maxFeed) { hi = maxFeed; lo = Math.min(lo, maxFeed / (ratio * ratio)); }
  n.sFrom = lo; n.sTo = hi;
  if (op === 'through') {
    n.passFrom = Math.max(1, cell.passes - 1);
    n.passTo = n.passFrom + 2;
  } else {
    const pw = [...grid.powers].sort((x, y) => x - y);
    const dp = pw.length > 1 ? (pw[pw.length - 1] - pw[0]) / (pw.length - 1) : 10;
    // at least a 1% step per column (0.1% under 3%: a strong laser marks at
    // 1%), and inside one step-100 (shifted, not cut, at an end: never a 0% column)
    const unit = cell.power < 3 ? 0.1 : 1, r1 = (v) => Math.round(v / unit) * unit;
    const half = Math.max(dp, ((o.cols - 1) / 2) * unit);
    let a = cell.power - half, b = cell.power + half;
    if (b > 100) { a -= b - 100; b = 100; }
    if (a < unit) { b += unit - a; a = unit; }
    n.pFrom = +Math.max(unit, r1(a)).toFixed(1); n.pTo = +Math.min(100, r1(b)).toFixed(1);
  }
  return n;
}

const square = (x, y, w, h = w) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const LABELS = '#010101';
// Scored and cut cells need a gap: at 0 they share edges, burned twice at
// two settings
export const minGap = (op) => (op === 'engrave' || op === 'focus' ? 0 : 1);
export const cellColor = (r, c) => '#c' + ((r * 16 + c) & 0xfffff).toString(16).padStart(5, '0');

// p: { op, powers: [%], speeds: [mm/min], cell (width), cellH (height, else
//   square), gap, interval, passes,
//   textH (3), labelPower (%), labelSpeed (mm/min), speedText (mm/min ->
//   label) }. Returns { art, layers, cells: [{ r, c, power, speed, x, y, w,
//   color }], size: [w, h] }.
export function materialTest(p) {
  const gap = Math.max(minGap(p.op), p.gap || 0);
  const h = p.textH || 3, pad = 2, cell = p.cell, cellH = p.cellH > 0 ? p.cellH : cell, step = cell + gap, stepY = cellH + gap;
  const st = p.speedText || ((s) => String(Math.round(s)));
  const left = Math.max(...p.speeds.map((s) => textWidth(st(s), h))) + pad;
  const art = [], layers = [], cells = [];
  const role = p.op === 'cut' || p.op === 'through' ? 'cut' : 'score';
  // Columns: powers, or (a cut-through test, p.passesList) passes at one power
  const cols = p.passesList
    ? p.passesList.map((n) => ({ power: p.powers[0], passes: Math.max(1, n), label: String(n) }))
    : p.powers.map((pw) => ({ power: pw, passes: Math.max(1, p.passes || 1), label: `${pw}%` }));
  // Burned fastest row first, and in a row the least power (or passes)
  // first: the slow, hot cells come last, when they can't scorch the rest
  const order = p.speeds.flatMap((speed, r) => cols.map((col, c) => ({ r, c, speed, e: col.power * col.passes })))
    .sort((a, b) => b.speed - a.speed || a.e - b.e || a.c - b.c);
  // An engrave test burns each row as one fill: every scan line runs across
  // the whole row, the power changing cell to cell (beam off over the gaps),
  // so a row speeds up and slows down once, not once per cell
  const rowFill = p.op === 'engrave';
  const rowsDone = new Set();
  order.forEach(({ r, c }) => {
    const speed = p.speeds[r], { power, passes } = cols[c];
    if (rowFill) {
      if (rowsDone.has(r)) return;
      rowsDone.add(r);
      const color = cellColor(r, 0), name = `${st(speed)}: ${cols.map((col) => `${col.power}%`).join(' ')}`;
      cols.forEach((col, cc) => {
        const x = left + cc * step, y = r * stepY;
        cells.push({ r, c: cc, power: col.power, speed, passes: col.passes, x, y, w: cell, h: cellH, color: cellColor(r, cc) });
        art.push({ pts: square(x, y, cell, cellH), closed: true, color, layer: name, filled: true, power: col.power });
      });
      layers.push({
        id: `T${r}`, color, show: color, name, role, test: true, mode: 'Fill', shapes: cols.length, closed: cols.length,
        speed, power: Math.max(...cols.map((col) => col.power)), passes: Math.max(1, p.passes || 1),
        interval: p.interval || 0.1, angle: 0, bidir: true, overscan: p.overscanFor ? p.overscanFor(speed) : Math.min(2, cell / 4), burn: 0,
      });
      return;
    }
    {
      const x = left + c * step, y = r * stepY, color = cellColor(r, c);
      const name = `${power}% at ${st(speed)}${p.passesList ? ` x${passes}` : ''}`;
      cells.push({ r, c, power, speed, passes, x, y, w: cell, h: cellH, color });
      art.push({ pts: square(x, y, cell, cellH), closed: true, color, layer: name, filled: p.op === 'engrave' });
      layers.push({
        id: `T${r}-${c}`, color, show: color, name, role, test: true,
        mode: p.op === 'engrave' ? 'Fill' : 'Line', shapes: 1, closed: 1,
        speed, power, passes,
        interval: p.interval || 0.1, angle: 0, bidir: true, overscan: p.overscanFor ? p.overscanFor(speed) : Math.min(2, cell / 4), burn: 0,
      });
    }
  });
  // Labels: each row's speed on its left, each column's power above it (as
  // tall as fits the column: 100% is nearly four characters wide)
  const labels = [];
  p.speeds.forEach((s, r) => {
    const t = st(s);
    const hr = Math.min(h, cellH * 0.8);
    labels.push(...textStrokes(t, left - pad - textWidth(t, hr), r * stepY + cellH / 2 - hr / 2, hr));
  });
  const top = p.speeds.length * stepY - gap + pad;
  const widest = Math.max(...cols.map((col) => textWidth(col.label, 1)));
  const hp = Math.min(h, (step - 1) / widest);
  cols.forEach(({ label: t }, c) => {
    labels.push(...textStrokes(t, left + c * step + cell / 2 - textWidth(t, hp) / 2, top, hp));
  });
  for (const pts of labels) art.push({ pts, closed: false, color: LABELS, layer: 'Labels' });
  layers.push({
    id: 'TL', color: LABELS, show: '#9b6bf2', name: 'Labels', role: 'score', test: true, mode: 'Line', shapes: labels.length, closed: 0,
    speed: p.labelSpeed, power: p.labelPower, passes: 1, interval: 0.1, angle: 0, bidir: true, overscan: 0, burn: 1,
  });
  // Labels can reach past the grid (a wide 100% over the last column, a
  // narrow speed): X0 Y0 is the corner of everything, so the cells the
  // preview shows are where they burn
  const b = bounds(art), dx = -b.x0, dy = -b.y0;
  if (dx || dy) {
    for (const s of art) s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]);
    for (const c of cells) { c.x += dx; c.y += dy; }
  }
  return { art, layers, cells, gap, size: [b.w, b.h] };
}

// Focus ladder: the same line at a row of heights, the lowest at the front,
// each labelled with its Z, all burned at one power and speed. The thinnest
// line is in focus. Every height is at or above Z0 (zs below 0 are left out)
// and the rungs burn lowest first, so the head only ever moves up, away from
// the material. Labels burn at their rung's height.
// p: { zs: [work Z, mm], length, spacing, power, speed, textH, zText (mm ->
//   label), labels, absolute (heights from a Lowest Z other than 0: work Z,
//   below Z0 too; else only Z0 and up, climbed from where the head is) }. Returns { art, layers, cells (rungs: { r, z, x, y, w,
//   h }), size, zs }.
export function focusLadder(p) {
  const pad = 2, zt = p.zText || ((z) => String(Math.round(z * 100) / 100));
  const zs = [...new Set(p.zs.filter((z) => Number.isFinite(z) && (p.absolute || z >= 0)))].sort((a, b) => a - b);
  const spacing = Math.max(p.spacing, 1), h = Math.min(p.textH || 3, spacing * 0.7);
  const left = p.labels === false ? 0 : Math.max(...zs.map((z) => textWidth(zt(z), h))) + pad;
  const art = [], layers = [], cells = [];
  zs.forEach((z, r) => {
    const y = r * spacing, color = cellColor(r, 15);
    cells.push({ r, c: 0, z, x: left, y: y - spacing / 2, w: p.length, h: spacing, color, power: p.power, speed: p.speed });
    art.push({ pts: [[left, y], [left + p.length, y]], closed: false, color, layer: `Z ${zt(z)}` });
    if (p.labels !== false) for (const pts of textStrokes(zt(z), 0, y - h / 2, h)) art.push({ pts, closed: false, color, layer: `Z ${zt(z)}`, label: true });
    layers.push({
      id: `F${r}`, color, show: color, name: `Z ${zt(z)}`, role: 'score', test: true, mode: 'Line', z,
      shapes: 1, closed: 0, speed: p.speed, power: p.power, passes: 1, interval: 0.1, angle: 0, bidir: true, overscan: 0,
    });
  });
  const b = bounds(art), dx = -b.x0, dy = -b.y0;
  for (const s of art) s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]);
  for (const c of cells) { c.x += dx; c.y += dy; }
  return { art, layers, cells, zs, size: [b.w, b.h] };
}

// A saved preset (Calibrate's), in ncLaser's plugin settings:
// { material, op, power (%), feed (mm/min), passes, interval, focusZ,
//   laser, laserId, sMin, sMax, from }.
export function makePreset({ material, op, power, speed, passes, interval, focusZ, laser, range }) {
  return {
    material: String(material || '').trim() || 'Material', op,
    power: Math.max(0, Math.min(100, Math.round(power * 10) / 10)), feed: Math.round(speed), passes: Math.max(1, Math.round(passes || 1)),
    interval: op === 'engrave' && interval > 0 ? interval : null, focusZ: Number.isFinite(focusZ) ? focusZ : null,
    laser: laser?.name || '', laserId: laser?.id || null,
    sMin: range?.sMin ?? 0, sMax: range?.sMax ?? null, from: 'ncLaser',
  };
}
// Saving a preset replaces one for the same laser, material and operation.
export function addPreset(list, preset) {
  const same = (q) => q.op === preset.op && (q.laserId || null) === (preset.laserId || null) && q.material.toLowerCase() === preset.material.toLowerCase();
  return (list || []).filter((q) => !same(q)).concat([preset]);
}
