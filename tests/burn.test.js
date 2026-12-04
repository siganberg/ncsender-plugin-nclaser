import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import * as N from '../src/core/index.js';

// A zip with one deflated file, as BurnCraft writes it
function zip(name, text) {
  const data = Buffer.from(text), comp = zlib.deflateRawSync(data), nm = Buffer.from(name);
  const crc = zlib.crc32 ? zlib.crc32(data) : 0;
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nm.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
  cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(0, 42);
  const body = Buffer.concat([local, nm, comp]), cdir = Buffer.concat([cen, nm]);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cdir.length, 12); end.writeUInt32LE(body.length, 16);
  return new Uint8Array(Buffer.concat([body, cdir, end]));
}
const sq = (x, y, w, layer, t = [1, 0, 0, 1, 0, 0]) => ({ layer, type: 'path', transform: t,
  points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + w }, { x, y: y + w }], segments: [['line', 0, 1], ['line', 1, 2], ['line', 2, 3], ['line', 3, 0]] });
const L = (index, name, mode, extra = {}) => ({ index, name, mode, output: true, speed: 2000, max_power: 80, min_power: 60, passes: 2, interval: 0.15, angle: 0, bidirectional: false, tabs: { on: false, count: 4, width: 0.5 }, ...extra });

test('readBurn: shapes with transforms, curves and several contours; layers by number with names and modes', async () => {
  const curve = { layer: 3, type: 'path', transform: [1, 0, 0, 1, 0, 0],
    points: [{ x: 0, y: 0, out: [0, 5], in: [0, 0] }, { x: 10, y: 0, in: [10, 5], out: [10, 0] }],
    segments: [['curve', 0, 1], ['line', 1, 0]] };
  const twoLoops = { layer: 0, type: 'path', transform: [1, 0, 0, 1, 0, 0],
    points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 5, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 10 }],
    segments: [['line', 0, 1], ['line', 1, 2], ['line', 2, 0], ['line', 3, 4], ['line', 4, 5], ['line', 5, 3]] };
  const doc = { format: 'BurnCraft project', format_version: 1, project: {
    shapes: [sq(0, 0, 10, 1, [2, 0, 0, 2, 100, 50]), twoLoops, curve, sq(30, 0, 5, 4)],
    layers: [L(0, 'cut', 'Line'), L(1, 'cut', 'Line', { tabs: { on: true, count: 3, width: 1 } }), L(3, 'engrave', 'Fill'), L(4, 'mark', 'Line', { output: false })] } };
  const r = await N.readBurn(zip('burncraft.json', JSON.stringify(doc)));
  const of = (name) => r.shapes.filter((s) => s.layer === name);
  assert.deepEqual(of('cut C01')[0].pts.slice(0, 3), [[100, 50], [120, 50], [120, 70]], 'transform applied');
  assert.equal(of('cut C00').length, 2, 'two contours in one shape');
  assert.ok(of('cut C00').every((s) => s.closed));
  const cv = of('engrave')[0];
  assert.ok(cv.closed && cv.pts.length > 10 && Math.max(...cv.pts.map((p) => p[1])) > 3.5, 'the curve bulges up (handles at y 5)');
  const lay = Object.fromEntries(r.layers.map((x) => [x.name, x]));
  assert.deepEqual([lay['cut C00'].mode, lay['cut C00'].role], ['Line', 'cut']);
  assert.deepEqual([lay.engrave.mode, lay.engrave.role], ['Fill', 'fill']);
  assert.equal(lay.mark.mode, 'Off', 'output off');
  assert.deepEqual(lay['cut C01'].tabs, { on: true, count: 3, width: 1 });
  assert.deepEqual([lay.engrave.speed, lay.engrave.power, lay.engrave.passes, lay.engrave.interval, lay.engrave.bidir], [2000, 80, 2, 0.15, false]);
  assert.equal(new Set(r.layers.map((x) => x.color)).size, 4, 'a colour per layer number');
  await assert.rejects(N.readBurn(zip('other.json', '{}')), /no burncraft.json/);
  await assert.rejects(N.readBurn(new Uint8Array([1, 2, 3])), /not a zip/);
});

test('readBurn: BurnCraft burn order and skipped live text', async () => {
  const doc = { project: {
    shapes: [sq(0, 0, 50, 0), sq(20, 20, 5, 1), sq(30, 30, 5, 2), { layer: 2, type: 'text', text: '2027', font: 'Arial', transform: [1, 0, 0, 1, 0, 0] }],
    layers: [L(0, 'cut outer', 'Line', { priority: 2 }), L(1, 'cut inside', 'Line', { priority: 0 }), L(2, 'cut name', 'Line', { priority: 1 })] } };
  const r = await N.readBurn(zip('burncraft.json', JSON.stringify(doc)));
  assert.deepEqual(r.skipped, { text: 1 });
  const layers = N.buildLayers(r.shapes);
  for (const Ly of layers) Ly.burn = r.layers.find((f) => f.color === Ly.color).order;
  assert.deepEqual(N.burnOrder(layers).map((x) => x.name), ['cut inside', 'cut name', 'cut outer']);
});

test('readBurn: a shape listed out of order comes back whole; specks are dropped', async () => {
  // one closed outline whose segments jump: 0-1-2, then 3-0, then 2-3
  const s = { layer: 0, type: 'path', transform: [1, 0, 0, 1, 0, 0],
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    segments: [['line', 0, 1], ['line', 1, 2], ['line', 3, 0], ['line', 2, 3]] };
  const speck = { layer: 0, type: 'path', transform: [1, 0, 0, 1, 0, 0], points: [{ x: 5, y: 5 }, { x: 5.002, y: 5 }], segments: [['line', 0, 1]] };
  const r = await N.readBurn(zip('burncraft.json', JSON.stringify({ project: { shapes: [s, speck], layers: [L(0, 'cut', 'Line')] } })));
  const big = r.shapes.filter((x) => x.pts.length > 2);
  assert.equal(big.length, 1);
  assert.ok(big[0].closed && Math.abs(Math.abs(N.area(big[0].pts)) - 100) < 1e-9, 'one closed 10 x 10 square');
  const d = N.dropSpecks(r.shapes);
  assert.equal(d.dropped, 1);
  assert.equal(N.joinPaths(d.shapes).joined, 0, 'nothing left for the general joiner');
});

test('readBurn: a layer named engrave is engraved even when BurnCraft has it as Line', async () => {
  const doc = { project: { shapes: [sq(0, 0, 10, 7)], layers: [L(7, 'engrave year duplicate path', 'Line')] } };
  const r = await N.readBurn(zip('burncraft.json', JSON.stringify(doc)));
  assert.deepEqual([r.layers[0].mode, r.layers[0].role], ['Fill', 'fill']);
});

test('readBurn review fixes: tabs on means a cut; a blank priority is missing', async () => {
  const doc = { project: { shapes: [sq(0, 0, 10, 2), sq(20, 0, 10, 5)], layers: [
    L(2, 'Outer', 'Line', { tabs: { on: true, count: 4, width: 1 }, priority: 5 }), L(5, 'C05', 'Line', { priority: null })] } };
  const r = await N.readBurn(zip('burncraft.json', JSON.stringify(doc)));
  const outer = r.layers.find((x) => x.name === 'Outer'), c5 = r.layers.find((x) => x.name === 'C05');
  assert.deepEqual([outer.role, outer.tabs?.on], ['cut', true]);
  assert.equal(c5.order, 5, 'null priority: the layer number, not 0');
});
