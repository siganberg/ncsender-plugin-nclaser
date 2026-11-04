// Laser G-code. Only G0/G1, G90/G21/G17, M4/M5, M8/M9, S and F, so it runs on
// grblHAL, FluidNC and classic Grbl. M4 (dynamic power) scales the beam with
// speed, so corners do not burn deeper when the machine slows down for them.
const f3 = (v) => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

// opts: { name, maxS, air, startAt: [x, y] or null (move there at the end) }
export function gcode(job, opts = {}) {
  const maxS = opts.maxS > 0 ? opts.maxS : 1000;
  const out = [];
  const b = job.bounds;
  out.push(`; ncLaser — ${opts.name || 'artwork'}`);
  out.push(`; ${f3(b.w)} x ${f3(b.h)} mm at X${f3(b.x0)} Y${f3(b.y0)} (work coordinates)`);
  out.push(`; Power: S0-S${maxS} ($30). Needs laser mode ($32=1).`);
  out.push('G90 G21 G17 G94');
  out.push('M5 S0');
  if (opts.air) out.push('M8');
  let lastF = null, lastS = null, beam = false;
  for (const { L, moves } of job.layers) {
    if (!moves.length) continue;
    out.push(`; ${L.name}: ${L.mode === 'Fill' ? 'engrave' : L.role === 'cut' ? 'cut' : 'score'}, ${L.speed} mm/min, ${L.power}%, ${L.passes} pass${L.passes > 1 ? 'es' : ''}`);
    for (const m of moves) {
      if (m.r) {
        // Travel: beam off. G0 keeps it off in laser mode; S0 makes sure.
        out.push(`G0 X${f3(m.x)} Y${f3(m.y)}${lastS !== 0 ? ' S0' : ''}`);
        lastS = 0;
        continue;
      }
      if (!beam) { out.push('M4 S0'); beam = true; lastS = 0; }
      const s = Math.round(m.p * maxS);
      let line = `G1 X${f3(m.x)} Y${f3(m.y)}`;
      if (m.f !== lastF) { line += ` F${Math.round(m.f)}`; lastF = m.f; }
      if (s !== lastS) { line += ` S${s}`; lastS = s; }
      out.push(line);
    }
  }
  out.push('M5 S0');
  if (opts.air) out.push('M9');
  if (opts.startAt) out.push(`G0 X${f3(opts.startAt[0])} Y${f3(opts.startAt[1])}`);
  out.push('M30');
  return out.join('\n') + '\n';
}
