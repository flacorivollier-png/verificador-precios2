// Red de rutas: polilíneas, alturas, puentes, túneles, índice espacial y GPS.
import { ROUTES, RIVERS, FAMOUS_BRIDGES } from './data.js';
import { CITY, proj, natural, fbm, smooth, clamp, lerp, S } from './geo.js';

export const STEP = 6;
export const ROAD_W = { asfalto: 9.5, ripio: 8.5, autopista: 17 };
export const LIMITS = { asfalto: 90, ripio: 60, autopista: 120 };
const VIAS = {
  'bariloche|angostura': [[-41.02, -71.17], [-40.88, -71.27], [-40.80, -71.45]],
  'elcalafate|treslagos': [[-50.25, -72.10]],
  'mendoza|uspallata': [[-32.75, -69.10]],
};

export const edges = [];
export const adj = {}; // cityId -> [{e, to}]
export const rivers = [];

function addAdj(a, b, e) { (adj[a] = adj[a] || []).push({ e, to: b }); }

function resample(pts, step) {
  const out = [pts[0]]; let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let [x0, z0] = out[out.length - 1] === pts[i - 1] ? pts[i - 1] : pts[i - 1];
    const [x1, z1] = pts[i];
    let seg = Math.hypot(x1 - x0, z1 - z0);
    let px = x0, pz = z0;
    let need = step - acc;
    while (seg >= need) {
      const t = need / seg;
      px = px + (x1 - px) * t; pz = pz + (z1 - pz) * t;
      out.push([px, pz]);
      seg = Math.hypot(x1 - px, z1 - pz); need = step; acc = 0;
    }
    acc += seg;
  }
  const last = pts[pts.length - 1];
  const lo = out[out.length - 1];
  if (Math.hypot(last[0] - lo[0], last[1] - lo[1]) > step * 0.3) out.push(last); else out[out.length - 1] = last;
  return out;
}

function segInter(ax, az, bx, bz, cx, cz, dx, dz) {
  const r1x = bx - ax, r1z = bz - az, r2x = dx - cx, r2z = dz - cz;
  const den = r1x * r2z - r1z * r2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * r2z - (cz - az) * r2x) / den;
  const u = ((cx - ax) * r1z - (cz - az) * r1x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, den };
}

function buildRivers() {
  for (const R of RIVERS) {
    const ctrl = R.pts.map(([lon, lat]) => { const p = proj(lat, lon); return [p.x, p.z]; });
    // meandros
    const base = resample(ctrl, 20);
    const pts = base.map(([x, z], i) => {
      const j0 = Math.max(0, i - 1), j1 = Math.min(base.length - 1, i + 1);
      let tx = base[j1][0] - base[j0][0], tz = base[j1][1] - base[j0][1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const fade = smooth(0, 300, i * 20) * smooth(0, 300, (base.length - 1 - i) * 20);
      const off = fbm(i * 20 / 900, R.name.length * 3.1, 3, 77) * 28 * fade;
      return [x - tz * off, z + tx * off];
    });
    const hw = R.width * S / 2;
    const water = pts.map(([x, z]) => natural(x, z).h - 2.2);
    // el agua nunca sube río abajo
    for (let i = 1; i < water.length; i++) water[i] = Math.min(water[i], water[i - 1]);
    rivers.push({ name: R.name, pts, hw, water });
  }
}

function parseRoutes() {
  const seen = new Set();
  for (const R of ROUTES) {
    for (let i = 1; i < R.seq.length; i++) {
      let a = R.seq[i - 1].replace(/^[~=>]/, '');
      let raw = R.seq[i];
      let type = 'asfalto';
      if (raw[0] === '~') type = 'ripio'; else if (raw[0] === '=') type = 'autopista'; else if (raw[0] === '>') type = 'balsa';
      const b = raw.replace(/^[~=>]/, '');
      if (!CITY[a] || !CITY[b]) { console.warn('ciudad desconocida', a, b); continue; }
      const key = [a, b].sort().join('|');
      if (seen.has(key)) continue; seen.add(key);
      edges.push({ id: edges.length, a, b, route: R.name, type, tunnel: !!R.tunnel });
    }
  }
}

function buildEdge(E) {
  const A = CITY[E.a], B = CITY[E.b];
  if (E.type === 'balsa') {
    E.pts = [[A.x, A.z], [B.x, B.z]]; E.h = [0, 0]; E.s = [0, Math.hypot(B.x - A.x, B.z - A.z)]; E.len = E.s[1];
    E.realKm = E.len / S; E.flags = new Uint8Array(2); E.halfW = 4;
    addAdj(E.a, E.b, E); addAdj(E.b, E.a, E);
    return;
  }
  let via = VIAS[E.a + '|' + E.b];
  let viaPts = [];
  if (via) viaPts = via; else if ((via = VIAS[E.b + '|' + E.a])) viaPts = via.slice().reverse();
  const ctrl = [[A.x, A.z], ...viaPts.map(([lat, lon]) => { const p = proj(lat, lon); return [p.x, p.z]; }), [B.x, B.z]];
  const base = resample(ctrl, STEP);
  const n = base.length;
  const L = (n - 1) * STEP;
  const seed = E.id * 13.7;
  const auto = E.type === 'autopista';
  const pts = new Array(n);
  const info = {};
  for (let i = 0; i < n; i++) {
    const s = i * STEP;
    const j0 = Math.max(0, i - 3), j1 = Math.min(n - 1, i + 3);
    let tx = base[j1][0] - base[j0][0], tz = base[j1][1] - base[j0][1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    natural(base[i][0], base[i][1], info);
    const rough = info.rough;
    const Aamp = (auto ? 4 : 7) + (auto ? 10 : 55) * rough;
    const Bamp = auto ? 0 : 16 * Math.pow(rough, 1.6);
    const taper = smooth(A.r + 10, A.r + 140, s) * smooth(B.r + 10, B.r + 140, L - s);
    const off = taper * (Aamp * fbm(s / 750, seed, 3, 3) + Bamp * fbm(s / 170, seed + 5, 2, 9));
    pts[i] = [base[i][0] - tz * off, base[i][1] + tx * off];
  }
  const P = resample(pts, STEP);
  const m = P.length;
  E.pts = P;
  E.len = (m - 1) * STEP;
  E.realKm = E.len / S;
  E.halfW = ROAD_W[E.type] / 2;
  E.flags = new Uint8Array(m); // 1 puente, 2 túnel
  E.bridgeOf = new Int16Array(m).fill(-1);
  // alturas
  let h = new Float32Array(m);
  for (let i = 0; i < m; i++) h[i] = natural(P[i][0], P[i][1], info).h;
  const hA = natural(A.x, A.z, info).h, hB = natural(B.x, B.z, info).h;
  const win = 24;
  for (let pass = 0; pass < 2; pass++) {
    const pre = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) pre[i + 1] = pre[i] + h[i];
    const nh = new Float32Array(m);
    for (let i = 0; i < m; i++) { const a = Math.max(0, i - win), b = Math.min(m, i + win + 1); nh[i] = (pre[b] - pre[a]) / (b - a); }
    h = nh;
  }
  // ciudades a nivel
  for (let i = 0; i < m; i++) {
    const s = i * STEP;
    const fa = 1 - smooth(A.r * 0.8, A.r + 90, s), fb = 1 - smooth(B.r * 0.8, B.r + 90, E.len - s);
    h[i] = lerp(h[i], hA, fa); h[i] = lerp(h[i], hB, fb);
  }
  // pendiente máxima
  const g = (E.type === 'ripio' ? 0.1 : 0.075) * STEP;
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i < m; i++) h[i] = clamp(h[i], h[i - 1] - g, h[i - 1] + g);
    for (let i = m - 2; i >= 0; i--) h[i] = clamp(h[i], h[i + 1] - g, h[i + 1] + g);
  }
  // sobre el mar nunca
  for (let i = 0; i < m; i++) h[i] = Math.max(h[i], 0.9);
  E.h = h;
  E.s = null;
  E.bridges = [];
  addAdj(E.a, E.b, E); addAdj(E.b, E.a, E);
}

function lakeCrossings(E) {
  const P = E.pts, info = {};
  let start = -1;
  for (let i = 0; i <= P.length; i++) {
    let inLake = false, L = null;
    if (i < P.length) { natural(P[i][0], P[i][1], info); inLake = info.lake && info.lakeD > -0.2; L = info.lake; }
    if (inLake && start < 0) { start = i; E._lk = L; }
    if (!inLake && start >= 0) {
      const i0 = Math.max(1, start - 3), i1 = Math.min(P.length - 2, i + 2);
      const bid = E.bridges.length;
      const lvl = E._lk.level;
      E.bridges.push({ i0, i1, ic: (i0 + i1) / 2, name: 'Puente sobre el ' + E._lk.name, cable: false, tunnel: false, water: lvl, river: E._lk.name });
      for (let k = i0; k <= i1; k++) { E.h[k] = Math.max(E.h[k], lvl + 4); E.flags[k] = 1; E.bridgeOf[k] = bid; }
      start = -1;
    }
  }
}

function findBridges(E) {
  if (E.type === 'balsa') return;
  lakeCrossings(E);
  const P = E.pts;
  const found = new Set();
  for (let i = 1; i < P.length; i++) {
    const ax = P[i - 1][0], az = P[i - 1][1], bx = P[i][0], bz = P[i][1];
    const k1 = key(Math.floor(ax / GC), Math.floor(az / GC)), k2 = key(Math.floor(bx / GC), Math.floor(bz / GC));
    const c1 = rgrid.get(k1), c2 = k2 !== k1 ? rgrid.get(k2) : null;
    if (!c1 && !c2) continue;
    const cand = c1 && c2 ? c1.concat(c2) : (c1 || c2);
    for (const v of cand) {
      const ri = (v / 100000) | 0, j = v % 100000;
      const R = rivers[ri], rp = R.pts;
      {
        const cx = rp[j - 1][0], cz = rp[j - 1][1], dx = rp[j][0], dz = rp[j][1];
        if (Math.max(ax, bx) < Math.min(cx, dx) || Math.min(ax, bx) > Math.max(cx, dx) || Math.max(az, bz) < Math.min(cz, dz) || Math.min(az, bz) > Math.max(cz, dz)) continue;
        const X = segInter(ax, az, bx, bz, cx, cz, dx, dz);
        if (!X) continue;
        const fk = i + ':' + v; if (found.has(fk)) continue; found.add(fk);
        if (E.bridges.some(b => b.river === R.name && Math.abs(b.ic - (i - 1 + X.t)) < 20)) continue;
        const rl = Math.hypot(bx - ax, bz - az) * Math.hypot(dx - cx, dz - cz);
        const sinA = Math.max(0.35, Math.abs(X.den) / rl);
        const half = Math.min(600, (R.hw + 14) / sinA + 10);
        const ic = i - 1 + X.t;
        const sc = ic * STEP;
        const i0 = Math.max(1, Math.floor((sc - half) / STEP)), i1 = Math.min(P.length - 2, Math.ceil((sc + half) / STEP));
        const water = lerp(R.water[j - 1], R.water[j], X.u);
        let name = 'Puente sobre el río ' + R.name;
        let cable = false;
        const fam = FAMOUS_BRIDGES.find(f => f.river === R.name && f.route === E.route);
        if (fam) { name = fam.name; cable = !!fam.cable; }
        const bid = E.bridges.length;
        const tunnel = E.tunnel;
        const br = { i0, i1, ic, name, cable, tunnel, water, river: R.name };
        E.bridges.push(br);
        const h = E.h;
        const ha = h[i0], hb = h[i1];
        if (!tunnel) {
          const arch = Math.min(8, 2 + R.hw * 0.12);
          for (let k = i0; k <= i1; k++) {
            const t = (k - i0) / (i1 - i0);
            const base = lerp(ha, hb, t);
            h[k] = Math.max(base + arch * Math.sin(Math.PI * t), water + 5 * Math.sin(Math.PI * Math.min(1, t * 4, (1 - t) * 4) / 2) + 1);
            E.flags[k] = 1; E.bridgeOf[k] = bid;
          }
        } else {
          const ramp = 90 / STEP;
          const j0 = Math.max(1, i0 - ramp), j1 = Math.min(P.length - 2, i1 + ramp);
          const deep = water - 10;
          const ha2 = h[j0], hb2 = h[j1];
          for (let k = j0; k <= j1; k++) {
            let tt;
            if (k < i0) tt = smooth(j0, i0, k); else if (k > i1) tt = 1 - smooth(i1, j1, k); else tt = 1;
            const base = lerp(ha2, hb2, (k - j0) / (j1 - j0));
            h[k] = lerp(base, deep, tt);
            E.flags[k] = 2; E.bridgeOf[k] = bid;
          }
          br.i0 = j0; br.i1 = j1;
        }
      }
    }
  }
}

// ---------- índice espacial ----------
const GC = 48;
const grid = new Map();
const rgrid = new Map();
const key = (ix, iz) => (ix + 30000) * 70000 + (iz + 30000);
function gridAdd(G, x0, z0, x1, z1, val) {
  const ax = Math.floor(Math.min(x0, x1) / GC), bx = Math.floor(Math.max(x0, x1) / GC);
  const az = Math.floor(Math.min(z0, z1) / GC), bz = Math.floor(Math.max(z0, z1) / GC);
  for (let i = ax; i <= bx; i++) for (let j = az; j <= bz; j++) {
    const k = key(i, j); let l = G.get(k); if (!l) G.set(k, l = []); l.push(val);
  }
}

function regrade(E) {
  const h = E.h, f = E.flags, g = (E.type === 'ripio' ? 0.1 : 0.075) * STEP, m = h.length;
  for (let k = 0; k < 3; k++) {
    for (let i = 1; i < m; i++) if (!f[i]) h[i] = clamp(h[i], h[i - 1] - g, h[i - 1] + g);
    for (let i = m - 2; i >= 0; i--) if (!f[i]) h[i] = clamp(h[i], h[i + 1] - g, h[i + 1] + g);
  }
}
export function buildNetwork(progress) {
  buildRivers();
  rivers.forEach((R, ri) => { for (let i = 1; i < R.pts.length; i++) gridAdd(rgrid, R.pts[i - 1][0], R.pts[i - 1][1], R.pts[i][0], R.pts[i][1], ri * 100000 + i); });
  parseRoutes();
  for (let i = 0; i < edges.length; i++) { buildEdge(edges[i]); if (progress && i % 6 === 0) progress(i / edges.length); }
  for (const E of edges) { findBridges(E); if (E.type !== 'balsa') regrade(E); }
  for (const E of edges) {
    if (E.type === 'balsa') continue;
    for (let i = 1; i < E.pts.length; i++) gridAdd(grid, E.pts[i - 1][0], E.pts[i - 1][1], E.pts[i][0], E.pts[i][1], E.id * 100000 + i);
  }
}

// Punto más cercano de ruta. Devuelve objeto reutilizable.
const NR = { e: null, i: 0, t: 0, d: 1e9, h: 0, side: 0, flag: 0, x: 0, z: 0, tx: 0, tz: 0 };
export function nearestRoad(x, z, maxD = 60, out = NR) {
  out.e = null; out.d = 1e9;
  const r = Math.ceil(maxD / GC);
  const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  const seen = nearestRoad._seen || (nearestRoad._seen = new Set());
  seen.clear();
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    const l = grid.get(key(cx + a, cz + b)); if (!l) continue;
    for (const v of l) {
      if (seen.has(v)) continue; seen.add(v);
      const E = edges[(v / 100000) | 0], i = v % 100000;
      const p0 = E.pts[i - 1], p1 = E.pts[i];
      const ex = p1[0] - p0[0], ez = p1[1] - p0[1];
      const ll = ex * ex + ez * ez || 1;
      let t = ((x - p0[0]) * ex + (z - p0[1]) * ez) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = p0[0] + ex * t, pz = p0[1] + ez * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < out.d) {
        out.d = d; out.e = E; out.i = i; out.t = t; out.x = px; out.z = pz;
        const L = Math.sqrt(ll); out.tx = ex / L; out.tz = ez / L;
        out.side = Math.sign(ex * (z - p0[1]) - ez * (x - p0[0]));
      }
    }
  }
  if (out.e) {
    const E = out.e;
    out.h = lerp(E.h[out.i - 1], E.h[out.i], out.t);
    out.flag = Math.max(E.flags[out.i - 1], E.flags[out.i]);
    out.bridge = out.flag ? E.bridges[Math.max(E.bridgeOf[out.i - 1], E.bridgeOf[out.i])] : null;
  }
  return out;
}
export function roadsNear(x, z, maxD, cb) { // cb(E, i) por segmento (sin repetir)
  const r = Math.ceil(maxD / GC);
  const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  const seen = new Set();
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    const l = grid.get(key(cx + a, cz + b)); if (!l) continue;
    for (const v of l) { if (seen.has(v)) continue; seen.add(v); cb(edges[(v / 100000) | 0], v % 100000); }
  }
}
const NRV = { r: null, i: 0, d: 1e9, water: 0 };
export function nearestRiver(x, z, maxD = 80, out = NRV) {
  out.r = null; out.d = 1e9;
  const rr = Math.ceil(maxD / GC);
  const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  for (let a = -rr; a <= rr; a++) for (let b = -rr; b <= rr; b++) {
    const l = rgrid.get(key(cx + a, cz + b)); if (!l) continue;
    for (const v of l) {
      const R = rivers[(v / 100000) | 0], i = v % 100000;
      const p0 = R.pts[i - 1], p1 = R.pts[i];
      const ex = p1[0] - p0[0], ez = p1[1] - p0[1];
      let t = ((x - p0[0]) * ex + (z - p0[1]) * ez) / (ex * ex + ez * ez || 1); t = clamp(t, 0, 1);
      const d = Math.hypot(x - p0[0] - ex * t, z - p0[1] - ez * t);
      if (d < out.d) { out.d = d; out.r = R; out.i = i; out.water = lerp(R.water[i - 1], R.water[i], t); }
    }
  }
  return out;
}
export function riversNear(x, z, maxD, cb) {
  const r = Math.ceil(maxD / GC);
  const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  const seen = new Set();
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    const l = rgrid.get(key(cx + a, cz + b)); if (!l) continue;
    for (const v of l) { if (seen.has(v)) continue; seen.add(v); cb(rivers[(v / 100000) | 0], v % 100000); }
  }
}

// ---------- GPS (Dijkstra) ----------
export function edgeCost(E) { return E.type === 'balsa' ? E.len + 600 : E.len * (E.type === 'ripio' ? 1.35 : E.type === 'autopista' ? 0.85 : 1); }
export function dijkstra(fromIds, target) {
  // fromIds: [{id, cost}]
  const dist = {}, prev = {}, pe = {};
  const open = [];
  for (const f of fromIds) { dist[f.id] = f.cost; open.push(f.id); }
  const done = new Set();
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const u = open.splice(bi, 1)[0];
    if (done.has(u)) continue; done.add(u);
    if (u === target) break;
    for (const { e, to } of adj[u] || []) {
      const nd = dist[u] + edgeCost(e);
      if (dist[to] === undefined || nd < dist[to]) { dist[to] = nd; prev[to] = u; pe[to] = e; open.push(to); }
    }
  }
  if (dist[target] === undefined) return null;
  const path = [target], pedges = [];
  let c = target;
  while (prev[c] !== undefined) { pedges.unshift(pe[c]); c = prev[c]; path.unshift(c); }
  return { path, edges: pedges, cost: dist[target] };
}
export function routeKm(r) { return r.edges.reduce((a, e) => a + e.realKm, 0); }
