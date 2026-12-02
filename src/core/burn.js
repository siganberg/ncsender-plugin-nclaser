// BurnCraft projects (.burn): a zip holding burncraft.json, with the shapes
// (points, segments: lines and cubic curves, an affine transform each) and
// the layers by number (C00, C01...: name, Line or Fill, output, speed,
// power, passes, line spacing, angle, both directions, tabs). Coordinates
// are mm, Y up, as BurnCraft's own DXF export.

// One colour per layer number, so ncLaser keeps BurnCraft's layers apart
// (a palette like the other laser programs': C00 black, C01 blue, C02 red...)
const PALETTE = ['#000000', '#0000ff', '#ff0000', '#00e000', '#d0d000', '#ff8000', '#00e0e0', '#ff00ff', '#b4b4b4', '#0000a0',
  '#a00000', '#00a000', '#a0a000', '#c08000', '#00a0ff', '#a000a0', '#808080', '#7d87b9', '#bb7784', '#4a6fe3',
  '#d33f6a', '#8cd78f', '#f0b98d', '#f6c4e1', '#fe7008', '#9b6bf2', '#2e8b57', '#8b4513', '#4682b4', '#c71585'];
const ENGRAVE_WORD = /engrav|fill|raster|shade|image/i;
export const burnColor = (i) => PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length];

// The one file we need from a zip: stored or deflated (the browser's and
// Node's DecompressionStream inflates it)
async function unzipEntry(bytes, wanted) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This BurnCraft file could not be read (not a zip).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    if (name === wanted) {
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = u8.subarray(start, start + csize);
      if (method === 0) return new TextDecoder().decode(data);
      if (method !== 8) throw new Error('This BurnCraft file uses a compression ncLaser can’t read.');
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new TextDecoder().decode(await new Response(ds).arrayBuffer());
    }
    p += 46 + nlen + xlen + clen;
  }
  throw new Error(`This BurnCraft file has no ${wanted}.`);
}

// A cubic curve as short lines: about 0.1 mm each, 4 to 64
function cubic(p0, c1, c2, p3) {
  const len = Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p3[0] - c2[0], p3[1] - c2[1]);
  const n = Math.max(4, Math.min(64, Math.ceil(len / 0.1)));
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1]]);
  }
  return out;
}

// A BurnCraft shape as ncLaser polylines: the segments in order, a new one
// wherever a segment doesn't start where the last ended; closed when it
// comes back to its start.
export function burnShapePaths(shape) {
  const [a, b, c, d, e, f] = shape.transform || [1, 0, 0, 1, 0, 0];
  const T = (x, y) => [a * x + c * y + e, b * x + d * y + f];
  const P = (shape.points || []).map((q) => ({ at: T(q.x, q.y), in: q.in ? T(q.in[0], q.in[1]) : null, out: q.out ? T(q.out[0], q.out[1]) : null }));
  const paths = [];
  let cur = null, first = -1, last = -1;
  const finish = () => { if (cur && cur.length > 1) paths.push({ pts: cur, closed: last === first && cur.length > 2 }); cur = null; };
  for (const [kind, i, j] of shape.segments || []) {
    if (!P[i] || !P[j]) continue;
    if (cur === null || i !== last) { finish(); cur = [P[i].at]; first = i; }
    if (kind === 'curve') cur.push(...cubic(P[i].at, P[i].out || P[i].at, P[j].in || P[j].at, P[j].at));
    else cur.push(P[j].at);
    last = j;
  }
  finish();
  for (const p of paths) if (p.closed) p.pts[p.pts.length - 1] = p.pts[0].slice();
  return joinPieces(paths);
}

// One shape's open pieces whose ends meet (its segments listed out of order,
// as edited shapes are): chained back into one path, closed when it comes
// round. Only this shape's own pieces: gaps in the drawing stay gaps.
function joinPieces(paths, tol = 0.001) {
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  const done = paths.filter((p) => p.closed), open = paths.filter((p) => !p.closed).map((p) => p.pts.slice());
  while (open.length) {
    let cur = open.shift(), grew = true;
    while (grew) {
      grew = false;
      for (let k = 0; k < open.length; k++) {
        const q = open[k], end = cur[cur.length - 1], start = cur[0];
        if (near(end, q[0])) cur = cur.concat(q.slice(1));
        else if (near(end, q[q.length - 1])) cur = cur.concat(q.slice(0, -1).reverse());
        else if (near(start, q[q.length - 1])) cur = q.slice(0, -1).concat(cur);
        else if (near(start, q[0])) cur = q.slice(1).reverse().concat(cur);
        else continue;
        open.splice(k, 1); grew = true; break;
      }
    }
    const closed = cur.length > 3 && near(cur[0], cur[cur.length - 1]);
    if (closed) cur[cur.length - 1] = cur[0].slice();
    done.push({ pts: cur, closed });
  }
  return done;
}

// bytes: the .burn file. Returns { shapes, units: 'mm', layers, skipped }: shapes as
// the other readers' ({ pts, closed, color, layer }); layers by colour with
// BurnCraft's name, what it does and its settings (taken only when asked).
export async function readBurn(bytes) {
  let doc;
  try { doc = JSON.parse(await unzipEntry(bytes, 'burncraft.json')); } catch (e) { throw new Error(e.message.startsWith('This BurnCraft') ? e.message : `This BurnCraft file could not be read (${e.message}).`); }
  const pr = doc && doc.project;
  if (!pr || !Array.isArray(pr.shapes)) throw new Error('This BurnCraft file has no shapes.');
  const byIndex = new Map((pr.layers || []).map((L) => [L.index, L]));
  // the same name on two layers ("cut" and "cut") gets its C number to tell them apart
  const names = new Map();
  for (const L of byIndex.values()) names.set(L.name, (names.get(L.name) || 0) + 1);
  const nameOf = (i) => { const L = byIndex.get(i), cn = `C${String(i).padStart(2, '0')}`; if (!L || !L.name) return cn; return names.get(L.name) > 1 && L.name !== cn ? `${L.name} ${cn}` : L.name; };
  const shapes = [], skipped = {};
  for (const s of pr.shapes) {
    // live text (font and words, no outlines) and anything else without points
    if (!Array.isArray(s.points) || !Array.isArray(s.segments)) { const k = s.type === 'text' ? 'text' : String(s.type || 'object'); skipped[k] = (skipped[k] || 0) + 1; continue; }
    for (const p of burnShapePaths(s)) shapes.push({ ...p, color: burnColor(s.layer), layer: nameOf(s.layer) });
  }
  const used = new Set(pr.shapes.map((s) => s.layer));
  const layers = [...used].map((i) => {
    // null or blank is missing (+null would be 0: a layer first in the order)
    const L = byIndex.get(i) || {}, num = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
    return {
      color: burnColor(i), name: nameOf(i), index: i,
      // the name wins over BurnCraft's Line/Fill: a layer named engrave is
      // engraved (ncLaser keeps Line where its shapes can't be filled)
      mode: L.output === false ? 'Off' : L.mode === 'Fill' || ENGRAVE_WORD.test(L.name || '') ? 'Fill' : 'Line',
      // tabs on in BurnCraft: a cut, whatever its name
      role: L.mode === 'Fill' || ENGRAVE_WORD.test(L.name || '') ? 'fill' : L.tabs?.on || /cut|through|outline|contour|(^|[^a-z])tabs?([^a-z]|$)/i.test(L.name || '') ? 'cut' : 'score',
      speed: num(L.speed), power: num(L.max_power), passes: num(L.passes), interval: num(L.interval), angle: num(L.angle),
      bidir: typeof L.bidirectional === 'boolean' ? L.bidirectional : null,
      tabs: L.tabs && L.tabs.on ? { on: true, count: num(L.tabs.count) || 4, width: num(L.tabs.width) || 2 } : null,
      // BurnCraft's burn order (its layer priority), else the layer number
      order: num(L.priority) ?? i,
    };
  });
  return { shapes, units: 'mm', layers, skipped };
}
