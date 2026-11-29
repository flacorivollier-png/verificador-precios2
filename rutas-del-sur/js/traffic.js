// Tránsito: autos, camionetas, colectivos y camiones que circulan por la red.
import * as THREE from 'three';
import { edges, adj, roadsNear, STEP, LIMITS } from './network.js';
import { lerp, clamp } from './geo.js';

const COLORS = [0xffffff, 0xc0c0c0, 0x222222, 0xb02020, 0x1d4fa0, 0x2f7d3a, 0xe0c040, 0x8a5a2a, 0x7a7a7a, 0xd06010];
const geos = {
  car: [new THREE.BoxGeometry(4.3, 0.75, 1.8).translate(0, 0.65, 0), new THREE.BoxGeometry(2.2, 0.6, 1.6).translate(-0.2, 1.3, 0)],
  pickup: [new THREE.BoxGeometry(5.2, 0.9, 1.95).translate(0, 0.8, 0), new THREE.BoxGeometry(1.9, 0.75, 1.8).translate(0.5, 1.6, 0)],
  bus: [new THREE.BoxGeometry(13, 3.0, 2.55).translate(0, 1.9, 0), new THREE.BoxGeometry(12.6, 0.8, 2.6).translate(0, 2.4, 0)],
  truck: [new THREE.BoxGeometry(2.4, 2.6, 2.5).translate(5.0, 2.0, 0), new THREE.BoxGeometry(12.5, 2.8, 2.55).translate(-2.6, 2.6, 0)],
};
const LEN = { car: 4.3, pickup: 5.2, bus: 13, truck: 16 };
const glass = new THREE.MeshLambertMaterial({ color: 0x223344 });
const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).rotateX(Math.PI / 2);
const wheelMat = new THREE.MeshLambertMaterial({ color: 0x161616 });
const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0 });
const tailMat = new THREE.MeshBasicMaterial({ color: 0xaa1010 });

function makeCar(kind) {
  const g = new THREE.Group();
  const col = COLORS[(Math.random() * COLORS.length) | 0];
  const body = new THREE.MeshLambertMaterial({ color: kind === 'bus' ? [0xd8d8d8, 0x2050a0, 0xc03030, 0xe8a020][(Math.random() * 4) | 0] : col });
  const [a, b] = geos[kind];
  const m1 = new THREE.Mesh(a, body); m1.castShadow = true; g.add(m1);
  const m2 = new THREE.Mesh(b, kind === 'car' || kind === 'pickup' ? glass : kind === 'bus' ? glass : new THREE.MeshLambertMaterial({ color: 0xeeeeee }));
  m2.castShadow = true; g.add(m2);
  const L = LEN[kind];
  for (const x of [L * 0.32, -L * 0.32]) for (const s of [-1, 1]) { const w = new THREE.Mesh(wheelGeo, wheelMat); w.position.set(kind === 'truck' && x > 0 ? 5.2 : x, 0.36, s * 0.85); g.add(w); }
  const front = kind === 'truck' ? 6.25 : L / 2;
  for (const s of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.35), lightMat); h.position.set(front + 0.02, kind === 'bus' || kind === 'truck' ? 1.1 : 0.75, s * 0.65); g.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.3), tailMat); t.position.set(kind === 'truck' ? -8.85 : -L / 2 - 0.02, kind === 'bus' || kind === 'truck' ? 1.1 : 0.75, s * 0.7); g.add(t);
  }
  g.userData.body = body;
  return g;
}

export class Traffic {
  constructor(scene, count) { this.scene = scene; this.cars = []; this.max = count; this.t = 0; }
  spawn(px, pz, playerTh) {
    const cands = [];
    roadsNear(px, pz, 1100, (E, i) => {
      if (E.type === 'balsa' || i % 10) return;
      const p = E.pts[i]; const d = Math.hypot(p[0] - px, p[1] - pz);
      if (d > 350 && d < 1100) cands.push([E, i]);
    });
    if (!cands.length) return;
    const [E, i] = cands[(Math.random() * cands.length) | 0];
    const r = Math.random();
    const kind = r < 0.55 ? 'car' : r < 0.75 ? 'pickup' : r < 0.85 ? 'bus' : 'truck';
    const lim = LIMITS[E.type] / 3.6;
    const vmax = kind === 'car' ? lim * (0.85 + Math.random() * 0.3) : Math.min(lim, 25) * (0.85 + Math.random() * 0.15);
    const car = { E, s: i * STEP, dir: Math.random() < 0.5 ? 1 : -1, kind, v: vmax, vmax, mesh: makeCar(kind), x: 0, z: 0, th: 0, hit: 0, lane: E.type === 'autopista' ? (Math.random() < 0.6 ? 2.1 : 6.0) : 2.1 };
    this.scene.add(car.mesh);
    this.cars.push(car);
  }
  update(dt, truck, night) {
    this.t += dt;
    const px = truck.x, pz = truck.z;
    if (this.cars.length < this.max && Math.random() < dt * 1.5) this.spawn(px, pz, truck.th);
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const c = this.cars[k];
      // distancia al de adelante
      let gap = 999;
      for (const o of this.cars) {
        if (o === c || o.E !== c.E || o.dir !== c.dir || Math.abs(o.lane - c.lane) > 1) continue;
        const d = (o.s - c.s) * c.dir; if (d > 0 && d < gap) gap = d - LEN[o.kind];
      }
      // camión del jugador adelante en el mismo carril
      const dxp = px - c.x, dzp = pz - c.z;
      const fwd = dxp * Math.cos(c.th) + dzp * Math.sin(c.th), lat = -dxp * Math.sin(c.th) + dzp * Math.cos(c.th);
      if (fwd > 0 && fwd < 60 && Math.abs(lat) < 2.8) gap = Math.min(gap, fwd - 9);
      let target = c.vmax;
      if (gap < 50) target = Math.min(target, Math.max(0, (gap - 6) * 0.5));
      if (c.hit > 0) { c.hit -= dt; target = 0; }
      c.v = lerp(c.v, target, 1 - Math.exp(-dt * (target < c.v ? 3 : 0.6)));
      c.s += c.v * dt * c.dir;
      // fin de tramo: elegir siguiente
      if (c.s < 0 || c.s > c.E.len) {
        const city = c.s < 0 ? c.E.a : c.E.b;
        const opts = (adj[city] || []).filter(o => o.e !== c.E && o.e.type !== 'balsa');
        if (!opts.length) { this.remove(k); continue; }
        const nx = opts[(Math.random() * opts.length) | 0];
        c.E = nx.e; c.dir = nx.e.a === city ? 1 : -1; c.s = c.dir > 0 ? 0 : c.E.len;
        if (c.E.type !== 'autopista') c.lane = 2.1;
      }
      const E = c.E;
      const fi = clamp(c.s / STEP, 0, E.pts.length - 1.001);
      const i = Math.floor(fi), t = fi - i;
      const p0 = E.pts[i], p1 = E.pts[i + 1];
      let tx = (p1[0] - p0[0]) * c.dir, tz = (p1[1] - p0[1]) * c.dir; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const rx = -tz, rz = tx;
      c.x = lerp(p0[0], p1[0], t) + rx * c.lane; c.z = lerp(p0[1], p1[1], t) + rz * c.lane;
      const y = lerp(E.h[i], E.h[i + 1], t) + 0.12;
      const th = Math.atan2(tz, tx);
      c.th = th;
      c.mesh.position.set(c.x, y, c.z);
      c.mesh.rotation.y = -th;
      c.mesh.rotation.z = Math.atan2((E.h[i + 1] - E.h[i]) * c.dir, STEP);
      if (Math.hypot(c.x - px, c.z - pz) > 1500) this.remove(k);
    }
  }
  remove(k) {
    const c = this.cars[k];
    this.scene.remove(c.mesh);
    c.mesh.traverse(o => { if (o.material === c.mesh.userData.body) o.material.dispose(); });
    this.cars.splice(k, 1);
  }
  clear() { for (let k = this.cars.length - 1; k >= 0; k--) this.remove(k); }
}
