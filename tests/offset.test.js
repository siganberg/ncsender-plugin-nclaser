// The spindle-to-laser offset and the crosshair's, as Laser Toolbox measured them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/core/index.js';
const O = N.offset;

test('spindle-to-laser offset: laser over the mark less the tip over it; the commands that store it', () => {
  const off = O.laserOffset([120.5, 200.25], [70.25, 212.75]);
  assert.deepEqual(off, { x: 50.25, y: -12.5 });
  assert.deepEqual(O.offsetCommands(off), ['$770=50.250', '$771=-12.500', '$772=1']);
  assert.deepEqual(O.offsetCommands({ x: -0.0001, y: 3 }), ['$770=0.000', '$771=3.000', '$772=1'], 'no -0');
  assert.equal(O.offsetProblem(off), '');
  assert.match(O.offsetProblem({ x: 0.2, y: 0.1 }), /under 1 mm/);
  assert.match(O.offsetProblem({ x: 500, y: 0 }), /500 mm/);
  assert.ok(O.sameOffset({ x: 50.25, y: -12.5 }, { x: 50.251, y: -12.499 }));
  assert.ok(!O.sameOffset({ x: 50.25, y: -12.5 }, { x: 50.26, y: -12.5 }));
});

test("crosshair: its offset from the beam, the point it shows, and work zero there in the spindle's frame", () => {
  // laser over the mark at machine 120,200; crosshair over it after moving the head to 108,215
  const cross = O.crosshairOffset([108, 215], [120, 200]);
  assert.deepEqual(cross, { x: -12, y: 15 });
  // the head at laser spot 120,200: the crosshair shows 132,185 (the beam moves -cross to burn there)
  assert.deepEqual(O.pointUnderCrosshair([120, 200], cross), [132, 185]);
  // round trip: move the head by -cross and the beam is over what the crosshair showed
  const spot = O.pointUnderCrosshair([108, 215], cross);
  assert.deepEqual(spot, [120, 200], 'with the crosshair on the mark, the point it shows is the mark');
  // spindle frame: the tip would be at mpos - cross - laserOff
  assert.equal(O.zeroAtCrosshairCommand([108, 215], cross, { x: 50, y: -12.5 }, 5), 'G21 G10 L2 P5 X70.000 Y212.500');
  assert.deepEqual(O.activeWcs({ workspace: 'G58' }), { name: 'G58', index: 5 });
  assert.deepEqual(O.activeWcs({ workspace: 'g59.1' }), { name: 'G59.1', index: 7 });
  assert.deepEqual(O.activeWcs({}), { name: 'G54', index: 1 });
});

test('the mark is a cross centred on its origin, burned as one scored layer', () => {
  const m = O.markArt(6, 10, 1000);
  const b = N.bounds(m.art);
  assert.deepEqual([b.x0, b.x1, b.y0, b.y1], [-3, 3, -3, 3]);
  const job = N.plan(m.art, m.layers, { anchor: 4, ax: 40, ay: 30 });
  assert.deepEqual([job.bounds.x0 + job.bounds.w / 2, job.bounds.y0 + job.bounds.h / 2], [40, 30], 'centred on the laser spot');
  const g = N.gcode(job, { sMax: 1000, startAt: [40, 30] });
  assert.ok(/S100\b/.test(g) && /F1000\b/.test(g));
  assert.match(g.trim().split('\n').slice(-2)[0], /^G0 X40 Y30$/, 'ends with the beam over the centre');
});

test('$384 read: G92 saved at program end unless $384=1', () => {
  assert.equal(N.laser.analyzeMachine({ settings: { 384: { value: '0' } } }).g92Saved, true);
  assert.equal(N.laser.analyzeMachine({ settings: { 384: { value: '1' } } }).g92Saved, false);
  assert.equal(N.laser.analyzeMachine({ settings: {} }).g92Saved, null);
});

test('G92 now and a stray G92 shift; where things sit for people', () => {
  const ms = (wco, g54) => ({ workspace: 'G54', WCO: wco, g54 });
  assert.deepEqual(O.g92Now(ms('198.25,355.447,-101.1', '198.25,355.447,-27.3')), { x: 0, y: 0 });
  assert.equal(O.strayG92(ms('198.25,355.447,0', '198.25,355.447,0'), null), null, 'none');
  const held = { x: 50, y: -12.5, updateG92: true };
  assert.equal(O.strayG92(ms('248.25,342.947,0', '198.25,355.447,0'), held), null, "the laser's own shift ($772=1, laser selected)");
  assert.deepEqual(O.strayG92(ms('208.25,355.447,0', '198.25,355.447,0'), held), { x: 10, y: 0 }, 'another G92');
  assert.deepEqual(O.strayG92(ms('248.25,342.947,0', '198.25,355.447,0'), { ...held, updateG92: false }), { x: 50, y: -12.5 }, 'with $772=0 nothing should be in G92');
  assert.equal(O.g92Now({ workspace: 'G55', WCO: '1,2,3' }), null, 'no origin for G55: unknown');
  assert.deepEqual(O.sitsAt({ x: 50, y: -12.5 }), { x: -50, y: 12.5 });
  assert.equal(N.laser.analyzeMachine({ settings: { 13: { value: '1' } } }).reportInches, true);
});
