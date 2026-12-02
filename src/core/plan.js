// The job: where the artwork goes, and the moves for each layer in burn order.
// Moves: { x, y, r: true } is a rapid (beam off); { x, y, f, p } a feed move at
// p = power 0..1 (0 = beam off while keeping speed: overscan and gaps).
// A filled shape with its own `power` (%) burns at that power: a row of an
// engrave test, one fill whose scan lines cross every cell.
import { bounds, transformShapes, mul, apply, dist, inside, area } from './geom.js';
import { burnOrder } from './layers.js';

// Anchor 0..8: top-left, top, top-right, left, centre, right, bottom-left, bottom, bottom-right
export const ANCHORS = ['top left', 'top', 'top right', 'left', 'center', 'right', 'bottom left', 'bottom', 'bottom right'];
export const anchorOf = (bb, i) => [bb.x0 + ((i % 3) / 2) * bb.w, bb.y1 - (Math.floor(i / 3) / 2) * bb.h];

// placement: { sx, sy, rot (0/90/180/270), mirror, anchor, ax, ay } where
// (ax, ay) is where the anchor point lands, in work coordinates.
export function placementMatrix(art, pl) {
  const b = bounds(art);
  const r = ((pl.rot || 0) * Math.PI) / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r));
  let m = [1, 0, 0, 1, -b.x0 - b.w / 2, -b.y0 - b.h / 2];
  m = mul([pl.sx || 1, 0, 0, pl.sy || 1, 0, 0], m);
  if (pl.mirror) m = mul([-1, 0, 0, 1, 0, 0], m);
  m = mul([c, s, -s, c, 0, 0], m);
  const placed = bounds(transformShapes([{ pts: [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] }], m));
  const [px, py] = anchorOf(placed, pl.anchor ?? 6);
  return mul([1, 0, 0, 1, (pl.ax || 0) - px, (pl.ay || 0) - py], m);
}

export function placedBounds(art, pl) {
  return bounds(transformShapes(art, placementMatrix(art, pl)));
}

// Scan lines across every closed shape of a layer (even-odd), at `angle`
// degrees, `interval` mm apart. Returns lines of [start, end] burn spans.
export function hatch(shapes, { interval = 0.1, angle = 0, bidir = true } = {}) {
  const polys = shapes.filter((s) => s.closed && s.pts.length > 2).map((s) => s.pts);
  if (!polys.length) return [];
  const a = (-angle * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  const rot = (p) => [p[0] * c - p[1] * sn, p[0] * sn + p[1] * c];
  const back = (p) => [p[0] * c + p[1] * sn, -p[0] * sn + p[1] * c];
  const edges = [];
  let lo = Infinity, hi = -Infinity;
  for (const poly of polys) {
    const q = poly.map(rot);
    for (let i = 0; i + 1 < q.length; i++) {
      const [p0, p1] = [q[i], q[i + 1]];
      if (p0[1] === p1[1]) continue;
      edges.push(p0[1] < p1[1] ? [p0, p1] : [p1, p0]);
      lo = Math.min(lo, p0[1], p1[1]); hi = Math.max(hi, p0[1], p1[1]);
    }
  }
  edges.sort((e1, e2) => e1[0][1] - e2[0][1]);
  const lines = [];
  let dir = 1;
  const step = Math.max(0.01, interval);
  for (let y = lo + step / 2; y < hi; y += step) {
    const xs = [];
    for (let i = 0; i < edges.length; i++) {
      const [p0, p1] = edges[i];
      if (p0[1] > y) break;
      if (p1[1] <= y) continue;
      xs.push(p0[0] + ((y - p0[1]) / (p1[1] - p0[1])) * (p1[0] - p0[0]));
    }
    if (xs.length < 2) continue;
    xs.sort((m, n) => m - n);
    const spans = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 1e-6) spans.push([xs[i], xs[i + 1]]);
    if (!spans.length) continue;
    let line = spans.map(([x0, x1]) => [back([x0, y]), back([x1, y])]);
    if (bidir && dir < 0) line = line.reverse().map(([p, q]) => [q, p]);
    lines.push(line);
    if (bidir) dir = -dir;
  }
  return lines;
}

// Closed shapes nested inside others of the layer burn first (inside parts of
// a cut fall out before the outline frees the part); then nearest next.
export function orderPaths(shapes, from = [0, 0]) {
  const closed = shapes.filter((s) => s.closed);
  const depth = new Map();
  for (const s of shapes) {
    if (!s.closed) { depth.set(s, 0); continue; }
    const p = s.pts[0], a = Math.abs(area(s.pts));
    let d = 0;
    for (const o of closed) if (o !== s && Math.abs(area(o.pts)) > a && inside(p, o.pts)) d++;
    depth.set(s, d);
  }
  const left = new Set(shapes);
  const out = [];
  let pos = from;
  while (left.size) {
    const deepest = Math.max(...[...left].map((s) => depth.get(s)));
    let best = null, bestD = Infinity, bestI = 0, rev = false;
    for (const s of left) {
      if (depth.get(s) !== deepest) continue;
      if (s.closed) {
        for (let i = 0; i < s.pts.length - 1; i++) { const d = dist(pos, s.pts[i]); if (d < bestD) { bestD = d; best = s; bestI = i; rev = false; } }
      } else {
        const d0 = dist(pos, s.pts[0]), d1 = dist(pos, s.pts[s.pts.length - 1]);
        if (d0 < bestD) { bestD = d0; best = s; rev = false; bestI = 0; }
        if (d1 < bestD) { bestD = d1; best = s; rev = true; bestI = 0; }
      }
    }
    left.delete(best);
    let pts = best.pts;
    if (best.closed && bestI) pts = pts.slice(bestI, -1).concat(pts.slice(0, bestI + 1));
    if (rev) pts = pts.slice().reverse();
    out.push({ ...best, pts });
    pos = pts[pts.length - 1];
  }
  return out;
}

// The whole job. art: shapes as imported; layers: from buildLayers (+ user edits)
// maxFeed: the machine's top speed (mm/min): a layer set faster runs at it,
// so the program and the time say what the machine will do.
export function plan(art, layers, placement, { rapid = 5000, maxFeed = null } = {}) {
  const m = placementMatrix(art, placement);
  const placed = transformShapes(art, m);
  const byColor = new Map();
  for (const s of placed) { if (!byColor.has(s.color)) byColor.set(s.color, []); byColor.get(s.color).push(s); }
  let pos = null;
  const out = [];
  for (const L of burnOrder(layers)) {
    const shapes = byColor.get(L.color) || [];
    const moves = [];
    const p = Math.max(0, Math.min(100, L.power)) / 100, f = Math.max(1, maxFeed > 0 ? Math.min(L.speed, maxFeed) : L.speed);
    const go = (q) => { moves.push({ x: q[0], y: q[1], r: true }); pos = q; };
    const feed = (q, pw) => { moves.push({ x: q[0], y: q[1], f, p: pw }); pos = q; };
    if (L.mode === 'Fill') {
      const os = Math.max(0, L.overscan || 0);
      const own = shapes.some((s) => Number.isFinite(s.power));
      const powerAt = (a, b) => {
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s = shapes.find((sh) => Number.isFinite(sh.power) && inside(mid, sh.pts));
        return s ? Math.max(0, Math.min(100, s.power)) / 100 : p;
      };
      for (let pass = 0; pass < Math.max(1, L.passes); pass++) {
        for (const line of hatch(shapes, L)) {
          const s0 = line[0][0], e0 = line[line.length - 1][1];
          const len = dist(s0, e0) || 1, ux = (e0[0] - s0[0]) / len, uy = (e0[1] - s0[1]) / len;
          const lead = [s0[0] - ux * os, s0[1] - uy * os], tail = [e0[0] + ux * os, e0[1] + uy * os];
          go(os ? lead : s0);
          if (os) feed(s0, 0);
          line.forEach(([a, b], i) => { if (i) feed(a, 0); feed(b, own ? powerAt(a, b) : p); });
          if (os) feed(tail, 0);
        }
      }
    } else {
      for (const s of orderPaths(shapes, pos || [0, 0])) {
        for (let pass = 0; pass < Math.max(1, L.passes); pass++) {
          // A closed shape runs again from where it ended; an open one goes back
          if (!pos || dist(pos, s.pts[0]) > 1e-6) go(s.pts[0]);
          for (let i = 1; i < s.pts.length; i++) feed(s.pts[i], p);
        }
      }
    }
    out.push({ L, moves });
  }
  // reach: everywhere the head goes, overscan lead-ins and run-outs
  // included (they run past the artwork's bounds: the travel check needs it)
  const reach = bounds([{ pts: out.flatMap(({ moves }) => moves.map((mv) => [mv.x, mv.y])) }]);
  return { layers: out, matrix: m, placed, bounds: bounds(placed), reach: reach.w || reach.h ? reach : bounds(placed), rapid, stats: stats(out, rapid) };
}

export function stats(layerMoves, rapid = 5000) {
  let t = 0, on = 0, burn = 0, lines = 0, pos = null;
  const per = [];
  for (const { L, moves } of layerMoves) {
    const t0 = t;
    for (const mv of moves) {
      if (pos) {
        const d = Math.hypot(mv.x - pos[0], mv.y - pos[1]);
        const dt = (d / (mv.r ? rapid : mv.f)) * 60;
        t += dt;
        if (!mv.r && mv.p > 0) { on += dt; burn += d; }
      }
      pos = [mv.x, mv.y];
      lines++;
    }
    per.push({ id: L.id, seconds: t - t0 });
  }
  return { seconds: t, beamSeconds: on, burnLength: burn, moves: lines, per };
}

export { apply };
