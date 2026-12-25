// Screenshot renderer without a browser: runs the game's own script with a
// recording 2D-context stub for a staged ?shot= scene, advancing a few
// simulated seconds, and prints the draw ops as JSON for tools/raster.py.
// Usage: node tools/render-shots.mjs <title|village|beacon|night> > ops.json
import { readFileSync } from 'node:fs';
const scene = process.argv[2] || 'title';
const html = readFileSync(new URL('../game/index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
let ops = [];
class Grad { constructor(type, coords) { this.type = type; this.coords = coords; this.stops = []; }
  addColorStop(o, c) { this.stops.push([o, c]); } }
class Ctx {
  constructor() { this.tx = 0; this.ty = 0; this.sx = 1; this.sy = 1; this.stack = [];
    this.path = []; this.sub = null; this.fillStyle = '#000'; this.strokeStyle = '#000';
    this.lineWidth = 1; this.globalAlpha = 1; this.font = '10px Georgia'; this.textAlign = 'left'; }
  pt(x, y) { return [x * this.sx + this.tx, y * this.sy + this.ty]; }
  save() { this.stack.push({ ...this, path: this.path, sub: this.sub }); }
  restore() { const s = this.stack.pop(); if (s) Object.assign(this, s); }
  translate(x, y) { this.tx += x * this.sx; this.ty += y * this.sy; }
  scale(x, y) { this.sx *= x; this.sy *= y; }
  rotate() {}
  createLinearGradient(x0, y0, x1, y1) { return new Grad('linear', [...this.pt(x0, y0), ...this.pt(x1, y1)]); }
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return new Grad('radial', [...this.pt(x0, y0), r0, ...this.pt(x1, y1), r1]); }
  style(s) { return s instanceof Grad ? { grad: s.type, coords: s.coords, stops: s.stops } : s; }
  beginPath() { this.path = []; this.sub = null; }
  moveTo(x, y) { this.sub = [this.pt(x, y)]; this.path.push(this.sub); }
  lineTo(x, y) { if (!this.sub) this.moveTo(x, y); else this.sub.push(this.pt(x, y)); }
  quadraticCurveTo(cx, cy, x, y) { const p0 = this.sub[this.sub.length - 1], c = this.pt(cx, cy), p1 = this.pt(x, y);
    for (let i = 1; i <= 10; i++) { const t = i / 10;
      this.sub.push([(1-t)*(1-t)*p0[0] + 2*(1-t)*t*c[0] + t*t*p1[0],
                     (1-t)*(1-t)*p0[1] + 2*(1-t)*t*c[1] + t*t*p1[1]]); } }
  arc(x, y, r, a0, a1) { this.ellipse(x, y, r, r, 0, a0, a1); }
  ellipse(x, y, rx, ry, rot, a0, a1) { const steps = Math.max(10, Math.min(44, Math.round(Math.abs(a1 - a0) * 12)));
    for (let i = 0; i <= steps; i++) { const a = a0 + (a1 - a0) * i / steps;
      const px = x + Math.cos(a) * rx, py = y + Math.sin(a) * ry;
      if (i === 0 && !this.sub) this.moveTo(px, py); else this.lineTo(px, py); } }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  roundRect(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2);
    this.moveTo(x + r, y); this.lineTo(x + w - r, y); this.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    this.lineTo(x + w, y + h - r); this.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    this.lineTo(x + r, y + h); this.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    this.lineTo(x, y + r); this.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5); this.closePath(); }
  closePath() { if (this.sub && this.sub.length) this.sub.push(this.sub[0]); }
  clip() {}
  fill() { ops.push({ op: 'fill', path: this.path, style: this.style(this.fillStyle), alpha: this.globalAlpha }); }
  stroke() { ops.push({ op: 'stroke', path: this.path, style: this.style(this.strokeStyle),
    alpha: this.globalAlpha, width: this.lineWidth }); }
  fillRect(x, y, w, h) { ops.push({ op: 'fill', alpha: this.globalAlpha, style: this.style(this.fillStyle),
    path: [[this.pt(x, y), this.pt(x + w, y), this.pt(x + w, y + h), this.pt(x, y + h)]] }); }
  strokeRect(x, y, w, h) { this.beginPath(); this.rect(x, y, w, h); this.stroke(); }
  clearRect() { ops = []; }
  measureText(t) { const size = parseFloat((this.font.match(/([\d.]+)px/) || [0, 10])[1]);
    return { width: String(t).length * size * 0.52 }; }
  fillText(t, x, y) { const size = parseFloat((this.font.match(/([\d.]+)px/) || [0, 10])[1]);
    ops.push({ op: 'text', text: String(t), at: this.pt(x, y), size,
      bold: /bold/.test(this.font), italic: /italic/.test(this.font),
      align: this.textAlign, style: this.style(this.fillStyle), alpha: this.globalAlpha }); }
}
const ctx = new Ctx();
const canvas = { getContext: () => ctx, addEventListener: () => {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 600 }) };
globalThis.document = { getElementById: () => canvas };
globalThis.window = globalThis;
globalThis.location = { search: '?shot=' + scene, reload: () => {} };
globalThis.addEventListener = () => {};
let frameCb = null;
globalThis.requestAnimationFrame = cb => { frameCb = cb; };
globalThis.performance = { now: () => 0 };
eval(js);
// advance ~2.4 simulated seconds so animations settle, keep only last frame
for (let i = 1; i <= 144; i++) { const cb = frameCb; frameCb = null; cb(i * 16.7); }
process.stdout.write(JSON.stringify(ops));
