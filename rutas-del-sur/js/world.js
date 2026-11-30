// Mundo: terreno por chunks, rutas, puentes, ríos, ciudades, vegetación y carteles.
import * as THREE from 'three';
import { ridgeH, CITY, CITY_LIST, natural, fbm, smooth, clamp, lerp, rand, S, VS, LAKE_LIST, proj, BIOME_INFO } from './geo.js';
import { createFoliage, Grass } from './foliage.js';
import { edges, adj, rivers, nearestRoad, nearestRiver, roadsNear, riversNear, STEP, LIMITS } from './network.js';

export const CHUNK = 400;
const RES = 32;
const LOAD_R = 2;

export const world = {
  scene: null, chunks: new Map(), queue: [], mats: {}, pois: [], tolls: [], colliders: new Map(),
  far: null, sea: null, night: 0,
};

// ---------------- texturas ----------------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, base, n, var_) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rand(7);
  for (let i = 0; i < n; i++) {
    const v = (r() - 0.5) * var_;
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v)})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}
function makeTextures() {
  const roadBase = (g, w, h, seed) => {
    speckle(g, w, h, '#3f4044', w * h / 6, 0.22);
    const r = rand(seed);
    // parches, grietas y huellas de neumáticos
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(${r() < 0.5 ? 25 : 70},${r() < 0.5 ? 25 : 70},${r() < 0.5 ? 28 : 74},0.35)`; g.fillRect(r() * w, r() * h, 10 + r() * w * 0.3, 20 + r() * 60); }
    g.strokeStyle = 'rgba(15,15,15,0.55)';
    for (let i = 0; i < 9; i++) { g.lineWidth = 0.8 + r(); g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 18; y += r() * 26; g.lineTo(x, y); } g.stroke(); }
  };
  const asf = canvasTex(256, 512, (g, w, h) => {
    roadBase(g, w, h, 11);
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(48, 0, 30, h); g.fillRect(w - 78, 0, 30, h); g.fillRect(w / 2 - 70, 0, 26, h); g.fillRect(w / 2 + 44, 0, 26, h);
    g.fillStyle = 'rgba(235,235,230,0.92)'; g.fillRect(12, 0, 7, h); g.fillRect(w - 19, 0, 7, h);
    g.fillStyle = 'rgba(240,240,235,0.9)'; g.fillRect(w / 2 - 4, 0, 8, h * 0.42);
    g.fillStyle = 'rgba(120,110,95,0.5)'; g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h);
  });
  const auto = canvasTex(512, 512, (g, w, h) => {
    roadBase(g, w, h, 12);
    g.fillStyle = 'rgba(0,0,0,0.14)'; for (const x of [0.12, 0.36, 0.62, 0.86]) g.fillRect(w * x - 14, 0, 28, h);
    g.fillStyle = 'rgba(235,235,230,0.92)'; g.fillRect(10, 0, 8, h); g.fillRect(w - 18, 0, 8, h);
    g.fillRect(w * 0.25 - 4, 0, 8, h * 0.4); g.fillRect(w * 0.75 - 4, 0, 8, h * 0.4);
    g.fillStyle = '#e0b82a'; g.fillRect(w / 2 - 12, 0, 7, h); g.fillRect(w / 2 + 5, 0, 7, h);
  });
  const rip = canvasTex(128, 256, (g, w, h) => {
    speckle(g, w, h, '#9a8463', 5000, 0.35);
    g.fillStyle = 'rgba(70,50,30,0.25)'; g.fillRect(24, 0, 16, h); g.fillRect(w - 40, 0, 16, h);
    g.fillStyle = 'rgba(200,180,140,0.25)'; g.fillRect(w / 2 - 10, 0, 20, h);
  });
  const win = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a4656'; g.fillRect(16, 18, 32, 30);
    g.fillStyle = '#c9c9c9'; g.fillRect(14, 48, 36, 3);
  });
  const winE = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd27a'; g.fillRect(16, 18, 32, 30);
  });
  const concrete = canvasTex(64, 64, (g, w, h) => speckle(g, w, h, '#a9a9a6', 600, 0.2));
  // fachadas: (color) mapa + (emissive) ventanas encendidas de noche
  const fac = (w, h, draw) => { const lit = []; const map = canvasTex(w, h, (g) => draw(g, false, lit)); const em = canvasTex(w, h, (g) => draw(g, true, lit)); return { map, em }; };
  const R0 = rand(5);
  const house = fac(128, 64, (g, em, lit) => {
    g.fillStyle = em ? '#000' : '#ffffff'; g.fillRect(0, 0, 128, 64);
    if (!em) { g.fillStyle = 'rgba(0,0,0,0.06)'; for (let i = 0; i < 300; i++) g.fillRect(R0() * 128, R0() * 64, 2, 2); g.fillStyle = '#b9b2a6'; g.fillRect(0, 58, 128, 6); }
    // ventana con persianas y puerta
    const win = (x) => { if (em) { g.fillStyle = R0() < 0.6 ? '#ffcf7a' : '#000'; g.fillRect(x + 3, 20, 22, 22); return; } g.fillStyle = '#5c4a36'; g.fillRect(x, 17, 28, 28); g.fillStyle = '#2b3442'; g.fillRect(x + 3, 20, 22, 22); g.fillStyle = '#3f6b4a'; g.fillRect(x - 6, 17, 6, 28); g.fillRect(x + 28, 17, 6, 28); g.fillStyle = '#d8d3c8'; g.fillRect(x - 2, 45, 32, 3); };
    win(14);
    if (!em) { g.fillStyle = '#6b4a2e'; g.fillRect(80, 16, 26, 42); g.fillStyle = '#c9a24a'; g.fillRect(100, 36, 3, 3); } else { g.fillStyle = '#000'; }
  });
  const mid = fac(128, 128, (g, em) => {
    g.fillStyle = em ? '#000' : '#ffffff'; g.fillRect(0, 0, 128, 128);
    if (!em) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(0, 120, 128, 8); }
    for (const x of [10, 70]) {
      if (em) { g.fillStyle = R0() < 0.5 ? '#ffd58a' : R0() < 0.3 ? '#bfe0ff' : '#000'; g.fillRect(x, 30, 48, 62); continue; }
      g.fillStyle = '#2a3340'; g.fillRect(x, 30, 48, 62);
      g.fillStyle = 'rgba(160,190,220,0.35)'; g.fillRect(x + 4, 34, 18, 54);
      g.fillStyle = '#e9e6df'; g.fillRect(x - 4, 92, 56, 8);                 // losa del balcón
      g.strokeStyle = '#3a3a3a'; g.lineWidth = 2; g.strokeRect(x - 3, 76, 54, 16); // baranda
      for (let k = 0; k < 9; k++) g.fillRect(x - 3 + k * 6.5, 76, 1.5, 16);
    }
  });
  const tower = fac(64, 64, (g, em) => {
    if (em) { g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); for (const [x, y] of [[2, 2], [34, 2], [2, 34], [34, 34]]) { g.fillStyle = R0() < 0.45 ? '#e8f0ff' : R0() < 0.3 ? '#ffd890' : '#000'; g.fillRect(x, y, 28, 26); } return; }
    const gr = g.createLinearGradient(0, 0, 64, 64); gr.addColorStop(0, '#9fbcd6'); gr.addColorStop(0.5, '#5f7f9e'); gr.addColorStop(1, '#8aa8c4');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#d8dde2'; g.fillRect(0, 28, 64, 6); g.fillRect(30, 0, 3, 64); g.fillRect(0, 60, 64, 4);
  });
  const sidewalk = canvasTex(64, 64, (g, w, h) => { speckle(g, w, h, '#b9b5ad', 500, 0.15); g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; for (let i = 0; i <= 64; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke(); } });
  const street = canvasTex(256, 256, (g, w, h) => { speckle(g, w, h, '#4a4b4f', 6000, 0.2); const r = rand(31); g.strokeStyle = 'rgba(20,20,20,0.5)'; for (let i = 0; i < 14; i++) { g.lineWidth = 1 + r(); g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); } g.stroke(); } for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${r() < 0.5 ? 30 : 90},${r() < 0.5 ? 30 : 90},${r() < 0.5 ? 32 : 92},0.35)`; g.fillRect(r() * w, r() * h, 20 + r() * 40, 14 + r() * 30); } });
  const grass = canvasTex(64, 64, (g, w, h) => speckle(g, w, h, '#5f8f3a', 900, 0.25));
  const rock = canvasTex(256, 256, (g, w, h) => {
    const r = rand(17);
    g.fillStyle = '#8a8580'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + r() * 90; g.fillStyle = `rgba(${v},${v - 4},${v - 9},0.5)`; g.fillRect(r() * w, r() * h, 2 + r() * 9, 2 + r() * 5); }
    g.strokeStyle = 'rgba(30,26,22,0.6)';
    for (let i = 0; i < 40; i++) { g.lineWidth = 1 + r() * 2; g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.3) * 30; y += (r() - 0.5) * 14; g.lineTo(x, y); } g.stroke(); }
  });
  const detail = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    const r = rand(99);
    for (let i = 0; i < 9000; i++) { const v = (r() * 90 + 85) | 0; g.fillStyle = `rgba(${v},${v},${v},0.55)`; g.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 4); }
    for (let i = 0; i < 300; i++) { const v = (r() * 60 + 60) | 0; g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 7, 0, 7); g.fill(); }
  });
  detail.colorSpace = THREE.NoColorSpace;
  return { asf, auto, rip, win, winE, concrete, detail, house, mid, tower, sidewalk, street, grass, rock };
}

// ---------------- geometrías combinadas ----------------
function colored(geo, color, mtx) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  if (mtx) geo.applyMatrix4(mtx);
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3); const col = new THREE.Color(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
export function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const p = new Float32Array(n * 3), no = new Float32Array(n * 3), c = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    p.set(g.attributes.position.array, o * 3); no.set(g.attributes.normal.array, o * 3); c.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(p, 3));
  r.setAttribute('normal', new THREE.BufferAttribute(no, 3));
  r.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return r;
}
const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0, rx = 0) => {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return m;
};
function protoGeos() {
  const trunk = 0x6b4a2f;
  const P = {};
  P.conifer = merge([colored(new THREE.CylinderGeometry(0.04, 0.06, 0.3, 5), trunk, M(0, 0.15)), colored(new THREE.ConeGeometry(0.3, 0.6, 7), 0x2f5a2c, M(0, 0.5)), colored(new THREE.ConeGeometry(0.22, 0.45, 7), 0x376632, M(0, 0.8))]);
  P.lenga = merge([colored(new THREE.CylinderGeometry(0.04, 0.07, 0.45, 5), 0x5a4a3a, M(0, 0.22)), colored(new THREE.IcosahedronGeometry(0.28, 0), 0x3d5e2a, M(0, 0.6, 0, 1.2, 0.8, 1.1)), colored(new THREE.IcosahedronGeometry(0.22, 0), 0x4a6b30, M(0.12, 0.82, 0.05, 1, 0.8, 1))]);
  P.alamo = merge([colored(new THREE.CylinderGeometry(0.03, 0.05, 0.3, 5), trunk, M(0, 0.15)), colored(new THREE.IcosahedronGeometry(0.15, 1), 0x5c8a2c, M(0, 0.62, 0, 1, 3.2, 1))]);
  P.eucalipto = merge([colored(new THREE.CylinderGeometry(0.035, 0.06, 0.6, 5), 0x9a8b78, M(0, 0.3)), colored(new THREE.IcosahedronGeometry(0.3, 0), 0x56704a, M(0, 0.8, 0, 1, 0.9, 1)), colored(new THREE.IcosahedronGeometry(0.22, 0), 0x637d52, M(0.15, 0.62, 0))]);
  const palm = [colored(new THREE.CylinderGeometry(0.03, 0.045, 0.85, 5), 0x7b6a52, M(0, 0.42))];
  for (let i = 0; i < 6; i++) palm.push(colored(new THREE.BoxGeometry(0.42, 0.015, 0.09), 0x4c7a2a, M(Math.cos(i) * 0.18, 0.85, Math.sin(i) * 0.18, 1, 1, 1, -i, -0.35)));
  P.palm = merge(palm);
  P.cardon = merge([colored(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 7), 0x5d7a4a, M(0, 0.4)), colored(new THREE.CylinderGeometry(0.04, 0.045, 0.3, 6), 0x5d7a4a, M(0.12, 0.55)), colored(new THREE.CylinderGeometry(0.04, 0.04, 0.14, 6), 0x5d7a4a, M(0.07, 0.4, 0, 1, 1, 1, 0, Math.PI / 2)), colored(new THREE.CylinderGeometry(0.04, 0.045, 0.22, 6), 0x5d7a4a, M(-0.12, 0.5)), colored(new THREE.CylinderGeometry(0.04, 0.04, 0.14, 6), 0x5d7a4a, M(-0.07, 0.38, 0, 1, 1, 1, 0, Math.PI / 2))]);
  P.arbusto = merge([colored(new THREE.IcosahedronGeometry(0.5, 0), 0x6b7340, M(0, 0.25, 0, 1, 0.6, 1))]);
  P.coiron = merge([colored(new THREE.ConeGeometry(0.4, 0.5, 6), 0xbfa865, M(0, 0.25))]);
  P.rock = merge([colored(new THREE.DodecahedronGeometry(0.5, 0), 0x8a857a, M(0, 0.15, 0, 1, 0.6, 1))]);
  P.quebracho = merge([colored(new THREE.CylinderGeometry(0.04, 0.06, 0.4, 5), 0x4a3a2a, M(0, 0.2)), colored(new THREE.IcosahedronGeometry(0.35, 0), 0x55662e, M(0, 0.5, 0, 1.3, 0.55, 1.3))]);
  P.selva = merge([colored(new THREE.CylinderGeometry(0.05, 0.08, 0.6, 5), 0x5a4632, M(0, 0.3)), colored(new THREE.IcosahedronGeometry(0.36, 0), 0x2f6e23, M(0, 0.75, 0, 1.25, 0.8, 1.25)), colored(new THREE.IcosahedronGeometry(0.25, 0), 0x3a8228, M(0.18, 0.95, 0.1))]);
  P.vid = merge([colored(new THREE.BoxGeometry(1, 1, 1), 0x4f7a2a, M(0, 0.5))]);
  P.cow = merge([colored(new THREE.BoxGeometry(1, 0.55, 0.45), 0x6b3e22, M(0, 0.75)), colored(new THREE.BoxGeometry(0.3, 0.3, 0.3), 0x3d2414, M(0.62, 0.95)), ...[[-0.35, -0.15], [-0.35, 0.15], [0.35, -0.15], [0.35, 0.15]].map(([a, b]) => colored(new THREE.BoxGeometry(0.1, 0.5, 0.1), 0x3d2414, M(a, 0.25, b)))]);
  const tb = [colored(new THREE.CylinderGeometry(0.012, 0.025, 1, 6), 0xf2f2f2, M(0, 0.5)), colored(new THREE.BoxGeometry(0.06, 0.04, 0.03), 0xeeeeee, M(0, 1.0, 0.0))];
  for (let i = 0; i < 3; i++) tb.push(colored(new THREE.BoxGeometry(0.012, 0.45, 0.004), 0xffffff, M(0, 1.0, 0.03, 1, 1, 1, 0, i * 2.094).multiply(M(0, 0.22))));
  P.turbine = merge(tb);
  P.pump = merge([colored(new THREE.BoxGeometry(0.1, 0.5, 0.08), 0x444444, M(0, 0.25)), colored(new THREE.BoxGeometry(0.8, 0.07, 0.07), 0x2b2b2b, M(0, 0.5, 0, 1, 1, 1, 0, 0.15)), colored(new THREE.BoxGeometry(0.12, 0.2, 0.09), 0xd23a1a, M(0.38, 0.5))]);
  P.poste = merge([colored(new THREE.CylinderGeometry(0.02, 0.025, 1, 4), 0x6d5a43, M(0, 0.5)), colored(new THREE.BoxGeometry(0.25, 0.015, 0.015), 0x6d5a43, M(0, 0.9))]);
  P.delin = merge([colored(new THREE.BoxGeometry(0.12, 1.1, 0.12), 0xf2f2f2, M(0, 0.55)), colored(new THREE.BoxGeometry(0.13, 0.18, 0.13), 0x151515, M(0, 0.85)), colored(new THREE.BoxGeometry(0.14, 0.08, 0.14), 0xffb000, M(0, 0.98))]);
  P.tank = merge([colored(new THREE.CylinderGeometry(0.5, 0.5, 1, 12), 0x1d1d1f, M(0, 0.5)), colored(new THREE.CylinderGeometry(0.52, 0.52, 0.08, 12), 0x2e2e30, M(0, 1.02)), colored(new THREE.BoxGeometry(1.2, 0.5, 1.2), 0x8a8a86, M(0, -0.25))]);
  P.lamp = merge([colored(new THREE.CylinderGeometry(0.06, 0.09, 7, 6), 0x5a5d60, M(0, 3.5)), colored(new THREE.BoxGeometry(1.6, 0.08, 0.08), 0x5a5d60, M(0.8, 6.9))]);
  P.lampHead = (() => { const g = new THREE.BoxGeometry(0.55, 0.14, 0.3); g.translate(1.5, 6.82, 0); return g; })();
  P.car = merge([colored(new THREE.BoxGeometry(4.2, 0.75, 1.75), 0xffffff, M(0, 0.62)), colored(new THREE.BoxGeometry(2.2, 0.6, 1.6), 0x2a3340, M(-0.2, 1.25)), ...[[-1.3, -0.8], [-1.3, 0.8], [1.3, -0.8], [1.3, 0.8]].map(([a, b]) => colored(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10), 0x141414, M(a, 0.33, b, 1, 1, 1, 0, 0, Math.PI / 2)))]);
  P.awning = merge([colored(new THREE.BoxGeometry(1, 0.1, 1), 0xffffff, M(0, 0, 0))]);
  P.statue = merge([colored(new THREE.BoxGeometry(2.2, 2.2, 2.2), 0xd8d2c4, M(0, 1.1)), colored(new THREE.BoxGeometry(1.4, 0.6, 1.4), 0xcfc8b8, M(0, 2.5)), colored(new THREE.CylinderGeometry(0.28, 0.34, 1.8, 8), 0x4f6f5f, M(0, 3.7)), colored(new THREE.BoxGeometry(1.3, 0.9, 0.5), 0x4f6f5f, M(0.2, 4.2))]);
  P.church = merge([colored(new THREE.BoxGeometry(14, 10, 9), 0xf1e9d6, M(-1, 5)), colored(new THREE.BoxGeometry(14.4, 0.6, 9.4), 0xb8ad98, M(-1, 10.2)), colored(new THREE.BoxGeometry(4, 22, 4), 0xf1e9d6, M(5.5, 11)), colored(new THREE.ConeGeometry(3, 6, 4), 0x7a8f96, M(5.5, 25, 0, 1, 1, 1, Math.PI / 4)), colored(new THREE.BoxGeometry(0.3, 2.4, 0.3), 0xe8d9a0, M(5.5, 29.2)), colored(new THREE.BoxGeometry(1.4, 0.3, 0.3), 0xe8d9a0, M(5.5, 29.6)), colored(new THREE.BoxGeometry(0.2, 4, 2.6), 0x5a3a24, M(-8.05, 2, 0)), colored(new THREE.CylinderGeometry(1.1, 1.1, 0.2, 16), 0x4a5a70, M(-8.05, 7.5, 0, 1, 1, 1, 0, Math.PI / 2))]);
  P.house = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })();
  P.roof = merge([colored(new THREE.ConeGeometry(0.75, 0.45, 4), 0xffffff, M(0, 1.2, 0, 1, 1, 1, Math.PI / 4))]);
  return P;
}
function buildingGeo(ur, vr) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      if (f === 2 || f === 3) { uv.setXY(i, 0.02, 0.02); continue; } // techo/piso
      uv.setXY(i, uv.getX(i) * ur, uv.getY(i) * vr);
    }
  }
  return g;
}

// ---------------- init ----------------
export function initWorld(scene, quality) {
  world.scene = scene;
  world.quality = quality;
  const T = makeTextures();
  world.tex = T;
  const mats = world.mats;
  mats.terrain = new THREE.MeshLambertMaterial({ vertexColors: true });
  world.time = { value: 0 };
  // textura de detalle en coordenadas de mundo (pasto, piedras, tierra)
  mats.terrain.onBeforeCompile = (sh) => {
    sh.uniforms.tDetail = { value: T.detail };
    sh.uniforms.tRock = { value: T.rock };
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vWN = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);');
    sh.fragmentShader = 'uniform sampler2D tDetail; uniform sampler2D tRock; varying vec3 vWP; varying vec3 vWN;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float dd = length(vWP - cameraPosition);
      float d1 = texture2D(tDetail, vWP.xz * 0.23).r;
      float d2 = texture2D(tDetail, vWP.xz * 0.037).r;
      float d3 = texture2D(tDetail, vWP.xz * 0.0051).r;
      float near = 1.0 - smoothstep(25.0, 180.0, dd);
      diffuseColor.rgb *= mix(1.0, 0.5 + d1, near * 0.9) * (0.72 + d2 * 0.56) * (0.8 + d3 * 0.4);
      // roca en las laderas empinadas (proyección triplanar simple)
      float slopeK = smoothstep(0.86, 0.62, normalize(vWN).y);
      if (slopeK > 0.01) {
        vec3 rk = texture2D(tRock, vWP.xy * 0.06).rgb * abs(vWN.z) + texture2D(tRock, vWP.zy * 0.06).rgb * abs(vWN.x) + texture2D(tRock, vWP.xz * 0.06).rgb * abs(vWN.y);
        vec3 rockCol = mix(diffuseColor.rgb, vec3(0.20, 0.18, 0.16), 0.45) * (rk * 1.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, slopeK);
      }`);
  };
  const waterWaves = (sh) => {
    sh.uniforms.uTime = world.time;
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uTime; varying vec3 vWP;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec2 q = vWP.xz;
      vec3 wn = vec3(
        sin(q.x * 0.35 + uTime * 1.3) * 0.5 + sin(q.x * 1.1 - q.y * 0.7 + uTime * 2.1) * 0.3 + sin((q.x + q.y) * 2.3 + uTime * 3.0) * 0.12,
        6.0,
        cos(q.y * 0.4 + uTime * 1.1) * 0.5 + sin(q.y * 1.3 + q.x * 0.5 - uTime * 1.7) * 0.3 + cos((q.x - q.y) * 2.1 - uTime * 2.6) * 0.12);
      normal = normalize((viewMatrix * vec4(normalize(wn), 0.0)).xyz);`);
  };
  mats.far = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  world.farUniform = { value: new THREE.Vector2() };
  mats.far.onBeforeCompile = (sh) => {
    sh.uniforms.uPlayer = world.farUniform;
    sh.vertexShader = 'uniform vec2 uPlayer;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float dd = distance(transformed.xz, uPlayer);\n transformed.y -= 45.0 * (1.0 - smoothstep(780.0, 1000.0, dd));');
  };
  mats.asfalto = new THREE.MeshLambertMaterial({ map: T.asf, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mats.autopista = new THREE.MeshLambertMaterial({ map: T.auto, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mats.ripio = new THREE.MeshLambertMaterial({ map: T.rip, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mats.skirt = new THREE.MeshLambertMaterial({ color: 0x77705f });
  mats.concrete = new THREE.MeshLambertMaterial({ map: T.concrete, color: 0xcfcfcb });
  mats.steel = new THREE.MeshLambertMaterial({ color: 0xbfc5c9 });
  mats.rail = new THREE.MeshLambertMaterial({ color: 0xd8d8d0 });
  mats.water = new THREE.MeshPhongMaterial({ color: 0x2f6f8f, shininess: 80, specular: 0x88aacc, transparent: true, opacity: 0.86 });
  mats.riverWater = new THREE.MeshPhongMaterial({ color: 0x6b6a4a, shininess: 60, specular: 0x667766, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mats.lakeWater = new THREE.MeshPhongMaterial({ color: 0x3b7fa6, shininess: 90, specular: 0x99bbdd, transparent: true, opacity: 0.9 });
  mats.veg = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const k of ['water', 'riverWater', 'lakeWater']) { mats[k].onBeforeCompile = waterWaves; mats[k].shininess = 140; }
  mats.water.specular.set(0xcfe4ff); mats.lakeWater.specular.set(0xcfe4ff); mats.riverWater.specular.set(0x9aa890);
  mats.building = new THREE.MeshLambertMaterial({ map: T.house.map, emissiveMap: T.house.em, emissive: 0xffffff, emissiveIntensity: 0 });
  mats.bMid = new THREE.MeshLambertMaterial({ map: T.mid.map, emissiveMap: T.mid.em, emissive: 0xffffff, emissiveIntensity: 0 });
  mats.bTower = new THREE.MeshPhongMaterial({ map: T.tower.map, emissiveMap: T.tower.em, emissive: 0xffffff, emissiveIntensity: 0, shininess: 90, specular: 0x8899aa });
  mats.sidewalk = new THREE.MeshLambertMaterial({ map: T.sidewalk });
  mats.street = new THREE.MeshLambertMaterial({ map: T.street, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mats.grass = new THREE.MeshLambertMaterial({ map: T.grass });
  mats.lampOn = new THREE.MeshBasicMaterial({ color: 0x555555 });
  mats.plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mats.plaza = new THREE.MeshLambertMaterial({ color: 0x5a5a5c, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  mats.pad = new THREE.MeshLambertMaterial({ map: T.concrete, color: 0xb0b0aa, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  mats.yellow = new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  mats.lamp = new THREE.MeshBasicMaterial({ color: 0x333333 });
  if (quality !== 'bajo') {
    const conv = { terrain: [0.95, 0], asfalto: [0.82, 0], autopista: [0.82, 0], ripio: [0.97, 0], skirt: [1, 0], concrete: [0.85, 0], steel: [0.45, 0.6], rail: [0.5, 0.4],
      veg: [0.85, 0], building: [0.88, 0], bMid: [0.8, 0], bTower: [0.12, 0.35], sidewalk: [0.9, 0], street: [0.85, 0], grass: [0.95, 0], plaza: [0.85, 0], pad: [0.9, 0],
      water: [0.05, 0.0], riverWater: [0.1, 0], lakeWater: [0.05, 0], far: [0.98, 0] };
    for (const [k, [rough, metal]] of Object.entries(conv)) {
      const o = mats[k]; if (!o) continue;
      const n = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal });
      for (const key of ['map', 'color', 'vertexColors', 'emissive', 'emissiveMap', 'emissiveIntensity', 'transparent', 'opacity', 'side', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'onBeforeCompile']) if (o[key] !== undefined) n[key] = o[key] && o[key].clone && key !== 'map' && key !== 'emissiveMap' ? o[key].clone() : o[key];
      if (k === 'water' || k === 'lakeWater') n.color.set(0x1d4c66);
      if (k === 'riverWater') n.color.set(0x4a5238);
      mats[k] = n; o.dispose();
    }
  }
  world.F = createFoliage(quality, world.time);
  world.grass = new Grass(scene, world.F, quality === 'bajo' ? 0 : quality === 'alto' ? 9000 : 5000);
  world.proto = protoGeos();
  world.bgeo = { house: buildingGeo(1, 1), mid: buildingGeo(2, 4), tower: buildingGeo(5, 12), tower2: buildingGeo(5, 24) };
  world.bmat = { house: mats.building, mid: mats.bMid, tower: mats.bTower, tower2: mats.bTower };
  // mar
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), mats.water);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.05; sea.renderOrder = -1;
  scene.add(sea); world.sea = sea;
  // lagos
  for (const L of LAKE_LIST) {
    const shape = new THREE.Shape(L.pts.map(([lon, lat]) => { const p = proj(lat, lon); return new THREE.Vector2(p.x, p.z); }));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, mats.lakeWater);
    m.position.y = L.level; scene.add(m);
  }
  computePOIs();
  const far = new THREE.Mesh(new THREE.BufferGeometry(), mats.far);
  far.frustumCulled = false; scene.add(far); world.far = far; world.farCenter = null; world.farJob = null;
}

// ---------------- puntos de interés ----------------
function cityDirs(c) {
  const dirs = [];
  for (const { e } of adj[c.id] || []) {
    if (e.type === 'balsa') { const o = CITY[e.a === c.id ? e.b : e.a]; dirs.push(Math.atan2(o.z - c.z, o.x - c.x)); continue; }
    const k = Math.min(e.pts.length - 1, Math.round((c.r + 20) / STEP));
    const p = e.a === c.id ? e.pts[k] : e.pts[e.pts.length - 1 - k];
    dirs.push(Math.atan2(p[1] - c.z, p[0] - c.x));
  }
  return dirs.sort((a, b) => a - b);
}
function gaps(dirs) {
  if (!dirs.length) return [{ a: 0, w: Math.PI * 2 }];
  const g = [];
  for (let i = 0; i < dirs.length; i++) {
    const a = dirs[i], b = i + 1 < dirs.length ? dirs[i + 1] : dirs[0] + Math.PI * 2;
    g.push({ a: (a + b) / 2, w: b - a });
  }
  return g.sort((x, y) => y.w - x.w);
}
function computePOIs() {
  const info = {};
  for (const c of CITY_LIST) {
    c.h = natural(c.x, c.z, info).h;
    const dirs = cityDirs(c);
    const gp = gaps(dirs);
    c.gaps = gp;
    const dist = c.type === 'c' ? Math.max(26, c.r * 0.62) : 22;
    const g0 = gp[0], g1 = gp[1] || { a: g0.a + Math.PI, w: 1 };
    const da = g1.w > 1.2 ? g1.a : g0.a + 0.9;
    c.depot = { x: c.x + Math.cos(g0.a) * dist, z: c.z + Math.sin(g0.a) * dist, ang: g0.a, kind: 'depot' };
    c.fuel = { x: c.x + Math.cos(da) * (dist * 0.85), z: c.z + Math.sin(da) * (dist * 0.85), ang: da, kind: 'fuel' };
    if (c.type === 'j' || c.type === 'f' || c.type === 'p') { c.fuel.x = c.x + Math.cos(g0.a) * 22; c.fuel.z = c.z + Math.sin(g0.a) * 22; c.fuel.ang = g0.a; c.depot = c.type === 'j' ? null : c.depot; }
    if (c.type === 'p' || c.type === 'f') c.depot = null;
    if (c.depot) world.pois.push({ ...c.depot, city: c });
    world.pois.push({ ...c.fuel, city: c });
  }
  // paradores en tramos largos
  for (const E of edges) {
    if (E.type === 'balsa' || E.realKm < 240) continue;
    const n = Math.floor(E.realKm / 190);
    for (let k = 1; k <= n; k++) {
      const s = E.len * k / (n + 1);
      const i = Math.round(s / STEP);
      if (E.flags[i]) continue;
      const p0 = E.pts[Math.max(0, i - 1)], p1 = E.pts[Math.min(E.pts.length - 1, i + 1)];
      const tx = p1[0] - p0[0], tz = p1[1] - p0[1], l = Math.hypot(tx, tz);
      const nx = -tz / l, nz = tx / l; // izquierda
      const off = E.halfW + 18;
      const x = E.pts[i][0] - nx * off, z = E.pts[i][1] - nz * off;
      world.pois.push({ kind: 'parador', x, z, ang: Math.atan2(-nz, -nx), edge: E, i, h: E.h[i], name: 'Parador ' + E.route + ' km ' + Math.round(E.realKm * k / (n + 1)) });
    }
  }
  // peajes
  for (const E of edges) {
    if (E.type !== 'autopista' || E.realKm < 40) continue;
    const i = Math.round(E.pts.length / 2);
    if (E.flags[i]) continue;
    world.tolls.push({ edge: E, i, x: E.pts[i][0], z: E.pts[i][1], price: Math.round(2500 + E.realKm * 25) });
  }
}

// ---------------- altura del suelo jugable ----------------
const _n = {}, _r = {}, _rv = {};
export function terrainH(x, z, info = _n) {
  natural(x, z, info);
  let h = info.h;
  const rh = ridgeH(x, z, info);
  const rv = nearestRiver(x, z, 90, _rv);
  info.river = null;
  if (rv.r) {
    const hw = rv.r.hw, d = rv.d;
    if (d < hw) { h = Math.min(h, rv.water - 0.6 - 3.2 * (1 - (d / hw) * (d / hw))); info.river = rv.r; }
    else if (d < hw + 36) h = Math.min(h, lerp(rv.water - 0.6, h, smooth(hw, hw + 36, d)));
    info.water = rv.water; info.riverD = d - hw;
  }
  const rr = nearestRoad(x, z, 75, _r);
  info.road = null;
  if (rr.e) {
    const E = rr.e;
    info.roadD = rr.d;
    const skip = rr.flag === 1 || (rr.flag === 2 && rv.r && rv.d < rv.r.hw + 30);
    if (!skip) {
      const f = 1 - smooth(E.halfW + 12, E.halfW + 52, rr.d);
      if (f > 0) h = lerp(h, rr.h - 0.3, f);
    }
    info.road = E;
  }
  if (rh > 0) {
    const f = rr.e ? smooth(rr.e.halfW + 16, 75, rr.d) : 1;
    const rf = rv.r ? smooth(rv.r.hw, rv.r.hw + 60, rv.d) : 1;
    h += rh * f * rf;
  }
  // ciudades niveladas
  const c = info.city;
  if (c && info.cityD < c.r * 1.6) h = lerp(h, c.h - 0.05, 1 - smooth(c.r * 1.05, c.r * 1.6, info.cityD));
  info.h = h;
  return h;
}

// suelo bajo una rueda: ruta o terreno
const _g = {};
export function groundAt(x, z, out = _g) {
  const rr = nearestRoad(x, z, 30, _r);
  out.surface = 'tierra'; out.edge = null; out.bridge = null; out.roadD = 99;
  if (rr.e) {
    out.roadD = rr.d; out.edge = rr.e; out.flag = rr.flag; out.bridge = rr.bridge;
    out.side = rr.side; out.tx = rr.tx; out.tz = rr.tz; out.i = rr.i; out.t = rr.t;
    if (rr.d <= rr.e.halfW + 0.4) { out.h = rr.h + 0.1; out.surface = rr.e.type === 'ripio' ? 'ripio' : 'asfalto'; return out; }
    if (rr.flag === 1 && rr.d < rr.e.halfW + 3) { out.h = rr.h + 0.1; out.surface = 'asfalto'; out.offBridge = true; return out; }
  }
  const c = nearestCityQuick(x, z);
  if (c && Math.hypot(c.x - x, c.z - z) < c.r * 1.05) { out.h = c.h + 0.05; out.surface = 'ciudad'; out.city = c; return out; }
  out.h = terrainH(x, z, _n) + 0.05;
  out.water = _n.river || (_n.sea < -0.8) || (_n.lake && _n.lakeD > 0.2);
  out.waterH = _n.river ? _n.water : (_n.lake ? _n.lake.level : 0);
  return out;
}
function nearestCityQuick(x, z) { natural(x, z, _n); return _n.city; }

// ---------------- colores del terreno ----------------
const CROPS = [[0.42, 0.6, 0.22], [0.72, 0.66, 0.3], [0.5, 0.42, 0.28], [0.55, 0.68, 0.3], [0.36, 0.52, 0.2]];
const QUEB = [[0.71, 0.38, 0.24], [0.79, 0.55, 0.35], [0.56, 0.36, 0.45], [0.62, 0.56, 0.35], [0.42, 0.48, 0.3], [0.78, 0.68, 0.5]];
function snowLine(lat) { return lat > -28 ? 5300 : lat > -34 ? lerp(5300, 4000, (-28 - lat) / 6) : lat > -42 ? lerp(4000, 1900, (-34 - lat) / 8) : lat > -52 ? lerp(1900, 1200, (-42 - lat) / 10) : 750; }
function terrainColor(info, x, z, slope, out) {
  let [r, g, b] = BIOME_INFO[info.biome].color;
  const v = fbm(x / 90, z / 90, 2, 41) * 0.07;
  if (info.biome === 'pampa' || info.biome === 'litoral' || (info.biome === 'chaco' && fbm(x / 800, z / 800, 1, 3) > 0.2)) {
    const cx = Math.floor((x + fbm(x / 200, z / 200, 1, 9) * 30) / 70), cz = Math.floor((z + fbm(z / 200, x / 200, 1, 8) * 30) / 90);
    const k = Math.abs((cx * 7919 + cz * 104729) % CROPS.length);
    [r, g, b] = CROPS[k];
  }
  if (info.biome === 'quebrada' || (info.biome === 'puna' && info.elev < 3900)) {
    const band = Math.floor(info.h * 0.45 + fbm(x / 300, z / 300, 2, 5) * 3);
    const q = QUEB[((band % QUEB.length) + QUEB.length) % QUEB.length];
    const k = clamp(slope * 2.5, 0, 1) * 0.85;
    r = lerp(r, q[0], k); g = lerp(g, q[1], k); b = lerp(b, q[2], k);
  }
  if (info.biome === 'selva') { const k = clamp(slope * 3, 0, 0.6); r = lerp(r, 0.6, k); g = lerp(g, 0.27, k); b = lerp(b, 0.16, k); }
  // roca en pendientes
  const rk = clamp((slope - 0.35) * 2, 0, 0.8);
  r = lerp(r, 0.47, rk); g = lerp(g, 0.44, rk); b = lerp(b, 0.4, rk);
  // nieve
  const sl = snowLine(info.lat) + fbm(x / 250, z / 250, 2, 13) * 300;
  if (info.elev + (info.h - info.elev * VS) / VS * 0.5 > sl) { const k = clamp((info.elev - sl) / 300 + 0.4, 0, 1) * (1 - clamp(slope - 0.9, 0, 1)); r = lerp(r, 0.94, k); g = lerp(g, 0.95, k); b = lerp(b, 0.97, k); }
  if (info.salar > 0.3) { const k = smooth(0.3, 0.7, info.salar); r = lerp(r, 0.95, k); g = lerp(g, 0.95, k); b = lerp(b, 0.93, k); }
  // playas
  if (info.sea < 1.6 || info.h < 0.4) { const k = info.h < 0.4 ? 1 : 1 - info.sea / 1.6; r = lerp(r, 0.83, k); g = lerp(g, 0.76, k); b = lerp(b, 0.58, k); }
  if (info.river && info.h < info.water) { r = 0.45; g = 0.42; b = 0.32; }
  else if (info.riverD !== undefined && info.riverD < 10) { const k = 1 - info.riverD / 10; r = lerp(r, 0.4, k * 0.5); g = lerp(g, 0.46, k * 0.5); b = lerp(b, 0.26, k * 0.5); }
  // banquina
  if (info.road && info.roadD < info.road.halfW + 4) { const k = 1 - smooth(info.road.halfW + 1, info.road.halfW + 4, info.roadD); const gr = info.road.type === 'ripio' ? [0.6, 0.52, 0.4] : [0.5, 0.48, 0.42]; r = lerp(r, gr[0], k); g = lerp(g, gr[1], k); b = lerp(b, gr[2], k); }
  out[0] = Math.pow(clamp(r + v, 0, 1), 2.2); out[1] = Math.pow(clamp(g + v, 0, 1), 2.2); out[2] = Math.pow(clamp(b + v * 0.8, 0, 1), 2.2);
}

// ---------------- chunks ----------------
function chunkKey(cx, cz) { return cx + ',' + cz; }
export function updateWorld(px, pz, budgetMs = 7) {
  const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
  const want = new Set();
  for (let a = -LOAD_R; a <= LOAD_R; a++) for (let b = -LOAD_R; b <= LOAD_R; b++) {
    const k = chunkKey(ccx + a, ccz + b); want.add(k);
    if (!world.chunks.has(k)) {
      const ch = { cx: ccx + a, cz: ccz + b, group: new THREE.Group(), gen: null, done: false, dist: Math.hypot(a, b) };
      ch.gen = buildChunk(ch);
      world.chunks.set(k, ch);
    }
  }
  for (const [k, ch] of world.chunks) {
    if (!want.has(k) && (Math.abs(ch.cx - ccx) > LOAD_R + 1 || Math.abs(ch.cz - ccz) > LOAD_R + 1)) { disposeChunk(ch); world.chunks.delete(k); }
  }
  const t0 = performance.now();
  const pending = [...world.chunks.values()].filter(c => !c.done).sort((a, b) => (Math.hypot(a.cx - ccx, a.cz - ccz)) - (Math.hypot(b.cx - ccx, b.cz - ccz)));
  for (const ch of pending) {
    while (performance.now() - t0 < budgetMs) {
      const r = ch.gen.next();
      if (r.done) { ch.done = true; world.scene.add(ch.group); break; }
    }
    if (performance.now() - t0 >= budgetMs) break;
  }
  updateFar(px, pz);
  world.farUniform.value.set(px, pz);
  return pending.length;
}
const GRASS = { pampa: [0.9, 'green'], litoral: [0.9, 'green'], chaco: [0.7, 'green'], sierras: [0.6, 'green'], andino: [0.65, 'green'], fuego_bosque: [0.6, 'green'], fuego_estepa: [0.8, 'dry'], yungas: [0.8, 'green'], selva: [0.6, 'green'], estepa: [0.6, 'dry'], puna: [0.35, 'dry'], cuyo: [0.3, 'dry'], quebrada: [0.15, 'dry'] };
const _gc = new THREE.Color(), _gr = {};
function grassSample(x, z) {
  const ch = world.chunks.get(chunkKey(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
  if (!ch || !ch.H) return null;
  const fx = (x - ch.x0) / ch.step, fz = (z - ch.z0) / ch.step, N = ch.N;
  const i = Math.min(N - 2, Math.max(0, Math.floor(fx))), j = Math.min(N - 2, Math.max(0, Math.floor(fz)));
  const tx = fx - i, tz = fz - j;
  const inf = ch.infos[(j + (tz > 0.5 ? 1 : 0)) * N + i + (tx > 0.5 ? 1 : 0)];
  const G = GRASS[inf.biome]; if (!G) return null;
  if (Math.random() > G[0] || inf.cityIn || inf.lake || inf.sea < 0.5 || inf.h < 0.6 || inf.salar > 0.3) return null;
  if (inf.river || (inf.riverD !== undefined && inf.riverD < 3)) return null;
  if (inf.road && inf.roadD < inf.road.halfW + 14) { const nr = nearestRoad(x, z, 30, _gr); if (nr.e && nr.d < nr.e.halfW + 1.6) return null; }
  const H = ch.H;
  const h00 = H[j * N + i], h10 = H[j * N + i + 1], h01 = H[(j + 1) * N + i], h11 = H[(j + 1) * N + i + 1];
  const h = tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  if (Math.abs(h10 - h00) + Math.abs(h01 - h00) > ch.step * 1.3) return null; // muy empinado
  const [r, g, b] = BIOME_INFO[inf.biome].color;
  _gc.setRGB(0.62 + r * 0.55, 0.62 + g * 0.55, 0.62 + b * 0.5, THREE.SRGBColorSpace);
  return { h, kind: G[1], tint: _gc };
}
export function updateGrass(x, z) { if (world.grass) world.grass.update(x, z, grassSample); }
export function loadedAround(px, pz) {
  const ch = world.chunks.get(chunkKey(Math.floor(px / CHUNK), Math.floor(pz / CHUNK)));
  return ch && ch.done;
}
function disposeChunk(ch) {
  world.scene.remove(ch.group);
  ch.group.traverse(o => { if (o.geometry && (!o.userData.shared || o.userData.ownGeo)) o.geometry.dispose(); if (o.material && o.userData.ownMat) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  if (ch.colliderKey) world.colliders.delete(ch.colliderKey);
}

function* buildChunk(ch) {
  const x0 = ch.cx * CHUNK, z0 = ch.cz * CHUNK;
  const N = RES + 1, step = CHUNK / RES;
  const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
  const H = new Float32Array(N * N);
  const infos = new Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const info = {};
      terrainH(x, z, info);
      H[j * N + i] = info.h;
      infos[j * N + i] = { biome: info.biome, lat: info.lat, elev: info.elev, h: info.h, sea: info.sea, salar: info.salar, river: info.river, water: info.water, riverD: info.riverD, road: info.road, roadD: info.roadD, cityIn: info.cityD < info.city.r * 1.15, lake: info.lake && info.lakeD > -0.3 };
      pos.set([x, info.h, z], (j * N + i) * 3);
    }
    if (j % 6 === 5) yield;
  }
  const c3 = [0, 0, 0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    const hx = H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)];
    const hz = H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i];
    const slope = Math.hypot(hx, hz) / (2 * step);
    terrainColor(infos[k], x0 + i * step, z0 + j * step, slope, c3);
    col.set(c3, k * 3);
  }
  const idx = [];
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  ch.H = H; ch.infos = infos; ch.N = N; ch.step = step; ch.x0 = x0; ch.z0 = z0;
  const tm = new THREE.Mesh(g, world.mats.terrain); tm.receiveShadow = true;
  ch.group.add(tm);
  yield;
  buildRoads(ch, x0, z0);
  yield;
  buildRivers(ch, x0, z0);
  yield;
  for (const c of CITY_LIST) if (c.x >= x0 && c.x < x0 + CHUNK && c.z >= z0 && c.z < z0 + CHUNK) { buildCity(ch, c); yield; }
  for (const p of world.pois) if (p.kind === 'parador' && p.x >= x0 && p.x < x0 + CHUNK && p.z >= z0 && p.z < z0 + CHUNK) buildParador(ch, p);
  for (const t of world.tolls) if (t.x >= x0 && t.x < x0 + CHUNK && t.z >= z0 && t.z < z0 + CHUNK) buildToll(ch, t);
  yield;
  yield* buildScenery(ch, x0, z0, H, infos, N, step);
  buildSigns(ch, x0, z0);
}

// ---------------- rutas ----------------
function ribbon(list, P, H, i0, i1, wL, wR, dy, vScale, uL = 0, uR = 1, fixedY = null) {
  // list: {pos:[], uv:[], idx:[]}
  const base = list.pos.length / 3;
  for (let i = i0; i <= i1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const nx = -tz, nz = tx;
    const y = H[i] + dy;
    const yL = fixedY ? fixedY(i, 'L') : y, yR = fixedY ? fixedY(i, 'R') : y;
    list.pos.push(P[i][0] + nx * wL, yL, P[i][1] + nz * wL, P[i][0] + nx * wR, yR, P[i][1] + nz * wR);
    const v = i * STEP / vScale;
    list.uv.push(uL, v, uR, v);
    if (i > i0) { const k = base + (i - i0) * 2; list.idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
}
function meshFrom(list, mat, uv = true) {
  if (!list.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(list.uv, 2));
  g.setIndex(list.idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true;
  return m;
}
const L = () => ({ pos: [], uv: [], idx: [] });
function buildRoads(ch, x0, z0) {
  const lists = { asfalto: L(), ripio: L(), autopista: L(), skirt: L(), rail: L(), concrete: L(), steel: L() };
  const runs = [];
  const seen = new Set();
  roadsNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.75, (E, i) => {
    const mx = (E.pts[i - 1][0] + E.pts[i][0]) / 2, mz = (E.pts[i - 1][1] + E.pts[i][1]) / 2;
    if (mx < x0 || mx >= x0 + CHUNK || mz < z0 || mz >= z0 + CHUNK) return;
    seen.add(E.id * 100000 + i);
  });
  // agrupar en corridas
  const ids = [...seen].sort((a, b) => a - b);
  let cur = null;
  for (const v of ids) {
    const e = (v / 100000) | 0, i = v % 100000;
    if (cur && cur.e === e && cur.i1 === i - 1) cur.i1 = i;
    else { cur = { e, i0: i - 1, i1: i }; runs.push(cur); }
  }
  for (const r of runs) {
    const E = edges[r.e];
    const P = E.pts, Hh = E.h, w = E.halfW;
    ribbon(lists[E.type], P, Hh, r.i0, r.i1, w, -w, 0.12, E.type === 'autopista' ? 14 : 12);
    // taludes (faldones) a los costados para tapar uniones
    const sk = (side) => (i) => Hh[i] - 1.6;
    // sólo donde no es puente
    let s0 = -1;
    for (let i = r.i0; i <= r.i1 + 1; i++) {
      const isB = i <= r.i1 && E.flags[i] === 1;
      if (i <= r.i1 && !isB) { if (s0 < 0) s0 = i; }
      else if (s0 >= 0) {
        const e1 = Math.min(i, r.i1);
        if (e1 > s0) {
          ribbon(lists.skirt, P, Hh, s0, e1, w + 2.2, w, 0.1, 10, 0, 1, (k, s) => s === 'L' ? Hh[k] - 0.9 : Hh[k] + 0.1);
          ribbon(lists.skirt, P, Hh, s0, e1, -w, -w - 2.2, 0.1, 10, 0, 1, (k, s) => s === 'L' ? Hh[k] + 0.1 : Hh[k] - 0.9);
        }
        s0 = -1;
      }
    }
    // puentes
    for (const br of E.bridges) {
      const a = Math.max(br.i0, r.i0), b = Math.min(br.i1, r.i1);
      if (a > b) continue;
      if (!br.tunnel) {
        // tablero
        ribbon(lists.concrete, P, Hh, a, b, w + 0.6, -w - 0.6, -0.05, 8, 0, 1, (k) => Hh[k] - 1.4);
        ribbon(lists.concrete, P, Hh, a, b, w + 0.6, w + 0.6, 0, 8, 0, 1, (k, s) => s === 'L' ? Hh[k] - 1.4 : Hh[k] + 0.12);
        ribbon(lists.concrete, P, Hh, a, b, -w - 0.6, -w - 0.6, 0, 8, 0, 1, (k, s) => s === 'L' ? Hh[k] + 0.12 : Hh[k] - 1.4);
        // barandas
        for (const sgn of [1, -1]) {
          ribbon(lists.rail, P, Hh, a, b, sgn * (w + 0.5), sgn * (w + 0.5), 0, 4, 0, 1, (k, s) => s === 'L' ? Hh[k] + 0.12 : Hh[k] + 1.1);
          ribbon(lists.rail, P, Hh, a, b, sgn * (w + 0.5), sgn * (w + 0.5), 0, 4, 0, 1, (k, s) => s === 'L' ? Hh[k] + 1.1 : Hh[k] + 0.12);
        }
        // pilares
        for (let k = Math.ceil(a / 4) * 4; k <= b; k += 4) {
          if (k <= br.i0 + 1 || k >= br.i1 - 1) continue;
          const groundY = br.water - 4;
          const hh = Hh[k] - 1.4 - groundY;
          if (hh < 1) continue;
          const p = P[k];
          const ang = Math.atan2(P[Math.min(P.length - 1, k + 1)][1] - P[Math.max(0, k - 1)][1], P[Math.min(P.length - 1, k + 1)][0] - P[Math.max(0, k - 1)][0]);
          for (const sgn of [1, -1]) {
            const ox = -Math.sin(ang) * sgn * (w - 1.5), oz = Math.cos(ang) * sgn * (w - 1.5);
            const pg = new THREE.BoxGeometry(1.4, hh, 1.4); pg.translate(p[0] + ox, groundY + hh / 2, p[1] + oz);
            addGeo(lists.concrete, pg);
          }
        }
        if (br.cable && br.ic >= a && br.ic <= b) {
          // pilonos y obenques
          for (const off of [-0.22, 0.22]) {
            const k = Math.round(br.ic + off * (br.i1 - br.i0));
            const p = P[clamp(k, 0, P.length - 1)];
            const ang = Math.atan2(P[Math.min(P.length - 1, k + 1)][1] - P[Math.max(0, k - 1)][1], P[Math.min(P.length - 1, k + 1)][0] - P[Math.max(0, k - 1)][0]);
            const top = Hh[k] + 38;
            for (const sgn of [1, -1]) {
              const ox = -Math.sin(ang) * sgn * (w + 1.6), oz = Math.cos(ang) * sgn * (w + 1.6);
              const pg = new THREE.BoxGeometry(1.8, top - (br.water - 4), 1.8); pg.translate(p[0] + ox, (top + br.water - 4) / 2, p[1] + oz);
              addGeo(lists.concrete, pg);
              for (let c = 1; c <= 6; c++) for (const dir of [1, -1]) {
                const kk = clamp(k + dir * c * 3, 0, P.length - 1);
                const q = P[kk];
                addLine(lists.steel, [p[0] + ox, top - c * 2.2, p[1] + oz], [q[0] + ox, Hh[kk] + 1.2, q[1] + oz], 0.18);
              }
            }
            const cb = new THREE.BoxGeometry(1.5, 1.5, (w + 1.6) * 2); cb.rotateY(-ang); cb.translate(p[0], top - 1, p[1]); addGeo(lists.concrete, cb);
          }
        }
      } else {
        // túnel: paredes y techo
        const tw = w + 1.2;
        ribbon(lists.concrete, P, Hh, a, b, tw, tw, 0, 6, 0, 1, (k, s) => s === 'L' ? Hh[k] : Hh[k] + 7);
        ribbon(lists.concrete, P, Hh, a, b, -tw, -tw, 0, 6, 0, 1, (k, s) => s === 'L' ? Hh[k] + 7 : Hh[k]);
        const inner = (k) => { const n = natural(P[k][0], P[k][1], {}).h; return Hh[k] + 7 < n - 0.5; };
        let s0 = -1;
        for (let k = a; k <= b + 1; k++) {
          const ok = k <= b && (Hh[k] < (br.water - 3) || inner(k));
          if (ok && s0 < 0) s0 = k;
          if (!ok && s0 >= 0) { if (k - 1 > s0) ribbon(lists.concrete, P, Hh, s0, k - 1, -tw, tw, 7, 6); s0 = -1; }
        }
      }
    }
  }
  const mt = world.mats;
  for (const [k, mat] of [['asfalto', mt.asfalto], ['ripio', mt.ripio], ['autopista', mt.autopista], ['skirt', mt.skirt], ['concrete', mt.concrete], ['rail', mt.rail], ['steel', mt.steel]]) {
    const m = meshFrom(lists[k], mat, k !== 'skirt');
    if (m) { if (k === 'concrete' || k === 'rail') m.material.side = THREE.DoubleSide; ch.group.add(m); }
  }
}
function addGeo(list, g) {
  const base = list.pos.length / 3;
  const p = g.attributes.position.array, uv = g.attributes.uv ? g.attributes.uv.array : null;
  for (let i = 0; i < p.length; i++) list.pos.push(p[i]);
  for (let i = 0; i < p.length / 3; i++) list.uv.push(uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0);
  const id = g.index.array; for (let i = 0; i < id.length; i++) list.idx.push(base + id[i]);
}
function addLine(list, a, b, r) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = new THREE.BoxGeometry(r, r, len);
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(0, 1, 0));
  g.applyMatrix4(m); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  addGeo(list, g);
}

function buildRivers(ch, x0, z0) {
  const list = L();
  const segs = new Map();
  riversNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.75, (R, i) => {
    const mx = (R.pts[i - 1][0] + R.pts[i][0]) / 2, mz = (R.pts[i - 1][1] + R.pts[i][1]) / 2;
    if (mx < x0 - 2 || mx >= x0 + CHUNK + 2 || mz < z0 - 2 || mz >= z0 + CHUNK + 2) return;
    if (!segs.has(R)) segs.set(R, []);
    segs.get(R).push(i);
  });
  for (const [R, ids] of segs) {
    ids.sort((a, b) => a - b);
    let s = ids[0] - 1, prev = ids[0];
    const flush = (a, b) => ribbon(list, R.pts, R.water, a, b, R.hw + 4, -R.hw - 4, 0, 30);
    for (let k = 1; k < ids.length; k++) { if (ids[k] !== prev + 1) { flush(s, prev); s = ids[k] - 1; } prev = ids[k]; }
    flush(s, prev);
  }
  const m = meshFrom(list, world.mats.riverWater);
  if (m) ch.group.add(m);
}

// ---------------- ciudades ----------------
const FACADES = [0xf3efe6, 0xe8dcc6, 0xd9c3a5, 0xc98e6b, 0xbfd2de, 0xdcdcdc, 0xe9d8a6, 0xb5a28c, 0xa9b8a0, 0xf0c9b0];
function buildCity(ch, c) {
  const r = rand(c.id.length * 977 + Math.floor(c.x));
  const grp = ch.group;
  const y = c.h;
  // plaza central de asfalto
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(c.type === 'c' ? 18 : 12, 24), world.mats.plaza);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(c.x, y + 0.12, c.z); grp.add(plaza);
  const colliders = [];
  const avoid = [];
  if (c.depot) avoid.push(c.depot); avoid.push(c.fuel);
  const near = (x, z, d) => { const rr = nearestRoad(x, z, d + 12, {}); return rr.e && rr.d < rr.e.halfW + d; };
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  if (c.type === 'c') {
    buildGrid(grp, c, r, y, colliders, avoid, near, dummy, color);
  } else {
    // paraje: algunas casas
    for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2, d = 12 + r() * 6;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      if (near(x, z, 5) || Math.hypot(c.fuel.x - x, c.fuel.z - z) < 18) continue;
      const m = new THREE.Mesh(world.bgeo.house, world.mats.building);
      m.userData.shared = true;
      m.position.set(x, y - 0.2, z); m.scale.set(6, 3.5, 7); m.rotation.y = a;
      grp.add(m); colliders.push({ x, z, r: 4 });
    }
  }
  if (c.depot) buildDepot(grp, c, colliders);
  buildFuel(grp, c.fuel, y, colliders, c.type === 'c' ? 'ESTACIÓN DE SERVICIO' : 'COMBUSTIBLE');
  if (c.type === 'f') {
    const b = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 8), world.mats.concrete); b.position.set(c.x + Math.cos(c.gaps[0].a + 1) * 22, y + 2.5, c.z + Math.sin(c.gaps[0].a + 1) * 22); grp.add(b);
    grp.add(signMesh(['ADUANA', c.name.replace(/\s*\(.*\)/, '')], b.position.x, y + 6, b.position.z, Math.atan2(c.z - b.position.z, c.x - b.position.x), '#1d4f91'));
  }
  if (c.type === 'p') {
    // balsa amarrada
    const o = CITY[(adj[c.id].find(a => a.e.type === 'balsa') || {}).to];
    if (o) {
      const ang = Math.atan2(o.z - c.z, o.x - c.x);
      let bx = c.x, bz = c.z;
      for (let k = 0; k < 40; k++) { bx += Math.cos(ang) * 4; bz += Math.sin(ang) * 4; if (natural(bx, bz, {}).h < -1) break; }
      const ferry = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 14), new THREE.MeshLambertMaterial({ color: 0xcc3322 })); hull.position.y = 0.5; ferry.add(hull);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(40, 0.4, 14), world.mats.concrete); deck.position.y = 2.2; ferry.add(deck);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 4), world.mats.plain); bridge.position.set(10, 5, 6); ferry.add(bridge);
      ferry.position.set(bx + Math.cos(ang) * 22, 0, bz + Math.sin(ang) * 22); ferry.rotation.y = -ang;
      ferry.traverse(m => m.userData.ownMat = m.material && m.material !== world.mats.concrete && m.material !== world.mats.plain);
      grp.add(ferry);
      grp.add(signMesh(['BALSA', 'Cruce Primera Angostura'], c.x + Math.cos(ang + 0.7) * 16, y + 3.5, c.z + Math.sin(ang + 0.7) * 16, ang + Math.PI, '#1d4f91'));
    }
  }
  world.colliders.set('city:' + c.id, colliders);
  ch.colliderKey = 'city:' + c.id;
}
// ---------------- ciudades en cuadrícula (manzanas) ----------------
const ADOBE = [0xc9a27e, 0xb98b62, 0xd8c3a4, 0xa8785a, 0xe6dccb, 0xbf9a74];
const SHOPS = [0xc0392b, 0x2471a3, 0x1e8449, 0xd68910, 0x7d3c98, 0x117a65];
function buildGrid(grp, c, r, y, colliders, avoid, near, dummy, color) {
  const dirs = cityDirs(c);
  const A = dirs.length ? dirs[0] : 0;
  const ca = Math.cos(A), sa = Math.sin(A);
  const W = (u, v) => [c.x + u * ca - v * sa, c.z + u * sa + v * ca];
  const B = 25, L = 17.5, R = c.r * 1.03;
  const n = Math.ceil(R / B) + 1;
  const big = c.pop > 250, mid = c.pop > 40;
  // asfalto de calles: un disco con la textura de calle
  const st = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 40), world.mats.street);
  st.rotation.x = -Math.PI / 2; st.position.set(c.x, y + 0.08, c.z);
  const uv = st.geometry.attributes.uv; const pos = st.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 14, pos.getY(i) / 14);
  st.receiveShadow = true; grp.add(st);
  const blocks = []; const stt0 = c._stats = { cand: 0, road: 0, avoid: 0, sea: 0 };
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
    const u = (i + 0.5) * B, v = (j + 0.5) * B;
    const d = Math.hypot(u, v);
    if (d + L * 0.5 > R) continue;
    stt0.cand++;
    const [bx, bz] = W(u, v);
    // libre de rutas, del centro de cargas, de la estación y del mar
    let blocked = false;
    for (const [du, dv] of [[0, 0], [-L / 2, -L / 2], [L / 2, -L / 2], [-L / 2, L / 2], [L / 2, L / 2], [0, -L / 2], [0, L / 2], [-L / 2, 0], [L / 2, 0]]) {
      const [px, pz] = W(u + du, v + dv);
      if (near(px, pz, 1.5)) { blocked = true; break; }
    }
    if (blocked) { stt0.road++; }
    if (avoid.some(p => Math.hypot(p.x - bx, p.z - bz) < (blocked ? 26 : 21) || segDist(c.x, c.z, p.x, p.z, bx, bz) < 10.5)) { stt0.avoid++; continue; }
    const nat = natural(bx, bz, {});
    if (nat.sea < 0.6 || (nat.lake && nat.lakeD > -0.4)) { stt0.sea++; continue; }
    blocks.push({ u, v, d, bx, bz, partial: blocked });
  }
  if (!blocks.length) return;
  blocks.sort((p, q) => p.d - q.d);
  const full = blocks.filter(b => !b.partial);
  const plaza = full[0] || null;
  const churchB = full[1] || null;
  const slabs = blocks.filter(b => !b.partial);
  // veredas (manzanas elevadas)
  const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), world.mats.sidewalk, Math.max(1, slabs.length)); slab.userData.ownGeo = true;
  slab.count = slabs.length;
  slabs.forEach((b, k) => { dummy.position.set(b.bx, y + 0.02, b.bz); dummy.rotation.set(0, -A, 0); dummy.scale.set(L, 0.34, L); dummy.updateMatrix(); slab.setMatrixAt(k, dummy.matrix); });
  slab.receiveShadow = true; grp.add(slab);
  const B_ = { house: [], mid: [], tower: [], tower2: [] }, roofs = [], tanks = [], awn = [], trees = [], lamps = [], cars = [];
  let curB = null;
  const add = (kind, u, v, w, dp, h, col) => {
    const [x, z] = W(u, v);
    if (curB && curB.partial && near(x, z, Math.max(w, dp) * 0.75 + 2)) return;
    B_[kind].push({ x, z, w, d: dp, h, col });
    colliders.push({ x, z, r: Math.max(w, dp) * 0.5 });
    if (kind === 'house' && r() < 0.5) roofs.push({ x, z, w, d: dp, h, col: r() < 0.7 ? 0xa8442e : 0x6e6e6e });
    else if (kind !== 'tower' && kind !== 'tower2' && r() < 0.65) { const [tx, tz] = W(u + (r() - 0.5) * w * 0.5, v + (r() - 0.5) * dp * 0.5); tanks.push({ x: tx, z: tz, y: h }); }
    if (kind === 'mid' && r() < 0.6) { const [ax, az] = W(u, v + (v > 0 ? -1 : 1) * 0); awn.push({ x, z, w, d: dp, col: SHOPS[(r() * SHOPS.length) | 0] }); }
  };
  for (const b of blocks) {
    curB = b;
    if (b === plaza) continue;
    if (b === churchB) {
      const [x, z] = W(b.u, b.v);
      const ch = new THREE.Mesh(world.proto.church, world.mats.veg); ch.userData.shared = true;
      const face = Math.atan2(plaza.bz - b.bz, plaza.bx - b.bx);
      ch.position.set(x, y + 0.18, z); ch.rotation.y = -face + Math.PI; ch.castShadow = true; grp.add(ch);
      colliders.push({ x, z, r: 9 });
      continue;
    }
    const t = 1 - b.d / R;
    const zone = big && t > 0.5 ? 'centro' : mid && t > 0.3 ? 'medio' : 'barrio';
    const pal = c.lat > -28.5 && c.lon < -64.8 && c.pop < 60 ? ADOBE : FACADES;
    const fac = () => pal[(r() * pal.length) | 0];
    if (zone === 'centro') {
      if (r() < 0.35) { const h = 30 + r() * (c.pop > 900 ? 75 : 35); add(h > 58 ? 'tower2' : 'tower', b.u, b.v, 14.5, 14.5, h, r() < 0.5 ? 0xffffff : 0xdfe8f0); }
      else for (const [qu, qv] of [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]]) {
        if (r() < 0.08) continue;
        const tall = r() < 0.45;
        const h = tall ? 24 + r() * (c.pop > 900 ? 50 : 26) : 9 + r() * 12;
        const kind = !tall ? 'mid' : h > 55 ? 'tower2' : 'tower';
        add(kind, b.u + qu, b.v + qv, 8, 8, h, kind === 'mid' ? fac() : (r() < 0.5 ? 0xffffff : 0xdfe8f0));
      }
    } else {
      for (const [qu, qv] of [[-4.6, -4.6], [4.6, -4.6], [-4.6, 4.6], [4.6, 4.6]]) {
        if (r() < 0.1) continue;
        const m = zone === 'medio' && r() < 0.5;
        add(m ? 'mid' : 'house', b.u + qu, b.v + qv, 7.2, 7.2, m ? 7 + r() * 9 : 3.4 + r() * 2.2, fac());
      }
    }
    // árboles de vereda, faroles y autos estacionados
    for (const [su, sv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const k of [-4.5, 4.5]) {
        const ou = su ? su * (L / 2 - 0.7) : k, ov = sv ? sv * (L / 2 - 0.7) : k;
        if (r() < 0.4) { const [tx, tz] = W(b.u + ou, b.v + ov); if (!b.partial || !near(tx, tz, 3)) trees.push({ x: tx, z: tz, s: 4.5 + r() * 2 }); }
        if (r() < 0.3) {
          const cu = su ? su * (L / 2 + 1.3) : k, cv = sv ? sv * (L / 2 + 1.3) : k;
          const [cx, cz] = W(b.u + cu, b.v + cv);
          if (!near(cx, cz, 2)) { cars.push({ x: cx, z: cz, rot: -A + (su ? Math.PI / 2 : 0), col: [0xffffff, 0xc0c0c0, 0x2a2a2a, 0xa02020, 0x1d4fa0, 0x6b6b6b, 0x8a7a5a][(r() * 7) | 0] }); colliders.push({ x: cx, z: cz, r: 1.6 }); }
        }
      }
    }
    const [lx, lz] = W(b.u + L / 2 + 1, b.v + L / 2 + 1);
    if (!near(lx, lz, 1)) lamps.push({ x: lx, z: lz, rot: -A + Math.PI * 0.75 });
  }
  // plaza central con monumento y árboles
  if (plaza) {
    const [px, pz] = W(plaza.u, plaza.v);
    const g = new THREE.Mesh(new THREE.BoxGeometry(L - 1.5, 0.4, L - 1.5), world.mats.grass); g.position.set(px, y + 0.05, pz); g.rotation.y = -A; g.receiveShadow = true; grp.add(g);
    for (const rot of [0, Math.PI / 2]) { const pth = new THREE.Mesh(new THREE.BoxGeometry(L - 1.5, 0.42, 2.2), world.mats.sidewalk); pth.position.set(px, y + 0.06, pz); pth.rotation.y = -A + rot; grp.add(pth); }
    const stt = new THREE.Mesh(world.proto.statue, world.mats.veg); stt.userData.shared = true; stt.position.set(px, y + 0.25, pz); stt.rotation.y = -A; stt.castShadow = true; grp.add(stt);
    colliders.push({ x: px, z: pz, r: 2 });
    for (const [qu, qv] of [[-5, -5], [5, -5], [-5, 5], [5, 5], [-7, 0], [7, 0], [0, -7], [0, 7]]) { const [tx, tz] = W(plaza.u + qu, plaza.v + qv); trees.push({ x: tx, z: tz, s: 7 + r() * 3 }); }
  }
  // instancias
  for (const kind of ['house', 'mid', 'tower', 'tower2']) {
    const arr = B_[kind]; if (!arr.length) continue;
    const im = new THREE.InstancedMesh(world.bgeo[kind], world.bmat[kind], arr.length); im.userData.shared = true;
    arr.forEach((b, i) => { dummy.position.set(b.x, y + 0.15, b.z); dummy.rotation.set(0, -A, 0); dummy.scale.set(b.w, b.h, b.d); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); im.setColorAt(i, color.set(b.col)); });
    im.castShadow = world.quality !== 'bajo'; im.receiveShadow = true; grp.add(im);
  }
  const inst = (proto, mat, list, fn) => { if (!list.length) return; const im = new THREE.InstancedMesh(proto, mat, list.length); im.userData.shared = true; list.forEach((o, i) => { fn(o); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); if (o.col !== undefined) im.setColorAt(i, color.set(o.col)); }); grp.add(im); return im; };
  inst(world.proto.roof, world.mats.veg, roofs, (b) => { dummy.position.set(b.x, y + 0.15 + b.h - 1.08, b.z); dummy.rotation.set(0, -A, 0); dummy.scale.set(b.w * 0.97, 1.6, b.d * 0.97); });
  inst(world.proto.tank, world.mats.veg, tanks, (t) => { dummy.position.set(t.x, y + 0.15 + t.y + 0.5, t.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1.1, 1.3, 1.1); });
  inst(world.proto.awning, world.mats.veg, awn, (a) => { const [ox, oz] = [Math.cos(A + Math.PI / 2), Math.sin(A + Math.PI / 2)]; dummy.position.set(a.x, y + 3.3, a.z); dummy.rotation.set(0, -A, 0); dummy.scale.set(a.w + 1.6, 1, a.d + 1.6); });
  const tr = inst(world.F.geos.broad, world.F.tree, trees, (t) => { dummy.position.set(t.x, y + 0.2, t.z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.set(t.s * 0.8, t.s, t.s * 0.8); });
  if (tr) tr.castShadow = world.quality === 'alto';
  inst(world.proto.lamp, world.mats.veg, lamps, (l) => { dummy.position.set(l.x, y + 0.2, l.z); dummy.rotation.set(0, l.rot, 0); dummy.scale.set(1, 1, 1); });
  inst(world.proto.lampHead, world.mats.lampOn, lamps.map(l => ({ x: l.x, z: l.z, rot: l.rot })), (l) => { dummy.position.set(l.x, y + 0.2, l.z); dummy.rotation.set(0, l.rot, 0); dummy.scale.set(1, 1, 1); });
  inst(world.proto.car, world.mats.veg, cars, (k) => { dummy.position.set(k.x, y + 0.1, k.z); dummy.rotation.set(0, k.rot, 0); dummy.scale.set(1, 1, 1); });
}
function segDist(ax, az, bx, bz, px, pz) {
  const ex = bx - ax, ez = bz - az; const t = clamp(((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return Math.hypot(px - ax - ex * t, pz - az - ez * t);
}
function buildDepot(grp, c, colliders) {
  const d = c.depot, y = c.h;
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), world.mats.pad);
  pad.rotation.x = -Math.PI / 2; pad.rotation.z = -d.ang; pad.position.set(d.x, y + 0.14, d.z); grp.add(pad);
  const ring = new THREE.Mesh(new THREE.RingGeometry(7, 8.2, 32), world.mats.yellow);
  ring.rotation.x = -Math.PI / 2; ring.position.set(d.x, y + 0.2, d.z); grp.add(ring);
  const wx = d.x + Math.cos(d.ang) * 22, wz = d.z + Math.sin(d.ang) * 22;
  const wh = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 30), new THREE.MeshLambertMaterial({ color: 0x8e9aa3 }));
  wh.userData.ownMat = true;
  wh.position.set(wx, y + 4.5, wz); wh.rotation.y = -d.ang; grp.add(wh);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(15, 0.6, 31), new THREE.MeshLambertMaterial({ color: 0x5a6670 })); roof.userData.ownMat = true;
  roof.position.set(wx, y + 9.2, wz); roof.rotation.y = -d.ang; grp.add(roof);
  colliders.push({ x: wx, z: wz, r: 9 }, { x: wx + Math.cos(d.ang + Math.PI / 2) * 9, z: wz + Math.sin(d.ang + Math.PI / 2) * 9, r: 7 }, { x: wx - Math.cos(d.ang + Math.PI / 2) * 9, z: wz - Math.sin(d.ang + Math.PI / 2) * 9, r: 7 });
  grp.add(signMesh(['CENTRO DE CARGAS', c.name], d.x + Math.cos(d.ang + 1.2) * 15, y + 4, d.z + Math.sin(d.ang + 1.2) * 15, d.ang + Math.PI, '#155c2e'));
}
function buildFuel(grp, f, y, colliders, label) {
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(24, 20), world.mats.pad);
  pad.rotation.x = -Math.PI / 2; pad.rotation.z = -f.ang; pad.position.set(f.x, y + 0.14, f.z); grp.add(pad);
  const can = new THREE.Mesh(new THREE.BoxGeometry(14, 0.8, 12), new THREE.MeshLambertMaterial({ color: 0xf4f4f4, emissive: 0xffffff, emissiveIntensity: 0 }));
  can.userData.ownMat = true; can.userData.nightGlow = true;
  can.position.set(f.x, y + 6, f.z); can.rotation.y = -f.ang; grp.add(can);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(14.1, 0.3, 12.1), new THREE.MeshLambertMaterial({ color: 0x1f6fd1 })); stripe.userData.ownMat = true;
  stripe.position.set(f.x, y + 5.8, f.z); stripe.rotation.y = -f.ang; grp.add(stripe);
  for (const s of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), world.mats.plain); col.position.set(f.x + Math.cos(f.ang + Math.PI / 2) * s * 4, y + 3, f.z + Math.sin(f.ang + Math.PI / 2) * s * 4); grp.add(col);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6, 1.2), new THREE.MeshLambertMaterial({ color: 0xd23a2a })); pump.userData.ownMat = true;
    pump.position.set(f.x + Math.cos(f.ang + Math.PI / 2) * s * 2.2, y + 0.8, f.z + Math.sin(f.ang + Math.PI / 2) * s * 2.2); grp.add(pump);
  }
  const shop = new THREE.Mesh(world.bgeo.house, world.mats.building); shop.userData.shared = true;
  const sx = f.x + Math.cos(f.ang) * 13, sz = f.z + Math.sin(f.ang) * 13;
  shop.position.set(sx, y - 0.1, sz); shop.scale.set(10, 4, 8); shop.rotation.y = -f.ang; grp.add(shop);
  colliders.push({ x: sx, z: sz, r: 5 });
  grp.add(signMesh([label, '24 HS · GNC · MINIMERCADO'], f.x + Math.cos(f.ang - 1.0) * 12, y + 5, f.z + Math.sin(f.ang - 1.0) * 12, f.ang + Math.PI, '#1f6fd1'));
}
function buildParador(ch, p) {
  const grp = ch.group;
  const y = p.h - 0.05;
  const fake = { x: p.x, z: p.z, ang: p.ang };
  const colliders = [];
  buildFuel(grp, fake, y, colliders, 'PARADOR');
  world.colliders.set('par:' + p.name, colliders);
}
function buildToll(ch, t) {
  const E = t.edge, P = E.pts, i = t.i;
  const ang = Math.atan2(P[i + 1][1] - P[i - 1][1], P[i + 1][0] - P[i - 1][0]);
  const y = E.h[i];
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6, 1, E.halfW * 2 + 6), new THREE.MeshLambertMaterial({ color: 0xe9e9e9 })); roof.userData.ownMat = true;
  roof.position.set(P[i][0], y + 6.5, P[i][1]); roof.rotation.y = -ang; ch.group.add(roof);
  for (const s of [-1, -0.5, 0, 0.5, 1]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, 1.6), world.mats.plain);
    const ox = -Math.sin(ang) * s * (E.halfW + 1.5), oz = Math.cos(ang) * s * (E.halfW + 1.5);
    b.position.set(P[i][0] + ox, y + 1.3, P[i][1] + oz); b.rotation.y = -ang;
    if (Math.abs(s) > 0.9) ch.group.add(b);
  }
  ch.group.add(signMesh(['PEAJE', 'TelePASE $' + t.price.toLocaleString('es-AR')], P[i][0], y + 8.3, P[i][1], ang + Math.PI / 2, '#1d4f91', 1.3));
}

// ---------------- carteles ----------------
const texCache = new Map();
export function signTexture(lines, bg, shield) {
  const k = lines.join('|') + bg + (shield || '');
  if (texCache.has(k)) return texCache.get(k);
  const t = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let x0 = w / 2;
    if (shield) {
      g.save(); g.translate(70, h / 2);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-45, -55); g.lineTo(45, -55); g.lineTo(45, 15); g.quadraticCurveTo(45, 50, 0, 62); g.quadraticCurveTo(-45, 50, -45, 15); g.closePath(); g.fill();
      g.fillStyle = '#111'; g.font = 'bold 15px sans-serif'; g.fillText(shield.startsWith('RP') ? 'PROV.' : 'NAC.', 0, -36);
      g.font = 'bold 40px sans-serif'; g.fillText(shield.replace(/^R[NP] /, '').slice(0, 4), 0, 8);
      g.restore(); x0 = w / 2 + 55;
    }
    lines.forEach((l, i) => {
      const size = i === 0 ? 50 : 34;
      g.font = `bold ${size}px sans-serif`;
      let tw = g.measureText(l).width; const maxW = shield ? w - 170 : w - 50;
      if (tw > maxW) g.font = `bold ${Math.floor(size * maxW / tw)}px sans-serif`;
      g.fillStyle = '#fff';
      g.fillText(l, x0, h / 2 + (i - (lines.length - 1) / 2) * 64);
    });
  }, false);
  texCache.set(k, t);
  return t;
}
const signMats = new Map();
export function signMesh(lines, x, y, z, faceAng, bg = '#155c2e', scale = 1, shield = null) {
  const grp = new THREE.Group();
  const tex = signTexture(lines, bg, shield);
  let mat = signMats.get(tex);
  if (!mat) { mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 }); signMats.set(tex, mat); }
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6 * scale, 3 * scale), mat);
  board.position.y = 0; grp.add(board);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(6 * scale, 3 * scale), world.mats.concrete); back.rotation.y = Math.PI; back.position.z = -0.05; grp.add(back);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.15, y - 0 + 0.1, 0.15), world.mats.steel); grp.add(p); p.position.set(s * 2.4 * scale, -y / 2, -0.1); p.scale.y = 1; p.userData.post = true; }
  grp.position.set(x, y, z);
  // orientar la cara hacia faceAng (dirección desde donde se mira)
  grp.rotation.y = -faceAng + Math.PI / 2;
  // ajustar postes al suelo local
  const gh = y - terrainH(x, z, {});
  grp.children.forEach(c => { if (c.userData.post) { c.scale.y = Math.max(0.5, gh + 0.5) / (y + 0.1); c.position.y = -(gh + 0.5) / 2; } });
  return grp;
}
function buildSigns(ch, x0, z0) {
  for (const E of edges) {
    if (E.type === 'balsa') continue;
    for (const end of ['a', 'b']) {
      const c = CITY[E[end]], o = CITY[end === 'a' ? E.b : E.a];
      const s = Math.min(E.len * 0.4, c.r + 45);
      const i = Math.round(s / STEP);
      const k = end === 'a' ? i : E.pts.length - 1 - i;
      const p = E.pts[k];
      if (p[0] < x0 || p[0] >= x0 + CHUNK || p[1] < z0 || p[1] >= z0 + CHUNK) continue;
      if (E.flags[k]) continue;
      const q = E.pts[end === 'a' ? Math.min(E.pts.length - 1, k + 2) : Math.max(0, k - 2)];
      const dx = q[0] - p[0], dz = q[1] - p[1]; const l = Math.hypot(dx, dz);
      const tx = dx / l, tz = dz / l; // dirección de salida
      const rx = -tz, rz = tx; // derecha (sentido de marcha) en este sistema: (tx,tz) rotado
      // en coordenadas de juego x=este, z=sur; la derecha del conductor es (-tz, tx)
      const off = E.halfW + 3;
      const km = Math.round(E.realKm);
      const lim = LIMITS[E.type];
      const sx = p[0] + rx * off, sz = p[1] + rz * off;
      const y = E.h[k] + 4.2;
      // cartel de destino (mira a quien sale)
      ch.group.add(signMesh([o.name.replace(/\s*\(.*\)/, ''), km + ' km'], sx, y, sz, Math.atan2(-tz, -tx), '#155c2e', 1, E.route));
      // cartel de entrada (mira a quien llega) del otro lado
      const ex = p[0] - rx * off, ez = p[1] - rz * off;
      if (c.type === 'c') ch.group.add(signMesh(['BIENVENIDOS A', c.name.length > 22 ? c.name.split(' ').slice(-2).join(' ') : c.name], ex, y, ez, Math.atan2(tz, tx), '#1d4f91'));
      // límite de velocidad
      const k2 = end === 'a' ? Math.min(E.pts.length - 1, k + 6) : Math.max(0, k - 6);
      const p2 = E.pts[k2];
      ch.group.add(limitSign(lim, p2[0] + rx * (off - 0.5), E.h[k2] + 2.4, p2[1] + rz * (off - 0.5), Math.atan2(-tz, -tx)));
    }
  }
}
const limitMats = {};
function limitSign(v, x, y, z, ang) {
  if (!limitMats[v]) {
    const t = canvasTex(128, 128, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.strokeStyle = '#d01515'; g.lineWidth = 14; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke(); g.fillStyle = '#111'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(v, 64, 68); }, false);
    limitMats[v] = new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
  }
  const grp = new THREE.Group();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), limitMats[v]); grp.add(m);
  const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), world.mats.steel); p.position.y = -1.3; grp.add(p);
  grp.position.set(x, y, z); grp.rotation.y = -ang + Math.PI / 2;
  return grp;
}

// ---------------- vegetación ----------------
const SCENERY = {
  pampa: [['eucalipto', 26, 9, 16, 'clump'], ['arbusto', 10, 1.5, 3], ['cow', 26, 1.2, 1.4, 'field'], ['alamo', 6, 10, 15, 'clump']],
  litoral: [['palm', 22, 7, 11, 'clump'], ['eucalipto', 22, 9, 15, 'clump'], ['arbusto', 50, 1.5, 3], ['cow', 18, 1.2, 1.4, 'field']],
  selva: [['selva', 300, 9, 18], ['palm', 25, 8, 12], ['arbusto', 70, 2, 4]],
  chaco: [['quebracho', 150, 6, 11], ['arbusto', 150, 1.5, 3.5], ['palm', 12, 7, 10, 'clump'], ['cow', 8, 1.2, 1.4, 'field']],
  sierras: [['arbusto', 160, 1.5, 3.5], ['rock', 70, 1.5, 5], ['quebracho', 50, 5, 9], ['conifer', 15, 8, 14, 'clump']],
  cuyo: [['arbusto', 170, 1.2, 3], ['rock', 40, 1, 4], ['alamo', 45, 12, 18, 'city'], ['vid', 240, 1, 1, 'vine']],
  quebrada: [['cardon', 110, 4, 8], ['arbusto', 60, 1, 2.5], ['rock', 90, 1.5, 6]],
  puna: [['coiron', 230, 0.8, 1.6], ['rock', 70, 1, 5]],
  yungas: [['selva', 260, 9, 17], ['arbusto', 70, 2, 4]],
  estepa: [['coiron', 280, 0.8, 1.5], ['arbusto', 100, 1, 2.5], ['rock', 25, 1, 4], ['turbine', 5, 45, 55, 'wind'], ['pump', 8, 6, 8, 'oil']],
  andino: [['conifer', 320, 12, 26, 'forest'], ['lenga', 160, 8, 16, 'forest'], ['rock', 30, 1.5, 6]],
  fuego_estepa: [['coiron', 240, 0.8, 1.5], ['arbusto', 40, 1, 2], ['lenga', 25, 6, 10, 'clump']],
  fuego_bosque: [['lenga', 330, 7, 14, 'forest'], ['conifer', 60, 8, 14, 'forest'], ['rock', 30, 1.5, 5]],
};
const WIND = [CITY.comodoro, CITY.madryn, CITY.bahiablanca, CITY.riogallegos, CITY.caletaolivia, CITY.pico];
const OIL = [CITY.comodoro, CITY.caletaolivia, CITY.lasheras, CITY.pico, CITY.cutralco, CITY.catriel, CITY.neuquen, CITY.malargue, CITY.veinticincomayo];
const BILL = { conifer: 'conifer', lenga: 'lenga', alamo: 'alamo', eucalipto: 'broad', quebracho: 'broad', selva: 'broad', palm: 'palm', arbusto: 'bush', coiron: 'grassDry' };
const TINT = { selva: [0.85, 1.08, 0.8], quebracho: [0.95, 0.95, 0.72], eucalipto: [0.88, 0.97, 0.95], conifer: [0.95, 1, 0.95], lenga: [1.05, 1, 0.85], alamo: [1, 1.02, 0.85], arbusto: [1, 0.97, 0.8], coiron: [1.05, 1, 0.9], palm: [1, 1, 0.9] };
function sc_est(type) { return { conifer: 6, lenga: 5, selva: 7, eucalipto: 5, quebracho: 4, alamo: 3, palm: 4 }[type] || 2; }
function* buildScenery(ch, x0, z0, H, infos, N, step) {
  const q = world.quality;
  const dens = q === 'bajo' ? 0.35 : q === 'alto' ? 1.2 : 0.6;
  const r = rand((ch.cx * 73856093) ^ (ch.cz * 19349663));
  const mid = infos[(N >> 1) * N + (N >> 1)];
  const list = SCENERY[mid.biome] || SCENERY.pampa;
  const dummy = new THREE.Object3D();
  const out = [];
  const nearCity = (x, z, list, d) => list.some(c => c && Math.hypot(c.x - x, c.z - z) < d);
  for (const [type, count, s0, s1, mode] of list) {
    if (mode === 'wind' && !nearCity(x0 + 200, z0 + 200, WIND, 4000)) continue;
    if (mode === 'oil' && !nearCity(x0 + 200, z0 + 200, OIL, 2500)) continue;
    const mats = [];
    let n = Math.round(count * dens * (mode === 'wind' ? 1 : 1));
    if (mode === 'vine') n = Math.round(count * dens);
    for (let k = 0; k < n * 2 && mats.length < n; k++) {
      const u = r(), v = r();
      const x = x0 + u * CHUNK, z = z0 + v * CHUNK;
      const gi = Math.min(N - 2, Math.floor(u * (N - 1))), gj = Math.min(N - 2, Math.floor(v * (N - 1)));
      const inf = infos[gj * N + gi];
      if (inf.biome !== mid.biome && r() < 0.5) continue;
      if (inf.h < 0.7 || inf.sea < 0.3) continue;
      if (inf.river && inf.h < inf.water + 0.5) continue;
      if (inf.riverD !== undefined && inf.riverD < 4) continue;
      if (inf.road && inf.roadD < inf.road.halfW + (type === 'turbine' ? 40 : 7)) continue;
      // altura interpolada
      const fx = u * (N - 1) - gi, fz = v * (N - 1) - gj;
      const h00 = H[gj * N + gi], h10 = H[gj * N + gi + 1], h01 = H[(gj + 1) * N + gi], h11 = H[(gj + 1) * N + gi + 1];
      const y = fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
      const nr = nearestRoad(x, z, 60, {});
      if (nr.e && nr.d < nr.e.halfW + (type === 'turbine' ? 45 : type === 'coiron' || type === 'cow' ? 5 : 3.5 + sc_est(type))) continue;
      const nc = natural(x, z, {});
      if (nc.cityD < nc.city.r * 1.25) continue;
      if (nc.lake && nc.lakeD > -0.3) continue;
      if (mode === 'clump' && fbm(x / 260, z / 260, 2, 101) < 0.25) continue;
      if (mode === 'forest' && fbm(x / 500, z / 500, 2, 103) < -0.35) continue;
      if (mode === 'field' && fbm(x / 300, z / 300, 1, 107) < 0) continue;
      if (mode === 'city' && nc.cityD > 1800) continue;
      if (mode === 'vine' && (nc.cityD > 2200 || inf.elev > 1800)) continue;
      if ((type === 'conifer' || type === 'lenga') && inf.elev > (inf.lat < -50 ? 650 : 1900)) continue;
      const sc = s0 + r() * (s1 - s0);
      if (mode === 'vine') {
        // hileras de viñedo
        const bx = Math.floor((x - x0) / 9) * 9 + x0, bz = z;
        dummy.position.set(bx, y, bz); dummy.rotation.set(0, 0, 0); dummy.scale.set(1.2, 1.3, 7);
      } else {
        dummy.position.set(x, y - 0.1, z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.set(sc * (0.85 + r() * 0.3), sc, sc * (0.85 + r() * 0.3));
      }
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }
    if (mats.length) out.push([type, mats]);
  }
  // postes a lo largo de la ruta
  const posts = [];
  roadsNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.75, (E, i) => {
    if (i % 9 !== 0 || E.flags[i] || E.type === 'autopista') return;
    const p = E.pts[i]; if (p[0] < x0 || p[0] >= x0 + CHUNK || p[1] < z0 || p[1] >= z0 + CHUNK) return;
    const q2 = E.pts[i - 1]; const tx = p[0] - q2[0], tz = p[1] - q2[1]; const l = Math.hypot(tx, tz);
    const x = p[0] + (-tz / l) * (E.halfW + 9), z = p[1] + (tx / l) * (E.halfW + 9);
    const nc = natural(x, z, {}); if (nc.cityD < nc.city.r * 1.1 || nc.h < 0.5) return;
    dummy.position.set(x, E.h[i] - 0.3, z); dummy.rotation.set(0, Math.atan2(tx, tz), 0); dummy.scale.set(6, 7, 6); dummy.updateMatrix();
    posts.push(dummy.matrix.clone());
  });
  if (posts.length) out.push(['poste', posts]);
  const delin = [];
  roadsNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.75, (E, i) => {
    if (i % 8 !== 3 || E.flags[i] || E.type === 'balsa') return;
    const p = E.pts[i]; if (p[0] < x0 || p[0] >= x0 + CHUNK || p[1] < z0 || p[1] >= z0 + CHUNK) return;
    const q2 = E.pts[i - 1]; const tx = p[0] - q2[0], tz = p[1] - q2[1]; const l = Math.hypot(tx, tz);
    for (const sd of [1, -1]) {
      const x = p[0] + (-tz / l) * (E.halfW + 1.6) * sd, z = p[1] + (tx / l) * (E.halfW + 1.6) * sd;
      const nc = natural(x, z, {}); if (nc.cityD < nc.city.r * 1.1) return;
      dummy.position.set(x, E.h[i] - 0.1, z); dummy.rotation.set(0, Math.atan2(tx, tz), 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      delin.push(dummy.matrix.clone());
    }
  });
  if (delin.length) out.push(['delin', delin]);
  yield;
  for (const [type, mats] of out) {
    const bill = BILL[type];
    const im = new THREE.InstancedMesh(bill ? world.F.geos[bill] : world.proto[type], bill ? world.F.tree : world.mats.veg, mats.length);
    im.userData.shared = true;
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    if (type !== 'cow' && type !== 'vid' && type !== 'turbine' && type !== 'pump' && type !== 'poste' && type !== 'delin') {
      const c = new THREE.Color();
      const base = TINT[type] || [1, 1, 1];
      const autumn = type === 'lenga' && mid.lat < -52;
      mats.forEach((m, i) => {
        const k = 0.8 + r() * 0.35;
        if (autumn && r() < 0.3) c.setRGB(1.25 * k, 0.62 * k, 0.4 * k);
        else c.setRGB(base[0] * k * (0.94 + r() * 0.12), base[1] * k * (0.94 + r() * 0.12), base[2] * k * (0.9 + r() * 0.1));
        im.setColorAt(i, c);
      });
    }
    if (type === 'cow') { const c = new THREE.Color(); mats.forEach((m, i) => im.setColorAt(i, c.set(r() < 0.5 ? 0xffffff : r() < 0.5 ? 0x222222 : 0xd9b38c))); }
    im.castShadow = world.quality !== 'bajo' && type !== 'coiron' && type !== 'arbusto';
    ch.group.add(im);
  }
}

// ---------------- terreno lejano ----------------
const FAR_N = 72, FAR_SIZE = 7200;
function updateFar(px, pz) {
  const snap = 600;
  const cx = Math.round(px / snap) * snap, cz = Math.round(pz / snap) * snap;
  if (!world.farJob && (!world.farCenter || Math.hypot(cx - world.farCenter[0], cz - world.farCenter[1]) > 900)) {
    world.farJob = { cx, cz, gen: farGen(cx, cz) };
  }
  if (world.farJob) {
    const t0 = performance.now();
    while (performance.now() - t0 < 3) {
      const r = world.farJob.gen.next();
      if (r.done) {
        const old = world.far.geometry; world.far.geometry = r.value; old.dispose();
        world.farCenter = [world.farJob.cx, world.farJob.cz]; world.farJob = null; break;
      }
    }
  }
}
function* farGen(cx, cz) {
  const N = FAR_N + 1, st = FAR_SIZE / FAR_N;
  const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
  const info = {}, c3 = [0, 0, 0];
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = cx - FAR_SIZE / 2 + i * st, z = cz - FAR_SIZE / 2 + j * st;
      natural(x, z, info);
      let h = info.h + ridgeH(x, z, info) * 0.85;
      H[j * N + i] = h;
      pos[(j * N + i) * 3] = x; pos[(j * N + i) * 3 + 1] = h - 1.2; pos[(j * N + i) * 3 + 2] = z;
      terrainColor(info, x, z, 0.2 * info.rough + clamp(info.elev / 6000, 0, 0.4), c3);
      col.set(c3, (j * N + i) * 3);
    }
    if (j % 4 === 3) yield;
  }
  const idx = [];
  for (let j = 0; j < FAR_N; j++) for (let i = 0; i < FAR_N; i++) { const a = j * N + i; idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function setNight(n) {
  world.night = n;
  world.mats.building.emissiveIntensity = n * 0.9;
  world.mats.bMid.emissiveIntensity = n * 0.95; world.mats.bTower.emissiveIntensity = n * 0.8;
  world.mats.lampOn.color.setRGB(0.35 + n * 0.65, 0.35 + n * 0.55, 0.35 + n * 0.3);
  for (const m of signMats.values()) m.emissiveIntensity = 0.12 + n * 0.4;
}
