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
export const TEST_DEFAULTS = {
  engrave: { pFrom: 10, pTo: 50, cols: 5, sFrom: 2000, sTo: 6000, rows: 4, passes: 1 },
  score: { pFrom: 5, pTo: 30, cols: 6, sFrom: 1000, sTo: 4000, rows: 4, passes: 1 },
  cut: { pFrom: 60, pTo: 100, cols: 5, sFrom: 200, sTo: 800, rows: 4, passes: 1 },
  // cut-through: one power, passes across
  through: { power: 90, passFrom: 1, passTo: 4, sFrom: 200, sTo: 800, rows: 4 },
  // the focus ladder: from Z0 up by zStep, lines of `length`
  focus: { zStep: 0.5, lines: 9, power: 20, speed: 1500, length: 40 },
};

// n values from a to b, evenly spaced, rounded to `step`
export function spread(a, b, n, step = 1) {
  n = Math.max(1, Math.floor(n));
  return Array.from({ length: n }, (_, i) => Math.round((n === 1 ? a : a + ((b - a) * i) / (n - 1)) / step) * step);
}

const square = (x, y, w) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]];
const LABELS = '#010101';
// Scored and cut cells need a gap: at 0 they share edges, burned twice at
// two settings
export const minGap = (op) => (op === 'engrave' || op === 'focus' ? 0 : 1);
export const cellColor = (r, c) => '#c' + ((r * 16 + c) & 0xfffff).toString(16).padStart(5, '0');

// p: { op, powers: [%], speeds: [mm/min], cell, gap, interval, passes,
//   textH (3), labelPower (%), labelSpeed (mm/min), speedText (mm/min ->
//   label) }. Returns { art, layers, cells: [{ r, c, power, speed, x, y, w,
//   color }], size: [w, h] }.
export function materialTest(p) {
  const gap = Math.max(minGap(p.op), p.gap || 0);
  const h = p.textH || 3, pad = 2, cell = p.cell, step = cell + gap;
  const st = p.speedText || ((s) => String(Math.round(s)));
  const left = Math.max(...p.speeds.map((s) => textWidth(st(s), h))) + pad;
  const art = [], layers = [], cells = [];
  const role = p.op === 'cut' || p.op === 'through' ? 'cut' : 'score';
  // Columns: powers, or (a cut-through test, p.passesList) passes at one power
  const cols = p.passesList
    ? p.passesList.map((n) => ({ power: p.powers[0], passes: Math.max(1, n), label: `X${n}` }))
    : p.powers.map((pw) => ({ power: pw, passes: Math.max(1, p.passes || 1), label: `${pw}%` }));
  p.speeds.forEach((speed, r) => {
    cols.forEach(({ power, passes }, c) => {
      const x = left + c * step, y = r * step, color = cellColor(r, c);
      const name = `${power}% at ${st(speed)}${p.passesList ? ` x${passes}` : ''}`;
      cells.push({ r, c, power, speed, passes, x, y, w: cell, color });
      art.push({ pts: square(x, y, cell), closed: true, color, layer: name, filled: p.op === 'engrave' });
      layers.push({
        id: `T${r}-${c}`, color, show: color, name, role, test: true,
        mode: p.op === 'engrave' ? 'Fill' : 'Line', shapes: 1, closed: 1,
        speed, power, passes,
        interval: p.interval || 0.1, angle: 0, bidir: true, overscan: Math.min(2, cell / 4),
      });
    });
  });
  // Labels: each row's speed on its left, each column's power above it (as
  // tall as fits the column: 100% is nearly four characters wide)
  const labels = [];
  p.speeds.forEach((s, r) => {
    const t = st(s);
    labels.push(...textStrokes(t, left - pad - textWidth(t, h), r * step + cell / 2 - h / 2, h));
  });
  const top = p.speeds.length * step - gap + pad;
  const widest = Math.max(...cols.map((col) => textWidth(col.label, 1)));
  const hp = Math.min(h, (step - 1) / widest);
  cols.forEach(({ label: t }, c) => {
    labels.push(...textStrokes(t, left + c * step + cell / 2 - textWidth(t, hp) / 2, top, hp));
  });
  for (const pts of labels) art.push({ pts, closed: false, color: LABELS, layer: 'Labels' });
  layers.push({
    id: 'TL', color: LABELS, show: '#9b6bf2', name: 'Labels', role: 'score', test: true, mode: 'Line', shapes: labels.length, closed: 0,
    speed: p.labelSpeed, power: p.labelPower, passes: 1, interval: 0.1, angle: 0, bidir: true, overscan: 0,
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
//   label), labels }. Returns { art, layers, cells (rungs: { r, z, x, y, w,
//   h }), size, zs }.
export function focusLadder(p) {
  const h = p.textH || 3, pad = 2, zt = p.zText || ((z) => String(Math.round(z * 100) / 100));
  const zs = [...new Set(p.zs.filter((z) => Number.isFinite(z) && z >= 0))].sort((a, b) => a - b);
  const left = p.labels === false ? 0 : Math.max(...zs.map((z) => textWidth(zt(z), h))) + pad;
  const spacing = Math.max(p.spacing, p.labels === false ? 1 : h + 1);
  const art = [], layers = [], cells = [];
  zs.forEach((z, r) => {
    const y = r * spacing, color = cellColor(r, 15);
    cells.push({ r, c: 0, z, x: left, y: y - spacing / 2, w: p.length, h: spacing, color, power: p.power, speed: p.speed });
    art.push({ pts: [[left, y], [left + p.length, y]], closed: false, color, layer: `Z ${zt(z)}` });
    if (p.labels !== false) for (const pts of textStrokes(zt(z), 0, y - h / 2, h)) art.push({ pts, closed: false, color, layer: `Z ${zt(z)}` });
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

// Laser Toolbox's preset shape, so either plugin's presets read the same:
// { material, op, power (%), feed (mm/min), passes, interval, focusZ,
//   powerMode, laser, laserId, sMin, sMax, from }.
export function makePreset({ material, op, power, speed, passes, interval, focusZ, laser, range }) {
  return {
    material: String(material || '').trim() || 'Material', op,
    power: Math.max(0, Math.min(100, Math.round(power * 10) / 10)), feed: Math.round(speed), passes: Math.max(1, Math.round(passes || 1)),
    interval: op === 'engrave' && interval > 0 ? interval : null, focusZ: Number.isFinite(focusZ) ? focusZ : null,
    powerMode: laser?.powerMode || '', laser: laser?.name || '', laserId: laser?.id || null,
    sMin: range?.sMin ?? 0, sMax: range?.sMax ?? null, from: 'ncLaser',
  };
}
// Saving a preset replaces one for the same laser, material and operation.
export function addPreset(list, preset) {
  const same = (q) => q.op === preset.op && (q.laserId || null) === (preset.laserId || null) && q.material.toLowerCase() === preset.material.toLowerCase();
  return (list || []).filter((q) => !same(q)).concat([preset]);
}
