// The laser's spindle and power range, Laser Toolbox's presets, safe
// comments and the G-code options that come from them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/core/index.js';

// A router with a VFD as spindle 0 and a laser on PWM2 as spindle 1 (the
// shape grblHAL's /api/firmware gives: settings by id with formats)
const SPINDLES = 'PWM,PWM2,Huanyang v1,Huanyang P2A';
const PWM_OPTS = 'Enable,RPM controls spindle enable signal,Disable laser mode capability,Enable ramping,Ignore on/off delays';
const HOMING = 'Enable,Enable single axis commands,Homing on startup required,Set machine origin to 0,Two switches shares one input';
const router = (extra = {}) => ({
  settings: {
    22: { id: 22, format: HOMING, value: String(1 | 8) }, 23: { id: 23, value: '3' },
    30: { id: 30, value: '24000.000' }, 32: { id: 32, value: '0' },
    395: { id: 395, format: SPINDLES, value: '2' },
    511: { id: 511, format: 'Disabled,' + SPINDLES, value: '2' },
    9: { id: 9, format: PWM_OPTS, value: '1' }, 709: { id: 709, format: PWM_OPTS, value: '1' },
    730: { id: 730, value: '1000.000' }, 731: { id: 731, value: '0' },
    130: { id: 130, value: '812' }, 131: { id: 131, value: '1230' },
    ...extra,
  },
});

const square = (x, y, w, color, layer) => ({ pts: [[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]], closed: true, color, layer });
function job(art, setup = () => {}) {
  const layers = N.buildLayers(art);
  setup(layers);
  return N.plan(art, layers, { anchor: 6, ax: 0, ay: 0 });
}

test('a VFD with a laser on PWM2: the laser is spindle 1, S0-1000, not $30', () => {
  const m = N.laser.analyzeMachine(router());
  assert.deepEqual(m.spindles.map((s) => [s.num, s.type, s.laserCapable]), [[0, 'Huanyang v1', false], [1, 'PWM2', true]]);
  assert.equal(m.laser.num, 1);
  assert.deepEqual(N.laser.powerRange(null, m.laser), { sMin: 0, sMax: 1000 });
  assert.equal(m.laserMode, false);
});

test('aux outputs only on grblHAL and FluidNC (classic Grbl stops at M64)', () => {
  assert.equal(N.laser.analyzeMachine({ protocol: 'grblhal', settings: {} }).auxOk, true);
  assert.equal(N.laser.analyzeMachine({ protocol: 'fluidnc', settings: {} }).auxOk, true);
  assert.equal(N.laser.analyzeMachine({ protocol: 'grbl', settings: {} }).auxOk, false);
});

test('one PWM spindle (Grbl, or no $395): $30 is the range; no $32 (FluidNC) is unknown', () => {
  const m = N.laser.analyzeMachine({ settings: { 30: { value: '255' } } });
  assert.equal(m.laser.num, 0);
  assert.equal(N.laser.powerRange(null, m.laser).sMax, 255);
  assert.equal(m.laserMode, null);
  const bare = N.laser.analyzeMachine({ settings: { 30: '1000', 32: '1' } });
  assert.equal(bare.laser.sMax, 1000);
  assert.equal(bare.laserMode, true);
});

test('a laser profile narrows the range; S runs sMin..sMax for 1-100%', () => {
  const r = N.laser.powerRange({ sMin: 100, sMax: 800 }, { sMax: 1000 });
  assert.deepEqual(r, { sMin: 100, sMax: 800 });
  assert.equal(N.laser.sFor(0, r), 0);
  assert.equal(N.laser.sFor(50, r), 450);
  assert.equal(N.laser.sFor(100, r), 800);
  assert.equal(N.laser.powerRange({ sMax: 5000 }, { sMax: 1000 }).sMax, 1000, 'never above the spindle');
  assert.deepEqual(N.laser.powerRange(null, { sMax: 1000, sMin: 100 }), { sMin: 100, sMax: 1000 }, "the spindle's minimum ($731) is the floor: below it grblHAL burns at it anyway");
  assert.deepEqual(N.laser.powerRange({ sMin: 50 }, { sMax: 1000, sMin: 100 }).sMin, 100);
});

test('the G-code burns at the laser range: 20% is S200 on S0-1000, not S4800 from $30', () => {
  const m = N.laser.analyzeMachine(router());
  const r = N.laser.powerRange(null, m.laser);
  const j = job([square(0, 0, 20, '#ff0000', 'CUT')], (ls) => { ls[0].power = 20; });
  const g = N.gcode(j, { name: 'x', ...r });
  assert.ok(/G1 [^\n]*S200\b/.test(g), 'burns at S200');
  assert.ok(!/S4800/.test(g));
  assert.match(g, /power S0-S1000 = 0-100%/);
});

test('the old maxS option still works', () => {
  const j = job([square(0, 0, 20, '#ff0000', 'CUT')], (ls) => { ls[0].power = 90; });
  assert.ok(/G1 [^\n]*S900\b/.test(N.gcode(j, { maxS: 1000 })));
});

test('comments: printable ASCII, no ! ? ~, 79 characters a line at most', () => {
  const name = 'Señal — de prueba para el taller de mi amigo, versión “final” final! ¿listo? ~ 2×3 µm 45°.svg';
  const art = [square(0, 0, 20, '#ff0000', 'Cut! outline ~ Café?'), square(30, 0, 20, '#000000', 'Ëngrave — fill')];
  const g = N.gcode(job(art), { name, laser: { name: 'K60™', spindle: 1, powerMode: '40 W!' } });
  for (const line of g.trim().split('\n')) {
    assert.ok(line.length <= 79, `too long: ${line}`);
    assert.ok(/^[\x20-\x7e]*$/.test(line), `not printable ASCII: ${JSON.stringify(line)}`);
    assert.ok(!/[!?~]/.test(line), `realtime character: ${line}`);
  }
  assert.match(g, /; ncLaser - Senal - de prueba/);
  assert.match(g, /; Cut outline Cafe: cut/);
  assert.match(g, /2x3 um 45 deg/);
  assert.match(g, /Set the K60TM to its 40 W power mode/);
  assert.match(g, /Select the K60TM \(spindle 1\)/);
});

test('a long word is split, never past 79', () => {
  const out = N.comments('x'.repeat(200));
  assert.equal(out.join('').replace(/; /g, ''), 'x'.repeat(200));
  assert.ok(out.every((l) => l.length <= 79));
});

test('air assist on M7, M8 or an aux output; focus Z before the beam; G20 back for inch users', () => {
  const j = job([square(0, 0, 20, '#ff0000', 'CUT')]);
  const aux = N.gcode(j, { air: 'aux:2', focusZ: 30, imperial: true }).split('\n');
  const at = (t) => aux.indexOf(t);
  assert.ok(at('M64 P2') > 0 && at('M65 P2') > at('M64 P2'));
  assert.ok(at('G0 Z30 S0') > 0 && at('G0 Z30 S0') < at('M4 S0'), 'focus before the beam');
  assert.ok(at('G20') > at('M5 S0') && at('G20') < at('M30'));
  const m7 = N.gcode(j, { air: 'M7' });
  assert.ok(m7.includes('\nM7\n') && m7.includes('\nM9\n') && !m7.includes('M8'));
  const none = N.gcode(j, { air: '' });
  assert.ok(!/M[789]\b/.test(none) && !/G20|G0 Z/.test(none));
  assert.ok(N.gcode(j, { air: true }).includes('\nM8\n'), 'true means M8 as before');
});

test("reach includes the fill's overscan, bounds the artwork alone", () => {
  const j = job([square(10, 10, 20, '#000000', 'ENGRAVE')], (ls) => { ls[0].mode = 'Fill'; ls[0].overscan = 2.5; ls[0].angle = 0; });
  assert.equal(Math.round(j.bounds.x0 * 1000) / 1000, 0);
  assert.ok(Math.abs(j.reach.x0 - -2.5) < 1e-6, `reach x0 ${j.reach.x0}`);
  assert.ok(Math.abs(j.reach.x1 - 22.5) < 1e-6);
  const line = job([square(10, 10, 20, '#ff0000', 'CUT')]);
  assert.deepEqual(line.reach, line.bounds, 'lines go no further than the art');
});

test('homing settings tell which side of zero the bed is on', () => {
  assert.deepEqual(N.laser.analyzeMachine(router()).homing, [1, 1], 'origin 0 at the switch, homing negative: positive');
  assert.deepEqual(N.laser.analyzeMachine(router({ 23: { id: 23, value: '0' } })).homing, [-1, -1]);
  assert.deepEqual(N.laser.analyzeMachine(router({ 22: { id: 22, format: HOMING, value: '1' } })).homing, [-1, -1], 'no origin at 0: Grbl negative space');
  assert.equal(N.laser.analyzeMachine({ settings: { 22: '1' } }).homing, null, 'classic Grbl: can not tell');
});

const TOOLBOX = {
  laserId: 'r2',
  lasers: [
    { id: 'k60', name: 'K60', spindle: 1, sMin: 0, sMax: 1000, airOut: 'M8', focusZ: 30, useFocus: true, mode: '40 W' },
    { id: 'r2', name: 'R2', spindle: null, sMin: 10, sMax: 900, airOut: 'aux:1', focusZ: 12, useFocus: false },
  ],
  presets: [
    { material: 'Birch 3 mm', op: 'cut', power: 90, feed: 300, passes: 2, focusZ: 28, laserId: 'k60' },
    { material: 'birch 3 mm', op: 'engrave', power: 30, feed: 6000, passes: 1, interval: 0.08, laserId: 'k60' },
    { material: 'Slate', op: 'engrave', power: 60, feed: 3000, passes: 1, laserId: 'r2' },
    { material: 'Card', op: 'score', power: 10, feed: 2000, passes: 1 },
    { material: 'Broken', op: 'engrave', power: 'x', feed: 100 },
  ],
};

test("Laser Toolbox: its lasers, and presets grouped by material for the picked laser", () => {
  const t = N.laser.readToolbox(TOOLBOX);
  assert.equal(t.laserId, 'r2');
  assert.deepEqual(t.lasers.map((l) => [l.name, l.airOut, l.powerMode]), [['K60', 'M8', '40 W'], ['R2', 'aux:1', '']]);
  assert.equal(t.presets.length, 4, 'the broken one is left out');
  const k60 = N.laser.toolboxMaterials(t.presets, 'k60');
  assert.deepEqual(k60.map((m) => m.name), ['Birch 3 mm', 'Card'], 'same material, any case: one entry; no laser: every laser');
  assert.deepEqual(k60[0].cut, [300, 90, 2]);
  assert.deepEqual(k60[0].fill, [6000, 30, 1]);
  assert.equal(k60[0].score, undefined);
  assert.equal(k60[0].interval, 0.08);
  assert.equal(k60[0].focusZ, 28);
  assert.deepEqual(N.laser.toolboxMaterials(t.presets, 'r2').map((m) => m.name), ['Slate', 'Card']);
  assert.equal(N.laser.readToolbox({}), null);
  assert.equal(N.laser.readToolbox({ lasers: [{ id: 'a' }], laserId: 'gone' }).laserId, 'a');
});

test('a material without a role leaves those layers alone; its interval goes to fills', () => {
  const layers = N.buildLayers([square(0, 0, 20, '#ff0000', 'CUT'), square(30, 0, 20, '#0000ff', 'SCORE'), square(60, 0, 20, '#000000', 'ENGRAVE')]);
  layers[2].mode = 'Fill';
  N.applyMaterial(layers, N.MATERIALS[0]);
  const before = { ...layers[1] };
  N.applyMaterial(layers, { cut: [300, 90, 2], fill: [6000, 30, 1], interval: 0.08 });
  assert.deepEqual([layers[0].speed, layers[0].power, layers[0].passes], [300, 90, 2]);
  assert.deepEqual([layers[1].speed, layers[1].power, layers[1].passes], [before.speed, before.power, before.passes]);
  assert.equal(layers[2].interval, 0.08);
});

test('with two spindles the laser must be selected: Pro Laser Mode, else the G92 offset', () => {
  const m = N.laser.analyzeMachine(router());
  assert.equal(N.laser.laserSelected(m, { laserMode: false }, null), false);
  assert.equal(N.laser.laserSelected(m, { laserMode: true }, null), true);
  assert.equal(N.laser.laserSelected(m, {}, null), null, 'no switch and no offset: unknown');
  const off = N.laser.analyzeMachine(router({ 770: { value: '50' }, 771: { value: '-20' }, 772: { value: '1' } }));
  const ms = (wco) => ({ WCO: wco, workspace: 'G54', g54: '100,100,0' });
  assert.equal(N.laser.laserSelected(off, {}, ms('150,80,0')), true);
  assert.equal(N.laser.laserSelected(off, {}, ms('100,100,0')), false);
  assert.equal(N.laser.laserSelected(off, {}, ms('101,100,0')), null);
  const single = N.laser.analyzeMachine({ settings: { 30: '1000' } });
  assert.equal(N.laser.laserSelected(single, { laserMode: false }, null), true, 'a laser-only machine has nothing else to select');
});

test('module power on an output: on and a wait before the beam, off at the end; shared with air: once', () => {
  const art = [{ pts: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], closed: true, color: '#ff0000', layer: 'CUT' }];
  const layers = N.buildLayers(art);
  const j = N.plan(art, layers, { anchor: 6, ax: 0, ay: 0 });
  const g = N.gcode(j, { air: 'M8', module: { out: 'aux:2', delay: 1.5 } }).split('\n');
  const at = (t) => g.indexOf(t);
  assert.ok(at('M64 P2') > 0 && at('G4 P1.5') === at('M64 P2') + 1 && at('G4 P1.5') < at('M4 S0'));
  assert.ok(at('M65 P2') > at('M5 S0') && at('M65 P2') < at('M30'));
  const same = N.gcode(j, { air: 'M8', module: { out: 'M8', delay: 0 } });
  assert.equal(same.match(/^M8$/gm).length, 1);
  assert.equal(same.match(/^M9$/gm).length, 1);
  assert.ok(!/G4/.test(same));
});

test('fractions and symbols in comments stay readable', () => {
  assert.equal(N.commentText('½ in × ¾ in, 45°'), '1/2 in x 3/4 in, 45 deg');
});

test('the Tool Library decides which lasers exist; Laser Toolbox settings attach by name', () => {
  const tb = N.laser.readToolbox({ laserId: 'r2', lasers: [{ id: 'laser0', name: 'K60', airOut: 'aux:1', mode: '40 W' }, { id: 'r2', name: 'R2', sMax: 900 }] });
  const k60tool = { id: 7, name: 'LaserTree 60W laser module', type: 'flat', metadata: { notes: 'Laser Module\nLT-K60\nWavelength 450nm', sku: 'LaserTree' } };
  const bit = { id: 1, name: '1/4" Compression bit', type: 'flat', metadata: { notes: '' } };
  // one laser tool (the K60): only it, with Laser Toolbox's K60 settings, even though Laser Toolbox picked the R2
  let r = N.laser.resolveLasers([bit, k60tool], tb);
  assert.deepEqual(r.lasers.map((l) => [l.id, l.name, l.airOut]), [['laser0', 'K60', 'aux:1']]);
  assert.equal(r.laserId, 'laser0');
  // a second laser tool appears: both, and the picker would show
  const r2tool = { id: 9, name: 'xTool R2 IR laser 2W', type: 'flat', metadata: { notes: '' } };
  r = N.laser.resolveLasers([k60tool, bit, r2tool], tb);
  assert.deepEqual(r.lasers.map((l) => l.id), ['laser0', 'r2']);
  assert.equal(r.laserId, 'r2', "Laser Toolbox's pick when it is there");
  // a laser tool Laser Toolbox doesn't know: its own plain profile (firmware spindle, M8 air)
  r = N.laser.resolveLasers([{ id: 4, name: 'Diode laser 10W', type: 'laser' }], tb);
  assert.deepEqual(r.lasers.map((l) => [l.id, l.name, l.airOut, l.spindle]), [['tool:4', 'Diode laser 10W', 'M8', null]]);
  // no laser in the Tool Library: Laser Toolbox's picked one alone; unreadable: Laser Toolbox's list
  assert.deepEqual(N.laser.resolveLasers([bit], tb).lasers.map((l) => l.id), ['r2']);
  assert.deepEqual(N.laser.resolveLasers(null, tb).lasers.map((l) => l.id), ['laser0', 'r2']);
  assert.deepEqual(N.laser.resolveLasers([], null), { lasers: [], laserId: null });
  // "R2" must be a word: not matched inside "R25"
  assert.equal(N.laser.resolveLasers([{ id: 5, name: 'Laser R25 head' }], tb).lasers[0].id, 'tool:5');
});
