// The spindle-to-laser offset, in machine mm (raw MPos, as /api/server-state
// reports it), measured the way the retired Laser Toolbox did: burn a cross
// with the laser, put the spindle's tip on its center, and the offset is the
// machine position with the laser over the mark less that with the tip over
// it.
//
// grblHAL's spindle offset plugin keeps it in $770/$771: selecting the laser
// spindle moves the head by +offset and selecting the spindle moves it back,
// so the laser lands where the spindle's tip was. With $772 = 1 it adds the
// offset to G92 too, so X0 Y0 stays on the same spot for both: a laser job
// lands where the same job would with the spindle.

const r3 = (v) => Math.round(v * 1000) / 1000;
const f3 = (v) => { const r = r3(v); return (Object.is(r, -0) ? 0 : r).toFixed(3); };

// From the head's machine X Y with the laser over the mark and with the
// spindle's tip over it.
export function laserOffset(markMpos, tipMpos) {
  return { x: r3(markMpos[0] - tipMpos[0]), y: r3(markMpos[1] - tipMpos[1]) };
}

// The commands that store it in grblHAL
export const offsetCommands = (off) => [`$770=${f3(off.x)}`, `$771=${f3(off.y)}`, '$772=1'];

// Why an offset looks wrong, or '' : the head didn't move between the two
// (the tip found on the laser's own position), or it moved farther than a
// laser bracket sits.
export function offsetProblem(off) {
  const d = Math.hypot(off.x, off.y);
  if (d < 1) return 'The tip was found where the laser burned the mark: the offset is under 1 mm. Was the spindle selected, and the tip jogged onto the cross?';
  if (d > 400) return `The offset is ${Math.round(d)} mm: more than a laser bracket sits from the spindle. Burn the mark again and check the tip is on its center.`;
  return '';
}

// Whether grblHAL's stored offset is this one (to 0.002 mm)
export const sameOffset = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 0.002 && Math.abs(a.y - b.y) < 0.002;

// The mark: a cross of `size` mm centred on (0, 0), as artwork and one scored
// layer, for ncLaser's own plan and G-code (placed with its centre on the
// laser's spot).
export function markArt(size = 6, power = 10, speed = 1000) {
  const a = size / 2, color = '#e1e1e1';
  return {
    art: [{ pts: [[-a, 0], [a, 0]], closed: false, color, layer: 'Mark' }, { pts: [[0, -a], [0, a]], closed: false, color, layer: 'Mark' }],
    layers: [{ id: 'MK', color, show: '#ff3b6b', name: 'Mark', role: 'score', test: true, mode: 'Line', shapes: 2, closed: 0,
      speed, power, passes: 1, interval: 0.1, angle: 0, bidir: true, overscan: 0 }],
  };
}

// The crosshair (a pointer that doesn't burn) from the beam: the head's
// machine X Y with the crosshair's centre over the mark, less that with the
// laser over it. Kept by ncLaser per laser: grblHAL has one offset slot.
export function crosshairOffset(crossMpos, markMpos) {
  return { x: r3(crossMpos[0] - markMpos[0]), y: r3(crossMpos[1] - markMpos[1]) };
}
// Where the beam would burn the point the crosshair shows now: the crosshair
// sits crossOff from the beam, so the point under it is the laser's spot
// less crossOff (work or machine X Y alike).
export const pointUnderCrosshair = (laserSpot, crossOff) => [r3(laserSpot[0] - crossOff.x), r3(laserSpot[1] - crossOff.y)];

// The work offset in use (G54..G59.3) and its number for G10 L2 P<n>
const WCS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'];
export function activeWcs(ms) {
  const name = String((ms && ms.workspace) || 'G54').toUpperCase(), i = WCS.indexOf(name);
  return { name: i < 0 ? 'G54' : name, index: i < 0 ? 1 : i + 1 };
}
// Work zero on the point under the crosshair, as the spindle sees it: G10 L2
// sets the work offset's origin in machine X Y whatever G92 holds, so it is
// right with the laser selected too (its G92 shift puts the beam there).
// mpos: the head now; laserOff: grblHAL's spindle-to-laser offset.
export function zeroAtCrosshairCommand(mpos, crossOff, laserOff, wcsIndex = 1) {
  const x = mpos[0] - crossOff.x - laserOff.x, y = mpos[1] - crossOff.y - laserOff.y;
  return `G21 G10 L2 P${wcsIndex} X${f3(x)} Y${f3(y)}`;
}

// The G92 shift now: WCO less the active work offset's origin (X Y), or
// null when ncSender didn't say. ms: /api/server-state's machineState.
export function g92Now(ms) {
  const v = (s) => String(s || '').split(',').map(Number);
  const wco = v(ms && ms.WCO), org = v(ms && ms[activeWcs(ms).name.toLowerCase()]);
  if (wco.length < 2 || org.length < 2 || ![wco[0], wco[1], org[0], org[1]].every(Number.isFinite)) return null;
  return { x: r3(wco[0] - org[0]), y: r3(wco[1] - org[1]) };
}
// A G92 shift that isn't the laser's own (with $772=1 and the laser
// selected, G92 holds the stored offset): it moves X0 Y0 for both heads,
// so zeroing on the crosshair would land wrong. null when there is none.
export function strayG92(ms, held) {
  const g = g92Now(ms);
  if (!g || (Math.abs(g.x) < 0.01 && Math.abs(g.y) < 0.01)) return null;
  if (held && held.updateG92 && Math.abs(g.x - held.x) < 0.01 && Math.abs(g.y - held.y) < 0.01) return null;
  return g;
}
// Where the laser sits from the spindle (and the crosshair from the beam),
// for people: grblHAL's offset is how far the head moves to bring the laser
// over the spot the spindle was on, the other way round.
export const sitsAt = (off) => ({ x: r3(-off.x), y: r3(-off.y) });
