// What the controller, ncSender and Laser Toolbox say about the laser, read
// from GET /api/firmware, /api/settings, /api/server-state and (when Laser
// Toolbox is installed) its plugin settings. Nothing here talks to the
// controller. The spindle and offset logic follows Laser Toolbox's
// lib/laser-setup.cjs and lib/lasers.cjs (GPL-3.0), so both read a machine
// the same way.

const num = (v) => { const n = v === '' || v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const options = (format) => String(format || '').split(',').map((t) => t.trim());

// The $ settings as { id: { value, format, name } }, from either shape
// /api/firmware gives (a list, or an object keyed by id). A bare value
// ({ 30: '1000' }) is accepted too.
export function fwSettings(fw) {
  const out = {}, s = fw && fw.settings;
  if (!s) return out;
  const list = Array.isArray(s) ? s : Object.keys(s).map((k) => {
    const v = s[k];
    return v && typeof v === 'object' ? (v.id == null ? { id: k, ...v } : v) : { id: k, value: v };
  });
  for (const v of list) if (v && v.id != null) out[String(v.id)] = { value: v.value, format: String(v.format || ''), name: String(v.name || '') };
  return out;
}
const value = (S, id) => num(S[id] && S[id].value);
// A bit of a mask setting ($9, $22, $709) by its option name
function maskHas(setting, name) {
  if (!setting) return false;
  const i = options(setting.format).indexOf(name), v = num(setting.value);
  return i >= 0 && v != null && (v & (1 << i)) !== 0;
}

// grblHAL's spindles: spindle 0 is the default ($395, an index into its list
// of types); spindles 1-3 are $511-$513 (a list that starts with
// "Disabled"). A PWM spindle can drive a laser unless its options say
// "Disable laser mode capability" ($9 for PWM, $709 for PWM2); its power
// range is $30/$31 or $730/$731. Grbl and FluidNC (no $395): one spindle,
// $30 when there is one.
const PWM = { PWM: { options: '9', max: '30', min: '31' }, PWM2: { options: '709', max: '730', min: '731' } };
function spindleInfo(S, n, type) {
  const p = PWM[type], sp = { num: n, type, laserCapable: false, sMax: null, sMin: null };
  if (p) {
    sp.laserCapable = !maskHas(S[p.options], 'Disable laser mode capability');
    sp.sMax = value(S, p.max);
    sp.sMin = value(S, p.min);
  }
  return sp;
}

// { spindles, laser (the spindle to burn with, or null), laserMode (true,
//   false, or null when the firmware has no $32: FluidNC), offset, bedMin }
export function analyzeMachine(fw) {
  const S = fwSettings(fw), spindles = [];
  if (S['395']) spindles.push(spindleInfo(S, 0, options(S['395'].format)[value(S, '395')] || 'unknown'));
  else if (S['30']) spindles.push({ ...spindleInfo(S, 0, 'PWM'), laserCapable: true });
  ['511', '512', '513'].forEach((id, k) => {
    const s = S[id];
    if (!s) return;
    const t = options(s.format)[num(s.value)];
    if (t && t !== 'Disabled') spindles.push(spindleInfo(S, k + 1, t));
  });
  const laser = spindles.find((sp) => sp.num > 0 && sp.laserCapable) || spindles.find((sp) => sp.laserCapable) || null;
  // Aux outputs (M64/M65) are grblHAL's and FluidNC's; classic Grbl stops
  // at them (error 20)
  const protocol = String((fw && (fw.protocol || fw.firmware)) || '').toLowerCase();
  return {
    protocol,
    auxOk: !/^grbl$/.test(protocol),
    spindles,
    laser,
    laserMode: S['32'] ? value(S, '32') >= 1 : null,
    offset: { available: !!S['770'], x: value(S, '770') || 0, y: value(S, '771') || 0, updateG92: value(S, '772') === 1 },
    travel: value(S, '130') > 0 && value(S, '131') > 0 ? [value(S, '130'), value(S, '131')] : null,
    rapid: Math.min(value(S, '110') || 5000, value(S, '111') || 5000),
    homing: homingSpace(S),
  };
}

// Which side of zero the machine's X and Y live on: [sx, sy], each +1
// (0 to +travel) or -1 (-travel to 0), or null when the settings can't
// tell. Grbl and grblHAL put machine zero at the home switch only with
// "Set machine origin to 0" ($22); then an axis that homes toward negative
// ($23 bit set) runs positive. Without it, home is at 0 and the travel is
// negative (Grbl's default).
function homingSpace(S) {
  if (!S['22'] || !options(S['22'].format).includes('Set machine origin to 0')) return null;
  const origin0 = maskHas(S['22'], 'Set machine origin to 0');
  const dir = value(S, '23') || 0;
  return [0, 1].map((bit) => (origin0 && dir & (1 << bit) ? 1 : -1));
}

// The laser's power range in S: a profile's own, inside its spindle's
// (grblHAL clamps S to the spindle's max anyway). 0% is S0; 1-100% runs
// sMin to sMax. Without a laser spindle, $30 or 1000.
// The spindle's own minimum ($31/$731) is a floor: grblHAL burns any S
// between 0 and it at that minimum, so 1% maps there.
export function powerRange(profile, spindle) {
  const top = spindle && spindle.sMax ? spindle.sMax : 1000;
  const max = profile && profile.sMax > 0 ? Math.min(profile.sMax, top) : top;
  const floor = Math.max(profile && profile.sMin > 0 ? profile.sMin : 0, spindle && spindle.sMin > 0 ? spindle.sMin : 0);
  return { sMin: Math.min(floor, max), sMax: max };
}
export const sFor = (pct, { sMin = 0, sMax = 1000 } = {}) => {
  const p = Math.max(0, Math.min(100, pct));
  return p <= 0 ? 0 : Math.round(sMin + (p / 100) * (sMax - sMin));
};

// Laser Toolbox's plugin settings: its lasers and the presets tested with
// them. Returns { lasers: [profile], laserId, presets } or null.
// A profile: { id, name, spindle, sMin, sMax, airOut ('M7' | 'M8' |
// 'aux:<n>' | ''), focusZ, useFocus, powerMode, modes }.
export function readToolbox(cfg) {
  if (!cfg || !Array.isArray(cfg.lasers) || !cfg.lasers.length) return null;
  const lasers = cfg.lasers.map((l, i) => ({
    id: String(l.id || 'laser' + i),
    name: String(l.name || 'Laser'),
    spindle: num(l.spindle),
    sMin: num(l.sMin),
    sMax: num(l.sMax),
    airOut: /^(M7|M8|aux:\d+)$/.test(String(l.airOut || '')) ? String(l.airOut) : '',
    focusZ: num(l.focusZ),
    useFocus: !!l.useFocus,
    powerMode: String(l.mode || ''),
    moduleOut: /^(M7|M8|aux:\d+)$/.test(String(l.moduleOut || '')) ? String(l.moduleOut) : '',
    moduleDelay: num(l.moduleDelay) == null ? 2 : Math.max(0, num(l.moduleDelay)),
    modes: String(l.modes || ''),
  }));
  return { lasers, laserId: lasers.some((l) => l.id === cfg.laserId) ? cfg.laserId : lasers[0].id, presets: readPresets(cfg.presets) };
}

// Saved presets (Laser Toolbox's, or ncLaser's own in the same shape),
// the unreadable ones left out.
export function readPresets(list) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => p && num(p.power) != null && num(p.feed) > 0 && ['engrave', 'score', 'cut'].includes(p.op))
    .map((p) => ({
      material: String(p.material || 'Material').trim() || 'Material', op: p.op,
      power: Math.max(0, Math.min(100, num(p.power))), feed: num(p.feed), passes: Math.max(1, Math.round(num(p.passes) || 1)),
      focusZ: num(p.focusZ), powerMode: String(p.powerMode || ''), interval: num(p.interval) > 0 ? num(p.interval) : null,
      laserId: p.laserId ? String(p.laserId) : null, laser: String(p.laser || ''),
      sMin: num(p.sMin), sMax: num(p.sMax), from: String(p.from || ''),
    }));
}

// The spindle a profile burns on: its own choice when grblHAL has it, else
// the laser spindle the firmware shows.
export function spindleFor(profile, machine) {
  const list = (machine && machine.spindles) || [];
  if (profile && profile.spindle != null) { const s = list.find((sp) => sp.num === profile.spindle); if (s) return s; }
  return (machine && machine.laser) || null;
}

// Presets for one laser, as materials like MATERIALS: one per material
// name, with what was tested for engraving (fill), scoring and cutting.
// A preset saved without a laser counts for every laser.
export function toolboxMaterials(presets, laserId, prefix = 'lt:') {
  const byName = new Map();
  for (const p of presets || []) {
    if (p.laserId && laserId && p.laserId !== laserId) continue;
    const key = p.material.toLowerCase();
    if (!byName.has(key)) byName.set(key, { id: prefix + key, name: p.material, sub: '', preset: true });
    const m = byName.get(key), role = p.op === 'engrave' ? 'fill' : p.op;
    m[role] = [p.feed, p.power, p.passes];
    if (role === 'fill' && p.interval) m.interval = p.interval;
    if (p.focusZ != null) m.focusZ = p.focusZ;
    if (p.powerMode) m.powerMode = p.powerMode;
  }
  // The button's second line: what was tested
  for (const m of byName.values()) m.sub = [m.fill && 'engrave', m.score && 'score', m.cut && 'cut'].filter(Boolean).join(' · ');
  return [...byName.values()];
}

// Whether the laser is the selected spindle, as far as can be told:
// true, false, or null (unknown). With more than one spindle, ncSender
// Pro's Laser Mode switch (settings.laserMode) selects the laser; else
// grblHAL's spindle offset ($772=1) shows in G92.
export function laserSelected(machine, ncs, ms) {
  if (!machine || machine.spindles.length < 2) return true;
  if (ncs && typeof ncs.laserMode === 'boolean') return ncs.laserMode;
  const o = machine.offset;
  if (!o || !o.updateG92 || (!o.x && !o.y) || !ms) return null;
  const v = (s) => String(s || '').split(',').map(Number);
  const wco = v(ms.WCO), ws = String(ms.workspace || 'G54').toLowerCase(), org = v(ms[ws]);
  if (!(wco.length > 1 && org.length > 1 && wco.every(Number.isFinite) && org.every(Number.isFinite))) return null;
  const dx = wco[0] - org[0], dy = wco[1] - org[1], near = (a, b) => Math.abs(a - b) < 0.01;
  if (near(dx, o.x) && near(dy, o.y)) return true;
  if (near(dx, 0) && near(dy, 0)) return false;
  return null;
}

// The lasers in ncSender's Tool Library (GET /api/tools): a tool typed
// 'laser', or with "laser" in its name or SKU.
export function laserTools(tools) {
  return (Array.isArray(tools) ? tools : []).filter((t) => t && (String(t.type || '').toLowerCase() === 'laser'
    || /laser/i.test(String(t.name || '')) || /laser/i.test(String(t.sku ?? t.metadata?.sku ?? ''))));
}
const words = (s) => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

// The lasers to offer: the Tool Library decides which exist (one there, no
// choice to make); Laser Toolbox's settings for one attach by its name
// appearing in the tool's name, SKU or notes ("K60" in "LT-K60"). A tool
// Laser Toolbox doesn't know burns with the firmware's laser spindle and M8
// air. No laser in the Tool Library: Laser Toolbox's picked laser alone.
// The Tool Library unreadable (tools not a list): Laser Toolbox's list.
// Returns { lasers: [profile], laserId }.
export function resolveLasers(tools, toolbox) {
  const tb = (toolbox && toolbox.lasers) || [], picked = toolbox && toolbox.laserId;
  if (!Array.isArray(tools)) return { lasers: tb, laserId: tb.some((l) => l.id === picked) ? picked : tb[0]?.id ?? null };
  const used = new Set();
  const lasers = laserTools(tools).map((t) => {
    const hay = words([t.name, t.sku ?? t.metadata?.sku, t.metadata?.notes].join(' '));
    const m = tb.find((l) => !used.has(l.id) && words(l.name).trim() && hay.includes(words(l.name)));
    if (m) { used.add(m.id); return { ...m, tool: String(t.name || '') }; }
    return { id: `tool:${t.id ?? t.toolId ?? t.name}`, name: String(t.name || 'Laser'), tool: String(t.name || ''), spindle: null, sMin: null, sMax: null,
      airOut: 'M8', focusZ: null, useFocus: false, powerMode: '', modes: '', moduleOut: '', moduleDelay: 0 };
  });
  if (!lasers.length) { const one = tb.find((l) => l.id === picked) || tb[0]; return { lasers: one ? [one] : [], laserId: one ? one.id : null }; }
  return { lasers, laserId: lasers.some((l) => l.id === picked) ? picked : lasers[0].id };
}
