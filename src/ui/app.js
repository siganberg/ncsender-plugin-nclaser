// The ncLaser wizard: Artwork, Layers, Place, Preview & Load.
import * as N from '../core/index.js';
import { readSvg } from './svg.js';
import { loadPdfjs } from './pdfjs.js';
import { Sim } from './sim.js';
import * as store from './store.js';

const STEPS = ['Artwork', 'Layers', 'Place', 'Preview & Load'];
const VECTOR = /\.(dxf|svg|pdf|ai)$/i;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (sec) => { const s = Math.max(0, Math.round(sec)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const svg = (body, size = 18, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
const ICONS = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  next: svg('<path d="M9 6l6 6-6 6"/>', 16, 'stroke-width="2.4"'),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', 28),
  uploadSm: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', 20),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>', 16),
  warn: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17h.01"/>', 16),
  ok: svg('<path d="M5 12l5 5 9-10"/>', 16, 'stroke-width="2.6"'),
  check: svg('<path d="M5 12l5 5 9-10"/>', 12, 'stroke-width="3.2"'),
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  load: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4l14 8-14 8V4z"/></svg>',
  save: svg('<path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/>', 16, 'stroke-width="2.2"'),
  fill: svg('<path d="M4 8h16M4 12h16M4 16h16"/>', 18, 'stroke-width="2.4"'),
  line: svg('<path d="M4 18 18 4"/>', 18, 'stroke-width="2.4"'),
  off: svg('<path d="M5 5l14 14"/>', 18, 'stroke-width="2.4"'),
  rotate: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', 20),
  mirror: svg('<path d="M12 3v18M8 7 3 17h5zM16 7l5 10h-5z"/>', 20),
  center: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', 20),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 16, 'stroke-width="2.2"'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>', 16, 'stroke-width="2.2"'),
  frame: svg('<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 3"/>', 16, 'stroke-width="2.4"'),
};

export function mountApp(root, host) {
  const api = {
    get: async (p) => { const r = await fetch(host.base + p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); },
    post: (p, body) => fetch(host.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  };

  const S = {
    step: 1, maxStep: 1,
    file: null, loading: '', error: '',
    art: null, info: null, layers: [], material: 'ply3', air: true, focus: null,
    place: { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 6, origin: 'laser', bx: 20, by: 20, lock: true },
    m: { connected: false, status: '', mpos: null, wpos: null, wco: [0, 0], laserMode: null, maxS: 1000, travel: null, rapid: 5000 },
    units: 'mm', job: null, gcode: '', toast: '', framing: false,
    view: { k: 1, cx: 0, cy: 0 }, // the bed drawing in Place: zoom, and the bed point at its middle
  };
  const sim = new Sim();
  const n = (v, d) => N.units.num(v, S.units, d);
  const U = () => S.units;
  const speedOut = (mmMin) => (S.units === 'in' ? Math.round((mmMin / 25.4) * 10) / 10 : Math.round(mmMin));
  const speedIn = (v) => (S.units === 'in' ? v * 25.4 : v);
  const speedUnit = () => (S.units === 'in' ? 'in/min' : 'mm/min');

  // ---------- machine ----------
  const triple = (s) => { const v = String(s || '').split(',').map(Number); return v.length >= 2 && v.every(Number.isFinite) ? v : null; };
  async function readMachine() {
    const st = await api.get('/api/server-state').catch(() => null);
    const ms = st?.machineState || {};
    S.m.connected = !!ms.connected;
    S.m.status = String(ms.status || '');
    S.m.mpos = triple(ms.MPos); S.m.wpos = triple(ms.WPos);
    const wco = triple(ms.WCO);
    if (wco) S.m.wco = wco;
    else if (S.m.mpos && S.m.wpos) S.m.wco = [S.m.mpos[0] - S.m.wpos[0], S.m.mpos[1] - S.m.wpos[1]];
  }

  (async () => {
    const [settings, fw] = await Promise.all([api.get('/api/settings').catch(() => ({})), api.get('/api/firmware').catch(() => null)]);
    S.units = N.units.unitsFrom(settings?.unitsPreference);
    const fs = fw?.settings || {};
    const val = (k) => { const v = parseFloat(fs[k]?.value ?? fs[k]); return Number.isFinite(v) ? v : null; };
    if (val('30') > 0) S.m.maxS = val('30');
    // A controller with a second PWM output (grblHAL $730) has two ranges, and the laser is on one of them. S above a
    // range's top is full power, so the lower one is taken unless the other was chosen here before.
    S.m.ranges = [...new Set([val('30'), val('730')].filter((v) => v > 0))].sort((a, b) => a - b);
    if (S.m.ranges.length > 1) { const kept = await store.load('maxS'); S.m.maxS = S.m.ranges.includes(kept) ? kept : S.m.ranges[0]; }
    S.m.laserMode = val('32') === null ? null : val('32') >= 1;
    if (val('130') > 0 && val('131') > 0) S.m.travel = [val('130'), val('131')];
    S.m.rapid = Math.min(val('110') || 5000, val('111') || 5000);
    await readMachine();
    render();
    const last = await store.load('last');
    if (last?.bytes && !S.art && !S.loading) openFile(null, last);
  })();

  // Poll the machine while placing, so the laser dot follows a jog
  let poll = 0;
  function watchMachine(on) {
    clearInterval(poll); poll = 0;
    if (on) poll = setInterval(async () => {
      if (!root.isConnected) return watchMachine(false);
      const before = JSON.stringify([S.m.mpos, S.m.wco]);
      await readMachine();
      if (S.step === 3 && JSON.stringify([S.m.mpos, S.m.wco]) !== before) { refreshJob(); drawBed(); updatePlaceFields(); }
    }, S.framing ? 150 : 700);
  }

  // ---------- files ----------
  async function openFile(file, last = null) {
    if (!file && !last) return;
    const name = last ? last.name : file.name;
    if (!VECTOR.test(name)) { S.error = /\.(png|jpe?g|bmp|gif|webp)$/i.test(name) ? 'Photos and other images are not supported yet. Open a DXF, SVG, PDF or AI file.' : 'Open a DXF, SVG, PDF or AI file.'; render(); return; }
    S.loading = `Reading ${name}…`; S.error = ''; S.step = 1; S.maxStep = 1;
    render();
    try {
      const bytes = last ? last.bytes : await file.arrayBuffer();
      const ext = name.split('.').pop().toLowerCase();
      let r;
      if (ext === 'dxf') r = N.readDxf(new TextDecoder().decode(bytes));
      else if (ext === 'svg') r = readSvg(new TextDecoder().decode(bytes));
      else r = await N.readPdf(new Uint8Array(bytes.slice(0)), await loadPdfjs(host));
      const joined = N.joinPaths(r.shapes);
      if (!joined.shapes.length) throw new Error('No lines or shapes were found in this file. Text must be converted to curves (outlines) first.');
      S.art = joined.shapes;
      S.info = { units: r.units, skipped: r.skipped || {}, joined: joined.joined, pages: r.pages || 1, size: bytes.byteLength, ext };
      S.file = { name, bytes: bytes.slice(0) };
      S.layers = N.buildLayers(S.art);
      if (last?.layers) for (const L of S.layers) { const o = last.layers.find((x) => x.color === L.color); if (o) Object.assign(L, pick(o)); }
      else N.applyMaterial(S.layers, mat());
      if (last) { S.material = last.material || S.material; S.air = last.air ?? S.air; Object.assign(S.place, last.place || {}); }
      else Object.assign(S.place, { sx: 1, sy: 1, rot: 0, mirror: false });
      S.maxStep = 4;
      refreshJob();
      remember();
    } catch (e) {
      S.error = e.message || String(e);
      if (!last) S.art = S.art || null;
    }
    S.loading = '';
    render();
  }
  const pick = (o) => ({ mode: o.mode, speed: o.speed, power: o.power, passes: o.passes, interval: o.interval, angle: o.angle, bidir: o.bidir, overscan: o.overscan });
  const mat = () => N.MATERIALS.find((x) => x.id === S.material) || N.MATERIALS[0];

  let saveTimer = 0;
  function remember() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.save('last', { name: S.file?.name, bytes: S.file?.bytes, layers: S.layers.map((L) => ({ color: L.color, ...pick(L) })), material: S.material, air: S.air, place: S.place }), 400);
  }

  // ---------- placement ----------
  // Bed frame: X/Y from the bed's front-left corner. Machines homed to the
  // back-right run in negative machine coordinates.
  const bedMin = () => {
    const t = S.m.travel || [400, 300], p = S.m.mpos || [0, 0];
    return [p[0] <= 0 && S.m.mpos ? -t[0] : 0, p[1] <= 0 && S.m.mpos ? -t[1] : 0];
  };
  const workToBed = (x, y) => { const b = bedMin(); return [x + S.m.wco[0] - b[0], y + S.m.wco[1] - b[1]]; };
  const bedToWork = (x, y) => { const b = bedMin(); return [x + b[0] - S.m.wco[0], y + b[1] - S.m.wco[1]]; };
  // Where the anchor lands, in work coordinates
  function anchorWork() {
    const p = S.place;
    if (p.origin === 'zero') return [0, 0];
    if (p.origin === 'laser' && S.m.wpos) return [S.m.wpos[0], S.m.wpos[1]];
    if (p.origin === 'laser') return [0, 0];
    return bedToWork(p.bx, p.by);
  }
  const placement = () => { const [ax, ay] = anchorWork(); return { ...S.place, ax, ay }; };

  function refreshJob() {
    if (!S.art) { S.job = null; return; }
    S.job = N.plan(S.art, S.layers, placement(), { rapid: S.m.rapid });
    S.gcode = '';
    remember();
  }
  const artSize = () => { const b = N.bounds(S.art); return [b.w, b.h]; };
  // Size on the bed (after rotation)
  function placedSize() {
    const [w, h] = artSize(), sw = w * S.place.sx, sh = h * S.place.sy;
    return S.place.rot % 180 ? [sh, sw] : [sw, sh];
  }

  // ---------- rendering ----------
  function render() {
    if (!root.isConnected) return;
    const keep = root.querySelector('[data-keep-scroll]');
    const top = keep ? keep.scrollTop : 0;
    const step = S.step;
    const title = [S.art ? 'Your artwork' : 'Open your artwork', 'Choose what each colour does', 'Place it on the material', 'Watch it burn, then load it'][step - 1];
    const lede = [
      'A DXF, SVG, PDF or AI file drawn to size. Each colour becomes a layer you can cut, score or engrave.',
      'Pick the material, then fine-tune speed, power and passes per layer.',
      'Size it, move it and frame it so you know it fits before the beam fires.',
      'A run of the job in the order the laser will do it, with the time it will take.',
    ][step - 1];
    const lm = S.m.laserMode;
    const pill = !S.m.connected ? '<span class="ncl-dot"></span>Not connected'
      : lm === false ? '<span class="ncl-dot bad"></span>Laser mode off ($32=0)'
      : `<span class="ncl-dot ok"></span>Laser mode${lm ? ' on' : ''} · S${Math.round(S.m.maxS)}`;
    root.innerHTML = `
      <nav class="ncl-rail" aria-label="Steps">
        <div class="ncl-rail-head"><div class="ncl-eyebrow">Plugin</div><div class="ncl-rail-title">ncLaser<span class="ncl-beta">Beta</span></div><div class="ncl-rail-sub">Artwork to laser G-code</div></div>
        <div class="ncl-steps">${STEPS.map((name, i) => {
          const k = i + 1, cls = k === step ? 'on' : k < step ? 'done' : '';
          return `<button class="ncl-step ${cls}" type="button" data-go="${k}" ${k <= S.maxStep ? '' : 'disabled'}><span class="ncl-num">${cls === 'done' ? ICONS.check : k}</span><span class="ncl-lbl">${esc(name)}</span></button>`;
        }).join('')}</div>
        <button class="ncl-close" type="button" data-act="close">${ICONS.close}<span class="ncl-lbl">Close</span></button>
      </nav>
      <section class="ncl-main">
        <div class="ncl-top">
          <div><h1>${esc(title)}</h1><p class="ncl-lede">${esc(lede)}</p></div>
          <div class="ncl-conn">${pill}</div>
        </div>
        <div class="ncl-body" data-keep-scroll>${[stepArt, stepLayers, stepPlace, stepPreview][step - 1]()}</div>
        <div class="ncl-foot">${footer()}</div>
      </section>
      ${S.toast ? `<div class="ncl-toast" role="status">${esc(S.toast)}</div>` : ''}`;
    const k = root.querySelector('[data-keep-scroll]');
    if (k) k.scrollTop = top;
    if (step === 1 && S.art) drawArt(root.querySelector('[data-art]'), { animate: !S.drawn });
    if (step === 1 && S.art) S.drawn = true;
    if (step === 2) drawArt(root.querySelector('[data-art]'), { focus: S.focus, material: true });
    if (step === 3) drawBed();
    watchMachine(step === 3);
    if (step === 4) startSim(); else sim.stop();
  }

  function footer() {
    const back = `<button class="ncl-back" type="button" data-go="${S.step - 1}" ${S.step > 1 ? '' : 'style="visibility:hidden"'}>Back</button>`;
    const notes = [
      S.art ? `${S.art.length} shape${S.art.length === 1 ? '' : 's'} on ${S.layers.length} layer${S.layers.length === 1 ? '' : 's'}` : '',
      S.art ? `${mat().name} ${mat().sub} · ${S.layers.filter((L) => L.mode !== 'Off').length} of ${S.layers.length} layers on` : '',
      S.art ? (() => { const [w, h] = placedSize(); const b = S.job?.bounds; return `${n(w)} × ${n(h)} ${U()}${b ? ` at X ${n(b.x0)} Y ${n(b.y0)}` : ''}`; })() : '',
      S.job ? `${clock(S.job.stats.seconds)} · ${S.job.stats.moves.toLocaleString()} moves` : '',
    ][S.step - 1];
    const next = S.step < 4 ? `<button class="ncl-next" type="button" data-go="${S.step + 1}" ${S.art && !S.loading ? '' : 'disabled'}>Next: ${esc(STEPS[S.step])} ${ICONS.next}</button>` : '';
    return `${back}<span class="ncl-foot-note">${esc(notes)}</span>${next}`;
  }

  const hint = (kind, icon, text) => `<div class="ncl-hint ${kind}">${icon}<span>${text}</span></div>`;

  // ---------- step 1 ----------
  function stepArt() {
    const input = '<input type="file" data-file accept=".dxf,.svg,.pdf,.ai" hidden>';
    const err = S.error ? hint('bad', ICONS.warn, esc(S.error)) : '';
    if (!S.art) {
      return `<div class="ncl-col ncl-grow">
        <label class="ncl-drop" data-drop>${input}
          ${S.loading ? '<span class="ncl-spin"></span>' : `<span class="ncl-drop-icon">${ICONS.upload}</span>`}
          <h2>${esc(S.loading || 'Drop your artwork here')}</h2>
          <p>${S.loading ? '' : 'Or tap to browse. Lines and shapes drawn to size, one colour per job: cut, score or engrave.'}</p>
          <div class="ncl-chips">${['DXF', 'SVG', 'PDF', 'AI'].map((f) => `<span class="ncl-chip">${f}</span>`).join('')}</div>
        </label>${err}</div>`;
    }
    const i = S.info, [w, h] = artSize();
    const skipped = Object.entries(i.skipped).filter(([k]) => k !== 'background');
    const skippedText = skipped.map(([k, v]) => `${v} ${k === 'text' ? `text item${v > 1 ? 's' : ''}` : k === 'image' ? `image${v > 1 ? 's' : ''}` : k}`).join(', ');
    const kind = { dxf: 'DXF', svg: 'SVG', pdf: 'PDF', ai: 'AI' }[i.ext];
    return `
      <div class="ncl-col ncl-side">
        <div class="ncl-card">
          <div class="ncl-label">File</div>
          <div class="ncl-file"><div class="ncl-file-icon">${kind}</div>
            <div style="min-width:0"><div class="ncl-file-name">${esc(S.file.name)}</div>
            <div class="ncl-file-sub">${(i.size / 1024).toFixed(0)} KB · units ${esc(i.units)}${i.pages > 1 ? ` · page 1 of ${i.pages}` : ''}</div></div></div>
          <label class="ncl-drop-strip" data-drop>${input}${ICONS.uploadSm}<span>${S.loading ? esc(S.loading) : 'Drop another file here, or <b>browse</b>'}</span></label>
        </div>
        <div class="ncl-card">
          <div class="ncl-label">What we found</div>
          <div class="ncl-stats">
            <div class="ncl-stat"><b class="ncl-mono">${n(w)} × ${n(h)}</b><span>Size, ${U()}</span></div>
            <div class="ncl-stat"><b class="ncl-mono">${S.art.length}</b><span>Shapes</span></div>
          </div>
          <div class="ncl-found">${S.layers.map((L) => `
            <div class="ncl-found-row"><span class="ncl-sw" style="background:${L.show}"></span>
              <div style="min-width:0;flex:1"><div class="ncl-row-title">${esc(L.name)}</div><div class="ncl-row-sub">${describe(L)}</div></div>
              <span class="ncl-chip">${L.mode === 'Fill' ? 'Engrave' : L.role === 'cut' ? 'Cut' : 'Score'}</span></div>`).join('')}
          </div>
          ${i.joined ? hint('good', ICONS.ok, `Joined ${i.joined} loose line${i.joined > 1 ? 's' : ''} into ${i.joined > 1 ? 'shapes' : 'a shape'}.`) : ''}
          ${skipped.length ? hint('', ICONS.info, `Left out: ${esc(skippedText)}. Convert text to curves (outlines) before exporting.`) : ''}
          ${err}
        </div>
      </div>
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-viewcard"><div class="ncl-view">
          <svg data-art></svg>
          <div class="ncl-ov tl"><span class="ncl-tag ncl-mono">${n(w)} × ${n(h)} ${U()}</span></div>
          <div class="ncl-ov bl">${S.layers.map((L) => `<span class="ncl-tag"><span class="ncl-sw" style="background:${L.show}"></span>${esc(L.name)}</span>`).join('')}</div>
        </div></div>
      </div>`;
  }
  const describe = (L) => {
    const open = L.shapes - L.closed;
    return [L.closed ? `${L.closed} closed shape${L.closed > 1 ? 's' : ''}` : '', open ? `${open} line${open > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
  };

  // Artwork preview in an <svg>, Y up, burn order on top
  function drawArt(el, { animate = false, focus = null, material = false } = {}) {
    if (!el || !S.art) return;
    const b = N.bounds(S.art), pad = Math.max(b.w, b.h) * 0.08 || 1;
    el.setAttribute('viewBox', `${b.x0 - pad} ${-b.y1 - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`);
    const sw = Math.max(b.w, b.h) / 400;
    const byColor = new Map(S.layers.map((L) => [L.color, L]));
    let html = material ? `<rect x="${b.x0 - pad / 3}" y="${-b.y1 - pad / 3}" width="${b.w + pad / 1.5}" height="${b.h + pad / 1.5}" rx="${pad / 4}" fill="var(--ncl-material)" opacity=".45"/>` : '';
    let i = 0;
    const order = [...S.layers].sort((a, c) => N.ROLE_ORDER[a.mode === 'Fill' ? 'fill' : a.role] - N.ROLE_ORDER[c.mode === 'Fill' ? 'fill' : c.role]);
    for (const L of order) {
      const dim = focus && focus !== L.id;
      const shapes = S.art.filter((s) => s.color === L.color);
      if (L.mode === 'Fill') {
        const d = shapes.filter((s) => s.closed).map((s) => 'M' + s.pts.map((p) => `${p[0].toFixed(3)} ${(-p[1]).toFixed(3)}`).join('L') + 'Z').join('');
        if (d) html += `<path d="${d}" fill="${L.show}" fill-opacity="${dim ? 0.08 : 0.35}" fill-rule="evenodd" stroke="none" class="${animate ? 'ncl-fillin' : ''}" style="animation-delay:${1.2}s"/>`;
      }
      for (const s of shapes) {
        const pts = s.pts.map((p) => `${p[0].toFixed(3)},${(-p[1]).toFixed(3)}`).join(' ');
        const delay = animate ? `style="animation-delay:${Math.min(1.5, i++ * 0.04).toFixed(2)}s"` : '';
        html += `<polyline points="${pts}" fill="none" stroke="${L.show}" stroke-width="${(L.mode === 'Off' ? 0.6 : 1.1) * sw}" stroke-linecap="round" stroke-linejoin="round" ${animate ? 'pathLength="1" class="ncl-draw"' : ''} ${delay} opacity="${dim ? 0.18 : L.mode === 'Off' ? 0.35 : 1}" ${L.mode === 'Off' ? `stroke-dasharray="${sw * 4} ${sw * 4}"` : ''}/>`;
      }
    }
    el.innerHTML = html;
    void byColor;
  }

  // ---------- step 2 ----------
  function stepLayers() {
    const order = N.burnOrder(S.layers).concat(S.layers.filter((L) => L.mode === 'Off'));
    const focusL = S.layers.find((L) => L.id === S.focus);
    return `
      <div class="ncl-col ncl-grow">
        <div class="ncl-card">
          <div class="ncl-row"><div class="ncl-label">Material</div><span class="ncl-row-sub">Sets speed, power and passes for every layer</span></div>
          ${(S.m.ranges || []).length > 1 ? `<div class="ncl-row"><div><div class="ncl-row-title">Full power is</div><div class="ncl-row-sub">This controller has two outputs. Pick the one the laser is on, or the power will be wrong.</div></div><div class="ncl-seg">${S.m.ranges.map((r) => `<button type="button" class="${r === S.m.maxS ? 'sel' : ''}" data-range="${r}">S${Math.round(r)}</button>`).join('')}</div></div>` : ''}
          <div class="ncl-presets">${N.MATERIALS.map((m) => `<button type="button" class="ncl-preset ${m.id === S.material ? 'sel' : ''}" data-material="${m.id}"><span class="ncl-mat" style="background:${m.swatch}"></span><span>${esc(m.name)}<small>${esc(m.sub)}</small></span></button>`).join('')}</div>
        </div>
        <div class="ncl-layers">${order.map(layerCard).join('')}</div>
      </div>
      <div class="ncl-col ncl-side">
        <div class="ncl-card ncl-viewcard">
          <div class="ncl-view"><svg data-art></svg>
            <div class="ncl-ov tl"><span class="ncl-tag">${focusL ? `<span class="ncl-sw" style="background:${focusL.show}"></span>${esc(focusL.name)} · ${focusL.mode}` : 'Tap a layer to see it here'}</span></div></div>
          <div class="ncl-order"><span class="ncl-label">Burn order</span>${N.burnOrder(S.layers).map((L, i) => `${i ? '<span aria-hidden="true">→</span>' : ''}<span class="ncl-chip"><span class="ncl-sw" style="background:${L.show}"></span>${esc(L.name)}</span>`).join('')}</div>
        </div>
        <div class="ncl-card"><div class="ncl-row"><div><div class="ncl-row-title">Air assist</div><div class="ncl-row-sub">M8 on while the job runs</div></div>
          <button class="ncl-toggle" type="button" role="switch" aria-checked="${S.air}" aria-label="Air assist" data-act="air"></button></div></div>
      </div>`;
  }
  function layerCard(L) {
    const modes = L.closed ? ['Fill', 'Line', 'Off'] : ['Line', 'Off'];
    const role = L.mode === 'Fill' ? 'engrave the area' : L.mode === 'Off' ? 'skipped' : L.role === 'cut' ? 'cut through, inside shapes first' : 'follow the lines';
    const field = (label, key, value, unit, extra = '') => `<div class="ncl-field"><label>${label}</label><div class="ncl-unit"><input class="ncl-input" inputmode="decimal" data-layer="${L.id}" data-k="${key}" value="${value}" ${extra}><em>${unit}</em></div></div>`;
    const fill = L.mode === 'Fill' ? `
      <div class="ncl-extra">
        ${field('Line spacing', 'interval', n(L.interval, S.units === 'in' ? 4 : 2), U())}
        ${field('Angle', 'angle', L.angle, '°')}
        ${field('Overscan', 'overscan', n(L.overscan), U())}
        <div class="ncl-field"><label>Both directions</label><div class="ncl-toggle-row"><button class="ncl-toggle" type="button" role="switch" aria-checked="${L.bidir}" aria-label="Both directions" data-bidir="${L.id}"></button></div></div>
      </div>` : '';
    return `
      <div class="ncl-layer ${S.focus === L.id ? 'focus' : ''} ${L.mode === 'Off' ? 'off' : ''}" style="--lc:${L.show}" data-focus="${L.id}">
        <div class="ncl-layer-head">
          <div class="ncl-layer-sw">${L.mode === 'Fill' ? ICONS.fill : L.mode === 'Off' ? ICONS.off : ICONS.line}</div>
          <div style="min-width:0"><div class="ncl-layer-name">${esc(L.name)}</div><div class="ncl-row-sub">${describe(L)} · ${role}</div></div>
          <div class="ncl-seg">${modes.map((m) => `<button type="button" class="${m === L.mode ? 'sel' : ''}" data-mode="${m}" data-layer="${L.id}">${m}</button>`).join('')}</div>
        </div>
        ${L.mode === 'Off' ? '' : `
        <div class="ncl-layer-fields">
          ${field('Speed', 'speed', speedOut(L.speed), speedUnit())}
          ${field('Power', 'power', L.power, '%')}
          <div class="ncl-field"><label>Passes</label><div class="ncl-stepper"><button type="button" data-passes="-1" data-layer="${L.id}" aria-label="Fewer passes">−</button><span class="ncl-mono">${L.passes}</span><button type="button" data-passes="1" data-layer="${L.id}" aria-label="More passes">+</button></div></div>
          <div class="ncl-field"><label>Power at S${Math.round((L.power / 100) * S.m.maxS)}</label><div class="ncl-power"><i style="width:${L.power}%"></i></div></div>
        </div>${fill}`}
      </div>`;
  }

  // ---------- step 3 ----------
  function stepPlace() {
    const p = S.place, [w, h] = placedSize();
    const laserOk = !!S.m.wpos;
    const b = S.job?.bounds;
    const anchorTxt = N.ANCHORS[p.anchor];
    const where = p.origin === 'laser' ? (laserOk ? `sits on the laser's current spot (X ${n(S.m.wpos[0])} Y ${n(S.m.wpos[1])})` : 'sits on the laser, once ncSender is connected')
      : p.origin === 'zero' ? 'sits on work zero (X0 Y0)' : 'sits at X and Y below, measured from the bed’s front-left corner';
    const [bx, by] = p.origin === 'bed' ? [p.bx, p.by] : (b ? workToBed(...N.anchorOf(b, p.anchor)) : [0, 0]);
    return `
      <div class="ncl-col ncl-side">
        <div class="ncl-card">
          <div class="ncl-label">Start from</div>
          <div class="ncl-seg">${[['laser', 'Laser position'], ['zero', 'Work zero'], ['bed', 'Bed corner']].map(([k, t]) => `<button type="button" class="${p.origin === k ? 'sel' : ''}" data-origin="${k}">${t}</button>`).join('')}</div>
          <div class="ncl-place-row">
            <div class="ncl-anchor">${N.ANCHORS.map((a, i) => `<button type="button" class="${i === p.anchor ? 'sel' : ''}" data-anchor="${i}" aria-label="${a}"></button>`).join('')}</div>
            <div class="ncl-row-sub" style="line-height:1.5">The <b>${anchorTxt}</b> of the artwork ${where}.</div>
          </div>
        </div>
        <div class="ncl-card">
          <div class="ncl-label">Size and position</div>
          <div class="ncl-wh">
            <div class="ncl-field"><label>Width</label><div class="ncl-unit"><input class="ncl-input" inputmode="decimal" data-size="w" value="${n(w)}"><em>${U()}</em></div></div>
            <button class="ncl-lock ${p.lock ? 'on' : ''}" type="button" data-act="lock" aria-label="${p.lock ? 'Proportions locked' : 'Proportions free'}" title="Keep proportions">${p.lock ? ICONS.lock : ICONS.unlock}</button>
            <div class="ncl-field"><label>Height</label><div class="ncl-unit"><input class="ncl-input" inputmode="decimal" data-size="h" value="${n(h)}"><em>${U()}</em></div></div>
          </div>
          <div class="ncl-wh">
            <div class="ncl-field"><label>X</label><div class="ncl-unit"><input class="ncl-input" inputmode="decimal" data-pos="x" value="${n(bx)}"><em>${U()}</em></div></div>
            <div class="ncl-field"><label>Y</label><div class="ncl-unit"><input class="ncl-input" inputmode="decimal" data-pos="y" value="${n(by)}"><em>${U()}</em></div></div>
          </div>
          <div class="ncl-tools">
            <button class="ncl-icon-btn" type="button" data-act="rotate" title="Rotate 90°" aria-label="Rotate 90 degrees">${ICONS.rotate}</button>
            <button class="ncl-icon-btn ${p.mirror ? 'on' : ''}" type="button" data-act="mirror" title="Mirror" aria-label="Mirror">${ICONS.mirror}</button>
            <button class="ncl-icon-btn" type="button" data-act="center" title="Center on the bed" aria-label="Center on the bed">${ICONS.center}</button>
            <span class="ncl-row-sub" style="align-self:center">X and Y: the ${anchorTxt} point, from the bed corner</span>
          </div>
        </div>
        <div class="ncl-card">
          <div><div class="ncl-row-title">Frame the job</div><div class="ncl-row-sub">${S.m.laserMode === false ? 'Moves the head around the outline with the beam off, so you can check it fits the material.' : 'Traces the outline with the beam at 1% so you can check it fits the material.'}</div></div>
          <button class="ncl-btn ${S.framing ? 'run' : ''}" type="button" data-act="frame" ${S.m.connected && !S.framing ? '' : 'disabled'}>${ICONS.frame}<span>${S.framing ? 'Framing…' : 'Frame'}</span></button>
          ${!S.m.connected ? '<div class="ncl-row-sub">Connect to the machine to frame.</div>' : ''}
        </div>
      </div>
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-viewcard"><div class="ncl-view">
          <svg data-bed></svg>
          <div class="ncl-ov tl"><span class="ncl-tag">Drag the artwork to move it</span></div>
          <div class="ncl-ov tr"><div class="ncl-zoom" role="group" aria-label="Zoom">
            <button type="button" data-zoom="out" aria-label="Zoom out">−</button><span class="ncl-mono" data-zoomval>100%</span><button type="button" data-zoom="in" aria-label="Zoom in">+</button>
            <button type="button" class="txt" data-zoom="art" title="Zoom in on the artwork">Artwork</button><button type="button" class="txt" data-zoom="bed" title="Show the whole bed">Bed</button>
          </div></div>
          <div class="ncl-ov br"><span class="ncl-tag ncl-mono">Bed ${n(bedSize()[0], 0)} × ${n(bedSize()[1], 0)} ${U()}</span></div>
        </div></div>
      </div>`;
  }
  const bedSize = () => S.m.travel || [400, 300];
  function updatePlaceFields() {
    const b = S.job?.bounds;
    if (!b) return;
    const [bx, by] = S.place.origin === 'bed' ? [S.place.bx, S.place.by] : workToBed(...N.anchorOf(b, S.place.anchor));
    const fx = root.querySelector('[data-pos="x"]'), fy = root.querySelector('[data-pos="y"]');
    if (fx && document.activeElement !== fx) fx.value = n(bx);
    if (fy && document.activeElement !== fy) fy.value = n(by);
    const note = root.querySelector('.ncl-foot-note');
    if (note) note.textContent = `${n(placedSize()[0])} × ${n(placedSize()[1])} ${U()} at X ${n(b.x0)} Y ${n(b.y0)}`;
  }

  // The part of the bed the drawing shows: the whole bed at 100%, closer in about S.view.cx/cy (bed coordinates).
  const MAXZOOM = 40;
  function setView(el) {
    const [W, H] = bedSize(), pad = Math.max(W, H) * 0.06, v = S.view;
    const X = -pad, Y = -H - pad * 0.5, VW = W + pad * 1.5, VH = H + pad * 1.6;
    v.k = Math.max(1, Math.min(MAXZOOM, v.k));
    if (v.k === 1) { el.setAttribute('viewBox', `${X} ${Y} ${VW} ${VH}`); }
    else {
      const w = VW / v.k, h = VH / v.k;
      // the middle stays where the view does not leave the drawing
      v.cx = Math.max(X + w / 2, Math.min(X + VW - w / 2, v.cx));
      v.cy = Math.max(-(Y + VH) + h / 2, Math.min(-Y - h / 2, v.cy));
      el.setAttribute('viewBox', `${v.cx - w / 2} ${-v.cy - h / 2} ${w} ${h}`);
    }
    const val = root.querySelector('[data-zoomval]');
    if (val) val.textContent = `${Math.round(v.k * 100)}%`;
    return v.k;
  }
  const artMid = () => { const b = S.job?.bounds; if (!b) return null; const [x0, y0] = workToBed(b.x0, b.y0); return [x0 + b.w / 2, y0 + b.h / 2, b.w, b.h]; };
  // Zoom by a factor about a bed point (the artwork when none is given: that is what is being placed).
  function zoomBy(f, at) {
    const v = S.view, a = artMid(), was = v.k;
    const k = Math.max(1, Math.min(MAXZOOM, was * f));
    if (was === 1 && !at && a) { v.cx = a[0]; v.cy = a[1]; }
    else if (at) { v.cx = at[0] + (v.cx - at[0]) * was / k; v.cy = at[1] + (v.cy - at[1]) * was / k; }
    v.k = k; drawBed();
  }
  function zoomTo(what) {
    const v = S.view, a = artMid(), [W, H] = bedSize();
    if (what === 'bed' || !a) v.k = 1;
    else { v.cx = a[0]; v.cy = a[1]; v.k = Math.max(1, Math.min(MAXZOOM, 0.5 * Math.min((W * 1.09) / Math.max(a[2], 1), (H * 1.126) / Math.max(a[3], 1)))); }
    drawBed();
  }

  // Bed view in bed coordinates (front-left corner = 0,0), SVG y flipped
  function drawBed() {
    const el = root.querySelector('[data-bed]');
    if (!el || !S.job) return;
    const [W, H] = bedSize();
    const pad0 = Math.max(W, H) * 0.06;
    const k = setView(el);
    // Labels and markers keep their size on screen; the grid gets finer as the view gets closer.
    const pad = pad0 / k;
    const fy = (y) => -y;
    const grid = (W > 600 ? 100 : 50) / (k >= 8 ? 10 : k >= 3 ? 5 : 1);
    let html = `<rect x="0" y="${-H}" width="${W}" height="${H}" rx="${pad / 8}" fill="var(--ncl-bed)"/>`;
    for (let x = 0; x <= W + 1e-6; x += grid / 2) html += `<line x1="${x}" y1="0" x2="${x}" y2="${-H}" stroke="var(--ncl-grid)" stroke-width="${x % grid ? 0.5 : 1}" vector-effect="non-scaling-stroke"/>`;
    for (let y = 0; y <= H + 1e-6; y += grid / 2) html += `<line x1="0" y1="${fy(y)}" x2="${W}" y2="${fy(y)}" stroke="var(--ncl-grid)" stroke-width="${y % grid ? 0.5 : 1}" vector-effect="non-scaling-stroke"/>`;
    const fs = pad * 0.32;
    for (let x = 0; x <= W + 1e-6; x += grid) html += `<text x="${x}" y="${pad * 0.5}" font-size="${fs}" fill="var(--color-text-secondary)" text-anchor="middle" class="ncl-mono">${n(x, 0)}</text>`;
    for (let y = grid; y <= H + 1e-6; y += grid) html += `<text x="${-pad * 0.15}" y="${fy(y) + fs / 3}" font-size="${fs}" fill="var(--color-text-secondary)" text-anchor="end" class="ncl-mono">${n(y, 0)}</text>`;
    // work zero
    const [zx, zy] = workToBed(0, 0);
    if (zx >= 0 && zx <= W && zy >= 0 && zy <= H) html += `<g stroke="var(--color-accent)" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity=".8"><line x1="${zx - pad / 3}" y1="${fy(zy)}" x2="${zx + pad / 3}" y2="${fy(zy)}" vector-effect="non-scaling-stroke"/><line x1="${zx}" y1="${fy(zy) - pad / 3}" x2="${zx}" y2="${fy(zy) + pad / 3}" vector-effect="non-scaling-stroke"/></g><text x="${zx + pad / 6}" y="${fy(zy) - pad / 6}" font-size="${fs}" fill="var(--color-accent)">X0 Y0</text>`;
    // artwork
    const b = S.job.bounds;
    const [x0, y0] = workToBed(b.x0, b.y0);
    let art = '';
    for (const { L } of S.job.layers) void L;
    for (const s of S.job.placed) {
      const L = S.layers.find((q) => q.color === s.color);
      if (!L || L.mode === 'Off') continue;
      const pts = s.pts.map((p) => { const q = workToBed(p[0], p[1]); return `${q[0].toFixed(2)},${fy(q[1]).toFixed(2)}`; }).join(' ');
      art += `<polyline points="${pts}" fill="${L.mode === 'Fill' && s.closed ? L.show : 'none'}" fill-opacity=".3" stroke="${L.show}" stroke-width="1.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    }
    const out = x0 < -1e-6 || y0 < -1e-6 || x0 + b.w > W + 1e-6 || y0 + b.h > H + 1e-6;
    html += `<g class="ncl-art" data-drag>${art}<rect x="${x0}" y="${fy(y0 + b.h)}" width="${b.w}" height="${b.h}" fill="transparent" stroke="${out ? 'var(--color-danger)' : 'var(--color-accent)'}" stroke-width="1" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/></g>`;
    // laser spot (live)
    if (S.m.mpos) {
      const bm = bedMin(), lx = S.m.mpos[0] - bm[0], ly = S.m.mpos[1] - bm[1];
      html += `<g transform="translate(${lx} ${fy(ly)})" pointer-events="none"><circle r="${pad / 2.2}" fill="var(--ncl-beam)" opacity=".18"/><circle r="${pad / 6}" fill="var(--ncl-beam)"/><circle r="${pad / 16}" fill="#fff"/></g>`;
    }
    el.innerHTML = html;
    const tag = root.querySelector('.ncl-ov.tl .ncl-tag');
    if (tag) tag.textContent = out ? 'Part of the artwork is off the bed' : 'Drag the artwork to move it';
    if (tag) tag.classList.toggle('bad', out);
  }

  // ---------- step 4 ----------
  function stepPreview() {
    const st = S.job.stats;
    const lm = S.m.laserMode === false ? hint('bad', ICONS.warn, 'Laser mode is off ($32=0). Load the laser before running: in ncSender Pro hold the Laser button, in ncSender switch Laser Mode on. Without it the machine stops at every corner and the beam can scorch.') : '';
    const b = S.job.bounds;
    const off = (() => { const [x0, y0] = workToBed(b.x0, b.y0), [W, H] = bedSize(); return S.m.travel && (x0 < 0 || y0 < 0 || x0 + b.w > W || y0 + b.h > H); })();
    return `
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-viewcard">
          <div class="ncl-view ncl-simview"><canvas data-sim></canvas>
            <div class="ncl-ov tl"><span class="ncl-tag" data-phase></span></div>
            <div class="ncl-ov tr"><div class="ncl-seg ncl-glass">${[1, 10, 50].map((v) => `<button type="button" class="${sim.rate === v ? 'sel' : ''}" data-rate="${v}">${v}×</button>`).join('')}</div></div>
          </div>
          <div class="ncl-player">
            <button class="ncl-play" type="button" data-act="play" aria-label="Pause">${ICONS.pause}</button>
            <div class="ncl-scrub" data-scrub><i></i><b></b></div>
            <span class="ncl-time ncl-mono" data-clock>0:00 / ${clock(st.seconds)}</span>
          </div>
        </div>
      </div>
      <div class="ncl-col ncl-side">
        <div class="ncl-card"><div class="ncl-label">Job</div>
          <div class="ncl-stats big">
            <div class="ncl-stat"><b class="ncl-mono">${clock(st.seconds)}</b><span>Estimated time</span></div>
            <div class="ncl-stat"><b class="ncl-mono">${clock(st.beamSeconds)}</b><span>Beam on</span></div>
            <div class="ncl-stat"><b class="ncl-mono">${S.units === 'in' ? `${n(st.burnLength / 304.8 * 25.4, 1)} ft`.replace(' in', '') : `${(st.burnLength / 1000).toFixed(2)} m`}</b><span>Burn length</span></div>
            <div class="ncl-stat"><b class="ncl-mono">${st.moves.toLocaleString()}</b><span>Moves</span></div>
          </div></div>
        <div class="ncl-card"><div class="ncl-label">Layers</div>
          <div class="ncl-timeline">${S.job.layers.map(({ L }, i) => `<div class="ncl-tl-row" style="--lc:${L.show}" data-tl="${i}"><span class="ncl-sw" style="background:${L.show}"></span><span class="ncl-tl-name">${esc(L.name)}</span><span class="ncl-row-sub ncl-tl-what">${L.mode === 'Fill' ? 'Engrave' : L.role === 'cut' ? 'Cut' : 'Score'}${L.passes > 1 ? ' ×' + L.passes : ''}</span><span class="ncl-bar"><i></i></span><span class="ncl-t ncl-mono">${clock(st.per[i].seconds)}</span></div>`).join('')}</div></div>
        ${lm}${off ? hint('bad', ICONS.warn, 'Part of the job is outside the bed. Go back to Place and move it.') : ''}
        ${hint('', ICONS.info, `Uses M4, so power follows speed in the corners.${S.air ? ' Air assist (M8) is on.' : ''} Keep the lid closed and never leave the laser running alone.`)}
        <div class="ncl-load-row">
          <button class="ncl-btn muted" type="button" data-act="save">${ICONS.save}Save .nc</button>
          <button class="ncl-btn" type="button" data-act="load" ${off ? 'disabled' : ''}>${ICONS.load}Load into ncSender</button>
        </div>
      </div>`;
  }
  function startSim() {
    const canvas = root.querySelector('[data-sim]');
    if (!canvas || !S.job) return;
    sim.attach(canvas, S.job, {
      layers: S.layers,
      onFrame: (t, total, span) => {
        const k = total ? t / total : 0;
        const bar = root.querySelector('[data-scrub]');
        if (!bar) return;
        bar.querySelector('i').style.width = `${k * 100}%`; bar.querySelector('b').style.left = `${k * 100}%`;
        root.querySelector('[data-clock]').textContent = `${clock(t)} / ${clock(total)}`;
        const ph = root.querySelector('[data-phase]');
        if (span) ph.innerHTML = `<span class="ncl-sw" style="background:${span.L.show}"></span>${span.L.mode === 'Fill' ? 'Engrave' : span.L.role === 'cut' ? 'Cut' : 'Score'} · ${esc(span.L.name)}`;
        root.querySelectorAll('[data-tl]').forEach((row) => {
          const sp = sim.spans[+row.dataset.tl];
          const p = sp ? Math.max(0, Math.min(1, (t - sp.t0) / Math.max(1e-9, sp.t1 - sp.t0))) : 0;
          row.querySelector('.ncl-bar i').style.width = `${p * 100}%`;
          row.classList.toggle('now', sp === span && t < total);
        });
        const play = root.querySelector('[data-act="play"]');
        if (play && play.dataset.state !== String(sim.playing)) { play.dataset.state = String(sim.playing); play.innerHTML = sim.playing ? ICONS.pause : ICONS.play; play.setAttribute('aria-label', sim.playing ? 'Pause' : 'Play'); }
      },
    });
  }

  // ---------- events ----------
  function go(k) {
    if (k < 1 || k > S.maxStep) return;
    S.step = k;
    if (k === 4) refreshJob();
    render();
  }
  const changed = () => { refreshJob(); render(); };
  const layerById = (id) => S.layers.find((L) => L.id === id);

  root.addEventListener('click', (e) => {
    const card = e.target.closest('[data-focus]');
    if (card && !e.target.closest('button, input') && S.focus !== card.dataset.focus) { S.focus = card.dataset.focus; render(); return; }
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.go) return go(+d.go);
    if (d.material) { S.material = d.material; N.applyMaterial(S.layers, mat()); return changed(); }
    if (d.mode) { const L = layerById(d.layer); L.mode = d.mode; S.focus = L.id; N.applyMaterial([L], mat()); return changed(); }
    if (d.passes) { const L = layerById(d.layer); L.passes = Math.max(1, Math.min(20, L.passes + +d.passes)); return changed(); }
    if (d.bidir) { const L = layerById(d.bidir); L.bidir = !L.bidir; return changed(); }
    if (d.origin) { S.place.origin = d.origin; if (d.origin === 'bed') keepOnBed(); return changed(); }
    if (d.anchor) { const b = S.job?.bounds; S.place.anchor = +d.anchor; if (S.place.origin === 'bed' && b) [S.place.bx, S.place.by] = workToBed(...N.anchorOf(b, S.place.anchor)); return changed(); }
    if (d.range) { S.m.maxS = +d.range; store.save('maxS', S.m.maxS); return changed(); }
    if (d.zoom) { if (d.zoom === 'in') zoomBy(1.6); else if (d.zoom === 'out') zoomBy(1 / 1.6); else zoomTo(d.zoom); return; }
    if (d.rate) { sim.rate = +d.rate; root.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('sel', x === t)); return; }
    switch (d.act) {
      case 'close': return close();
      case 'air': S.air = !S.air; return changed();
      case 'lock': S.place.lock = !S.place.lock; return render();
      case 'rotate': S.place.rot = (S.place.rot + 90) % 360; return changed();
      case 'mirror': S.place.mirror = !S.place.mirror; return changed();
      case 'center': return centerOnBed();
      case 'frame': return frame();
      case 'play': sim.toggle(); return;
      case 'load': return loadProgram(t);
      case 'save': return saveProgram(t);
    }
  });

  // Typed values arrive in the user's units
  const parse = (v) => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : null; };
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-file]')) return openFile(t.files[0]);
    const v = parse(t.value);
    if (t.dataset.k) {
      const L = layerById(t.dataset.layer);
      if (v === null) return render();
      if (t.dataset.k === 'speed') L.speed = Math.max(1, speedIn(v));
      if (t.dataset.k === 'power') L.power = Math.max(0, Math.min(100, v));
      if (t.dataset.k === 'interval') L.interval = Math.max(0.02, N.units.toMm(v, S.units));
      if (t.dataset.k === 'angle') L.angle = ((v % 180) + 180) % 180;
      if (t.dataset.k === 'overscan') L.overscan = Math.max(0, N.units.toMm(v, S.units));
      return changed();
    }
    if (t.dataset.size && v > 0) {
      const [aw, ah] = artSize(), mm = N.units.toMm(v, S.units);
      const rot = S.place.rot % 180 !== 0;
      const keyX = (t.dataset.size === 'w') !== rot;           // which art axis this edits
      const s = mm / (keyX ? aw : ah);
      if (S.place.lock) S.place.sx = S.place.sy = Math.sign(s) * Math.abs(s);
      else if (keyX) S.place.sx = s; else S.place.sy = s;
      return changed();
    }
    if (t.dataset.pos && v !== null) {
      const b = S.job.bounds;
      if (S.place.origin !== 'bed') { [S.place.bx, S.place.by] = workToBed(...N.anchorOf(b, S.place.anchor)); S.place.origin = 'bed'; }
      if (t.dataset.pos === 'x') S.place.bx = N.units.toMm(v, S.units); else S.place.by = N.units.toMm(v, S.units);
      return changed();
    }
  });

  function keepOnBed() {
    const b = S.job?.bounds;
    if (b) [S.place.bx, S.place.by] = workToBed(...N.anchorOf(b, S.place.anchor));
  }
  function centerOnBed() {
    const [W, H] = bedSize(), [w, h] = placedSize();
    const ax = (S.place.anchor % 3) / 2, ay = 1 - Math.floor(S.place.anchor / 3) / 2;
    S.place.origin = 'bed';
    S.place.bx = (W - w) / 2 + ax * w; S.place.by = (H - h) / 2 + ay * h;
    changed();
  }

  // Drag on the bed
  root.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('[data-drag]');
    if (g) return dragArt(e, g);
    const bedEl = e.target.closest('[data-bed]');
    if (bedEl && S.view.k > 1) return panBed(e, bedEl);
    const bar = e.target.closest('[data-scrub]');
    if (bar) return scrub(e, bar);
  });
  function dragArt(e, g) {
    const svgEl = g.ownerSVGElement;
    const pt = (ev) => { const p = svgEl.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(svgEl.getScreenCTM().inverse()); return [q.x, -q.y]; };
    const b = S.job.bounds;
    const start = pt(e), [ax0, ay0] = workToBed(...N.anchorOf(b, S.place.anchor));
    g.classList.add('drag');
    svgEl.setPointerCapture(e.pointerId);
    let raf = 0;
    const move = (ev) => {
      const p = pt(ev);
      S.place.origin = 'bed';
      const snap = S.view.k >= 4 ? 10 : 2; // 0.5 mm steps, 0.1 mm zoomed in close
      S.place.bx = Math.round((ax0 + p[0] - start[0]) * snap) / snap; S.place.by = Math.round((ay0 + p[1] - start[1]) * snap) / snap;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; refreshJob(); drawBed(); updatePlaceFields(); });
    };
    const up = () => { svgEl.removeEventListener('pointermove', move); svgEl.removeEventListener('pointerup', up); svgEl.removeEventListener('pointercancel', up); render(); };
    svgEl.addEventListener('pointermove', move);
    svgEl.addEventListener('pointerup', up);
    svgEl.addEventListener('pointercancel', up);
  }
  // Zoomed in, a drag off the artwork moves the view.
  function panBed(e, svgEl) {
    const pt = (ev) => { const p = svgEl.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(svgEl.getScreenCTM().inverse()); return [q.x, -q.y]; };
    const start = pt(e);
    svgEl.setPointerCapture(e.pointerId);
    const move = (ev) => { const p = pt(ev); S.view.cx -= p[0] - start[0]; S.view.cy -= p[1] - start[1]; setView(svgEl); };
    const up = () => { svgEl.removeEventListener('pointermove', move); svgEl.removeEventListener('pointerup', up); svgEl.removeEventListener('pointercancel', up); drawBed(); };
    svgEl.addEventListener('pointermove', move);
    svgEl.addEventListener('pointerup', up);
    svgEl.addEventListener('pointercancel', up);
  }
  // The wheel zooms the bed in on the point under the pointer.
  root.addEventListener('wheel', (e) => {
    const svgEl = e.target.closest('[data-bed]');
    if (!svgEl) return;
    e.preventDefault();
    const p = svgEl.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svgEl.getScreenCTM().inverse());
    if (S.view.k === 1) { S.view.cx = bedSize()[0] * 0.5 + Math.max(...bedSize()) * 0.015; S.view.cy = bedSize()[1] * 0.5 - Math.max(...bedSize()) * 0.033; }
    zoomBy(Math.exp(-(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.002), [q.x, -q.y]);
  }, { passive: false });
  function scrub(e, bar) {
    const at = (x) => { const r = bar.getBoundingClientRect(); if (r.width) sim.seek(((x - r.left) / r.width) * sim.total); };
    const was = sim.playing;
    sim.pause();
    at(e.clientX);
    const move = (ev) => at(ev.clientX);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (was && sim.t < sim.total) sim.play(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  root.addEventListener('dragover', (e) => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); z.classList.add('over'); } });
  root.addEventListener('dragleave', (e) => { const z = e.target.closest('[data-drop]'); if (z) z.classList.remove('over'); });
  root.addEventListener('drop', (e) => { const z = e.target.closest('[data-drop]'); if (!z) return; e.preventDefault(); openFile(e.dataTransfer.files[0]); });

  // ---------- machine actions ----------
  async function send(command) {
    const r = await api.post('/api/send-command', { command, meta: { sourceId: 'plugin', plugin: 'com.ncsender.nclaser' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false || j.error) throw new Error((j.error && j.error.message) || j.error || `ncSender said ${r.status}`);
  }
  async function frame() {
    await readMachine();
    if (!/idle/i.test(S.m.status)) return flash(`The machine is ${S.m.status || 'busy'}. Frame when it is idle.`);
    const b = S.job.bounds;
    const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
    const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [b.x0, b.y0]];
    const beam = S.m.laserMode ? Math.max(1, Math.round(S.m.maxS * 0.01)) : 0;
    const back = S.place.origin === 'laser' && S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : null;
    S.framing = true; render(); watchMachine(true);
    try {
      await send('G90 G21');
      await send(`G0 X${f3(corners[0][0])} Y${f3(corners[0][1])}`);
      if (beam) await send(`M4 S${beam}`);
      for (const c of corners.slice(1)) await send(`G1 X${f3(c[0])} Y${f3(c[1])} F3000`);
      await send('M5 S0');
      if (back) await send(`G0 X${f3(back[0])} Y${f3(back[1])}`);
    } catch (e) {
      await send('M5 S0').catch(() => {});
      flash(`Framing stopped: ${e.message}`);
    }
    S.framing = false; render();
  }

  function flash(text) {
    S.toast = text; render();
    setTimeout(() => { if (S.toast === text) { S.toast = ''; render(); } }, 3200);
  }
  const programName = () => (S.file?.name || 'artwork').replace(/\.[^.]+$/, '') + '.nc';
  function program() {
    refreshJob();
    return N.gcode(S.job, { name: S.file?.name, maxS: S.m.maxS, air: S.air });
  }
  async function loadProgram(btn) {
    btn.disabled = true;
    try {
      if (S.place.origin === 'laser') { await readMachine(); refreshJob(); }
      const res = await api.post('/api/gcode-files/load-temp', { filename: programName(), content: program() });
      if (!res.ok) throw new Error(`ncSender said ${res.status}`);
      close();
    } catch (e) {
      btn.disabled = false;
      flash(`Couldn’t load the program: ${e.message}`);
    }
  }
  async function saveProgram(btn) {
    btn.disabled = true;
    try {
      const path = await freePath(programName());
      const res = await api.post('/api/gcode-files/file/save', { path, content: program() });
      if (!res.ok) throw new Error(`save failed (${res.status})`);
      flash(`Saved to File Manager: ${path}`);
    } catch (e) {
      flash(`Couldn’t save: ${e.message}`);
    }
    btn.disabled = false;
  }
  async function freePath(name) {
    const stem = name.replace(/\.nc$/, '');
    const taken = new Set();
    const walk = (list) => { for (const e of list || []) { if (e.type === 'folder') walk(e.children); else taken.add(e.path); } };
    walk((await api.get('/api/gcode-files'))?.tree);
    for (let i = 1; i < 1000; i++) { const path = `ncLaser/${i < 2 ? name : `${stem} (${i}).nc`}`; if (!taken.has(path)) return path; }
    throw new Error('too many saved copies');
  }
  function close() {
    sim.stop(); watchMachine(false);
    window.postMessage({ type: 'close-plugin-dialog' }, '*');
  }

  render();
  window.__nclaser = { S, sim, program };
}
