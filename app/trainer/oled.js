// The seeker's 128x64 SSD1306 screen. Gfx + renderOled are copied from tools/oled_sim/index.html, which is a
// line-for-line port of firmware/seeker/display.cpp renderOled(): the trainer shows the real seeker screens.
// paintOled() draws the 1-bit buffer as glowing pixels on a canvas (used both by the HUD and the in-world texture).
import {FONT} from './oled_font.js';

export const W = 128;
export const H = 64;

export class Gfx {
  constructor() { this.px = new Uint8Array(W * H); this.cx = 0; this.cy = 0; this.size = 1; this.color = 1; }
  fillScreen(c) { this.px.fill(c); }
  pixel(x, y, c) { if (x >= 0 && x < W && y >= 0 && y < H) this.px[y * W + x] = c; }
  fillRect(x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.pixel(i, j, c); }
  hline(x, y, w, c) { this.fillRect(x, y, w, 1, c); }
  vline(x, y, h, c) { this.fillRect(x, y, 1, h, c); }
  drawRect(x, y, w, h, c) { this.hline(x, y, w, c); this.hline(x, y + h - 1, w, c); this.vline(x, y, h, c); this.vline(x + w - 1, y, h, c); }
  circleHelper(x0, y0, r, corner, c) {
    let f = 1 - r, ddx = 1, ddy = -2 * r, x = 0, y = r;
    while (x < y) {
      if (f >= 0) { y--; ddy += 2; f += ddy; }
      x++; ddx += 2; f += ddx;
      if (corner & 4) { this.pixel(x0 + x, y0 + y, c); this.pixel(x0 + y, y0 + x, c); }
      if (corner & 2) { this.pixel(x0 + x, y0 - y, c); this.pixel(x0 + y, y0 - x, c); }
      if (corner & 8) { this.pixel(x0 - y, y0 + x, c); this.pixel(x0 - x, y0 + y, c); }
      if (corner & 1) { this.pixel(x0 - y, y0 - x, c); this.pixel(x0 - x, y0 - y, c); }
    }
  }
  drawRoundRect(x, y, w, h, r, c) {
    this.hline(x + r, y, w - 2 * r, c); this.hline(x + r, y + h - 1, w - 2 * r, c);
    this.vline(x, y + r, h - 2 * r, c); this.vline(x + w - 1, y + r, h - 2 * r, c);
    this.circleHelper(x + r, y + r, r, 1, c); this.circleHelper(x + w - r - 1, y + r, r, 2, c);
    this.circleHelper(x + w - r - 1, y + h - r - 1, r, 4, c); this.circleHelper(x + r, y + h - r - 1, r, 8, c);
  }
  fillTriangle(x0, y0, x1, y1, x2, y2, c) {
    let a, b, y, last;
    if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; }
    if (y1 > y2) { [y2, y1] = [y1, y2]; [x2, x1] = [x1, x2]; }
    if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; }
    if (y0 === y2) { a = b = x0; if (x1 < a) a = x1; else if (x1 > b) b = x1; if (x2 < a) a = x2; else if (x2 > b) b = x2; this.hline(a, y0, b - a + 1, c); return; }
    const dx01 = x1 - x0, dy01 = y1 - y0, dx02 = x2 - x0, dy02 = y2 - y0, dx12 = x2 - x1, dy12 = y2 - y1;
    let sa = 0, sb = 0;
    last = y1 === y2 ? y1 : y1 - 1;
    for (y = y0; y <= last; y++) { a = x0 + Math.trunc(sa / dy01); b = x0 + Math.trunc(sb / dy02); sa += dx01; sb += dx02; if (a > b) [a, b] = [b, a]; this.hline(a, y, b - a + 1, c); }
    sa = dx12 * (y - y1); sb = dx02 * (y - y0);
    for (; y <= y2; y++) { a = x1 + Math.trunc(sa / dy12); b = x0 + Math.trunc(sb / dy02); sa += dx12; sb += dx02; if (a > b) [a, b] = [b, a]; this.hline(a, y, b - a + 1, c); }
  }
  setCursor(x, y) { this.cx = x; this.cy = y; }
  setTextSize(s) { this.size = s; }
  setTextColor(c) { this.color = c; }
  print(v) {
    for (const ch of String(v)) {
      if (ch === '\n') { this.cx = 0; this.cy += this.size * 8; continue; }
      if (this.cx + this.size * 6 > W) { this.cx = 0; this.cy += this.size * 8; }
      const code = ch.charCodeAt(0) & 0xff, s = this.size;
      for (let i = 0; i < 5; i++) {
        let line = FONT[code * 5 + i];
        for (let j = 0; j < 8; j++, line >>= 1) if (line & 1) this.fillRect(this.cx + i * s, this.cy + j * s, s, s, this.color);
      }
      this.cx += 6 * s;
    }
  }
}

const FW_VERSION = '0.2.0';
function header(g, m, title) {
  g.fillRect(0, 0, 128, 11, 1); g.setTextColor(0); g.setTextSize(1);
  g.setCursor(2, 2); g.print(title);
  const st = `${m.gpsQ >= 2 ? 'GPS' : 'gps'} ${m.lora ? 'LR' : '--'} ${m.radio}`;
  g.setCursor(128 - 6 * st.length - 2, 2); g.print(st);
  g.setTextColor(1);
}
/** m: the firmware's UiModel (screen 'boot' | 'scan' | 'track' | 'found'). */
export function renderOled(g, m) {
  g.fillScreen(0);
  switch (m.screen) {
    case 'scan':
      header(g, m, 'SCAN');
      g.setTextSize(3); g.setCursor(2, 16); g.print(m.devices);
      g.setTextSize(1); g.setCursor(2, 42); g.print(m.devices === 1 ? 'phone' : 'phones');
      g.setCursor(2, 54); g.print(`naive ${m.naive}`);
      g.drawRoundRect(56, 15, 70, 46, 3, 1);
      g.setCursor(61, 19); g.print('closest');
      if (m.devices) { g.setTextSize(2); g.setCursor(61, 31); g.print(m.bestId); g.setTextSize(1); g.setCursor(61, 50); g.print(`${m.bestRssi}dBm`); }
      else { g.setCursor(61, 35); g.print('listening'); }
      if (m.findMy) { g.setCursor(98, 31); g.print('FM'); }
      break;
    case 'track': {
      header(g, m, `TRACK #${m.trackId}`);
      g.setTextSize(2); g.setCursor(2, 15);
      // firmware: verify-at-desk shows PATROL until the handheld is inside the alert's area (VERIFY_AREA_RSSI)
      const goSeat = m.trackId === 'VFY' && !m.inArea;
      g.print(goSeat ? 'PATROL' : m.lost ? 'LOST' : (m.trend > 0 ? 'HOTTER' : (m.trend < 0 ? 'COLDER' : 'STEADY')));
      g.setTextSize(1);
      g.setCursor(2, 34); g.print(`${m.rssi}dBm  ~${m.dmin.toFixed(0)}-${m.dmax.toFixed(0)} m`);
      g.drawRect(2, 45, 124, 10, 1);
      g.fillRect(4, 47, Math.trunc(120 * m.level / 100), 6, 1);
      g.setCursor(2, 56); g.print(m.muted ? 'muted' : 'FAR');
      g.setCursor(104, 56); g.print('NEAR');
      if (!m.lost && m.trend !== 0) {
        const x = 112, y = 22;
        if (m.trend > 0) g.fillTriangle(x, y - 8, x - 8, y + 6, x + 8, y + 6, 1);
        else g.fillTriangle(x, y + 8, x - 8, y - 6, x + 8, y - 6, 1);
      }
      break;
    }
    case 'found':
      header(g, m, 'FIND MARKED');
      g.setTextSize(2); g.setCursor(2, 20); g.print(`SPOT ${m.spot}`);
      g.setTextSize(1); g.setCursor(2, 46); g.print(m.foundMsg || '');
      break;
    default:
      g.setTextSize(2); g.setCursor(4, 16); g.print('RubbleSeek');
      g.setTextSize(1); g.setCursor(4, 40); g.print('v' + FW_VERSION);
  }
}

/** Paint the 1-bit buffer as lit pixels (4x4 cells, soft glow), like the OLED simulator. Canvas: 512 x 256. */
export function paintOled(ctx, px, off) {
  const o = off.getContext('2d');
  o.clearRect(0, 0, 512, 256);
  o.fillStyle = '#e6f3ff';
  for (let y = 0; y < H; y++) {
    let run = -1;
    for (let x = 0; x <= W; x++) {
      const on = x < W && px[y * W + x];
      if (on && run < 0) run = x;
      if (!on && run >= 0) {
        // one rect per horizontal run, then the cell gaps are cut out below (fast on phones)
        o.fillRect(run * 4, y * 4, (x - run) * 4 - 0.5, 3.5);
        run = -1;
      }
    }
  }
  // cell grid: thin dark gaps between columns
  o.globalCompositeOperation = 'destination-out';
  o.fillStyle = 'rgba(0,0,0,.55)';
  for (let x = 1; x < W; x++) o.fillRect(x * 4 - 0.5, 0, 0.5, 256);
  o.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#030405';
  ctx.fillRect(0, 0, 512, 256);
  ctx.globalAlpha = 0.5;
  ctx.filter = 'blur(3px)';
  ctx.drawImage(off, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.drawImage(off, 0, 0);
}
