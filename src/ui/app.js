// The ncLaser wizard: Artwork, Layers, Place, Preview & Load.
import * as N from '../core/index.js';
import { readSvg } from './svg.js';
import { loadPdfjs } from './pdfjs.js';
import { Sim } from './sim.js';
import { howFigure, HOW_TEXT } from './howfig.js';
import { pickHint, hintCells, HINT_SECONDS } from './pickhint.js';
import * as store from './store.js';
import { wireUnitFields, wireSteppers, parseUnitValue, unitValueProblem } from 'ncsender-unit-input';

const STEPS = ['Artwork', 'Layers', 'Place', 'Preview & Load'];
const VECTOR = /\.(dxf|svg|pdf|ai|burn)$/i;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (sec) => { const s = Math.max(0, Math.round(sec)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const svg = (body, size = 18, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
const ICONS = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  enlarge: svg('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', 16),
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
  grid: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', 18),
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
    art: null, info: null, layers: [], material: 'ply3', air: false, focus: null,
    place: { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 6, origin: 'laser', bx: 20, by: 20, lock: true },
    m: { connected: false, status: '', mpos: null, wpos: null, wco: [0, 0], laserMode: null, maxS: 1000, travel: null, rapid: 5000 },
    units: 'mm', job: null, gcode: '', toast: '', framing: false,
    // The material test (view 'test'): settings per operation, and the cell picked
    view: 'wizard', presets: [], own: {},
    t: { op: 'engrave', material: '', cell: 10, gap: 2, interval: 0.1, labels: true, origin: 'laser', pick: null, save: null,
      ops: { ...JSON.parse(JSON.stringify(N.TEST_DEFAULTS)), offset: { power: 10, speed: 1000, size: 6 } }, confirm: null },
  };
  const sim = new Sim();
  const n = (v, d) => N.units.num(v, S.units, d);
  const U = () => S.units;
  const speedOut = (mmMin) => (S.units === 'in' ? Math.round((mmMin / 25.4) * 10) / 10 : Math.round(mmMin));
  const speedIn = (v) => (S.units === 'in' ? v * 25.4 : v);
  const speedUnit = () => (S.units === 'in' ? 'in/min' : 'mm/min');
  // A value as field text: the user's units, no thousands separator (the
  // unit-input parser refuses 1,200 as ambiguous)
  const plain = (mm, d = S.units === 'in' ? 3 : 1) => { const x = S.units === 'in' ? mm / 25.4 : mm; return String(Math.round(x * 10 ** d) / 10 ** d); };
  const imperial = () => S.units === 'in';
  // A number field with - + buttons (wireSteppers). kind: 'length' or 'feed'
  // (typed units read: 1/4", 6mm, 100ipm), or none for plain numbers.
  // lim: { step, min, max } in the units shown.
  const numField = (label, unit, attrs, value, kind, lim = {}) => `<div class="ncl-field"><label>${label}${unit ? ` <span class="ncl-u">${unit}</span>` : ''}</label><input class="ncl-input" type="text" inputmode="decimal" autocomplete="off" ${attrs} value="${value}"${kind ? ` data-unit="${kind}"` : ''}${lim.step ? ` data-step="${lim.step}"` : ''}${lim.min != null ? ` data-min="${lim.min}"` : ''}${lim.max != null ? ` data-max="${lim.max}"` : ''}${lim.integer ? ' data-integer' : ''} aria-label="${label}"></div>`;
  const lenStep = (mm, inch) => (S.units === 'in' ? inch : mm);

  // ---------- machine ----------
  const triple = (s) => { const v = String(s || '').split(',').map(Number); return v.length >= 2 && v.every(Number.isFinite) ? v : null; };
  async function readMachine() {
    const st = await api.get('/api/server-state').catch(() => null);
    const ms = st?.machineState || {};
    S.m.raw = ms;
    S.m.connected = !!ms.connected;
    S.m.status = String(ms.status || '');
    S.m.mpos = triple(ms.MPos); S.m.wpos = triple(ms.WPos);
    const wco = triple(ms.WCO);
    if (wco) S.m.wco = wco;
    else if (S.m.mpos && S.m.wpos) S.m.wco = [S.m.mpos[0] - S.m.wpos[0], S.m.mpos[1] - S.m.wpos[1]];
  }

  // The machine's spindles and laser mode, ncSender's Laser Mode switch (Pro)
  // the Tool Library's lasers, and ncLaser's saved presets and focus height.
  async function readLaser() {
    const [settings, fw, own, tools] = await Promise.all([
      api.get('/api/settings').catch(() => null),
      api.get('/api/firmware').catch(() => null),
      api.get('/api/plugins/com.ncsender.nclaser/settings').catch(() => null),
      api.get('/api/tools').catch(() => null),
    ]);
    // A failed read keeps what was read before (the units, the laser choice,
    // the spindles); without any firmware read, loading is refused.
    if (settings) { S.ncs = settings; S.units = N.units.unitsFrom(S.ncs.unitsPreference); }
    S.fwOk = !!fw;
    if (fw || !S.machine) S.machine = N.laser.analyzeMachine(fw);
    S.m.laserMode = S.machine.laserMode;
    S.m.travel = S.machine.travel;
    S.m.rapid = S.machine.rapid; S.m.maxFeed = S.machine.maxFeed;
    S.m.motion = { maxRate: S.machine.maxRate || null, accel: S.machine.accel || null };
    if (own && typeof own === 'object') { S.own = own; S.presets = N.laser.readPresets(own.presets); S.ownRead = true; }
    // Which lasers there are: the Tool Library's
    if (tools) S.lasers = N.laser.resolveLasers(tools);
    if (!S.lasers.some((l) => l.id === S.laserId)) S.laserId = S.lasers[0]?.id ?? null;
    S.m.maxS = range().sMax;
  }

  (async () => {
    await readLaser();
    await readMachine();
    render();
    const lastTest = await store.load('test');
    // Inch users start from round inch values: speeds to 5 in/min, 0.4 in cells
    if (S.units === 'in') {
      for (const k of N.TEST_OPS) if (!lastTest?.ops?.[k]) for (const f of ['sFrom', 'sTo']) S.t.ops[k][f] = Math.max(5, Math.round(S.t.ops[k][f] / 25.4 / 5) * 5) * 25.4;
      if (!lastTest?.ops?.focus) Object.assign(S.t.ops.focus, { zStep: 0.02 * 25.4, length: 1.5 * 25.4, speed: 60 * 25.4 });
      if (!lastTest?.ops) Object.assign(S.t, { cell: 0.4 * 25.4, gap: 0.08 * 25.4, interval: 0.004 * 25.4 });
    }
    if (lastTest?.ops) {
      for (const k of Object.keys(S.t.ops)) if (lastTest.ops[k]) Object.assign(S.t.ops[k], lastTest.ops[k]);
      for (const k of ['op', 'material', 'cell', 'cellH', 'gap', 'interval', 'labels', 'origin']) if (lastTest[k] != null) S.t[k] = lastTest[k];
    }
    // Back on Calibrate if it was open when ncLaser closed (its op from 'test')
    const resume = await store.load('resume');
    const back = resume?.view === 'test' && S.view === 'wizard';
    if (back) S.view = 'test';
    // the last test loaded into ncSender (its fingerprint): reopened on the
    // same grid, the steps move on to "tap"
    S.t.burned = (await store.load('testSig')) || null;
    if (S.view === 'test') { buildTest(); render(); }
    if (back) recheck();
    // the Preview & Load playback speed last picked (1x, 10x, 50x)
    const simRate = await store.load('simRate');
    if ([1, 10, 50].includes(simRate)) { sim.rate = simRate; if (S.step === 4 && S.view === 'wizard') render(); }
    const startFrom = await store.load('startFrom');
    if (startFrom?.origin) Object.assign(S.place, { origin: startFrom.origin, anchor: Number.isFinite(startFrom.anchor) ? startFrom.anchor : S.place.anchor });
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
      const moved = JSON.stringify([S.m.mpos, S.m.wco]) !== before;
      if (moved && S.view === 'test') redrawTest();
      else if (S.step === 3 && moved) { refreshJob(); drawBed(); updatePlaceFields(); }
    }, S.framing ? 150 : 700);
  }

  // ---------- files ----------
  async function openFile(file, last = null) {
    if (!file && !last) return;
    const name = last ? last.name : file.name;
    if (!VECTOR.test(name)) { S.error = /\.(png|jpe?g|bmp|gif|webp)$/i.test(name) ? 'Photos and other images are not supported yet. Open a DXF, SVG, PDF, AI or BurnCraft (.burn) file.' : 'Open a DXF, SVG, PDF, AI or BurnCraft (.burn) file.'; render(); return; }
    S.loading = `Reading ${name}…`; S.error = ''; S.step = 1; S.maxStep = 1;
    render();
    try {
      const bytes = last ? last.bytes : await file.arrayBuffer();
      const ext = name.split('.').pop().toLowerCase();
      let r;
      if (ext === 'dxf') r = N.readDxf(new TextDecoder().decode(bytes));
      else if (ext === 'burn') r = await N.readBurn(new Uint8Array(bytes.slice(0)));
      else if (ext === 'svg') r = readSvg(new TextDecoder().decode(bytes));
      else r = await N.readPdf(new Uint8Array(bytes.slice(0)), await loadPdfjs(host));
      // stray nodes and zero-length lines: left out, and said so
      const sp = N.dropSpecks(r.shapes);
      if (sp.dropped) r.skipped = { ...(r.skipped || {}), speck: sp.dropped };
      const joined = N.joinPaths(sp.shapes);
      if (!joined.shapes.length) throw new Error('No lines or shapes were found in this file. Text must be converted to curves (outlines) first.');
      S.art = joined.shapes;
      S.info = { units: r.units, skipped: r.skipped || {}, joined: joined.joined, pages: r.pages || 1, size: bytes.byteLength, ext };
      S.file = { name, bytes: bytes.slice(0) };
      S.layers = N.buildLayers(S.art);
      // BurnCraft: its layers' names (on the shapes) and what each does; its
      // speeds and powers only with Speeds from BurnCraft on
      S.fileLayers = r.layers || null;
      if (S.fileLayers) for (const L of S.layers) {
        const fl = fileLayer(L);
        if (!fl) continue;
        L.mode = fl.mode === 'Fill' && !L.closed ? 'Line' : fl.mode;
        // an engrave layer of open lines can't be filled: scored instead
        if (fl.mode !== 'Fill') L.role = fl.role; else if (L.mode === 'Line') L.role = 'score';
        if (fl.tabs) L.tabs = { ...fl.tabs };
        // burned in BurnCraft's order (its layer priority), as set there
        L.burn = fl.order;
      }
      if (last?.layers) for (const L of S.layers) { const o = last.layers.find((x) => x.color === L.color); if (o) Object.assign(L, pick(o)); }
      else {
        // inch users: line spacing and overscan in round inches
        if (S.units === 'in') for (const L of S.layers) { L.interval = 0.004 * 25.4; L.overscan = 0.1 * 25.4; }
        applyMat(S.layers);
        // a layer named with tabs (cut tabs) leaves them
        for (const L of S.layers) if (N.TAB_WORD.test(L.name) && L.mode === 'Line' && L.closed && !L.tabs) { L.role = 'cut'; L.tabs = { on: true, count: 4, width: 2 }; }
        for (const L of S.layers) if (L.tabs?.on && !Number.isFinite(L.tabs.power)) L.tabs.power = tabPowerFor(L);
      }
      if (last) {
        S.material = last.material || S.material; S.air = last.air ?? S.air; Object.assign(S.place, last.place || {});
        if (last.laserId && S.lasers?.some((l) => l.id === last.laserId)) { S.laserId = last.laserId; S.m.maxS = range().sMax; }
      }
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
  const pick = (o) => ({ ...(o.role ? { role: o.role } : {}), ...(o.tabs ? { tabs: { ...o.tabs } } : {}), matId: o.matId || null, mode: o.mode, speed: o.speed, power: o.power, passes: o.passes, interval: o.interval, angle: o.angle, bidir: o.bidir, overscan: o.overscan, overscanAuto: o.overscanAuto });
  // Built-in materials, then the presets saved from Calibrate for the picked laser
  const laserIds = () => (S.lasers || []).map((l) => l.id);
  const ownMaterials = () => N.laser.presetMaterials(S.presets, S.laserId, 'nl:', laserIds());
  const materials = () => N.MATERIALS.concat(ownMaterials());
  const mat = () => materials().find((x) => x.id === S.material) || N.MATERIALS[0];
  // a power in %: one decimal (0.5% on a strong laser), min..100
  const pct = (v, min = 0.1) => Math.max(min, Math.min(100, Math.round(v * 10) / 10));
  // A layer's own preset (L.matId), else the Material card's
  const layerMat = (L) => (L.matId && materials().find((x) => x.id === L.matId)) || mat();
  // A layer's settings: its own preset; else the file's (BurnCraft, with
  // Speeds from BurnCraft on); else the Material card's
  const fileFeedsOn = () => S.own?.fileFeeds === true;
  const fileLayer = (L) => S.fileLayers?.find((f) => f.color === L.color) || null;
  function applyFile(L, fl) {
    for (const k of ['speed', 'power', 'passes', 'interval', 'angle']) if (Number.isFinite(fl[k]) && fl[k] > (k === 'angle' ? -1 : 0)) L[k] = fl[k];
    if (typeof fl.bidir === 'boolean') L.bidir = fl.bidir;
  }
  const applyMat = (layers) => { for (const L of layers) { const fl = !L.matId && fileFeedsOn() && fileLayer(L); if (fl) applyFile(L, fl); else N.applyMaterial([L], layerMat(L)); } };
  // A material's name as Calibrate saves it: a preset's own name, a starting
  // point's with its thickness ("Plywood 3 mm", not "Slate engrave")
  const materialName = (m) => (m.preset || !/\d/.test(m.sub || '') ? m.name : `${m.name} ${m.sub}`);
  // The laser burning the job (the Tool Library's), on the firmware's laser spindle
  const profile = () => S.lasers?.find((l) => l.id === S.laserId) || null;
  // The laser's name beside presets and the focus only when there is a choice
  const whichLaser = () => (S.lasers?.length > 1 && profile() ? ` · ${esc(profile().name)}` : '');
  const spindle = () => N.laser.spindleFor(profile(), S.machine);
  const range = () => N.laser.powerRange(profile(), spindle());
  const sAt = (pct) => N.laser.sFor(pct, range());
  // Air assist: one of ncSender's I/O switches (the visualizer's), or M8/M7;
  // the choice is remembered per laser in ncLaser's settings
  const airChoices = () => N.air.airChoices(S.ncs);
  const airPick = () => N.air.airChoice(airChoices(), S.own?.airOutput?.[laserKey()]);
  const airOut = () => { const c = airPick(); return c ? { on: c.on, off: c.off } : ''; };
  const airName = () => airPick()?.name || '';
  const airSub = () => {
    const c = airPick();
    if (!c) return 'No output to switch';
    return `${esc(c.name)}${c.name.includes(c.on) ? '' : ` (${esc(c.on)})`} on while the job runs${c.off === 'M9' ? '; M9 at the end stops M7 and M8' : ''}`;
  };
  async function saveAirOutput(id) {
    try {
      await writeOwn((fresh) => ({ ...fresh, airOutput: { ...(fresh.airOutput || {}), [laserKey()]: id } }));
      if (S.view === 'test') render(); else changed();
    } catch (e) { flash(`Couldn’t save the air output: ${e.message}`); }
  }
  // The focus height the focus ladder found (ncLaser's settings, per laser)
  // is used while its switch is on
  const laserKey = () => S.laserId || 'laser';
  // Frame power (%), per laser in ncLaser's settings: 0 frames with the beam off
  const FRAME_MAX = 10;
  const framePct = () => { const v = S.own?.framePower?.[laserKey()]; return Number.isFinite(v) ? v : 1; };
  const frameBeamNote = () => (S.m.laserMode === false || framePct() <= 0 ? 'with the beam off' : `with the beam at ${framePct()}%`);
  // Cut focus (mm, per laser): cuts burn this far from the focus height (or
  // Z0); negative is lower, the focal point into the material
  const cutOff = () => { const v = S.own?.cutFocus?.[laserKey()]; return Number.isFinite(v) ? v : 0; };
  const baseZ = () => focusZ() ?? 0;
  const ownFocus = () => {
    const f = S.own?.focus || {}, z = f[laserKey()];
    if (Number.isFinite(z)) return z;
    const stray = Object.keys(f).filter((k) => !laserIds().includes(k) && Number.isFinite(f[k]));
    return stray.length === 1 ? f[stray[0]] : null;
  };
  // Programs go to it only while its switch is on (the laser card)
  const focusOn = () => ownFocus() != null && S.own?.focusOff?.[laserKey()] !== true;
  const focusZ = () => (focusOn() ? ownFocus() : null);
  // The material test is focused like the laser itself, not like the Layers step's material
  const testFocusZ = () => {
    if (S.t.op === 'focus') return null; // the ladder starts at Z0 and only goes up
    return focusOn() ? ownFocus() : null;
  };
  // Where a test burns, for Calibrate's start line: the focus height, and
  // the cut cells at it plus the cut focus
  function testHeights(op) {
    const cuts = (op === 'cut' || op === 'through') && cutOff() !== 0, u = U();
    if (focusOn()) return cuts
      ? `With Z0 at the stock top, the cells burn at Z ${zLabel(ownFocus() + cutOff())} ${u} (focus Z ${zLabel(ownFocus())} ${u} with the cut focus ${zLabel(cutOff())} ${u}), the labels at focus Z ${zLabel(ownFocus())} ${u}; it goes there before burning.`
      : `With Z0 at the stock top, it goes to focus Z ${zLabel(ownFocus())} ${u} before burning.`;
    return cuts
      ? `Focus the laser on the scrap at Z0 first: the cells burn at Z ${zLabel(cutOff())} ${u} (the cut focus), the labels at Z0.`
      : 'Focus the laser on the scrap first.';
  }
  // Why the program must not run now (the spindle selected, no laser), or ''.
  function laserBlock() {
    const m = S.machine;
    if (!m || !m.spindles.length) return '';
    const sp = spindle();
    if (!sp) return 'This controller has no spindle that can run a laser (a PWM spindle without "Disable laser mode capability").';
    if (!sp.laserCapable) return `Spindle ${sp.num}${sp.type && sp.type !== 'unknown' ? ` (${sp.type})` : ''} can’t run a laser.`;
    if (m.spindles.length < 2) return '';
    const sel = N.laser.laserSelected(m, S.ncs, S.m.raw);
    if (sel === false) return `The spindle is selected, not the laser: M4 would start the spindle. Turn on Laser Mode in ncSender${spindle().num ? ` (it selects spindle ${spindle().num})` : ''}, then load the program.`;
    return '';
  }
  const laserUnknown = () => S.machine?.spindles.length > 1 && N.laser.laserSelected(S.machine, S.ncs, S.m.raw) === null;

  let saveTimer = 0;
  function remember() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      store.save('last', { name: S.file?.name, bytes: S.file?.bytes, layers: S.layers.map((L) => ({ color: L.color, ...pick(L) })), material: S.material, air: S.air, place: S.place, laserId: S.laserId });
      // Start from and the anchor, for the next artwork too (Work zero, say)
      store.save('startFrom', { origin: S.place.origin, anchor: S.place.anchor });
    }, 400);
  }

  // ---------- placement ----------
  // Bed frame: X/Y from the bed's front-left corner. Machines homed to the
  // back-right run in negative machine coordinates.
  const bedMin = () => {
    const t = S.m.travel || [400, 300], p = S.m.mpos || [0, 0], h = S.machine?.homing;
    // grblHAL says which side of zero each axis runs ($22 "Set machine
    // origin to 0" and $23); else a machine at or below 0 runs negative
    // (Grbl's default, home at 0)
    const neg = (i) => (h ? h[i] < 0 : p[i] <= 0 && !!S.m.mpos);
    return [neg(0) ? -t[0] : 0, neg(1) ? -t[1] : 0];
  };
  const workToBed = (x, y) => { const b = bedMin(); return [x + S.m.wco[0] - b[0], y + S.m.wco[1] - b[1]]; };
  const bedToWork = (x, y) => { const b = bedMin(); return [x + b[0] - S.m.wco[0], y + b[1] - S.m.wco[1]]; };
  // Where the anchor lands, in work coordinates
  function anchorWork() {
    const p = S.place;
    if (p.origin === 'zero') return [0, 0];
    if (p.origin === 'laser' && S.m.wpos) return [S.m.wpos[0], S.m.wpos[1]];
    if (p.origin === 'laser') return [0, 0];
    // the point the crosshair shows: the laser's spot less the crosshair's offset
    if (p.origin === 'cross' && S.m.wpos && crossOff()) return N.offset.pointUnderCrosshair(S.m.wpos, crossOff());
    if (p.origin === 'cross') return S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : [0, 0];
    return bedToWork(p.bx, p.by);
  }
  const placement = () => { const [ax, ay] = anchorWork(); return { ...S.place, ax, ay }; };

  function refreshJob() {
    if (!S.art) { S.job = null; return; }
    for (const L of S.layers) autoOverscan(L);
    S.job = N.plan(S.art, S.layers, placement(), { rapid: S.m.rapid, maxFeed: S.m.maxFeed });
    S.gcode = '';
    remember();
  }
  // A fill's overscan, unless typed: long enough for the head to reach the
  // layer's speed at its angle, from the machine's acceleration ($120/$121)
  function autoOverscan(L) {
    if (L.mode !== 'Fill' || L.overscanAuto === false) return;
    const d = N.motion.autoOverscan(S.m.motion, S.m.maxFeed > 0 ? Math.min(L.speed, S.m.maxFeed) : L.speed, L.angle || 0);
    if (d != null) L.overscan = d;
  }
  const artSize = () => { const b = N.bounds(S.art); return [b.w, b.h]; };
  // Size on the bed (after rotation)
  function placedSize() {
    const [w, h] = artSize(), sw = w * S.place.sx, sh = h * S.place.sy;
    return S.place.rot % 180 ? [sh, sw] : [sw, sh];
  }

  // ---------- rendering ----------
  // Typed units (1/4", 6mm, 100ipm, 8mm*2) become plain numbers on Enter or
  // leaving a field; the - + buttons are wired again after every render.
  let steppers = null, saveSteppers = null;
  wireUnitFields(root, { imperial });
  function render() {
    if (!root.isConnected) return;
    const keep = root.querySelector('[data-keep-scroll]');
    const top = keep ? keep.scrollTop : 0;
    // The field being typed in or stepped keeps the focus through the redraw
    const act = document.activeElement;
    const refocus = act && root.contains(act) && act.matches('input[data-k], input[data-size], input[data-pos], input[data-t], input[data-save]')
      ? ['data-layer', 'data-k', 'data-size', 'data-pos', 'data-t', 'data-save'].filter((a) => act.hasAttribute(a)).map((a) => `[${a}="${act.getAttribute(a)}"]`).join('') : '';
    steppers?.unwire(); steppers = null; saveSteppers?.unwire(); saveSteppers = null;
    const step = S.step, testing = S.view === 'test';
    const title = testing ? 'Calibrate the laser' : [S.art ? 'Your artwork' : 'Open your artwork', 'Choose what each colour does', 'Place it on the material', 'Watch it burn, then load it'][step - 1];
    const ledeW = [
      'A DXF, SVG, PDF, AI or BurnCraft (.burn) file drawn to size. Each colour becomes a layer you can cut, score or engrave.',
      'Pick the material, then fine-tune speed, power and passes per layer.',
      'Size it, move it and frame it so you know it fits before the beam fires.',
      'A run of the job in the order the laser will do it, with the time it will take.',
    ][step - 1];
    // Calibrate: one line on what the page is for, then what this test does
    const lede = !testing ? ledeW : S.t.op === 'offset' ? 'Measure where the laser sits from the spindle, so X0 Y0 set with the spindle is the same spot for the laser, and where the crosshair points from the beam.'
      : S.t.op === 'through' ? 'Cut at one power, speed up the side and passes across, then save the first cell that cut through as a cut preset.'
      : S.t.op === 'focus' ? 'Burn the same line at a row of heights, then tap the thinnest: that height is the laser’s focus.'
      : 'Burn a test on scrap, then keep what works: power and speed as material presets, and the focus height. This grid runs power across and speed up.';
    const lm = S.m.laserMode, r = range(), who = profile()?.name || (spindle()?.num ? `Spindle ${spindle().num}` : 'Laser');
    const pill = !S.m.connected ? '<span class="ncl-dot"></span>Not connected'
      : laserBlock() ? `<span class="ncl-dot bad"></span>${spindle()?.laserCapable ? 'Laser off: spindle selected' : 'No laser spindle'}`
      : lm === false ? '<span class="ncl-dot bad"></span>Laser mode off ($32=0)'
      : `<span class="ncl-dot ok"></span>${esc(who)} · S${r.sMin}–${r.sMax}`;
    root.innerHTML = `
      <nav class="ncl-rail" aria-label="Steps">
        <div class="ncl-rail-head"><div class="ncl-eyebrow">Plugin</div><div class="ncl-rail-title">ncLaser<span class="ncl-beta">Beta</span></div><div class="ncl-rail-sub">Artwork to laser G-code</div></div>
        <div class="ncl-steps">${STEPS.map((name, i) => {
          const k = i + 1, cls = testing ? (k < S.maxStep || (k === 1 && S.art) ? 'done' : '') : k === step ? 'on' : k < step ? 'done' : '';
          return `<button class="ncl-step ${cls}" type="button" data-go="${k}" ${k <= S.maxStep ? '' : 'disabled'}><span class="ncl-num">${cls === 'done' ? ICONS.check : k}</span><span class="ncl-lbl">${esc(name)}</span></button>`;
        }).join('')}
        </div>
        <button class="ncl-tool ${testing ? 'on' : ''}" type="button" data-act="test" aria-label="Calibrate: power, speed and focus">${ICONS.grid}<span class="ncl-lbl"><b>Calibrate</b><small>Power, speed, focus</small></span></button>
        <button class="ncl-close" type="button" data-act="close">${ICONS.close}<span class="ncl-lbl">Close</span></button>
      </nav>
      <section class="ncl-main">
        <div class="ncl-top">
          <div><h1>${esc(title)}</h1><p class="ncl-lede">${esc(lede)}</p></div>
          <div class="ncl-conn">${pill}</div>
        </div>
        <div class="ncl-body" data-keep-scroll>${testing ? stepTest() : [stepArt, stepLayers, stepPlace, stepPreview][step - 1]()}</div>
        <div class="ncl-foot">${testing ? testFooter() : footer()}</div>
      </section>
      ${S.toast ? `<div class="ncl-toast" role="status">${esc(S.toast)}</div>` : ''}`;
    steppers = wireSteppers(root, { selector: 'input.ncl-input[data-step]', imperial });
    const k = root.querySelector('[data-keep-scroll]');
    if (k) k.scrollTop = top;
    const again = refocus && root.querySelector(`input${refocus}`);
    if (again) { again.focus({ preventScroll: true }); again.setSelectionRange?.(again.value.length, again.value.length); }
    if (testing) {
      drawTest(); addEnlargeButtons(); watchMachine(true); sim.stop();
      // a command waiting for Send is in view
      root.querySelector('.ncl-confirm')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (step === 1 && S.art) drawArt(root.querySelector('[data-art]'), { animate: !S.drawn });
    if (step === 1 && S.art) S.drawn = true;
    if (step === 2) drawArt(root.querySelector('[data-art]'), { focus: S.focus, material: true });
    if (step === 3) drawBed();
    watchMachine(step === 3);
    if (step === 4) startSim(); else sim.stop();
    addEnlargeButtons();
    fitLayerMenus();
  }

  function footer() {
    const back = `<button class="ncl-back" type="button" data-go="${S.step - 1}" ${S.step > 1 ? '' : 'style="visibility:hidden"'}>Back</button>`;
    const notes = footNote();
    const next = S.step < 4 ? `<button class="ncl-next" type="button" data-go="${S.step + 1}" ${S.art && !S.loading ? '' : 'disabled'}>Next: ${esc(STEPS[S.step])} ${ICONS.next}</button>`
      : `${saveSwitch()}<button class="ncl-next" type="button" data-act="load" ${loadBlocked() ? 'disabled' : ''}>${ICONS.load} Load into ncSender</button>`;
    return `${back}<span class="ncl-foot-note">${esc(notes)}</span>${next}`;
  }
  function footNote() {
    return [
      S.art ? `${S.art.length} shape${S.art.length === 1 ? '' : 's'} on ${S.layers.length} layer${S.layers.length === 1 ? '' : 's'}` : '',
      S.art ? `${mat().name} ${mat().sub} · ${S.layers.filter((L) => L.mode !== 'Off').length} of ${S.layers.length} layers on` : '',
      S.art ? (() => { const [w, h] = placedSize(); const b = S.job?.bounds; return `${n(w)} × ${n(h)} ${U()}${b ? ` at X ${n(b.x0)} Y ${n(b.y0)}` : ''}`; })() : '',
      S.job ? `${clock(S.job.stats.seconds)} · ${S.job.stats.moves.toLocaleString()} moves` : '',
    ][S.step - 1];
  }

  const hint = (kind, icon, text) => `<div class="ncl-hint ${kind}">${icon}<span>${text}</span></div>`;

  // ---------- step 1 ----------
  function stepArt() {
    const input = '<input type="file" data-file accept=".dxf,.svg,.pdf,.ai,.burn" hidden>';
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
    const skippedText = skipped.map(([k, v]) => `${v} ${k === 'text' ? `text item${v > 1 ? 's' : ''}` : k === 'image' ? `image${v > 1 ? 's' : ''}` : k === 'speck' ? `speck${v > 1 ? 's' : ''} under 0.05 mm (stray nodes or zero-length lines)` : k}`).join(', ');
    const kind = { dxf: 'DXF', svg: 'SVG', pdf: 'PDF', ai: 'AI', burn: 'BURN' }[i.ext];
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
          ${skipped.length ? hint('', ICONS.info, `Left out: ${esc(skippedText)}.${i.skipped.text ? (i.ext === 'burn' ? ' In BurnCraft, convert text to paths and save again.' : ' Convert text to curves (outlines) before exporting.') : ''}`) : ''}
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

  // The dark bed behind the previews, as RGB (the theme's surface colours;
  // a dark grey when they can't be read)
  function bedRgb() {
    try {
      const cs = getComputedStyle(root);
      const a = N.color.parse(cs.getPropertyValue('--color-surface')), b = N.color.parse(cs.getPropertyValue('--color-surface-muted'));
      if (a && b) return N.color.over(a, 0.6, b);
      if (a || b) return a || b;
    } catch { /* not in a page */ }
    return [30, 36, 46];
  }
  // The Artwork step's view: a radial gradient, lightest in the middle
  // (.ncl-view: the muted surface 70% with #6f8aa8); colours must read there
  function viewRgb() {
    try {
      const m = N.color.parse(getComputedStyle(root).getPropertyValue('--color-surface-muted'));
      if (m) return N.color.over(m, 0.7, [0x6f, 0x8a, 0xa8]);
    } catch { /* not in a page */ }
    return N.color.over([30, 36, 46], 0.7, [0x6f, 0x8a, 0xa8]);
  }
  // Each layer's colour as drawn on a background: darkened on light material,
  // lightened on the dark bed, to WCAG 4.5:1 (AA asks 3:1 for graphics: the
  // rest is margin for a theme a little off what's read here)
  const LINE_CONTRAST = 4.5;
  const shown = (L, bg) => N.color.readableOn(L.show, bg, LINE_CONTRAST);

  // Artwork preview in an <svg>, Y up, burn order on top
  function drawArt(el, { animate = false, focus = null, material = false } = {}) {
    if (!el || !S.art) return;
    const b = N.bounds(S.art), pad = Math.max(b.w, b.h) * 0.08 || 1;
    el.setAttribute('viewBox', `${b.x0 - pad} ${-b.y1 - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`);
    const sw = Math.max(b.w, b.h) / 400;
    const byColor = new Map(S.layers.map((L) => [L.color, L]));
    // On the Layers step the artwork sits on the picked material's colour
    const swatch = N.color.parse(mat()?.swatch) || N.color.parse('#d9c3a0'), bed = bedRgb();
    const bg = material ? N.color.over(swatch, 0.7, bed) : viewRgb();
    // a halo under each line, the opposite of the line's shift: light under
    // darkened lines on material, dark under lightened ones on the bed
    const halo = N.color.luminance(bg) > 0.18 ? 'rgba(255, 255, 255, .45)' : 'var(--ncl-casing)';
    let html = material ? `<rect x="${b.x0 - pad / 3}" y="${-b.y1 - pad / 3}" width="${b.w + pad / 1.5}" height="${b.h + pad / 1.5}" rx="${pad / 4}" fill="${N.color.hex(bg)}"/>` : '';
    let i = 0, hits = '';
    const order = [...S.layers].sort((a, c) => N.ROLE_ORDER[a.mode === 'Fill' ? 'fill' : a.role] - N.ROLE_ORDER[c.mode === 'Fill' ? 'fill' : c.role]);
    for (const L of order) {
      // Layers step, one layer picked: only that layer (the view keeps its size)
      if (material && focus && focus !== L.id) continue;
      const dim = focus && focus !== L.id, col = shown(L, bg);
      const shapes = S.art.filter((s) => s.color === L.color);
      if (L.mode === 'Fill') {
        const d = shapes.filter((s) => s.closed).map((s) => 'M' + s.pts.map((p) => `${p[0].toFixed(3)} ${(-p[1]).toFixed(3)}`).join('L') + 'Z').join('');
        // as strong as it can be with the outline still at 3:1 over it
        const fa = N.color.fillAlpha(col, bg, 3);
        if (d) html += `<path d="${d}" fill="${col}" fill-opacity="${dim ? Math.round(fa * 50) / 100 : fa}" fill-rule="evenodd" stroke="none" class="${animate ? 'ncl-fillin' : ''}" style="animation-delay:${1.2}s"/>`;
      }
      for (const s of shapes) {
        const pts = s.pts.map((p) => `${p[0].toFixed(3)},${(-p[1]).toFixed(3)}`).join(' ');
        const delay = animate ? `style="animation-delay:${Math.min(1.5, i++ * 0.04).toFixed(2)}s"` : '';
        // Lines keep their full colour (contrast); the other layers are drawn
        // thinner, not faded, and an Off layer dashed. Widths in screen pixels:
        // a laser's real kerf (~0.1 mm) would be a hairline.
        const op = 1, dash = L.mode === 'Off' ? `stroke-dasharray="${sw * 4} ${sw * 4}"` : '';
        const w = L.mode === 'Off' ? 1.2 : dim ? (material ? 1.4 : 1.1) : material ? 2.6 : 1.8, cls = animate ? 'pathLength="1" class="ncl-draw"' : '';
        const px = 'vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"';
        html += `<polyline points="${pts}" fill="none" stroke="${halo}" stroke-width="${w * 2.2}" ${px} ${cls} ${delay} opacity="${op}" ${dash}/>`;
        html += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${w}" ${px} ${cls} ${delay} opacity="${op}" ${dash}/>`;
        // Layers step: a wide, invisible target over each line picks its layer
        if (material) hits += `<polyline points="${pts}" fill="none" stroke="transparent" stroke-width="14" ${px} pointer-events="stroke" data-pick="${L.id}" style="cursor:pointer"><title>${esc(L.name)}</title></polyline>`;
      }
      if (material && L.mode === 'Fill') {
        const d = shapes.filter((s) => s.closed).map((s) => 'M' + s.pts.map((p) => `${p[0].toFixed(3)} ${(-p[1]).toFixed(3)}`).join('L') + 'Z').join('');
        if (d) hits = `<path d="${d}" fill="transparent" fill-rule="evenodd" pointer-events="fill" data-pick="${L.id}" style="cursor:pointer"><title>${esc(L.name)}</title></path>` + hits;
      }
    }
    el.innerHTML = html + hits;
    // The draw-in animation is a dash slid into view; with non-scaling
    // strokes Chromium can measure that dash in screen pixels, not the line's
    // pathLength, leaving long lines dashed. Once it's done (or 3 s on, if it
    // never ends), each line goes back to a plain stroke.
    if (animate) {
      const plain = (p) => { p.classList.remove('ncl-draw'); p.removeAttribute('pathLength'); p.style.strokeDasharray = 'none'; p.style.strokeDashoffset = '0'; };
      el.addEventListener('animationend', (e) => { if (e.target.classList?.contains('ncl-draw')) plain(e.target); });
      setTimeout(() => el.querySelectorAll('.ncl-draw').forEach(plain), 3200);
    }
    void byColor;
  }

  // ---------- step 2 ----------
  function stepLayers() {
    for (const L of S.layers) autoOverscan(L);
    const order = N.burnOrder(S.layers).concat(S.layers.filter((L) => L.mode === 'Off'));
    const focusL = S.layers.find((L) => L.id === S.focus);
    return `
      <div class="ncl-col ncl-grow">
        <div class="ncl-card">
          <div class="ncl-row"><div><div class="ncl-label">Material</div><div class="ncl-row-sub">Sets speed, power and passes for the layers that follow it</div></div>
            <button class="ncl-btn muted ncl-btn-sm" type="button" data-act="test" data-from="material">${ICONS.grid}<span>Calibrate</span></button></div>
          ${ownMaterials().length ? `<div class="ncl-row-sub">Your presets${whichLaser()}, from Calibrate</div>${materialButtons(ownMaterials(), 'fit')}
            <div class="ncl-row-sub">Starting points</div>` : '<div class="ncl-row-sub">Starting points only: Calibrate finds the settings for your laser.</div>'}
          ${materialButtons(N.MATERIALS)}
          ${S.fileLayers ? `<div class="ncl-row"><div><div class="ncl-row-title">Speeds from BurnCraft</div><div class="ncl-row-sub">${fileFeedsOn() ? 'Speed, power, passes and line spacing as saved in the .burn file, for the layers that follow the card' : 'Off: the material above sets them. On: as saved in the .burn file'}</div></div>
            <button class="ncl-toggle" type="button" role="switch" aria-checked="${fileFeedsOn()}" aria-label="Speeds from BurnCraft" data-act="filefeeds"></button></div>` : ''}
        </div>
        <div class="ncl-layers">${order.map(layerCard).join('')}</div>
      </div>
      <div class="ncl-col ncl-side ncl-picture">
        <div class="ncl-card ncl-viewcard">
          <div class="ncl-view"><svg data-art></svg>
            <div class="ncl-ov tl"><span class="ncl-tag">${focusL ? `<span class="ncl-sw" style="background:${focusL.show}"></span>${esc(focusL.name)} · ${focusL.mode === 'Line' ? (focusL.role === 'cut' ? 'Cut' : 'Score') : focusL.mode === 'Fill' ? 'Engrave' : focusL.mode}<button class="ncl-tag-btn" type="button" data-act="alllayers">Show all</button>` : 'All layers · tap a line or a layer to pick it out'}</span></div></div>
          <div class="ncl-order"><span class="ncl-label">Burn order</span>${N.burnOrder(S.layers).map((L, i) => `${i ? '<span aria-hidden="true">→</span>' : ''}<span class="ncl-chip"><span class="ncl-sw" style="background:${L.show}"></span>${esc(L.name)}</span>`).join('')}</div>
        </div>
        ${laserCard()}
      </div>`;
  }
  function materialButtons(list, cls = '') {
    return `<div class="ncl-presets ${cls}">${list.map((m) => `<button type="button" class="ncl-preset ${m.id === S.material ? 'sel' : ''}" data-material="${esc(m.id)}"><span class="ncl-mat" style="background:${m.swatch || 'var(--ncl-material)'}"></span><span>${esc(m.name)}<small>${esc(m.sub)}</small></span></button>`).join('')}</div>`;
  }
  // The laser (a picker when the Tool Library has more than one), its power range and
  // focus, and air assist on its output
  function laserCard() {
    const p = profile(), sp = spindle(), r = range(), lasers = S.lasers || [];
    const fz = focusZ();
    const what = [sp ? `Spindle ${sp.num}${sp.type && sp.type !== 'unknown' ? ` (${esc(sp.type)})` : ''}` : '', `S${r.sMin}–${r.sMax}`, fz != null ? `focus Z ${n(fz)}${focusOn() ? ' (focus ladder)' : ''}` : ''].filter(Boolean).join(' · ');
    return `<div class="ncl-card">
      <div class="ncl-row"><div><div class="ncl-row-title">${esc(p?.name || 'Laser')}</div><div class="ncl-row-sub">${what}</div></div></div>
      ${lasers.length > 1 ? `<div class="ncl-seg">${lasers.map((l) => `<button type="button" class="${l.id === S.laserId ? 'sel' : ''}" data-laser="${esc(l.id)}">${esc(l.name)}</button>`).join('')}</div>` : ''}
      <div class="ncl-row"><div><div class="ncl-row-title">Air assist</div><div class="ncl-row-sub">${S.air ? airSub() : 'Off'}</div></div>
        <button class="ncl-toggle" type="button" role="switch" aria-checked="${S.air}" aria-label="Air assist" data-act="air"></button></div>
      ${S.air && airChoices().length > 1 ? `<div class="ncl-seg ncl-air-seg" role="group" aria-label="Air assist output">${airChoices().map((c) => `<button type="button" class="${c.id === airPick()?.id ? 'sel' : ''}" data-airout="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>` : ''}
      <div class="ncl-duo">
        ${numField('Cut focus', U(), 'data-own="cutFocus" title="Cuts burn this far from the engraving height; negative is lower, the focus into the material"', plain(cutOff(), S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.5, 0.02), min: lenStep(-20, -0.8), max: lenStep(10, 0.4) })}
        ${numField('Frame power', '%', 'data-own="framePower" title="The beam while framing; 0 frames with it off"', framePct(), null, { step: 0.5, min: 0, max: FRAME_MAX })}
      </div>
      ${cutOff() ? `<div class="ncl-row-sub">Cuts burn at Z ${zLabel(baseZ() + cutOff())} ${U()}, ${zLabel(Math.abs(cutOff()))} ${U()} ${cutOff() < 0 ? 'lower' : 'higher'} than engraving and scoring (Z ${zLabel(baseZ())} ${U()})${focusZ() == null && cutOff() < 0 ? '. <span class="ncl-warn-text">Below Z0: set Z0 with the laser in focus on the stock, not touching it.</span>' : ''}</div>` : ''}
      ${ownFocus() != null ? `<div class="ncl-row"><div><div class="ncl-row-title">Go to focus Z ${zLabel(ownFocus())} ${U()} first</div><div class="ncl-row-sub">From the focus ladder; beam off, measured from Z0${cutOff() ? `. Cuts at Z ${zLabel(ownFocus() + cutOff())} ${U()}` : ''}</div></div>
        <button class="ncl-toggle" type="button" role="switch" aria-checked="${focusOn()}" aria-label="Go to the focus height first" data-act="focuson"></button></div>` : ''}
    </div>`;
  }
  // Overscan: worked out from the machine (auto) until typed; Auto brings it back
  const autoKnown = () => !!S.m.motion?.accel;
  const overscanTail = (L) => !autoKnown() ? '' : L.overscanAuto === false
    ? ` <button class="ncl-auto" type="button" data-autoos="${L.id}" title="Long enough to reach the speed, from the machine’s acceleration">Auto</button>`
    : ' <span class="ncl-u ncl-os-auto">· auto</span>';
  function overscanField(L, at) {
    return numField('Overscan', U(), at('overscan'), plain(L.overscan, S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.5, 0.05), min: 0 }).replace('</label>', `${overscanTail(L)}</label>`);
  }
  const overTop = (L) => S.m.maxFeed > 0 && L.mode !== 'Off' && L.speed > S.m.maxFeed;
  // A layer's settings menu: the Material card's (it follows that card), or
  // a preset or starting point of its own, kept when the card changes
  function layerMatMenu(L) {
    const own = ownMaterials(), cur = L.matId && materials().some((m) => m.id === L.matId) ? L.matId : '';
    const opt = (m) => `<option value="${esc(m.id)}"${m.id === cur ? ' selected' : ''}>${esc(materialName(m))}${m.preset ? ' (preset)' : ''}</option>`;
    return `<select class="ncl-lmat${cur ? ' own' : ''}" data-lmat="${L.id}" aria-label="${esc(L.name)} settings" title="Where this layer's speed, power and passes come from">
      <option value=""${cur ? '' : ' selected'}>Material: ${esc(materialName(mat()))}</option>
      ${own.length ? `<optgroup label="Your presets">${own.map(opt).join('')}</optgroup>` : ''}
      <optgroup label="Starting points">${N.MATERIALS.map(opt).join('')}</optgroup>
    </select>`;
  }
  // Tabs on a cut layer: the tab power that scores like the material's score
  // setting would, at this layer's (slower) cut speed
  function tabPowerFor(L) {
    const sc = layerMat(L).score;
    if (!sc || !(sc[0] > 0)) return 5;
    return Math.max(1, Math.min(L.power || 100, Math.round((sc[1] * (L.speed || sc[0])) / sc[0] * 10) / 10));
  }
  // A layer changed from its preset (or starting point): save the change to
  // that preset, for this layer's operation; a starting point becomes a
  // preset of your own with its name
  const layerOp = (L) => (L.mode === 'Fill' ? 'engrave' : L.role === 'cut' ? 'cut' : 'score');
  function layerChanged(L) {
    if (L.mode === 'Off') return false;
    const m = layerMat(L), v = m[L.mode === 'Fill' ? 'fill' : L.role === 'cut' ? 'cut' : 'score'];
    if (!v) return true;
    const near = (a, b) => Math.abs((+a || 0) - (+b || 0)) < 1e-6;
    return !near(v[0], L.speed) || !near(v[1], L.power) || !near(v[2], L.passes) || (L.mode === 'Fill' && m.interval > 0 && !near(m.interval, L.interval));
  }
  function layerSaveLine(L) {
    if (fileFeedsOn() && !L.matId && fileLayer(L)) return '';
    if (!layerChanged(L)) return '';
    const m = layerMat(L), name = m.preset ? m.name : materialName(m);
    return `<div class="ncl-layer-save"><span class="ncl-row-sub">${m[L.mode === 'Fill' ? 'fill' : L.role === 'cut' ? 'cut' : 'score'] ? `Changed from ${esc(name)}` : `${esc(name)} has no ${layerOp(L)} setting yet`}</span>
      <button class="ncl-btn muted ncl-btn-sm" type="button" data-savelayer="${L.id}">${m.preset ? `Save to ${esc(name)}` : `Save as preset: ${esc(name)}`}</button></div>`;
  }
  async function saveLayerPreset(L, btn) {
    const m = layerMat(L), name = m.preset ? m.name : materialName(m), op = layerOp(L);
    if (btn) btn.disabled = true;
    try {
      const old = (S.presets || []).find((q) => q.op === op && (q.laserId || null) === (profile()?.id || null) && q.material.toLowerCase() === name.toLowerCase());
      const preset = N.makePreset({ material: name, op, power: L.power, speed: L.speed, passes: L.passes, interval: L.interval, focusZ: old?.focusZ ?? null, laser: profile(), range: range() });
      await writePresets((saved) => N.addPreset(saved, preset));
      // a starting point saved: the layer now follows your preset of that name
      if (!m.preset) L.matId = 'nl:' + name.toLowerCase();
      flash(`Saved: ${name}, ${op} at ${preset.power}% and ${speedOut(preset.feed)} ${speedUnit()}${preset.passes > 1 ? `, ${preset.passes} passes` : ''}.`);
      changed();
    } catch (e) {
      if (btn) btn.disabled = false;
      flash(`Couldn’t save the preset: ${e.message}`);
    }
  }
  function tabsCard(L, at) {
    const tb = L.tabs || {};
    return `<div class="ncl-extra" title="Short stretches of the outer outlines that hold the part in the sheet: beam off on the first passes, scored at Tab power on the last. Holes still cut through">
      <div class="ncl-field"><label>Leave tabs</label><div class="ncl-toggle-row"><button class="ncl-toggle" type="button" role="switch" aria-checked="${!!tb.on}" aria-label="Leave tabs" data-tabs="${L.id}"></button></div></div>
      ${tb.on ? `${numField('Tabs', '', at('tabCount'), tb.count, null, { step: 1, min: 1, max: 12, integer: true })}
        ${numField('Tab width', U(), at('tabWidth'), plain(tb.width, S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.5, 0.02), min: lenStep(0.2, 0.01), max: lenStep(20, 0.8) })}
        ${numField('Tab power', '%', at('tabPower'), tb.power, null, { step: 1, min: 0, max: 100 })}` : ''}
    </div>`;
  }
  function layerCard(L) {
    // Line burns as a score or a cut: the file's guess (a layer named cut,
    // a red one) picked first, changed here
    const lineRole = L.role === 'cut' ? 'cut' : 'score';
    // shown as Engrave (as Calibrate and the presets say); the mode stays 'Fill'
    const modes = [...(L.closed ? [['Engrave', 'Fill']] : []), ['Score', 'Line', 'score'], ['Cut', 'Line', 'cut'], ['Off', 'Off']];
    const role = L.mode === 'Fill' ? 'engrave the area' : L.mode === 'Off' ? 'skipped' : L.role === 'cut' ? 'cut through, inside shapes first' : 'follow the lines';
    const at = (key) => `data-layer="${L.id}" data-k="${key}"`;
    const fill = L.mode === 'Fill' ? `
      <div class="ncl-extra">
        ${numField('Line spacing', U(), at('interval'), plain(L.interval, S.units === 'in' ? 4 : 2), 'length', { step: lenStep(0.01, 0.001), min: lenStep(0.02, 0.001) })}
        ${numField('Angle', '°', at('angle'), L.angle, null, { step: 15, min: 0, max: 180 })}
        ${overscanField(L, at)}
        <div class="ncl-field"><label>Both directions</label><div class="ncl-toggle-row"><button class="ncl-toggle" type="button" role="switch" aria-checked="${L.bidir}" aria-label="Both directions" data-bidir="${L.id}"></button></div></div>
      </div>` : '';
    return `
      <div class="ncl-layer ${S.focus === L.id ? 'focus' : ''} ${L.mode === 'Off' ? 'off' : ''}" style="--lc:${L.show}" data-focus="${L.id}">
        <div class="ncl-layer-head">
          <div class="ncl-layer-sw">${L.mode === 'Fill' ? ICONS.fill : L.mode === 'Off' ? ICONS.off : ICONS.line}</div>
          <div class="ncl-layer-title" title="${esc(L.name)}: ${esc(describe(L))} · ${esc(role)}"><div class="ncl-layer-name">${esc(L.name)}</div><div class="ncl-row-sub">${describe(L)} · ${role}</div></div>
          ${L.mode === 'Off' ? '' : layerMatMenu(L)}
          <div class="ncl-seg">${modes.map(([t, m, r]) => `<button type="button" class="${m === L.mode && (!r || r === lineRole) ? 'sel' : ''}" data-mode="${m}"${r ? ` data-role="${r}"` : ''} data-layer="${L.id}">${t}</button>`).join('')}</div>
        </div>
        ${L.mode === 'Off' ? '' : `
        <div class="ncl-layer-fields">
          ${numField('Speed', speedUnit(), at('speed'), speedOut(L.speed), 'feed', { step: S.units === 'in' ? 5 : 100, min: S.units === 'in' ? 1 : 10 })}
          ${numField('Power', '%', at('power'), L.power, null, { step: 1, min: 0, max: 100 })}
          ${numField('Passes', '', at('passes'), L.passes, null, { step: 1, min: 1, max: 20, integer: true })}
          <div class="ncl-field" data-powerbar="${L.id}"><label>${L.power}% = S${sAt(L.power)}</label><div class="ncl-power-wrap"><div class="ncl-power"><i style="width:${L.power}%"></i></div><input class="ncl-power-range" type="range" min="0" max="100" step="any" value="${L.power}" data-powerrange="${L.id}" aria-label="${esc(L.name)} power, %"></div></div>
        </div>${L.mode === 'Line' && L.role === 'cut' && L.closed ? tabsCard(L, at) : ''}<div data-saveline="${L.id}">${layerSaveLine(L)}</div>${overTop(L) ? `<div class="ncl-row-sub ncl-note-warn">Faster than the machine’s top speed: it runs at ${speedOut(S.m.maxFeed)} ${speedUnit()} ($110/$111).</div>` : ''}${fill}`}
      </div>`;
  }

  // ---------- step 3 ----------
  function stepPlace() {
    // a Crosshair start needs the crosshair measured for this laser
    if (S.place.origin === 'cross' && !crossOff()) { S.place.origin = 'laser'; refreshJob(); }
    const p = S.place, [w, h] = placedSize();
    const laserOk = !!S.m.wpos;
    const b = S.job?.bounds;
    const anchorTxt = N.ANCHORS[p.anchor];
    const where = p.origin === 'cross' ? (laserOk && crossOff() ? `sits where the crosshair points (X ${n(anchorWork()[0])} Y ${n(anchorWork()[1])})` : 'sits where the crosshair points, once ncSender is connected')
      : p.origin === 'laser' ? (laserOk ? `sits on the laser's current spot (X ${n(S.m.wpos[0])} Y ${n(S.m.wpos[1])})` : 'sits on the laser, once ncSender is connected')
      : p.origin === 'zero' ? 'sits on work zero (X0 Y0)' : 'sits at X and Y below, measured from the bed’s front-left corner';
    const [bx, by] = p.origin === 'bed' ? [p.bx, p.by] : (b ? workToBed(...N.anchorOf(b, p.anchor)) : [0, 0]);
    return `
      <div class="ncl-col ncl-side">
        <div class="ncl-card">
          <div class="ncl-label">Start from</div>
          <div class="ncl-seg">${[['laser', 'Laser position'], ...(crossOff() ? [['cross', 'Crosshair']] : []), ['zero', 'Work zero'], ['bed', 'Bed corner']].map(([k, t]) => `<button type="button" class="${p.origin === k ? 'sel' : ''}" data-origin="${k}">${t}</button>`).join('')}</div>
          <div class="ncl-place-row">
            <div class="ncl-anchor">${N.ANCHORS.map((a, i) => `<button type="button" class="${i === p.anchor ? 'sel' : ''}" data-anchor="${i}" aria-label="${a}"></button>`).join('')}</div>
            <div class="ncl-row-sub" style="line-height:1.5">The <b>${anchorTxt}</b> of the artwork ${where}.${p.origin === 'cross' && selectedNow() !== true ? ' <span class="ncl-warn-text">Turn on Laser Mode first: with the spindle selected the head sits by the offset elsewhere, so the crosshair isn’t where the laser will burn.</span>' : ''}</div>
          </div>
        </div>
        <div class="ncl-card">
          <div class="ncl-label">Size and position</div>
          <div class="ncl-wh">
            ${numField('Width', U(), 'data-size="w"', plain(w), 'length', { step: lenStep(1, 0.1), min: lenStep(1, 0.1) })}
            <button class="ncl-lock ${p.lock ? 'on' : ''}" type="button" data-act="lock" aria-label="${p.lock ? 'Proportions locked' : 'Proportions free'}" title="Keep proportions">${p.lock ? ICONS.lock : ICONS.unlock}</button>
            ${numField('Height', U(), 'data-size="h"', plain(h), 'length', { step: lenStep(1, 0.1), min: lenStep(1, 0.1) })}
          </div>
          <div class="ncl-wh">
            ${numField('X', U(), 'data-pos="x"', plain(bx), 'length', { step: lenStep(1, 0.1) })}
            ${numField('Y', U(), 'data-pos="y"', plain(by), 'length', { step: lenStep(1, 0.1) })}
          </div>
          <div class="ncl-tools">
            <button class="ncl-icon-btn" type="button" data-act="rotate" title="Rotate 90°" aria-label="Rotate 90 degrees">${ICONS.rotate}</button>
            <button class="ncl-icon-btn ${p.mirror ? 'on' : ''}" type="button" data-act="mirror" title="Mirror" aria-label="Mirror">${ICONS.mirror}</button>
            <button class="ncl-icon-btn" type="button" data-act="center" title="Center on the bed" aria-label="Center on the bed">${ICONS.center}</button>
            <span class="ncl-row-sub" style="align-self:center">X and Y: the ${anchorTxt} point, from the bed corner</span>
          </div>
        </div>
        <div class="ncl-card ncl-wide">
          <div><div class="ncl-row-title">Frame the job</div><div class="ncl-row-sub">Moves the head around the outline ${frameBeamNote()} (Frame power, in the laser card)${frameZ() != null ? `, at focus Z ${zLabel(frameZ())} ${U()}` : ''}, so you can check it fits the material.</div></div>
          <button class="ncl-btn ${S.framing ? 'run' : ''}" type="button" data-act="frame"${frameFires() ? ` data-hold title="Hold for a second: framing fires the laser at ${framePct()}%"` : ''} ${S.m.connected && !S.framing ? '' : 'disabled'}>${ICONS.frame}<span>${S.framing ? 'Framing…' : frameFires() ? 'Hold to frame' : 'Frame'}</span></button>
          ${!S.m.connected ? '<div class="ncl-row-sub">Connect to the machine to frame.</div>' : ''}
        </div>
      </div>
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-viewcard"><div class="ncl-view">
          <svg data-bed></svg>
          <div class="ncl-ov tl"><span class="ncl-tag">Drag the artwork to move it</span></div>
          <div class="ncl-ov tr"><span class="ncl-tag ncl-mono">Bed ${n(bedSize()[0], 0)} × ${n(bedSize()[1], 0)} ${U()}</span></div>
        </div></div>
      </div>`;
  }
  const bedSize = () => S.m.travel || [400, 300];
  function updatePlaceFields() {
    const b = S.job?.bounds;
    if (!b) return;
    const [bx, by] = S.place.origin === 'bed' ? [S.place.bx, S.place.by] : workToBed(...N.anchorOf(b, S.place.anchor));
    const fx = root.querySelector('[data-pos="x"]'), fy = root.querySelector('[data-pos="y"]');
    if (fx && document.activeElement !== fx) fx.value = plain(bx);
    if (fy && document.activeElement !== fy) fy.value = plain(by);
    const [w, h] = placedSize();
    const fw = root.querySelector('[data-size="w"]'), fh = root.querySelector('[data-size="h"]');
    if (fw && document.activeElement !== fw) fw.value = plain(w);
    if (fh && document.activeElement !== fh) fh.value = plain(h);
    steppers?.refresh();
    const note = root.querySelector('.ncl-foot-note');
    if (note) note.textContent = footNote();
  }

  // Bed view in bed coordinates (front-left corner = 0,0), SVG y flipped
  function drawBed() {
    const el = root.querySelector('[data-bed]');
    if (!el || !S.job) return;
    const [W, H] = bedSize();
    const pad = Math.max(W, H) * 0.06;
    el.setAttribute('viewBox', `${-pad} ${-H - pad * 0.5} ${W + pad * 1.5} ${H + pad * 1.6}`);
    const fy = (y) => -y;
    const grid = W > 600 ? 100 : 50;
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
      const col = shown(L, bedRgb());
      art += `<polyline points="${pts}" fill="none" stroke="var(--ncl-casing)" stroke-width="3.4" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>`
        + `<polyline points="${pts}" fill="${L.mode === 'Fill' && s.closed ? col : 'none'}" fill-opacity="${N.color.fillAlpha(col, bedRgb(), 3)}" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>`;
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

  const loadBlocked = () => !!laserBlock() || !S.job || offBed(S.job.bounds) || offBed(S.job.reach);
  // Whether a box in work coordinates leaves the bed (unknown bed: no)
  function offBed(b) {
    if (!S.m.travel || !b || !S.m.mpos) return false;
    const [x0, y0] = workToBed(b.x0, b.y0), [W, H] = bedSize();
    return x0 < -1e-6 || y0 < -1e-6 || x0 + b.w > W + 1e-6 || y0 + b.h > H + 1e-6;
  }

  // ---------- calibrate (material, cut-through and focus tests) ----------
  const testOp = () => S.t.ops[S.t.op];
  const speedLabel = (mm) => String(Math.round(S.units === 'in' ? mm / 25.4 : mm));
  const isFocus = () => S.t.op === 'focus';
  const ladderZs = () => { const o = S.t.ops.focus; return Array.from({ length: o.lines }, (_, i) => Math.round(((o.zFrom || 0) + i * o.zStep) * 1000) / 1000); };
  // A ladder from Z0 climbs from where the head is (relative moves); one from
  // another Lowest Z (a focus known to be near -7, say) goes to its heights
  const ladderAbs = () => !!S.t.ops.focus.zFrom;
  // the engrave test's cell height (cell width until typed: square cells)
  const cellH = () => (S.t.cellH > 0 ? S.t.cellH : S.t.cell);
  const zLabel = (mm) => String(Math.round((S.units === 'in' ? mm / 25.4 : mm) * 1000) / 1000);
  const testTitle = () => { const o = testOp(); return isFocus() ? `focus ladder, Z${zLabel(ladderZs()[0])} up to Z${zLabel(ladderZs().at(-1))} ${U()}, ${o.lines} lines` : isThrough() ? `cut-through test, ${o.power}%, passes ${Math.min(o.passFrom, o.passTo)} to ${Math.max(o.passFrom, o.passTo)} x ${o.rows} speeds${S.t.material ? `, ${S.t.material}` : ''}`
      : `material test, ${S.t.op}, ${o.cols} powers x ${o.rows} speeds${S.t.material ? `, ${S.t.material}` : ''}`; };
  const isThrough = () => S.t.op === 'through';
  // Engrave and Score start at the fastest the machine gets to, and go down
  // by half each row: the first good cell is the fastest setting that works.
  // An engrave cell's lines get to the top speed both axes allow (with its
  // overscan); a scored or cut cell's
  // sides start and end stopped, so they top out at what the side's length
  // allows. null when the machine's limits aren't known.
  const AUTO_OPS = ['engrave', 'score'];
  function autoTop() {
    if (!AUTO_OPS.includes(S.t.op)) return null;
    const v = S.t.op === 'engrave' ? S.m.maxFeed : N.motion.reachable(S.m.motion, S.t.cell);
    if (!(v > 0)) return null;
    const step = S.units === 'in' ? 25.4 * 10 : 100;
    return Math.max(step, Math.floor(v / step) * step);
  }
  const autoSpeeds = () => AUTO_OPS.includes(S.t.op) && testOp().autoSpeed !== false && autoTop() != null;
  function testGrid() {
    const o = testOp();
    if (autoSpeeds()) {
      const sStep = S.units === 'in' ? 25.4 : 10, top = autoTop();
      o.sTo = top; o.sFrom = Math.max(sStep, Math.round(top / 2 ** (Math.max(2, o.rows) - 1) / sStep) * sStep);
    }
    // whole percents, or tenths when the columns are closer than 1% apart
    const pLo = Math.min(o.pFrom, o.pTo), pHi = Math.max(o.pFrom, o.pTo), pStep = o.cols > 1 && (pHi - pLo) / (o.cols - 1) < 1 ? 0.1 : 1;
    // never a 0% column (a Refine next to the lowest power): at least one step
    const powers = isThrough() ? [o.power] : [...new Set(N.spread(pLo, pHi, o.cols, pStep).map((v) => Math.max(v, pStep)))];
    const lo = Math.min(o.passFrom, o.passTo), hi = Math.max(o.passFrom, o.passTo);
    const passesList = isThrough() ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : null;
    const sStep = S.units === 'in' ? 25.4 : 10;
    // never a speed of 0, and no column or row repeated (1-3% over 10 columns)
    const uniq = (v) => [...new Set(v)];
    // speeds in equal ratios, never past the machine's top speed
    const top = S.m.maxFeed > 0 ? S.m.maxFeed : Infinity;
    const sHi = Math.min(Math.max(o.sFrom, o.sTo), top), sLo = Math.min(Math.min(o.sFrom, o.sTo), sHi);
    const speeds = uniq(N.spreadRatio(sLo, sHi, o.rows, sStep).map((v) => Math.max(sStep, Math.min(v, Math.floor(top / sStep) * sStep))));
    const mid = (v) => v[Math.floor((v.length - 1) / 2)];
    // Labels are scored: in a cut test at the lowest power, no more than 20%, and the fastest speed
    const cut = S.t.op === 'cut' || isThrough();
    return { powers, speeds, passesList, capped: Math.max(o.sFrom, o.sTo) > top, labelPower: cut ? Math.min(20, powers[0]) : mid(powers), labelSpeed: cut ? speeds[speeds.length - 1] : mid(speeds) };
  }
  // The test as artwork, layers and a planned job, its front-left corner on
  // the laser's spot or work zero
  function buildTest() {
    if (isFocus()) return buildLadder();
    if (isOffset()) return buildMark();
    const o = testOp(), g = testGrid();
    const built = N.materialTest({ op: S.t.op, ...g, cell: S.t.cell, cellH: S.t.op === 'engrave' ? cellH() : null, gap: S.t.gap, interval: S.t.interval, passes: o.passes, speedText: speedLabel,
      overscanFor: (v) => N.motion.autoOverscan(S.m.motion, v, 0) ?? Math.min(2, S.t.cell / 4) });
    // the preview always shows the labels; Burn labels off leaves them out of the program
    const art = S.t.labels ? built.art : built.art.filter((s) => s.layer !== 'Labels'), layers = S.t.labels ? built.layers : built.layers.filter((L) => L.id !== 'TL');
    const at = S.t.origin === 'laser' && S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : [0, 0];
    S.tbuilt = { ...built, ...g };
    S.tjob = N.plan(art, layers, { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 6, ax: at[0], ay: at[1] }, { rapid: S.m.rapid, maxFeed: S.m.maxFeed });
    return S.tjob;
  }
  function buildLadder() {
    const o = S.t.ops.focus;
    const built = N.focusLadder({ zs: ladderZs(), length: o.length, spacing: o.spacing || 3, power: o.power, speed: o.speed, zText: zLabel, absolute: ladderAbs() });
    const at = S.t.origin === 'laser' && S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : [0, 0];
    S.tbuilt = { ...built, powers: [o.power], speeds: [o.speed] };
    S.tjob = N.plan(S.t.labels ? built.art : built.art.filter((s) => !s.label), built.layers, { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 6, ax: at[0], ay: at[1] }, { rapid: S.m.rapid });
    return S.tjob;
  }
  // The ladder's first line burns where the head is: it must be at Z0
  const atZ0 = () => S.m.wpos && S.m.wpos.length > 2 && Math.abs(S.m.wpos[2]) < 0.02;
  const testChanged = () => { buildTest(); rememberTest(); render(); };
  function testField(t, v) {
    const k = t.dataset.t, o = testOp();
    const len = (x) => N.units.toMm(x, S.units);
    if (k === 'pFrom' || k === 'pTo') o[k] = pct(v);
    if (k === 'cols' || k === 'rows') o[k] = Math.max(2, Math.min(10, Math.round(v)));
    if (k === 'sFrom' || k === 'sTo') {
      const wasAuto = autoSpeeds();
      o[k] = Math.max(1, speedIn(v)); o.autoSpeed = false;
      // the line under the speeds changes: draw the page again
      if (wasAuto) { S.t.pick = null; S.t.save = null; return testChanged(); }
    }
    if (k === 'passes') { o.passes = Math.max(1, Math.min(20, Math.round(v))); if (S.t.save) { S.t.save.passes = o.passes; rememberTest(); return redrawTest(true); } }
    if (k === 'cell') S.t.cell = Math.max(3, Math.min(50, len(v)));
    if (k === 'cellH') S.t.cellH = Math.max(1, Math.min(50, len(v)));
    if (k === 'gap') S.t.gap = Math.max(N.minGap(S.t.op), Math.min(20, len(v)));
    if (k === 'interval') S.t.interval = Math.max(0.02, len(v));
    if (k === 'mPower' || k === 'mSpeed') {
      const mo = S.t.ops.offset;
      if (k === 'mPower') mo.power = pct(v);
      else mo.speed = Math.max(1, speedIn(v));
      t.value = k === 'mPower' ? mo.power : speedOut(mo.speed);
      rememberTest();
      return;
    }
    if (k === 'tPower') o.power = pct(v);
    if (k === 'passFrom' || k === 'passTo') {
      o[k] = Math.max(1, Math.min(20, Math.round(v)));
      // at most 8 columns
      if (Math.abs(o.passTo - o.passFrom) > 7) {
        if (k === 'passFrom') o.passTo = o.passFrom + 7 * Math.sign(o.passTo - o.passFrom || 1); else o.passFrom = o.passTo - 7 * Math.sign(o.passTo - o.passFrom || 1);
        flash(`At most 8 columns: Passes ${k === 'passFrom' ? 'to' : 'from'} set to ${k === 'passFrom' ? o.passTo : o.passFrom}.`);
      }
      const other = root.querySelector(`input[data-t="${k === 'passFrom' ? 'passTo' : 'passFrom'}"]`);
      if (other) other.value = k === 'passFrom' ? o.passTo : o.passFrom;
    }
    if (isFocus()) {
      const f = S.t.ops.focus;
      if (k === 'fPower') f.power = pct(v);
      if (k === 'fSpeed') f.speed = Math.max(1, speedIn(v));
      if (k === 'lines') f.lines = Math.max(2, Math.min(15, Math.round(v)));
      if (k === 'zStep') f.zStep = Math.max(0.05, Math.min(5, len(v)));
      if (k === 'zFrom') f.zFrom = Math.max(-100, Math.min(100, Math.round(len(v) * 1000) / 1000));
      if (k === 'length') f.length = Math.max(5, Math.min(200, len(v)));
      if (k === 'fSpacing') f.spacing = Math.max(1, Math.min(20, len(v)));
      t.value = { fPower: () => f.power, fSpeed: () => speedOut(f.speed), lines: () => f.lines, zStep: () => plain(f.zStep, S.units === 'in' ? 3 : 2), zFrom: () => plain(f.zFrom || 0, S.units === 'in' ? 3 : 2), length: () => plain(f.length), fSpacing: () => plain(f.spacing || 3, S.units === 'in' ? 3 : 2) }[k]?.() ?? t.value;
      if (['lines', 'zStep', 'zFrom'].includes(k)) { const hi = root.querySelector('[data-highest]'), ht = root.querySelector('[data-heights]'), zs = root.querySelector('[data-zstatus]');
        if (hi) hi.textContent = `Z ${zLabel(ladderZs().at(-1))} ${U()}`; if (ht) ht.textContent = heightsText(); if (zs) zs.textContent = zStatus(); }
      if (k === 'zFrom') { S.t.pick = null; S.t.save = null; rememberTest(); buildTest(); return render(); }
      if (['lines', 'zStep', 'zFrom'].includes(k) && S.t.pick) { S.t.pick = null; S.t.save = null; rememberTest(); return redrawTest(true); }
      rememberTest();
      return redrawTest(false);
    }
    t.value = { tPower: () => o.power, passFrom: () => o.passFrom, passTo: () => o.passTo, pFrom: () => o.pFrom, pTo: () => o.pTo, cols: () => o.cols, rows: () => o.rows, passes: () => o.passes,
      sFrom: () => speedOut(o.sFrom), sTo: () => speedOut(o.sTo), cell: () => plain(S.t.cell), cellH: () => plain(cellH()), gap: () => plain(Math.max(N.minGap(S.t.op), S.t.gap)),
      interval: () => plain(S.t.interval, S.units === 'in' ? 4 : 2) }[k]();
    const grid = ['pFrom', 'pTo', 'cols', 'sFrom', 'sTo', 'rows', 'tPower', 'passFrom', 'passTo'].includes(k);
    if (grid && S.t.pick) { S.t.pick = null; S.t.save = null; } else if (!grid || !S.t.save) { rememberTest(); return redrawTest(false); }
    rememberTest();
    redrawTest(true);
  }
  // After a test field: the grid, the summary, the checks and the picked
  // cell, without rebuilding the fields
  function redrawTest(pickChanged) {
    if (S.view !== 'test') return;
    buildTest();
    drawTest();
    fillTestSteps();
    const sum = root.querySelector('[data-test-summary]');
    if (sum) sum.innerHTML = testSummary();
    const checks = root.querySelector('[data-test-checks]');
    if (checks) checks.innerHTML = testChecks();
    const zs = root.querySelector('[data-zstatus]');
    if (zs) zs.textContent = zStatus();
    const hi = root.querySelector('[data-highest]');
    if (hi) hi.textContent = `Z ${zLabel(ladderZs().at(-1))} ${U()}`;
    const ht = root.querySelector('[data-heights]');
    if (ht) ht.textContent = heightsText();
    const foot = root.querySelector('.ncl-foot');
    if (foot) foot.innerHTML = testFooter();
    // The preset card only (its own steppers): the field being typed in keeps its focus
    if (pickChanged) {
      const old = root.querySelector('[data-save-card]');
      if (old) {
        old.outerHTML = saveCard();
        saveSteppers?.unwire();
        saveSteppers = wireSteppers(root.querySelector('[data-save-card]'), { selector: 'input.ncl-input[data-step]', imperial });
      }
    }
    steppers?.refresh();
  }
  const testSummary = () => {
    const j = S.tjob, b = j.bounds, g = S.tbuilt;
    if (isFocus()) return `${g.zs.length} lines · Z${zLabel(g.zs[0])} up to Z${zLabel(g.zs.at(-1))} ${U()} · ${n(b.w)} × ${n(b.h)} ${U()} · about ${clock(j.stats.seconds)}`;
    const round = (testOp().round || 1) > 1 ? `Round ${testOp().round} · ` : '';
    if (isThrough()) return `${round}${g.passesList.length} passes × ${g.speeds.length} speeds at ${g.powers[0]}% · ${n(b.w)} × ${n(b.h)} ${U()} · about ${clock(j.stats.seconds)}`;
    return `${round}${g.powers.length} powers × ${g.speeds.length} speeds · ${n(b.w)} × ${n(b.h)} ${U()} · about ${clock(j.stats.seconds)}`;
  };
  function testChecks() {
    const j = S.tjob, block = laserBlock();
    const parts = [];
    if (block) parts.push(`${hint('bad', ICONS.warn, esc(block))}<button class="ncl-btn muted" type="button" data-act="recheck">Check again</button>`);
    else if (laserUnknown()) parts.push(hint('bad', ICONS.warn, `Make sure the laser${spindle()?.num ? ` (spindle ${spindle().num})` : ''} is selected before you run this: with the spindle selected, M4 would start it.`));
    if (S.m.laserMode === false) parts.push(hint('bad', ICONS.warn, 'Laser mode is off ($32=0): turn it on before running.'));
    if (offBed(j.reach)) parts.push(hint('bad', ICONS.warn, `The test runs past the bed from ${S.t.origin === 'laser' ? 'the laser’s spot' : 'work zero'}: move it in, or make the cells smaller.`));
    if (!isFocus() && S.tbuilt?.capped) parts.push(hint('', ICONS.info, `Speeds stop at ${speedLabel(S.m.maxFeed)} ${speedUnit()}, the machine’s top speed ($110/$111).`));
    if (S.t.origin === 'laser' && !S.m.wpos) parts.push(hint('', ICONS.info, 'Starts on the laser’s spot once ncSender is connected; until then at work zero.'));
    if (isFocus() && !S.m.wpos) parts.push(hint('bad', ICONS.warn, 'The laser’s Z isn’t known: connect ncSender and put the laser at Z0. The ladder burns its first line where the head is.'));
    if (isFocus() && !ladderAbs() && S.m.wpos && !atZ0()) parts.push(hint('bad', ICONS.warn, `Put the laser at Z0 first (it’s at Z ${n(S.m.wpos[2], S.units === 'in' ? 3 : 2)} ${U()}): the first line burns where it is, and the ladder only moves up from there.`));
    return parts.join('');
  }
  const testBlocked = () => !!laserBlock() || offBed(S.tjob?.reach) || (isFocus() && !ladderAbs() && !atZ0());
  // ----- the steps over the preview: set up, load & burn, tap, save -----
  // "Load the test" closes ncLaser; the operator burns it and opens ncLaser
  // again. The grid's fingerprint (its cells, not the G-code, which moves
  // with the laser's spot) says this is the test burned, so step 3 lights
  // and a hand taps a cell. A grid change goes back to step 2, a pick to 4.
  const sigOf = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0; return `${h >>> 0}:${text.length}`; };
  const testSig = () => {
    const g = S.tbuilt;
    if (!g) return '';
    return sigOf(JSON.stringify([S.t.op, g.size, g.cells.map((c) => [c.r, c.c, c.power, c.speed, c.passes || 1, c.z ?? null]), S.t.labels, S.t.op === 'engrave' ? S.t.interval : 0]));
  };
  function testStage() {
    if (!S.tbuilt) return 1;
    // burned already: tapping doesn't need the machine (a ladder ends at its top line)
    if (S.t.pick) return 4;
    if (S.t.burned && S.t.burned === testSig()) return 3;
    return testBlocked() ? 1 : 2;
  }
  const testStepNames = () => (isFocus() ? ['Set up', 'Load & burn', 'Tap the thinnest line', 'Save the focus']
    : ['Set up', 'Load & burn', isThrough() ? 'Tap the first cut' : 'Tap the best cell', 'Save or refine']);
  function testStepsHtml() {
    const s = testStage();
    return testStepNames().map((t, i) => {
      const k = i + 1;
      return `<li class="${k === s ? 'now' : k < s ? 'done' : ''}"${k === s ? ' aria-current="step"' : ''}><i>${k < s ? '✓' : k}</i><span>${esc(t)}</span></li>`;
    }).join('');
  }
  function testStepText() {
    const s = testStage();
    if (s === 1) return 'Fix what the notes under the preview say, then load the test.';
    if (s === 2) return `Load the test closes ncLaser. ${isFocus() ? 'With the laser over scrap,' : 'Tape scrap down under the laser, then'} press Start in ncSender, and open ncLaser again when it’s done: it comes back here for the next step.`;
    if (s === 3) return isFocus() ? 'Look at the burned lines, then tap the thinnest one in the preview.'
      : isThrough() ? 'Check which cells cut right through, then tap the quickest of them in the preview.'
      : 'Look at the burned cells, then tap the fastest one that looks right in the preview.';
    return isFocus() ? 'Use that height as the laser’s focus height, in the card under the preview.'
      : isThrough() ? 'Save it as a cut preset under the preview, or refine around it: a finer grid for the next burn.'
      : 'Save it as a preset for this material under the preview, or refine around it: a finer grid for the next burn.';
  }
  function fillTestSteps() {
    const ol = root.querySelector('[data-tsteps]');
    if (ol) ol.innerHTML = testStepsHtml();
    const p = root.querySelector('[data-tstep-text]');
    if (p) p.textContent = testStepText();
  }
  // Step 3: a hand taps one cell, again and again (CSS; still with reduced motion)
  function tapMark(b, view) {
    if (!b) return '';
    const k = (Math.max(view.w, view.h) * 0.14) / 24, f = (v) => (Math.round(v * 1000) / 1000).toString();
    return `<g class="ncl-tap" pointer-events="none" aria-hidden="true" transform="translate(${f(b.x + b.w / 2)} ${f(b.y + b.h / 2)}) scale(${f(k)})">
      <circle class="ncl-tap-ring" r="5" fill="none" stroke="var(--color-accent)" stroke-width="3" vector-effect="non-scaling-stroke"/>
      <g class="ncl-tap-hand"><path d="M-2.5 2.5a2.5 2.5 0 0 1 5 0v6.3l6.6 1.5c1.6.4 2.6 2 2.3 3.6l-1.2 6.2c-.3 1.5-1.6 2.6-3.1 2.6h-7.3c-1 0-1.9-.5-2.5-1.3l-5.4-7.2c-.7-.9-.5-2.2.4-2.9.8-.6 1.9-.5 2.6.2l2.6 2.6z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></g></g>`;
  }
  function testFooter() {
    if (isOffset()) return `<button class="ncl-back" type="button" data-act="wizard">${S.art ? 'Back to your artwork' : 'Back'}</button>
      <span class="ncl-foot-note">${esc(offsetNote())}</span>`;
    const o = testOp();
    return `<button class="ncl-back" type="button" data-act="wizard">${S.art ? 'Back to your artwork' : 'Back'}</button>
      <span class="ncl-foot-note">${esc(`${isFocus() ? `${o.lines} lines` : `${S.tbuilt.cells.length} cells`} · ${clock(S.tjob.stats.seconds)}`)}</span>
      ${saveSwitch()}
      <button class="ncl-next" type="button" data-act="load" ${testBlocked() || S.loading ? 'disabled' : ''}>${ICONS.load} Load the test</button>`;
  }
  // What the picked test does: a looping side view (still with reduced motion) and a line under it
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  // (the grid tests have it twice: beside the preview in landscape, in What to test in portrait; CSS shows one)
  const howCard = (op, where = 'side') => `<div class="ncl-how ncl-how-${where}"><button type="button" class="ncl-how-play" data-act="howplay" data-op="${op}" data-where="${where}" aria-label="Play the animation again" title="Play again">${howFigure(op, reducedMotion(), `ncl-how-clip-${where}`)}</button><div class="ncl-row-sub">${HOW_TEXT[op]}</div></div>`;
  function stepTest() {
    if (!S.tjob || isOffset()) buildTest();
    const o = testOp(), op = S.t.op, at = (k) => `data-t="${k}"`;
    const ops = [['engrave', 'Engrave'], ['score', 'Score'], ['cut', 'Cut'], ['through', 'Through'], ['focus', 'Focus'], ['offset', 'Offset']];
    if (op === 'offset') return offsetPage(ops);
    return `
      <div class="ncl-col ncl-side ncl-test-side">
        <div class="ncl-card">
          <div class="ncl-label">What to test</div>
          <div class="ncl-seg ncl-ops">${ops.map(([k, t]) => `<button type="button" class="${k === op ? 'sel' : ''}" data-top="${k}">${t}</button>`).join('')}</div>
          ${op === 'focus' ? '' : `<div class="ncl-field"><label>Material</label><input class="ncl-input ncl-text" type="text" autocomplete="off" data-text="material" value="${esc(S.t.material)}" placeholder="Birch plywood 3 mm" aria-label="Material"></div>`}
          <div class="ncl-label">Start from</div>
          <div class="ncl-start-row">
            <div class="ncl-seg">${[['laser', 'Laser position'], ['zero', 'Work zero']].map(([k, t]) => `<button type="button" class="${S.t.origin === k ? 'sel' : ''}" data-torigin="${k}">${t}</button>`).join('')}</div>
            <button class="ncl-btn muted ncl-frame-sm" type="button" data-act="frame"${frameFires() ? ` data-hold title="Hold for a second: framing fires the laser at ${framePct()}%"` : ''} ${S.m.connected && !S.framing ? '' : 'disabled'}>${ICONS.frame}<span>${S.framing ? 'Framing…' : frameFires() ? 'Hold to frame' : 'Frame'}</span></button>
          </div>
          <div class="ncl-row-sub">The test’s front-left corner goes there. ${op === 'focus' ? (ladderAbs() ? `With Z0 at the stock top, it goes to Z ${zLabel(S.t.ops.focus.zFrom)} ${U()} there first.` : 'Put the laser at Z0 over the scrap first.') : testHeights(op)}</div>
        </div>
        <div class="ncl-card ncl-wide ncl-how-row">${howCard(op)}</div>
        ${op === 'focus' ? ladderCards() : `<div class="ncl-card ncl-wide">
          <div class="ncl-row"><div class="ncl-label">Grid${(o.round || 1) > 1 ? ` · round ${o.round}` : ''}</div>${(o.round || 1) > 1 && o.coarse ? '<button class="ncl-btn muted ncl-btn-sm" type="button" data-act="coarse">Back to the first grid</button>' : ''}</div>
          <div class="ncl-trio">
            ${op === 'through' ? `${numField('Power', '%', at('tPower'), o.power, null, { step: 5, min: 0.1, max: 100 })}
            ${numField('Passes from', '', at('passFrom'), o.passFrom, null, { step: 1, min: 1, max: 20, integer: true })}
            ${numField('Passes to', '', at('passTo'), o.passTo, null, { step: 1, min: 1, max: 20, integer: true })}`
            : `${numField('Power from', '%', at('pFrom'), o.pFrom, null, { step: 5, min: 0.1, max: 100 })}
            ${numField('Power to', '%', at('pTo'), o.pTo, null, { step: 5, min: 0.1, max: 100 })}
            ${numField('Columns', '', at('cols'), o.cols, null, { step: 1, min: 2, max: 10, integer: true })}`}
          </div>
          <div class="ncl-trio">
            ${numField('Speed from', speedUnit(), at('sFrom'), speedOut(o.sFrom), 'feed', { step: S.units === 'in' ? 10 : 250, min: 1 })}
            ${numField('Speed to', speedUnit(), at('sTo'), speedOut(o.sTo), 'feed', { step: S.units === 'in' ? 10 : 250, min: 1 })}
            ${numField('Rows', '', at('rows'), o.rows, null, { step: 1, min: 2, max: 10, integer: true })}
          </div>
          ${autoSpeeds() ? `<div class="ncl-row-sub" title="From $110/$111${op === 'score' ? ' and $120/$121, on a cell side' : ''}">Fastest first (your machine’s limits), half each row.</div>`
            : AUTO_OPS.includes(op) && autoTop() != null && (o.round || 1) === 1 ? `<div class="ncl-row"><div class="ncl-row-sub">Speeds as typed.</div><button class="ncl-btn muted ncl-btn-sm" type="button" data-act="autospeed">Fastest first</button></div>` : ''}
        </div>
        <div class="ncl-card">
          <div class="ncl-label">Cells</div>
          <div class="ncl-duo${op === 'engrave' ? ' ncl-cells3' : ''}">
            ${numField(op === 'engrave' ? 'Cell width' : 'Cell size', U(), at('cell'), plain(S.t.cell), 'length', { step: lenStep(1, 0.05), min: lenStep(3, 0.15), max: lenStep(50, 1.95) })}
            ${op === 'engrave' ? numField('Cell height', U(), at('cellH'), plain(cellH()), 'length', { step: lenStep(1, 0.05), min: lenStep(1, 0.04), max: lenStep(50, 1.95) }) : ''}
            ${numField('Gap', U(), at('gap'), plain(Math.max(N.minGap(op), S.t.gap)), 'length', { step: lenStep(1, 0.05), min: N.minGap(op) && lenStep(1, 0.04), max: lenStep(20, 0.75) })}
            ${op === 'engrave' ? numField('Line spacing', U(), at('interval'), plain(S.t.interval, S.units === 'in' ? 4 : 2), 'length', { step: lenStep(0.01, 0.001), min: lenStep(0.02, 0.001) }) : ''}
            ${op === 'through' ? '' : numField('Passes', '', at('passes'), o.passes, null, { step: 1, min: 1, max: 20, integer: true })}
          </div>
          <div class="ncl-row"><div><div class="ncl-row-title">Burn labels</div><div class="ncl-row-sub">Speeds beside the rows and ${op === 'through' ? 'passes' : 'powers'} above the columns, as thin lines. Off saves time and scrap: they stay in the preview</div></div>
            <button class="ncl-toggle" type="button" role="switch" aria-checked="${S.t.labels}" aria-label="Burn labels" data-act="tlabels"></button></div>
        </div>`}
      </div>
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-viewcard ncl-test-view">${howCard(op, 'view')}<div class="ncl-test-main">
          <ol class="ncl-tsteps" data-tsteps aria-label="Steps">${testStepsHtml()}</ol><p class="ncl-tstep-text" data-tstep-text aria-live="polite">${esc(testStepText())}</p>
          <div class="ncl-view"><svg data-test></svg>
          <div class="ncl-ov tl"><span class="ncl-tag" data-test-summary>${testSummary()}</span></div>
          <div class="ncl-ov bl"><span class="ncl-tag">${op === 'focus' ? `Each line at its Z (${U()}), lowest at the front · Tap the thinnest line` : op === 'through' ? `Rows: speed in ${speedUnit()} · Columns: passes · Tap the quickest cell that cut through` : `Rows: speed in ${speedUnit()} · Columns: power · Tap the fastest good cell`}</span></div>
        </div></div></div>
        <div class="ncl-pair">${saveCard()}${laserCard()}</div>
        <div data-test-checks>${testChecks()}</div>
      </div>`;
  }
  const zStatus = () => {
    const z = S.m.wpos && S.m.wpos.length > 2 ? S.m.wpos[2] : null;
    if (ladderAbs()) return '';
    return z == null ? 'Connect ncSender to check the laser is at Z0.' : atZ0() ? '✓ The laser is at Z0.' : `The laser is at Z ${n(z, S.units === 'in' ? 3 : 2)} ${U()}: put it at Z0 first.`;
  };
  const heightsText = () => ladderAbs()
    ? `The laser goes to Z ${zLabel(S.t.ops.focus.zFrom)} ${U()} for the first line (beam off), measured from Z0 at the stock top; each next one ${zLabel(S.t.ops.focus.zStep)} ${U()} higher. Set Lowest Z a little below where you expect focus.`
    : `The first line burns at Z0, where the laser is; each next one ${zLabel(S.t.ops.focus.zStep)} ${U()} higher (relative moves). The head only moves up, away from the material, and stays at the top line at the end.`;
  function ladderCards() {
    const f = S.t.ops.focus, at = (k) => `data-t="${k}"`, top = ladderZs().at(-1);
    return `<div class="ncl-card ncl-wide">
          <div class="ncl-label">Ladder</div>
          <div class="ncl-trio">
            ${numField('Power', '%', at('fPower'), f.power, null, { step: 5, min: 0.1, max: 100 })}
            ${numField('Speed', speedUnit(), at('fSpeed'), speedOut(f.speed), 'feed', { step: S.units === 'in' ? 10 : 250, min: 1 })}
            ${numField('Lines', '', at('lines'), f.lines, null, { step: 1, min: 2, max: 15, integer: true })}
          </div>
          <div class="ncl-trio">
            ${numField('Lowest Z', U(), at('zFrom'), plain(f.zFrom || 0, S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.5, 0.02), min: lenStep(-100, -4), max: lenStep(100, 4) })}
            ${numField('Z step', U(), at('zStep'), plain(f.zStep, S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.25, 0.01), min: lenStep(0.05, 0.002), max: lenStep(5, 0.2) })}
            <div class="ncl-field"><label>Highest</label><div class="ncl-static" data-highest>Z ${zLabel(top)} ${U()}</div></div>
          </div>
          <div class="ncl-trio">
            ${numField('Line length', U(), at('length'), plain(f.length), 'length', { step: lenStep(5, 0.25), min: lenStep(5, 0.2), max: lenStep(200, 7.8) })}
            ${numField('Line spacing', U(), at('fSpacing'), plain(f.spacing || 3, S.units === 'in' ? 3 : 2), 'length', { step: lenStep(0.5, 0.02), min: lenStep(1, 0.04), max: lenStep(20, 0.8) })}
          </div>
        </div>
        <div class="ncl-card">
          <div class="ncl-label">Heights</div>
          <div class="ncl-row-sub" data-heights>${heightsText()}</div>
          <div class="ncl-row-sub">${ladderAbs() ? 'Zero Z the same way for later jobs: the focus height is measured from it. If the lowest or highest line is the thinnest, focus is past the ladder: move Lowest Z and run it again.' : 'Set Z0 with the laser at its lowest useful height over the scrap, and zero Z the same way for later jobs. If the lowest line is the thinnest, focus is below Z0: set Z0 lower and run it again, or set a Lowest Z below 0.'}</div>
          <div class="ncl-row-sub" data-zstatus>${zStatus()}</div>
          <div class="ncl-row"><div><div class="ncl-row-title">Burn labels</div><div class="ncl-row-sub">Each line’s Z beside it, burned at that height. Off: they stay in the preview</div></div>
            <button class="ncl-toggle" type="button" role="switch" aria-checked="${S.t.labels}" aria-label="Burn labels" data-act="tlabels"></button></div>
        </div>`;
  }
  // ---------- Offset: the spindle-to-laser offset and the crosshair's ----------
  const isOffset = () => S.t.op === 'offset';
  const ownMap = (k) => (S.own && S.own[k]) || {};
  const offsetMark = () => ownMap('offsetMark')[laserKey()] || null;
  const offsetTip = () => ownMap('offsetTip')[laserKey()] || null;
  const crossOff = () => ownMap('crossOff')[laserKey()] || null;
  const measuredOffset = () => (offsetMark() && offsetTip() ? N.offset.laserOffset(offsetMark(), offsetTip()) : null);
  const selectedNow = () => (S.machine ? N.laser.laserSelected(S.machine, S.ncs, S.m.raw) : null);
  const mm3 = (v) => `${n(v, S.units === 'in' ? 4 : 3)}`;
  function offsetNote() {
    const o = S.machine?.offset;
    if (!o || !o.available) return 'No spindle offset in this firmware';
    return o.x || o.y ? `grblHAL holds X ${mm3(o.x)} Y ${mm3(o.y)} ${U()}${o.updateG92 ? '' : ' ($772=0)'}` : 'No offset stored in grblHAL yet';
  }
  // The mark, centred where the laser is now
  function buildMark() {
    const mo = S.t.ops.offset, m = N.offset.markArt(mo.size, mo.power, mo.speed);
    const at = S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : [0, 0];
    S.tbuilt = { ...m, cells: [], powers: [mo.power], speeds: [mo.speed], size: [mo.size, mo.size], markAt: at };
    S.tjob = N.plan(m.art, m.layers, { sx: 1, sy: 1, rot: 0, mirror: false, anchor: 4, ax: at[0], ay: at[1] }, { rapid: S.m.rapid });
    return S.tjob;
  }
  // Why a measuring step can't run now ('' when it can): positions are raw
  // machine X Y, so they need a homed machine reporting in mm
  function offsetRefusal() {
    const ms = S.m.raw || {}, out = { mark: '', measure: '' };
    if (S.machine?.reportInches) out.measure = out.mark = 'grblHAL reports positions in inches ($13=1): set $13=0 to measure offsets.';
    else if (ms.homed === false) out.measure = out.mark = 'Home the machine first: the offset is measured in machine positions.';
    if (!out.mark) out.mark = laserBlock() || (selectedNow() === null && (S.machine?.spindles.length || 0) > 1 ? 'Can’t tell whether the laser is selected: turn on Laser Mode in ncSender.' : '');
    return out;
  }
  const stepState = (ok, text) => `<div class="ncl-step-state ${ok === true ? 'ok' : ok === false ? 'bad' : ''}">${ok === true ? '✓ ' : ''}${text}</div>`;
  function offsetPage(ops) {
    const m = S.machine, o = m?.offset, mo = S.t.ops.offset, at = (k) => `data-t="${k}"`;
    const sel = selectedNow(), mark = offsetMark(), tip = offsetTip(), cross = crossOff(), meas = measuredOffset();
    const problem = meas ? N.offset.offsetProblem(meas) : '', held = o && (o.x || o.y) ? { x: o.x, y: o.y } : null;
    const same = meas && held && N.offset.sameOffset(meas, held) && o.updateG92;
    const noPlugin = !o || !o.available;
    const xy = (p) => `X ${mm3(p[0])} Y ${mm3(p[1])} ${U()}`;
    const sits = (off) => { const q = N.offset.sitsAt(off); return `X ${mm3(q.x)} · Y ${mm3(q.y)} ${U()}`; };
    const here = (k) => (S.t.confirm && S.t.confirm.at === k ? confirmBox() : '');
    const why = offsetRefusal();
    const steps = [
      `<li><b>Select the laser</b>: turn on Laser Mode in ncSender.
        ${stepState(sel === true ? true : sel === false ? false : null, sel === true ? 'The laser is selected.' : sel === false ? 'The spindle is selected now: turn Laser Mode on for steps 2 and 3.' : 'Can’t tell which is selected: make sure Laser Mode is on.')}</li>`,
      `<li><b>Burn a mark</b>: over taped scrap, focus the laser, then load a small cross (${n(mo.size)} ${U()}) centred where the laser is now.
        <div class="ncl-duo">${numField('Power', '%', at('mPower'), mo.power, null, { step: 5, min: 0.1, max: 100 })}${numField('Speed', speedUnit(), at('mSpeed'), speedOut(mo.speed), 'feed', { step: S.units === 'in' ? 10 : 250, min: 1 })}</div>
        <button class="ncl-btn" type="button" data-act="loadmark" ${why.mark ? 'disabled' : ''}>${ICONS.load} Load the mark</button>
        ${why.mark ? stepState(false, esc(why.mark)) : ''}
        ${stepState(mark ? true : null, mark ? `Marked at machine ${xy(mark)}. The cross burned there is “the mark” for the next steps.` : 'Loaded into ncSender: press Start there to burn it, don’t jog before it runs, then come back here (Calibrate › Offset).')}</li>`,
      `<li><b>Crosshair</b> (if your laser has a red aiming cross): with the module on and the beam off, jog the crosshair’s centre onto the mark.
        <button class="ncl-btn muted" type="button" data-act="crossonmark" ${mark && !why.measure ? '' : 'disabled'}>The crosshair is on the mark</button>
        ${stepState(cross ? true : null, !mark ? 'Burn the mark first.' : cross ? `The crosshair points ${sits(cross)} from the beam. The Place step can start from it.` : why.measure || 'Not measured.')}</li>`,
      `<li><b>Spindle on the mark</b>: turn Laser Mode off (that selects the spindle), put in a V-bit or a pointed tool, and jog its tip onto the mark’s centre.
        <button class="ncl-btn muted" type="button" data-act="tiponmark" ${mark && !why.measure ? '' : 'disabled'}>The tip is on the mark</button>
        ${stepState(tip ? true : null, !mark ? 'Burn the mark first.' : tip ? `Tip at machine ${xy(tip)}.` : why.measure || 'Not measured.')}</li>`,
      `<li><b>Store it in grblHAL</b>, with the spindle selected (grblHAL adds the offset when it switches to the laser, so it must be on the spindle when the offset changes).
        ${meas ? `<div class="ncl-offset-val">The laser sits ${sits(meas)} from the spindle</div>` : ''}
        ${problem ? stepState(false, esc(problem)) : ''}
        <button class="ncl-btn" type="button" data-act="storeoffset" ${meas && !noPlugin && !same ? '' : 'disabled'}>Store in grblHAL</button>
        ${stepState(same ? true : null, noPlugin ? 'This grblHAL has no spindle offset ($770): it needs grblHAL’s spindle offset plugin.' : same ? 'grblHAL holds this offset: X0 Y0 is the same spot for the laser and the spindle.' : meas ? 'Not stored yet.' : 'Measure steps 2 and 4 first.')}
        ${here('store')}</li>`,
    ];
    if (m && m.g92Saved === true) steps.push(`<li><b>Clear the laser’s shift at power-on</b>: if the machine is switched off while the laser is selected, it comes back on the spindle with the laser’s shift still applied, so the next spindle job lands off by the offset. Set this once to prevent it ($384=1).
        <button class="ncl-btn muted" type="button" data-act="set384">Clear the shift at power-on</button>${here('384')}</li>`);
    if (cross && held && o.updateG92) steps.push(`<li><b>Zero on the crosshair</b>: put ${N.offset.activeWcs(S.m.raw).name}’s X0 Y0 where the crosshair points, for the spindle and the laser alike, without firing.
        <button class="ncl-btn muted" type="button" data-act="zerocross">Set X0 Y0 at the crosshair</button>${here('zero')}</li>`);
    return `
      <div class="ncl-col ncl-side ncl-test-side">
        <div class="ncl-card ncl-wide">
          <div class="ncl-label">What to test</div>
          <div class="ncl-seg ncl-ops">${ops.map(([k, t]) => `<button type="button" class="${k === 'offset' ? 'sel' : ''}" data-top="${k}">${t}</button>`).join('')}</div>
          <div class="ncl-row-sub">Once, and again if the laser’s bracket moves. Switch between the laser and the spindle with ncSender’s Laser Mode, at Safe Z.</div>
        </div>
        <div>${offsetStatus(meas || held, cross)}</div>
        <div>${laserCard()}</div>
      </div>
      <div class="ncl-col ncl-grow">
        <div class="ncl-card ncl-steps-card">${howCard('offset', 'steps')}<div class="ncl-label">Steps</div><ol class="ncl-steps-list">${steps.join('')}</ol>
</div>
      </div>`;
  }
  // The head from above: the spindle at the centre, the laser and the crosshair where they sit
  function offsetPicture(off, cross) {
    const d = off ? Math.hypot(off.x, off.y) : 0, k = d ? 36 / Math.max(d, 1) : 0;
    const lx = off ? -off.x * k : 30, ly = off ? off.y * k : 0;
    let h = `<circle cx="0" cy="0" r="9" fill="var(--color-surface)" stroke="var(--color-text-secondary)" stroke-width="1.2"/><text x="0" y="-13" text-anchor="middle" font-size="6" fill="var(--color-text-secondary)">Spindle</text>`;
    h += `<line x1="0" y1="0" x2="${lx}" y2="${ly}" stroke="var(--color-accent)" stroke-width="1" stroke-dasharray="3 2"/>`;
    h += `<circle cx="${lx}" cy="${ly}" r="6" fill="var(--ncl-beam)" opacity=".85"/><text x="${lx}" y="${ly - 9}" text-anchor="middle" font-size="6" fill="var(--color-text-primary)">Laser</text>`;
    if (off) { const q = N.offset.sitsAt(off); h += `<text x="0" y="22" text-anchor="middle" font-size="5.5" fill="var(--color-accent)">Laser at ${mm3(q.x)}, ${mm3(q.y)} ${U()}</text>`; }
    if (cross) {
      const cx = lx - cross.x * k, cy = ly + cross.y * k;
      h += `<g stroke="#ff8a00" stroke-width="1"><line x1="${cx - 4}" y1="${cy}" x2="${cx + 4}" y2="${cy}"/><line x1="${cx}" y1="${cy - 4}" x2="${cx}" y2="${cy + 4}"/></g><text x="${cx}" y="${cy + (cy > ly ? 10 : -6)}" text-anchor="middle" font-size="5" fill="#ff8a00">Crosshair</text>`;
    }
    return h;
  }
  function offsetStatus(off, cross) {
    const m = S.machine, o = m?.offset, sel = selectedNow();
    const rows = [
      ['Laser from the spindle', !o || !o.available ? 'no offset plugin' : o.x || o.y ? `${mm3(-o.x)}, ${mm3(-o.y)} ${U()}` : 'not stored'],
      ['Same X0 Y0 for both ($772)', !o || !o.available ? '-' : o.updateG92 ? 'yes' : 'no'],
      ['Laser shift after power-off ($384)', m?.g92Saved == null ? '-' : m.g92Saved ? 'kept: see the last step' : 'cleared'],
      ['Selected now', sel === true ? 'laser' : sel === false ? 'spindle' : 'unknown'],
    ];
    return `<div class="ncl-card"><div class="ncl-label">grblHAL now</div>
      <svg class="ncl-offset-pic" viewBox="-60 -40 120 80" role="img" aria-label="The head from above: spindle, laser and crosshair">${offsetPicture(off, cross)}</svg>${rows.map(([a, b]) => `<div class="ncl-kv"><span>${a}</span><b>${esc(b)}</b></div>`).join('')}
      <button class="ncl-btn muted" type="button" data-act="reread">Read again</button></div>`;
  }
  function confirmBox() {
    const c = S.t.confirm;
    let cmds = [];
    try { cmds = c.build(); } catch (e) { cmds = [`(${e.message})`]; }
    c.shown = cmds.join('\n');
    return `<div class="ncl-confirm" role="dialog" aria-label="Confirm"><div>${esc(c.title)}</div><div class="ncl-row-sub">Sends:</div><pre>${esc(cmds.join('\n'))}</pre>
      <div class="ncl-start-row"><button class="ncl-btn" type="button" data-act="confirmsend">Send</button><button class="ncl-btn muted" type="button" data-act="confirmcancel">Cancel</button></div></div>`;
  }
  // Commands that change the machine are shown first and sent only on Send,
  // only while it's idle; need 'spindle': refused while the laser is selected
  // (changing the offset then leaves the wrong amount in G92).
  function askSend(at, title, build, need) { S.t.confirm = { at, title, build, need }; render(); }
  async function confirmSend(btn) {
    const c = S.t.confirm;
    if (!c) return;
    btn.disabled = true;
    try {
      await readLaser(); await readMachine();
      if (!/idle/i.test(S.m.status)) throw new Error(`the machine is ${S.m.status || 'not idle'}: only while it’s idle`);
      if (c.need === 'spindle' && selectedNow() === true) throw new Error('the laser is selected: turn Laser Mode off (the spindle) first');
      const held = S.machine?.offset;
      if (c.need === 'spindle' && selectedNow() === null && held && (held.x || held.y)) throw new Error('can’t tell which head is selected: turn Laser Mode off in ncSender first');
      if (c.need !== 'any' && S.m.raw?.homed === false) throw new Error('home the machine first');
      if (c.need !== 'any' && S.machine?.reportInches) throw new Error('grblHAL reports inches ($13=1): set $13=0 first');
      if (c.need === 'zero') {
        if (!held || !held.updateG92) throw new Error('store the offset first, with $772=1');
        const g = N.offset.strayG92(S.m.raw, selectedNow() === true ? held : null);
        if (g) throw new Error(`a G92 shift of X ${mm3(g.x)} Y ${mm3(g.y)} is active and would move X0 Y0: G92.1 clears it`);
      }
      const cmds = c.build();
      if (c.shown != null && cmds.join('\n') !== c.shown) { render(); throw new Error('the numbers changed since this box was shown (the head moved?): check them and Send again'); }
      for (const cmd of cmds) await send(cmd);
      if (S.units === 'in' && cmds.some((x) => /^G21\b/.test(x))) await send('G20');
      S.t.confirm = null;
      await readLaser(); await readMachine();
      flash('Sent.');
      render();
    } catch (e) {
      btn.disabled = false;
      flash(`Not sent: ${e.message}`);
    }
  }
  async function saveOwnPoint(key, value) {
    await writeOwn((fresh) => ({ ...fresh, [key]: { ...(fresh[key] || {}), [laserKey()]: value } }));
  }
  async function loadMark(btn) {
    btn.disabled = true;
    try {
      await readLaser(); await readMachine();
      if (!/idle/i.test(S.m.status)) throw new Error(`the machine is ${S.m.status || 'not idle'}`);
      if (!S.fwOk) throw new Error('couldn’t read the controller’s settings to check the laser: try again');
      const why = offsetRefusal().mark;
      if (why) throw new Error(why);
      if (!S.m.mpos || !S.m.wpos) throw new Error('ncSender didn’t say where the laser is: connect it first');
      buildMark();
      const at = S.tbuilt.markAt, p = profile(), r = range();
      const content = N.gcode(S.tjob, { name: `offset mark, a ${Math.round(S.t.ops.offset.size * 10) / 10} mm cross where the laser is`, sMin: r.sMin, sMax: r.sMax, air: S.air ? airOut() : '', airName: S.air ? airName() : '',
        laser: { name: p?.name || '', spindle: spindle()?.num || 0 }, imperial: S.units === 'in', startAt: at });
      const res = await api.post('/api/gcode-files/load-temp', { filename: 'ncLaser offset mark.nc', content });
      if (!res.ok) throw new Error(`ncSender said ${res.status}`);
      await saveOwnPoint('offsetMark', [S.m.mpos[0], S.m.mpos[1]]);
      await writeOwn((fresh) => { const t = { ...(fresh.offsetTip || {}) }; delete t[laserKey()]; return { ...fresh, offsetTip: t }; });
      flash('The mark is loaded: run it from ncSender. The laser ends over the cross’s centre.');
      render();
    } catch (e) {
      btn.disabled = false;
      flash(`Couldn’t load the mark: ${e.message}`);
    }
  }
  async function onMark(which) {
    try {
      await readLaser(); await readMachine();
      if (!offsetMark()) throw new Error('burn a mark first');
      if (!/idle/i.test(S.m.status)) throw new Error(`the machine is ${S.m.status || 'not idle'}`);
      if (!S.m.mpos) throw new Error('ncSender didn’t say where the head is');
      if (which === 'tip' && selectedNow() === true) throw new Error('Laser Mode is still on: turn it off (the spindle) before jogging the tip onto the mark');
      const why = offsetRefusal().measure;
      if (why) throw new Error(why);
      if (which === 'tip') await saveOwnPoint('offsetTip', [S.m.mpos[0], S.m.mpos[1]]);
      else await saveOwnPoint('crossOff', N.offset.crosshairOffset(S.m.mpos, offsetMark()));
      render();
    } catch (e) { flash(`Not measured: ${e.message}`); }
  }

  // The grid as the laser will burn it, in the test's own millimetres
  function drawTest() {
    const el = root.querySelector('[data-test]');
    if (!el || !S.tbuilt) return;
    const { art, cells, size } = S.tbuilt, pad = Math.max(size[0], size[1]) * 0.06;
    el.setAttribute('viewBox', `${-pad} ${-size[1] - pad} ${size[0] + 2 * pad} ${size[1] + 2 * pad}`);
    const sw = Math.max(size[0], size[1]) / 300, pick = S.t.pick;
    const energy = (c) => (c.power * (c.passes || 1)) / c.speed, maxE = Math.max(...cells.map(energy));
    let html = `<rect x="${-pad / 2}" y="${-size[1] - pad / 2}" width="${size[0] + pad}" height="${size[1] + pad}" rx="${pad / 4}" fill="var(--ncl-material)" opacity=".55"/>`;
    if (isFocus()) {
      for (const s of art) html += `<polyline ${s.label && !S.t.labels ? 'opacity=".4" stroke-dasharray="' + (sw * 2).toFixed(2) + ' ' + (sw * 2).toFixed(2) + '" ' : ''}points="${s.pts.map((q) => `${q[0].toFixed(2)},${(-q[1]).toFixed(2)}`).join(' ')}" fill="none" stroke="var(--ncl-burn)" stroke-width="${sw * 1.4}" stroke-linecap="round" stroke-linejoin="round"/>`;
      for (const c of cells) {
        const on = pick && pick.r === c.r;
        html += `<rect x="${-sw}" y="${-(c.y + c.h)}" width="${c.x + c.w + 2 * sw}" height="${c.h}" rx="${sw}" fill="transparent" stroke="${on ? 'var(--color-accent)' : 'transparent'}" stroke-width="${sw * 2.5}" data-cell="${c.r}-0" style="cursor:pointer"><title>Z ${zLabel(c.z)} ${U()}</title></rect>`;
      }
      el.innerHTML = html + pickGuide(el, cells.slice().sort((p, q) => p.r - q.r).map((c) => ({ x: -sw, y: -(c.y + c.h), w: c.x + c.w + 2 * sw, h: c.h })), pad, size);
      return;
    }
    for (const c of cells) {
      // darker for more power and slower speed: roughly the energy per length
      const dark = Math.min(1, 0.1 + 0.9 * Math.sqrt(energy(c) / maxE));
      const ch = c.h || c.w, y = -(c.y + ch);
      if (S.t.op === 'engrave') html += `<rect x="${c.x}" y="${y}" width="${c.w}" height="${ch}" fill="var(--ncl-burn)" fill-opacity="${(0.12 + dark * 0.85).toFixed(3)}"/>`;
      else html += `<rect x="${c.x}" y="${y}" width="${c.w}" height="${ch}" fill="none" stroke="var(--ncl-burn)" stroke-width="${(sw * (0.6 + dark * 3)).toFixed(3)}" stroke-opacity="${(0.35 + dark * 0.65).toFixed(3)}"/>`;
      const on = pick && pick.r === c.r && pick.c === c.c;
      html += `<rect x="${c.x - sw}" y="${y - sw}" width="${c.w + 2 * sw}" height="${ch + 2 * sw}" rx="${sw}" fill="transparent" stroke="${on ? 'var(--color-accent)' : 'transparent'}" stroke-width="${sw * 2.5}" data-cell="${c.r}-${c.c}" style="cursor:pointer"><title>${c.power}% at ${speedLabel(c.speed)} ${speedUnit()}${isThrough() ? `, ${c.passes} pass${c.passes > 1 ? 'es' : ''}` : ''}</title></rect>`;
    }
    for (const s of art) if (s.layer === 'Labels') html += `<polyline ${!S.t.labels ? 'opacity=".4" stroke-dasharray="' + (sw * 2).toFixed(2) + ' ' + (sw * 2).toFixed(2) + '" ' : ''}points="${s.pts.map((q) => `${q[0].toFixed(2)},${(-q[1]).toFixed(2)}`).join(' ')}" fill="none" stroke="var(--ncl-burn)" stroke-width="${sw * 1.4}" stroke-linecap="round" stroke-linejoin="round"/>`;
    el.innerHTML = html + pickGuide(el, cells.slice().sort((p, q) => energy(p) - energy(q)).map((c) => ({ x: c.x, y: -(c.y + (c.h || c.w)), w: c.w, h: c.h || c.w })), pad, size);
  }
  // Step 3 (burned, nothing picked): the looping tap on a middle cell (the
  // middle line of a ladder); before that, the short hint as the test opens
  function pickGuide(el, boxes, pad, size) {
    if (testStage() !== 3) return testHint(el, boxes, pad, size);
    const view = { x: -pad, y: -size[1] - pad, w: size[0] + 2 * pad, h: size[1] + 2 * pad };
    return tapMark(isFocus() ? boxes[Math.floor(boxes.length / 2)] : (hintCells(boxes) || boxes)[boxes.length >= 3 ? 2 : 0], view);
  }
  // The first time each test is shown (per opening), a pointer shows that
  // cells are tapped to pick one; redraws while it plays carry it on.
  const hintStart = {};
  function testHint(el, boxes, pad, size) {
    if (S.t.pick || reducedMotion()) return '';
    const now = performance.now(), key = S.t.op;
    hintStart[key] ??= now;
    const gone = (now - hintStart[key]) / 1000;
    if (gone >= HINT_SECONDS) return '';
    let t = 0;
    try { t = el.getCurrentTime(); } catch {}
    return pickHint(hintCells(boxes), { x: -pad, y: -size[1] - pad, w: size[0] + 2 * pad, h: size[1] + 2 * pad }, t - gone);
  }
  // The svg's cells are drawn as <rect>s, not buttons: clicks reach them here
  root.addEventListener('click', (e) => {
    const r = e.target.closest && e.target.closest('rect[data-cell]');
    if (r) pickCell(r.getAttribute('data-cell'));
  });
  function pickCell(id) {
    const [r, c] = id.split('-').map(Number), cell = S.tbuilt?.cells.find((x) => x.r === r && x.c === c);
    if (!cell) return;
    S.t.pick = { r, c };
    S.t.save = isFocus() ? { z: cell.z } : { power: cell.power, speed: cell.speed, passes: cell.passes };
    redrawTest(true);
  }
  function saveField(t, v) {
    const k = t.dataset.save, sv = S.t.save;
    if (!sv) return;
    if (k === 'power') sv.power = pct(v, 0);
    if (k === 'speed') sv.speed = Math.max(1, speedIn(v));
    if (k === 'passes') sv.passes = Math.max(1, Math.min(20, Math.round(v)));
    t.value = { power: () => sv.power, speed: () => speedOut(sv.speed), passes: () => sv.passes }[k]();
  }
  function focusCard() {
    const sv = S.t.save, cur = ownFocus(), who = profile()?.name || 'the laser';
    return `<div class="ncl-card" data-save-card>
      <div class="ncl-label">Focus height${whichLaser()}</div>
      ${sv ? `<div class="ncl-row-sub">The line at Z ${zLabel(sv.z)} ${U()} is the thinnest: the laser is in focus at Z ${zLabel(sv.z)} ${U()}, ${zLabel(Math.abs(sv.z))} ${U()} ${sv.z < 0 ? 'below' : 'above'} Z0.</div>
        <button class="ncl-btn" type="button" data-act="savefocus" ${cur === sv.z ? 'disabled' : ''}>${cur === sv.z ? `Saved: ${esc(who)}’s focus height` : `Use Z ${zLabel(sv.z)} ${U()} as ${esc(who)}’s focus height`}</button>`
        : '<div class="ncl-row-sub">After the burn, tap the thinnest line: its height becomes the focus, and programs go there (beam off) before burning.</div>'}
      ${cur != null ? `<div class="ncl-saved"><span class="ncl-chip">Focus Z ${zLabel(cur)} ${U()}<button type="button" class="ncl-chip-x" data-act="clearfocus" aria-label="Clear the focus height">×</button></span></div>` : ''}
    </div>`;
  }
  const presetOp = () => (S.t.op === 'through' ? 'cut' : S.t.op);
  // Refine: the next round, a finer grid around the picked cell (the first
  // round's settings kept, to go back to)
  const GRID_KEYS = ['pFrom', 'pTo', 'cols', 'sFrom', 'sTo', 'rows', 'power', 'passFrom', 'passTo', 'autoSpeed'];
  function refineTest() {
    const o = testOp(), g = S.tbuilt, pk = S.t.pick;
    const cell = pk && g?.cells.find((c) => c.r === pk.r && c.c === pk.c);
    if (!cell || isFocus()) return;
    if (!o.coarse) o.coarse = Object.fromEntries(GRID_KEYS.filter((k) => o[k] != null).map((k) => [k, o[k]]));
    Object.assign(o, N.refineGrid(S.t.op, o, g, cell, S.m.maxFeed), { round: (o.round || 1) + 1, autoSpeed: false });
    // whole speeds in the units shown (10 mm/min, 1 in/min)
    const sStep = S.units === 'in' ? 25.4 : 10;
    o.sFrom = Math.max(sStep, Math.floor(o.sFrom / sStep) * sStep); o.sTo = Math.max(o.sFrom, Math.ceil(o.sTo / sStep) * sStep);
    if (S.m.maxFeed > 0) o.sTo = Math.min(o.sTo, S.m.maxFeed);
    S.t.pick = null; S.t.save = null;
    testChanged();
    flash(`Round ${o.round}: a finer grid around ${isThrough() ? `${cell.passes} pass${cell.passes > 1 ? 'es' : ''}` : `${cell.power}%`} at ${speedLabel(cell.speed)} ${speedUnit()}. Burn it on fresh scrap and pick again.`);
  }
  function coarseTest() {
    const o = testOp();
    if (o.coarse) Object.assign(o, { autoSpeed: undefined }, o.coarse);
    delete o.coarse; o.round = 1;
    S.t.pick = null; S.t.save = null;
    testChanged();
  }
  function saveCard() {
    if (isFocus()) return focusCard();
    const sv = S.t.save, mine = S.presets.map((p, i) => ({ p, i })).filter(({ p }) => N.laser.presetFor(p, S.laserId, laserIds()));
    const list = mine.length ? `<div class="ncl-saved">${mine.map(({ p, i }) => `<span class="ncl-chip">${esc(p.material)} · ${esc(p.op)} ${p.power}% ${speedLabel(p.feed)} ${speedUnit()}${p.passes > 1 ? ` ×${p.passes}` : ''}<button type="button" class="ncl-chip-x" data-delpreset="${esc(presetKey(p))}" aria-label="Remove ${esc(p.material)} ${esc(p.op)}">×</button></span>`).join('')}</div>` : '';
    return `<div class="ncl-card" data-save-card>
      <div class="ncl-label">Save a preset${whichLaser()}</div>
      ${sv ? `<div class="ncl-trio">
          ${numField('Power', '%', 'data-save="power"', sv.power, null, { step: 1, min: 0, max: 100 })}
          ${numField('Speed', speedUnit(), 'data-save="speed"', speedOut(sv.speed), 'feed', { step: S.units === 'in' ? 5 : 100, min: 1 })}
          ${numField('Passes', '', 'data-save="passes"', sv.passes, null, { step: 1, min: 1, max: 20, integer: true })}
        </div>
        <div class="ncl-btn-row"><button class="ncl-btn" type="button" data-act="savepreset">Save as ${esc(S.t.material || 'this material')} · ${esc(presetOp())}</button>
          <button class="ncl-btn muted" type="button" data-act="refine" title="A finer grid around this cell, to burn next">Refine around it</button></div>`
        : '<div class="ncl-row-sub">After the burn, tap the cell that looks best: save it for this material, or refine around it with a finer grid. Saved presets show on the Layers step.</div>'}
      ${list}
    </div>`;
  }
  // ncSender's PUT replaces all of ncLaser's settings: read them fresh first,
  // change only the presets (change: the saved list -> the new one), and
  // refuse when they can't be read, so a failed read never wipes them.
  async function writePresets(change) {
    return writeOwn((fresh) => ({ ...fresh, presets: change(N.laser.readPresets(fresh.presets)) }));
  }
  async function writeOwn(change) {
    const r0 = await fetch(host.base + '/api/plugins/com.ncsender.nclaser/settings');
    if (!r0.ok) throw new Error(`ncSender's saved settings couldn't be read (${r0.status})`);
    const fresh = (await r0.json().catch(() => null)) || {};
    const body = change(fresh), list = body.presets;
    const r = await fetch(host.base + '/api/plugins/com.ncsender.nclaser/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`ncSender said ${r.status}`);
    S.own = body;
    S.presets = N.laser.readPresets(list);
  }
  async function saveFocus(btn, z) {
    if (btn) btn.disabled = true;
    try {
      await writeOwn((fresh) => {
        const focus = { ...(fresh.focus || {}) };
        if (laserIds().length) for (const k of Object.keys(focus)) if (!laserIds().includes(k)) delete focus[k]; // older ids (not when the Tool Library wasn't read)
        if (z == null) delete focus[laserKey()]; else focus[laserKey()] = z;
        return { ...fresh, focus };
      });
      flash(z == null ? 'Focus height cleared.' : `Focus height Z ${zLabel(z)} ${U()} saved: programs go there before burning.`);
      render();
    } catch (e) {
      if (btn) btn.disabled = false;
      flash(`Couldn’t save the focus height: ${e.message}`);
    }
  }
  async function savePreset(btn) {
    const sv = S.t.save;
    if (!sv) return;
    if (!S.t.material) { const f = root.querySelector('[data-text="material"]'); f?.setAttribute('aria-invalid', 'true'); f?.focus(); return flash('Name the material first, so the preset can be found on the Layers step.'); }
    btn.disabled = true;
    try {
      const preset = N.makePreset({ material: S.t.material, op: presetOp(), power: sv.power, speed: sv.speed, passes: sv.passes,
        interval: S.t.interval, focusZ: testFocusZ(), laser: profile(), range: range() });
      await writePresets((saved) => N.addPreset(saved, preset));
      flash(`Saved: ${preset.material}, ${preset.op} at ${preset.power}% and ${speedLabel(preset.feed)} ${speedUnit()}${preset.passes > 1 ? `, ${preset.passes} passes` : ''}.`);
      render();
    } catch (e) {
      btn.disabled = false;
      flash(`Couldn’t save the preset: ${e.message}`);
    }
  }
  const presetKey = (p) => `${p.op}|${p.laserId || ''}|${p.material.toLowerCase()}`;
  async function deletePreset(key) {
    const p = S.presets.find((q) => presetKey(q) === key);
    if (!p) return;
    try {
      await writePresets((saved) => saved.filter((q) => presetKey(q) !== key));
      if (S.material === 'nl:' + p.material.toLowerCase() && !ownMaterials().some((m) => m.id === S.material)) S.material = N.MATERIALS[0].id;
      flash(`Removed ${p.material}, ${p.op}.`);
      render();
    } catch (e) { flash(`Couldn’t remove it: ${e.message}`); }
  }
  // The test's settings are kept in this browser, like the last artwork
  let testTimer = 0;
  function rememberTest() {
    clearTimeout(testTimer);
    testTimer = setTimeout(() => store.save('test', { op: S.t.op, material: S.t.material, cell: S.t.cell, cellH: S.t.cellH, gap: S.t.gap, interval: S.t.interval, labels: S.t.labels, origin: S.t.origin, ops: S.t.ops }), 400);
  }

  // ---------- step 4 ----------
  function stepPreview() {
    const st = S.job.stats;
    const lm = S.m.laserMode === false ? hint('bad', ICONS.warn, 'Laser mode is off ($32=0). Turn it on in the firmware settings before running: without it the machine stops at every corner and the beam can scorch.') : '';
    const off = offBed(S.job.bounds), runOff = !off && offBed(S.job.reach);
    const block = laserBlock(), p = profile(), fz = focusZ();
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
        ${block ? `${hint('bad', ICONS.warn, esc(block))}<button class="ncl-btn muted" type="button" data-act="recheck">Check again</button>` : ''}${lm}
        ${!block && laserUnknown() ? hint('bad', ICONS.warn, `Make sure the laser${spindle()?.num ? ` (spindle ${spindle().num})` : ''} is selected before you run this: with the spindle selected, M4 would start it.`) : ''}
        ${off ? hint('bad', ICONS.warn, 'Part of the job is outside the bed. Go back to Place and move it.') : ''}
        ${runOff ? hint('bad', ICONS.warn, `The engraving's overscan runs past the bed's edge. Move the job in a little, or lower Overscan on the Layers step.`) : ''}
        ${hint('', ICONS.info, [
          fz != null ? `It goes to focus height Z ${n(fz)} ${U()} (beam off) before burning.` : '',
          'Power drops by itself in slow corners (M4).',
          S.air ? `Air assist (${esc(airName())}) is on.` : '',
          'Keep the lid closed and never leave the laser running alone.',
        ].filter(Boolean).join(' '))}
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
    if (S.view === 'test') store.save('resume', null);
    S.view = 'wizard';
    S.step = k;
    if (k === 4) refreshJob();
    render();
    // Laser Mode or the laser may have changed in ncSender meanwhile
    if (k === 4) recheck();
  }
  async function recheck() {
    const before = JSON.stringify([laserBlock(), range(), S.m.laserMode, laserUnknown()]);
    await readLaser(); await readMachine();
    const after = JSON.stringify([laserBlock(), range(), S.m.laserMode, laserUnknown()]);
    if (S.view === 'test' && after !== before) { buildTest(); render(); }
    else if (S.step === 4 && after !== before) { refreshJob(); render(); }
  }
  const changed = () => { refreshJob(); render(); };
  const layerById = (id) => S.layers.find((L) => L.id === id);

  // ---------- enlarge a preview: full screen, wheel / pinch zoom, drag pans ----------
  // (as QuickCut's shape previews; a snapshot of the picture, so its own
  // clicks, picks and drags stay on the page)
  // Each layer's settings menu as wide as its chosen text, measured in its
  // own font (the browser sizes a menu from its options, a few px short)
  let measureCtx = null;
  function fitLayerMenus() {
    for (const sel of root.querySelectorAll('select.ncl-lmat')) {
      const cs = getComputedStyle(sel), text = sel.options[sel.selectedIndex]?.text || '';
      measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
      measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const w = Math.ceil(measureCtx.measureText(text).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)) + 8;
      sel.style.width = `${Math.min(260, w)}px`;
    }
  }
  function addEnlargeButtons() {
    for (const svgEl of root.querySelectorAll('.ncl-view > svg[data-art], .ncl-view > svg[data-bed], .ncl-view > svg[data-test]')) {
      const view = svgEl.parentElement;
      if (view.querySelector(':scope > .ncl-enlarge')) continue;
      view.insertAdjacentHTML('beforeend', `<button class="ncl-enlarge" type="button" data-act="enlarge" title="Enlarge the preview" aria-label="Enlarge the preview">${ICONS.enlarge}</button>`);
    }
  }
  function enlarge(btn) {
    const src = btn.closest('.ncl-view')?.querySelector(':scope > svg');
    if (!src) return;
    const pic = src.cloneNode(true);
    for (const a of ['data-art', 'data-bed', 'data-test']) pic.removeAttribute(a);
    pic.querySelectorAll('[data-pick], [data-cell], [data-drag]').forEach((e) => { e.removeAttribute('data-pick'); e.removeAttribute('data-cell'); e.removeAttribute('data-drag'); });
    pic.querySelectorAll('animate, animateTransform').forEach((a) => a.remove());
    pic.querySelectorAll('.ncl-pickhint, .ncl-draw, .ncl-fillin').forEach((e) => e.classList.remove('ncl-draw', 'ncl-fillin'));
    pic.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const base = (src.getAttribute('viewBox') || '0 0 100 100').split(/[\s,]+/).map(Number);
    let vb = base.slice();
    const box = document.createElement('div');
    box.className = 'ncl-zoom';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Enlarged preview');
    box.innerHTML = `<div class="ncl-zoom-bar"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="fit">Fit</button><button type="button" data-z="close" aria-label="Close">${ICONS.close}</button></div>`;
    box.prepend(pic);
    // the dialog's own colours and fonts: it sits inside ncLaser's wrapper
    (root.closest('.ncl-wrapper') || root).appendChild(box);
    const set = () => pic.setAttribute('viewBox', vb.map((v) => +v.toFixed(4)).join(' '));
    const at = (cx, cy) => { const m = pic.getScreenCTM(); if (!m) return [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2]; const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return [p.x, p.y]; };
    const zoom = (f, cx, cy) => {
      const w = Math.min(base[2] * 1.5, Math.max(base[2] / 60, vb[2] / f)), k = w / vb[2];
      const [px, py] = cx == null ? [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2] : at(cx, cy);
      vb = [px - (px - vb[0]) * k, py - (py - vb[1]) * k, vb[2] * k, vb[3] * k]; set();
    };
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); btn.focus?.(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(1 / 1.25); else if (e.key === '0') { vb = base.slice(); set(); } };
    document.addEventListener('keydown', onKey, true);
    box.addEventListener('click', (e) => { const z = e.target.closest('[data-z]')?.dataset.z; if (z === 'close') close(); else if (z === 'in') zoom(1.4); else if (z === 'out') zoom(1 / 1.4); else if (z === 'fit') { vb = base.slice(); set(); } });
    pic.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    const pts = new Map();
    let last = null;
    pic.addEventListener('pointerdown', (e) => { pic.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
    pic.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) {
        const m = pic.getScreenCTM(); if (!m) return;
        vb[0] -= (e.clientX - prev[0]) / m.a; vb[1] -= (e.clientY - prev[1]) / m.d; set();
      } else if (pts.size === 2) {
        const [p1, p2] = [...pts.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
        if (last) zoom(d / last, (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
        last = d;
      }
    });
    const up = (e) => { pts.delete(e.pointerId); last = null; };
    pic.addEventListener('pointerup', up); pic.addEventListener('pointercancel', up);
    set();
    box.querySelector('[data-z="close"]').focus();
  }
  root.addEventListener('click', (e) => {
    // a line in the Layers preview picks its layer and shows its settings
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      S.focus = pk.dataset.pick; render();
      root.querySelector(`.ncl-layer[data-focus="${pk.dataset.pick}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const card = e.target.closest('[data-focus]');
    // tapping a layer picks it out in the preview; tapping it again shows all
    if (card && !e.target.closest('button, input, select')) { S.focus = S.focus === card.dataset.focus ? null : card.dataset.focus; render(); return; }
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.go) return go(+d.go);
    if (d.top) { S.t.op = d.top; S.t.pick = null; S.t.save = null; S.t.confirm = null; return testChanged(); }
    if (d.torigin) { S.t.origin = d.torigin; return testChanged(); }
    if (d.delpreset) return deletePreset(d.delpreset);
    if (d.laser) {
      S.laserId = d.laser; S.m.maxS = range().sMax; remember();
      // a cell picked for the other laser isn't this one's preset
      if (S.view === 'test') { S.t.pick = null; S.t.save = null; buildTest(); render(); return; }
      if (!materials().some((m) => m.id === S.material)) { S.material = N.MATERIALS[0].id; applyMat(S.layers); }
      return changed();
    }
    if (d.airout) return saveAirOutput(d.airout);
    if (d.material) {
      // a material picked: it sets the layers that follow the card, the file's speeds off
      S.material = d.material;
      const go = () => { applyMat(S.layers.filter((L) => !L.matId)); changed(); };
      if (S.fileLayers && fileFeedsOn()) return writeOwn((fresh) => ({ ...fresh, fileFeeds: false })).then(go, (e2) => { flash(`Couldn’t save it: ${e2.message}`); go(); });
      return go();
    }
    if (d.mode) { const L = layerById(d.layer); L.mode = d.mode; if (d.role) L.role = d.role; S.focus = L.id; applyMat([L]); return changed(); }
    if (d.bidir) { const L = layerById(d.bidir); L.bidir = !L.bidir; return changed(); }
    if (d.savelayer) return saveLayerPreset(layerById(d.savelayer), t);
    if (d.tabs) { const L = layerById(d.tabs); L.tabs = { count: 4, width: 2, ...(L.tabs || {}), on: !L.tabs?.on }; if (!Number.isFinite(L.tabs.power)) L.tabs.power = tabPowerFor(L); return changed(); }
    if (d.autoos) { const L = layerById(d.autoos); L.overscanAuto = true; autoOverscan(L); return changed(); }
    if (d.origin) { S.place.origin = d.origin; if (d.origin === 'bed') keepOnBed(); return changed(); }
    if (d.anchor) { const b = S.job?.bounds; S.place.anchor = +d.anchor; if (S.place.origin === 'bed' && b) [S.place.bx, S.place.by] = workToBed(...N.anchorOf(b, S.place.anchor)); return changed(); }
    if (d.rate) { sim.rate = +d.rate; store.save('simRate', sim.rate); root.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('sel', x === t)); return; }
    switch (d.act) {
      case 'close': return close();
      case 'air': S.air = !S.air; if (S.view === 'test') { render(); return; } return changed();
      case 'lock': S.place.lock = !S.place.lock; return render();
      case 'rotate': S.place.rot = (S.place.rot + 90) % 360; return changed();
      case 'mirror': S.place.mirror = !S.place.mirror; return changed();
      case 'center': return centerOnBed();
      case 'frame':
        // with the beam on, only a held press frames (holdStart); a tap says so
        if (Date.now() - hold.done < 1500) return;
        if (frameFires()) return flash(`Hold Frame for a second: it fires the laser at ${framePct()}%.`);
        return frame();
      case 'recheck': return recheck().then(() => { render(); flash(laserBlock() ? 'Still the spindle: turn on Laser Mode in ncSender.' : 'The laser is selected.'); });
      case 'play': sim.toggle(); return;
      case 'load': return loadProgram(t);
      case 'filefeeds': return writeOwn((fresh) => ({ ...fresh, fileFeeds: !fileFeedsOn() })).then(() => { applyMat(S.layers.filter((L) => !L.matId)); changed(); }, (e2) => flash(`Couldn’t save it: ${e2.message}`));
      case 'enlarge': return enlarge(t);
      case 'savefiles': return writeOwn((fresh) => ({ ...fresh, saveToFiles: !saveOn() })).then(() => render(), (e2) => flash(`Couldn’t save the setting: ${e2.message}`));
      case 'test':
        // from the Material card: the test is named after the picked material
        if (d.from === 'material') { S.t.material = materialName(mat()); rememberTest(); }
        // ncLaser reopens on Calibrate (the test or offset step last shown) until
        // going back to the steps: a test burned or a mark loaded meanwhile
        S.view = 'test'; store.save('resume', { view: 'test' }); buildTest(); render(); return recheck();
      case 'wizard': return go(S.step);
      case 'alllayers': S.focus = null; render(); return;
      case 'tlabels': S.t.labels = !S.t.labels; return testChanged();
      case 'howplay': t.innerHTML = howFigure(t.dataset.op, reducedMotion(), `ncl-how-clip-${t.dataset.where}`); return;
      case 'savepreset': return savePreset(t);
      case 'refine': return refineTest();
      case 'autospeed': testOp().autoSpeed = true; S.t.pick = null; S.t.save = null; return testChanged();
      case 'coarse': return coarseTest();
      case 'loadmark': return loadMark(t);
      case 'crossonmark': return onMark('cross');
      case 'tiponmark': return onMark('tip');
      case 'storeoffset': {
        const q = N.offset.sitsAt(measuredOffset());
        return askSend('store', `grblHAL will remember that the laser sits X ${mm3(q.x)}, Y ${mm3(q.y)} ${U()} from the spindle: switching to the laser moves the head so the laser is over the spot the spindle was on, and X0 Y0 stays the same spot ($772=1). It stays in grblHAL until changed ($770=0 and $771=0 undo it).`,
          () => N.offset.offsetCommands(measuredOffset()), 'spindle');
      }
      case 'set384': return askSend('384', 'grblHAL will clear G92 at power-on, so a laser shift left over when the machine is switched off can’t follow into spindle jobs.', () => ['$384=1'], 'any');
      case 'zerocross': return askSend('zero', `${N.offset.activeWcs(S.m.raw).name}’s X0 Y0 moves to the point under the crosshair now (read again at Send), for the spindle and the laser alike.`,
        () => [N.offset.zeroAtCrosshairCommand(S.m.mpos, crossOff(), S.machine.offset, N.offset.activeWcs(S.m.raw).index)], 'zero');
      case 'confirmsend': return confirmSend(t);
      case 'reread': return readLaser().then(readMachine).then(() => render());
      case 'confirmcancel': S.t.confirm = null; return render();
      case 'savefocus': return S.t.save && Number.isFinite(S.t.save.z) ? saveFocus(t, S.t.save.z) : undefined;
      case 'clearfocus': return saveFocus(null, null);
      case 'focuson': return writeOwn((fresh) => ({ ...fresh, focusOff: { ...(fresh.focusOff || {}), [laserKey()]: focusOn() } })).then(() => render(), (e2) => flash(`Couldn’t save it: ${e2.message}`));
    }
  });

  // Typed values arrive in the user's units. Unit fields read 1/4", 6mm,
  // 100ipm and sums (the shared unit-input parser); the others plain numbers.
  const parse = (t) => {
    const s = String(t.value).trim();
    if (t.dataset.unit) return parseUnitValue(s, imperial(), t.dataset.unit);
    if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return null;
    const x = Number(s.replace(',', '.'));
    return Number.isFinite(x) ? x : null;
  };
  // The power slider: drags the layer's power, the typed field follows
  let powerRaf = 0;
  root.addEventListener('input', (e) => {
    const r = e.target.closest('[data-powerrange]');
    if (!r) return;
    const L = layerById(r.dataset.powerrange);
    if (!L) return;
    L.power = pct(+r.value, 0);
    const f = root.querySelector(`input.ncl-input[data-k="power"][data-layer="${L.id}"]`);
    if (f) { f.value = L.power; f.removeAttribute('aria-invalid'); }
    const bar = root.querySelector(`[data-powerbar="${L.id}"]`);
    if (bar) { bar.querySelector('label').textContent = `${L.power}% = S${sAt(L.power)}`; bar.querySelector('.ncl-power i').style.width = `${L.power}%`; }
    refreshSaveLines();
    if (!powerRaf) powerRaf = requestAnimationFrame(() => { powerRaf = 0; redraw(); });
  });
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-file]')) return openFile(t.files[0]);
    if (t.dataset.text === 'material') { S.t.material = t.value.trim(); rememberTest(); return; }
    if (t.dataset.lmat) { const L = layerById(t.dataset.lmat); L.matId = t.value || null; S.focus = L.id; applyMat([L]); return changed(); }
    if (!t.matches('input.ncl-input')) return;
    const v = parse(t);
    if (v === null) {
      t.setAttribute('aria-invalid', 'true');
      return flash(unitValueProblem(t.value) || `“${t.value}” isn’t a number${t.dataset.unit ? ' or a length like 1/4" or 6mm' : ''}.`);
    }
    t.removeAttribute('aria-invalid');
    if (t.dataset.t) return testField(t, v);
    if (t.dataset.save) return saveField(t, v);
    if (t.dataset.own === 'cutFocus') {
      const mm = Math.max(-20, Math.min(10, Math.round(N.units.toMm(v, S.units) * 100) / 100));
      t.value = plain(mm, S.units === 'in' ? 3 : 2);
      if (mm === cutOff()) return;
      return saveOwnPoint('cutFocus', mm).then(() => (S.view === 'test' ? render() : changed()), (e) => flash(`Couldn’t save the cut focus: ${e.message}`));
    }
    if (t.dataset.own === 'framePower') {
      const pct = Math.max(0, Math.min(FRAME_MAX, Math.round(v * 10) / 10));
      t.value = pct;
      if (pct === framePct()) return;
      return saveOwnPoint('framePower', pct).then(() => render(), (e) => flash(`Couldn’t save the frame power: ${e.message}`));
    }
    if (t.dataset.k) {
      const L = layerById(t.dataset.layer);
      if (t.dataset.k === 'speed') L.speed = Math.max(1, speedIn(v));
      if (t.dataset.k === 'power') L.power = pct(v, 0);
      if (t.dataset.k === 'passes') L.passes = Math.max(1, Math.min(20, Math.round(v)));
      if (t.dataset.k === 'interval') L.interval = Math.max(0.02, N.units.toMm(v, S.units));
      if (t.dataset.k === 'angle') L.angle = ((v % 180) + 180) % 180;
      if (t.dataset.k === 'overscan') {
        L.overscan = Math.max(0, N.units.toMm(v, S.units)); L.overscanAuto = false;
        const lab = t.closest('.ncl-field')?.querySelector('label');
        if (lab) lab.innerHTML = `Overscan <span class="ncl-u">${U()}</span>${overscanTail(L)}`;
      }
      if (t.dataset.k === 'speed' || t.dataset.k === 'angle') {
        autoOverscan(L);
        const os = root.querySelector(`input[data-layer="${L.id}"][data-k="overscan"]`);
        if (os && os !== t) os.value = plain(L.overscan, S.units === 'in' ? 3 : 2);
      }
      if (t.dataset.k === 'tabCount') L.tabs.count = Math.max(1, Math.min(12, Math.round(v)));
      if (t.dataset.k === 'tabWidth') L.tabs.width = Math.max(0.2, Math.min(20, N.units.toMm(v, S.units)));
      if (t.dataset.k === 'tabPower') L.tabs.power = Math.max(0, Math.min(100, v));
      t.value = { tabCount: () => L.tabs.count, tabWidth: () => plain(L.tabs.width, S.units === 'in' ? 3 : 2), tabPower: () => L.tabs.power,
        speed: () => speedOut(L.speed), power: () => L.power, passes: () => L.passes, angle: () => L.angle,
        interval: () => plain(L.interval, S.units === 'in' ? 4 : 2), overscan: () => plain(L.overscan, S.units === 'in' ? 3 : 2) }[t.dataset.k]();
      return redraw();
    }
    if (t.dataset.size && v > 0) {
      const [aw, ah] = artSize(), mm = N.units.toMm(v, S.units);
      const rot = S.place.rot % 180 !== 0;
      const keyX = (t.dataset.size === 'w') !== rot;           // which art axis this edits
      const s = mm / (keyX ? aw : ah);
      if (S.place.lock) S.place.sx = S.place.sy = Math.sign(s) * Math.abs(s);
      else if (keyX) S.place.sx = s; else S.place.sy = s;
      return redraw();
    }
    if (t.dataset.pos && v !== null) {
      const b = S.job.bounds, moved = S.place.origin !== 'bed';
      if (moved) { [S.place.bx, S.place.by] = workToBed(...N.anchorOf(b, S.place.anchor)); S.place.origin = 'bed'; }
      if (t.dataset.pos === 'x') S.place.bx = N.units.toMm(v, S.units); else S.place.by = N.units.toMm(v, S.units);
      redraw();
      // "Start from" now reads Bed corner: redraw it after the focus has moved on (Tab)
      if (moved) setTimeout(render);
    }
  });

  // After a typed or stepped value: the job and what shows it, without
  // rebuilding the fields (the focus, Tab and the - + buttons stay put).
  // the layers' Save to preset lines, after a field or the slider changes
  const refreshSaveLines = () => { for (const L of S.layers || []) { const el = root.querySelector(`[data-saveline="${L.id}"]`); if (el) el.innerHTML = layerSaveLine(L); } };
  function redraw() {
    refreshSaveLines();
    refreshJob();
    if (S.step === 2) {
      for (const L of S.layers) {
        const f = root.querySelector(`[data-powerbar="${L.id}"]`);
        if (!f) continue;
        f.querySelector('label').textContent = `${L.power}% = S${sAt(L.power)}`;
        f.querySelector('.ncl-power i').style.width = `${L.power}%`;
        const r = f.querySelector('[data-powerrange]');
        if (r && document.activeElement !== r) r.value = Math.round(L.power);
      }
      drawArt(root.querySelector('[data-art]'), { focus: S.focus, material: true });
    }
    if (S.step === 3) { drawBed(); updatePlaceFields(); }
    const note = root.querySelector('.ncl-foot-note');
    if (note) note.textContent = footNote();
    steppers?.refresh();
  }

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
      S.place.bx = Math.round((ax0 + p[0] - start[0]) * 2) / 2; S.place.by = Math.round((ay0 + p[1] - start[1]) * 2) / 2;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; refreshJob(); drawBed(); updatePlaceFields(); });
    };
    const up = () => { svgEl.removeEventListener('pointermove', move); svgEl.removeEventListener('pointerup', up); svgEl.removeEventListener('pointercancel', up); render(); };
    svgEl.addEventListener('pointermove', move);
    svgEl.addEventListener('pointerup', up);
    svgEl.addEventListener('pointercancel', up);
  }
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
  // The height framing traces at: the focus height when programs go there
  // (Go to focus Z first), as the job's engraving would; else where it is
  const frameZ = () => { const z = S.view === 'test' ? (isFocus() ? null : testFocusZ()) : focusZ(); return Number.isFinite(z) ? z : null; };
  // Whether framing turns the beam on: then the button must be held
  const frameFires = () => S.m.laserMode !== false && framePct() > 0;
  const HOLD_MS = 1000;
  const hold = { t0: 0, raf: 0, done: 0 };
  const holdPaint = (f) => root.querySelectorAll('[data-act="frame"][data-hold]').forEach((b) => b.style.setProperty('--hold', String(f)));
  function holdStop() { cancelAnimationFrame(hold.raf); hold.t0 = 0; holdPaint(0); }
  function holdStart() {
    if (hold.t0 || S.framing) return;
    hold.t0 = performance.now();
    const tick = () => {
      if (!hold.t0) return;
      const f = Math.min(1, (performance.now() - hold.t0) / HOLD_MS);
      holdPaint(f);
      if (f >= 1) { holdStop(); hold.done = Date.now(); frame(); return; }
      hold.raf = requestAnimationFrame(tick);
    };
    hold.raf = requestAnimationFrame(tick);
  }
  root.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-act="frame"][data-hold]'); if (b && !b.disabled && e.button === 0) holdStart(); });
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, holdStop);
  root.addEventListener('pointerout', (e) => { if (hold.t0 && e.target.closest('[data-act="frame"]') && !e.target.closest('[data-act="frame"]').contains(e.relatedTarget)) holdStop(); });
  root.addEventListener('keydown', (e) => { const b = e.target.closest?.('[data-act="frame"][data-hold]'); if (b && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (!e.repeat && !b.disabled) holdStart(); } });
  root.addEventListener('keyup', (e) => { if (e.target.closest?.('[data-act="frame"][data-hold]') && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); holdStop(); } });
  async function frame() {
    await readMachine();
    if (!/idle/i.test(S.m.status)) return flash(`The machine is ${S.m.status || 'busy'}. Frame when it is idle.`);
    if (S.view === 'test') buildTest();
    const b = (S.view === 'test' ? S.tjob : S.job).bounds;
    const f3 = (v) => (Math.round(v * 1000) / 1000).toString();
    const corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [b.x0, b.y0]];
    await readLaser();
    const block = laserBlock();
    if (block) { render(); return flash(block); }
    const sure = S.machine && (S.machine.spindles.length < 2 || N.laser.laserSelected(S.machine, S.ncs, S.m.raw) === true);
    const beam = S.m.laserMode && sure && framePct() > 0 ? sAt(framePct()) : 0;
    const back = ['laser', 'cross'].includes(S.view === 'test' ? S.t.origin : S.place.origin) && S.m.wpos ? [S.m.wpos[0], S.m.wpos[1]] : null;
    // At the engrave (focus) height when programs go there: up to ncSender's
    // Safe Z ($SAFEZ) before moving over, down to the focus height at the start
    const fz = frameZ();
    S.framing = true; render(); watchMachine(true);
    try {
      await send('G90 G21');
      if (fz != null) await send('$SAFEZ');
      await send(`G0 X${f3(corners[0][0])} Y${f3(corners[0][1])}`);
      if (fz != null) await send(`G0 Z${f3(fz)}`);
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

  // A short message at the bottom. Drawn on its own, not by render(), so a
  // field with a mistake keeps its text, its red frame and the focus.
  function flash(text) {
    S.toast = text;
    showToast();
    setTimeout(() => { if (S.toast === text) { S.toast = ''; showToast(); } }, 3200);
  }
  function showToast() {
    let el = root.querySelector('.ncl-toast');
    if (!S.toast) return el?.remove();
    if (!el) { el = document.createElement('div'); el.className = 'ncl-toast'; el.setAttribute('role', 'status'); root.appendChild(el); }
    el.textContent = S.toast;
  }
  const programName = () => (S.view === 'test' ? (isFocus() ? `ncLaser focus ladder ${testOp().lines} lines` : isThrough() ? `ncLaser cut-through ${testOp().power}pct ${S.tbuilt?.passesList?.length || ''}x${testOp().rows}` : `ncLaser test ${S.t.op} ${testOp().cols}x${testOp().rows}`) : (S.file?.name || 'artwork').replace(/\.[^.]+$/, '')) + '.nc';
  function program() {
    const testing = S.view === 'test';
    if (testing) buildTest(); else refreshJob();
    const p = profile(), r = range();
    return N.gcode(testing ? S.tjob : S.job, {
      name: testing ? testTitle() : S.file?.name, sMin: r.sMin, sMax: r.sMax, air: S.air ? airOut() : '', airName: S.air ? airName() : '',
      laser: { name: p?.name || '', spindle: spindle()?.num || 0 },
      focusZ: testing ? testFocusZ() : focusZ(), imperial: S.units === 'in',
      zUp: testing && isFocus() && !ladderAbs(),
      // not starting where the head is (work zero, a bed point): it may be parked
      // a ladder from a Lowest Z too: it goes to its heights, so over the start first
      travelFirst: testing ? (isFocus() ? ladderAbs() : true) && S.t.origin !== 'laser' : !['laser', 'cross'].includes(S.place.origin),
      cutOffset: testing && isFocus() ? 0 : cutOff(),
    });
  }
  async function loadProgram(btn) {
    if (S.loading) return;
    btn.disabled = true; S.loading = true;
    try {
      await readLaser(); await readMachine();
      if (S.view === 'test') buildTest(); else refreshJob();
      if (S.view === 'test' && isFocus() && !ladderAbs() && !atZ0()) { render(); throw new Error(S.m.wpos ? 'put the laser at Z0 first: the ladder only moves up from there' : 'the laser’s Z isn’t known: connect ncSender, put the laser at Z0, then load'); }
      if (!S.fwOk) throw new Error('couldn’t read the controller’s settings to check the laser: try again');
      if (/run|hold|jog|home|door/i.test(S.m.status)) throw new Error(`the machine is ${S.m.status}`);
      const block = laserBlock();
      if (block) { render(); throw new Error(block); }
      if (offBed((S.view === 'test' ? S.tjob : S.job).reach)) { render(); throw new Error('the job runs off the bed'); }
      const name = programName(), content = program(), saving = saveOn();
      // the free File Manager name is looked up while the program loads
      const pathLookup = saving ? freePath(name).catch((err) => err) : null;
      const res = await api.post('/api/gcode-files/load-temp', { filename: name, content });
      if (!res.ok) throw new Error(`ncSender said ${res.status}`);
      // the test loaded (its fingerprint), saved now: the dialog closes next
      if (S.view === 'test' && !isOffset()) { S.t.burned = testSig(); await store.save('testSig', S.t.burned); }
      // saved before closing: a save still in flight would be dropped
      if (saving) {
        try {
          const path = await pathLookup;
          if (path instanceof Error) throw path;
          const sv = await api.post('/api/gcode-files/file/save', { path, content });
          if (!sv.ok) throw new Error(`save failed (${sv.status})`);
        } catch (err) { alert(`The program was loaded, but saving it to File Manager failed: ${err.message}`); }
      }
      close();
    } catch (e) {
      btn.disabled = false;
      flash(`Couldn’t load the program: ${e.message}`);
    } finally { S.loading = false; }
  }
  // Save to File Manager (ncLaser's settings, saveToFiles): each Load also
  // saves the program to File Manager › ncLaser, as QuickCut's switch does
  const saveOn = () => S.own?.saveToFiles === true;
  const saveSwitch = () => `<label class="ncl-save-sw" title="Also save each loaded program to File Manager › ncLaser"><span>Save to File Manager</span><button class="ncl-toggle" type="button" role="switch" aria-checked="${saveOn()}" aria-label="Save to File Manager" data-act="savefiles"></button></label>`;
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
  window.__nclaser = { S, sim, program, buildTest };
}
