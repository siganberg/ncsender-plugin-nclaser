// What the machine's own settings allow: top speed ($110/$111, mm/min) and
// acceleration ($120/$121, mm/s^2) along a direction, how far the head needs
// to reach a speed (the overscan a fill line wants), and the fastest a short
// line can get to when it starts and ends stopped (a test cell's side).
// machine: { maxRate: [x, y] | null, accel: [x, y] | null }.

const rad = (deg) => (deg * Math.PI) / 180;

// The most an axis-limited vector can be along angle `deg`: each axis only
// gives its own limit, so a diagonal is limited by whichever runs out first.
function along(limits, deg) {
  if (!limits) return null;
  const c = Math.abs(Math.cos(rad(deg))), s = Math.abs(Math.sin(rad(deg)));
  return Math.min(c > 1e-9 ? limits[0] / c : Infinity, s > 1e-9 ? limits[1] / s : Infinity);
}
export const topSpeed = (machine, deg = 0) => along(machine?.maxRate, deg);
export const accelAlong = (machine, deg = 0) => along(machine?.accel, deg);

// mm the head travels getting from a stop to `speed` (mm/min) at `accel` mm/s^2
export const rampLength = (speed, accel) => (accel > 0 ? (speed / 60) ** 2 / (2 * accel) : null);

// The overscan a fill at `speed` and `deg` needs to burn at full speed from
// edge to edge: the ramp, 20% more for the planner's junctions, rounded up to
// 0.5 mm. null when the acceleration isn't known.
export function autoOverscan(machine, speed, deg = 0) {
  const a = accelAlong(machine, deg), top = topSpeed(machine, deg);
  const v = top ? Math.min(speed, top) : speed;
  const d = rampLength(v, a);
  if (d == null) return null;
  return Math.max(0.5, Math.ceil((d * 1.2) / 0.5) * 0.5);
}

// The fastest (mm/min) a line of `length` mm reaches from a stop to a stop:
// half the line speeding up, half slowing down. Limited by both axes'
// acceleration for a square's sides, so the smaller one.
export function reachable(machine, length) {
  const a = machine?.accel ? Math.min(...machine.accel) : null;
  const v = a > 0 ? Math.sqrt(a * length) * 60 : Infinity;
  const top = machine?.maxRate ? Math.min(...machine.maxRate) : Infinity;
  const r = Math.min(v, top);
  return Number.isFinite(r) ? r : null;
}
