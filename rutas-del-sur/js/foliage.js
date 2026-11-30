// Follaje realista: atlas de árboles y pasto pintados a mano en canvas,
// árboles en planos cruzados y pasto con viento cerca de la cámara.
import * as THREE from 'three';
import { rand } from './geo.js';

const CW = 256, CH = 512; // celda del atlas
export const CELL = { conifer: 0, broad: 1, lenga: 2, alamo: 3, palm: 4, bush: 5, grassDry: 6, grassGreen: 7 };

function hsl(h, s, l, a = 1) { return `hsla(${h},${s}%,${l}%,${a})`; }

function paintAtlas() {
  const c = document.createElement('canvas'); c.width = CW * 4; c.height = CH * 2;
  const g = c.getContext('2d');
  const r = rand(4242);
  const cell = (i, fn) => { g.save(); g.translate((i % 4) * CW, Math.floor(i / 4) * CH); g.beginPath(); g.rect(0, 0, CW, CH); g.clip(); fn(); g.restore(); };
  const trunk = (x, yTop, w, col = '#5a4330') => {
    const gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, '#2e2218'); gr.addColorStop(0.6, col); gr.addColorStop(1, '#3a2c20');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x - w, CH); g.lineTo(x - w * 0.45, yTop); g.lineTo(x + w * 0.45, yTop); g.lineTo(x + w, CH); g.fill();
  };
  // hojitas: luz desde arriba a la derecha
  const leaf = (x, y, s, hue, sat, light, cx, cy, rad) => {
    const sh = Math.max(-1, Math.min(1, ((x - cx) * 0.6 - (y - cy)) / (rad || 1)));
    g.fillStyle = hsl(hue + (r() - 0.5) * 10, sat, light + sh * 11 + (r() - 0.5) * 8);
    g.beginPath(); g.ellipse(x, y, s, s * (0.55 + r() * 0.4), r() * 3.14, 0, 7); g.fill();
  };
  // 0 conífera (ciprés / pino)
  cell(0, () => {
    trunk(CW / 2, CH * 0.5, 9);
    for (let i = 0; i < 2600; i++) {
      const t = Math.pow(r(), 0.85);                       // 0 abajo, 1 arriba
      const y = CH * (0.9 - t * 0.86);
      const hw = (1 - t) * CW * 0.44 + 6;
      const x = CW / 2 + (r() * 2 - 1) * hw * Math.sqrt(r());
      const droop = Math.abs(x - CW / 2) / hw * 10;
      leaf(x, y + droop, 3 + r() * 5, 118, 38, 20, CW * 0.55, CH * 0.35, CW * 0.5);
    }
  });
  // 1 latifoliada (eucalipto, plátano, quebracho, selva)
  const crown = (cx, cy, rx, ry, n, hue, sat, light) => {
    const blobs = [];
    for (let k = 0; k < 11; k++) blobs.push([cx + (r() - 0.5) * rx * 1.3, cy + (r() - 0.5) * ry * 1.2, (0.35 + r() * 0.3) * Math.min(rx, ry)]);
    for (let i = 0; i < n; i++) {
      const b = blobs[(r() * blobs.length) | 0];
      const a = r() * 6.283, d = Math.sqrt(r()) * b[2];
      leaf(b[0] + Math.cos(a) * d, b[1] + Math.sin(a) * d * 0.85, 2.5 + r() * 4.5, hue, sat, light, cx, cy, Math.max(rx, ry));
    }
  };
  cell(1, () => {
    trunk(CW / 2, CH * 0.45, 10, '#7a6a58');
    g.strokeStyle = '#4d3d2c'; g.lineWidth = 5; g.beginPath(); g.moveTo(CW / 2, CH * 0.62); g.lineTo(CW * 0.3, CH * 0.42); g.moveTo(CW / 2, CH * 0.58); g.lineTo(CW * 0.72, CH * 0.38); g.stroke();
    crown(CW / 2, CH * 0.34, CW * 0.42, CH * 0.27, 3400, 100, 34, 28);
  });
  // 2 lenga / ñire (más oscura, en capas)
  cell(2, () => {
    trunk(CW / 2, CH * 0.5, 9, '#5d5048');
    for (let k = 0; k < 4; k++) crown(CW / 2 + (r() - 0.5) * 30, CH * (0.22 + k * 0.12), CW * (0.3 + k * 0.03), CH * 0.08, 900, 95, 32, 22);
  });
  // 3 álamo (copa alta y angosta)
  cell(3, () => {
    trunk(CW / 2, CH * 0.6, 7, '#8a7d6a');
    for (let i = 0; i < 3000; i++) {
      const t = r(); const y = CH * (0.88 - t * 0.85);
      const hw = Math.sin(Math.min(1, (1 - t) * 1.25) * Math.PI * 0.95) * CW * 0.2 + 4;
      leaf(CW / 2 + (r() * 2 - 1) * hw, y, 2.5 + r() * 3.5, 85, 40, 32, CW * 0.55, CH * 0.4, CW * 0.3);
    }
  });
  // 4 palmera (pindó / yatay)
  cell(4, () => {
    g.strokeStyle = '#6e5f4b'; g.lineWidth = 12; g.lineCap = 'round';
    g.beginPath(); g.moveTo(CW / 2, CH); g.quadraticCurveTo(CW * 0.46, CH * 0.6, CW / 2 + 6, CH * 0.24); g.stroke();
    g.strokeStyle = 'rgba(40,30,20,0.5)'; g.lineWidth = 2; for (let y = CH * 0.3; y < CH; y += 9) { g.beginPath(); g.moveTo(CW / 2 - 6, y); g.lineTo(CW / 2 + 6, y + 3); g.stroke(); }
    for (let f = 0; f < 13; f++) {
      const a = -Math.PI / 2 + (f / 12 - 0.5) * 3.3 + (r() - 0.5) * 0.2;
      const len = 95 + r() * 30; const x0 = CW / 2 + 6, y0 = CH * 0.24;
      const ex = x0 + Math.cos(a) * len, ey = y0 + Math.sin(a) * len * 0.8 + len * 0.45;
      for (let k = 0; k < 26; k++) {
        const t = k / 26; const px = x0 + (ex - x0) * t, py = y0 + (ey - y0) * t - Math.sin(t * Math.PI) * 30;
        g.strokeStyle = hsl(95, 40, 24 + t * 10); g.lineWidth = 2;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(px, py); g.lineTo(px + s * 9 * (1 - t * 0.5), py + 12); g.stroke(); }
      }
    }
  });
  // 5 arbusto
  cell(5, () => { crown(CW / 2, CH * 0.78, CW * 0.44, CH * 0.16, 2600, 80, 26, 27); });
  // 6 y 7: matas de pasto seco (coirón) y verde
  const grass = (hue, sat, light) => {
    for (let i = 0; i < 420; i++) {
      const x0 = CW * (0.1 + r() * 0.8), h = CH * (0.25 + r() * 0.7), lean = (r() - 0.5) * 140;
      g.strokeStyle = hsl(hue + (r() - 0.5) * 14, sat, light + (r() - 0.5) * 20); g.lineWidth = 1 + r() * 1.8;
      g.beginPath(); g.moveTo(x0, CH); g.quadraticCurveTo(x0 + lean * 0.3, CH - h * 0.6, x0 + lean, CH - h); g.stroke();
    }
  };
  cell(6, () => grass(44, 48, 58));
  cell(7, () => grass(88, 30, 40));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// planos cruzados (n planos) con UV de una celda del atlas; altura 1, base en y=0
export function crossGeo(cellIdx, widthRatio, planes = 2, tilt = 0) {
  const u0 = (cellIdx % 4) / 4, u1 = u0 + 1 / 4;
  const v1 = 1 - Math.floor(cellIdx / 4) / 2, v0 = v1 - 1 / 2;
  const pos = [], uv = [], nor = [], idx = [];
  for (let p = 0; p < planes; p++) {
    const a = p * Math.PI / planes + 0.3;
    const dx = Math.cos(a) * widthRatio / 2, dz = Math.sin(a) * widthRatio / 2;
    const b = pos.length / 3;
    const nx = -Math.sin(a) * 0.35, nz = Math.cos(a) * 0.35;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx + tilt, 1, dz, -dx + tilt, 1, -dz);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let k = 0; k < 4; k++) { const l = Math.hypot(nx, 1, nz); nor.push(nx / l, 1 / l, nz / l); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function createFoliage(quality, timeUniform) {
  const atlas = paintAtlas();
  const Mat = quality === 'bajo' ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
  const opts = { map: atlas, alphaTest: 0.5, side: THREE.DoubleSide };
  if (quality !== 'bajo') { opts.roughness = 0.9; opts.metalness = 0; }
  const tree = new Mat(opts);
  // vaivén suave de las copas con el viento
  tree.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
        float sw = sin(uTime * 1.3 + ip.x * 0.05 + ip.z * 0.07) * 0.025 * transformed.y * transformed.y;
        transformed.x += sw; transformed.z += sw * 0.6;
      #endif`);
  };
  const grassMat = new Mat({ ...opts, alphaTest: 0.45 });
  grassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
        float w = sin(uTime * 2.1 + ip.x * 0.35 + ip.z * 0.27) * 0.18 + sin(uTime * 3.7 + ip.z * 0.9) * 0.06;
        transformed.x += w * transformed.y; transformed.z += w * 0.5 * transformed.y;
      #endif`);
  };
  const geos = {
    conifer: crossGeo(CELL.conifer, 0.46, 3),
    broad: crossGeo(CELL.broad, 0.85, 3),
    lenga: crossGeo(CELL.lenga, 0.8, 3),
    alamo: crossGeo(CELL.alamo, 0.3, 2),
    palm: crossGeo(CELL.palm, 0.75, 3),
    bush: crossGeo(CELL.bush, 1.7, 3),
    grassDry: crossGeo(CELL.grassDry, 1.3, 3),
    grassGreen: crossGeo(CELL.grassGreen, 1.3, 3),
  };
  return { atlas, tree, grassMat, geos };
}

// ---------- pasto cercano ----------
export class Grass {
  constructor(scene, F, count) {
    this.count = count; this.center = null; this.job = null;
    this.dry = new THREE.InstancedMesh(F.geos.grassDry, F.grassMat, count);
    this.green = new THREE.InstancedMesh(F.geos.grassGreen, F.grassMat, count);
    for (const m of [this.dry, this.green]) { m.count = 0; m.frustumCulled = false; m.receiveShadow = true; scene.add(m); }
    this.r = rand(77);
  }
  // sampler(x,z) -> null | { h, kind: 'dry'|'green', tint: THREE.Color }
  update(x, z, sampler) {
    if (!this.count) return;
    if (!this.job && (!this.center || Math.hypot(x - this.center[0], z - this.center[1]) > 14)) this.job = this.gen(x, z, sampler);
    if (this.job) { const t0 = performance.now(); while (performance.now() - t0 < 2.5) { if (this.job.next().done) { this.job = null; break; } } }
  }
  *gen(cx, cz, sampler) {
    const R = 48, dummy = new THREE.Object3D(), col = new THREE.Color();
    const out = { dry: [], green: [] };
    const r = this.r;
    for (let i = 0; i < this.count * 1.6 && out.dry.length + out.green.length < this.count; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * R;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const s = sampler(x, z);
      if (s) out[s.kind].push([x, s.h, z, s.tint]);
      if (i % 300 === 299) yield;
    }
    for (const kind of ['dry', 'green']) {
      const m = this[kind], L = out[kind];
      L.forEach(([x, y, z, tint], i) => {
        const sc = 0.22 + r() * 0.36;
        dummy.position.set(x, y - 0.05, z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.set(sc * (0.7 + r() * 0.6), sc * (0.8 + r() * 0.5), sc * (0.7 + r() * 0.6)); dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, col.copy(tint).multiplyScalar(0.85 + r() * 0.3));
      });
      m.count = L.length; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.center = [cx, cz];
  }
}
