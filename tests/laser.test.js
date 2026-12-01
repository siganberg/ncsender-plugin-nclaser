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
  assert.match(g, /power 1-100% = S0-S1000/);
});

test('the old maxS option still works', () => {
  const j = job([square(0, 0, 20, '#ff0000', 'CUT')], (ls) => { ls[0].power = 90; });
  assert.ok(/G1 [^\n]*S900\b/.test(N.gcode(j, { maxS: 1000 })));
});

test('comments: printable ASCII, no ! ? ~, 79 characters a line at most', () => {
  const name = 'Señal — de prueba para el taller de mi amigo, versión “final” final! ¿listo? ~ 2×3 µm 45°.svg';
  const art = [square(0, 0, 20, '#ff0000', 'Cut! outline ~ Café?'), square(30, 0, 20, '#000000', 'Ëngrave — fill')];
  const g = N.gcode(job(art), { name, laser: { name: 'K60™', spindle: 1 } });
  for (const line of g.trim().split('\n')) {
    assert.ok(line.length <= 79, `too long: ${line}`);
    assert.ok(/^[\x20-\x7e]*$/.test(line), `not printable ASCII: ${JSON.stringify(line)}`);
    assert.ok(!/[!?~]/.test(line), `realtime character: ${line}`);
  }
  assert.match(g, /; ncLaser - Senal - de prueba/);
  assert.match(g, /; Cut outline Cafe: cut/);
  assert.match(g, /2x3 um 45 deg/);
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

test('fractions and symbols in comments stay readable', () => {
  assert.equal(N.commentText('½ in × ¾ in, 45°'), '1/2 in x 3/4 in, 45 deg');
});

test('the Tool Library decides which lasers exist: one there is no choice', () => {
  const k60tool = { id: 7, name: 'LaserTree 60W laser module', type: 'flat', metadata: { notes: 'Laser Module\nLT-K60', sku: 'LaserTree' } };
  const bit = { id: 1, name: '1/4" Compression bit', type: 'flat', metadata: { notes: 'cuts laser-cut parts too' } };
  assert.deepEqual(N.laser.resolveLasers([bit, k60tool]), [{ id: 'tool:7', name: 'LaserTree 60W laser module', tool: 'LaserTree 60W laser module' }],
    'a bit whose notes mention lasers is not a laser');
  const r2tool = { id: 9, name: 'R2 IR 2W', type: 'laser', metadata: { notes: '' } };
  const skuTool = { id: 10, name: 'Blue module', type: 'flat', sku: 'LASER-5W' };
  assert.deepEqual(N.laser.resolveLasers([k60tool, bit, r2tool, skuTool]).map((l) => l.id), ['tool:7', 'tool:9', 'tool:10'], 'by name, type or SKU');
  assert.deepEqual(N.laser.resolveLasers([bit]), []);
  assert.deepEqual(N.laser.resolveLasers(null), [], 'the Tool Library unreadable: none (the firmware laser alone)');
});

test('laser tools: the word laser, not laser-cut or laser engraved, not a bit type; ids kept apart', () => {
  const tools = [
    { id: 1, name: 'Laser-cut template router', type: 'flat' },
    { id: 2, name: '1/4 Downcut', type: 'flat', metadata: { sku: 'LASERGRAVED-123' } },
    { id: 3, name: 'Laser engraved V-bit set', type: 'flat' },
    { id: 4, name: '60 deg laser V-bit', type: 'v-bit' },
    { id: 5, name: 'LaserTree 60W laser module', type: 'flat' },
    { id: 6, name: 'Blue diode', type: 'laser' },
    { name: 'Laser A' }, { name: 'Laser A' },
  ];
  assert.deepEqual(N.laser.resolveLasers(tools).map((l) => l.id), ['tool:5', 'tool:6', 'tool:Laser A', 'tool:Laser A#2']);
});

test('presets saved for a laser no longer in the Tool Library count for the picked one', () => {
  const pres = N.laser.readPresets([
    { material: 'Oak', op: 'cut', power: 90, feed: 300, passes: 2, laserId: 'tool:42' },
    { material: 'Ply', op: 'cut', power: 80, feed: 400, passes: 1, laserId: 'laser0' },
    { material: 'Card', op: 'score', power: 10, feed: 2000, passes: 1 },
    { material: 'Slate', op: 'engrave', power: 60, feed: 3000, passes: 1, laserId: 'tool:9' },
  ]);
  const one = N.laser.presetMaterials(pres, 'tool:42', 'nl:', ['tool:42']).map((m) => m.name);
  assert.deepEqual(one, ['Oak', 'Ply', 'Card', 'Slate'], 'one laser: everything saved before counts for it');
  const two = N.laser.presetMaterials(pres, 'tool:42', 'nl:', ['tool:42', 'tool:9']).map((m) => m.name);
  assert.deepEqual(two, ['Oak', 'Ply', 'Card'], "the other laser's own preset stays with it");
});

test('laser tools: common laser names found, laser-cut and lasercut bits not', () => {
  const found = (name) => N.laser.laserTools([{ id: 1, name, type: 'flat' }]).length === 1;
  for (const n of ['Laser Engraver 10W', 'xTool 20W Laser Cutting Module', 'Laser etcher', 'Opt Lasers PLH3D', 'LaserTree 20W', '10W Laser Module']) assert.ok(found(n), n);
  for (const n of ['1/4" bit for laser-cut templates', 'lasercut jig bit', 'Laser-cut acrylic jig', 'Laser engraved sign bit']) assert.ok(!found(n), n);
});

test('power: a small S range keeps decimals, a large one whole numbers', () => {
  assert.deepEqual([10, 40, 50, 90].map((p) => N.laser.sFor(p, { sMin: 0, sMax: 1 })), [0.1, 0.4, 0.5, 0.9]);
  assert.equal(N.laser.sFor(0, { sMin: 0, sMax: 1 }), 0);
  assert.equal(N.laser.sFor(33, { sMin: 0, sMax: 1000 }), 330);
  assert.equal(N.laser.sFor(50, { sMin: 10, sMax: 1000 }), 505);
});

test('which head is selected: one spindle is the laser, unless grblHAL has the spindle offset plugin', () => {
  const one = { spindles: [{ num: 0 }], offset: { available: false } };
  assert.equal(N.laser.laserSelected(one, {}, {}), true);
  const withOffset = { spindles: [{ num: 0 }], offset: { available: true, x: 0, y: 0, updateG92: false } };
  assert.equal(N.laser.laserSelected(withOffset, {}, {}), null);
  assert.equal(N.laser.laserSelected(withOffset, { laserMode: false }, {}), false);
});

test('air assist: ncSender switches that stay on, then M8 and M7; off commands as ncSender makes them', () => {
  const ncs = { auxOutputs: [
    { id: 'a1', name: 'Air pump', on: 'M64 P0', enabled: true },
    { id: 'a2', name: 'Vacuum', on: 'M8', enabled: true },
    { id: 'a3', name: 'Blast', on: 'M64 P1', enabled: true, quickSec: 1 },
    { id: 'a4', name: 'Jog air', on: 'M64 P2', enabled: true, holdToActivate: true },
    { id: 'a5', name: 'Off one', on: 'M64 P3', enabled: false },
    { id: 'a6', name: 'Bridge out 2', on: '(DONGLE:xio:out 2 1)', enabled: true },
    { id: 'a7', name: 'Macro', on: 'G4 P1', enabled: true },
  ] };
  const c = N.air.airChoices(ncs);
  assert.deepEqual(c.map((x) => [x.name, x.on, x.off]), [
    ['Air pump', 'M64 P0', 'M65 P0'], ['Vacuum', 'M8', 'M9'], ['Bridge out 2', '(DONGLE:xio:out 2 1)', '(DONGLE:xio:out 2 0)'], ['M7 (mist)', 'M7', 'M9'],
  ]);
  assert.equal(N.air.airChoice(c, undefined).name, 'Air pump');
  assert.equal(N.air.airChoice(c, 'M7').on, 'M7');
  assert.equal(N.air.airChoice(N.air.airChoices({}), 'sw:gone').on, 'M8');
  const j = job([square(0, 0, 10, '#ff0000')]);
  const g = N.gcode(j, { air: { on: 'M64 P0', off: 'M65 P0' }, airName: 'Air pump' });
  assert.match(g, /; Air assist: Air pump, M64 P0 on, M65 P0 at the end\./);
  assert.ok(g.indexOf('\nM64 P0\n') > 0 && g.indexOf('\nM65 P0\n') > g.indexOf('\nM64 P0\n'));
});
