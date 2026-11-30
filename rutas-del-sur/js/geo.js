// Proyección, relieve, costa, lagos y biomas.
import { CITIES, SEA, ANDES, LAKES } from './data.js';

export const S = 15;          // metros de juego por km real (escala 1:66)
export const VS = 0.03;       // metros de juego por metro de altura real
export const LAT0 = -38, LON0 = -64;
const KLAT = 110.57;

export function proj(lat, lon) {
  return { x: (lon - LON0) * 111.32 * Math.cos(lat * Math.PI / 180) * S, z: -(lat - LAT0) * KLAT * S };
}
export function unproj(x, z) {
  const lat = LAT0 - z / (KLAT * S);
  const lon = LON0 + x / (111.32 * Math.cos(lat * Math.PI / 180) * S);
  return { lat, lon };
}

// ---------- ruido ----------
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}
export function fbm(x, z, oct, seed = 0) {
  let s = 0, amp = 1, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += vnoise(x * f, z * f, seed + i * 17) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return s / n;
}
export function rand(seed) { // generador determinístico
  let s = seed >>> 0 || 1;
  return () => { s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0; s ^= s >>> 13; s = Math.imul(s, 3266489909); s ^= s >>> 16; return (s >>> 0) / 4294967296; };
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------- ciudades proyectadas ----------
export const CITY_LIST = Object.entries(CITIES).map(([id, c]) => {
  const p = proj(c[2], c[3]);
  const pop = c[5];
  const big = c[6] === 'c';
  const r = big ? 34 + 29 * Math.log10(Math.max(1, pop)) : 14;
  return { id, name: c[0], prov: c[1], lat: c[2], lon: c[3], elev: c[4], pop, type: c[6], x: p.x, z: p.z, r };
});
// que ninguna ciudad se meta en la vecina
for (const c of CITY_LIST) {
  let dmin = 1e9;
  for (const o of CITY_LIST) if (o !== c) dmin = Math.min(dmin, Math.hypot(o.x - c.x, o.z - c.z));
  c.r = Math.max(12, Math.min(c.r, dmin * 0.42));
}
export const CITY = Object.fromEntries(CITY_LIST.map(c => [c.id, c]));

// grilla de ciudades para búsquedas
const CG = 3000;
const cityGrid = new Map();
for (const c of CITY_LIST) {
  const k = Math.floor(c.x / CG) + ',' + Math.floor(c.z / CG);
  if (!cityGrid.has(k)) cityGrid.set(k, []);
  cityGrid.get(k).push(c);
}
export function nearestCity(x, z) {
  const ix = Math.floor(x / CG), iz = Math.floor(z / CG);
  let best = null, bd = Infinity;
  for (let r = 0; r < 6 && (!best || r < 2); r++) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
      const l = cityGrid.get((ix + a) + ',' + (iz + b));
      if (!l) continue;
      for (const c of l) { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
    }
  }
  if (!best) for (const c of CITY_LIST) { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
  return { city: best, d: bd };
}

// ---------- cordillera ----------
function andesAt(lat) {
  if (lat >= ANDES[0][0]) return [ANDES[0][1], ANDES[0][2]];
  for (let i = 0; i < ANDES.length - 1; i++) {
    const a = ANDES[i], b = ANDES[i + 1];
    if (lat <= a[0] && lat >= b[0]) { const t = (a[0] - lat) / (a[0] - b[0]); return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  }
  const l = ANDES[ANDES.length - 1]; return [l[1], l[2]];
}
function mountains(lat, lon) {
  const [blon, H] = andesAt(lat);
  const wkm = (lon - blon) * 111.32 * Math.cos(lat * Math.PI / 180);
  let width = lat > -27.5 ? 190 : lat > -33.5 ? 95 : lat > -40 ? 75 : 60;
  let m = H * Math.exp(-Math.pow(Math.max(0, wkm) / width, 2));
  if (wkm < 0) m = H * (0.85 + 0.15 * Math.cos(wkm / 40));
  // picos
  m *= 0.75 + 0.45 * Math.max(0, fbm(lat * 3.1, lon * 3.1, 3, 5));
  // Cordillera fueguina (este-oeste)
  if (lat < -54.2 && lon < -66.3) m = Math.max(m, 1000 * Math.exp(-Math.pow((lat + 54.62) / 0.13, 2)) * smooth(-66.3, -67.3, lon));
  // Sierras de Córdoba / San Luis
  m = Math.max(m, 1700 * Math.exp(-Math.pow((lon + 64.75) / 0.18, 2)) * smooth(-33.6, -32.8, lat) * smooth(-30.2, -30.9, lat));
  m = Math.max(m, 1500 * Math.exp(-Math.pow((lon + 65.85) / 0.2, 2)) * smooth(-33.4, -32.9, lat) * smooth(-32.2, -32.7, lat));
  // Sierra de la Ventana y Tandilia
  m = Math.max(m, 1100 * Math.exp(-Math.pow((lon + 61.9) / 0.15, 2) - Math.pow((lat + 38.1) / 0.12, 2)));
  m = Math.max(m, 400 * Math.exp(-Math.pow((lat + 37.4) / 0.15, 2)) * smooth(-60.4, -59.8, lon) * smooth(-57.6, -58.2, lon));
  // Aconquija / sierras pampeanas del NOA
  m = Math.max(m, 4500 * Math.exp(-Math.pow((lon + 65.9) / 0.22, 2)) * smooth(-28.0, -27.3, lat) * smooth(-26.3, -26.8, lat));
  m = Math.max(m, 4200 * Math.exp(-Math.pow((lon + 65.0) / 0.25, 2) - Math.pow((lat + 23.6) / 0.6, 2)));
  return m;
}

// ---------- raster de altura (IDW de ciudades + cordillera) ----------
const R_LAT0 = -21.0, R_LON0 = -74.5, R_STEP = 0.06;
const R_NLAT = Math.ceil((57 - 21) / R_STEP) + 1, R_NLON = Math.ceil((74.5 - 52.5) / R_STEP) + 1;
let elevRaster = null;
export function buildRaster(progress) {
  elevRaster = new Float32Array(R_NLAT * R_NLON);
  const cl = CITY_LIST.map(c => [c.lat, c.lon, c.elev, Math.cos(c.lat * Math.PI / 180)]);
  for (let i = 0; i < R_NLAT; i++) {
    const lat = R_LAT0 - i * R_STEP;
    const cosl = Math.cos(lat * Math.PI / 180);
    for (let j = 0; j < R_NLON; j++) {
      const lon = R_LON0 + j * R_STEP;
      let sw = 0, sh = 0, dmin = 1e9;
      for (let k = 0; k < cl.length; k++) {
        const c = cl[k];
        const dy = (c[0] - lat) * 111, dx = (c[1] - lon) * 111 * cosl;
        const d2 = dx * dx + dy * dy;
        if (d2 < dmin) dmin = d2;
        const w = 1 / (d2 + 400) / (d2 + 400);
        sw += w; sh += w * c[2];
      }
      const idw = sh / sw;
      const M = mountains(lat, lon);
      const dkm = Math.sqrt(dmin);
      const sup = 1 - Math.exp(-Math.pow(dkm / 22, 2));
      elevRaster[i * R_NLON + j] = idw + Math.max(0, M - idw) * sup;
    }
    if (progress && i % 40 === 0) progress(i / R_NLAT);
  }
  buildSeaRaster();
}
export function elevReal(lat, lon) {
  const fi = (R_LAT0 - lat) / R_STEP, fj = (lon - R_LON0) / R_STEP;
  const i = clamp(Math.floor(fi), 0, R_NLAT - 2), j = clamp(Math.floor(fj), 0, R_NLON - 2);
  const ti = clamp(fi - i, 0, 1), tj = clamp(fj - j, 0, 1);
  const a = elevRaster[i * R_NLON + j], b = elevRaster[i * R_NLON + j + 1];
  const c = elevRaster[(i + 1) * R_NLON + j], d = elevRaster[(i + 1) * R_NLON + j + 1];
  return lerp(lerp(a, b, tj), lerp(c, d, tj), ti);
}

// ---------- mar (distancia firmada a la costa, km) ----------
const SEA_XY = SEA.map(([lon, lat]) => [lon, lat]);
export function seaDist(lat, lon) { // >0 tierra, <0 mar (km aprox.)
  let inside = false, dmin = 1e9;
  const cosl = Math.cos(lat * Math.PI / 180);
  const n = SEA_XY.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = SEA_XY[i], [xj, yj] = SEA_XY[j];
    if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    // distancia a segmento en km
    const ax = (xi - lon) * 111 * cosl, ay = (yi - lat) * 111, bx = (xj - lon) * 111 * cosl, by = (yj - lat) * 111;
    const ex = bx - ax, ey = by - ay;
    const t = clamp(-(ax * ex + ay * ey) / (ex * ex + ey * ey || 1), 0, 1);
    const d = Math.hypot(ax + ex * t, ay + ey * t);
    if (d < dmin) dmin = d;
  }
  return inside ? -dmin : dmin;
}

// raster grueso de distancia al mar para acelerar
const SR_STEP = 0.25, SR_NLAT = Math.ceil(36 / SR_STEP) + 1, SR_NLON = Math.ceil(22 / SR_STEP) + 1;
let seaRaster = null;
function buildSeaRaster() {
  seaRaster = new Float32Array(SR_NLAT * SR_NLON);
  for (let i = 0; i < SR_NLAT; i++) for (let j = 0; j < SR_NLON; j++) seaRaster[i * SR_NLON + j] = seaDist(R_LAT0 - i * SR_STEP, R_LON0 + j * SR_STEP);
}
export function seaDistFast(lat, lon) {
  const fi = (R_LAT0 - lat) / SR_STEP, fj = (lon - R_LON0) / SR_STEP;
  const i = clamp(Math.floor(fi), 0, SR_NLAT - 2), j = clamp(Math.floor(fj), 0, SR_NLON - 2);
  const ti = clamp(fi - i, 0, 1), tj = clamp(fj - j, 0, 1);
  const a = seaRaster[i * SR_NLON + j], b = seaRaster[i * SR_NLON + j + 1], c = seaRaster[(i + 1) * SR_NLON + j], d = seaRaster[(i + 1) * SR_NLON + j + 1];
  const v = lerp(lerp(a, b, tj), lerp(c, d, tj), ti);
  if (Math.abs(v) > 40) return v;
  return seaDist(lat, lon);
}

// ---------- lagos ----------
export const LAKE_LIST = LAKES.map(l => {
  let minLat = 9, maxLat = -99, minLon = 9, maxLon = -999;
  for (const [lon, lat] of l.pts) { minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat); minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon); }
  return { ...l, minLat, maxLat, minLon, maxLon, level: l.elev * VS + 1.2 };
});
export function lakeAt(lat, lon) { // devuelve {lake, d} con d>0 adentro (km)
  for (const L of LAKE_LIST) {
    if (lat < L.minLat - 0.1 || lat > L.maxLat + 0.1 || lon < L.minLon - 0.15 || lon > L.maxLon + 0.15) continue;
    let inside = false, dmin = 1e9; const cosl = Math.cos(lat * Math.PI / 180);
    const P = L.pts, n = P.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
      const ax = (xi - lon) * 111 * cosl, ay = (yi - lat) * 111, bx = (xj - lon) * 111 * cosl, by = (yj - lat) * 111;
      const ex = bx - ax, ey = by - ay;
      const t = clamp(-(ax * ex + ay * ey) / (ex * ex + ey * ey || 1), 0, 1);
      dmin = Math.min(dmin, Math.hypot(ax + ex * t, ay + ey * t));
    }
    return { lake: L, d: inside ? dmin : -dmin };
  }
  return null;
}

// ---------- biomas ----------
export function borderKm(lat, lon) {
  const [blon] = andesAt(lat);
  return (lon - blon) * 111.32 * Math.cos(lat * Math.PI / 180);
}
export function biomeAt(lat, lon, elev) {
  if (lat < -52.4) return lat < -54.15 ? 'fuego_bosque' : 'fuego_estepa';
  const w = borderKm(lat, lon);
  if (lat < -36.8 && w < 62) return 'andino';
  if (lat < -39) return 'estepa';
  if (lat < -36.5 && lon < -65.5) return 'estepa';
  if (lat > -28.2 && elev > 2900) return 'puna';
  if (lat > -29.6 && lon < -64.75 && elev > 1100) return 'quebrada';
  if (lat > -27.6 && lon > -65.65 && lon < -63.6 && elev < 1500) return 'yungas';
  if (lon < -65.6 && lat >= -36.5) return 'cuyo';
  if (lon > -56.4 && lat > -28.4) return 'selva';
  if (lat > -30.6 && lon < -59.4) return 'chaco';
  if (lon > -60.1 && lat > -34.1) return 'litoral';
  if (lat > -33.4 && lat < -29.8 && lon < -63.9) return 'sierras';
  return 'pampa';
}
export const BIOME_INFO = {
  pampa: { name: 'Llanura pampeana', rough: 0.08, color: [0.43, 0.6, 0.24] },
  litoral: { name: 'Litoral', rough: 0.12, color: [0.36, 0.6, 0.25] },
  selva: { name: 'Selva misionera', rough: 0.35, color: [0.22, 0.47, 0.18] },
  chaco: { name: 'Chaco', rough: 0.06, color: [0.47, 0.53, 0.28] },
  sierras: { name: 'Sierras de Córdoba', rough: 0.55, color: [0.52, 0.55, 0.32] },
  cuyo: { name: 'Cuyo', rough: 0.45, color: [0.64, 0.56, 0.4] },
  quebrada: { name: 'Quebradas del NOA', rough: 0.85, color: [0.7, 0.42, 0.27] },
  puna: { name: 'Puna', rough: 0.6, color: [0.69, 0.6, 0.45] },
  yungas: { name: 'Yungas', rough: 0.45, color: [0.24, 0.47, 0.2] },
  estepa: { name: 'Estepa patagónica', rough: 0.3, color: [0.63, 0.58, 0.4] },
  andino: { name: 'Bosque andino patagónico', rough: 0.9, color: [0.33, 0.48, 0.24] },
  fuego_estepa: { name: 'Estepa fueguina', rough: 0.25, color: [0.55, 0.56, 0.37] },
  fuego_bosque: { name: 'Bosque fueguino', rough: 0.9, color: [0.3, 0.42, 0.24] },
};

// Salar
const SALAR = { lat: -23.58, lon: -65.98, rkm: 16 };
export function salarFactor(lat, lon) {
  const d = Math.hypot((lat - SALAR.lat) * 111, (lon - SALAR.lon) * 102 * 0.6);
  return 1 - smooth(SALAR.rkm * 0.6, SALAR.rkm, d);
}

// ---------- altura natural en coordenadas de juego ----------
// Sin rutas ni ríos. Devuelve altura y datos auxiliares.
const tmp = { h: 0, lat: 0, lon: 0, elev: 0, sea: 0, lake: null, lakeD: 0, rough: 0, biome: 'pampa', cityD: 1e9 };
export function natural(x, z, out = tmp) {
  const { lat, lon } = unproj(x, z);
  const elev = elevReal(lat, lon);
  const sd = seaDistFast(lat, lon);
  const biome = biomeAt(lat, lon, elev);
  const bi = BIOME_INFO[biome];
  const nc = nearestCity(x, z);
  const cityF = smooth(nc.city.r * 1.2, nc.city.r * 4, nc.d);
  const mnt = clamp(elev / 2500, 0, 1);
  let rough = Math.max(bi.rough, mnt * 0.9);
  const amp = (1.5 + rough * 22) * cityF;
  let h = elev * VS;
  h += amp * fbm(x / 520, z / 520, 4, 11) + amp * 0.35 * fbm(x / 140, z / 140, 2, 23);
  // mesetas patagónicas escalonadas
  if (biome === 'estepa') { const t = fbm(x / 1500, z / 1500, 2, 31) * 6; h += Math.round(t) * 1.2 * cityF; }
  const sf = salarFactor(lat, lon);
  if (sf > 0) h = lerp(h, elev * VS, sf);
  // costa
  const coast = smooth(-4, 0, sd);
  h = lerp(-6, Math.max(h, 0.6), coast);
  if (sd > 0 && sd < 6) h = Math.max(h, lerp(0.4, h, sd / 6));
  out.h = h; out.lat = lat; out.lon = lon; out.elev = elev; out.sea = sd; out.rough = rough; out.biome = biome; out.cityD = nc.d; out.city = nc.city; out.salar = sf;
  // lagos
  const lk = lakeAt(lat, lon);
  out.lake = null; out.lakeD = 0;
  if (lk && lk.d > -3) {
    out.lake = lk.lake; out.lakeD = lk.d;
    if (lk.d > 0) out.h = Math.min(out.h, lk.lake.level - 0.4 - Math.min(8, lk.d * 2));
    else out.h = Math.max(lerp(lk.lake.level + 0.6, out.h, smooth(0, 3, -lk.d)), lk.lake.level + 0.4);
  }
  return out;
}
export function naturalH(x, z) { return natural(x, z).h; }

// Cerros escarpados (quebradas, cordillera). Se suman lejos de las rutas.
const RIDGE_AMP = { quebrada: 55, andino: 45, puna: 30, fuego_bosque: 35, sierras: 22, cuyo: 14, yungas: 30, selva: 8, estepa: 6 };
export function ridgeH(x, z, info) {
  const a = RIDGE_AMP[info.biome]; if (!a) return 0;
  const r = 1 - Math.abs(fbm(x / 420, z / 420, 3, 55));
  const cityF = smooth(info.city.r * 1.5, info.city.r * 5, info.cityD);
  const seaF = smooth(0, 3, info.sea);
  const lakeF = info.lake ? smooth(-0.2, -2, info.lakeD) : 1;
  return a * r * r * r * cityF * seaF * lakeF;
}
