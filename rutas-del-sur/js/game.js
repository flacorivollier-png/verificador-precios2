// Estado del juego, economía, viajes y guardado.
import { CARGOS, COMPANIES, TRUCKS } from './data.js';
import { CITY, CITY_LIST, natural, rand, S } from './geo.js';
import { dijkstra, routeKm, edges, adj } from './network.js';

export const TIME_SCALE = 1000 / S; // segundos de juego por segundo real (coherente con la escala)
const SAVE_KEY = 'rutas_del_sur_v1';

export function newState(startId = 'ushuaia') {
  const c = CITY[startId] || CITY.ushuaia;
  const d = c.depot || { x: c.x, z: c.z, ang: 0 };
  return {
    v: 1, money: 2500000, debt: 0, truckId: 'halcon', owned: ['halcon'], color: TRUCKS[0].color,
    fuel: 320, damage: 0, awake: 1.5, time: 7.5 * 60, // minutos de juego desde el día 1 00:00
    x: d.x, z: d.z, th: d.ang + Math.PI, job: null, gps: null,
    stats: { km: 0, jobs: 0, fines: 0, earned: 0, late: 0 }, visited: [c.id], start: c.id,
    settings: { quality: 'medio', steer: 'botones', sound: 0.8, sens: 1 },
    lastDay: 1, tips: {},
  };
}
export let state = null;
export function setState(s) { state = s; }

export function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}
export function load() {
  try {
    const s = localStorage.getItem(SAVE_KEY); if (!s) return null;
    const o = JSON.parse(s); if (!o || o.v !== 1) return null;
    const base = newState();
    return { ...base, ...o, stats: { ...base.stats, ...o.stats }, settings: { ...base.settings, ...o.settings }, tips: o.tips || {}, visited: o.visited || base.visited };
  } catch (e) { console.error('No se pudo leer la partida', e); return null; }
}
export function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
export function wipe() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { } }

export const truckModel = () => TRUCKS.find(t => t.id === state.truckId);
export const money = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');
export function clock(min = state.time) {
  const d = Math.floor(min / 1440) + 1, h = Math.floor(min % 1440 / 60), m = Math.floor(min % 60);
  return { day: d, h, m, str: `Día ${d} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
}
export function dur(min) { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? `${h} h ${m} min` : `${m} min`; }

// ---------- regiones de cada ciudad ----------
const COAST = new Set(['ushuaia', 'riogrande', 'riogallegos', 'puertosantacruz', 'sanjulian', 'deseado', 'caletaolivia', 'comodoro', 'rawson', 'madryn', 'sao', 'viedma', 'bahiablanca', 'necochea', 'mardelplata', 'miramar', 'villagesell', 'pinamar', 'sanclemente']);
const ANDINO = new Set(['bariloche', 'angostura', 'sanmartinandes', 'junin_andes', 'esquel', 'trevelin', 'elbolson', 'elcalafate', 'elchalten', 'losantiguos']);
const ALTOV = new Set(['roca', 'cipolletti', 'villaregina', 'neuquen', 'choelechoel', 'riocolorado']);
const NEUQ = new Set(['neuquen', 'cutralco', 'zapala', 'catriel', 'veinticincomayo', 'chosmalal', 'malargue']);
const GOLFO = new Set(['comodoro', 'caletaolivia', 'pico', 'lasheras', 'madryn', 'sarmiento']);
const IND = new Set(['caba', 'rosario', 'cordoba', 'santafe', 'laplata', 'zarate', 'sannicolas', 'mendoza', 'tucuman', 'riogrande', 'parana', 'bahiablanca', 'villamaria', 'rafaela']);
export function regionsOf(c) {
  const r = [];
  if (c.lat < -52.5) r.push('fuego');
  else if (c.lat < -39) r.push('patagonia');
  if (GOLFO.has(c.id)) r.push('golfo');
  if (COAST.has(c.id)) r.push('costa');
  if (ANDINO.has(c.id)) r.push('andino');
  if (ALTOV.has(c.id)) r.push('altovalle');
  if (NEUQ.has(c.id)) r.push('neuquen');
  if (c.lon < -65.8 && c.lat > -36.6 && c.lat < -28.5) r.push('cuyo');
  if (c.elev > 3000 && c.lat > -26) r.push('puna');
  else if (c.lat > -29.5 && c.lon < -64.1 && c.lon > -67.8) r.push('noa');
  if (c.lon > -56.5 && c.lat > -28.6) r.push('misiones');
  if (c.lat > -30.6 && c.lon < -59.3 && c.lon > -64.1 && !r.includes('noa')) r.push('chaco');
  if (c.lon > -60.2 && c.lat > -34.1 && c.lat < -27 && !r.includes('misiones')) r.push('litoral');
  if (c.lat < -30 && c.lat > -39.3 && c.lon > -65.5) r.push('pampa');
  if (IND.has(c.id) || c.pop > 400) r.push('industria');
  if (c.id === 'mendoza' || c.id === 'malargue') r.push('mendoza');
  return r;
}

// ---------- mercado de cargas ----------
const BY_CARGO = {
  combustible: ['Distribuidora de Combustibles del Sur', 'Petrolera Austral', 'Combustibles del Interior'],
  cemento: ['Cementos del Interior', 'Corralón Mayorista', 'Hormigonera Regional'],
  electro: ['Electrónica Fueguina', 'Ensambladora Austral'],
  pescado: ['Pesquera Patagónica', 'Frigorífico Marítimo'],
  petroleo: ['Petrolera del Golfo San Jorge', 'Yacimientos del Neuquén', 'Vaca Muerta Logística'],
  lana: ['Lanera Austral', 'Lanera del Fin del Mundo', 'Estancia La Leona'],
};
export function jobsAt(cityId) {
  const c = CITY[cityId];
  const day = clock().day;
  const hour6 = Math.floor(state.time / 360);
  const r = rand(cityId.length * 7919 + hour6 * 104729 + c.x | 0);
  const regs = regionsOf(c);
  const cargos = CARGOS.filter(g => g.regions.includes('any') || g.regions.some(x => regs.includes(x)));
  const dests = CITY_LIST.filter(d => d.type === 'c' && d.id !== cityId);
  const jobs = [];
  const tries = 90;
  for (let k = 0; k < tries && jobs.length < 7; k++) {
    const cg = cargos[(r() * cargos.length) | 0];
    const d = dests[(r() * dests.length) | 0];
    const crow = Math.hypot(d.x - c.x, d.z - c.z) / S;
    if (crow < 60 || crow > (k < 45 && jobs.length < 3 ? 900 : 2800)) continue;
    if (jobs.some(j => j.to === d.id)) continue;
    const rt = dijkstra([{ id: cityId, cost: 0 }], d.id);
    if (!rt) continue;
    const km = routeKm(rt);
    const comp = BY_CARGO[cg.id] || COMPANIES[cg.regions.find(x => regs.includes(x)) || regs[0]] || COMPANIES.pampa;
    const destRegs = regionsOf(d);
    const destComp = (COMPANIES[destRegs[0]] || COMPANIES.industria);
    const rate = cg.rate * (0.9 + r() * 0.25) * (km > 1200 ? 1.08 : 1);
    const pay = Math.round(km * rate / 1000) * 1000 + 40000;
    const hours = km / 62 * 1.45 + 2 + (km > 900 ? 8 : 0);
    jobs.push({
      cargo: cg.id, cargoName: cg.name, trailer: cg.trailer, mass: Math.round(cg.mass * (0.8 + r() * 0.3)), fragile: cg.fragile,
      from: cityId, to: d.id, company: comp[(r() * comp.length) | 0], destCompany: destComp[(r() * destComp.length) | 0],
      km: Math.round(km), pay, deadline: Math.round(hours * 60), id: cityId + '-' + d.id + '-' + cg.id + '-' + hour6,
    });
  }
  return jobs.sort((a, b) => a.km - b.km);
}

export function acceptJob(j) {
  state.job = { ...j, start: state.time, due: state.time + j.deadline, cargoDmg: 0, startKm: state.stats.km };
}
export function finishJob() {
  const j = state.job; if (!j) return null;
  const late = state.time - j.due;
  let pay = j.pay;
  const lines = [['Flete ' + j.km + ' km', j.pay]];
  if (late <= 0) { const b = Math.round(j.pay * 0.08 / 1000) * 1000; pay += b; lines.push(['Entrega a tiempo', b]); }
  else { const p = -Math.round(Math.min(0.6, 0.15 + late / 60 * 0.03) * j.pay / 1000) * 1000; pay += p; lines.push(['Demora de ' + dur(late), p]); state.stats.late++; }
  if (j.cargoDmg > 0.5) { const p = -Math.round(j.pay * Math.min(0.8, j.cargoDmg / 100) / 1000) * 1000; pay += p; lines.push(['Carga dañada ' + j.cargoDmg.toFixed(0) + '%', p]); }
  state.money += pay; state.stats.jobs++; state.stats.earned += pay;
  state.job = null;
  return { lines, total: pay, j };
}
export function abandonJob() {
  const j = state.job; if (!j) return 0;
  const fee = Math.round(j.pay * 0.3 / 1000) * 1000;
  state.money -= fee; state.job = null; return fee;
}

// ---------- precios ----------
export function fuelPrice(c) {
  if (!c) return 1450;
  if (c.lat < -52.5) return 1090;     // Tierra del Fuego sin impuestos
  if (c.lat < -42) return 1290;
  if (c.lat > -27) return 1520;
  return 1450;
}
export function repairCost(dmg) { return Math.round(dmg * 42000 / 1000) * 1000; }
export const TOW_COST = 450000;
export const FINE_SPEED = 120000, FINE_LIGHTS = 60000, FINE_FATIGUE = 150000;

// interés diario de la deuda
export function dailyTick() {
  const d = clock().day;
  const msgs = [];
  while (state.lastDay < d) {
    state.lastDay++;
    if (state.debt > 0) { const i = Math.round(state.debt * 0.004); state.money -= i; msgs.push('Interés del préstamo: ' + money(i)); }
  }
  return msgs;
}

export function nearestCityTo(x, z) { const n = natural(x, z, {}); return n.city; }
export { TRUCKS };
