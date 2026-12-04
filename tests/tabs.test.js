import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/core/index.js';

const rect = (x, y, w, h, color = '#ff0000') => ({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], closed: true, color });
const cutLayer = (tabs, passes = 2) => ({ id: 'L0', color: '#ff0000', name: 'Cut', role: 'cut', mode: 'Line', speed: 400, power: 90, passes, tabs });
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

test('tabRuns: evenly spaced tabs of the width, the rest cut', () => {
  const runs = N.tabRuns(rect(0, 0, 100, 50).pts, { count: 4, width: 3 });
  let pos = [0, 0], tab = 0, cut = 0, n = 0, was = false;
  for (const r of runs) { const d = len(pos, r.to); if (r.tab) { tab += d; if (!was) n++; } else cut += d; was = r.tab; pos = r.to; }
  assert.equal(n, 4);
  assert.ok(Math.abs(tab - 12) < 1e-6 && Math.abs(cut - 288) < 1e-6, `${tab} ${cut}`);
  assert.equal(N.tabRuns(rect(0, 0, 1, 1).pts, { count: 4, width: 3 }), null, 'no room: no tabs');
  const groups = (runs) => runs.filter((r, i) => r.tab && !(runs[i - 1] || {}).tab).length;
  assert.equal(groups(N.tabRuns(rect(0, 0, 5, 5).pts, { count: 4, width: 3 })), 3, 'fewer on a short outline: 20 mm holds 3');
});

test('a cut layer leaves tabs on its outer outline only: beam off, then scored on the last pass', () => {
  const art = [rect(0, 0, 100, 50), rect(40, 20, 10, 10)];
  const job = N.plan(art, [cutLayer({ on: true, count: 4, width: 3, power: 6 })], { anchor: 6, ax: 0, ay: 0 });
  const moves = job.layers[0].moves;
  const powers = new Map();
  let pos = null;
  for (const m of moves) { if (pos && !m.r) { const k = Math.round(m.p * 100); powers.set(k, (powers.get(k) || 0) + len(pos, [m.x, m.y])); } pos = [m.x, m.y]; }
  // outer 300 mm x 2 passes: 288 cut each pass, tabs 12 off then 12 at 6%; hole 40 mm x 2 cut
  assert.ok(Math.abs(powers.get(90) - (288 * 2 + 40 * 2)) < 1e-6, JSON.stringify([...powers]));
  assert.ok(Math.abs(powers.get(0) - 12) < 1e-6 && Math.abs(powers.get(6) - 12) < 1e-6, JSON.stringify([...powers]));
  const g = N.gcode(job, { sMax: 1000 });
  assert.ok(/ S60\b/.test(g) && / S0\b/.test(g));
  const off = N.plan(art, [cutLayer({ on: false, count: 4, width: 3, power: 6 })], { anchor: 6, ax: 0, ay: 0 });
  assert.ok(off.layers[0].moves.every((m) => m.r || m.p === 0.9), 'switched off: a plain cut');
  const score = N.plan(art, [{ ...cutLayer({ on: true, count: 4, width: 3, power: 6 }), role: 'score' }], { anchor: 6, ax: 0, ay: 0 });
  assert.ok(score.layers[0].moves.every((m) => m.r || m.p === 0.9), 'only cut layers');
});
