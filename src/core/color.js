// Colours drawn so they read on what's behind them: a layer's colour is
// darkened on light material (or lightened on the dark bed), keeping its
// hue, until it reaches a WCAG contrast ratio against the background.

export function parse(c) {
  const s = String(c || '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (m) return [m[1], m[2], m[3]].map(Number);
  return null;
}
export const hex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
// a over b at opacity t
export const over = (a, t, b) => a.map((v, i) => v * t + b[i] * (1 - t));

// The colour to draw `color` with on background `bg` (both CSS colours or
// [r,g,b]): itself when it already reaches `min`, else mixed toward black
// (light background) or white (dark background) just enough.
export function readableOn(color, bg, min = 3) {
  const c = Array.isArray(color) ? color : parse(color);
  const b = Array.isArray(bg) ? bg : parse(bg);
  if (!c || !b) return typeof color === 'string' ? color : hex(c || [128, 128, 128]);
  if (contrast(c, b) >= min) return hex(c);
  const to = luminance(b) > 0.18 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const m = over(to, t, c);
    if (contrast(m, b) >= min) return hex(m);
  }
  return hex(to);
}
