// Camión: modelo 3D (tractor + semirremolque) y física de manejo.
import * as THREE from 'three';
import { groundAt, world } from './world.js';
import { S, clamp, lerp } from './geo.js';

const WB = 4.0;        // distancia entre ejes del tractor
const HITCH = -0.25;   // quinta rueda respecto del eje trasero
const TL = 10.3;       // perno rey -> eje del semi
const G = 9.81;

function box(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m; }
function wheel(r, w, mat, rim) {
  const g = new THREE.Group();
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14), mat); t.rotation.x = Math.PI / 2; t.castShadow = true; g.add(t);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 8), rim); h.rotation.x = Math.PI / 2; g.add(h);
  return g;
}
const tireMat = new THREE.MeshLambertMaterial({ color: 0x1b1b1b });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 0.9, roughness: 0.35 });
const darkMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2c });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.18 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0xc8dce8, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.1, depthWrite: false });
const mirrorMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b0, metalness: 1, roughness: 0.06 });
const trimMat = new THREE.MeshLambertMaterial({ color: 0x4a4d52 });
const trimLight = new THREE.MeshLambertMaterial({ color: 0x8c8f93 });
const dashMat = new THREE.MeshLambertMaterial({ color: 0x26282b });
const seatMat = new THREE.MeshLambertMaterial({ color: 0x2d3138 });
const floorMat = new THREE.MeshLambertMaterial({ color: 0x1d1e20 });
// reflejos del cielo para pintura, cromados y vidrios
const paints = new Set();
export function setTruckEnv(env) { for (const m of [chromeMat, glassMat, rimMat, mirrorMat, ...paints]) { const first = !m.envMap; m.envMap = env; if (first) m.needsUpdate = true; } truckEnv = env; }
let truckEnv = null;
export const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0 });
export const tailMat = new THREE.MeshBasicMaterial({ color: 0x661010 });

export function buildTractor(color, modelId) {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMap: truckEnv });
  paints.add(paint);
  g.userData.paint = paint;
  const tall = modelId === 'halcon' ? 0 : 0.35;
  g.add(box(7.2, 0.35, 1.0, darkMat, 2.0, 0.95, 0));
  // cabina: paneles con huecos reales para parabrisas y ventanillas
  const cabL = modelId === 'halcon' ? 2.0 : 2.4;
  const tw = tall * 0.6;
  const x1 = 5.6, x0 = x1 - cabL, cx = (x0 + x1) / 2;
  const yb = 1.15, yt = 3.55 + tall, yw0 = 2.4, yw1 = 3.35 + tw, sw0 = 2.45, sw1 = 3.25 + tw;
  const xw0 = x0 + cabL * 0.42, xw1 = x1 - 0.1, T = 0.06;
  const P = (w, h, d, m, x, y, z) => { const b = box(w, h, d, m, x, y, z); g.add(b); return b; };
  P(T, yw0 - yb, 2.5, paint, x1, (yb + yw0) / 2, 0);            // frente bajo el parabrisas
  P(T, yt - yw1, 2.5, paint, x1, (yw1 + yt) / 2, 0);            // frente sobre el parabrisas
  for (const s of [-1, 1]) {
    P(0.14, yw1 - yw0, 0.12, paint, x1 - 0.03, (yw0 + yw1) / 2, s * 1.19); // parantes A
    P(cabL, sw0 - yb, T, paint, cx, (yb + sw0) / 2, s * 1.25);              // lateral bajo
    P(cabL, yt - sw1, T, paint, cx, (sw1 + yt) / 2, s * 1.25);              // lateral alto
    P(xw0 - x0, sw1 - sw0, T, paint, (x0 + xw0) / 2, (sw0 + sw1) / 2, s * 1.25); // detrás de la puerta
    P(x1 - xw1, sw1 - sw0, T, paint, (xw1 + x1) / 2, (sw0 + sw1) / 2, s * 1.25);
    const sg = box(xw1 - xw0, sw1 - sw0, 0.015, glassMat, (xw0 + xw1) / 2, (sw0 + sw1) / 2, s * 1.25); sg.castShadow = false; g.add(sg);
    // manija y línea de puerta
    P(0.18, 0.04, 0.03, chromeMat, xw0 + 0.25, sw0 - 0.25, s * 1.28);
    P(0.02, sw1 - yb - 0.1, 0.02, darkMat, xw0 - 0.02, (yb + sw1) / 2, s * 1.27);
    // espejos retrovisores grandes
    P(0.05, 0.05, 0.4, darkMat, x1 - 0.1, 3.15 + tw, s * 1.42);
    P(0.05, 0.05, 0.4, darkMat, x1 - 0.1, 2.6, s * 1.42);
    P(0.1, 0.62, 0.3, darkMat, x1 - 0.08, 2.88 + tw * 0.5, s * 1.62);
    const mf = box(0.02, 0.56, 0.25, mirrorMat, x1 - 0.14, 2.88 + tw * 0.5, s * 1.62); mf.castShadow = false; g.add(mf);
    // escalones
    P(0.45, 0.05, 0.25, chromeMat, x0 + cabL * 0.62, 1.05, s * 1.2);
    P(0.45, 0.05, 0.25, chromeMat, x0 + cabL * 0.62, 0.7, s * 1.2);
  }
  P(T, yt - yb, 2.5, paint, x0, (yb + yt) / 2, 0);              // pared trasera
  P(cabL, T, 2.5, paint, cx, yt, 0);                            // techo
  if (modelId !== 'halcon') { const sp = box(1.0, 0.75, 2.45, paint, x0 + 0.55, yt + 0.33, 0); sp.rotation.z = 0.35; g.add(sp); }
  else P(cabL - 0.4, 0.12, 2.3, paint, cx - 0.1, yt + 0.08, 0);
  const ws = box(0.015, yw1 - yw0, 2.28, glassMat, x1 + 0.01, (yw0 + yw1) / 2, 0); ws.castShadow = false; g.add(ws);
  // limpiaparabrisas
  for (const z of [-0.6, 0.35]) { const wp = box(0.03, 0.03, 0.85, darkMat, x1 + 0.04, yw0 + 0.12, z); wp.rotation.x = 0.35; g.add(wp); }
  // visera exterior
  P(0.35, 0.05, 2.5, paint, x1 + 0.15, yw1 + 0.05, 0);
  g.add(box(0.2, 1.1, 2.4, darkMat, 5.7, 1.35, 0)); // parrilla
  g.add(box(0.25, 0.35, 2.55, chromeMat, 5.75, 0.75, 0)); // paragolpes
  for (const s of [-1, 1]) {
    const hl = box(0.06, 0.25, 0.5, headMat, 5.84, 1.15, s * 0.9); hl.castShadow = false; g.add(hl);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 1.3, 12), chromeMat); tank.rotation.z = Math.PI / 2; tank.position.set(2.5, 0.85, s * 0.95); g.add(tank);
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.0, 8), chromeMat); ex.position.set(3.3 - cabL + 2.0, 3.0 + tall, s * 1.05); g.add(ex);
    const tl = box(0.05, 0.15, 0.3, tailMat, -1.75, 1.05, s * 1.0); tl.castShadow = false; g.add(tl);
    g.add(box(0.6, 0.35, 0.05, darkMat, -1.3, 0.9, s * 1.12)); // guardabarros
  }
  g.add(box(1.4, 0.1, 1.6, darkMat, HITCH, 1.18, 0)); // quinta rueda
  // ruedas
  const wheels = [];
  const fl = new THREE.Group(), fr = new THREE.Group();
  const mk = (x, z, dual) => { const w = wheel(0.52, dual ? 0.6 : 0.34, tireMat, rimMat); w.position.set(x, 0.52, z); return w; };
  const wfl = mk(0, 0, false), wfr = mk(0, 0, false);
  fl.position.set(WB, 0, -1.05); fr.position.set(WB, 0, 1.05); fl.add(wfl); fr.add(wfr); wfl.position.set(0, 0.52, 0); wfr.position.set(0, 0.52, 0);
  g.add(fl, fr); wheels.push(wfl, wfr);
  for (const x of [0, -1.32]) for (const s of [-1, 1]) { const w = mk(x, s * 0.92, true); g.add(w); wheels.push(w); }
  g.userData.wheels = wheels; g.userData.steer = [fl, fr];
  // ---------------- interior ----------------
  const I = (w, h, d, m, x, y, z) => { const b = box(w, h, d, m, x, y, z); b.castShadow = false; g.add(b); return b; };
  I(cabL - 0.1, 0.05, 2.38, floorMat, cx, 1.32, 0);                       // piso
  I(cabL - 0.1, 0.03, 2.38, trimLight, cx, yt - 0.05, 0);                 // tapizado del techo
  I(0.03, yt - 1.35, 2.38, trimMat, x0 + 0.05, (1.35 + yt) / 2, 0);        // pared trasera interior
  for (const s of [-1, 1]) {
    I(cabL - 0.15, sw0 - 1.35, 0.03, trimMat, cx, (1.35 + sw0) / 2, s * 1.2);   // paneles de puerta
    I(0.7, 0.06, 0.1, trimLight, xw0 + 0.45, sw0 - 0.12, s * 1.15);            // apoyabrazos
    I(xw0 - x0 - 0.05, sw1 - sw0, 0.03, trimMat, (x0 + xw0) / 2, (sw0 + sw1) / 2, s * 1.2);
    I(0.03, yt - sw1, 0.03, trimMat, x1 - 0.06, (sw1 + yt) / 2, s * 1.2);
    const vis = I(0.28, 0.025, 0.62, trimLight, x1 - 0.2, yw1 - 0.06, s * 0.6); vis.rotation.z = -0.25; // parasoles
    // asientos
    I(0.55, 0.14, 0.56, seatMat, x1 - 1.18, 1.95, s * 0.58);
    const back = I(0.14, 0.82, 0.56, seatMat, x1 - 1.47, 2.4, s * 0.58); back.rotation.z = -0.12;
    I(0.12, 0.24, 0.32, seatMat, x1 - 1.55, 2.95, s * 0.58);
  }
  // tapizado de parantes y del marco superior del parabrisas
  for (const s of [-1, 1]) I(0.06, yw1 - yw0 + 0.1, 0.16, trimMat, x1 - 0.1, (yw0 + yw1) / 2, s * 1.13);
  I(0.05, yt - yw1, 2.36, trimMat, x1 - 0.06, (yw1 + yt) / 2, 0);
  // tablero
  I(0.55, 0.5, 2.36, dashMat, x1 - 0.33, yw0 - 0.22, 0);
  const pad = I(0.62, 0.05, 2.36, trimMat, x1 - 0.34, yw0 + 0.04, 0); pad.rotation.z = -0.08;
  I(0.26, 0.12, 0.66, dashMat, x1 - 0.48, yw0 + 0.1, -0.55);              // capuchón del instrumental
  I(0.3, 0.42, 0.52, dashMat, x1 - 0.52, yw0 - 0.32, 0.08);               // consola central
  I(0.35, 0.65, 0.3, dashMat, x1 - 0.85, 1.65, 0.05);                     // túnel
  // instrumental con textura dinámica
  const dc = document.createElement('canvas'); dc.width = 512; dc.height = 200;
  const dt = new THREE.CanvasTexture(dc); dt.colorSpace = THREE.SRGBColorSpace;
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.234), new THREE.MeshBasicMaterial({ map: dt }));
  gauge.position.set(x1 - 0.6, yw0 + 0.01, -0.55); gauge.rotation.set(0, -Math.PI / 2, 0); gauge.rotateX(-0.42); g.add(gauge);
  g.userData.dash = { canvas: dc, tex: dt };
  // radio / GPS en la consola
  const rc = document.createElement('canvas'); rc.width = 256; rc.height = 128;
  const rt = new THREE.CanvasTexture(rc); rt.colorSpace = THREE.SRGBColorSpace;
  const radio = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshBasicMaterial({ map: rt }));
  radio.position.set(x1 - 0.675, yw0 - 0.2, 0.08); radio.rotation.set(0, -Math.PI / 2, 0); radio.rotateX(-0.3); g.add(radio);
  g.userData.radio = { canvas: rc, tex: rt };
  // palanca de cambios
  const lev = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.42, 8), chromeMat); lev.position.set(x1 - 0.95, 2.1, -0.12); lev.rotation.z = 0.25; g.add(lev);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), dashMat); knob.position.set(x1 - 1.0, 2.31, -0.12); g.add(knob);
  // volante: columna inclinada y aro que gira sobre su propio eje
  const tilt = -0.55;
  const swPivot = new THREE.Group(); swPivot.position.set(x1 - 0.8, yw0 + 0.02 + tw * 0.4, -0.55); swPivot.rotation.z = tilt; g.add(swPivot);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.55, 10), dashMat); col.rotation.z = Math.PI / 2; col.position.x = 0.3; swPivot.add(col);
  const swSpin = new THREE.Group(); swPivot.add(swSpin);
  const rimG = new THREE.TorusGeometry(0.235, 0.03, 10, 36); rimG.rotateY(Math.PI / 2);
  const rimS = new THREE.Mesh(rimG, new THREE.MeshLambertMaterial({ color: 0x1a1a1b })); swSpin.add(rimS);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.06, 18), dashMat); hub.rotation.z = Math.PI / 2; swSpin.add(hub);
  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.04, 16), chromeMat); logo.rotation.y = -Math.PI / 2; logo.position.x = -0.032; swSpin.add(logo);
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, -Math.PI / 6]) {
    const sp2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.035), dashMat);
    sp2.position.set(0, Math.sin(a) * 0.13, Math.cos(a) * 0.13); sp2.rotation.x = -(a - Math.PI / 2); swSpin.add(sp2);
  }
  // marca de posición (arriba) para notar el giro
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.04), new THREE.MeshLambertMaterial({ color: 0xd8b04a })); mark.position.set(0, 0.235, 0); swSpin.add(mark);
  g.userData.wheel = swSpin;
  // mate con termo en el tablero, banderín y estampita
  const mate = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), new THREE.MeshLambertMaterial({ color: 0x6b4423 })); mate.scale.set(1, 1.15, 1); mate.position.set(x1 - 0.42, yw0 + 0.11, 0.55); g.add(mate);
  const yerba = new THREE.Mesh(new THREE.CircleGeometry(0.03, 10), new THREE.MeshLambertMaterial({ color: 0x6f8a2a })); yerba.rotation.x = -Math.PI / 2; yerba.position.set(x1 - 0.42, yw0 + 0.16, 0.55); g.add(yerba);
  const bomb = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), chromeMat); bomb.position.set(x1 - 0.45, yw0 + 0.2, 0.55); bomb.rotation.z = 0.3; g.add(bomb);
  const termo = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 14), new THREE.MeshStandardMaterial({ color: 0x2f6b3a, metalness: 0.4, roughness: 0.4 })); termo.position.set(x1 - 0.48, yw0 + 0.22, 0.78); g.add(termo);
  const fc = document.createElement('canvas'); fc.width = 48; fc.height = 30; const fx = fc.getContext('2d');
  fx.fillStyle = '#74acdf'; fx.fillRect(0, 0, 48, 30); fx.fillStyle = '#fff'; fx.fillRect(0, 10, 48, 10); fx.fillStyle = '#f6b40e'; fx.beginPath(); fx.arc(24, 15, 3.5, 0, 7); fx.fill();
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.1), new THREE.MeshBasicMaterial({ map: ft, side: THREE.DoubleSide })); flag.position.set(x1 - 0.12, yw1 - 0.16, 0.95); flag.rotation.y = -Math.PI / 2; g.add(flag);
  g.userData.cabEye = new THREE.Vector3(x1 - 1.42, 3.0 + tw, -0.55);
  // luces de cabina
  for (let i = -2; i <= 2; i++) { const l = box(0.08, 0.06, 0.12, new THREE.MeshBasicMaterial({ color: 0xffa020 }), 5.55, 4.1 + tall, i * 0.45); l.castShadow = false; g.add(l); }
  return g;
}

const trailerTex = {};
function slatTex() {
  if (trailerTex.slat) return trailerTex.slat;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#6b4d2e'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#1c140c'; for (let i = 0; i < 4; i++) x.fillRect(0, 8 + i * 16, 64, 6);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 1); t.colorSpace = THREE.SRGBColorSpace;
  return trailerTex.slat = t;
}
function labelTex(text, bg) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 1024, 128); x.fillStyle = '#ffffff'; x.font = 'bold 72px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let s = 72; while (x.measureText(text).width > 980 && s > 30) { s -= 4; x.font = `bold ${s}px sans-serif`; }
  x.fillText(text, 512, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const COMPANY_COLORS = ['#1f5fbf', '#2f8f4a', '#b33a2a', '#d08a1a', '#5a3fa0', '#2b7c8c', '#8c2b5a'];
export function buildTrailer(type, company, cargoId) {
  const g = new THREE.Group();
  const own = [];
  const bg = COMPANY_COLORS[(company || '').length % COMPANY_COLORS.length];
  const deck = box(13.6, 0.3, 2.5, darkMat, -5.3, 1.25, 0); g.add(deck);
  // patas y paragolpes
  for (const s of [-1, 1]) g.add(box(0.15, 1.0, 0.15, darkMat, -1.2, 0.6, s * 0.9));
  g.add(box(0.2, 0.3, 2.4, darkMat, -12.05, 0.75, 0));
  for (const s of [-1, 1]) { const t = box(0.05, 0.18, 0.35, tailMat, -12.12, 1.0, s * 1.0); t.castShadow = false; g.add(t); }
  const wheels = [];
  for (const x of [-9.0, -10.3, -11.6]) for (const s of [-1, 1]) { const w = wheel(0.5, 0.6, tireMat, rimMat); w.position.set(x, 0.5, s * 0.92); g.add(w); wheels.push(w); }
  g.userData.wheels = wheels;
  if (type === 'caja' || type === 'frigo') {
    const m = new THREE.MeshLambertMaterial({ color: type === 'frigo' ? 0xf4f6f8 : 0xe8e8e8 }); own.push(m);
    g.add(box(13.6, 2.75, 2.55, m, -5.3, 2.78, 0));
    const lt = labelTex(company || 'Rutas del Sur', bg); const lm = new THREE.MeshLambertMaterial({ map: lt }); own.push(lm);
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.5), lm); p.position.set(-5.3, 2.9, s * 1.285); if (s < 0) p.rotation.y = Math.PI; g.add(p); }
    if (type === 'frigo') g.add(box(0.5, 1.4, 2.0, darkMat, 1.75, 3.0, 0));
  } else if (type === 'tanque') {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 12.6, 20), chromeMat); t.rotation.z = Math.PI / 2; t.position.set(-5.5, 2.6, 0); t.castShadow = true; g.add(t);
    for (const x of [-0.5, -5.5, -10.5]) g.add(box(0.8, 0.2, 0.8, darkMat, x, 3.85, 0));
    const stripe = new THREE.MeshLambertMaterial({ color: bg }); own.push(stripe);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(1.215, 1.215, 3, 20, 1, true), stripe); st.rotation.z = Math.PI / 2; st.position.set(-5.5, 2.6, 0); g.add(st);
  } else if (type === 'granel') {
    const m = new THREE.MeshLambertMaterial({ color: 0x9a7a4a }); own.push(m);
    for (const s of [-1, 1]) g.add(box(13.0, 1.8, 0.1, m, -5.4, 2.3, s * 1.2));
    g.add(box(0.1, 1.8, 2.4, m, 1.1, 2.3, 0)); g.add(box(0.1, 1.8, 2.4, m, -11.9, 2.3, 0));
    const grain = new THREE.MeshLambertMaterial({ color: cargoId === 'soja' ? 0xc9b46a : cargoId === 'maiz' ? 0xe0b43a : cargoId === 'mineral' ? 0x555555 : 0xd8c07a }); own.push(grain);
    g.add(box(12.9, 1.3, 2.3, grain, -5.4, 2.4, 0));
  } else if (type === 'jaula') {
    const m = new THREE.MeshLambertMaterial({ map: slatTex() }); own.push(m);
    g.add(box(13.6, 2.6, 2.5, m, -5.3, 2.7, 0));
    g.add(box(13.6, 0.1, 2.55, darkMat, -5.3, 4.05, 0));
  } else {
    // plataforma con carga
    if (cargoId === 'madera') {
      const lm = new THREE.MeshLambertMaterial({ color: 0x8a6040 }); own.push(lm);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 12.5, 8), lm); l.rotation.z = Math.PI / 2; l.position.set(-5.4, 1.7 + r * 0.5, (c - (3 - r) / 2) * 0.58); l.castShadow = true; g.add(l); }
    } else if (cargoId === 'maquinaria') {
      const mm = new THREE.MeshLambertMaterial({ color: 0x2f8f3a }); own.push(mm);
      g.add(box(5, 2.2, 2.4, mm, -4, 2.5, 0)); g.add(box(3, 1.2, 2.0, mm, -9.5, 2.0, 0));
      const w = wheel(0.9, 0.5, tireMat, rimMat); w.position.set(-3, 2.0, 1.0); g.add(w);
    } else {
      const am = new THREE.MeshLambertMaterial({ color: 0xc8ccd0 }); own.push(am);
      for (let k = 0; k < 5; k++) g.add(box(1.8, 0.7, 2.0, am, -1 - k * 2.4, 1.75, 0));
    }
  }
  g.userData.own = own;
  return g;
}

export class Truck {
  constructor(model, color) {
    this.model = model;
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0;
    this.th = 0; this.v = 0; this.delta = 0; this.phi = 0;
    this.pitch = 0; this.roll = 0;
    this.gear = 'D'; this.rpm = 700; this.gearN = 1;
    this.mesh = buildTractor(color, model.id);
    this.trailer = null; this.trailerMesh = null;
    this.cargoMass = 0;
    this.wheelRot = 0;
    this.ground = {};
    this.surface = 'asfalto';
    this.lights = false;
    this.events = [];
    this.odo = 0; this.tripM = 0;
  }
  setColor(c) { this.mesh.userData.paint.color.set(c); }
  attach(type, company, cargoId, mass) {
    this.detach();
    this.trailerMesh = buildTrailer(type, company, cargoId);
    this.cargoMass = mass * 1000;
    this.phi = this.th;
    this.trailerMesh.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return this.trailerMesh;
  }
  detach() {
    if (this.trailerMesh) {
      this.trailerMesh.parent && this.trailerMesh.parent.remove(this.trailerMesh);
      this.trailerMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      (this.trailerMesh.userData.own || []).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
    }
    this.trailerMesh = null; this.cargoMass = 0;
  }
  get mass() { return 8500 + (this.trailerMesh ? 7000 : 0) + this.cargoMass; }
  place(x, z, th) { this.x = x; this.z = z; this.th = th; this.phi = th; this.v = 0; this.vy = 0; const g = groundAt(x, z); this.y = g.h; }
  hitchPos() { return [this.x + Math.cos(this.th) * HITCH, this.z + Math.sin(this.th) * HITCH]; }
  trailerAxle() { const [hx, hz] = this.hitchPos(); return [hx - Math.cos(this.phi) * TL, hz - Math.sin(this.phi) * TL]; }

  update(dt, inp, env) {
    const m = this.model;
    const mass = this.mass;
    const cth = Math.cos(this.th), sth = Math.sin(this.th);
    // suelo
    const gr = groundAt(this.x, this.z, this.ground);
    const surf = gr.surface;
    this.surface = surf;
    const fx = this.x + cth * WB, fz = this.z + sth * WB;
    const gf = groundAt(fx, fz, {});
    const hR = gr.h, hF = gf.h;
    const slope = (hF - hR) / WB;
    // fuerzas
    let thr = inp.throttle, brk = inp.brake;
    const kmh = Math.abs(this.v) * 3.6;
    if (this.gear === 'D' && this.v < -0.3) { brk = Math.max(brk, thr); thr = 0; }
    if (this.gear === 'R' && this.v > 0.3) { brk = Math.max(brk, thr); thr = 0; }
    if (this.gear === 'N') thr = 0;
    if (env.noFuel) thr = 0;
    const dir = this.gear === 'R' ? -1 : 1;
    const P = m.power * 1000 * (env.altitudeLoss || 1);
    let Fe = thr * Math.min(m.maxForce, P / Math.max(2.5, Math.abs(this.v))) * dir;
    if (this.gear === 'R') Fe = Math.max(Fe, -thr * 30000);
    const crr = surf === 'asfalto' || surf === 'ciudad' ? 0.007 : surf === 'ripio' ? 0.018 : 0.05;
    const sgn = Math.sign(this.v);
    let F = Fe - mass * G * slope / Math.sqrt(1 + slope * slope) - 0.5 * 1.2 * 6.2 * this.v * Math.abs(this.v) - crr * mass * G * sgn;
    if (thr < 0.05 && this.gear !== 'N') F -= sgn * mass * 0.35; // freno motor
    const brakeF = brk * mass * (surf === 'asfalto' ? 6.5 : 4.5) * (env.wet ? 0.75 : 1) + (inp.handbrake ? mass * 4 : 0);
    let a = F / mass;
    const vNew = this.v + a * dt;
    // aplicar freno sin invertir
    const bdv = brakeF / mass * dt;
    if (Math.abs(vNew) <= bdv) this.v = (Math.abs(Fe) > mass * G * Math.abs(slope) && thr > 0.05) ? vNew - Math.sign(vNew) * bdv : 0;
    else this.v = vNew - Math.sign(vNew) * bdv;
    if (Math.abs(this.v) < 0.05 && thr < 0.05 && (brk > 0.05 || inp.handbrake)) this.v = 0;
    // limitador
    const top = m.top * (surf === 'tierra' ? 0.6 : 1);
    if (this.v > top) this.v = lerp(this.v, top, 1 - Math.exp(-dt * 2));
    if (this.v < -6) this.v = -6;
    // dirección
    const maxD = 0.62 / (1 + Math.abs(this.v) / 9);
    const target = clamp(inp.steer, -1, 1) * maxD;
    this.delta = lerp(this.delta, target, 1 - Math.exp(-dt * 7));
    let curv = Math.tan(this.delta) / WB;
    const mu = (surf === 'asfalto' || surf === 'ciudad' ? 0.62 : surf === 'ripio' ? 0.42 : 0.35) * (env.wet ? 0.72 : 1);
    const maxCurv = mu * G / Math.max(1, this.v * this.v);
    let slip = 0;
    if (Math.abs(curv) > maxCurv) { slip = (Math.abs(curv) - maxCurv) / Math.abs(curv); curv = Math.sign(curv) * maxCurv; }
    this.slip = slip;
    // viento lateral
    if (env.wind) { this.th += env.wind * dt * Math.min(1, Math.abs(this.v) / 20) * 0.02; }
    this.th += this.v * curv * dt;
    const ds = this.v * dt;
    this.x += Math.cos(this.th) * ds; this.z += Math.sin(this.th) * ds;
    // semirremolque
    if (this.trailerMesh) {
      const rel = Math.atan2(Math.sin(this.th - this.phi), Math.cos(this.th - this.phi));
      this.phi += (this.v / TL) * Math.sin(rel) * dt + (this.v * HITCH * curv / TL) * Math.cos(rel) * dt;
      const r2 = Math.atan2(Math.sin(this.th - this.phi), Math.cos(this.th - this.phi));
      if (Math.abs(r2) > 1.45) { this.phi = this.th - Math.sign(r2) * 1.45; this.v *= 0.9; }
    }
    const dist = Math.abs(ds);
    this.odo += dist; this.tripM += dist;
    // colisiones con edificios
    this.collide(env);
    // barandas de puentes
    const g2 = groundAt(this.x, this.z, this.ground);
    if (g2.edge && g2.flag === 1 && g2.roadD > g2.edge.halfW - 1.1 && g2.roadD < g2.edge.halfW + 3) {
      const push = g2.roadD - (g2.edge.halfW - 1.1);
      const nx = -g2.tz * g2.side, nz = g2.tx * g2.side;
      this.x -= nx * push; this.z -= nz * push;
      if (Math.abs(this.v) > 3) this.events.push({ type: 'hit', power: Math.abs(this.v) * 0.25, what: 'baranda' });
      this.v *= 0.97;
      const tang = Math.atan2(g2.tz, g2.tx);
      const d1 = Math.atan2(Math.sin(tang - this.th), Math.cos(tang - this.th));
      const tgt = Math.abs(d1) < Math.PI / 2 ? tang : tang + Math.PI;
      this.th += Math.atan2(Math.sin(tgt - this.th), Math.cos(tgt - this.th)) * 0.15;
    }
    // altura
    const gR = groundAt(this.x, this.z, {});
    const gF = groundAt(this.x + Math.cos(this.th) * WB, this.z + Math.sin(this.th) * WB, {});
    const gy = (gR.h + gF.h) / 2;
    if (this.y > gy + 0.15) { this.vy -= G * dt; this.y += this.vy * dt; if (this.y <= gy) { if (this.vy < -7) this.events.push({ type: 'hit', power: -this.vy * 1.5, what: 'caída' }); this.y = gy; this.vy = 0; } }
    else { this.vy = (gy - this.y) / Math.max(dt, 1e-3) * 0.3; this.y = lerp(this.y, gy, 1 - Math.exp(-dt * 18)); }
    this.pitch = lerp(this.pitch, Math.atan2(gF.h - gR.h, WB), 1 - Math.exp(-dt * 10));
    const lx = -Math.sin(this.th), lz = Math.cos(this.th);
    const gl = groundAt(this.x + Math.cos(this.th) * 2 + lx * 1.1, this.z + Math.sin(this.th) * 2 + lz * 1.1, {}).h;
    const grr = groundAt(this.x + Math.cos(this.th) * 2 - lx * 1.1, this.z + Math.sin(this.th) * 2 - lz * 1.1, {}).h;
    const rough = surf === 'ripio' ? 0.012 : surf === 'tierra' ? 0.03 : 0.002;
    const shake = (Math.random() - 0.5) * rough * Math.min(1, kmh / 40);
    this.roll = lerp(this.roll, Math.atan2(grr - gl, 2.2) * 0.6 - this.v * curv * 0.025 + shake, 1 - Math.exp(-dt * 8));
    // agua
    if (gR.water && this.y < gR.waterH - 0.9) this.events.push({ type: 'water' });
    // marchas (automática)
    if (this.gear === 'D') {
      const gN = clamp(Math.floor(kmh / 9.5) + 1, 1, 12);
      this.gearN = gN;
      const base = (gN - 1) * 9.5;
      this.rpm = lerp(this.rpm, 800 + clamp((kmh - base) / 9.5, 0, 1) * 1100 + thr * 200, 1 - Math.exp(-dt * 6));
    } else { this.gearN = this.gear === 'R' ? -1 : 0; this.rpm = lerp(this.rpm, 700 + thr * 1200, 1 - Math.exp(-dt * 5)); }
    // combustible (litros)
    const realKm = dist / S;
    this.fuelUse = realKm * m.cons * (0.6 + 0.4 * thr + (mass - 16000) / 120000) * (1 + Math.max(0, slope) * 6) + dt * 0.0015 * (thr * 3 + 1);
    this.wheelRot -= ds / 0.52;
    this.updateMesh(inp);
  }
  collide(env) {
    const pts = [[this.x + Math.cos(this.th) * 5.5, this.z + Math.sin(this.th) * 5.5], [this.x + Math.cos(this.th) * 2.5, this.z + Math.sin(this.th) * 2.5], [this.x, this.z]];
    if (this.trailerMesh) { const [hx, hz] = this.hitchPos(); for (const t of [3, 7, 11]) pts.push([hx - Math.cos(this.phi) * t, hz - Math.sin(this.phi) * t]); }
    for (const list of world.colliders.values()) {
      for (const c of list) {
        if (Math.abs(c.x - this.x) > 40 || Math.abs(c.z - this.z) > 40) continue;
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          const dx = p[0] - c.x, dz = p[1] - c.z, d = Math.hypot(dx, dz), rr = c.r + 1.3;
          if (d < rr) {
            const push = (rr - d) / (d || 1);
            if (k < 3) { this.x += dx * push; this.z += dz * push; }
            if (Math.abs(this.v) > 1.5) this.events.push({ type: 'hit', power: Math.abs(this.v), what: 'edificio' });
            this.v *= k < 3 ? -0.15 : 0.6;
          }
        }
      }
    }
    if (env.cars) for (const car of env.cars) {
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const dx = p[0] - car.x, dz = p[1] - car.z, d = Math.hypot(dx, dz);
        if (d < 2.6) {
          const rv = Math.abs(this.v - car.v * Math.cos(car.th - this.th));
          if (rv > 1) this.events.push({ type: 'hit', power: rv * 0.8, what: 'vehículo' });
          car.v *= 0.2; car.hit = 3;
          if (k < 3) { this.v *= 0.7; this.x += dx / (d || 1) * (2.6 - d) * 0.5; this.z += dz / (d || 1) * (2.6 - d) * 0.5; }
        }
      }
    }
  }
  drawDash(d) {
    const D = this.mesh.userData.dash; if (!D) return;
    const c = D.canvas, x = c.getContext('2d'), W = c.width, H = c.height;
    x.fillStyle = '#0b0c0e'; x.fillRect(0, 0, W, H);
    const dial = (cx, cy, r, v, max, step, label, unit, warn) => {
      x.strokeStyle = '#3a3d44'; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
      const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let k = 0; k <= max; k += step) {
        const a = a0 + (a1 - a0) * k / max;
        x.strokeStyle = warn && k >= warn ? '#ff5a3c' : '#e8e8e8'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); x.lineTo(cx + Math.cos(a) * (r - 13), cy + Math.sin(a) * (r - 13)); x.stroke();
        x.fillStyle = '#cfd3d8'; x.fillText(String(k / (max > 100 ? 1 : 1)), cx + Math.cos(a) * (r - 25), cy + Math.sin(a) * (r - 25));
      }
      const a = a0 + (a1 - a0) * Math.min(1.02, v / max);
      x.strokeStyle = '#ff7a1a'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10)); x.stroke();
      x.fillStyle = '#222'; x.beginPath(); x.arc(cx, cy, 8, 0, 7); x.fill();
      x.fillStyle = '#9aa2ab'; x.font = '12px sans-serif'; x.fillText(unit, cx, cy + r * 0.45);
      if (label) { x.fillStyle = '#fff'; x.font = 'bold 20px sans-serif'; x.fillText(label, cx, cy + r * 0.72); }
    };
    dial(100, 100, 90, d.kmh, 120, 20, String(Math.round(d.kmh)), 'km/h');
    dial(412, 100, 90, d.rpm / 100, 25, 5, '', 'x100 rpm', 20);
    // centro: marcha, combustible, hora
    x.textAlign = 'center'; x.fillStyle = '#7fd36a'; x.font = 'bold 34px sans-serif'; x.fillText(d.gear, 256, 62);
    x.fillStyle = '#9aa2ab'; x.font = '12px sans-serif'; x.fillText('COMBUSTIBLE', 256, 104);
    x.fillStyle = '#333'; x.fillRect(206, 114, 100, 10); x.fillStyle = d.fuel < 0.15 ? '#ff5a3c' : '#f5b82e'; x.fillRect(206, 114, 100 * Math.max(0, Math.min(1, d.fuel)), 10);
    x.fillStyle = '#e8e8e8'; x.font = 'bold 16px sans-serif'; x.fillText(d.clock, 256, 150);
    if (d.lights) { x.fillStyle = '#3cc46b'; x.font = '18px sans-serif'; x.fillText('💡', 226, 184); }
    if (d.handbrake) { x.fillStyle = '#ff5a3c'; x.font = 'bold 16px sans-serif'; x.fillText('(P)', 286, 184); }
    if (d.kmh > d.limit + 5) { x.strokeStyle = '#ff5a3c'; x.lineWidth = 3; x.strokeRect(4, 4, W - 8, H - 8); }
    D.tex.needsUpdate = true;
    const R = this.mesh.userData.radio;
    if (R) {
      const y = R.canvas.getContext('2d');
      y.fillStyle = '#06131c'; y.fillRect(0, 0, 256, 128);
      y.fillStyle = '#5fd0ff'; y.font = 'bold 20px sans-serif'; y.textAlign = 'left'; y.textBaseline = 'top';
      y.fillText('GPS', 10, 8);
      y.fillStyle = '#e8f6ff'; y.font = '17px sans-serif';
      const lines = (d.gps || 'Sin destino').match(/.{1,22}(\s|$)/g) || [];
      lines.slice(0, 3).forEach((l, i) => y.fillText(l.trim(), 10, 38 + i * 24));
      y.fillStyle = '#ffb84a'; y.font = '14px sans-serif'; y.fillText('AM 870 · Radio Nacional', 10, 108);
      R.tex.needsUpdate = true;
    }
  }
  updateMesh(inp) {
    const g = this.mesh;
    g.position.set(this.x, this.y, this.z);
    g.rotation.set(0, 0, 0);
    g.rotation.order = 'YZX';
    g.rotation.y = -this.th; g.rotation.z = this.pitch; g.rotation.x = this.roll;
    for (const w of g.userData.wheels) w.rotation.z = this.wheelRot;
    for (const s of g.userData.steer) s.rotation.y = -this.delta;
    g.userData.wheel.rotation.x = this.delta * 11;
    if (this.trailerMesh) {
      const [hx, hz] = this.hitchPos();
      const t = this.trailerMesh;
      const [ax, az] = this.trailerAxle();
      const ga = groundAt(ax, az, {}).h;
      const hy = this.y + Math.sin(this.pitch) * HITCH;
      t.position.set(hx, hy, hz);
      t.rotation.order = 'YZX';
      t.rotation.y = -this.phi; t.rotation.z = Math.atan2(hy - ga, TL); t.rotation.x = this.roll * 0.7;
      for (const w of t.userData.wheels) w.rotation.z = this.wheelRot;
    }
  }
}
