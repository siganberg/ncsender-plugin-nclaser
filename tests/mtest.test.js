// The material test grid and saved presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/core/index.js';

const grid = (op, extra = {}) => N.materialTest({ op, powers: [10, 30, 50], speeds: [1000, 3000], cell: 10, gap: 2, interval: 0.1, passes: 2, labelPower: 30, labelSpeed: 2000, ...extra });

test('spread: evenly from a to b, rounded to the step', () => {
  assert.deepEqual(N.spread(10, 50, 5), [10, 20, 30, 40, 50]);
  assert.deepEqual(N.spread(2000, 6000, 4, 10), [2000, 3330, 4670, 6000]);
  assert.deepEqual(N.spread(7, 7, 1), [7]);
});

test('a cell per power and speed; engrave: a fill layer per row, each cell at its power; one labels layer', () => {
  const t = grid('engrave');
  assert.equal(t.cells.length, 6);
  const rows = t.layers.filter((L) => L.id !== 'TL');
  assert.equal(rows.length, 2, 'one layer per speed');
  assert.equal(new Set(t.layers.map((L) => L.color)).size, t.layers.length, 'colours unique: the plan groups shapes by colour');
  for (const c of t.cells) {
    const L = rows.find((x) => x.speed === c.speed);
    assert.deepEqual([L.speed, L.passes, L.mode, L.role], [c.speed, 2, 'Fill', 'score']);
    const sq = t.art.find((a) => a.closed && a.color === L.color && Math.abs(a.pts[0][0] - c.x) < 1e-9 && Math.abs(a.pts[0][1] - c.y) < 1e-9);
    assert.equal(sq?.power, c.power, 'the cell burns at its own power');
  }
  const lab = t.layers.find((L) => L.id === 'TL');
  assert.deepEqual([lab.power, lab.speed, lab.mode], [30, 2000, 'Line']);
  assert.ok(t.art.filter((s) => s.layer === 'Labels').length > 6, 'label strokes');
  // power across, speed up: column 2 right of column 0, row 1 above row 0
  const at = (r, c) => t.cells.find((x) => x.r === r && x.c === c);
  assert.ok(at(0, 2).x > at(0, 0).x && at(1, 0).y > at(0, 0).y);
  assert.equal(at(0, 1).x - at(0, 0).x, 12, 'cell + gap');
});

test('everything sits right of and above X0 Y0; the size covers it', () => {
  const t = grid('score');
  const b = N.bounds(t.art);
  assert.ok(b.x0 >= -1e-9 && b.y0 >= -1e-9, JSON.stringify(b));
  assert.ok(b.x1 <= t.size[0] + 1e-6 && b.y1 <= t.size[1] + 1e-6, JSON.stringify([b, t.size]));
});

test('scoring and cutting outline the cells; fastest row first, least power first, labels last', () => {
  const s = grid('score');
  assert.ok(s.layers.filter((L) => L.id !== 'TL').every((L) => L.mode === 'Line' && L.role === 'score'));
  const c = grid('cut');
  assert.ok(c.layers.filter((L) => L.id !== 'TL').every((L) => L.mode === 'Line' && L.role === 'cut'));
  for (const t of [s, c]) {
    const order = N.burnOrder(t.layers);
    assert.equal(order.at(-1).id, 'TL', 'labels last');
    assert.deepEqual(order.slice(0, -1).map((L) => [L.speed, L.power]),
      [[3000, 10], [3000, 30], [3000, 50], [1000, 10], [1000, 30], [1000, 50]], 'fastest row first, then by power');
  }
  // the speeds' order in the grid doesn't matter
  const rev = N.burnOrder(grid('cut', { speeds: [3000, 1000], powers: [50, 10] }).layers).map((L) => [L.speed, L.power]);
  assert.deepEqual(rev.slice(0, -1), [[3000, 10], [3000, 50], [1000, 10], [1000, 50]]);
});

test('the planned test burns each cell at its power: S per column', () => {
  const t = grid('engrave');
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  const g = N.gcode(job, { name: 'material test, engrave', sMax: 1000 });
  for (const s of [100, 300, 500]) assert.ok(new RegExp(`S${s}\\b`).test(g), `S${s}`);
  assert.ok(/F1000\b/.test(g) && /F3000\b/.test(g));
  assert.ok(g.trim().split('\n').every((l) => l.length <= 79 && /^[\x20-\x7e]*$/.test(l)));
});

test('presets: saving the same laser, material and operation replaces it; grouped by material', () => {
  const laser = { id: 'k60', name: 'K60' };
  const a = N.makePreset({ material: ' Birch 3 mm ', op: 'engrave', power: 30.04, speed: 4049.6, passes: 1, interval: 0.08, laser, range: { sMin: 0, sMax: 1000 } });
  assert.deepEqual([a.material, a.op, a.power, a.feed, a.interval, a.laserId, a.from], ['Birch 3 mm', 'engrave', 30, 4050, 0.08, 'k60', 'ncLaser']);
  const cut = N.makePreset({ material: 'Birch 3 mm', op: 'cut', power: 90, speed: 300, passes: 2, interval: 0.08, laser });
  assert.equal(cut.interval, null, 'only engraving keeps a line spacing');
  let list = N.addPreset([], a);
  list = N.addPreset(list, cut);
  list = N.addPreset(list, { ...a, material: 'birch 3 MM', power: 35 });
  assert.equal(list.length, 2);
  assert.equal(list.find((p) => p.op === 'engrave').power, 35);
  list = N.addPreset(list, { ...a, laserId: 'r2' });
  assert.equal(list.length, 3, 'another laser keeps its own');
  // read back as materials for the K60 (any case: one entry; the other laser's left out)
  const mats = N.laser.presetMaterials(N.laser.readPresets(list), 'k60');
  assert.deepEqual(mats.map((m) => [m.id, m.sub]), [['nl:birch 3 mm', 'engrave · cut']]);
  assert.deepEqual(mats[0].cut, [300, 90, 2]);
});

test('X0 Y0 is the corner of everything, labels too: cells burn where the preview draws them', () => {
  // a wide 100% label over the last column, short speed labels
  const t = N.materialTest({ op: 'engrave', powers: [1, 100], speeds: [2000, 18000], cell: 10, gap: 2, interval: 0.1, passes: 1, labelPower: 50, labelSpeed: 2000 });
  const b = N.bounds(t.art);
  assert.ok(Math.abs(b.x0) < 1e-9 && Math.abs(b.y0) < 1e-9, JSON.stringify(b));
  assert.ok(Math.abs(t.size[0] - b.w) < 1e-9 && Math.abs(t.size[1] - b.h) < 1e-9);
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  assert.deepEqual(job.matrix.slice(4).map((v) => Math.abs(v) < 1e-9 ? 0 : v), [0, 0], 'no shift on placement');
  for (const c of t.cells) assert.ok(t.art.some((a) => a.closed && a.power === c.power && a.pts[0][0] === c.x && a.pts[0][1] === c.y), 'a square where each cell is');
});

test('scored and cut cells keep a gap, so no edge is burned twice', () => {
  for (const op of ['score', 'cut']) {
    const t = N.materialTest({ op, powers: [60, 80, 100], speeds: [200, 500], cell: 10, gap: 0, interval: 0.1, passes: 1, labelPower: 20, labelSpeed: 500 });
    assert.equal(t.gap, 1);
    const at = (r, c) => t.cells.find((x) => x.r === r && x.c === c);
    assert.ok(at(0, 1).x - (at(0, 0).x + at(0, 0).w) >= 1 - 1e-9);
  }
  assert.equal(N.materialTest({ op: 'engrave', powers: [10, 20], speeds: [1000, 2000], cell: 10, gap: 0, interval: 0.1, passes: 1, labelPower: 10, labelSpeed: 1000 }).gap, 0, 'engraved cells may touch');
});

// Walks a program's Z words in order: [z, ...] with the line they're on
const zMoves = (g) => g.split('\n').map((l, i) => ({ l, i, z: /\bZ(-?[\d.]+)/.exec(l) })).filter((x) => x.z && !x.l.startsWith(';')).map((x) => ({ z: +x.z[1], line: x.l, i: x.i }));

test('focus ladder: every height at or above Z0, only up, the first line where the head is', () => {
  const zs = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
  const t = N.focusLadder({ zs, length: 40, spacing: 4, power: 20, speed: 1500, labels: true });
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 10, ay: 20 });
  const g = N.gcode(job, { name: 'focus ladder', sMax: 1000, zUp: true });
  const moves = zMoves(g);
  assert.deepEqual(moves.map((m) => m.z), [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 'no move to Z0; then a step up for each line');
  assert.ok(moves.every((m) => m.z > 0), 'only up');
  const lines0 = g.split('\n');
  assert.ok(moves.every((m) => /^G91 G0 Z[\d.]+ S0$/.test(m.line) && lines0[m.i + 1] === 'G90'), 'relative rapids with the beam off, back to G90 at once');
  assert.ok(/Start with the laser at Z0/.test(g), 'the program says where to start');
  // each rung's line and label burn at its own height: nothing burns after the next Z move that belongs lower
  const lines = g.split('\n');
  const firstBurn = lines.findIndex((l) => /^G1 .*S200\b/.test(l));
  assert.ok(firstBurn > 0 && firstBurn < moves[0].i, 'the Z0 line burns before any Z move');
  assert.equal(t.cells.length, 9);
  assert.ok(t.layers.every((L, i) => L.z === zs[i] && L.power === 20 && L.speed === 1500));
});

test('focus ladder: heights below Z0 are left out, out of order ones sorted, labels optional', () => {
  const t = N.focusLadder({ zs: [1, -0.5, 0, 0.5, -2], length: 20, spacing: 4, power: 10, speed: 1000, labels: false });
  assert.deepEqual(t.zs, [0, 0.5, 1]);
  assert.ok(t.art.every((s) => s.pts.length === 2), 'lines only');
  const b = N.bounds(t.art);
  assert.ok(Math.abs(b.x0) < 1e-9 && Math.abs(b.y0) < 1e-9);
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  assert.deepEqual(zMoves(N.gcode(job, { zUp: true })).map((m) => m.z), [0.5, 0.5]);
  // a ladder never takes a focus move, and a layer below the last one is refused
  assert.throws(() => N.gcode(job, { zUp: true, focusZ: 2 }), /no focus move/);
  const down = { ...job, layers: [...job.layers].reverse() };
  assert.throws(() => N.gcode(down, { zUp: true }), /only moves up/);
});

test('absolute layer heights count from the focus height when there is one', () => {
  const t = N.focusLadder({ zs: [0, 1], length: 20, spacing: 4, power: 10, speed: 1000, labels: false });
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  const g = N.gcode(job, { focusZ: 1, startZ: 0 });
  assert.deepEqual(zMoves(g).map((m) => m.z), [1, 0, 1], 'focus Z1 first, then the Z0 layer is a real move (not skipped as if still at the start), then Z1');
});

test('the other tests and artwork never move Z on their own', () => {
  const t = N.materialTest({ op: 'engrave', powers: [10, 20], speeds: [1000, 2000], cell: 10, gap: 2, interval: 0.5, passes: 1, labelPower: 10, labelSpeed: 1000 });
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  assert.equal(zMoves(N.gcode(job, {})).length, 0);
});

test('cut-through: one power, passes across, each cell cut its own number of times, fewest passes first, labels last', () => {
  const t = N.materialTest({ op: 'through', powers: [90], passesList: [1, 2, 3], speeds: [200, 500], cell: 10, gap: 0, interval: 0.1, labelPower: 20, labelSpeed: 500 });
  assert.equal(t.gap, 1, 'cut cells keep a gap');
  const cells = t.layers.filter((L) => L.id !== 'TL');
  assert.deepEqual(cells.map((L) => [L.power, L.passes, L.role]).slice(0, 3), [[90, 1, 'cut'], [90, 2, 'cut'], [90, 3, 'cut']]);
  assert.deepEqual(t.cells.map((c) => [c.speed, c.passes]), [[500, 1], [500, 2], [500, 3], [200, 1], [200, 2], [200, 3]]);
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  assert.equal(job.layers.at(-1).L.id, 'TL', 'labels last');
  assert.deepEqual(job.layers.slice(0, -1).map(({ L }) => [L.speed, L.passes]), [[500, 1], [500, 2], [500, 3], [200, 1], [200, 2], [200, 3]]);
  // a cell of n passes goes round its square n times: 4 sides each
  for (const { L, moves } of job.layers) if (L.id !== 'TL') assert.equal(moves.filter((m) => !m.r).length, 4 * L.passes, L.name);
  const g = N.gcode(job, { sMax: 1000 });
  assert.ok(/S900\b/.test(g));
});

test('spreadRatio: speeds in equal ratios, rounded to the step', () => {
  assert.deepEqual(N.spreadRatio(1000, 8000, 4, 10), [1000, 2000, 4000, 8000]);
  assert.deepEqual(N.spreadRatio(500, 500, 1, 10), [500]);
});

test('refineGrid: a finer grid around the picked cell, inside the limits', () => {
  const d = N.TEST_DEFAULTS.engrave;
  const g = { powers: [10, 30, 50, 70, 90], speeds: [1000, 2000, 4000, 8000] };
  const r = N.refineGrid('engrave', d, g, { power: 50, speed: 4000, passes: 1 });
  assert.deepEqual([r.pFrom, r.pTo, r.cols, r.rows], [30, 70, 5, 4]);
  assert.ok(Math.abs(r.sFrom - 2000) < 1e-6 && Math.abs(r.sTo - 8000) < 1e-6);
  assert.equal(d.pFrom, 10, 'the old settings are not changed');
  // at the top end the range shifts down, not cut short
  const t = N.refineGrid('engrave', d, g, { power: 90, speed: 8000, passes: 1 }, 6000);
  assert.deepEqual([t.pFrom, t.pTo], [60, 100]);
  assert.ok(t.sTo <= 6000 && t.sFrom < t.sTo);
  // rounds keep getting finer, down to 1% a column
  let o = d, p = 50;
  for (let i = 0; i < 6; i++) { const pw = N.spread(o.pFrom, o.pTo, o.cols); o = N.refineGrid('engrave', o, { powers: pw, speeds: [1000, 2000] }, { power: p, speed: 1500, passes: 1 }); }
  assert.deepEqual([o.pFrom, o.pTo], [48, 52]);
  // a cut-through test: passes one either side, never below 1
  const th = N.refineGrid('through', N.TEST_DEFAULTS.through, { powers: [100], speeds: [100, 200, 400, 800], passesList: [1, 2, 3, 4] }, { power: 100, speed: 200, passes: 1 });
  assert.deepEqual([th.passFrom, th.passTo, th.power], [1, 3, 100]);
});

test('a job started away from the head goes over the start, then down to Z0 or the focus height', () => {
  const t = grid('score');
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 30, ay: 40 });
  const lines = (o) => N.gcode(job, { sMax: 1000, ...o }).split('\n').filter((l) => !/^[(;]/.test(l));
  const g = lines({ travelFirst: true });
  const xy = g.findIndex((l) => /^G0 X[\d.-]+ Y[\d.-]+ S0$/.test(l)), z = g.indexOf('G0 Z0 S0');
  assert.ok(xy >= 0 && z === xy + 1, 'over the start, then Z0');
  assert.ok(g.findIndex((l) => /^M4|^G1/.test(l)) > z, 'before any burning');
  const f = lines({ travelFirst: true, focusZ: 2.5 });
  assert.equal(f[f.findIndex((l) => /^G0 X/.test(l)) + 1], 'G0 Z2.5 S0', 'the focus height instead of Z0');
  assert.ok(!lines({}).some((l) => /^G0 Z/.test(l)), 'starting at the head: no Z move');
  assert.throws(() => N.gcode(job, { zUp: true, travelFirst: true }));
});

test('cut focus: cut cells burn lower than the labels, from the focus height or Z0', () => {
  const t = grid('cut');
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  const zAt = (g) => { let z = null; const out = []; for (const l of g.split('\n')) { const m = /^G0 Z([\d.-]+)/.exec(l); if (m) z = +m[1]; if (/^G1/.test(l)) out.push(z); } return out; };
  const g = N.gcode(job, { sMax: 1000, focusZ: 10, cutOffset: -4 });
  const cutLines = job.layers.filter(({ L }) => L.role === 'cut').reduce((a, { moves }) => a + moves.filter((m) => !m.r).length, 0);
  const zs = zAt(g);
  assert.equal(zs.filter((z) => z === 6).length, cutLines, 'every cut move at Z6');
  assert.ok(zs.slice(cutLines).every((z) => z === 10) && zs.length > cutLines, 'labels (last) back at the focus height');
  assert.ok(/Cut focus: cuts burn at Z6/.test(g));
  const z0 = N.gcode(job, { sMax: 1000, travelFirst: true, cutOffset: 2 });
  assert.ok(zAt(z0).every((z) => z === 2 || z === 0) && zAt(z0).includes(2) && zAt(z0).includes(0), 'from Z0 without a focus height');
  const below = N.gcode(job, { sMax: 1000, cutOffset: -4 });
  assert.ok(/^G0 Z-4 S0$/m.test(below) && /Cuts go below Z0/.test(below), 'below Z0 (Z0 = the laser in focus): allowed, with a note');
  assert.ok(!/^G0 Z/m.test(N.gcode(job, { sMax: 1000, cutOffset: 0 })), 'no offset: no Z moves');
  const e = grid('engrave'), ej = N.plan(e.art, e.layers, { anchor: 6, ax: 0, ay: 0 });
  assert.ok(zAt(N.gcode(ej, { sMax: 1000, focusZ: 10, cutOffset: -4 })).every((z) => z === 10), 'engraving stays at the focus height');
});

test('focus ladder from a Lowest Z: absolute heights, below Z0 too, still lowest first', () => {
  const zs = [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5];
  const t = N.focusLadder({ zs, length: 20, spacing: 4, power: 10, speed: 1000, absolute: true });
  assert.deepEqual(t.zs, zs, 'negative heights kept');
  const g = N.gcode(N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 }), { sMax: 1000 });
  const moves = g.split('\n').filter((l) => /^G0 Z|^G91/.test(l));
  assert.deepEqual(moves, zs.map((z) => `G0 Z${z} S0`), 'absolute moves, one per line, going up');
  assert.ok(g.indexOf('G0 Z-9 S0') < g.search(/^G1 /m), 'at the lowest height before burning');
  assert.ok(!/Cuts go below Z0/.test(g));
  const focused = N.gcode(N.plan(grid('cut').art, grid('cut').layers, { anchor: 6, ax: 0, ay: 0 }), { sMax: 1000, focusZ: -7, cutOffset: -4 });
  assert.ok(/G0 Z-11 S0/.test(focused) && !/Cuts go below Z0/.test(focused), 'a saved focus height: no Z0 warning');
});

test('focus ladder: lines at the spacing given, labels shrink to fit', () => {
  for (const spacing of [1.5, 4]) {
    const t = N.focusLadder({ zs: [0, 0.5, 1, 1.5], length: 40, spacing, power: 20, speed: 1500 });
    const ys = t.art.filter((s) => s.pts.length === 2 && Math.abs(s.pts[1][0] - s.pts[0][0] - 40) < 1e-6).map((s) => s.pts[0][1]);
    assert.deepEqual(ys.slice(1).map((y, i) => +(y - ys[i]).toFixed(6)), [spacing, spacing, spacing]);
    const labelH = Math.max(...t.art.filter((s) => s.pts.length > 2 || Math.abs(s.pts[1][0] - s.pts[0][0] - 40) > 1e-6).flatMap((s) => s.pts.map((p) => p[1]))) - Math.min(...t.art.flatMap((s) => s.pts.map((p) => p[1])));
    assert.ok(labelH <= 3 * spacing + Math.min(3, spacing * 0.7) + 1e-6, 'labels no taller than their rung');
  }
});

test('engrave rows: each scan line crosses the whole row, power cell to cell, beam off over the gaps', () => {
  const t = grid('engrave', { passes: 1, interval: 0.5 });
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 0, ay: 0 });
  const rows = job.layers.filter(({ L }) => L.id !== 'TL');
  assert.deepEqual(rows.map(({ L }) => L.speed), [3000, 1000], 'fastest row first');
  for (const { moves } of rows) {
    // one scan line: from a rapid to the next rapid
    const i0 = moves.findIndex((m) => m.r), i1 = moves.findIndex((m, i) => i > i0 && m.r);
    const line = moves.slice(i0 + 1, i1 < 0 ? undefined : i1);
    const powers = line.filter((m) => m.p > 0).map((m) => Math.round(m.p * 100));
    assert.deepEqual([...new Set(powers)].sort((a, b) => a - b), [10, 30, 50], 'every column on one line');
    assert.ok(line.filter((m) => m.p === 0).length >= 2, 'gaps with the beam off');
  }
  const g = N.gcode(job, { sMax: 1000 });
  assert.ok(/G1 X[\d.]+ Y[\d.]+ S300/.test(g) && /G1 X[\d.]+ Y[\d.]+ S500/.test(g), 'S changes within a line');
  // half the overscans of a cell-by-cell burn: 2 per line, not 2 per cell per line
  const leadIns = rows[0].moves.filter((m) => m.r).length;
  assert.equal(leadIns, job.layers[0].moves.filter((m) => m.r).length);
});

test('engrave cells can be wider than tall: rows closer, fewer scan lines', () => {
  const sq = grid('engrave', { interval: 0.5 }), flat = grid('engrave', { interval: 0.5, cellH: 4 });
  const at = (t, r, c) => t.cells.find((x) => x.r === r && x.c === c);
  assert.equal(at(flat, 1, 0).y - at(flat, 0, 0).y, 6, 'height + gap');
  assert.equal(at(flat, 0, 1).x - at(flat, 0, 0).x, 12, 'width + gap as before');
  assert.deepEqual([at(flat, 0, 0).w, at(flat, 0, 0).h], [10, 4]);
  const ys = (t) => t.art.filter((a) => a.closed).map((a) => Math.max(...a.pts.map((q) => q[1])) - Math.min(...a.pts.map((q) => q[1])));
  assert.ok(ys(flat).every((h) => Math.abs(h - 4) < 1e-9));
  const lines = (t) => N.plan(t.art, t.layers.filter((L) => L.id !== 'TL'), { anchor: 6, ax: 0, ay: 0 }).layers.reduce((n, { moves }) => n + moves.filter((m) => m.r).length, 0);
  assert.ok(lines(flat) < lines(sq) / 2, `${lines(flat)} vs ${lines(sq)} scan lines`);
  const b = N.bounds(flat.art);
  assert.ok(Math.abs(b.x0) < 1e-9 && Math.abs(b.y0) < 1e-9 && Math.abs(flat.size[1] - b.h) < 1e-9, 'labels fit, corner at 0');
});

test('powers in tenths: spread without float tails, Refine below 3% steps by 0.1%', () => {
  assert.deepEqual(N.spread(0.1, 0.5, 5, 0.1), [0.1, 0.2, 0.3, 0.4, 0.5]);
  assert.deepEqual(N.spread(10, 90, 5, 1), [10, 30, 50, 70, 90]);
  const o = { pFrom: 0.2, pTo: 1.8, cols: 5, sFrom: 1000, sTo: 8000, rows: 4, passes: 1 };
  const n = N.refineGrid('engrave', o, { powers: [0.2, 0.6, 1, 1.4, 1.8], speeds: [1000, 2000, 4000, 8000] }, { power: 0.6, speed: 2000, passes: 1 });
  assert.ok(n.pFrom >= 0.1 && n.pFrom < 0.6 && n.pTo > 0.6 && n.pTo < 1.2, JSON.stringify(n));
  assert.ok([n.pFrom, n.pTo].every((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9), 'tenths');
  const g = N.materialTest({ op: 'engrave', powers: N.spread(0.2, 1, 5, 0.1), speeds: [1000, 2000], cell: 10, gap: 2, interval: 0.1, passes: 1, labelPower: 5, labelSpeed: 1000 });
  const job = N.plan(g.art, g.layers.filter((L) => L.id !== 'TL'), { anchor: 6, ax: 0, ay: 0 });
  const s = [...new Set(N.gcode(job, { sMax: 1000 }).match(/ S\d+/g))].sort();
  assert.deepEqual(s, [' S0', ' S2', ' S4', ' S6', ' S8', ' S10'].sort(), '0.2-1% of S1000');
});

test('review fixes: a ladder from a Lowest Z started away moves over first; no Z before XY', () => {
  const t = N.focusLadder({ zs: [-2, -1.5, -1], length: 10, spacing: 3, power: 20, speed: 1500, absolute: true });
  const job = N.plan(t.art, t.layers, { anchor: 6, ax: 50, ay: 60 });
  const g = N.gcode(job, { sMax: 1000, travelFirst: true }).split('\n').filter((l) => !/^[;(]/.test(l));
  const firstXY = g.findIndex((l) => /^G0 X/.test(l)), firstZ = g.findIndex((l) => /^G0 Z/.test(l));
  assert.ok(firstXY >= 0 && firstXY < firstZ, g.slice(0, 5).join(' | '));
  assert.equal(g[firstZ], 'G0 Z-2 S0', 'straight to the first rung, not via Z0');
  assert.ok(g.indexOf('G0 Z-2 S0') < g.findIndex((l) => /^G1/.test(l)));
});

test('review fix: Refine next to the lowest power starts at one step, never 0%', () => {
  const g = { powers: [10, 30, 50, 70, 90], speeds: [1000, 2000, 4000, 8000] };
  const n = N.refineGrid('engrave', { pFrom: 10, pTo: 90, cols: 5, sFrom: 1000, sTo: 8000, rows: 4, passes: 1 }, g, { power: 10, speed: 2000, passes: 1 });
  assert.ok(n.pFrom >= 1 && n.pFrom < 10 && n.pTo > 10, JSON.stringify(n));
  assert.ok(!N.spread(n.pFrom, n.pTo, 5, 1).includes(0));
});
