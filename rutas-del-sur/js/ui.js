// Interfaz: controles táctiles/teclado, HUD, minimapa, mapa completo, paneles y avisos.
import { edges, rivers, roadsNear, STEP } from './network.js';
import { CITY_LIST, CITY, proj, unproj, LAKE_LIST, clamp, S } from './geo.js';
import { SEA } from './data.js';

const $ = (id) => document.getElementById(id);
export { $ };

// ---------------- entrada ----------------
export const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, camDX: 0, camDY: 0, camActive: false };
const keys = {};
let steerTouch = null, mode = 'botones';
export function setSteerMode(m) {
  mode = m;
  $('steerZone').classList.toggle('hidden', m !== 'volante');
  $('steerBtns').classList.toggle('hidden', m !== 'botones');
  $('bCenter').classList.toggle('hidden', m !== 'inclinar');
  if (m === 'inclinar') { tilt.neutral = null; startTilt(); }
}
// ---- dirección por inclinación (acelerómetro: el celular como volante) ----
export const tilt = { on: false, granted: null, neutral: null, raw: null, angle: 0, sens: 1, last: 0 };
function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
  return a * Math.PI / 180;
}
function onMotion(e) {
  const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
  const a = screenAngle();
  // vector de gravedad en coordenadas de pantalla
  const sx = g.x * Math.cos(a) - g.y * Math.sin(a), sy = g.x * Math.sin(a) + g.y * Math.cos(a);
  if (Math.hypot(sx, sy) < 2.5) return; // celular casi acostado: no hay referencia
  const ang = Math.atan2(sx, sy);
  tilt.raw = ang; tilt.last = performance.now();
  if (tilt.neutral === null) tilt.neutral = ang;
  let d = ang - tilt.neutral; d = Math.atan2(Math.sin(d), Math.cos(d));
  tilt.angle = d;
}
// Debe llamarse desde un toque (iOS pide permiso sólo así)
export function requestTiltPermission() {
  const D = window.DeviceMotionEvent;
  if (D && typeof D.requestPermission === 'function') {
    return D.requestPermission().then(r => { tilt.granted = r !== 'denied'; if (tilt.granted) startTilt(); else toast('Sin permiso de movimiento. En iPhone: Ajustes › Safari › Movimiento y orientación.', 'bad', 6000); return tilt.granted; })
      .catch(() => { tilt.granted = false; return false; });
  }
  tilt.granted = true; startTilt(); return Promise.resolve(true);
}
export function needsTiltPermission() { const D = window.DeviceMotionEvent; return !!(D && typeof D.requestPermission === 'function') && tilt.granted !== true; }
function startTilt() {
  if (tilt.on) return;
  if (needsTiltPermission()) return;
  tilt.on = true; window.addEventListener('devicemotion', onMotion);
  setTimeout(() => { if (mode === 'inclinar' && !tilt.last) toast('No llegan datos del acelerómetro en este navegador. Usá los botones ◀ ▶.', 'bad', 6000); }, 2500);
}
export function centerTilt() { if (tilt.raw !== null) { tilt.neutral = tilt.raw; tilt.angle = 0; } toast('Volante centrado', '', 1200); }
function tiltSteer() {
  // ±30° de giro = volante a fondo; pequeña zona muerta; curva suave
  const dz = 0.035, full = 0.52 / (tilt.sens || 1);
  let v = tilt.angle;
  const s = Math.sign(v); v = Math.max(0, Math.abs(v) - dz) / (full - dz);
  v = Math.min(1, v); v = v * (0.55 + 0.45 * v);
  return -s * v;
}
function holdBtn(el, on, off) {
  const down = (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) { } el.classList.add('pressed'); on(); };
  const up = (e) => { e.preventDefault(); el.classList.remove('pressed'); off(); };
  el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
let gasHeld = false, brakeHeld = false, leftHeld = false, rightHeld = false;
export function initInput(cb) {
  holdBtn($('bGas'), () => gasHeld = true, () => gasHeld = false);
  holdBtn($('bBrake'), () => brakeHeld = true, () => brakeHeld = false);
  holdBtn($('bLeft'), () => leftHeld = true, () => leftHeld = false);
  holdBtn($('bRight'), () => rightHeld = true, () => rightHeld = false);
  const tap = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
  tap('bGear', cb.gear); tap('bCam', cb.camera); tap('bLights', cb.lights); tap('bMap', cb.map); tap('bMenu', cb.menu);
  tap('bCenter', centerTilt);
  tap('bHand', () => { input.handbrake = !input.handbrake; $('bHand').classList.toggle('on', input.handbrake); });
  holdBtn($('bHorn'), () => cb.horn(true), () => cb.horn(false));
  // volante deslizante
  const z = $('steerZone'), knob = $('steerKnob');
  z.addEventListener('pointerdown', (e) => { e.preventDefault(); try { z.setPointerCapture(e.pointerId); } catch (_) { } steerTouch = { id: e.pointerId, x0: e.clientX, w: z.clientWidth }; });
  z.addEventListener('pointermove', (e) => { if (!steerTouch || e.pointerId !== steerTouch.id) return; const v = clamp((e.clientX - steerTouch.x0) / (steerTouch.w * 0.32), -1, 1); input.steerRaw = v; knob.style.transform = `translateX(${v * steerTouch.w * 0.32}px)`; });
  const end = () => { steerTouch = null; input.steerRaw = 0; knob.style.transform = ''; };
  z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end);
  // cámara: arrastrar sobre la vista
  const v = $('view');
  let cam = null;
  v.addEventListener('pointerdown', (e) => { cam = { id: e.pointerId, x: e.clientX, y: e.clientY }; input.camActive = true; });
  v.addEventListener('pointermove', (e) => { if (!cam || e.pointerId !== cam.id) return; input.camDX += e.clientX - cam.x; input.camDY += e.clientY - cam.y; cam.x = e.clientX; cam.y = e.clientY; });
  const ce = () => { cam = null; input.camActive = false; };
  v.addEventListener('pointerup', ce); v.addEventListener('pointercancel', ce);
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return; keys[e.code] = true;
    if (e.code === 'KeyC') cb.camera(); if (e.code === 'KeyL') cb.lights(); if (e.code === 'KeyM') cb.map(); if (e.code === 'KeyR') cb.gear();
    if (e.code === 'KeyH') cb.horn(true); if (e.code === 'KeyE' || e.code === 'Enter') cb.action(); if (e.code === 'Escape') cb.menu();
    if (e.code === 'KeyP') { input.handbrake = !input.handbrake; $('bHand').classList.toggle('on', input.handbrake); }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyH') cb.horn(false); });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());
}
export function pollInput(dt) {
  const kUp = keys.ArrowUp || keys.KeyW, kDn = keys.ArrowDown || keys.KeyS;
  const kL = keys.ArrowLeft || keys.KeyA, kR = keys.ArrowRight || keys.KeyD;
  input.throttle = (gasHeld || kUp) ? Math.min(1, input.throttle + dt * 2.5) : 0;
  input.brake = (brakeHeld || kDn) ? Math.min(1, input.brake + dt * 4) : 0;
  if (keys.Space) input.brake = 1;
  let target = 0;
  if (mode === 'volante') target = input.steerRaw || 0;
  else if (mode === 'inclinar') target = tiltSteer();
  if (leftHeld || kL) target = -1; else if (rightHeld || kR) target = 1;
  const rate = (mode === 'botones' || kL || kR) ? 2.2 : 12;
  if (mode === 'botones' || kL || kR || leftHeld || rightHeld) {
    if (target === 0) input.steer *= Math.exp(-dt * 5);
    else input.steer = clamp(input.steer + Math.sign(target - input.steer) * Math.min(Math.abs(target - input.steer), dt * rate), -1, 1);
  } else input.steer += (target - input.steer) * Math.min(1, dt * rate);
}

// ---------------- avisos ----------------
export function toast(msg, kind = '', ms = 3800) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.innerHTML = msg;
  $('toasts').appendChild(t);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => { t.style.transition = 'opacity .5s'; t.style.opacity = 0; setTimeout(() => t.remove(), 500); }, ms);
}
export function fade(on) { $('fade').classList.toggle('on', on); }

// ---------------- paneles ----------------
let panelClose = null;
export function panel(html, onClose) {
  $('panelBody').innerHTML = html; $('panel').classList.remove('hidden'); panelClose = onClose;
  $('panelBox').scrollTop = 0;
}
export function closePanel() { $('panel').classList.add('hidden'); const f = panelClose; panelClose = null; f && f(); }
export const panelOpen = () => !$('panel').classList.contains('hidden');
export function initPanel() {
  $('panelClose').addEventListener('click', closePanel);
  $('panel').addEventListener('pointerdown', (e) => { if (e.target === $('panel')) closePanel(); });
}
export function on(sel, ev, fn) { document.querySelectorAll(sel).forEach(el => el.addEventListener(ev, (e) => fn(e, el))); }

// ---------------- HUD ----------------
let lastHud = {};
function setText(id, t) { if (lastHud[id] !== t) { $(id).textContent = t; lastHud[id] = t; } }
export function hud(d) {
  setText('hMoney', d.money); setText('hClock', d.clock);
  setText('hFatigue', '😴 ' + d.awake.toFixed(0) + ' h');
  const f = $('hFatigue'); f.classList.toggle('warn', d.awake > 11 && d.awake <= 14); f.classList.toggle('bad', d.awake > 14);
  setText('kmh', String(Math.round(d.kmh)));
  $('speed').classList.toggle('over', d.kmh > d.limit + 5);
  setText('limit', String(d.limit));
  setText('gear', d.gear);
  setText('bGear', d.gearMode);
  $('rpmBar').style.width = clamp((d.rpm - 600) / 1700, 0, 1) * 100 + '%';
  $('fuelBar').style.width = clamp(d.fuel, 0, 1) * 100 + '%';
  $('fuelBar').style.background = d.fuel < 0.15 ? 'var(--bad)' : 'var(--acc)';
  $('dmgBar').style.width = clamp(d.damage / 100, 0, 1) * 100 + '%';
  if (d.gps) { $('gps').classList.remove('hidden'); setText('gpsMain', d.gps.main); setText('gpsSub', d.gps.sub); } else $('gps').classList.add('hidden');
  if (d.job) { $('job').classList.remove('hidden'); if (lastHud.job !== d.job) { $('job').innerHTML = d.job; lastHud.job = d.job; } } else $('job').classList.add('hidden');
  $('bLights').classList.toggle('on', d.lights);
}
let actionKey = '';
export function setActions(list) {
  const key = list.map(a => a.label).join('|');
  if (key === actionKey) return; actionKey = key;
  const el = $('action'); el.innerHTML = '';
  if (!list.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  for (const a of list) {
    const b = document.createElement('button'); b.textContent = a.label;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); a.fn(); actionKey = ''; });
    el.appendChild(b);
  }
}

// ---------------- minimapa ----------------
const mm = { ctx: null };
export function drawMinimap(truck, routeEdges, dest) {
  const c = $('minimap'); if (!mm.ctx) mm.ctx = c.getContext('2d');
  const g = mm.ctx, W = c.width, H = c.height;
  const scale = W / 900; // 900 m de diámetro
  g.save();
  g.fillStyle = '#2b3a24'; g.fillRect(0, 0, W, H);
  g.translate(W / 2, H / 2 + 30);
  g.rotate(-truck.th - Math.PI / 2);
  g.scale(scale, scale);
  g.translate(-truck.x, -truck.z);
  // ríos
  g.strokeStyle = '#3d7fb0'; g.lineCap = 'round'; g.lineJoin = 'round';
  // rutas
  const seen = new Set();
  const segs = [];
  roadsNear(truck.x, truck.z, 700, (E, i) => segs.push([E, i]));
  for (const pass of [0, 1]) {
    for (const [E, i] of segs) {
      const onRoute = routeEdges && routeEdges.has(E);
      if ((pass === 1) !== !!onRoute) continue;
      g.strokeStyle = onRoute ? '#c04dff' : E.type === 'ripio' ? '#c08a50' : E.type === 'autopista' ? '#f5b82e' : '#e6e6e6';
      g.lineWidth = (E.type === 'autopista' ? 16 : 11) + (onRoute ? 6 : 0);
      g.beginPath(); g.moveTo(E.pts[i - 1][0], E.pts[i - 1][1]); g.lineTo(E.pts[i][0], E.pts[i][1]); g.stroke();
    }
  }
  // ciudades cercanas
  for (const ct of CITY_LIST) {
    if (Math.abs(ct.x - truck.x) > 800 || Math.abs(ct.z - truck.z) > 800) continue;
    g.fillStyle = 'rgba(200,200,210,0.35)'; g.beginPath(); g.arc(ct.x, ct.z, ct.r, 0, 7); g.fill();
    if (ct.depot) { g.fillStyle = '#f5d400'; g.fillRect(ct.depot.x - 8, ct.depot.z - 8, 16, 16); }
    g.fillStyle = '#3cc4ff'; g.beginPath(); g.arc(ct.fuel.x, ct.fuel.z, 7, 0, 7); g.fill();
  }
  if (dest) { g.fillStyle = '#ff3b3b'; g.beginPath(); g.arc(dest.x, dest.z, 16, 0, 7); g.fill(); }
  g.restore();
  // flecha
  g.fillStyle = '#ffcc00'; g.strokeStyle = '#000'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(W / 2, H / 2 + 30 - 16); g.lineTo(W / 2 + 10, H / 2 + 30 + 10); g.lineTo(W / 2, H / 2 + 30 + 4); g.lineTo(W / 2 - 10, H / 2 + 30 + 10); g.closePath(); g.fill(); g.stroke();
  // norte
  const na = -truck.th - Math.PI / 2;
  g.fillStyle = '#fff'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('N', W / 2 + Math.sin(-na) * 0 + Math.cos(na - Math.PI / 2) * 125, H / 2 + Math.sin(na - Math.PI / 2) * 125);
}

// ---------------- mapa completo ----------------
export class BigMap {
  constructor(onCity) {
    this.c = $('bigmap'); this.g = this.c.getContext('2d'); this.onCity = onCity;
    this.cx = 0; this.cz = 0; this.zoom = 0.012; this.route = null; this.truck = null; this.dest = null;
    this.seaPath = null;
    this.touches = new Map();
    const c = this.c;
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() }); });
    c.addEventListener('pointermove', (e) => {
      const t = this.touches.get(e.pointerId); if (!t) return;
      if (this.touches.size === 1) { this.cx -= (e.clientX - t.x) / this.zoom; this.cz -= (e.clientY - t.y) / this.zoom; }
      else if (this.touches.size === 2) {
        const [a, b] = [...this.touches.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        t.x = e.clientX; t.y = e.clientY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y);
        if (d0 > 10) this.zoomAt(d1 / d0, (a.x + b.x) / 2, (a.y + b.y) / 2);
        this.draw(); return;
      }
      t.x = e.clientX; t.y = e.clientY; this.draw();
    });
    const up = (e) => {
      const t = this.touches.get(e.pointerId); this.touches.delete(e.pointerId);
      if (t && Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 8 && performance.now() - t.t < 400) this.tap(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', (e) => this.touches.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); this.draw(); }, { passive: false });
    $('mapZin').onclick = () => { this.zoomAt(1.5, innerWidth / 2, innerHeight / 2); this.draw(); };
    $('mapZout').onclick = () => { this.zoomAt(1 / 1.5, innerWidth / 2, innerHeight / 2); this.draw(); };
    $('mapMe').onclick = () => { if (this.truck) { this.cx = this.truck.x; this.cz = this.truck.z; this.zoom = 0.05; this.draw(); } };
  }
  zoomAt(f, sx, sy) {
    const W = this.c.clientWidth, H = this.c.clientHeight;
    const wx = this.cx + (sx - W / 2) / this.zoom, wz = this.cz + (sy - H / 2) / this.zoom;
    this.zoom = clamp(this.zoom * f, 0.004, 0.6);
    this.cx = wx - (sx - W / 2) / this.zoom; this.cz = wz - (sy - H / 2) / this.zoom;
  }
  open(truck, route, dest) {
    this.truck = truck; this.route = route; this.dest = dest;
    $('mapScreen').classList.remove('hidden'); $('mapInfo').classList.add('hidden');
    this.cx = truck.x; this.cz = truck.z; if (this.zoom < 0.02) this.zoom = 0.03;
    this.resize(); this.draw();
  }
  resize() { const d = Math.min(2, devicePixelRatio || 1); this.c.width = this.c.clientWidth * d; this.c.height = this.c.clientHeight * d; this.dpr = d; }
  w2s(x, z) { const W = this.c.clientWidth, H = this.c.clientHeight; return [(x - this.cx) * this.zoom + W / 2, (z - this.cz) * this.zoom + H / 2]; }
  draw() {
    const g = this.g, W = this.c.clientWidth, H = this.c.clientHeight, z = this.zoom;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#123b5c'; g.fillRect(0, 0, W, H);
    // tierra = todo menos el mar: dibujamos un rectángulo de tierra y encima el polígono de mar
    g.fillStyle = '#5f6e48'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1c4f78'; g.beginPath();
    SEA.forEach(([lon, lat], i) => { const p = proj(lat, lon); const [sx, sy] = this.w2s(p.x, p.z); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); });
    g.closePath(); g.fill();
    g.fillStyle = '#2f6f9f';
    for (const L of LAKE_LIST) { g.beginPath(); L.pts.forEach(([lon, lat], i) => { const p = proj(lat, lon); const [sx, sy] = this.w2s(p.x, p.z); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }); g.closePath(); g.fill(); }
    g.strokeStyle = '#3d86c0'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const R of rivers) { g.lineWidth = Math.max(1, R.hw * 2 * z); g.beginPath(); R.pts.forEach((p, i) => { const [sx, sy] = this.w2s(p[0], p[1]); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }); g.stroke(); }
    const stepK = z < 0.01 ? 25 : z < 0.04 ? 10 : z < 0.15 ? 4 : 1;
    const drawE = (E, col, w) => {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath();
      if (E.type === 'balsa') { g.setLineDash([6, 5]); }
      for (let i = 0; i < E.pts.length; i += stepK) { const [sx, sy] = this.w2s(E.pts[i][0], E.pts[i][1]); i ? g.lineTo(sx, sy) : g.moveTo(sx, sy); }
      const [ex, ey] = this.w2s(E.pts[E.pts.length - 1][0], E.pts[E.pts.length - 1][1]); g.lineTo(ex, ey);
      g.stroke(); g.setLineDash([]);
    };
    const bw = clamp(z * 60, 1.5, 5);
    for (const E of edges) drawE(E, '#222', bw + 2);
    for (const E of edges) drawE(E, E.type === 'ripio' ? '#c08a50' : E.type === 'autopista' ? '#f5b82e' : E.type === 'balsa' ? '#7fd0ff' : '#e8e8e8', bw);
    if (this.route) for (const E of this.route.edges) drawE(E, '#c04dff', bw + 3);
    // nombres de rutas
    if (z > 0.02) {
      g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const E of edges) {
        if (E.type === 'balsa') continue;
        const m = E.pts[(E.pts.length / 2) | 0]; const [sx, sy] = this.w2s(m[0], m[1]);
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        const t = E.route.replace(/^(RN|RP) /, ''); const w = g.measureText(t).width + 8;
        g.fillStyle = E.route.startsWith('RP') ? '#e9e9e9' : '#ffffff'; g.fillRect(sx - w / 2, sy - 8, w, 16); g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(sx - w / 2, sy - 8, w, 16);
        g.fillStyle = '#111'; g.fillText(t, sx, sy + 1);
      }
    }
    // ciudades
    g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const c of CITY_LIST) {
      const [sx, sy] = this.w2s(c.x, c.z);
      if (sx < -50 || sy < -50 || sx > W + 50 || sy > H + 50) continue;
      const big = c.pop > 300, med = c.pop > 40;
      const r = c.type === 'c' ? (big ? 5 : med ? 3.8 : 3) : 2.5;
      g.fillStyle = c.visited ? '#ffd54a' : c.type === 'f' ? '#ff7a7a' : c.type === 'p' ? '#7fd0ff' : '#ffffff';
      g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(sx, sy, r, 0, 7); g.fill(); g.stroke();
      const show = big || (med && z > 0.009) || z > 0.025;
      if (show) {
        g.font = (big ? 'bold 13px' : '12px') + ' sans-serif';
        g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(c.name, sx + r + 3, sy); g.fillStyle = '#fff'; g.fillText(c.name, sx + r + 3, sy);
      }
    }
    if (this.dest) { const [sx, sy] = this.w2s(this.dest.x, this.dest.z); g.fillStyle = '#ff3b3b'; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx - 7, sy - 18); g.lineTo(sx + 7, sy - 18); g.fill(); g.beginPath(); g.arc(sx, sy - 20, 7, 0, 7); g.fill(); }
    if (this.truck) {
      const [sx, sy] = this.w2s(this.truck.x, this.truck.z);
      g.save(); g.translate(sx, sy); g.rotate(this.truck.th + Math.PI / 2);
      g.fillStyle = '#ffcc00'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -12); g.lineTo(9, 9); g.lineTo(0, 4); g.lineTo(-9, 9); g.closePath(); g.fill(); g.stroke(); g.restore();
    }
    // escala
    const km = z > 0.1 ? 10 : z > 0.03 ? 50 : z > 0.01 ? 100 : 500;
    const px = km * S * z;
    g.fillStyle = '#fff'; g.fillRect(14, H - 22, px, 4); g.font = '12px sans-serif'; g.fillText(km + ' km', 14, H - 32);
  }
  tap(sx, sy) {
    let best = null, bd = 26;
    for (const c of CITY_LIST) { const [x, y] = this.w2s(c.x, c.z); const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = c; } }
    if (best) this.onCity(best); else $('mapInfo').classList.add('hidden');
  }
}
export function closeMap() { $('mapScreen').classList.add('hidden'); }
