// Air assist outputs: the controller's coolant pins (M8, M7) and ncSender's
// own I/O switches (Settings, the visualizer's switches: settings.auxOutputs,
// each saved as its "on" command). The "off" command follows ncSender's
// rules (lib/aux-outputs.ts): M7/M8 -> M9, M64 P<n> -> M65 P<n>, the wireless
// bridge's (DONGLE:xio:out <n> 1) -> (DONGLE:xio:out <n> 0). ncSender sends a
// bridge sentinel when the line is reached in a running program, as it does
// for the dust boot.

const BRIDGE = /^\(DONGLE:xio:out\s+(\d+)\s+1\)$/i;

// The "off" command for an "on" command, or '' when it isn't one we know.
export function auxOff(on) {
  const s = String(on || '').trim();
  if (/^M[78]$/i.test(s)) return 'M9';
  const m = /^M64\s*(P\d+)$/i.exec(s);
  if (m) return `M65 ${m[1].toUpperCase()}`;
  const b = BRIDGE.exec(s);
  if (b) return `(DONGLE:xio:out ${b[1]} 0)`;
  return '';
}

// A line a program can carry: printable ASCII, no realtime ! ? ~, 79 chars at most
const safeLine = (s) => s.length > 0 && s.length <= 79 && /^[\x20-\x7e]+$/.test(s) && !/[!?~]/.test(s);

// The outputs air assist can use: [{ id, name, on, off }]. ncSender's switches
// first (enabled, with an "off" we know; not "hold to activate" or "quick",
// which don't stay on for a job), then M8 and M7 unless a switch already is one.
export function airChoices(ncs) {
  const list = [], seen = new Set();
  const outs = Array.isArray(ncs?.auxOutputs) ? ncs.auxOutputs : [];
  for (const o of outs) {
    if (!o || !o.enabled || o.holdToActivate === true || Number(o.quickSec) > 0) continue;
    const on = String(o.on || '').trim().replace(/^m(\d)/i, 'M$1');
    const off = auxOff(on);
    if (!off || !safeLine(on) || seen.has(on.toUpperCase())) continue;
    seen.add(on.toUpperCase());
    const name = String(o.name || '').replace(/[^\x20-\x7e]/g, '').trim() || on;
    list.push({ id: `sw:${o.id || on}`, name, on, off });
  }
  for (const [on, name] of [['M8', 'M8 (flood)'], ['M7', 'M7 (mist)']]) {
    if (!seen.has(on)) list.push({ id: on, name, on, off: 'M9' });
  }
  return list;
}

// The choice to use: the saved id, else a switch named like air, else M8.
export function airChoice(choices, savedId) {
  return choices.find((c) => c.id === savedId)
    || choices.find((c) => c.id.startsWith('sw:') && /\bair\b/i.test(c.name))
    || choices.find((c) => c.id === 'M8')
    || choices[0] || null;
}
