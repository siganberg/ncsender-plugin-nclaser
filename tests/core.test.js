import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/core/index.js';
import { dxf, line, circle, lwpoly, insert, ornament } from './helpers.js';

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('DXF: layers become shapes with their layer colour', () => {
  const r = N.readDxf(ornament());
  assert.equal(r.shapes.length, 6);
  const colors = new Set(r.shapes.map((s) => s.color));
  assert.deepEqual([...colors].sort(), ['#0000ff', '#ff0000', N.readDxf(ornament()).shapes.find((s) => s.layer === 'SHADE').color].sort());
  const bb = N.bounds(r.shapes);
  near(bb.w, 96, 0.05); near(bb.h, 96, 0.05);
});

test('DXF: inches are read as mm', () => {
  const r = N.readDxf(dxf({ units: 1, entities: [line('0', 0, 0, 2, 0)] }));
  near(N.bounds(r.shapes).w, 50.8);
  assert.equal(r.units, 'in');
});

test('DXF: a bulge of 1 is a half circle bulging the right way', () => {
  // (0,0) -> (10,0) with bulge 1: CCW half circle, centre (5,0), below the chord
  const r = N.readDxf(dxf({ entities: [lwpoly('0', [[0, 0, 1], [10, 0]], false)] }));
  const pts = r.shapes[0].pts;
  const lowest = Math.min(...pts.map((p) => p[1]));
  near(lowest, -5, 0.02);
  for (const p of pts) near(Math.hypot(p[0] - 5, p[1]), 5, 0.02);
});

test('DXF: a closed bulged polyline closes', () => {
  const r = N.readDxf(dxf({ entities: [lwpoly('0', [[0, 0], [10, 0, 1], [10, 10], [0, 10]], true)] }));
  const s = r.shapes[0];
  assert.ok(s.closed);
  near(N.bounds([s]).x1, 15, 0.02);
});

test('DXF: block inserts are placed, rotated and scaled', () => {
  const r = N.readDxf(dxf({
    blocks: [{ name: 'B', entities: [line('0', 0, 0, 10, 0)] }],
    entities: [insert('0', 'B', 100, 50, 90, 2)],
  }));
  const [a, b] = r.shapes[0].pts;
  near(a[0], 100); near(a[1], 50); near(b[0], 100); near(b[1], 70);
});

test('DXF: text is counted, not drawn', () => {
  const r = N.readDxf(dxf({ entities: [line('0', 0, 0, 1, 1), '  0\nTEXT\n  8\n0\n 10\n0\n 20\n0\n 30\n0\n 40\n5\n  1\nHello'] }));
  assert.equal(r.skipped.text, 1);
});

test('loose lines that meet join into one closed shape', () => {
  const r = N.readDxf(dxf({ entities: [line('0', 0, 0, 10, 0), line('0', 10, 10, 10, 0), line('0', 10, 10, 0, 0)] }));
  const { shapes, joined } = N.joinPaths(r.shapes);
  assert.equal(joined, 2);
  assert.equal(shapes.length, 1);
  assert.ok(shapes[0].closed);
});

test('SVG path data: lines, curves, arcs and relative moves', () => {
  const subs = N.parsePath('M10 10 h20 v20 H10 z m40 0 c0 10 20 10 20 0 a10 10 0 0 1 -20 0');
  assert.equal(subs.length, 2);
  assert.ok(subs[0].closed);
  assert.deepEqual(subs[0].pts[2], [30, 30]);
  const arcPts = subs[1].pts;
  near(arcPts[arcPts.length - 1][0], 50); near(arcPts[arcPts.length - 1][1], 10);
  // the arc a10 10 0 0 1 from (70,10) to (50,10) passes through (60, 20): sweep 1 is increasing angle
  assert.ok(arcPts.some((p) => Math.abs(p[0] - 60) < 0.2 && Math.abs(p[1] - 20) < 0.2));
});

test('hatch fills the inside of a ring and not its hole', () => {
  const ring = [{ closed: true, pts: N.circle(0, 0, 10) }, { closed: true, pts: N.circle(0, 0, 5) }];
  const lines = N.hatch(ring, { interval: 1 });
  const mid = lines.find((l) => l.length === 2);
  assert.ok(mid, 'a line through the hole has two spans');
  for (const l of lines) for (const [a, b] of l) for (const p of [a, b]) assert.ok(Math.hypot(...p) >= 4.9 && Math.hypot(...p) <= 10.01);
  assert.equal(lines.length, 20);
});

test('hatch at 90° runs up and down', () => {
  const sq = [{ closed: true, pts: [[0, 0], [10, 0], [10, 4], [0, 4], [0, 0]] }];
  const lines = N.hatch(sq, { interval: 1, angle: 90 });
  assert.equal(lines.length, 10);
  for (const [[a, b]] of lines) near(a[0], b[0]);
});

test('cut order: shapes inside others burn first', () => {
  const outer = { closed: true, pts: N.circle(0, 0, 20) }, inner = { closed: true, pts: N.circle(5, 0, 2) };
  const order = N.orderPaths([outer, inner]);
  near(N.bounds([order[0]]).w, 4, 0.01);
});

test('the ornament plans in burn order and writes laser G-code', () => {
  const r = N.readDxf(ornament());
  const layers = N.buildLayers(r.shapes);
  assert.deepEqual(layers.map((L) => [L.name, L.role]), [['CUT', 'cut'], ['LINES', 'score'], ['SHADE', 'fill']]);
  N.applyMaterial(layers, N.MATERIALS[0]);
  const job = N.plan(r.shapes, layers, { sx: 1, sy: 1, anchor: 6, ax: 10, ay: 20 });
  assert.deepEqual(job.layers.map((l) => l.L.name), ['SHADE', 'LINES', 'CUT']);
  near(job.bounds.x0, 10); near(job.bounds.y0, 20);
  const g = N.gcode(job, { name: 'ornament', maxS: 1000, air: true });
  assert.match(g, /^; ncLaser/);
  assert.ok(g.includes('M4 S0') && g.includes('M8') && g.trim().endsWith('M30'));
  assert.ok(!/G0[^\n]*S[1-9]/.test(g), 'no rapid with the beam on');
  assert.ok(/G1 [^\n]*S900/.test(g), 'cut at 90% of S1000');
  // the cut layer runs twice per shape: the hanging hole first
  const cut = job.layers[2].moves;
  const firstFeed = cut.find((m) => !m.r);
  assert.ok(Math.hypot(firstFeed.x - 58, firstFeed.y - 108) < 3, 'the small hole is cut before the outline');
  assert.ok(job.stats.seconds > 0 && job.stats.burnLength > 0);
});

test('placement: rotate 90° about the anchor and mirror', () => {
  const art = [{ closed: false, pts: [[0, 0], [20, 0], [20, 10]] }];
  const bb = N.placedBounds(art, { sx: 1, sy: 1, rot: 90, anchor: 6, ax: 0, ay: 0 });
  near(bb.w, 10); near(bb.h, 20); near(bb.x0, 0); near(bb.y0, 0);
  const m = N.placementMatrix(art, { sx: 2, sy: 2, mirror: true, anchor: 4, ax: 100, ay: 100 });
  const c = N.apply(m, [10, 5]);
  near(c[0], 100); near(c[1], 100);
});

test('colours: a layer colour is darkened on light material, lightened on the dark bed, kept when it reads', async () => {
  const { color } = await import('../src/core/index.js');
  const ply = color.over(color.parse('#d9c3a0'), 0.7, [30, 36, 46]);
  const grey = color.readableOn('#8fa3b8', ply, 3);
  assert.ok(color.contrast(color.parse(grey), ply) >= 3, grey);
  assert.ok(color.luminance(color.parse(grey)) < color.luminance(color.parse('#8fa3b8')));
  const dark = color.readableOn('#3030a0', [30, 36, 46], 3);
  assert.ok(color.contrast(color.parse(dark), [30, 36, 46]) >= 3, dark);
  assert.equal(color.readableOn('#ff5555', [30, 36, 46], 3), '#ff5555');
});

test('colours: every material and common layer colour reaches WCAG AA for graphics (3:1), with margin, and over its own fill', async () => {
  const { color, MATERIALS } = await import('../src/core/index.js');
  const { displayColor } = await import('../src/core/layers.js');
  const beds = [[30, 36, 46], [20, 24, 30], [45, 52, 64]];
  const raws = ['#ff0000', '#0000ff', '#000000', '#808080', '#ff00ff', '#00a000', '#ffff00', '#ffffff', '#8fa3b8', '#3a2a1a'];
  for (const bed of beds) {
    const bgs = [bed, color.over(bed, 0.7, [0x6f, 0x8a, 0xa8]), ...MATERIALS.map((m) => color.over(color.parse(m.swatch), 0.7, bed))];
    for (const bg of bgs) for (const raw of raws) {
      const col = color.parse(color.readableOn(displayColor(raw), bg, 4.5));
      assert.ok(color.contrast(col, bg) >= 4.5, `${raw} on ${bg}`);
      const a = color.fillAlpha(col, bg, 3);
      assert.ok(color.contrast(col, color.over(col, a, bg)) >= 3, `${raw} over its fill on ${bg}`);
    }
  }
});

test('motion: top speed and acceleration along a direction, ramps, overscan, short lines', () => {
  const m = { maxRate: [10000, 8000], accel: [700, 500] };
  assert.equal(N.motion.topSpeed(m, 0), 10000);
  assert.equal(N.motion.topSpeed(m, 90), 8000);
  assert.ok(Math.abs(N.motion.topSpeed(m, 45) - 8000 * Math.SQRT2) < 1e-6, 'a diagonal: Y runs out first');
  assert.ok(Math.abs(N.motion.rampLength(6000, 700) - 100 * 100 / 1400) < 1e-9);
  // 6000 mm/min at 700 mm/s^2: 7.14 mm, +20%, up to 0.5 mm: 9
  assert.equal(N.motion.autoOverscan(m, 6000, 0), 9);
  // capped at the axis's top speed first
  assert.equal(N.motion.autoOverscan(m, 20000, 0), N.motion.autoOverscan(m, 10000, 0));
  assert.equal(N.motion.autoOverscan({ maxRate: null, accel: null }, 6000, 0), null);
  // a 10 mm side, stop to stop, at the lower 500 mm/s^2: sqrt(5000) mm/s
  assert.ok(Math.abs(N.motion.reachable(m, 10) - Math.sqrt(5000) * 60) < 1e-6);
  assert.equal(N.motion.reachable({ maxRate: [3000, 3000], accel: [5000, 5000] }, 50), 3000);
});

test('plan: a layer faster than the machine runs at its top speed', () => {
  const art = [{ pts: [[0, 0], [10, 0], [10, 10], [0, 0]], closed: true, color: '#000000' }];
  const layers = [{ id: 'a', color: '#000000', mode: 'Line', role: 'score', speed: 12000, power: 10, passes: 1 }];
  const j = N.plan(art, layers, { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 6, ax: 0, ay: 0 }, { rapid: 5000, maxFeed: 8000 });
  const fs = j.layers[0].moves.filter((m) => !m.r).map((m) => m.f);
  assert.ok(fs.length && fs.every((f) => f === 8000), JSON.stringify(fs));
});

test('a layer named with tabs is a cut; table is not', () => {
  const sq = (layer, color) => ({ pts: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], closed: true, color, layer });
  const L = N.buildLayers([sq('cut tabs', '#123456'), sq('C02_tab', '#223344'), sq('Tabs', '#333333'), sq('table top', '#444444')]);
  assert.deepEqual(L.map((x) => [x.name, x.role]), [['cut tabs', 'cut'], ['C02_tab', 'cut'], ['Tabs', 'cut'], ['table top', 'score']]);
  assert.ok(N.TAB_WORD.test('tab') && !N.TAB_WORD.test('stable') && !N.TAB_WORD.test('table'));
});
