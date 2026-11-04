// The burn played back on a canvas: finished moves are drawn once onto an
// off-screen "material" layer, so a 200 000-move engrave plays as smoothly as
// a few cuts. Seeking back redraws up to the new time.
export class Sim {
  constructor() { this.rate = 10; this.t = 0; this.total = 0; this.playing = false; this.spans = []; this.raf = 0; }

  attach(canvas, job, { layers, onFrame }) {
    this.stop();
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.onFrame = onFrame;
    this.job = job; this.layers = layers;
    // Flatten to arrays: from, to, start time, end time, power, layer
    const moves = [];
    let pos = null, t = 0;
    this.spans = [];
    const rate = job.rapid || 5000;
    job.layers.forEach(({ L, moves: ms }, li) => {
      const t0 = t;
      for (const m of ms) {
        if (pos) {
          const d = Math.hypot(m.x - pos[0], m.y - pos[1]);
          const dt = (d / (m.r ? rate : m.f)) * 60;
          moves.push({ ax: pos[0], ay: pos[1], bx: m.x, by: m.y, t0: t, t1: t + dt, p: m.r ? -1 : m.p, li });
          t += dt;
        }
        pos = [m.x, m.y];
      }
      this.spans.push({ L, t0, t1: t });
    });
    this.moves = moves; this.total = job.stats.seconds || t;
    this.t = 0; this.drawn = 0;
    this.off = document.createElement('canvas');
    this.resize(true);
    this.play();
    const loop = (now) => {
      if (!canvas.isConnected) return this.stop();
      const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
      this.last = now;
      if (this.playing) { this.t = Math.min(this.total, this.t + dt * this.rate); if (this.t >= this.total) this.playing = false; }
      this.frame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  play() { if (this.t >= this.total) this.seek(0); this.playing = true; this.last = 0; }
  pause() { this.playing = false; }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  seek(t) { this.t = Math.max(0, Math.min(this.total, t)); if (this.t < this.drawnT) this.clearBurn(); this.frame(); }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.playing = false; }

  resize(force) {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!force && c.width === Math.round(W * dpr) && c.height === Math.round(H * dpr)) return;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    this.off.width = c.width; this.off.height = c.height;
    const b = this.job.bounds, pad = 0.08;
    const s = Math.min(W / (b.w * (1 + 2 * pad) || 1), H / (b.h * (1 + 2 * pad) || 1));
    this.s = s * dpr;
    this.ox = (c.width - b.w * this.s) / 2 - b.x0 * this.s;
    this.oy = (c.height + b.h * this.s) / 2 + b.y0 * this.s;
    this.clearBurn();
  }
  X(x) { return this.ox + x * this.s; }
  Y(y) { return this.oy - y * this.s; }

  clearBurn() {
    const o = this.off.getContext('2d'), b = this.job.bounds, css = getComputedStyle(this.canvas);
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, this.off.width, this.off.height);
    const m = 4 * (window.devicePixelRatio || 1);
    o.fillStyle = css.getPropertyValue('--ncl-material').trim() || '#d9c3a0';
    o.beginPath();
    o.roundRect(this.X(b.x0) - m * 3, this.Y(b.y1) - m * 3, b.w * this.s + m * 6, b.h * this.s + m * 6, m * 2);
    o.fill();
    this.burn = css.getPropertyValue('--ncl-burn').trim() || '#3b2a1c';
    this.drawn = 0; this.drawnT = 0;
  }

  // Draw every move finished by time t onto the material layer
  burnTo(t) {
    const o = this.off.getContext('2d'), mv = this.moves, dpr = window.devicePixelRatio || 1;
    o.lineCap = 'round'; o.strokeStyle = this.burn;
    let i = this.drawn;
    while (i < mv.length && mv[i].t1 <= t) {
      const m = mv[i++];
      if (m.p <= 0) continue;
      const L = this.job.layers[m.li].L;
      o.globalAlpha = Math.min(1, 0.25 + m.p * 0.8);
      o.lineWidth = L.mode === 'Fill' ? Math.max(0.6 * dpr, (L.interval || 0.1) * this.s * 1.1) : Math.max(0.8 * dpr, (L.role === 'cut' ? 0.25 : 0.15) * this.s);
      o.beginPath(); o.moveTo(this.X(m.ax), this.Y(m.ay)); o.lineTo(this.X(m.bx), this.Y(m.by)); o.stroke();
    }
    o.globalAlpha = 1;
    this.drawn = i; this.drawnT = t;
    return i;
  }

  frame() {
    if (!this.canvas) return;
    this.resize(false);
    const c = this.ctx, t = this.t, dpr = window.devicePixelRatio || 1;
    const i = this.burnTo(t);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.off, 0, 0);
    // the move in progress
    const m = this.moves[i];
    let hx, hy, on = false;
    if (m && t > m.t0) {
      const f = Math.min(1, (t - m.t0) / Math.max(1e-9, m.t1 - m.t0));
      hx = m.ax + (m.bx - m.ax) * f; hy = m.ay + (m.by - m.ay) * f;
      on = m.p > 0 && t < this.total;
      c.lineCap = 'round';
      if (m.p > 0) {
        const L = this.job.layers[m.li].L;
        c.strokeStyle = this.burn; c.globalAlpha = Math.min(1, 0.25 + m.p * 0.8);
        c.lineWidth = L.mode === 'Fill' ? Math.max(0.6 * dpr, (L.interval || 0.1) * this.s * 1.1) : Math.max(0.8 * dpr, (L.role === 'cut' ? 0.25 : 0.15) * this.s);
      } else {
        c.setLineDash([3 * dpr, 4 * dpr]); c.strokeStyle = getComputedStyle(this.canvas).getPropertyValue('--color-text-secondary') || '#93a2b4'; c.lineWidth = dpr;
      }
      c.beginPath(); c.moveTo(this.X(m.ax), this.Y(m.ay)); c.lineTo(this.X(hx), this.Y(hy)); c.stroke();
      c.setLineDash([]); c.globalAlpha = 1;
    } else if (m) { hx = m.ax; hy = m.ay; }
    else { const last = this.moves[this.moves.length - 1]; if (last) { hx = last.bx; hy = last.by; } }
    if (hx !== undefined) {
      const x = this.X(hx), y = this.Y(hy), r = 26 * dpr;
      if (on) {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.12, 'rgba(255,59,107,.9)'); g.addColorStop(1, 'rgba(255,59,107,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,200,215,.85)';
        for (let k = 0; k < 3; k++) { const a = Math.random() * Math.PI * 2, d = (4 + Math.random() * 10) * dpr; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.5 * dpr, 1.5 * dpr); }
      }
      const accent = getComputedStyle(this.canvas).getPropertyValue('--color-accent').trim() || '#1abc9c';
      c.strokeStyle = accent; c.lineWidth = 2 * dpr;
      c.beginPath(); c.arc(x, y, 9 * dpr, 0, Math.PI * 2); c.stroke();
      c.beginPath();
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { c.moveTo(x + dx * 5 * dpr, y + dy * 5 * dpr); c.lineTo(x + dx * 14 * dpr, y + dy * 14 * dpr); }
      c.stroke();
    }
    const span = this.spans.find((sp) => t >= sp.t0 && t <= sp.t1) || this.spans[this.spans.length - 1];
    this.onFrame?.(t, this.total, span);
  }
}
