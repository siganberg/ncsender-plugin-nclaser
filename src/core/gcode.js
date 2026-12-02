// Laser G-code. Only G0/G1, G90/G21/G17, M4/M5, M7/M8/M9 (or M64/M65 for an
// aux output), S and F, so it runs on grblHAL, FluidNC and classic Grbl.
// M4 (dynamic power) scales the beam with speed, so corners do not burn
// deeper when the machine slows down for them.
import { sFor } from './laser.js';
import { auxOff } from './air.js';

const f3 = (v) => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

// Comment text the controller reads safely: printable ASCII only (accents
// dropped, dashes and quotes made plain), never ! ? ~ (Grbl-family
// controllers act on them anywhere in a line: feed hold, status, cycle
// start), and at most 79 characters a line with the "; ".
const MAX_LINE = 79;
export function commentText(s) {
  return String(s ?? '')
    .replace(/[‐-―−]/g, '-').replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"')
    .replace(/\u00bd/g, ' 1/2').replace(/\u00bc/g, ' 1/4').replace(/\u00be/g, ' 3/4')
    .replace(/×/g, 'x').replace(/°/g, ' deg').replace(/[µμ]/g, 'u').replace(/…/g, '...')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[!?~]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}
// One comment, wrapped onto more lines when long (words kept whole when
// they fit on a line)
export function comments(s) {
  const room = MAX_LINE - 2, out = [];
  let line = '';
  for (const w of commentText(s).split(' ')) {
    for (let word = w; word.length;) {
      const piece = word.slice(0, room);
      word = word.slice(room);
      if (line && line.length + 1 + piece.length > room) { out.push(line); line = piece; } else line = line ? `${line} ${piece}` : piece;
    }
  }
  if (line || !out.length) out.push(line);
  return out.map((t) => `; ${t}`);
}

// An output: 'M7' | 'M8' | 'aux:<n>' | an "on" command (M64 P<n>, an
// ncSender switch's) | { on, off } | '' (none). Its on or off line, or null.
export function outputLine(out, on) {
  if (out && typeof out === 'object') return (on ? out.on : out.off) || null;
  if (out === 'M7' || out === 'M8') return on ? out : 'M9';
  const m = /^aux:(\d+)$/.exec(out || '');
  if (m) return `${on ? 'M64' : 'M65'} P${m[1]}`;
  const off = auxOff(out);
  return off ? (on ? String(out).trim() : off) : null;
}

// opts: { name, sMin, sMax (the laser's power range; maxS is the old name
//   for sMax), air: true (M8) or an output ('M7', 'M8', 'aux:<n>', ''),
//   laser: { name, spindle }, focusZ (work Z to burn at, or null),
//   imperial (G20 again at the end), startAt: [x, y] (move there at the end),
//   startZ (the work Z the head is at when it starts: a layer with its own z
//   moves there first, beam off, only when it differs),
//   travelFirst (the job starts away from the head, at work zero or a bed
//   point: the head may be parked anywhere, so it goes over the start at
//   the height it's at, then down to focusZ, or Z0 without one),
//   cutOffset (mm: cut layers burn this far from the others' height, the
//   focus height or Z0; negative is lower, focus into the material),
//   zUp (the focus ladder: each layer's z is reached by a relative move up,
//   G91 G0 Z+step, so the program can only ever go up from wherever the head
//   starts, run now or saved and run later; a move down throws) }
export function gcode(job, opts = {}) {
  const sMax = opts.sMax > 0 ? opts.sMax : opts.maxS > 0 ? opts.maxS : 1000;
  const range = { sMin: Math.max(0, Math.min(opts.sMin || 0, sMax)), sMax };
  const air = opts.air === true ? 'M8' : opts.air || '';
  const laser = opts.laser || {};
  const out = [];
  const note = (s) => out.push(...comments(s));
  const b = job.bounds;
  note(`ncLaser - ${opts.name || 'artwork'}`);
  note(`${f3(b.w)} x ${f3(b.h)} mm at X${f3(b.x0)} Y${f3(b.y0)} (work coordinates)`);
  note(`${laser.name ? `${laser.name}${laser.spindle ? ` on spindle ${laser.spindle}` : ''}: ` : ''}S0 = off, power 1-100% = S${range.sMin}-S${range.sMax}. Needs laser mode ($32=1).`);
  const airLine = outputLine(air, true);
  if (airLine) note(`Air assist: ${opts.airName ? `${opts.airName}, ` : ''}${airLine} on, ${outputLine(air, false)} at the end.`);
  if (laser.spindle) note(`Select the ${laser.name || 'laser'} (spindle ${laser.spindle}) before running this.`);
  if (opts.zUp) {
    if (Number.isFinite(opts.focusZ) || opts.travelFirst) throw new Error('the focus ladder starts where the head is: no focus move');
    note('Start with the laser at Z0 over the scrap. The first line burns there; each next one moves up by its step (relative moves), never down.');
  }
  // Started away from the head: over the start, then down to the focus
  // height, else the first layer's own height (a ladder from a Lowest Z),
  // else Z0; never down before moving over
  const firstZ = job.layers.find((l) => l.moves.length)?.L?.z;
  const startZ = Number.isFinite(opts.focusZ) ? opts.focusZ : opts.travelFirst ? (Number.isFinite(firstZ) ? firstZ : 0) : null;
  if (Number.isFinite(opts.focusZ)) note(`Focus: the laser goes to Z${f3(opts.focusZ)}, measured from work Z0 at the stock top with the laser (as the focus ladder).`);
  else if (opts.travelFirst) note(`The laser goes to Z${f3(startZ)} (measured from Z0, the stock top) at the start, beam off.`);
  if (opts.travelFirst) note('It goes over the start first at the height it is at, then down.');
  const cutOff = Number.isFinite(opts.cutOffset) && opts.cutOffset !== 0 && !opts.zUp ? opts.cutOffset : 0;
  const baseZ = Number.isFinite(startZ) ? startZ : 0;
  if (cutOff) {
    note(`Cut focus: cuts burn at Z${f3(baseZ + cutOff)}, ${f3(Math.abs(cutOff))} mm ${cutOff < 0 ? 'lower' : 'higher'} than the rest (Z${f3(baseZ)}).`);
    if (!Number.isFinite(startZ)) note('Start with the laser at Z0: the heights are measured from there.');
    if (!Number.isFinite(opts.focusZ) && baseZ + cutOff < 0) note('Cuts go below Z0: Z0 must be the laser in focus on the stock, not touching it.');
  }
  // a layer's own z (the focus ladder), else the cut focus for cuts
  const zFor = (L) => (Number.isFinite(L.z) ? L.z : !cutOff ? null : L.role === 'cut' && L.mode !== 'Fill' ? baseZ + cutOff : baseZ);
  out.push('G90 G21 G17 G94');
  out.push('M5 S0');
  const first = opts.travelFirst ? job.layers.find((l) => l.moves.length)?.moves[0] : null;
  if (first) out.push(`G0 X${f3(first.x)} Y${f3(first.y)} S0`);
  if (Number.isFinite(startZ)) out.push(`G0 Z${f3(startZ)} S0`);
  const airOn = outputLine(air, true);
  if (airOn) out.push(airOn);
  let lastF = null, lastS = null, beam = false;
  let lastZ = Number.isFinite(startZ) ? startZ : Number.isFinite(opts.startZ) ? opts.startZ : opts.zUp ? 0 : null;
  for (const { L, moves } of job.layers) {
    if (!moves.length) continue;
    note(`${L.name}: ${L.mode === 'Fill' ? 'engrave' : L.role === 'cut' ? 'cut' : 'score'}, ${L.speed} mm/min, ${L.power}%, ${L.passes} pass${L.passes > 1 ? 'es' : ''}`);
    // A layer at its own height (the focus ladder): Z with the beam off
    const lz = zFor(L);
    if (Number.isFinite(lz) && lz !== lastZ) {
      if (opts.zUp) {
        const dz = lz - lastZ;
        if (!(dz > 0)) throw new Error(`the focus ladder only moves up (Z${f3(lastZ)} to Z${f3(lz)})`);
        out.push(`G91 G0 Z${f3(dz)} S0`, 'G90');
      } else out.push(`G0 Z${f3(lz)} S0`);
      lastZ = lz; lastS = 0;
    }
    for (const m of moves) {
      if (m.r) {
        // Travel: beam off. G0 keeps it off in laser mode; S0 makes sure.
        out.push(`G0 X${f3(m.x)} Y${f3(m.y)}${lastS !== 0 ? ' S0' : ''}`);
        lastS = 0;
        continue;
      }
      if (!beam) { out.push('M4 S0'); beam = true; lastS = 0; }
      const s = sFor(m.p * 100, range);
      let line = `G1 X${f3(m.x)} Y${f3(m.y)}`;
      if (m.f !== lastF) { line += ` F${Math.round(m.f)}`; lastF = m.f; }
      if (s !== lastS) { line += ` S${s}`; lastS = s; }
      out.push(line);
    }
  }
  out.push('M5 S0');
  const airOff = outputLine(air, false);
  if (airOff) out.push(airOff);
  if (opts.startAt) out.push(`G0 X${f3(opts.startAt[0])} Y${f3(opts.startAt[1])}`);
  if (opts.imperial) out.push('G20');
  out.push('M30');
  return out.join('\n') + '\n';
}
